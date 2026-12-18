from __future__ import annotations

import json
import logging
import os
import re
import threading
from pathlib import Path
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

logger = logging.getLogger(__name__)

HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
ROLE_ID_RE = re.compile(r"^[a-z0-9_-]{2,32}$")

# Default path: template/config/bot_config.json
DEFAULT_CONFIG_PATH = Path(__file__).resolve().parents[2] / "config" / "bot_config.json"


# ---------------------------------------------------------------------------
# Pydantic Schema Models
# ---------------------------------------------------------------------------


class IdentityConfig(BaseModel):
    bot_name: str = Field(default="Support AI Assistant", min_length=1, max_length=80)
    company_name: str = Field(default="Your Company", min_length=1, max_length=100)
    tagline: str = Field(default="Instant AI-powered support", max_length=140)
    welcome_message: str = Field(default="Hi! How can I help you today?", max_length=300)
    placeholder_text: str = Field(default="Ask a question...", max_length=100)
    greeting_response: str = Field(
        default="Hello! How can I help you today?", max_length=500
    )
    system_prompt: str = Field(
        default="You are an official AI support assistant. Answer concisely using only verified context.",
        min_length=10,
        max_length=4000,
    )
    out_of_domain_message: str = Field(
        default="I can only assist with questions related to our platform and support.",
        max_length=500,
    )
    fallback_error_message: str = Field(
        default="I'm having trouble connecting right now. Please try again shortly.",
        max_length=500,
    )
    suggested_questions: List[str] = Field(default_factory=list, max_length=6)


class RoleConfig(BaseModel):
    id: str = Field(..., description="Lowercase slug, e.g., 'general', 'customer', 'partner'")
    label: str = Field(..., min_length=1, max_length=50)
    subtitle: str = Field(default="", max_length=140)
    system_instruction: str = Field(default="", max_length=1500)
    is_default: bool = False

    @field_validator("id")
    @classmethod
    def validate_role_id(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not ROLE_ID_RE.match(normalized):
            raise ValueError(
                "Role id must be 2–32 chars using lowercase letters, numbers, '_' or '-'."
            )
        return normalized


class MessageFormattingConfig(BaseModel):
    preset: Literal["adaptive", "clean_editorial", "structured_cards", "clean_minimal", "compact"] = "adaptive"
    strip_code_fences: bool = True
    enable_section_headers: bool = True
    section_icon: Literal["none", "sparkle", "dot", "chevron", "bar"] = "bar"
    enable_step_cards: bool = True
    enable_bullet_cards: bool = True
    rich_links: bool = True
    defer_tool_cards: bool = True
    smooth_reveal: bool = True
    soft_fade_animation: bool = True
    dashed_section_dividers: bool = False
    accent_badge_color: str = ""

    @field_validator("accent_badge_color")
    @classmethod
    def validate_optional_hex(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            return ""
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError(f"Invalid hex color: {value}")
        return cleaned


class UIConfig(BaseModel):
    primary_color: str = "#1D4ED8"
    accent_color: str = "#10B981"
    bg_color: str = "#FFFFFF"
    surface_color: str = "#F8FAFC"
    text_color: str = "#0F172A"
    logo_data_url: str = Field(default="", max_length=3_000_000)
    launcher_text: str = Field(default="Ask Support AI", max_length=40)
    launcher_style: Literal["morphing_pill", "circle_only", "pill_static"] = (
        "morphing_pill"
    )
    position: Literal["bottom-right", "bottom-left"] = "bottom-right"
    enable_roles: bool = False
    show_role_selector: bool = True
    size_preset: Literal["compact", "standard", "large", "custom"] = "standard"
    window_width_px: int = Field(default=380, ge=320, le=560)
    window_height_px: int = Field(default=580, ge=400, le=780)
    border_radius_px: int = Field(default=16, ge=0, le=32)
    bubble_style: Literal["filled", "outlined", "minimal"] = "filled"
    user_bubble_bg: str = ""
    user_bubble_text: str = ""
    bot_bubble_bg: str = ""
    bot_bubble_text: str = ""
    bubble_radius: int = Field(default=14, ge=0, le=28)
    font_family: Literal["inter", "system", "poppins", "roboto", "mono"] = "inter"
    font_size: Literal["13", "14", "15", "16"] = "14"
    show_bot_avatar: bool = True
    launcher_shape: Literal["circle", "pill", "rounded_square"] = "circle"
    launcher_label: str = Field(default="", max_length=40)
    launcher_icon: Literal["chat", "sparkle", "bot", "headset"] = "chat"
    launcher_pulse: bool = False
    logo_fit: Literal["cover", "contain", "fill"] = "cover"
    logo_position: Literal["center", "top", "bottom", "left", "right"] = "center"
    logo_shape: Literal["circle", "rounded_square", "square"] = "circle"
    logo_bg: str = "transparent"

    card_radius: int = Field(default=12, ge=0, le=28)
    card_border_width: int = Field(default=1, ge=0, le=4)
    card_border_style: Literal["solid", "dashed", "none"] = "solid"
    card_border_color: str = ""

    tool_card_bg: str = ""
    tool_card_text: str = ""
    tool_card_muted_text: str = ""
    tool_card_border_color: str = ""
    tool_card_border_width: int = Field(default=1, ge=0, le=4)
    tool_card_radius: int = Field(default=12, ge=0, le=28)
    tool_card_accent: str = ""
    tool_card_button_text: str = ""
    tool_card_shadow: Literal["none", "sm", "md"] = "none"

    input_style: Literal["outlined", "filled", "underlined"] = "outlined"
    input_bg: str = ""
    input_text: str = ""
    input_placeholder_color: str = ""
    input_border_width: int = Field(default=1, ge=0, le=3)
    input_border_color: str = ""
    input_focus_color: str = ""
    input_radius: int = Field(default=14, ge=0, le=28)
    input_container_bg: str = ""
    input_container_border_top: bool = True
    send_button_shape: Literal["rounded_square", "circle", "pill"] = "rounded_square"
    send_button_bg: str = ""
    send_button_icon_color: str = ""
    message_formatting: MessageFormattingConfig = Field(default_factory=MessageFormattingConfig)

    @field_validator(
        "primary_color", "accent_color", "bg_color", "surface_color", "text_color"
    )
    @classmethod
    def validate_hex_color(cls, value: str) -> str:
        if not HEX_COLOR_RE.match(value.strip()):
            raise ValueError(f"Invalid hex color: {value}")
        return value.strip()

    @field_validator(
        "user_bubble_bg",
        "user_bubble_text",
        "bot_bubble_bg",
        "bot_bubble_text",
        "card_border_color",
        "tool_card_bg",
        "tool_card_text",
        "tool_card_muted_text",
        "tool_card_border_color",
        "tool_card_accent",
        "tool_card_button_text",
        "input_bg",
        "input_text",
        "input_placeholder_color",
        "input_border_color",
        "input_focus_color",
        "input_container_bg",
        "send_button_bg",
        "send_button_icon_color",
    )
    @classmethod
    def validate_optional_ui_hex(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            return ""
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError(f"Invalid hex color: {value}")
        return cleaned

    @field_validator("logo_bg")
    @classmethod
    def validate_logo_bg(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned or cleaned.lower() == "transparent":
            return cleaned.lower() if cleaned else ""
        if not HEX_COLOR_RE.match(cleaned):
            raise ValueError(f"Invalid hex color or 'transparent': {value}")
        return cleaned


class ContactSupportToolConfig(BaseModel):
    enabled: bool = True
    phone: str = ""
    email: str = ""
    hours: str = ""
    address: str = ""
    exclude_keywords: List[str] = Field(default_factory=list)


class SocialMediaToolConfig(BaseModel):
    enabled: bool = True
    links: Dict[str, str] = Field(default_factory=dict)


class AppLinkItem(BaseModel):
    label: str = Field(..., min_length=1, max_length=60)
    url: str = Field(..., min_length=1, max_length=500)
    platform: Literal["web", "android", "ios", "other"] = "web"


class AppLinksToolConfig(BaseModel):
    enabled: bool = False
    items: List[AppLinkItem] = Field(default_factory=list)


class ToolsConfig(BaseModel):
    enable_llm_tool_calling: bool = True
    contact_support: ContactSupportToolConfig = Field(
        default_factory=ContactSupportToolConfig
    )
    social_media: SocialMediaToolConfig = Field(default_factory=SocialMediaToolConfig)
    app_links: AppLinksToolConfig = Field(default_factory=AppLinksToolConfig)


class CalculatorToolConfig(BaseModel):
    enabled: bool = True
    default_currency: Literal["auto", "USD", "INR", "EUR", "GBP"] = "auto"
    rounding_decimals: int = Field(default=2, ge=0, le=6)


class GuardrailsConfig(BaseModel):
    max_message_length: int = Field(default=400, ge=50, le=2000)
    max_history_turns: int = Field(default=4, ge=1, le=20)
    strict_domain_guard: bool = False
    blocked_topics: List[str] = Field(default_factory=list)
    block_coding_requests: bool = True
    block_entertainment: bool = True
    block_off_topic_trivia: bool = True
    off_topic_refusal_message: str = Field(
        default="I can only help with questions related to this platform and its services.",
        max_length=500,
    )
    rate_limit_per_minute: int = Field(default=20, ge=1, le=1000)
    rate_limit_per_day: int = Field(default=200, ge=1, le=50000)
    max_daily_requests: int = Field(default=1000, ge=0, le=100000)
    max_daily_tokens: int = Field(default=250000, ge=0, le=50000000)


class RAGConfig(BaseModel):
    collection_name: str = Field(default="chatbot_knowledge", min_length=3, max_length=63)
    chunk_size_words: int = Field(default=250, ge=50, le=1000)
    chunk_overlap_words: int = Field(default=40, ge=0, le=300)
    rag_top_k: int = Field(default=4, ge=1, le=15)
    faq_cache_threshold: float = Field(default=0.85, ge=0.5, le=0.99)

    @field_validator("collection_name")
    @classmethod
    def validate_collection_name(cls, v: str) -> str:
        import re
        cleaned = v.strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{1,61}[a-zA-Z0-9]$", cleaned):
            raise ValueError(
                "collection_name must be 3-63 chars, start/end with alphanumeric, and contain only [a-zA-Z0-9._-]."
            )
        return cleaned

    @model_validator(mode="after")
    def validate_overlap(self) -> "RAGConfig":
        if self.chunk_overlap_words >= self.chunk_size_words:
            raise ValueError("chunk_overlap_words must be smaller than chunk_size_words.")
        return self


class ModelTarget(BaseModel):
    provider: str = Field(..., min_length=2, max_length=40)
    model: str = Field(..., min_length=1, max_length=120)
    base_url: str = Field(default="", max_length=300)


class LLMRoutingConfig(BaseModel):
    primary: ModelTarget = Field(
        default_factory=lambda: ModelTarget(
            provider="gemini",
            model="gemini-3.5-flash-lite",
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
        )
    )
    enable_fallback: bool = False
    fallback_chain: List[ModelTarget] = Field(default_factory=list, max_length=3)
    temperature: float = Field(default=0.25, ge=0.0, le=2.0)
    timeout_seconds: float = Field(default=15.0, ge=3.0, le=60.0)


class BotConfig(BaseModel):
    schema_version: str = "1.0"
    identity: IdentityConfig = Field(default_factory=IdentityConfig)
    roles: List[RoleConfig] = Field(
        default_factory=lambda: [
            RoleConfig(id="general", label="General Support", is_default=True)
        ]
    )
    ui: UIConfig = Field(default_factory=UIConfig)
    tools: ToolsConfig = Field(default_factory=ToolsConfig)
    calculator_tool: CalculatorToolConfig = Field(default_factory=CalculatorToolConfig)
    # Optional legacy field kept for backwards-compatibility when loading older bot_config.json
    pricing_calculator: Optional[dict] = Field(default=None, exclude=True)
    guardrails: GuardrailsConfig = Field(default_factory=GuardrailsConfig)
    rag: RAGConfig = Field(default_factory=RAGConfig)
    llm_routing: LLMRoutingConfig = Field(default_factory=LLMRoutingConfig)

    @model_validator(mode="after")
    def validate_roles(self) -> "BotConfig":
        if not self.roles:
            self.roles = [
                RoleConfig(id="general", label="General Support", is_default=True)
            ]
            return self

        seen = set()
        for role in self.roles:
            if role.id in seen:
                raise ValueError(f"Duplicate role id in bot_config.json: '{role.id}'")
            seen.add(role.id)

        if not any(r.is_default for r in self.roles):
            self.roles[0].is_default = True
        return self

    def get_default_role(self) -> RoleConfig:
        for role in self.roles:
            if role.is_default:
                return role
        return self.roles[0]

    def get_role(self, role_id: Optional[str]) -> RoleConfig:
        if not role_id or role_id.strip().lower() in ("default", "all"):
            return self.get_default_role()
        normalized = role_id.strip().lower()
        for role in self.roles:
            if role.id == normalized:
                return role
        return self.get_default_role()

    def get_valid_role_ids(self) -> List[str]:
        return [r.id for r in self.roles]

    def to_public_config(self) -> Dict:
        """
        Returns strictly frontend-safe configuration for GET /api/v1/public/config.
        Never exposes system_prompt, role system_instructions, guardrails internals, or RAG thresholds.
        """
        return {
            "bot_name": self.identity.bot_name,
            "company_name": self.identity.company_name,
            "tagline": self.identity.tagline,
            "welcome_message": self.identity.welcome_message,
            "placeholder_text": self.identity.placeholder_text,
            "suggested_questions": self.identity.suggested_questions,
            "max_message_length": self.guardrails.max_message_length,
            "ui": self.ui.model_dump(),
            "roles": [
                {
                    "id": r.id,
                    "label": r.label,
                    "subtitle": r.subtitle,
                    "is_default": r.is_default,
                }
                for r in self.roles
            ],
            "default_role": self.get_default_role().id,
        }


# ---------------------------------------------------------------------------
# Thread-Safe Hot-Reload Loader
# ---------------------------------------------------------------------------


class BotConfigLoader:
    """Loads bot_config.json and automatically hot-reloads whenever file mtime changes."""

    def __init__(self, config_path: Optional[Path] = None) -> None:
        self._lock = threading.RLock()
        self._explicit_path = config_path
        self._cached_config: Optional[BotConfig] = None
        self._cached_mtime: Optional[float] = None
        self._cached_path: Optional[Path] = None

    def _resolve_path(self) -> Path:
        if self._explicit_path is not None:
            return Path(self._explicit_path)
        env_path = os.getenv("BOT_CONFIG_PATH")
        if env_path:
            return Path(env_path).expanduser().resolve()
        return DEFAULT_CONFIG_PATH

    def _load_from_disk(self, path: Path) -> BotConfig:
        if not path.exists():
            logger.warning(
                "bot_config.json not found at %s; falling back to default BotConfig.",
                path,
            )
            return BotConfig()
        raw = json.loads(path.read_text(encoding="utf-8"))
        return BotConfig.model_validate(raw)

    def get(self, force_reload: bool = False) -> BotConfig:
        path = self._resolve_path()
        current_mtime: Optional[float] = path.stat().st_mtime if path.exists() else None

        with self._lock:
            needs_reload = (
                force_reload
                or self._cached_config is None
                or self._cached_path != path
                or self._cached_mtime != current_mtime
            )
            if not needs_reload:
                return self._cached_config  # type: ignore[return-value]

            try:
                loaded = self._load_from_disk(path)
                self._cached_config = loaded
                self._cached_mtime = current_mtime
                self._cached_path = path
                logger.info("Loaded bot_config.json from %s", path)
                return loaded
            except Exception as exc:
                if self._cached_config is not None:
                    logger.error(
                        "Failed to hot-reload %s (%s); keeping previous valid config.",
                        path,
                        exc,
                    )
                    return self._cached_config
                raise RuntimeError(
                    f"Invalid initial bot_config.json at {path}: {exc}"
                ) from exc


_loader = BotConfigLoader()


def get_bot_config(force_reload: bool = False) -> BotConfig:
    """Primary accessor used across FastAPI routes, security, RAG, tools, and LLM router."""
    return _loader.get(force_reload=force_reload)