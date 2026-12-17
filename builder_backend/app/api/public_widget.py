import asyncio
from collections import defaultdict, deque
import json
import threading
import time
from typing import AsyncGenerator, Deque, Dict, List, Optional, Tuple
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.preview import stream_project_chat
from app.core.database import get_db
from app.core.security import decrypt_env_secrets
from app.models.db_models import Project
from app.services.chat_history_logger import extract_client_ip
from app.services.daily_quota import check_daily_quota
from app.services.kb_service import get_workspace_faqs
from app.services.workspace_manager import _get_bot_config_class

router = APIRouter(prefix="/api/v1/public/widget/{bot_key}", tags=["Public Widget"])

RATE_LIMIT_MINUTE_SECONDS = 60.0
RATE_LIMIT_DAY_SECONDS = 86400.0
_rate_lock = threading.Lock()
_rate_minute_buckets: Dict[Tuple[str, str], Deque[float]] = defaultdict(deque)
_rate_day_buckets: Dict[Tuple[str, str], Deque[float]] = defaultdict(deque)


class PublicWidgetChatRequest(BaseModel):
    user_message: Optional[str] = None
    message: Optional[str] = None
    role: str = Field(default="general")
    language: str = Field(default="en")
    history: List[Dict[str, str]] = Field(default_factory=list)
    session_id: Optional[str] = None


def _extract_request_origin(request: Request) -> str:
    raw = (request.headers.get("origin") or "").strip()
    if not raw:
        raw = (request.headers.get("referer") or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
    return raw.rstrip("/").lower()


def _resolve_published_project(bot_key: str, request: Request, db: Session) -> Project:
    project = (
        db.query(Project)
        .filter(Project.public_bot_key == bot_key)
        .first()
    )
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid bot key",
        )
    if not project.is_published:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This chatbot is currently paused by its administrator.",
        )

    allowed = [str(o).strip().rstrip("/").lower() for o in (project.allowed_origins or []) if str(o).strip()]
    if allowed:
        req_origin = _extract_request_origin(request)
        if not req_origin or req_origin not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Origin not authorized for this chatbot.",
            )
    return project


def _enforce_rate_limit(
    bot_key: str,
    request: Request,
    per_minute: int = 20,
    per_day: int = 200,
) -> None:
    forwarded_parts = [p.strip() for p in (request.headers.get("x-forwarded-for") or "").split(",") if p.strip()]
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    client_ip = (forwarded_parts[0] if forwarded_parts else "") or real_ip or (request.client.host if request.client else "unknown")
    bucket_key = (bot_key, client_ip)
    now = time.monotonic()

    with _rate_lock:
        for buckets, window in (
            (_rate_minute_buckets, RATE_LIMIT_MINUTE_SECONDS),
            (_rate_day_buckets, RATE_LIMIT_DAY_SECONDS),
        ):
            if len(buckets) > 2048:
                stale_keys = [
                    k for k, q in buckets.items()
                    if not q or (now - q[-1]) > window
                ]
                for k in stale_keys:
                    buckets.pop(k, None)

        dq_min = _rate_minute_buckets[bucket_key]
        while dq_min and (now - dq_min[0]) > RATE_LIMIT_MINUTE_SECONDS:
            dq_min.popleft()
        if per_minute > 0 and len(dq_min) >= per_minute:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded (per-minute). Please wait a moment before sending another message.",
            )

        dq_day = _rate_day_buckets[bucket_key]
        while dq_day and (now - dq_day[0]) > RATE_LIMIT_DAY_SECONDS:
            dq_day.popleft()
        if per_day > 0 and len(dq_day) >= per_day:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Daily per-IP rate limit exceeded. Please try again tomorrow.",
            )

        dq_min.append(now)
        dq_day.append(now)


@router.get("/config")
def get_public_widget_config(
    bot_key: str,
    request: Request,
    db: Session = Depends(get_db),
):
    project = _resolve_published_project(bot_key, request, db)
    bot_cfg_cls = _get_bot_config_class()
    cfg = bot_cfg_cls.model_validate(project.config_json)
    payload = cfg.to_public_config()
    payload["tools"] = cfg.tools.model_dump()
    faqs = get_workspace_faqs(project.id)
    payload["faq_items"] = [
        {
            "question": str(item.get("question", "")).strip(),
            "role": str(item.get("role", "all") or "all").strip().lower(),
        }
        for item in faqs
        if str(item.get("question", "")).strip()
    ]
    return JSONResponse(
        content=payload,
        headers={"Cache-Control": "no-store, max-age=0"},
    )


@router.post("/chat/stream")
async def public_widget_chat_stream(
    bot_key: str,
    payload: PublicWidgetChatRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    project = _resolve_published_project(bot_key, request, db)
    bot_cfg_cls = _get_bot_config_class()
    cfg = bot_cfg_cls.model_validate(project.config_json)
    _enforce_rate_limit(
        bot_key,
        request,
        per_minute=cfg.guardrails.rate_limit_per_minute,
        per_day=cfg.guardrails.rate_limit_per_day,
    )
    quota_err = await asyncio.to_thread(
        check_daily_quota,
        project.id,
        cfg.guardrails.max_daily_requests,
        cfg.guardrails.max_daily_tokens,
    )
    if quota_err:
        fallback_msg = (
            cfg.identity.fallback_error_message
            or "I'm having trouble connecting right now. Please try again in a moment."
        )

        async def quota_exceeded_stream() -> AsyncGenerator[str, None]:
            yield f"event: error\ndata: {json.dumps({'error': 'daily_quota_exceeded', 'message': quota_err})}\n\n"
            yield f"event: token\ndata: {json.dumps({'text': fallback_msg})}\n\n"
            yield f"event: done\ndata: {json.dumps({'model': 'quota_guard', 'role': payload.role})}\n\n"

        return StreamingResponse(
            quota_exceeded_stream(),
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    try:
        secrets = decrypt_env_secrets(project.encrypted_env_json)
    except ValueError:
        secrets = {}
    return stream_project_chat(
        project=project,
        raw_cfg=project.config_json,
        query=payload.user_message or payload.message or "",
        role=payload.role,
        history=payload.history,
        secrets=secrets,
        language=payload.language,
        client_ip=extract_client_ip(request),
        session_id=payload.session_id or "",
        source="public_widget",
        origin=_extract_request_origin(request),
    )

