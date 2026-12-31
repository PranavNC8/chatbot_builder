from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

from app.api.whatsapp import router as whatsapp_router
from app.api.analytics import router as analytics_router
from app.api.auth import router as auth_router
from app.api.kb import router as kb_router
from app.api.preview import router as preview_router
from app.api.projects import router as projects_router
from app.api.public_widget import router as public_widget_router
from app.core.config import studio_settings
from app.core.database import init_db


class PathAwareCORSMiddleware:
    """Allow open CORS on public widget routes while restricting Studio routes."""

    def __init__(self, app: ASGIApp, studio_origins: list[str]) -> None:
        self.public_cors = CORSMiddleware(
            app=app,
            allow_origins=["*"],
            allow_credentials=False,
            allow_methods=["GET", "POST", "OPTIONS"],
            allow_headers=["*"],
        )
        self.studio_cors = CORSMiddleware(
            app=app,
            allow_origins=studio_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            path = scope.get("path", "")
            if path.startswith("/widget/"):
                async def send_no_cache(message):
                    if message["type"] == "http.response.start":
                        headers = [
                            (k, v)
                            for k, v in message.get("headers", [])
                            if k.lower() != b"cache-control"
                        ]
                        headers.append((b"cache-control", b"no-store, max-age=0"))
                        message = {**message, "headers": headers}
                    await send(message)

                await self.public_cors(scope, receive, send_no_cache)
                return
            if path.startswith("/api/v1/public/widget/"):
                await self.public_cors(scope, receive, send)
                return
        await self.studio_cors(scope, receive, send)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Chatbot Builder Studio API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    PathAwareCORSMiddleware,
    studio_origins=studio_settings.cors_origins,
)

app.include_router(auth_router)
app.include_router(projects_router)
app.include_router(kb_router)
app.include_router(preview_router)
app.include_router(public_widget_router)
app.include_router(analytics_router)
app.include_router(whatsapp_router)

widget_dist_dir = studio_settings.template_dir / "widget" / "dist"
if widget_dist_dir.is_dir():
    app.mount("/widget", StaticFiles(directory=str(widget_dist_dir)), name="widget")


@app.get("/health", tags=["System"])
def health():
    return {"status": "ok"}

