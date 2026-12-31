from datetime import datetime, timezone
import secrets
from typing import Any, Dict, List, Optional
import uuid

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _new_uuid() -> str:
    return str(uuid.uuid4())


def _new_public_bot_key() -> str:
    return f"pk_live_{secrets.token_hex(16)}"


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )

    projects: Mapped[List["Project"]] = relationship(
        back_populates="owner",
        cascade="all, delete-orphan",
    )


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        UniqueConstraint("owner_id", "slug", name="uq_owner_project_slug"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    owner_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    config_json: Mapped[Dict[str, Any]] = mapped_column(JSONB, nullable=False)
    encrypted_env_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    public_bot_key: Mapped[str] = mapped_column(
        String(48),
        unique=True,
        index=True,
        nullable=False,
        default=_new_public_bot_key,
    )
    is_published: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    allowed_origins: Mapped[List[str]] = mapped_column(JSONB, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, onupdate=_utc_now, nullable=False
    )

    owner: Mapped["User"] = relationship(back_populates="projects")
    docs: Mapped[List["ProjectDoc"]] = relationship(
        back_populates="project",
        cascade="all, delete-orphan",
    )


class ProjectDoc(Base):
    __tablename__ = "project_docs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("projects.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_type: Mapped[str] = mapped_column(String(16), nullable=False)
    role_tag: Mapped[str] = mapped_column(String(64), default="general", nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    chunk_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    uploaded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utc_now, nullable=False
    )

    project: Mapped["Project"] = relationship(back_populates="docs")



class WhatsAppConnection(Base):
    __tablename__ = "whatsapp_connections"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True)
    enabled: Mapped[bool] = mapped_column(default=False)
    phone_number_id: Mapped[Optional[str]] = mapped_column(String(64))
    waba_id: Mapped[Optional[str]] = mapped_column(String(64))
    access_token_encrypted: Mapped[Optional[str]] = mapped_column(Text)
    app_secret_encrypted: Mapped[Optional[str]] = mapped_column(Text)
    verify_token_encrypted: Mapped[Optional[str]] = mapped_column(Text)
    send_read_receipt: Mapped[bool] = mapped_column(default=True)
    show_starter_buttons: Mapped[bool] = mapped_column(default=False)
    webhook_verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    last_webhook_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[Optional[str]] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now, onupdate=_utc_now)


class WhatsAppProcessedEvent(Base):
    __tablename__ = "whatsapp_processed_events"

    wamid: Mapped[str] = mapped_column(String, primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)


class WhatsAppSession(Base):
    __tablename__ = "whatsapp_sessions"
    __table_args__ = (UniqueConstraint("project_id", "wa_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    wa_id: Mapped[str] = mapped_column(String(32), index=True)
    history_json: Mapped[List[Dict[str, str]]] = mapped_column(JSONB, default=list)
    last_user_msg_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utc_now)
