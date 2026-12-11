from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _normalize_origin_list(origins: Optional[List[str]]) -> Optional[List[str]]:
    if origins is None:
        return None
    normalized: List[str] = []
    seen = set()
    for raw in origins:
        if not isinstance(raw, str):
            continue
        item = raw.strip().rstrip("/")
        if not item:
            continue
        parsed = urlparse(item)
        if parsed.scheme and parsed.netloc:
            clean = f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"
        else:
            clean = item.lower()
        if clean not in seen:
            seen.add(clean)
            normalized.append(clean)
    return normalized


class ProjectCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    config_json: Optional[Dict[str, Any]] = None
    llm_secrets: Optional[Dict[str, str]] = None

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v: Any) -> Any:
        return v.strip() if isinstance(v, str) else v


class ProjectUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    config_json: Optional[Dict[str, Any]] = None
    llm_secrets: Optional[Dict[str, Optional[str]]] = None
    status: Optional[Literal["draft", "ready"]] = None
    is_published: Optional[bool] = None
    allowed_origins: Optional[List[str]] = None

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v: Any) -> Any:
        return v.strip() if isinstance(v, str) else v

    @field_validator("allowed_origins", mode="after")
    @classmethod
    def normalize_allowed_origins(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        return _normalize_origin_list(v)


class ProjectSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    slug: str
    status: str
    public_bot_key: str
    is_published: bool
    created_at: datetime
    updated_at: datetime
    doc_count: int = 0


class ProjectDetailResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    slug: str
    status: str
    public_bot_key: str
    is_published: bool
    allowed_origins: List[str]
    config_json: Dict[str, Any]
    configured_secret_keys: List[str]
    created_at: datetime
    updated_at: datetime

