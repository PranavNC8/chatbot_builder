import re
from urllib.parse import quote

import httpx

from app.core.config import studio_settings as settings


class WhatsAppError(Exception):
    """Only safe, user-facing details may be passed here."""


def generate_wa_link(phone_number, default_text="") -> str:
    digits = re.sub(r"[^0-9]", "", phone_number)
    return f"https://wa.me/{digits}" + (f"?text={quote(default_text, safe='')}" if default_text else "")


def tool_blocks(names, tools):
    blocks = []
    if "contact_support" in names and tools.contact_support.enabled:
        c = tools.contact_support
        blocks.append("\n".join(filter(None, ["*Support*", c.phone, c.email, c.hours, c.address])))
    if "get_social_media" in names and tools.social_media.enabled:
        blocks.extend(f"{key.title()}: {url}" for key, url in tools.social_media.links.items() if url)
    if "get_app_links" in names and tools.app_links.enabled:
        blocks.extend(f"{item.label}: {item.url}" for item in tools.app_links.items)
    return blocks


def format_for_whatsapp(text: str, tool_cards: list | None = None, max_chars: int = 3800) -> list[str]:
    if max_chars < 1:
        raise ValueError("Invalid message length")
    body = re.sub(r"\A```(?:[\w+-]+[ \t]*\r?\n)?([\s\S]*?)```\Z", r"\1", text.strip()).strip()
    body = re.sub(r"`(https?://[^`\s]+)`", r"\1", body)
    body = re.sub(r"\[([^\]]+)\]\((https?://[^\s)]+)\)", r"\1: \2", body)
    body = re.sub(r"\*\*(.+?)\*\*", r"*\1*", body)
    body = re.sub(r"(?m)^#{1,3}[ \t]+(.+)$", lambda m: "*" + m[1].strip("* ") + "*", body)
    body = "\n\n".join(filter(None, [body, *(tool_cards or [])]))
    chunks = []
    while len(body) > max_chars:
        cut = body.rfind("\n\n", 0, max_chars + 1)
        if cut < 1:
            cut = body.rfind("\n", 0, max_chars + 1)
        if cut < 1:
            cut = body.rfind(" ", 0, max_chars + 1)
        if cut < 1:
            raise WhatsAppError("A single word or URL exceeds the WhatsApp message limit.")
        chunks.append(body[:cut].rstrip())
        body = body[cut:].lstrip()
    return chunks + ([body] if body else [])


async def _post(phone, token, payload):
    version = settings.whatsapp_graph_version.strip()
    if not version:
        raise WhatsAppError("Set WHATSAPP_GRAPH_VERSION on the server.")
    url = f"{settings.whatsapp_graph_base_url.rstrip('/')}/{version}/{phone}/messages"
    try:
        async with httpx.AsyncClient(timeout=settings.whatsapp_request_timeout_sec) as client:
            response = await client.post(url, headers={"Authorization": f"Bearer {token}"},
                                         json={"messaging_product": "whatsapp", **payload})
    except httpx.HTTPError:
        raise WhatsAppError("Could not reach WhatsApp. Check the Graph API settings.") from None
    if not response.is_success:
        try:
            message = response.json()["error"]["message"]
            if isinstance(message, str) and message:
                raise WhatsAppError(message.replace(token, "[redacted]")[:350])
        except (KeyError, TypeError, ValueError):
            pass
        raise WhatsAppError(f"Meta rejected the request (HTTP {response.status_code}).")


async def send_whatsapp_text(phone_number_id, access_token, to_wa_id, body):
    await _post(phone_number_id, access_token, {"to": to_wa_id, "type": "text", "text": {"body": body}})


async def mark_message_read(phone_number_id, access_token, wamid):
    try:
        await _post(phone_number_id, access_token, {"status": "read", "message_id": wamid})
    except WhatsAppError:
        pass


async def send_starters(phone, token, recipient, questions):
    buttons = []
    for i, question in enumerate(questions):
        title = question.strip()[:20]
        if title and not any(b["reply"]["title"] == title for b in buttons):
            buttons.append({"type": "reply", "reply": {"id": f"starter_{i}", "title": title}})
        if len(buttons) == 3:
            break
    if buttons:
        await _post(phone, token, {"to": recipient, "type": "interactive", "interactive": {
            "type": "button", "body": {"text": "Choose a question"},
            "action": {"buttons": buttons},
        }})
