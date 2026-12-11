"""
AI Support Chatbot - FastAPI Application Entrypoint
Orchestrates lifespan model preloading, CORS policy, SlowAPI rate limiting,
health monitoring, public config endpoints, and the SSE streaming chat endpoint.
"""

from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from slowapi.util import get_remote_address

from app.api.chat import router as chat_router
from app.core.bot_config import get_bot_config
from app.core.config import BASE_DIR, settings
from app.services.embeddings import EmbeddingSingleton

logging.basicConfig(
    level=logging.INFO if not settings.debug else logging.DEBUG,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("chatbot_app")


# ==============================================================================
# Application Lifespan Context Manager
# ==============================================================================
@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    FastAPI Lifespan Context Manager.
    Preloads the single shared sentence-transformers embedding model into CPU memory
    during startup to ensure zero-latency first-request processing.
    """
    logger.info("Application starting up...")
    logger.info("Preloading EmbeddingSingleton model ('%s') into memory...", settings.embedding_model_name)
    try:
        # Explicitly load model on startup into RAM
        EmbeddingSingleton.get_model()
        logger.info("Embedding model preloaded successfully on CPU.")
    except Exception as exc:
        logger.exception("Failed to preload embedding model during startup: %s", exc)
        raise exc

    yield

    logger.info("Application shutting down cleanly...")


# ==============================================================================
# Rate Limiter Initialization (SlowAPI)
# ==============================================================================
limiter = Limiter(
    key_func=get_remote_address,
    default_limits=[settings.rate_limit_per_minute, settings.rate_limit_per_day],
)

# ==============================================================================
# FastAPI Application Factory
# ==============================================================================
_boot_cfg = get_bot_config()

app = FastAPI(
    title=_boot_cfg.identity.bot_name,
    description=f"Stateless AI Support Chatbot for {_boot_cfg.identity.company_name}.",
    version="1.0.0",
    debug=settings.debug,
    lifespan=lifespan,
)

from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError

# Attach SlowAPI limiter and exception handler
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

@app.exception_handler(RequestValidationError)
async def custom_validation_exception_handler(request: Request, exc: RequestValidationError):
    logger.error("Request validation error (422) on %s %s: %s", request.method, request.url.path, exc)
    return await request_validation_exception_handler(request, exc)

app.add_middleware(SlowAPIMiddleware)

# CORS Policy Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

from fastapi.staticfiles import StaticFiles

# Include API Routers (supports both /api/v1/chat and /api/chat)
app.include_router(chat_router, prefix="/api/v1/chat")
app.include_router(chat_router, prefix="/api/chat")

# Mount widget/dist (or widget fallback) for direct in-browser serving
_widget_dist_dir = BASE_DIR / "widget" / "dist"
_widget_dir = BASE_DIR / "widget"
if _widget_dist_dir.is_dir():
    app.mount("/widget", StaticFiles(directory=str(_widget_dist_dir), html=True), name="widget")
elif _widget_dir.is_dir():
    app.mount("/widget", StaticFiles(directory=str(_widget_dir), html=True), name="widget")


# ==============================================================================
# Public Config & Tools Data Endpoints
# ==============================================================================
@app.get("/api/v1/public/config", tags=["public"])
async def get_public_config():
    """Returns strictly frontend-safe UI, branding, and roles configuration."""
    return get_bot_config().to_public_config()


@app.get("/api/v1/public/tools-data", tags=["public"])
async def get_public_tools_data():
    """Returns safe public tools metadata (contact, social links, app links) for widget cards."""
    return get_bot_config().tools.model_dump()


# ==============================================================================
# Health Check Endpoint
# ==============================================================================
@app.get("/health", tags=["system"])
async def health_check():
    """Returns the operational status of the service."""
    return {"status": "online"}


@app.get("/api/usage", tags=["system"])
async def api_usage_summary():
    """Global usage tracker and model limits telemetry."""
    from app.services.llm_router import get_llm_router
    return get_llm_router().get_status()


@app.get("/", tags=["system"])
async def root():
    """Root metadata endpoint."""
    return {
        "app": get_bot_config().identity.bot_name,
        "status": "online",
        "documentation": "/docs",
        "chat_stream": "/api/v1/chat/stream",
    }

