import secrets
from typing import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import studio_settings

engine = create_engine(
    studio_settings.database_url,
    pool_size=10,
    max_overflow=20,
    pool_pre_ping=True,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    import app.models.db_models  # noqa: F401

    Base.metadata.create_all(bind=engine)

    # Idempotent column upgrades for existing PostgreSQL projects tables
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE projects ADD COLUMN IF NOT EXISTS public_bot_key VARCHAR(48);"))
        conn.execute(text("ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;"))
        conn.execute(text("ALTER TABLE projects ADD COLUMN IF NOT EXISTS allowed_origins JSONB NOT NULL DEFAULT '[]'::jsonb;"))
        rows = conn.execute(text("SELECT id FROM projects WHERE public_bot_key IS NULL;")).fetchall()
        for (pid,) in rows:
            conn.execute(
                text("UPDATE projects SET public_bot_key = :pk WHERE id = :pid;"),
                {"pk": f"pk_live_{secrets.token_hex(16)}", "pid": pid},
            )
        conn.execute(text("ALTER TABLE projects ALTER COLUMN public_bot_key SET NOT NULL;"))
        conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_projects_public_bot_key ON projects (public_bot_key);"))

