"""
AI Support Chatbot - Core Configuration
Loads environment variables and application configurations using Pydantic Settings.
"""

from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List, Union
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Base directory for the repository root
BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    """Application settings and runtime configurations."""

    # Application metadata
    app_name: str = "AI Support Chatbot"
    environment: str = "production"
    debug: bool = False

    # --------------------------------------------------------------------------
    # Tier 1 & Tier 2: LLM Cascades (Cloud Providers)
    # --------------------------------------------------------------------------
    # Gemini Cascade (Tier 1 Primary / Fast)
    gemini_api_key: str = Field(
        default="",
        description="Google Gemini API key for Tier 1 cascade",
    )
    gemini_base_url: str = Field(
        default="https://generativelanguage.googleapis.com/v1beta/openai/",
        description="Base URL for Gemini OpenAI-compatible endpoint",
    )
    gemini_models: List[str] = Field(
        default_factory=lambda: [
            "gemini-3.5-flash-lite",
            "gemini-3-flash-preview",
            "gemini-3.5-flash",
        ],
        description="Single-key multi-model priority cascade for Gemini",
    )

    # Groq Cascade (Tier 2 High-Speed Cloud Fallback)
    groq_api_key: str = Field(
        default="",
        description="Groq API key for Tier 2 fallback cascade",
    )
    groq_base_url: str = Field(
        default="https://api.groq.com/openai/v1",
        description="Base URL for Groq OpenAI-compatible endpoint",
    )
    groq_models: List[str] = Field(
        default_factory=lambda: [
            "qwen/qwen3.8-27b",
            "openai/gpt-oss-120b",
            "openai/gpt-oss-20b",
        ],
        description="Single-key multi-model priority cascade for Groq",
    )

    # --------------------------------------------------------------------------
    # Tier 3: Local GPU Anchor (Zero Cloud Dependency Fallback)
    # --------------------------------------------------------------------------
    local_model_url: str = Field(
        default="http://localhost:11434",
        description="Ollama / local inference server endpoint",
    )
    local_model_name: str = Field(
        default="qwen2.5-coder:14b",
        description="Tier 3 Local GPU Anchor model",
    )
    local_qwen_base_url: str = Field(
        default="http://localhost:11434/v1",
        description="Base URL for Local Qwen/Ollama endpoint",
    )
    local_qwen_api_key: str = Field(
        default="ollama",
        description="API key placeholder for local endpoint",
    )
    local_qwen_models: List[str] = Field(
        default_factory=lambda: [
            "qwen2.5-coder:14b",
            "qwen2.5:7b-instruct",
        ],
        description="Local GPU Anchor fallback models",
    )
    enable_local_fallback: bool = Field(
        default=True,
        description="Allow falling back to Tier 3 local GPU anchor",
    )
    dev_local_primary: bool = Field(
        default=False,
        description="Development flag: if True, routes traffic to Local Ollama model first as primary",
    )

    # --------------------------------------------------------------------------
    # Routing Thresholds & Timeouts
    # --------------------------------------------------------------------------
    llm_timeout_seconds: float = Field(
        default=4.0,
        description="Per-model request timeout before tripping to next cascade model",
    )
    circuit_cooldown_seconds: int = Field(
        default=60,
        description="Cooldown duration in seconds after a provider circuit breaker opens",
    )
    rag_top_k: int = Field(
        default=3,
        description="Top K relevant document chunks to retrieve from RAG vector store",
    )
    faq_cache_threshold: float = Field(
        default=0.82,
        description="Cosine similarity threshold for Tier 0 Semantic FAQ Cache hits",
    )
    log_mask_ip: bool = Field(
        default=False,
        description="When True, mask last IP octet/segment in analytics logs for privacy",
    )
    max_history_turns: int = Field(
        default=4,
        description="Maximum turns of conversational history retained for LLM context",
    )
    max_message_length: int = Field(
        default=400,
        description="Strict character limit for incoming user messages",
    )
    allowed_origins: Union[List[str], str] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://localhost:8000",
            "http://localhost:8001",
            "http://localhost:5173",
            "http://127.0.0.1:8000",
            "http://127.0.0.1:8001",
            "http://127.0.0.1:5173",
            "http://0.0.0.0:8000",
            "http://0.0.0.0:8001",
            "http://0.0.0.0:5173",
        ],
        description="Allowed CORS origins",
    )
    rate_limit_per_minute: str = Field(
        default="10/minute",
        description="Per-IP rate limit per minute",
    )
    rate_limit_per_day: str = Field(
        default="50/day",
        description="Per-IP rate limit per day",
    )

    @field_validator("allowed_origins", mode="after")
    @classmethod
    def parse_allowed_origins(cls, v: Any) -> List[str]:
        if isinstance(v, str):
            if v.startswith("[") and v.endswith("]"):
                import json
                try:
                    return json.loads(v)
                except Exception:
                    pass
            return [origin.strip() for origin in v.split(",") if origin.strip()]
        return list(v)

    # --------------------------------------------------------------------------
    # Deterministic Support Data (Defaults overridden by bot_config.json)
    # --------------------------------------------------------------------------
    support_company_name: str = "Your Company"
    support_headquarters_address: str = ""
    support_helpline_1: str = ""
    support_helpline_2: str = ""
    support_email: str = "support@example.com"
    support_website: str = "https://example.com"
    support_facebook: str = ""
    support_instagram: str = ""
    support_linkedin: str = ""
    support_youtube: str = ""

    # --------------------------------------------------------------------------
    # Embeddings & Storage Paths
    # --------------------------------------------------------------------------
    embedding_model_name: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    faq_data_path: Path = BASE_DIR / "data" / "raw_docs" / "general_faq.json"
    chroma_db_dir: Path = BASE_DIR / "data" / "chroma_db"

    @property
    def deterministic_support_data(self) -> Dict[str, Any]:
        """Returns structured support contact details for deterministic grounding."""
        return {
            "company": self.support_company_name,
            "address": self.support_headquarters_address,
            "primary_phone": self.support_helpline_1,
            "secondary_phone": self.support_helpline_2,
            "helplines": [h for h in [self.support_helpline_1, self.support_helpline_2] if h],
            "email": self.support_email,
            "website": self.support_website,
            "social_media": {
                "facebook": self.support_facebook,
                "instagram": self.support_instagram,
                "linkedin": self.support_linkedin,
                "youtube": self.support_youtube,
            },
        }

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )


@lru_cache()
def get_settings() -> Settings:
    """Returns a cached singleton instance of application settings."""
    return Settings()


def reload_settings() -> Settings:
    """Reloads settings from disk/.env, overriding cached instances and updating the global settings in-place."""
    import os
    import dotenv

    env_file = BASE_DIR / ".env"
    if env_file.exists():
        dotenv_vals = dotenv.dotenv_values(env_file)
        for k, v in dotenv_vals.items():
            if v is not None:
                os.environ[k] = v
        dotenv.load_dotenv(env_file, override=True)
    get_settings.cache_clear()
    new_settings = get_settings()
    global settings
    # Mutate existing singleton instance in place so imported references update immediately
    if "settings" in globals() and settings is not None:
        settings.__dict__.update(new_settings.__dict__)
    else:
        settings = new_settings
    return settings


# Global settings singleton
settings: Settings = get_settings()
