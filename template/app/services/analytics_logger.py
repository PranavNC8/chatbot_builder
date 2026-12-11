"""
AI Support Chatbot - Per-IP, Per-Session JSON Chat Analytics Logger

Stores every user interaction to data/chat_logs/ as structured JSON files:
- One file per session per IP, e.g. 103_21_45_67.json, 103_21_45_67(1).json, ...
- Atomic writes via tmp file + os.replace() to prevent corruption.
- Async-safe with per-file asyncio.Lock.
"""

import asyncio
import json
import logging
import os
import re
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional
import uuid

from app.core.config import BASE_DIR, get_settings

logger = logging.getLogger(__name__)

# IST timezone offset (UTC+5:30)
IST = timezone(timedelta(hours=5, minutes=30))

# Directory for chat logs
CHAT_LOGS_DIR = BASE_DIR / "data" / "chat_logs"


def _now_ist_iso() -> str:
    """Returns the current time in IST as ISO-8601 string."""
    return datetime.now(IST).isoformat()


def _sanitize_ip_for_filename(ip: str) -> str:
    """
    Sanitizes an IP address (IPv4 or IPv6) for safe cross-platform filenames.
    Replaces dots and colons with underscores.
    Examples:
      '103.21.45.67'   -> '103_21_45_67'
      '::1'            -> '__1'
      '2001:db8::1'    -> '2001_db8__1'
    """
    if not ip:
        return "unknown"
    # Replace colons (IPv6) and dots (IPv4) with underscores
    sanitized = ip.replace(":", "_").replace(".", "_")
    # Remove any characters not safe for filenames
    sanitized = re.sub(r"[^a-zA-Z0-9_\-]", "", sanitized)
    return sanitized or "unknown"


def _mask_ip(ip: str) -> str:
    """
    Masks the last octet (IPv4) or last segment (IPv6) for privacy.
    '103.21.45.67' -> '103.21.45.xxx'
    '2001:db8::1'  -> '2001:db8::xxxx'
    """
    if not ip:
        return "unknown"
    if ":" in ip:
        # IPv6: mask last segment
        parts = ip.rsplit(":", 1)
        return f"{parts[0]}:xxxx" if len(parts) == 2 else ip
    if "." in ip:
        # IPv4: mask last octet
        parts = ip.rsplit(".", 1)
        return f"{parts[0]}.xxx" if len(parts) == 2 else ip
    return ip


class AnalyticsLogger:
    """
    Thread-safe, async-safe per-IP per-session JSON chat analytics logger.
    """

    def __init__(self):
        self._session_file_map: Dict[str, Path] = {}
        self._file_locks: Dict[str, asyncio.Lock] = {}
        # Ensure logs directory exists
        CHAT_LOGS_DIR.mkdir(parents=True, exist_ok=True)
        logger.info("AnalyticsLogger initialized. Logs dir: %s", CHAT_LOGS_DIR)

    def _get_lock(self, filepath: str) -> asyncio.Lock:
        """Returns a per-file asyncio.Lock (creates one if needed)."""
        if filepath not in self._file_locks:
            self._file_locks[filepath] = asyncio.Lock()
        return self._file_locks[filepath]

    def _resolve_file(self, session_id: str, ip_safe: str) -> Path:
        """
        Resolves the JSON log file for a given session_id and sanitized IP.

        Rules:
        1. If session_id already has a mapped file, return it.
        2. Scan existing files on disk for this IP if the mapping was lost (server restart).
        3. If <ip>.json doesn't exist yet, create it.
        4. If <ip>.json exists but belongs to a different session, find the next
           unused sequential suffix: <ip>(1).json, <ip>(2).json, etc.
        """
        # 1. Check in-memory map
        if session_id in self._session_file_map:
            return self._session_file_map[session_id]

        base_file = CHAT_LOGS_DIR / f"{ip_safe}.json"

        # 2. Scan existing files for this IP to recover mapping after restart
        # Check if any existing file already has this session_id
        pattern_prefix = ip_safe
        for path in sorted(CHAT_LOGS_DIR.glob(f"{pattern_prefix}*.json")):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if data.get("session_id") == session_id:
                    self._session_file_map[session_id] = path
                    return path
            except (json.JSONDecodeError, OSError):
                continue

        # 3. If base file doesn't exist, use it
        if not base_file.exists():
            self._session_file_map[session_id] = base_file
            return base_file

        # 4. Base file exists with a different session. Find next unused suffix.
        idx = 1
        while True:
            candidate = CHAT_LOGS_DIR / f"{ip_safe}({idx}).json"
            if not candidate.exists():
                self._session_file_map[session_id] = candidate
                return candidate
            # Check if this candidate file belongs to our session_id
            try:
                with open(candidate, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if data.get("session_id") == session_id:
                    self._session_file_map[session_id] = candidate
                    return candidate
            except (json.JSONDecodeError, OSError):
                pass
            idx += 1

    def _atomic_write(self, filepath: Path, data: dict) -> None:
        """Writes JSON data atomically via a .tmp file + os.replace()."""
        tmp_path = filepath.with_suffix(".tmp")
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False, default=str)
        os.replace(str(tmp_path), str(filepath))

    async def log_interaction(
        self,
        *,
        session_id: str,
        client_ip: str,
        user_agent: str = "",
        role: str = "general",
        language: str = "en",
        query: str = "",
        answer: str = "",
        resolution_source: str = "llm_rag",
        provider: Optional[str] = None,
        model_used: Optional[str] = None,
        fallback_triggered: bool = False,
        tool_cards: Optional[List[str]] = None,
        tokens: Optional[Dict[str, int]] = None,
        latency_ms: int = 0,
        status: str = "success",
        error: Optional[str] = None,
    ) -> None:
        """
        Logs a single chat interaction (turn) to the per-IP per-session JSON file.
        Thread-safe and atomic.
        """
        cfg = get_settings()
        mask_ip = getattr(cfg, "log_mask_ip", False)

        stored_ip = _mask_ip(client_ip) if mask_ip else client_ip
        ip_safe = _sanitize_ip_for_filename(client_ip)

        ip_lock = self._get_lock(f"ip:{ip_safe}")
        async with ip_lock:
            filepath = self._resolve_file(session_id, ip_safe)
            try:
                # Read existing file data or create new structure
                if filepath.exists():
                    try:
                        with open(filepath, "r", encoding="utf-8") as f:
                            file_data = json.load(f)
                    except (json.JSONDecodeError, OSError):
                        file_data = None
                else:
                    file_data = None

                now_iso = _now_ist_iso()
                tok = tokens or {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}

                if file_data is None:
                    # Initialize new log file
                    file_data = {
                        "session_id": session_id,
                        "client_ip": stored_ip,
                        "user_agent": user_agent,
                        "started_at": now_iso,
                        "last_updated_at": now_iso,
                        "summary": {
                            "total_turns": 0,
                            "success_count": 0,
                            "error_count": 0,
                            "total_tokens": 0,
                        },
                        "interactions": [],
                    }

                # Build the interaction record
                turn_number = len(file_data.get("interactions", [])) + 1
                interaction = {
                    "turn": turn_number,
                    "timestamp": now_iso,
                    "role": role,
                    "language": language,
                    "query": query,
                    "answer": answer[:2000] if answer else "",  # Cap stored answer length
                    "resolution_source": resolution_source,
                    "provider": provider,
                    "model_used": model_used,
                    "fallback_triggered": fallback_triggered,
                    "tool_cards": tool_cards or [],
                    "tokens": tok,
                    "latency_ms": latency_ms,
                    "status": status,
                    "error": error,
                }

                file_data["interactions"].append(interaction)
                file_data["last_updated_at"] = now_iso

                # Update summary
                summary = file_data["summary"]
                summary["total_turns"] = len(file_data["interactions"])
                if status == "success":
                    summary["success_count"] = summary.get("success_count", 0) + 1
                else:
                    summary["error_count"] = summary.get("error_count", 0) + 1
                summary["total_tokens"] = summary.get("total_tokens", 0) + tok.get("total_tokens", 0)

                # Atomic write
                self._atomic_write(filepath, file_data)

                logger.info(
                    "Analytics logged: session=%s ip=%s turn=%d source=%s file=%s",
                    session_id[:8],
                    ip_safe,
                    turn_number,
                    resolution_source,
                    filepath.name,
                )

            except Exception as exc:
                logger.error("Failed to write analytics log: %s", exc, exc_info=True)


# Module-level singleton
_analytics_logger: Optional[AnalyticsLogger] = None


def get_analytics_logger() -> AnalyticsLogger:
    """Returns a singleton AnalyticsLogger instance."""
    global _analytics_logger
    if _analytics_logger is None:
        _analytics_logger = AnalyticsLogger()
    return _analytics_logger

