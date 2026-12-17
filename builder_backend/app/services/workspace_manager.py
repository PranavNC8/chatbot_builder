import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
from typing import Any, Dict

from fastapi import HTTPException, status
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.config import studio_settings
from app.models.db_models import Project

_BOT_CONFIG_CLS = None
_CORE_ENGINE_MOD = None


def _get_core_engine():
    global _CORE_ENGINE_MOD
    if _CORE_ENGINE_MOD is None:
        engine_path = studio_settings.template_dir / "app" / "core_engine.py"
        spec = importlib.util.spec_from_file_location("template_core_engine", str(engine_path))
        if spec is None or spec.loader is None:
            raise RuntimeError(f"Unable to load core_engine from {engine_path}")
        module = importlib.util.module_from_spec(spec)
        sys.modules["template_core_engine"] = module
        spec.loader.exec_module(module)
        _CORE_ENGINE_MOD = module
    return _CORE_ENGINE_MOD


def _get_bot_config_class():
    global _BOT_CONFIG_CLS
    if _BOT_CONFIG_CLS is None:
        bot_config_path = studio_settings.template_dir / "app" / "core" / "bot_config.py"
        spec = importlib.util.spec_from_file_location("template_bot_config", str(bot_config_path))
        if spec is None or spec.loader is None:
            raise RuntimeError(f"Unable to load BotConfig schema from {bot_config_path}")
        module = importlib.util.module_from_spec(spec)
        sys.modules["template_bot_config"] = module
        spec.loader.exec_module(module)
        module.BotConfig.model_rebuild()
        _BOT_CONFIG_CLS = module.BotConfig
    return _BOT_CONFIG_CLS


def get_workspace_dir(project_id: str) -> Path:
    return studio_settings.workspaces_dir / project_id


def load_default_bot_config() -> Dict[str, Any]:
    config_path = studio_settings.template_dir / "config" / "bot_config.json"
    with open(config_path, "r", encoding="utf-8") as f:
        return json.load(f)


def validate_bot_config_dict(config_dict: Dict[str, Any]) -> Dict[str, Any]:
    bot_config_cls = _get_bot_config_class()
    try:
        validated = bot_config_cls.model_validate(config_dict)
        return validated.model_dump()
    except (ValidationError, ValueError) as exc:
        detail = json.loads(exc.json()) if isinstance(exc, ValidationError) else str(exc)
        raise HTTPException(
            status_code=422,
            detail=detail,
        ) from exc


def sync_workspace_config(project_id: str, config_dict: Dict[str, Any]) -> None:
    ws_dir = get_workspace_dir(project_id)
    ws_dir.mkdir(parents=True, exist_ok=True)
    target_path = ws_dir / "bot_config.json"
    fd, tmp_name = tempfile.mkstemp(dir=str(ws_dir), prefix="bot_config.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(config_dict, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp_name, target_path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def init_workspace(project_id: str, config_dict: Dict[str, Any]) -> Path:
    ws_dir = get_workspace_dir(project_id)
    raw_docs_dir = ws_dir / "raw_docs"
    chroma_dir = ws_dir / "chroma_db"

    raw_docs_dir.mkdir(parents=True, exist_ok=True)
    chroma_dir.mkdir(parents=True, exist_ok=True)

    sync_workspace_config(project_id, config_dict)

    manifest_path = raw_docs_dir / "docs_manifest.json"
    if not manifest_path.exists():
        manifest_path.write_text("{}\n", encoding="utf-8")

    faq_path = raw_docs_dir / "general_faq.json"
    if not faq_path.exists():
        faq_path.write_text("[]\n", encoding="utf-8")

    return ws_dir


def delete_workspace(project_id: str) -> None:
    ws_dir = get_workspace_dir(project_id)
    shutil.rmtree(ws_dir, ignore_errors=True)


def generate_unique_slug(db: Session, owner_id: str, name: str) -> str:
    base_slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-") or "chatbot"
    base_slug = base_slug[:100].rstrip("-") or "chatbot"
    candidate = base_slug
    suffix = 2
    while (
        db.query(Project.id)
        .filter(Project.owner_id == owner_id, Project.slug == candidate)
        .first()
        is not None
    ):
        candidate = f"{base_slug}-{suffix}"
        suffix += 1
    return candidate
