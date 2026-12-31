import asyncio
import json
import logging
import time
from typing import Any, AsyncGenerator, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import decrypt_env_secrets, get_current_user
from app.core.url_safety import validate_safe_url
from app.models.db_models import Project, User
from app.services.chat_history_logger import extract_client_ip, log_chat_turn
from app.services.daily_quota import record_daily_usage
from app.services.kb_service import embed_texts
from app.services.workspace_manager import (
    _get_bot_config_class,
    _get_core_engine,
    get_workspace_dir,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/projects/{project_id}/preview", tags=["Live Preview"])


class PreviewChatRequest(BaseModel):
    user_message: Optional[str] = None
    message: Optional[str] = None
    role: str = Field(default="general")
    language: str = Field(default="en")
    history: List[Dict[str, str]] = Field(default_factory=list)
    session_id: Optional[str] = None
    config_override: Optional[Dict[str, Any]] = None
    secrets_override: Optional[Dict[str, str]] = None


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


@router.get("/config")
def get_preview_config(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_owned_project(db, project_id, current_user.id)
    bot_cfg_cls = _get_bot_config_class()
    cfg = bot_cfg_cls.model_validate(project.config_json)
    return cfg.to_public_config()


def project_chat_events(
    project: Project,
    raw_cfg: Dict[str, Any],
    query: str,
    role: str,
    history: List[Dict[str, str]],
    secrets: Dict[str, str],
    language: str = "en",
    client_ip: str = "127.0.0.1",
    session_id: str = "",
    source: str = "studio_preview",
    origin: str = "",
) -> AsyncGenerator[dict, None]:
    bot_cfg_cls = _get_bot_config_class()
    try:
        cfg = bot_cfg_cls.model_validate(raw_cfg)
    except (ValidationError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid config_override: {exc}")

    clean_query = (query or "").strip()
    if not clean_query:
        raise HTTPException(status_code=422, detail="user_message cannot be empty")
    if len(clean_query) > cfg.guardrails.max_message_length:
        raise HTTPException(
            status_code=422,
            detail=f"user_message exceeds max length of {cfg.guardrails.max_message_length}",
        )

    active_role = cfg.get_role(role).id
    ws_dir = get_workspace_dir(project.id)
    workspace_paths = {
        "faq_path": ws_dir / "raw_docs" / "general_faq.json",
        "chroma_dir": ws_dir / "chroma_db",
    }
    mode = "preview" if source == "studio_preview" else "public"
    engine = _get_core_engine()

    async def event_generator() -> AsyncGenerator[dict, None]:
        t_start = time.perf_counter()

        async for evt in engine.run_chat_pipeline(
            user_message=clean_query,
            history=history,
            role=active_role,
            bot_config=raw_cfg,
            workspace_paths=workspace_paths,
            llm_credentials=secrets,
            mode=mode,
            language=language,
            embed_fn=embed_texts,
            url_validator=lambda u: validate_safe_url(u, allow_local=True),
        ):
            etype = evt.get("type")
            if etype == "meta" and source in ("public_widget", "whatsapp"):
                res_src = evt.get("resolution_source", "")
                turn_status = evt.get("status", "success")
                if res_src == "llm" and turn_status == "success" and evt.get("est_tokens"):
                    try:
                        await asyncio.to_thread(record_daily_usage, project.id, int(evt["est_tokens"]))
                    except Exception as quota_exc:
                        logger.warning("Failed to record daily usage for %s: %s", project.id, quota_exc)
                try:
                    await asyncio.to_thread(
                        log_chat_turn,
                        project_id=project.id,
                        client_ip=client_ip,
                        session_id=session_id,
                        source=source,
                        channel="whatsapp" if source == "whatsapp" else "web",
                        origin=origin,
                        role=active_role,
                        user_message=clean_query,
                        assistant_response=evt.get("assistant_response", ""),
                        resolution_source=res_src,
                        provider=evt.get("provider", ""),
                        model=evt.get("model", ""),
                        latency_ms=int((time.perf_counter() - t_start) * 1000),
                        rag_chunks_used=int(evt.get("rag_chunks_used", 0)),
                        fallback_triggered=bool(evt.get("fallback_triggered", False)),
                        status=turn_status,
                        error_detail="" if source == "whatsapp" else evt.get("error_detail", ""),
                    )
                except Exception as log_exc:
                    logger.warning("Failed to log chat turn for %s: %s", project.id, log_exc)

            yield evt

    return event_generator()


def stream_project_chat(**kwargs) -> StreamingResponse:
    events = project_chat_events(**kwargs)

    async def event_generator():
        async for evt in events:
            etype = evt.get("type")
            if etype == "token":
                yield f"event: token\ndata: {json.dumps({'text': evt['text']})}\n\n"
            elif etype == "tool_card":
                yield f"event: tool_card\ndata: {json.dumps({'tools': evt['tools']})}\n\n"
            elif etype == "error":
                yield f"event: error\ndata: {json.dumps({'error': evt['error'], 'message': evt['message']})}\n\n"
            elif etype == "done":
                yield f"event: done\ndata: {json.dumps({'model': evt['model'], 'role': evt['role']})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/stream")
async def preview_stream(
    project_id: str,
    payload: PreviewChatRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = _get_owned_project(db, project_id, current_user.id)
    raw_cfg = payload.config_override if payload.config_override is not None else project.config_json
    try:
        secrets = decrypt_env_secrets(project.encrypted_env_json)
    except ValueError:
        secrets = {}
    if payload.secrets_override:
        for k, v in payload.secrets_override.items():
            if k and isinstance(v, str) and v.strip():
                secrets[k.strip()] = v.strip()

    return stream_project_chat(
        project=project,
        raw_cfg=raw_cfg,
        query=payload.user_message or payload.message or "",
        role=payload.role,
        history=payload.history,
        secrets=secrets,
        language=payload.language,
        client_ip=extract_client_ip(request),
        session_id=payload.session_id or "",
        source="studio_preview",
        origin=request.headers.get("origin") or "",
    )
