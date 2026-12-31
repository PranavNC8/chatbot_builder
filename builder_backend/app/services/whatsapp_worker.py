import asyncio
import re
from datetime import datetime, timedelta, timezone
from weakref import WeakValueDictionary

from app.api.preview import project_chat_events
from app.core.database import SessionLocal
from app.core.security import decrypt_env_secrets
from app.models.db_models import Project, WhatsAppConnection, WhatsAppSession
from app.services import whatsapp_service as wa
from app.services.chat_history_logger import log_chat_turn
from app.services.daily_quota import check_daily_quota
from app.services.workspace_manager import _get_bot_config_class

_sender_locks = WeakValueDictionary()


async def process_message(project_id, phone, message, received):
    sender = str(message["from"])
    async with _sender_locks.setdefault((project_id, sender), asyncio.Lock()):
        try:
            await _reply(project_id, phone, sender, message, received)
        except Exception as exc:
            detail = str(exc) if isinstance(exc, wa.WhatsAppError) else "Unable to process a WhatsApp message."
            with SessionLocal.begin() as db:
                db.query(WhatsAppConnection).filter_by(project_id=project_id).update({"last_error": detail})


def question(message, starters):
    if message.get("type") == "text":
        return message["text"]["body"].strip()
    reply = message.get("interactive", {}).get("button_reply", {})
    match = re.fullmatch(r"starter_([0-9])", reply.get("id", ""))
    if match and int(match[1]) < len(starters):
        return starters[int(match[1])]
    return ""


async def _reply(project_id, phone, sender, message, received):
    with SessionLocal.begin() as db:
        row = db.query(WhatsAppConnection).filter_by(project_id=project_id, enabled=True, phone_number_id=phone).first()
        if not row:
            return
        token = decrypt_env_secrets(row.access_token_encrypted)["value"]
        project = db.get(Project, project_id)
        cfg = _get_bot_config_class().model_validate(project.config_json)
        session = db.query(WhatsAppSession).filter_by(project_id=project_id, wa_id=sender).first()
        if not session:
            session = WhatsAppSession(project_id=project_id, wa_id=sender, history_json=[])
            db.add(session)
        sent = datetime.fromtimestamp(int(message["timestamp"]), timezone.utc) if message.get("timestamp") else received
        session.last_user_msg_at = max(session.last_user_msg_at or sent, min(sent, received))
        db.flush()
        db.expunge_all()

    if datetime.now(timezone.utc) - session.last_user_msg_at >= timedelta(hours=24):
        raise wa.WhatsAppError("The 24-hour reply window has closed.")
    receipt = None
    if row.send_read_receipt:
        receipt = asyncio.create_task(wa.mark_message_read(phone, token, message["id"]))
    try:
        starters = cfg.identity.suggested_questions
        query = question(message, starters)
        limit = cfg.guardrails.max_history_turns * 2
        role = cfg.get_default_role().id
        context = dict(session_id="wa_" + session.id, source="whatsapp", client_ip=session.id, role=role)
        guard = cfg.guardrails
        if not query:
            answer = "Thanks for your message! I can only answer text questions right now."
        elif len(query) > guard.max_message_length:
            answer = f"Please shorten your question to {guard.max_message_length} characters."
        elif await asyncio.to_thread(check_daily_quota, project_id, guard.max_daily_requests, guard.max_daily_tokens):
            answer = cfg.identity.fallback_error_message
        else:
            answer = ""
        cards = []
        if answer:
            await asyncio.to_thread(log_chat_turn, project_id=project_id, channel="whatsapp", origin="",
                                    user_message=query or "[Non-text message]", assistant_response=answer,
                                    resolution_source="guardrail", provider="", model="", latency_ms=0, **context)
        else:
            async for event in project_chat_events(
                project=project, raw_cfg=project.config_json, query=query, history=session.history_json[-limit:],
                secrets=decrypt_env_secrets(project.encrypted_env_json), **context
            ):
                if event["type"] == "token":
                    answer += event["text"]
                elif event["type"] == "tool_card":
                    cards.extend(wa.tool_blocks(event["tools"], cfg.tools))
        chunks = wa.format_for_whatsapp(answer, cards) or [cfg.identity.fallback_error_message]
        for chunk in chunks:
            await wa.send_whatsapp_text(phone, token, sender, chunk)
        with SessionLocal.begin() as db:
            if query:
                turns = [{"role": "user", "content": query}, {"role": "assistant", "content": "\n\n".join(chunks)}]
                db.get(WhatsAppSession, session.id).history_json = (session.history_json + turns)[-limit:]
            db.query(WhatsAppConnection).filter_by(project_id=project_id).update({"last_error": None})
        if row.show_starter_buttons and query.lower().strip("!. ") in {"hi", "hey", "hello", "start"}:
            await wa.send_starters(phone, token, sender, starters)
    finally:
        if receipt:
            await asyncio.gather(receipt, return_exceptions=True)
