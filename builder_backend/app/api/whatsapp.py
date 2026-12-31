import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.api.preview import _get_owned_project
from app.core.config import studio_settings
from app.core.database import get_db
from app.core.security import decrypt_env_secrets, encrypt_env_secrets, get_current_user
from app.models.db_models import Project, WhatsAppConnection, WhatsAppProcessedEvent
from app.services.whatsapp_service import WhatsAppError, send_whatsapp_text
from app.services.whatsapp_worker import process_message

router = APIRouter(prefix="/api/v1", tags=["WhatsApp"])
ADMIN = "/projects/{project_id}/whatsapp"
HOOK = "/webhooks/whatsapp/{bot_key}"


class Settings(BaseModel):
    enabled: bool | None = None
    phone_number_id: str | None = Field(None, pattern=r"^[0-9]{0,64}$")
    waba_id: str | None = Field(None, pattern=r"^[0-9]{0,64}$")
    access_token: SecretStr | None = None
    app_secret: SecretStr | None = None
    send_read_receipt: bool | None = None
    show_starter_buttons: bool | None = None


class Recipient(BaseModel):
    to: str


def new_token():
    return encrypt_env_secrets({"value": secrets.token_urlsafe(24)})


def owned(project_id: str, response: Response, db: Session = Depends(get_db), user=Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    project = _get_owned_project(db, project_id, user.id)
    row = db.query(WhatsAppConnection).filter_by(project_id=project_id).first()
    if not row:
        db.execute(insert(WhatsAppConnection).values(
            project_id=project_id, verify_token_encrypted=new_token()
        ).on_conflict_do_nothing(index_elements=["project_id"]))
        db.commit()
        row = db.query(WhatsAppConnection).filter_by(project_id=project_id).one()
    return project, row


def describe(project, row):
    return {
        "enabled": row.enabled, "phone_number_id": row.phone_number_id, "waba_id": row.waba_id,
        "callback_url": studio_settings.public_base_url.rstrip("/") + router.prefix + HOOK.format(bot_key=project.public_bot_key),
        "verify_token": decrypt_env_secrets(row.verify_token_encrypted)["value"],
        "has_access_token": bool(row.access_token_encrypted), "has_app_secret": bool(row.app_secret_encrypted),
        "send_read_receipt": row.send_read_receipt, "show_starter_buttons": row.show_starter_buttons,
        "webhook_verified_at": row.webhook_verified_at, "last_webhook_at": row.last_webhook_at,
        "last_error": row.last_error,
    }


@router.get(ADMIN)
def get_settings(pair=Depends(owned)):
    return describe(*pair)


@router.put(ADMIN)
def save_settings(data: Settings, pair=Depends(owned), db: Session = Depends(get_db)):
    project, row = pair
    for field in ("enabled", "send_read_receipt", "show_starter_buttons"):
        if getattr(data, field) is not None:
            setattr(row, field, getattr(data, field))
    for field in ("phone_number_id", "waba_id"):
        if field in data.model_fields_set:
            setattr(row, field, getattr(data, field) or None)
    for field in ("access_token", "app_secret"):
        secret = getattr(data, field)
        if secret and (value := secret.get_secret_value().strip()):
            setattr(row, field + "_encrypted", encrypt_env_secrets({"value": value}))
    row.last_error = None
    db.commit()
    return describe(project, row)


@router.post(ADMIN + "/regenerate-verify-token")
def rotate(pair=Depends(owned), db: Session = Depends(get_db)):
    project, row = pair
    row.verify_token_encrypted = new_token()
    row.webhook_verified_at = None
    db.commit()
    return describe(project, row)


@router.post(ADMIN + "/test")
async def test_send(data: Recipient, pair=Depends(owned), db: Session = Depends(get_db)):
    _, row = pair
    number = re.sub(r"[\s+-]", "", data.to)
    if not re.fullmatch("[0-9]{7,15}", number):
        raise HTTPException(422, "Enter a phone number including country code.")
    if not row.phone_number_id or not row.access_token_encrypted:
        raise HTTPException(400, "Save a phone number ID and access token first.")
    try:
        token = decrypt_env_secrets(row.access_token_encrypted)["value"]
        await send_whatsapp_text(row.phone_number_id, token, number,
                                 "Test message from Chatbot Builder — your WhatsApp connection is working!")
    except (WhatsAppError, ValueError, KeyError) as exc:
        row.last_error = str(exc) if isinstance(exc, WhatsAppError) else "Check your saved credentials."
        db.commit()
        raise HTTPException(502, row.last_error) from None
    row.last_error = None
    db.commit()
    return {"status": "ok"}


def connection(bot_key: str, db: Session = Depends(get_db)):
    row = db.query(WhatsAppConnection).join(Project).filter(Project.public_bot_key == bot_key).first()
    if not row:
        raise HTTPException(403)
    return row


@router.get(HOOK)
def verify(request: Request, row=Depends(connection), db: Session = Depends(get_db)):
    params = request.query_params
    expected = decrypt_env_secrets(row.verify_token_encrypted).get("value")
    if (params.get("hub.mode") != "subscribe" or not expected or "hub.challenge" not in params
            or not hmac.compare_digest(params.get("hub.verify_token", "").encode(), expected.encode())):
        raise HTTPException(403)
    row.webhook_verified_at = datetime.now(timezone.utc)
    db.commit()
    return PlainTextResponse(params["hub.challenge"])


def objects(parent, key):
    items = parent.get(key) if isinstance(parent, dict) else None
    return [item for item in items if isinstance(item, dict)] if isinstance(items, list) else []


@router.post(HOOK)
async def receive(request: Request, tasks: BackgroundTasks, row=Depends(connection), db: Session = Depends(get_db)):
    raw = await request.body()
    secret = decrypt_env_secrets(row.app_secret_encrypted).get("value")
    signature = request.headers.get("X-Hub-Signature-256", "")
    if not secret or not hmac.compare_digest(
        signature.encode(), b"sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest().encode()
    ):
        raise HTTPException(403)
    try:
        payload = json.loads(raw)
    except ValueError:
        raise HTTPException(400, "Invalid JSON") from None

    now = datetime.now(timezone.utc)
    row.last_webhook_at = now
    if row.enabled and row.phone_number_id and row.access_token_encrypted:
        for entry in objects(payload, "entry"):
            if row.waba_id and entry.get("id") != row.waba_id:
                continue
            for change in objects(entry, "changes"):
                value = change.get("value")
                meta = value.get("metadata") if isinstance(value, dict) else None
                if not isinstance(meta, dict) or meta.get("phone_number_id") != row.phone_number_id:
                    continue
                for msg in objects(value, "messages"):
                    wamid = msg.get("id")
                    if not isinstance(wamid, str) or not wamid or not re.fullmatch("[0-9]{1,32}", str(msg.get("from"))):
                        continue
                    claim = insert(WhatsAppProcessedEvent).values(wamid=wamid, project_id=row.project_id)
                    if db.execute(claim.on_conflict_do_nothing().returning(WhatsAppProcessedEvent.wamid)).scalar():
                        tasks.add_task(process_message, row.project_id, row.phone_number_id, msg, now)
    db.commit()
    return {"status": "ok"}
