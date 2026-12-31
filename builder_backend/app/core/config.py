from functools import lru_cache
from pathlib import Path
from typing import List, Optional

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent


class StudioSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    whatsapp_graph_version: str = ""
    whatsapp_graph_base_url: str = "https://graph.facebook.com"
    whatsapp_request_timeout_sec: float = Field(default=15, gt=0)
    public_base_url: str = "http://localhost:8002"

    studio_host: str = "0.0.0.0"
    studio_port: int = 8002
    allowed_origins: str = Field(
        default="http://localhost:5173,http://localhost:3000",
        validation_alias=AliasChoices("CORS_ORIGINS", "ALLOWED_ORIGINS"),
    )

    database_url: str = Field(
        default="postgresql+psycopg2://studio_user:studio_pass@localhost:5432/chatbot_studio"
    )

    jwt_secret_key: str = "change-me-to-a-long-random-hex-string"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 60

    fernet_encryption_key: str = ""
    log_ip_salt: str = Field(
        default="dev-ip-salt-change-in-prod",
        validation_alias=AliasChoices("LOG_IP_SALT", "log_ip_salt"),
    )
    max_upload_mb: int = 10
    allow_local_providers: bool = Field(
        default=False,
        validation_alias=AliasChoices("ALLOW_LOCAL_PROVIDERS", "allow_local_providers"),
    )

    workspaces_dir_env: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("WORKSPACES_DIR", "workspaces_dir"),
    )
    template_dir_env: Optional[str] = Field(
        default=None,
        validation_alias=AliasChoices("TEMPLATE_DIR", "template_dir"),
    )

    @property
    def template_dir(self) -> Path:
        if self.template_dir_env:
            return Path(self.template_dir_env)
        return REPO_ROOT / "template"

    @property
    def workspaces_dir(self) -> Path:
        path = Path(self.workspaces_dir_env) if self.workspaces_dir_env else (REPO_ROOT / "workspaces")
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def cors_origins(self) -> List[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache()
def get_studio_settings() -> StudioSettings:
    return StudioSettings()


studio_settings = get_studio_settings()

