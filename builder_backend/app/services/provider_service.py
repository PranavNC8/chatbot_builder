import ipaddress
import socket
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx

PROVIDER_CATALOG: Dict[str, Dict[str, Any]] = {
    "gemini": {
        "label": "Google Gemini",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "requires_api_key": True,
        "placeholder": "AIzaSy...",
    },
    "openai": {
        "label": "OpenAI",
        "base_url": "https://api.openai.com/v1",
        "requires_api_key": True,
        "placeholder": "sk-proj-...",
    },
    "anthropic": {
        "label": "Anthropic Claude",
        "base_url": "https://api.anthropic.com/v1",
        "requires_api_key": True,
        "placeholder": "sk-ant-...",
    },
    "groq": {
        "label": "Groq Cloud",
        "base_url": "https://api.groq.com/openai/v1",
        "requires_api_key": True,
        "placeholder": "gsk_...",
    },
    "openrouter": {
        "label": "OpenRouter",
        "base_url": "https://openrouter.ai/api/v1",
        "requires_api_key": True,
        "placeholder": "sk-or-v1-...",
    },
    "local": {
        "label": "Local Ollama",
        "base_url": "http://localhost:11434/v1",
        "requires_api_key": False,
        "placeholder": "Optional (default: sk-local)",
    },
    "custom": {
        "label": "Custom OpenAI-Compatible",
        "base_url": "",
        "requires_api_key": True,
        "placeholder": "sk-...",
    },
}

_EXCLUDED_MODEL_SUBSTRINGS = (
    "embedding",
    "embed",
    "tts",
    "whisper",
    "transcribe",
    "image",
    "dall-e",
    "sora",
    "veo",
    "realtime",
    "audio",
    "live",
    "moderation",
    "deep-research",
)


def _is_chat_model(model_id: str) -> bool:
    if not model_id or not isinstance(model_id, str):
        return False
    lowered = model_id.strip().lower()
    if not lowered:
        return False
    return not any(sub in lowered for sub in _EXCLUDED_MODEL_SUBSTRINGS)


def _is_disallowed_ip(ip_obj: ipaddress._BaseAddress) -> bool:
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_reserved
        or ip_obj.is_multicast
        or ip_obj.is_unspecified
    )


def _validate_provider_url(provider: str, target_url: str) -> Optional[str]:
    if not target_url:
        return f"Base URL is required for provider '{provider}'."
    parsed = urlparse(target_url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return "Base URL must start with http:// or https:// and include a valid hostname."

    host = parsed.hostname.lower()
    if provider == "local":
        # Local provider allows localhost/127.0.0.1, but still block link-local metadata endpoints
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_link_local or ip.is_multicast:
                return "Link-local or multicast IP addresses are not allowed."
        except ValueError:
            pass
        return None

    if host in ("localhost", "0.0.0.0", "::1") or host.endswith(".local"):
        return f"Private or localhost URLs are not allowed for provider '{provider}'."
    try:
        ip = ipaddress.ip_address(host)
        if _is_disallowed_ip(ip):
            return f"Private IP addresses are not allowed for provider '{provider}'."
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, None)
        except socket.gaierror:
            return f"Could not resolve hostname '{host}'."
        for info in infos:
            addr = info[4][0].split("%")[0]
            try:
                resolved_ip = ipaddress.ip_address(addr)
                if _is_disallowed_ip(resolved_ip):
                    return f"Hostname '{host}' resolves to a private or internal IP address."
            except ValueError:
                continue

    return None


async def fetch_provider_models(
    provider: str,
    api_key: str,
    base_url: Optional[str] = None,
) -> Dict[str, Any]:
    p_key = (provider or "").strip().lower()
    if p_key not in PROVIDER_CATALOG:
        return {
            "ok": False,
            "provider": p_key,
            "models": [],
            "error": f"Unsupported provider '{provider}'.",
        }

    meta = PROVIDER_CATALOG[p_key]
    target_url = (base_url or meta["base_url"] or "").strip().rstrip("/")
    url_err = _validate_provider_url(p_key, target_url)
    if url_err:
        return {"ok": False, "provider": p_key, "models": [], "error": url_err}

    clean_key = (api_key or "").strip()
    if meta["requires_api_key"] and not clean_key:
        return {
            "ok": False,
            "provider": p_key,
            "models": [],
            "error": f"Authentication failed: {meta['label']} requires an API key.",
        }

    headers: Dict[str, str] = {}
    if p_key == "anthropic":
        headers["x-api-key"] = clean_key
        headers["anthropic-version"] = "2023-06-01"
    elif clean_key:
        headers["Authorization"] = f"Bearer {clean_key}"

    models_url = f"{target_url}/models"
    start = time.perf_counter()

    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
            resp = await client.get(models_url, headers=headers)
    except Exception:
        return {
            "ok": False,
            "provider": p_key,
            "models": [],
            "error": f"Connection failed: Could not reach {target_url}",
        }

    latency_ms = int((time.perf_counter() - start) * 1000)

    if resp.status_code in (401, 403):
        return {
            "ok": False,
            "provider": p_key,
            "models": [],
            "error": "Authentication failed: Invalid or unauthorized API key.",
        }

    if resp.status_code != 200:
        return {
            "ok": False,
            "provider": p_key,
            "models": [],
            "error": f"Provider returned HTTP {resp.status_code}.",
        }

    try:
        payload = resp.json()
        raw_items = payload.get("data", []) if isinstance(payload, dict) else []
    except Exception:
        return {
            "ok": False,
            "provider": p_key,
            "models": [],
            "error": "Provider returned invalid JSON response.",
        }

    cleaned_models: List[str] = []
    seen = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        mid = str(item.get("id") or "").strip()
        if p_key == "gemini" and mid.startswith("models/"):
            mid = mid[len("models/") :]
        if _is_chat_model(mid) and mid not in seen:
            seen.add(mid)
            cleaned_models.append(mid)

    cleaned_models.sort()
    return {
        "ok": True,
        "provider": p_key,
        "base_url": target_url,
        "models": cleaned_models,
        "latency_ms": latency_ms,
        "message": f"Connected · {len(cleaned_models)} chat models available",
    }

