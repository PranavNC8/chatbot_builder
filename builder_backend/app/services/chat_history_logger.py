from datetime import datetime, timedelta, timezone
import json
import logging
import os
from pathlib import Path
import re
import tempfile
from typing import Any, Dict, List, Optional

from fastapi import Request

from app.services.kb_service import workspace_lock
from app.services.workspace_manager import get_workspace_dir

logger = logging.getLogger(__name__)

SESSION_MAX_AGE = timedelta(hours=24)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_iso(ts: str) -> Optional[datetime]:
    if not ts:
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None


def extract_client_ip(request: Optional[Request]) -> str:
    if request is None:
        return "127.0.0.1"
    xff = (request.headers.get("x-forwarded-for") or "").strip()
    if xff:
        first_ip = xff.split(",")[0].strip()
        if first_ip:
            return first_ip
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    if real_ip:
        return real_ip
    if request.client and request.client.host:
        return request.client.host
    return "127.0.0.1"


def sanitize_ip_for_filename(ip: str) -> str:
    cleaned = (ip or "127.0.0.1").strip()
    cleaned = cleaned.replace(".", "_").replace(":", "_")
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "_", cleaned)
    return cleaned or "127_0_0_1"


def get_chat_logs_dir(project_id: str) -> Path:
    d = get_workspace_dir(project_id) / "chat_logs"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _atomic_write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=path.name + ".", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _resolve_session_file(chat_logs_dir: Path, sanitized_ip: str, session_id: str) -> Path:
    base_file = chat_logs_dir / f"{sanitized_ip}.json"
    numbered_pattern = re.compile(rf"^{re.escape(sanitized_ip)} \((\d+)\)\.json$")

    candidates: List[tuple[int, Path]] = []
    if base_file.is_file():
        candidates.append((0, base_file))

    for p in chat_logs_dir.iterdir():
        if not p.is_file():
            continue
        m = numbered_pattern.match(p.name)
        if m:
            candidates.append((int(m.group(1)), p))

    now = datetime.now(timezone.utc)
    if session_id:
        for _idx, path in sorted(candidates, key=lambda x: x[0], reverse=True):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if data.get("session_id") == session_id:
                    updated_dt = _parse_iso(data.get("updated_at", ""))
                    if updated_dt is None or (now - updated_dt) < SESSION_MAX_AGE:
                        return path
            except Exception:
                continue

    if not base_file.exists():
        return base_file

    max_n = 0
    for idx, _path in candidates:
        if idx > max_n:
            max_n = idx
    return chat_logs_dir / f"{sanitized_ip} ({max_n + 1}).json"


def log_chat_turn(
    project_id: str,
    client_ip: str,
    session_id: str,
    source: str,
    origin: str,
    role: str,
    user_message: str,
    assistant_response: str,
    resolution_source: str,
    provider: str,
    model: str,
    latency_ms: int,
    rag_chunks_used: int = 0,
    top_sources: Optional[List[str]] = None,
    fallback_triggered: bool = False,
    status: str = "success",
    error_detail: str = "",
) -> str:
    sanitized_ip = sanitize_ip_for_filename(client_ip)
    now_iso = _utc_now_iso()
    effective_session_id = (session_id or "").strip() or f"sess_{sanitized_ip}_{int(datetime.now(timezone.utc).timestamp())}"

    with workspace_lock(project_id):
        logs_dir = get_chat_logs_dir(project_id)
        target_path = _resolve_session_file(logs_dir, sanitized_ip, effective_session_id)

        if target_path.is_file():
            try:
                doc = json.loads(target_path.read_text(encoding="utf-8"))
            except Exception:
                doc = {}
        else:
            doc = {}

        messages = doc.get("messages") if isinstance(doc.get("messages"), list) else []
        summary = doc.get("summary") if isinstance(doc.get("summary"), dict) else {}

        turn_num = len(messages) + 1
        turn_entry = {
            "turn": turn_num,
            "timestamp": now_iso,
            "role": role,
            "user_message": user_message,
            "assistant_response": assistant_response,
            "resolution_source": resolution_source,
            "provider": provider,
            "model": model,
            "latency_ms": int(latency_ms),
            "rag_chunks_used": int(rag_chunks_used),
            "top_sources": list(top_sources or []),
            "fallback_triggered": bool(fallback_triggered),
            "status": status,
        }
        if error_detail:
            turn_entry["error_detail"] = error_detail
        messages.append(turn_entry)

        total_turns = int(summary.get("total_turns", 0)) + 1
        llm_turns = int(summary.get("llm_turns", 0)) + (1 if resolution_source == "llm" else 0)
        faq_cache_turns = int(summary.get("faq_cache_turns", 0)) + (1 if resolution_source == "faq_cache" else 0)
        tool_turns = int(summary.get("tool_turns", 0)) + (1 if resolution_source == "tool" else 0)
        error_turns = int(summary.get("error_turns", 0)) + (1 if status != "success" else 0)
        total_latency_ms = int(summary.get("total_latency_ms", 0)) + int(latency_ms)

        updated_doc = {
            "session_id": doc.get("session_id") or effective_session_id,
            "client_ip": doc.get("client_ip") or client_ip,
            "file_name": target_path.name,
            "source": doc.get("source") or source,
            "origin": doc.get("origin") or origin,
            "started_at": doc.get("started_at") or now_iso,
            "updated_at": now_iso,
            "summary": {
                "total_turns": total_turns,
                "llm_turns": llm_turns,
                "faq_cache_turns": faq_cache_turns,
                "tool_turns": tool_turns,
                "error_turns": error_turns,
                "total_latency_ms": total_latency_ms,
            },
            "messages": messages,
        }
        _atomic_write_json(target_path, updated_doc)
        return target_path.name


def list_chat_sessions(project_id: str) -> List[Dict[str, Any]]:
    logs_dir = get_chat_logs_dir(project_id)
    sessions: List[Dict[str, Any]] = []
    for p in logs_dir.glob("*.json"):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if data.get("source") != "public_widget":
                continue
            msgs = data.get("messages") if isinstance(data.get("messages"), list) else []
            first_q = msgs[0].get("user_message", "") if msgs else ""
            providers = [m.get("provider", "") for m in msgs if m.get("resolution_source") == "llm" and m.get("provider")]
            primary_provider = providers[-1] if providers else (msgs[-1].get("provider", "local") if msgs else "local")
            sessions.append({
                "file_name": p.name,
                "session_id": data.get("session_id", ""),
                "client_ip": data.get("client_ip", ""),
                "source": data.get("source", ""),
                "origin": data.get("origin", ""),
                "started_at": data.get("started_at", ""),
                "updated_at": data.get("updated_at", ""),
                "first_question": first_q,
                "primary_provider": primary_provider,
                "summary": data.get("summary", {}),
            })
        except Exception:
            continue
    sessions.sort(key=lambda s: s.get("updated_at", ""), reverse=True)
    return sessions


def get_chat_session(project_id: str, file_name: str) -> Optional[Dict[str, Any]]:
    safe_name = Path(file_name).name
    if safe_name != file_name or not safe_name.endswith(".json"):
        return None
    target = get_chat_logs_dir(project_id) / safe_name
    if not target.is_file():
        return None
    try:
        return json.loads(target.read_text(encoding="utf-8"))
    except Exception:
        return None


def aggregate_analytics(project_id: str, days: str = "30") -> Dict[str, Any]:
    logs_dir = get_chat_logs_dir(project_id)
    now = datetime.now(timezone.utc)
    cutoff: Optional[datetime] = None
    if str(days).lower() != "all":
        try:
            d_int = max(1, int(days))
            cutoff = now - timedelta(days=d_int)
        except ValueError:
            cutoff = now - timedelta(days=30)

    total_turns = 0
    llm_turns = 0
    faq_cache_turns = 0
    tool_turns = 0
    error_turns = 0
    total_latency_ms = 0
    unique_ips = set()
    session_count = 0
    daily_map: Dict[str, Dict[str, int]] = {}
    provider_map: Dict[str, int] = {}

    for p in logs_dir.glob("*.json"):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue

        if data.get("source") != "public_widget":
            continue

        msgs = data.get("messages") if isinstance(data.get("messages"), list) else []
        filtered_msgs = []
        for m in msgs:
            ts = _parse_iso(m.get("timestamp", ""))
            if cutoff is not None and ts is not None and ts < cutoff:
                continue
            filtered_msgs.append(m)

        if not filtered_msgs:
            continue

        session_count += 1
        if data.get("client_ip"):
            unique_ips.add(data["client_ip"])

        for m in filtered_msgs:
            total_turns += 1
            res_src = m.get("resolution_source", "")
            if res_src == "llm":
                llm_turns += 1
                prov_label = f"{m.get('provider', 'unknown')} / {m.get('model', 'unknown')}"
                provider_map[prov_label] = provider_map.get(prov_label, 0) + 1
            elif res_src == "faq_cache":
                faq_cache_turns += 1
            elif res_src == "tool":
                tool_turns += 1
            if m.get("status") != "success":
                error_turns += 1
            total_latency_ms += int(m.get("latency_ms", 0))

            day_key = (m.get("timestamp") or "")[:10]
            if day_key:
                bucket = daily_map.setdefault(day_key, {"total_requests": 0, "llm_responses": 0})
                bucket["total_requests"] += 1
                if res_src == "llm":
                    bucket["llm_responses"] += 1

    if daily_map and cutoff is not None:
        # Fill missing days in the requested window so single-day traffic renders as a real trend
        num_days = 30
        try:
            num_days = max(1, int(days))
        except ValueError:
            num_days = 30
        today_utc = now.date()
        for offset in range(num_days):
            day_str = (today_utc - timedelta(days=offset)).strftime("%Y-%m-%d")
            daily_map.setdefault(day_str, {"total_requests": 0, "llm_responses": 0})

    daily_trend = [
        {"date": d, "total_requests": v["total_requests"], "llm_responses": v["llm_responses"]}
        for d, v in sorted(daily_map.items())
    ]
    provider_breakdown = [
        {"label": k, "count": v}
        for k, v in sorted(provider_map.items(), key=lambda x: x[1], reverse=True)[:5]
    ]
    avg_latency_ms = round(total_latency_ms / total_turns, 1) if total_turns > 0 else 0.0

    return {
        "days": str(days),
        "total_sessions": session_count,
        "unique_ips": len(unique_ips),
        "total_turns": total_turns,
        "llm_turns": llm_turns,
        "faq_cache_turns": faq_cache_turns,
        "tool_turns": tool_turns,
        "error_turns": error_turns,
        "avg_latency_ms": avg_latency_ms,
        "daily_trend": daily_trend,
        "provider_breakdown": provider_breakdown,
    }

