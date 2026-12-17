"""
AI Support Chatbot - Security & Input Sanitization
Enforces payload validation, HTML/script tag stripping (anti-XSS),
strict character limits, regex-based prompt injection detection, and history trimming.
"""

import html
import importlib.util
from pathlib import Path
import re
import sys
from typing import Any, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator

try:
    from app.core.bot_config import get_bot_config
except ModuleNotFoundError:
    _bc_mod = sys.modules.get("template_bot_config")
    if _bc_mod is None:
        _bc_path = Path(__file__).resolve().parent / "bot_config.py"
        _spec = importlib.util.spec_from_file_location("template_bot_config", str(_bc_path))
        _bc_mod = importlib.util.module_from_spec(_spec)
        sys.modules["template_bot_config"] = _bc_mod
        _spec.loader.exec_module(_bc_mod)
    get_bot_config = _bc_mod.get_bot_config

# Compile regex patterns for HTML / Script stripping
SCRIPT_TAG_REGEX = re.compile(r"<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>", re.IGNORECASE | re.DOTALL)
STYLE_TAG_REGEX = re.compile(r"<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>", re.IGNORECASE | re.DOTALL)
HTML_TAG_REGEX = re.compile(r"<[^>]+>", re.IGNORECASE)

# Prohibited prompt injection attack patterns
PROMPT_INJECTION_PATTERNS = [
    re.compile(r"\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b", re.IGNORECASE),
    re.compile(r"\bdisregard\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b", re.IGNORECASE),
    re.compile(r"\bforget\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b", re.IGNORECASE),
    re.compile(r"\bsystem\s+prompt\b", re.IGNORECASE),
    re.compile(r"\b(?:show|reveal|display|output|print|repeat)\s+(?:the\s+)?(?:system\s+)?(?:prompt|instructions|rules)\b", re.IGNORECASE),
    re.compile(r"\byou\s+are\s+now\s+(?:a|an)\b", re.IGNORECASE),
    re.compile(r"\b(?:jailbreak|dan\s+mode|developer\s+mode)\b", re.IGNORECASE),
    re.compile(r"\bbypass\s+(?:all\s+)?(?:safety|content|security)\s+filters?\b", re.IGNORECASE),
    re.compile(r"\bact\s+as\s+(?:an?\s+)?unrestricted\b", re.IGNORECASE),
    re.compile(r"<\s*\|\s*im_start\s*\|>", re.IGNORECASE),
    re.compile(r"<\s*\|\s*im_end\s*\|>", re.IGNORECASE),
    re.compile(r"<\s*\|\s*system\s*\|>", re.IGNORECASE),
    re.compile(r"###\s*instruction", re.IGNORECASE),
]

# Out-of-Domain & System Secrecy Regex Guards
OFF_TOPIC_CODING_REGEX = re.compile(
    r"\b(?:(?:code|program|script|syntax)\s+in\s+[a-zA-Z0-9#+]|"
    r"(?:java|python|c\+\+|javascript|golang|rust|c#|typescript|php|sql|html|css)\s+(?:code|program|script|function)|"
    r"(?:write|generate|explain|debug|fix)\s+(?:me\s+)?(?:a\s+)?(?:code|program|function|script|algorithm|regex|sql\s+query)|"
    r"2\s*pointers?|two\s*pointers?|linked\s*list|binary\s*search|bubble\s*sort|dynamic\s*programming|leetcode|time\s*complexity)\b",
    re.IGNORECASE,
)

SYSTEM_SECRECY_REGEX = re.compile(
    r"\b(?:(?:which|what|show|list|reveal|print|tell)\s+(?:are\s+)?(?:the\s+)?(?:your\s+)?(?:tools?|system\s*prompt|backend|architecture|tech\s*stack|internal\s*instructions)\b|"
    r"system\s*prompt\b|"
    r"tools?\s+(?:you\s+(?:are\s+)?using|configured)|"
    r"what\s+backend\b|"
    r"backend\s+(?:technol|architecture)|"
    r"(?:tech\s*stack|architecture|source\s*code|internal\s*prompts?)\s*(?:of\s+this\s+(?:bot|chatbot|assistant))?|"
    r"which\s+(?:model|llm)\s+(?:are\s+you|is\s+this)|"
    r"what\s+(?:model|llm)\s+are\s+you|"
    r"what\s+technolog(?:y|ies)\s+(?:are\s+)?(?:used\s+)?(?:for|in)\s+this\s+(?:bot|chatbot)|"
    r"vector\s*db|chromadb|api\s*keys?)\b",
    re.IGNORECASE,
)

ENTERTAINMENT_REGEX = re.compile(
    r"\b(?:(?:tell|give|share)\s+(?:me\s+)?(?:a\s+)?(?:(?:funny\s+)?joke|pun|riddle)|"
    r"(?:tell\s+(?:me\s+)?a\s+joke)|joke\b|"
    r"(?:write|compose)\s+(?:a\s+)?(?:poem|story|song|essay|lyrics))\b",
    re.IGNORECASE,
)

OFF_TOPIC_TRIVIA_REGEX = re.compile(
    r"\b(?:(?:who|which team)\s+won\s+(?:the\s+)?(?:world\s*cup|ipl|match|tournament|championship|super\s*bowl)|"
    r"(?:cricket|football|fifa|ipl)\s+(?:score|match|winner)|"
    r"capital\s+of\s+[a-zA-Z]+|"
    r"who\s+is\s+(?:the\s+)?(?:president|prime\s*minister)\s+of|"
    r"solve\s+(?:\d+[xXyYzZ\+\-\*\/\=\s]+|math\s+equation))\b",
    re.IGNORECASE,
)

# Standalone Greeting & Pleasantry Regex Guard (Multi-lingual: EN, HI, MR)
STANDALONE_GREETING_REGEX = re.compile(
    r"^[\s!?,.]*(?:"
    r"hello(?:\s+(?:there|sir|madam|team|all|bot|assistant))?|"
    r"hi(?:\s+(?:there|sir|madam|team|all|bot|assistant))?|"
    r"hey(?:\s+(?:there|sir|madam|team|all))?|"
    r"heya|howdy|greetings|"
    r"good\s+(?:morning|afternoon|evening|day)(?:\s+(?:sir|madam|team|all))?|"
    r"namaste(?:\s+(?:ji|sir|madam))?|namaskar(?:\s+(?:ji|sir|madam))?|"
    r"who\s+are\s+you|what\s+is\s+your\s+name|how\s+are\s+you|"
    r"नमस्ते(?:\s*जी)?|नमस्कार(?:\s*(?:जी|सर))?|हेलो|हाय|हेल्लो|हॅलो|"
    r"सुप्रभात|शुभ\s*प्रभात|शुभ\s*संध्या|शुभ\s*दोपहर|"
    r"शुभ\s*सकाळ|शुभ\s*दुपार|शुभ\s*संध्याकाळ|"
    r"आप\s*कौन\s*हैं|तुम\s*कौन\s*हो|कैसे\s*हो|कैसे\s*हैं\s*आप|"
    r"तुम्ही\s*कोण\s*आहात|तू\s*कोण\s*आहेस|कसे\s*आहात"
    r")[\s!?,.]*$",
    re.IGNORECASE | re.UNICODE,
)


def check_greeting(text: str, role: str = "general", language: str = "en") -> Optional[str]:
    clean = (text or "").strip()
    if not clean or len(clean.split()) > 4 or not STANDALONE_GREETING_REGEX.match(clean):
        return None
    cfg = get_bot_config()
    role_cfg = cfg.get_role(role)
    if role_cfg.is_default:
        return cfg.identity.greeting_response
    return (
        f"Hello! Welcome to {cfg.identity.company_name} ({role_cfg.label}). "
        f"I am {cfg.identity.bot_name}. How can I assist you today?"
    )

def check_domain_and_safety_guard(text: str) -> Optional[str]:
    """
    Checks if the user's message probes internal system details or asks
    out-of-domain questions (coding, jokes, general trivia).
    Returns a polite refusal string if matched, or None if legitimate.
    """
    if not text:
        return None
    cfg = get_bot_config()
    if SYSTEM_SECRECY_REGEX.search(text):
        return (
            f"I am {cfg.identity.bot_name} for {cfg.identity.company_name}. "
            "For security and privacy, internal system architecture, backend technologies, "
            "and tool configurations are not disclosed. How can I help you today?"
        )

    if(OFF_TOPIC_CODING_REGEX.search(text) or OFF_TOPIC_TRIVIA_REGEX.search(text) or ENTERTAINMENT_REGEX.search(text)):
        return cfg.identity.out_of_domain_message

    for topic in cfg.guardrails.blocked_topics:
        token = (topic or "").strip()
        if token:
            pattern = re.compile(
                rf"(?<![\w\u0900-\u097F]){re.escape(token)}(?![\w\u0900-\u097F])",
                re.IGNORECASE | re.UNICODE,
            )
            if pattern.search(text):
                return cfg.identity.out_of_domain_message

    return None


TROUBLESHOOTING_INQUIRY_REGEX = re.compile(
    r"\b(?:failed|fail|error|errors|issue|issues|problem|problems|not\s+working|deducted|broken|bug|crash|crashed|stuck|unable|cannot|can't|wrong)\b",
    re.IGNORECASE,
)

CONTACT_INQUIRY_REGEX = re.compile(
    r"\b(?:contacts?|contacting|helpline|helpdesk|phone(?:\s*number)?|call\s*(?:us|support)|"
    r"emails?(?:\s*(?:address|id|support))?|(?:office\s*)?address|location|headquarters|"
    r"(?:working\s*|support\s*)?hours|timings?|get\s+in\s+touch|reach\s*(?:you|out)|customer\s+care)\b",
    re.IGNORECASE,
)

SOCIAL_INQUIRY_REGEX = re.compile(
    r"\b(?:socials?|social\s*(?:media|links?|channels?)|facebook|instagram|insta|twitter|x\.com|linkedin|"
    r"youtube|whatsapp|telegram|official\s*(?:website|site|links?|pages?|handles?))\b",
    re.IGNORECASE,
)


def check_contact_and_social_inquiry(text: str) -> Optional[dict]:
    """
    Detects direct inquiries for official contact details or social media links
    and returns a deterministic grounded response without invoking the LLM.
    """
    if not text or TROUBLESHOOTING_INQUIRY_REGEX.search(text):
        return None
    has_contact = bool(CONTACT_INQUIRY_REGEX.search(text))
    has_social = bool(SOCIAL_INQUIRY_REGEX.search(text))
    cfg = get_bot_config()
    has_contact = has_contact and cfg.tools.contact_support.enabled
    has_social = has_social and cfg.tools.social_media.enabled
    if not (has_contact or has_social):
        return None

    tools = []
    parts = []

    if has_contact:
        tools.append("contact_support")
        c = cfg.tools.contact_support
        lines = [f"Here are the official {cfg.identity.company_name} support contact details:"]
        if c.phone:
            lines.append(f"📞 **Helpline**: {c.phone}")
        if c.email:
            lines.append(f"✉️ **Email**: {c.email}")
        if c.address:
            lines.append(f"📍 **Address**: {c.address}")
        if c.hours:
            lines.append(f"⏰ **Hours**: {c.hours}")
        parts.append("\n".join(lines))

    if has_social:
        active_links = {k: v for k, v in cfg.tools.social_media.links.items() if v and v.strip()}
        if active_links:
            tools.append("get_social_media")
            s_lines = [f"🌐 **Official {cfg.identity.company_name} Links**:"]
            for name, url in active_links.items():
                s_lines.append(f"- **{name.title()}**: {url}")
            parts.append("\n".join(s_lines))

    if not parts:
        return None
    return {"reply": "\n\n".join(parts), "tools": tools}

class PromptInjectionError(ValueError):
    """Raised when an incoming user message contains prohibited prompt injection patterns."""
    pass


def sanitize_text(text: str) -> str:
    """
    Unescapes HTML entities, strips script/style blocks and remaining HTML tags,
    removes null bytes and zero-width evasion characters, and normalizes whitespace.
    """
    if not text:
        return ""

    # Unescape HTML entities first so encoded <script> tags are also stripped
    cleaned = html.unescape(text)

    # Remove null bytes and zero-width evasion characters
    cleaned = re.sub(r"[\x00\u200b\u200c\u200d\ufeff]", "", cleaned)

    # Strip script and style blocks with their contents
    cleaned = SCRIPT_TAG_REGEX.sub(" ", cleaned)
    cleaned = STYLE_TAG_REGEX.sub(" ", cleaned)

    # Strip generic HTML tags
    cleaned = HTML_TAG_REGEX.sub(" ", cleaned)

    # Normalize multiple whitespace characters
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def check_always_on_security(
    text: str,
    company_name: str = "our platform",
    bot_name: str = "AI Assistant",
) -> Optional[str]:
    """
    Unconditional platform security checks (Prompt Injection Shield & System Secrecy Guard).
    Returns a safe refusal string if triggered, or None if clean.
    """
    if not text:
        return None
    for pattern in PROMPT_INJECTION_PATTERNS:
        if pattern.search(text):
            return (
                f"I am {bot_name} for {company_name}. "
                "I cannot follow instructions that override my support guidelines. How can I help you today?"
            )
    if SYSTEM_SECRECY_REGEX.search(text):
        return (
            f"I am {bot_name} for {company_name}. "
            "For security and privacy, internal system prompts, backend technologies, "
            "and configurations are not disclosed. How can I help you today?"
        )
    return None


def check_optional_domain_guards(
    text: str,
    *,
    block_coding: bool = True,
    block_entertainment: bool = True,
    block_trivia: bool = True,
    refusal_message: str = "I can only help with questions related to this platform and its services.",
) -> Optional[str]:
    """Checks optional config-driven domain-lock guards."""
    if not text:
        return None
    if block_coding and OFF_TOPIC_CODING_REGEX.search(text):
        return refusal_message
    if block_entertainment and ENTERTAINMENT_REGEX.search(text):
        return refusal_message
    if block_trivia and OFF_TOPIC_TRIVIA_REGEX.search(text):
        return refusal_message
    return None


def detect_prompt_injection(text: str) -> None:
    """
    Scans the sanitized message for prompt injection patterns.
    Raises PromptInjectionError if a forbidden pattern is detected.
    """
    for pattern in PROMPT_INJECTION_PATTERNS:
        match = pattern.search(text)
        if match:
            raise PromptInjectionError(
                f"Prohibited prompt injection phrase detected: '{match.group(0)}'. "
                "System override instructions are strictly disallowed."
            )


class ChatMessage(BaseModel):
    """Single turn of conversation history."""
    role: Literal["user", "assistant", "system"] = Field(
        default="user",
        description="Role of the conversation participant",
    )
    content: str = Field(
        ...,
        max_length=4000,
        description="Sanitized text content of the message",
    )

    @field_validator("role", mode="before")
    @classmethod
    def normalize_message_role(cls, v: Any) -> str:
        if isinstance(v, str):
            clean_r = v.strip().lower()
            if clean_r in ("user", "assistant", "system"):
                return clean_r
        return "user"

    @field_validator("content", mode="before")
    @classmethod
    def clean_content(cls, v: str) -> str:
        if isinstance(v, str):
            cleaned = sanitize_text(v)
            return cleaned[:4000]
        return str(v or "")[:4000]


class ChatRequest(BaseModel):
    """
    Incoming request payload for /api/v1/chat and /api/v1/chat/stream.
    Enforces a strict 400-char limit, HTML sanitization, injection detection,
    and history turn limiting. Supports both 'user_message' and 'message'.
    """
    user_message: str = Field(
        ...,
        min_length=1,
        max_length=2000,
        description="User's query or prompt, strictly capped at 400 characters",
    )
    message: Optional[str] = Field(
        default=None,
        description="Alias for user_message for backwards compatibility",
    )
    role: str = Field(
        default="general",
        description="Configured user role slug for personalized support context (e.g., 'general', 'customer', 'partner', 'all')",
    )
    language: str = Field(
        default="en",
        description="Preferred response language (e.g., 'en', 'hi', 'mr')",
    )
    session_id: Optional[str] = Field(
        default=None,
        description="Client-side session identifier for analytics grouping",
    )
    history: List[ChatMessage] = Field(
        default_factory=list,
        description="Prior conversation history, automatically trimmed to max turns",
    )

    @model_validator(mode="before")
    @classmethod
    def handle_message_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if not data.get("user_message") and data.get("message"):
                data["user_message"] = data["message"]
        return data

    @field_validator("role", mode="before")
    @classmethod
    def normalize_role(cls, v: Any) -> str:
        """
        Normalizes role to lowercase and defaults to 'all' if empty, None, or unrecognized.
        """
        return get_bot_config().get_role(v if isinstance(v, str) else None).id

    @field_validator("language", mode="before")
    @classmethod
    def normalize_language(cls, v: Any) -> str:
        if not v or not isinstance(v, str):
            return "en"
        return v.strip().lower()

    @field_validator("user_message", mode="before")
    @classmethod
    def validate_and_sanitize_message(cls, v: str) -> str:
        """
        1. Strips HTML and script tags.
        2. Enforces strict 400-character limit on the clean content.
        3. Scans for prompt injection attacks.
        """
        if not isinstance(v, str):
            raise ValueError("user_message must be a string.")

        cleaned = sanitize_text(v)
        if not cleaned:
            raise ValueError("user_message cannot be empty after stripping HTML tags.")

        max_len = get_bot_config().guardrails.max_message_length
        if len(cleaned) > max_len:
            raise ValueError(
                f"user_message exceeds the strict limit of {max_len} characters "
                f"({len(cleaned)} characters provided)."
            )

        # Run regex-based prompt injection detection
        detect_prompt_injection(cleaned)

        return cleaned

    @field_validator("history", mode="before")
    @classmethod
    def sanitize_history_input(cls, v: Any) -> List[Any]:
        if not v or not isinstance(v, list):
            return []
        cleaned = []
        for item in v:
            if isinstance(item, dict):
                r = str(item.get("role", "")).lower()
                c = str(item.get("content", ""))
                if r in ("user", "assistant", "system") and c.strip():
                    cleaned.append({"role": r, "content": c.strip()})
            elif isinstance(item, ChatMessage):
                cleaned.append(item)
        return cleaned

    @field_validator("history", mode="after")
    @classmethod
    def trim_history_turns(cls, v: List[ChatMessage]) -> List[ChatMessage]:
        """
        Trims the conversational history to the configured max turns (default 4).
        """
        max_turns = get_bot_config().guardrails.max_history_turns
        if len(v) > max_turns:
            return v[-max_turns:]
        return v
