from datetime import datetime, timezone
import json
import os
from pathlib import Path
import tempfile
import threading
from typing import Any, Dict, Optional

from app.services.workspace_manager import get_workspace_dir

_quota_locks_guard = threading.Lock()
_quota_locks: Dict[str, threading.Lock] = {}


def _get_lock(project_id: str) -> threading.Lock:
    with _quota_locks_guard:
        return _quota_locks.setdefault(project_id, threading.Lock())


def _today_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _usage_path(project_id: str) -> Path:
    ws_dir = get_workspace_dir(project_id)
    ws_dir.mkdir(parents=True, exist_ok=True)
    return ws_dir / "daily_usage.json"


def _read_usage_unlocked(project_id: str) -> Dict[str, Any]:
    today = _today_utc()
    path = _usage_path(project_id)
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and data.get("date_utc") == today:
                return {
                    "date_utc": today,
                    "requests_used": int(data.get("requests_used", 0)),
                    "tokens_used": int(data.get("tokens_used", 0)),
                }
        except Exception:
            pass
    return {"date_utc": today, "requests_used": 0, "tokens_used": 0}


def _atomic_write_json(path: Path, data: Dict[str, Any]) -> None:
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=path.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
            f.write("\n")
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def check_daily_quota(
    project_id: str,
    max_daily_requests: int,
    max_daily_tokens: int,
) -> Optional[str]:
    """
    Returns an error reason string if the project's UTC daily request or token cap
    is reached, or None if within quota (0 = unlimited).
    """
    with _get_lock(project_id):
        usage = _read_usage_unlocked(project_id)
        if max_daily_requests > 0 and usage["requests_used"] >= max_daily_requests:
            return f"Daily request cap reached ({usage['requests_used']}/{max_daily_requests})."
        if max_daily_tokens > 0 and usage["tokens_used"] >= max_daily_tokens:
            return f"Daily token cap reached ({usage['tokens_used']}/{max_daily_tokens})."
    return None


def record_daily_usage(project_id: str, tokens_delta: int) -> Dict[str, Any]:
    """Atomically increments daily request and token counters for a project."""
    with _get_lock(project_id):
        usage = _read_usage_unlocked(project_id)
        usage["requests_used"] += 1
        usage["tokens_used"] += max(1, int(tokens_delta))
        _atomic_write_json(_usage_path(project_id), usage)
        return usage
