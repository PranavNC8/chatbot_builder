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
import re
import time
import uuid
from typing import AsyncGenerator, List, Optional

from pydantic import BaseModel
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.core.security import (
    ChatRequest,
    check_domain_and_safety_guard,
    check_greeting,
    check_contact_and_social_inquiry,
)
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

    # Step 0.5: Instant Greeting Guard (Zero LLM / Zero Token Consumption)
    greeting_reply = check_greeting(
        text=payload.user_message,
        role=payload.role,
        language=payload.language,
    )
    if greeting_reply:
        logger.info("Instant greeting detected: '%s'. Returning tier-0 greeting response.", payload.user_message[:50])

        return StreamingResponse(
            stream_words_sse(
                greeting_reply,
                {"source": "greeting", "model": "tier0:greeting", "role": payload.role},
                resolution_source="tier0_faq",
                model_tag="tier0:greeting",
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # Step 0.6: Instant Grounded Contact & Social Media Guard
    contact_social_reply = check_contact_and_social_inquiry(payload.user_message)
    if contact_social_reply:
        logger.info("Deterministic contact & social media inquiry detected: '%s'", payload.user_message[:50])
        return StreamingResponse(
            stream_words_sse(
                contact_social_reply["reply"],
                {"source": "verified_contact", "model": "tier0:verified_contact", "role": payload.role},
                tools=contact_social_reply["tools"],
                resolution_source="tier0_faq",
                model_tag="tier0:verified_contact",
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # Step 1: Check Tier-0 Semantic FAQ Cache (supports multilingual queries)
    cache_result = faq_cache.check_cache(
        user_query=payload.user_message,
        user_role=payload.role,
    )

    if cache_result and cache_result.get("hit"):
        cached_answer = cache_result.get("answer", "")
        similarity = cache_result.get("similarity", 1.0)
        logger.info(
            "FAQ Cache HIT (similarity=%.4f). Streaming cached answer immediately.",
            similarity,
        )

        return StreamingResponse(
            stream_words_sse(
                cached_answer,
                {"source": "faq_cache", "role": payload.role, "score": similarity},
                resolution_source="tier0_faq",
                model_tag="tier0_faq",
            ),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    # Step 2: Cache MISS -> Retrieve top-K relevant chunks via RAG Engine
    logger.info("FAQ Cache MISS or non-English lang. Retrieving relevant context from RAG vector store...")
    context_chunks = rag_engine.retrieve_context(
        query=payload.user_message,
        user_role=payload.role,
    )

    # Step 3: Stream from Multi-Tier LLM Router with Tool Calling & Language Enforcement
    # Wrap the generator to capture the full answer text and metadata for analytics
    async def streaming_with_analytics() -> AsyncGenerator[str, None]:
        full_answer_parts = []
        active_provider = None
        active_model = None
        fallback_hit = False
        tool_cards_seen = []
        captured_tokens = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
        stream_error = None
        endpoint_count = 0

        try:
            async for sse_line in llm_router.stream_chat(
                user_message=payload.user_message,
                history=payload.history,
                context_chunks=context_chunks,
                role=payload.role,
                language=payload.language,
            ):
                yield sse_line

                # Parse SSE lines to extract metadata for analytics
                for raw_line in sse_line.split("\n"):
                    line = raw_line.strip()
                    if line.startswith("data:"):
                        data_str = line[5:].strip()
                        if not data_str:
                            continue
                        try:
                            parsed = json.loads(data_str)
                        except json.JSONDecodeError:
                            continue

                        if "text" in parsed:
                            full_answer_parts.append(parsed["text"])
                        if "model" in parsed:
                            model_str = str(parsed["model"])
                            active_model = model_str
                            if ":" in model_str:
                                active_provider = model_str.split(":")[0]
                            if model_str == "fallback":
                                fallback_hit = True
                        if "tools" in parsed and isinstance(parsed["tools"], list):
                            tool_cards_seen.extend(parsed["tools"])
                        if "prompt_tokens" in parsed:
                            captured_tokens["prompt_tokens"] = int(parsed.get("prompt_tokens", 0))
                            captured_tokens["completion_tokens"] = int(parsed.get("completion_tokens", 0))
                            captured_tokens["total_tokens"] = captured_tokens["prompt_tokens"] + captured_tokens["completion_tokens"]
                        if "error" in parsed:
                            stream_error = parsed.get("message", str(parsed["error"]))
        except Exception as exc:
            stream_error = str(exc)
            yield f"event: error\ndata: {json.dumps({'error': 'stream_exception', 'message': str(exc)})}\n\n"
        finally:
            status = "error" if stream_error else "success"
            resolution = "error" if stream_error else "llm_rag"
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
        streaming_with_analytics(),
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

