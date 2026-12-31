import time
import uuid
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from openai import APIConnectionError, APITimeoutError, APIError, AsyncOpenAI, AuthenticationError, RateLimitError
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    decrypt_env_secrets,
    encrypt_env_secrets,
    get_current_user,
)
from app.models.db_models import Project, ProjectDoc, User, WhatsAppConnection, _new_public_bot_key
from app.schemas.projects import (
    ProjectCreateRequest,
    ProjectDetailResponse,
    ProjectSummaryResponse,
    ProjectUpdateRequest,
)
from app.core.url_safety import validate_safe_url
from app.services.provider_service import PROVIDER_CATALOG, fetch_provider_models
from app.services.workspace_manager import (
    delete_workspace,
    generate_unique_slug,
    init_workspace,
    load_default_bot_config,
    sync_workspace_config,
    validate_bot_config_dict,
)

router = APIRouter(prefix="/api/v1/projects", tags=["Projects"])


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


def _to_detail_response(project: Project) -> ProjectDetailResponse:
    try:
        secrets = decrypt_env_secrets(project.encrypted_env_json)
    except ValueError:
        secrets = {}
    return ProjectDetailResponse(
        id=project.id,
        name=project.name,
        slug=project.slug,
        status=project.status,
        public_bot_key=project.public_bot_key,
        is_published=project.is_published,
        allowed_origins=list(project.allowed_origins or []),
        config_json=project.config_json,
        configured_secret_keys=sorted(secrets.keys()),
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


@router.get("", response_model=List[ProjectSummaryResponse])
def list_projects(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ProjectSummaryResponse]:
    rows = (
        db.query(Project, func.count(ProjectDoc.id).label("doc_count"))
        .outerjoin(ProjectDoc, ProjectDoc.project_id == Project.id)
        .filter(Project.owner_id == current_user.id)
        .group_by(Project.id)
        .order_by(Project.updated_at.desc())
        .all()
    )
    return [
        ProjectSummaryResponse(
            id=proj.id,
            name=proj.name,
            slug=proj.slug,
            status=proj.status,
            public_bot_key=proj.public_bot_key,
            is_published=proj.is_published,
            created_at=proj.created_at,
            updated_at=proj.updated_at,
            doc_count=int(doc_count),
        )
        for proj, doc_count in rows
    ]


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    response_model=ProjectDetailResponse,
)
def create_project(
    payload: ProjectCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    clean_name = payload.name.strip()
    if payload.config_json is not None:
        raw_config = payload.config_json
    else:
        raw_config = load_default_bot_config()
        identity = raw_config.setdefault("identity", {})
        identity["company_name"] = clean_name[:100]
        identity["bot_name"] = f"{clean_name[:70]} Assistant"

    validated_config = validate_bot_config_dict(raw_config)
    slug = generate_unique_slug(db, current_user.id, clean_name)

    encrypted_env = (
        encrypt_env_secrets(payload.llm_secrets) if payload.llm_secrets else None
    )

    project = Project(
        owner_id=current_user.id,
        name=clean_name,
        slug=slug,
        config_json=validated_config,
        encrypted_env_json=encrypted_env,
        status="draft",
    )
    db.add(project)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        project.slug = f"{slug[:80]}-{uuid.uuid4().hex[:6]}"
        db.add(project)
        db.commit()
    db.refresh(project)

    init_workspace(project.id, validated_config)
    return _to_detail_response(project)


@router.get("/providers/catalog")
def get_providers_catalog(
    current_user: User = Depends(get_current_user),
):
    return {"providers": PROVIDER_CATALOG}


@router.get("/{project_id}", response_model=ProjectDetailResponse)
def get_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_owned_project(db, project_id, current_user.id)
    return _to_detail_response(project)


@router.put("/{project_id}", response_model=ProjectDetailResponse)
def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_owned_project(db, project_id, current_user.id)

    if payload.name is not None:
        project.name = payload.name.strip()

    validated_config = None
    if payload.config_json is not None:
        validated_config = validate_bot_config_dict(payload.config_json)
        project.config_json = validated_config

    if payload.llm_secrets is not None:
        try:
            existing_secrets = decrypt_env_secrets(project.encrypted_env_json)
        except ValueError:
            existing_secrets = {}
        for key, val in payload.llm_secrets.items():
            clean_key = key.strip()
            if not clean_key:
                continue
            if val == "" or val is None:
                existing_secrets.pop(clean_key, None)
            else:
                existing_secrets[clean_key] = val.strip()
        project.encrypted_env_json = (
            encrypt_env_secrets(existing_secrets) if existing_secrets else None
        )

    if payload.status is not None:
        project.status = payload.status

    if payload.is_published is not None:
        project.is_published = payload.is_published

    if payload.allowed_origins is not None:
        project.allowed_origins = payload.allowed_origins

    db.commit()
    db.refresh(project)
    if validated_config is not None:
        sync_workspace_config(project.id, validated_config)
    return _to_detail_response(project)


@router.post("/{project_id}/rotate-bot-key", response_model=ProjectDetailResponse)
def rotate_bot_key(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetailResponse:
    project = _get_owned_project(db, project_id, current_user.id)
    project.public_bot_key = _new_public_bot_key()
    db.query(WhatsAppConnection).filter_by(project_id=project_id).update({"webhook_verified_at": None})
    db.commit()
    db.refresh(project)
    return _to_detail_response(project)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    project = _get_owned_project(db, project_id, current_user.id)
    pid = project.id
    db.delete(project)
    db.commit()
    delete_workspace(pid)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class ProviderModelsRequest(BaseModel):
    provider: str
    api_key: Optional[str] = None
    secret_slot: Optional[str] = None
    base_url: Optional[str] = None


@router.post("/{project_id}/providers/models")
async def list_provider_models(
    project_id: str,
    payload: ProviderModelsRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_owned_project(db, project_id, current_user.id)
    resolved_key = (payload.api_key or "").strip()
    if not resolved_key and payload.secret_slot:
        try:
            secrets = decrypt_env_secrets(project.encrypted_env_json)
        except ValueError:
            secrets = {}
        resolved_key = (secrets.get(payload.secret_slot.strip()) or "").strip()

    return await fetch_provider_models(
        provider=payload.provider,
        api_key=resolved_key,
        base_url=payload.base_url,
    )


class TestConnectionRequest(BaseModel):
    provider: Literal["gemini", "groq", "openai", "anthropic", "openrouter", "local", "custom"]
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None
    secret_key: Optional[str] = None


@router.post("/{project_id}/test-connection")
async def test_connection(
    project_id: str,
    payload: TestConnectionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_owned_project(db, project_id, current_user.id)
    try:
        secrets = decrypt_env_secrets(project.encrypted_env_json)
    except ValueError:
        secrets = {}

    provider = payload.provider
    meta = PROVIDER_CATALOG.get(provider, {})
    default_models = {
        "gemini": "gemini-3.5-flash-lite",
        "groq": "llama-3.1-8b-instant",
        "openai": "gpt-4o-mini",
        "anthropic": "claude-3-5-haiku-latest",
        "openrouter": "openai/gpt-4o-mini",
        "local": "qwen2.5:7b-instruct",
        "custom": "gpt-4o-mini",
    }
    legacy_key_names = {
        "gemini": "GEMINI_API_KEY",
        "groq": "GROQ_API_KEY",
        "openai": "OPENAI_API_KEY",
        "anthropic": "ANTHROPIC_API_KEY",
        "openrouter": "OPENROUTER_API_KEY",
        "local": "LOCAL_QWEN_API_KEY",
        "custom": "CUSTOM_API_KEY",
    }

    if provider == "local":
        base_url = (payload.base_url or secrets.get("LOCAL_QWEN_BASE_URL") or meta.get("base_url") or "").strip()
    else:
        base_url = (payload.base_url or meta.get("base_url") or "").strip()

    if base_url:
        validate_safe_url(base_url, allow_local=True)

    model = (payload.model or default_models.get(provider, "gpt-4o-mini")).strip()
    explicit_slot = (payload.secret_key or "").strip()
    if explicit_slot:
        resolved_secret = (
            (payload.api_key or "").strip()
            or secrets.get(explicit_slot, "")
            or (secrets.get("PRIMARY_API_KEY", "") if explicit_slot == "PRIMARY_API_KEY" else "")
        ).strip()
    else:
        resolved_secret = (
            (payload.api_key or "").strip()
            or secrets.get(legacy_key_names.get(provider, ""), "")
            or secrets.get("PRIMARY_API_KEY", "")
        ).strip()
    api_key = resolved_secret or ("ollama" if provider == "local" else "")

    if meta.get("requires_api_key", True) and not api_key:
        return {
            "ok": False,
            "provider": provider,
            "error": f"No {provider.upper()} API key provided or saved.",
        }

    start = time.perf_counter()
    try:
        async with AsyncOpenAI(
            base_url=base_url,
            api_key=api_key,
            timeout=10.0,
            max_retries=0,
        ) as client:
            await client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": "Reply with OK"}],
                max_tokens=5,
            )
        latency_ms = int((time.perf_counter() - start) * 1000)
        return {
            "ok": True,
            "provider": provider,
            "model": model,
            "latency_ms": latency_ms,
            "message": "Connected successfully",
        }
    except AuthenticationError:
        return {"ok": False, "provider": provider, "error": "Invalid API key"}
    except RateLimitError:
        return {"ok": False, "provider": provider, "error": "Quota exceeded or rate limited"}
    except (APIConnectionError, APITimeoutError):
        return {"ok": False, "provider": provider, "error": "Connection refused or timed out"}
    except APIError as exc:
        status_code = getattr(exc, "status_code", None)
        if status_code in (401, 403):
            msg = "Invalid API key"
        elif status_code == 429:
            msg = "Quota exceeded"
        elif status_code == 404:
            msg = f"Model '{model}' not found or unavailable for this API key"
        else:
            msg = f"Provider returned error ({status_code or 'unknown'})"
        return {"ok": False, "provider": provider, "error": msg}
    except Exception:
        return {"ok": False, "provider": provider, "error": "Connection failed"}

