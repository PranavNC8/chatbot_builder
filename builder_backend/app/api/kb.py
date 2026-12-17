import asyncio
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.config import studio_settings
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.db_models import Project, ProjectDoc, User
from app.services.kb_service import (
    get_workspace_faqs,
    ingest_website_url,
    load_manifest,
    reindex_workspace,
    reindex_workspace_by_id,
    sanitize_filename,
    save_manifest,
    save_workspace_faqs,
    validate_upload_extension,
)
from app.services.workspace_manager import get_workspace_dir

router = APIRouter(prefix="/api/v1/projects/{project_id}", tags=["Knowledge Base"])

_INGESTION_SEMAPHORE = asyncio.Semaphore(2)


class ProjectDocResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    filename: str
    file_type: str
    role_tag: str
    file_size_bytes: int
    chunk_count: int
    status: str
    error_message: Optional[str] = None
    uploaded_at: datetime


class FaqItem(BaseModel):
    question: str = Field(..., min_length=1)
    answer: str = Field(..., min_length=1)
    role: str = Field(default="all")


class FaqListPayload(BaseModel):
    faqs: List[FaqItem]


class UrlIngestPayload(BaseModel):
    url: str = Field(..., min_length=8, max_length=2000)
    role_tag: str = Field(default="general")
    max_pages: int = Field(default=8, ge=1, le=15)


class UrlIngestResponse(BaseModel):
    docs: List[ProjectDocResponse]
    pages_scraped: int
    total_chunks: int


def _get_owned_project(db: Session, project_id: str, owner_id: str) -> Project:
    project = (
        db.query(Project)
        .filter(Project.id == project_id, Project.owner_id == owner_id)
        .first()
    )
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )
    return project


@router.get("/docs", response_model=List[ProjectDocResponse])
def list_docs(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ProjectDocResponse]:
    _get_owned_project(db, project_id, current_user.id)
    docs = (
        db.query(ProjectDoc)
        .filter(ProjectDoc.project_id == project_id)
        .order_by(ProjectDoc.uploaded_at.desc())
        .all()
    )
    return [ProjectDocResponse.model_validate(d) for d in docs]


@router.post(
    "/docs",
    status_code=status.HTTP_201_CREATED,
    response_model=ProjectDocResponse,
)
async def upload_doc(
    project_id: str,
    file: UploadFile = File(...),
    role_tag: str = Form("general"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDocResponse:
    project = _get_owned_project(db, project_id, current_user.id)
    safe_name = sanitize_filename(file.filename or "document.txt")
    file_type = validate_upload_extension(safe_name)

    content_bytes = await file.read()
    max_bytes = studio_settings.max_upload_mb * 1024 * 1024
    if len(content_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum size of {studio_settings.max_upload_mb} MB",
        )

    def _write_upload_sync() -> None:
        raw_docs_dir = get_workspace_dir(project.id) / "raw_docs"
        raw_docs_dir.mkdir(parents=True, exist_ok=True)
        (raw_docs_dir / safe_name).write_bytes(content_bytes)
        manifest = load_manifest(project.id)
        manifest[safe_name] = clean_role
        save_manifest(project.id, manifest)

    clean_role = (role_tag or "general").strip().lower()
    await asyncio.to_thread(_write_upload_sync)

    doc = (
        db.query(ProjectDoc)
        .filter(ProjectDoc.project_id == project.id, ProjectDoc.filename == safe_name)
        .first()
    )
    if doc is None:
        doc = ProjectDoc(
            project_id=project.id,
            filename=safe_name,
            file_type=file_type,
            role_tag=clean_role,
            file_size_bytes=len(content_bytes),
            status="indexing",
        )
        db.add(doc)
    else:
        doc.file_type = file_type
        doc.role_tag = clean_role
        doc.file_size_bytes = len(content_bytes)
        doc.status = "indexing"

    db.commit()
    db.refresh(doc)

    try:
        async with _INGESTION_SEMAPHORE:
            await asyncio.to_thread(reindex_workspace_by_id, project.id)
    except Exception:
        db.rollback()
        doc.status = "error"
        db.commit()
        raise
    db.refresh(doc)
    return ProjectDocResponse.model_validate(doc)


@router.post(
    "/docs/batch",
    status_code=status.HTTP_201_CREATED,
    response_model=List[ProjectDocResponse],
)
async def upload_docs_batch(
    project_id: str,
    files: List[UploadFile] = File(...),
    role_tag: str = Form("general"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ProjectDocResponse]:
    project = _get_owned_project(db, project_id, current_user.id)
    if not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least 1 file is required.",
        )
    if len(files) > 4:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You can upload at most 4 files at once.",
        )

    raw_docs_dir = get_workspace_dir(project.id) / "raw_docs"
    raw_docs_dir.mkdir(parents=True, exist_ok=True)
    max_bytes = studio_settings.max_upload_mb * 1024 * 1024
    clean_role = (role_tag or "general").strip().lower()

    # Validate and read all files before writing any to disk
    prepared_files: List[Tuple[str, str, bytes]] = []
    for f in files:
        safe_name = sanitize_filename(f.filename or "document.txt")
        file_type = validate_upload_extension(safe_name)
        content_bytes = await f.read()
        if len(content_bytes) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"File '{safe_name}' exceeds maximum size of {studio_settings.max_upload_mb} MB",
            )
        prepared_files.append((safe_name, file_type, content_bytes))

    manifest = load_manifest(project.id)
    saved_docs: List[ProjectDoc] = []
    docs_by_name: Dict[str, ProjectDoc] = {}

    for safe_name, file_type, content_bytes in prepared_files:
        (raw_docs_dir / safe_name).write_bytes(content_bytes)
        manifest[safe_name] = clean_role

        doc = docs_by_name.get(safe_name) or (
            db.query(ProjectDoc)
            .filter(ProjectDoc.project_id == project.id, ProjectDoc.filename == safe_name)
            .first()
        )
        if doc is None:
            doc = ProjectDoc(
                project_id=project.id,
                filename=safe_name,
                file_type=file_type,
                role_tag=clean_role,
                file_size_bytes=len(content_bytes),
                status="indexing",
            )
            db.add(doc)
        else:
            doc.file_type = file_type
            doc.role_tag = clean_role
            doc.file_size_bytes = len(content_bytes)
            doc.status = "indexing"
        if safe_name not in docs_by_name:
            docs_by_name[safe_name] = doc
            saved_docs.append(doc)

    save_manifest(project.id, manifest)
    db.commit()

    try:
        async with _INGESTION_SEMAPHORE:
            await asyncio.to_thread(reindex_workspace_by_id, project.id)
    except Exception:
        db.rollback()
        for d in saved_docs:
            d.status = "error"
        db.commit()
        raise
    for d in saved_docs:
        db.refresh(d)
    return [ProjectDocResponse.model_validate(d) for d in saved_docs]


@router.post(
    "/docs/url",
    status_code=status.HTTP_201_CREATED,
    response_model=UrlIngestResponse,
)
async def ingest_url_doc(
    project_id: str,
    payload: UrlIngestPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UrlIngestResponse:
    project = _get_owned_project(db, project_id, current_user.id)
    async with _INGESTION_SEMAPHORE:
        docs = await ingest_website_url(
            db=db,
            project=project,
            url=payload.url,
            role_tag=payload.role_tag,
            max_pages=payload.max_pages,
        )
    doc_responses = [ProjectDocResponse.model_validate(d) for d in docs]
    return UrlIngestResponse(
        docs=doc_responses,
        pages_scraped=len(doc_responses),
        total_chunks=sum(d.chunk_count for d in doc_responses),
    )


@router.delete("/docs/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_doc(
    project_id: str,
    doc_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    project = _get_owned_project(db, project_id, current_user.id)
    doc = (
        db.query(ProjectDoc)
        .filter(ProjectDoc.id == doc_id, ProjectDoc.project_id == project.id)
        .first()
    )
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found",
        )

    file_path = get_workspace_dir(project.id) / "raw_docs" / doc.filename
    if file_path.is_file():
        file_path.unlink()

    manifest = load_manifest(project.id)
    if doc.filename in manifest:
        manifest.pop(doc.filename, None)
        save_manifest(project.id, manifest)

    db.delete(doc)
    db.commit()

    reindex_workspace(db, project)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/reindex")
async def trigger_reindex(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_owned_project(db, project_id, current_user.id)
    async with _INGESTION_SEMAPHORE:
        total_chunks = await asyncio.to_thread(reindex_workspace_by_id, project.id)
    return {"status": "reindexed", "total_chunks": total_chunks}


@router.get("/faqs")
def get_faqs(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_owned_project(db, project_id, current_user.id)
    return {"faqs": get_workspace_faqs(project_id)}


@router.put("/faqs")
def update_faqs(
    project_id: str,
    payload: FaqListPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_owned_project(db, project_id, current_user.id)
    saved = save_workspace_faqs(
        project_id,
        [item.model_dump() for item in payload.faqs],
    )
    return {"faqs": saved}

