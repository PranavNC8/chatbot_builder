"""
AI Support Chatbot - Deterministic Tools Sandbox
Provides zero-hallucination, strictly deterministic tools driven by bot_config.json:
1. Official App & Web Portal links (get_app_links)
2. Verified support helpline & contact info (contact_support)
3. Official social media & website links (get_social_media)

Includes OpenAI/Gemini compatible function calling schemas via get_active_tools_schema().
"""

import logging
from typing import Any, Callable, Dict, List, Optional, Union

from app.core.bot_config import get_bot_config

logger = logging.getLogger(__name__)


# ==============================================================================
# Tool 1: App & Portal Download Links
# ==============================================================================
def get_app_links(role: str = "all") -> Dict[str, Any]:
    cfg = get_bot_config()
    if not cfg.tools.app_links.enabled:
        return {"status": "error", "message": "App links tool is disabled."}
    return {
        "status": "success",
        "company": cfg.identity.company_name,
        "items": [item.model_dump() for item in cfg.tools.app_links.items],
    }


# ==============================================================================
# Tool 2: Verified Support & Helpline Details
# ==============================================================================
def contact_support(category: str = "general") -> Dict[str, Any]:
    cfg = get_bot_config()
    c = cfg.tools.contact_support
    if not c.enabled:
        return {"status": "error", "message": "Contact support tool is disabled."}
    return {
        "status": "success",
        "company": cfg.identity.company_name,
        "category": (category or "general").strip().lower(),
        "primary_phone": c.phone,
        "helplines": [c.phone] if c.phone else [],
        "email": c.email,
        "headquarters_address": c.address,
        "working_hours": c.hours,
    }


# ==============================================================================
# Tool 3: Official Social Media Handles & Channel Links
# ==============================================================================
def get_social_media(platform: str = "all") -> Dict[str, Any]:
    cfg = get_bot_config()
    if not cfg.tools.social_media.enabled:
        return {"status": "error", "message": "Social media tool is disabled."}
    active_links = {k: v for k, v in cfg.tools.social_media.links.items() if v and v.strip()}
    clean_p = (platform or "all").strip().lower()
    if clean_p != "all" and clean_p in active_links:
        return {"status": "success", "platform": clean_p, "url": active_links[clean_p]}
    return {"status": "success", "platform": "all", "social_links": active_links}


# ==============================================================================
# Tool Registry & Safe Dispatcher
# ==============================================================================
AVAILABLE_TOOLS: Dict[str, Callable[..., Any]] = {
    "get_app_links": get_app_links,
    "contact_support": contact_support,
    "get_social_media": get_social_media,
}


def execute_tool(tool_name: str, arguments: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Safely dispatches and executes a registered deterministic tool by name.
    """
    args = arguments or {}
    tool_fn = AVAILABLE_TOOLS.get(tool_name)
    if not tool_fn:
        logger.error("Attempted to execute unknown tool: '%s'", tool_name)
        return {
            "status": "error",
            "message": f"Unknown tool '{tool_name}'. Available tools: {list(AVAILABLE_TOOLS.keys())}",
        }

    try:
        import inspect
        sig = inspect.signature(tool_fn)
        accepts_varkw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
        filtered_args = args if accepts_varkw else {k: v for k, v in args.items() if k in sig.parameters}
        logger.info("Executing tool '%s' with args: %s", tool_name, filtered_args)
        return tool_fn(**filtered_args)
    except Exception as exc:
        logger.exception("Error executing tool '%s': %s", tool_name, exc)
        return {
            "status": "error",
            "message": f"Execution error in tool '{tool_name}': {str(exc)}",
        }


# ==============================================================================
# OpenAI / Gemini Function Calling Schemas
# ==============================================================================
TOOL_SCHEMAS: Dict[str, Dict[str, Any]] = {
    "get_app_links": {
        "type": "function",
        "function": {
            "name": "get_app_links",
            "description": (
                "Retrieve official verified download links and web portal URLs. "
                "ALWAYS invoke this tool when the user asks where to download the app, asks for app/portal links, "
                "or wants to install an official app."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "role": {
                        "type": "string",
                        "description": (
                            "The target persona role to fetch links for, or 'all'."
                        ),
                    }
                },
                "required": ["role"],
            },
        },
    },
    "contact_support": {
        "type": "function",
        "function": {
            "name": "contact_support",
            "description": (
                "Retrieve official helpline phone numbers, email address, headquarters address, "
                "and operating hours. ALWAYS invoke this tool when the user asks for customer care, human support, "
                "demo booking, emergency issues, or official company contact details."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "category": {
                        "type": "string",
                        "description": (
                            "Category of inquiry: 'general', 'technical', 'billing', "
                            "'pilot_operations', or 'demo'."
                        ),
                        "enum": ["general", "technical", "billing", "pilot_operations", "demo"],
                        "default": "general",
                    }
                },
                "required": [],
            },
        },
    },
    "get_social_media": {
        "type": "function",
        "function": {
            "name": "get_social_media",
            "description": (
                "Retrieve official verified social media channel links: Facebook, Instagram, LinkedIn, and YouTube. "
                "ALWAYS invoke this tool when the user asks for social media, Facebook, Instagram, LinkedIn, YouTube, "
                "videos, social channels, or community links."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "platform": {
                        "type": "string",
                        "description": (
                            "Target social media platform: 'facebook', 'instagram', 'linkedin', 'youtube', or 'all'."
                        ),
                        "enum": ["facebook", "instagram", "linkedin", "youtube", "all"],
                        "default": "all",
                    }
                },
                "required": [],
            },
        },
    },
}


def get_active_tools_schema() -> List[Dict[str, Any]]:
    cfg = get_bot_config()
    schemas: List[Dict[str, Any]] = []
    if cfg.tools.app_links.enabled:
        schemas.append(TOOL_SCHEMAS["get_app_links"])
    if cfg.tools.contact_support.enabled:
        schemas.append(TOOL_SCHEMAS["contact_support"])
    if cfg.tools.social_media.enabled:
        schemas.append(TOOL_SCHEMAS["get_social_media"])
    return schemas

