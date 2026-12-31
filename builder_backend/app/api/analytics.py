import asyncio
import textwrap
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.db_models import Project, User
from app.services.chat_history_logger import aggregate_analytics, get_chat_session, list_chat_sessions

router = APIRouter(prefix="/api/v1/projects/{project_id}", tags=["Analytics"])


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


def _pdf_escape(text: str) -> str:
    ascii_text = text.encode("latin-1", "replace").decode("latin-1")
    return ascii_text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_transcript_pdf(project_name: str, session_doc: dict) -> bytes:
    lines: List[str] = [
        f"Chat Transcript - {project_name}",
        f"Session ID: {session_doc.get('session_id', '')}",
        f"Visitor IP Prefix: {session_doc.get('ip_prefix') or session_doc.get('client_ip', '')} | Source: {session_doc.get('source', '')}",
        f"Started: {session_doc.get('started_at', '')} | Updated: {session_doc.get('updated_at', '')}",
        "-" * 78,
    ]
    for msg in session_doc.get("messages", []):
        turn = msg.get("turn", "")
        ts = msg.get("timestamp", "")
        role = msg.get("role", "general")
        res_src = msg.get("resolution_source", "")
        lat = msg.get("latency_ms", 0)
        lines.append(f"[Turn {turn}] {ts} | role={role} | via={res_src} ({lat}ms)")
        for wrapped in textwrap.wrap(f"User: {msg.get('user_message', '')}", width=86) or ["User:"]:
            lines.append(wrapped)
        for wrapped in textwrap.wrap(f"Bot: {msg.get('assistant_response', '')}", width=86) or ["Bot:"]:
            lines.append(wrapped)
        lines.append("")

    # Paginate at 48 lines per page
    pages: List[List[str]] = [lines[i : i + 48] for i in range(0, max(1, len(lines)), 48)]
    objects: List[bytes] = []

    # 1: Catalog, 2: Pages, 3: Font
    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    page_refs = " ".join(f"{4 + i * 2} 0 R" for i in range(len(pages)))
    objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{page_refs}] /Count {len(pages)} >>\nendobj\n".encode("latin-1"))
    objects.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n")

    for idx, page_lines in enumerate(pages):
        page_obj_num = 4 + idx * 2
        content_obj_num = page_obj_num + 1
        stream_cmds = ["BT", "/F1 9 Tf", "40 755 Td", "14 TL"]
        for line in page_lines:
            stream_cmds.append(f"({_pdf_escape(line)}) Tj T*")
        stream_cmds.append("ET")
        stream_bytes = "\n".join(stream_cmds).encode("latin-1")

        objects.append(
            f"{page_obj_num} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_obj_num} 0 R >>\nendobj\n".encode("latin-1")
        )
        objects.append(
            f"{content_obj_num} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        )

    out = bytearray(b"%PDF-1.4\n")
    offsets: List[int] = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)

    xref_pos = len(out)
    out.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    return bytes(out)


@router.get("/analytics")
async def get_project_analytics(
    project_id: str,
    days: str = "30",
    channel: str = "all",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_owned_project(db, project_id, current_user.id)
    return await asyncio.to_thread(aggregate_analytics, project_id, days=days, channel=channel)


@router.get("/history")
async def get_project_history(
    project_id: str,
    channel: str = "all",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_owned_project(db, project_id, current_user.id)
    sessions = await asyncio.to_thread(list_chat_sessions, project_id, channel)
    return {"sessions": sessions}


@router.get("/history/{file_name}")
@router.get("/analytics/sessions/{file_name}")
async def get_project_chat_session(
    project_id: str,
    file_name: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_owned_project(db, project_id, current_user.id)
    doc = await asyncio.to_thread(get_chat_session, project_id, file_name)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found")
    return doc


@router.get("/history/{file_name}/pdf")
@router.get("/analytics/sessions/{file_name}/pdf")
async def export_chat_session_pdf(
    project_id: str,
    file_name: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_owned_project(db, project_id, current_user.id)
    doc = await asyncio.to_thread(get_chat_session, project_id, file_name)
    if doc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found")

    pdf_bytes = await asyncio.to_thread(_build_transcript_pdf, project.name, doc)
    stem = file_name[:-5] if file_name.endswith(".json") else file_name
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{stem}.pdf"'},
    )

