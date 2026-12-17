"""
AI Support Chatbot - Chat Streaming API Router
Provides the primary SSE streaming endpoint for real-time AI assistance:
1. Tier-0 Semantic FAQ Cache check (instant response if cosine similarity >= 0.92)
2. Lightweight RAG context retrieval from ChromaDB
3. Multi-tier LLM fallback streaming with deterministic tool execution
4. Per-session, per-IP analytics logging of every interaction
"""

import asyncio
import json
import logging
import os
import re
import time
import uuid
from typing import AsyncGenerator, List, Optional

from pydantic import BaseModel
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.core.bot_config import get_bot_config
from app.core.config import settings
from app.core.security import (
    ChatRequest,
    check_domain_and_safety_guard,
)
from app.core_engine import run_chat_pipeline
from app.services.analytics_logger import get_analytics_logger
from app.services.faq_cache import FAQSemanticCache, get_faq_cache
from app.services.llm_router import LLMRouter, get_llm_router
from app.services.rag_engine import RAGEngine, get_rag_engine

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])

# Initialize service singletons
faq_cache: FAQSemanticCache = get_faq_cache()
rag_engine: RAGEngine = get_rag_engine()
llm_router: LLMRouter = get_llm_router()
analytics = get_analytics_logger()


@router.post("/stream")
async def chat_stream_endpoint(request: Request, payload: ChatRequest):
    """
    POST /api/v1/chat/stream
    Stateless Server-Sent Events (SSE) streaming endpoint.
    Processes user query via:
    1. Tier-0 Semantic FAQ Cache (returns pre-verified answer at 0 LLM cost if similarity >= 0.92).
    2. Lightweight RAG Engine context retrieval.
    3. Multi-Tier LLM Router streaming with deterministic tool calling.
    Every interaction is logged to per-IP per-session JSON analytics files.
    """
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent", "")
    session_id = payload.session_id or str(uuid.uuid4())
    req_start = time.perf_counter()

    logger.info(
        "Chat request received [role='%s', ip='%s', session='%s']: '%s'",
        payload.role,
        client_ip,
        session_id[:8],
        payload.user_message[:60],
    )

    # ---- Shared analytics logging helper ----
    async def _log_analytics(
        answer: str,
        resolution_source: str,
        provider: Optional[str] = None,
        model_used: Optional[str] = None,
        fallback_triggered: bool = False,
        tool_cards: Optional[List[str]] = None,
        tokens: Optional[dict] = None,
        status: str = "success",
        error: Optional[str] = None,
    ):
        latency_ms = int((time.perf_counter() - req_start) * 1000)
        await analytics.log_interaction(
            session_id=session_id,
            client_ip=client_ip,
            user_agent=user_agent,
            role=payload.role,
            language=payload.language,
            query=payload.user_message,
            answer=answer,
            resolution_source=resolution_source,
            provider=provider,
            model_used=model_used,
            fallback_triggered=fallback_triggered,
            tool_cards=tool_cards or [],
            tokens=tokens or {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
            latency_ms=latency_ms,
            status=status,
            error=error,
        )

    # Helper for streaming static tier-0 responses (domain guard, greetings, FAQ cache, contacts) token-wise
    async def stream_words_sse(
        text: str,
        done_dict: dict,
        tools: list = None,
        resolution_source: str = "tier0_faq",
        model_tag: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        if tools:
            yield f"event: tool_call\ndata: {json.dumps({'tools': tools})}\n\n"
            yield f"event: tool_card\ndata: {json.dumps({'tools': tools})}\n\n"
        tokens = re.findall(r"\S+|\s+", text)
        for tok in tokens:
            yield f"event: token\ndata: {json.dumps({'text': tok})}\n\n"
            await asyncio.sleep(0.012)
        yield f"event: done\ndata: {json.dumps(done_dict)}\n\n"
        # Log the tier-0 interaction after streaming completes
        await _log_analytics(
            answer=text,
            resolution_source=resolution_source,
            model_used=model_tag or resolution_source,
            tool_cards=tools or [],
        )

    # Step 0: Check Domain Lock & System Secrecy Guard
    out_of_domain_reply = check_domain_and_safety_guard(payload.user_message)
    if out_of_domain_reply:
        logger.info("Domain lock / system secrecy guard triggered: '%s'", payload.user_message[:50])

        async def domain_guard_sse_stream() -> AsyncGenerator[str, None]:
            yield f"event: token\ndata: {json.dumps({'text': out_of_domain_reply})}\n\n"
            yield f"event: done\ndata: {json.dumps({'model': 'guardrail:domain_lock', 'role': payload.role})}\n\n"
            await _log_analytics(
                answer=out_of_domain_reply,
                resolution_source="security_guard",
                model_used="guardrail:domain_lock",
            )

        return StreamingResponse(
            domain_guard_sse_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # Step 1-5: Unified Shared Chat Engine (Greeting -> Blocked Topics -> FAQ -> Tools -> RAG -> LLM)
    bot_cfg_dict = get_bot_config().model_dump()
    workspace_paths = {
        "faq_path": settings.faq_data_path,
        "chroma_dir": settings.chroma_db_dir,
    }
    llm_credentials = {
        k: v
        for k, v in os.environ.items()
        if k in (
            "PRIMARY_API_KEY",
            "FALLBACK_1_API_KEY",
            "FALLBACK_2_API_KEY",
            "GEMINI_API_KEY",
            "OPENAI_API_KEY",
            "ANTHROPIC_API_KEY",
            "GROQ_API_KEY",
            "OPENROUTER_API_KEY",
            "LOCAL_QWEN_API_KEY",
            "LOCAL_QWEN_BASE_URL",
        )
        and v
    }

    async def unified_stream() -> AsyncGenerator[str, None]:
        full_answer_parts = []
        active_provider = None
        active_model = None
        fallback_hit = False
        tool_cards_seen = []
        captured_tokens = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
        stream_error = None
        resolution = "llm_rag"

        try:
            async for evt in run_chat_pipeline(
                user_message=payload.user_message,
                history=[h.model_dump() if hasattr(h, "model_dump") else h for h in (payload.history or [])],
                role=payload.role,
                bot_config=bot_cfg_dict,
                workspace_paths=workspace_paths,
                llm_credentials=llm_credentials,
                mode="public",
                language=payload.language,
            ):
                etype = evt.get("type")
                if etype == "token":
                    full_answer_parts.append(evt["text"])
                    yield f"event: token\ndata: {json.dumps({'text': evt['text']})}\n\n"
                elif etype == "tool_card":
                    tool_cards_seen.extend(evt.get("tools", []))
                    yield f"event: tool_call\ndata: {json.dumps({'tools': evt['tools']})}\n\n"
                    yield f"event: tool_card\ndata: {json.dumps({'tools': evt['tools']})}\n\n"
                elif etype == "error":
                    stream_error = evt.get("message", evt.get("error", "error"))
                    yield f"event: error\ndata: {json.dumps({'error': evt['error'], 'message': evt['message']})}\n\n"
                elif etype == "done":
                    yield f"event: done\ndata: {json.dumps({'model': evt['model'], 'role': evt['role']})}\n\n"
                elif etype == "meta":
                    active_provider = evt.get("provider")
                    active_model = evt.get("model")
                    fallback_hit = bool(evt.get("fallback_triggered", False))
                    res_src = evt.get("resolution_source", "")
                    resolution = "tier0_faq" if res_src in ("greeting", "faq_cache", "tool") else ("security_guard" if res_src == "guardrail" else "llm_rag")
                    if evt.get("est_tokens"):
                        captured_tokens["total_tokens"] = int(evt["est_tokens"])
        except Exception as exc:
            stream_error = str(exc)
            yield f"event: error\ndata: {json.dumps({'error': 'stream_exception', 'message': str(exc)})}\n\n"
        finally:
            status = "error" if stream_error else "success"
            if stream_error:
                resolution = "error"
            await _log_analytics(
                answer="".join(full_answer_parts),
                resolution_source=resolution,
                provider=active_provider,
                model_used=active_model,
                fallback_triggered=fallback_hit,
                tool_cards=tool_cards_seen,
                tokens=captured_tokens,
                status=status,
                error=stream_error,
            )

    return StreamingResponse(
        unified_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("", summary="Non-streaming chat endpoint returning JSON {'reply': ...}")
@router.post("/", summary="Non-streaming chat endpoint returning JSON {'reply': ...}")
async def chat_non_streaming_endpoint(request: Request, payload: ChatRequest):
    """
    POST /api/v1/chat or POST /api/chat
    Stateless non-streaming endpoint for standard JSON integrations.
    Returns: {"reply": text, "role": role, "model": model_name}
    """
    start_time = time.time()
    analytics = get_analytics_logger()
    client_ip = request.client.host if request.client else "unknown"
    if "x-forwarded-for" in request.headers:
        client_ip = request.headers["x-forwarded-for"].split(",")[0].strip()
    user_agent = request.headers.get("user-agent", "")
    session_id = payload.session_id or str(uuid.uuid4())

    logger.info(
        "Non-streaming chat request [role='%s', ip='%s']: '%s'",
        payload.role,
        client_ip,
        payload.user_message[:60],
    )

    async def _log(
        answer: str,
        resolution_source: str,
        model_used: str,
        tool_cards: Optional[List[str]] = None,
        status: str = "success",
        error: Optional[str] = None,
    ) -> None:
        latency_ms = int((time.time() - start_time) * 1000)
        await analytics.log_interaction(
            session_id=session_id,
            client_ip=client_ip,
            user_agent=user_agent,
            role=payload.role,
            language=payload.language,
            query=payload.user_message,
            answer=answer,
            resolution_source=resolution_source,
            model_used=model_used,
            tool_cards=tool_cards or [],
            latency_ms=latency_ms,
            status=status,
            error=error,
        )

    # Step 0: Check Domain Lock & System Secrecy Guard
    out_of_domain_reply = check_domain_and_safety_guard(payload.user_message)
    if out_of_domain_reply:
        await _log(out_of_domain_reply, "security_guard", "guardrail:domain_lock")
        return {"reply": out_of_domain_reply, "role": payload.role, "model": "guardrail:domain_lock"}

    # Step 0.5: Instant Greeting Guard (Zero LLM / Zero Token Consumption)
    greeting_reply = check_greeting(
        text=payload.user_message,
        role=payload.role,
        language=payload.language,
    )
    if greeting_reply:
        await _log(greeting_reply, "tier0_faq", "tier0:greeting")
        return {
            "reply": greeting_reply,
            "role": payload.role,
            "model": "tier0:greeting",
            "source": "greeting",
        }

    # Step 0.6: Instant Grounded Contact & Social Media Guard
    contact_social_reply = check_contact_and_social_inquiry(payload.user_message)
    if contact_social_reply:
        await _log(
            contact_social_reply["reply"],
            "tier0_faq",
            "tier0:verified_contact",
            tool_cards=contact_social_reply["tools"],
        )
        return {
            "reply": contact_social_reply["reply"],
            "role": payload.role,
            "model": "tier0:verified_contact",
            "source": "verified_contact",
            "tools": contact_social_reply["tools"],
        }

    # Step 1: Check Tier-0 Semantic FAQ Cache (supports multilingual queries)
    cache_result = faq_cache.check_cache(
        user_query=payload.user_message,
        user_role=payload.role,
    )
    if cache_result and cache_result.get("hit"):
        ans = cache_result.get("answer", "")
        await _log(ans, "tier0_faq", "faq_cache")
        return {
            "reply": ans,
            "role": payload.role,
            "model": "faq_cache",
            "score": cache_result.get("similarity", 1.0),
        }

    # Step 2: Retrieve RAG Context
    context_chunks = rag_engine.retrieve_context(
        query=payload.user_message,
        user_role=payload.role,
    )

    # Step 3: Run LLM Router streaming and assemble complete reply text
    full_reply = ""
    used_model = "unknown"
    stream_error: Optional[str] = None
    async for chunk in llm_router.stream_chat(
        user_message=payload.user_message,
        history=payload.history,
        context_chunks=context_chunks,
        role=payload.role,
        language=payload.language,
    ):
        event_type = None
        for line in chunk.split("\n"):
            line = line.strip()
            if line.startswith("event:"):
                event_type = line[6:].strip()
            elif line.startswith("data:"):
                try:
                    data = json.loads(line[5:].strip())
                    if event_type == "error":
                        stream_error = data.get("message") or data.get("detail") or "All LLM providers failed."
                    elif "text" in data and event_type != "error":
                        full_reply += data["text"]
                    if "model" in data:
                        used_model = data["model"]
                except Exception:
                    pass

    if stream_error:
        await _log(full_reply.strip(), "llm_rag", used_model, status="error", error=stream_error)
        raise HTTPException(status_code=503, detail=stream_error)

    final_reply = full_reply.strip()
    await _log(final_reply, "llm_rag", used_model)
    return {
        "reply": final_reply,
        "role": payload.role,
        "model": used_model,
    }


@router.get("/usage", summary="Real-time model cascade limits, current active model, and session metrics")
async def get_usage_telemetry():
    """Returns live status of current active model, cascade limits, and session metrics."""
    return llm_router.get_status()


@router.post("/circuit-breaker/reset", summary="Reset Circuit Breaker cooldowns for testing")
async def reset_circuit_breaker(model_id: Optional[str] = None):
    """Manually resets circuit breaker cooldowns for all or a specific model."""
    llm_router.circuit_breaker.reset(model_id)
    return {
        "status": "success",
        "message": f"Circuit breaker reset for {'all models' if not model_id else model_id}",
        "usage": llm_router.get_status(),
    }


@router.post("/circuit-breaker/trip", summary="Trip a model into cooldown for testing failover")
async def trip_circuit_breaker(model_id: str):
    """Manually trips a model into cooldown to test failover cascades."""
    llm_router.circuit_breaker.trip(model_id)
    return {
        "status": "success",
        "message": f"Circuit breaker tripped for {model_id}",
        "usage": llm_router.get_status(),
    }


class SetModePayload(BaseModel):
    dev_local_primary: bool


@router.post("/mode", summary="Toggle or set primary mode (Local vs Cloud Gemini)")
async def set_primary_mode(payload: SetModePayload):
    """Sets dev_local_primary in .env and updates the cascade router immediately without restart."""
    llm_router.set_dev_mode(payload.dev_local_primary)
    return {
        "status": "success",
        "dev_local_primary": payload.dev_local_primary,
        "usage": llm_router.get_status(),
    }

