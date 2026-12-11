import asyncio
from contextlib import contextmanager
import fcntl
import hashlib
import ipaddress
import json
import logging
import os
from pathlib import Path
import re
import shutil
import socket
import tempfile
import threading
from typing import Any, Dict, Iterator, List, Set
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup
import chromadb
from fastapi import HTTPException, status
import httpx
import numpy as np
from pypdf import PdfReader
from sentence_transformers import SentenceTransformer
from sqlalchemy.orm import Session

from app.core.config import studio_settings
from app.core.database import SessionLocal
from app.models.db_models import Project, ProjectDoc
from app.services.workspace_manager import get_workspace_dir

logger = logging.getLogger(__name__)

_ws_thread_locks_guard = threading.Lock()
_ws_thread_locks: Dict[str, threading.Lock] = {}


@contextmanager
def workspace_lock(project_id: str) -> Iterator[None]:
    ws_dir = get_workspace_dir(project_id)
    ws_dir.mkdir(parents=True, exist_ok=True)
    with _ws_thread_locks_guard:
        tlock = _ws_thread_locks.setdefault(project_id, threading.Lock())
    with tlock:
        lock_path = ws_dir / ".kb.lock"
        with open(lock_path, "a+", encoding="utf-8") as lock_file:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)

EMBEDDING_MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
ALLOWED_EXTENSIONS = {".pdf", ".md", ".txt"}

_model_lock = threading.Lock()
_embedding_model: SentenceTransformer | None = None


def get_embedding_model() -> SentenceTransformer:
    global _embedding_model
    if _embedding_model is None:
        with _model_lock:
            if _embedding_model is None:
                logger.info("Loading SentenceTransformer '%s' on CPU...", EMBEDDING_MODEL_NAME)
                _embedding_model = SentenceTransformer(EMBEDDING_MODEL_NAME, device="cpu")
    return _embedding_model


def embed_texts(texts: List[str]) -> np.ndarray:
    if not texts:
        return np.empty((0, 384), dtype=np.float32)
    model = get_embedding_model()
    vecs = model.encode(
        texts,
        batch_size=32,
        show_progress_bar=False,
        normalize_embeddings=True,
    )
    return np.asarray(vecs, dtype=np.float32)


def sanitize_filename(filename: str) -> str:
    base = Path(filename or "document.txt").name
    safe = re.sub(r"[^a-zA-Z0-9._-]", "_", base).strip("._")
    if not safe:
        safe = "document.txt"
    return safe


def validate_upload_extension(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type '{ext}'. Allowed: .pdf, .md, .txt",
        )
    return ext.lstrip(".")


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


def load_manifest(project_id: str) -> Dict[str, str]:
    manifest_path = get_workspace_dir(project_id) / "raw_docs" / "docs_manifest.json"
    if not manifest_path.is_file():
        return {}
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {str(k): str(v) for k, v in data.items()}
    except Exception as exc:
        logger.warning("Failed to read docs_manifest.json for %s: %s", project_id, exc)
    return {}


def save_manifest(project_id: str, manifest: Dict[str, str]) -> None:
    manifest_path = get_workspace_dir(project_id) / "raw_docs" / "docs_manifest.json"
    _atomic_write_json(manifest_path, manifest)


def _chunk_words(
    text: str,
    filename: str,
    role: str,
    max_words: int,
    overlap_words: int,
    start_idx: int = 0,
) -> List[Dict[str, Any]]:
    words = text.split()
    if not words:
        return []
    safe_prefix = re.sub(r"[^a-zA-Z0-9._-]", "_", filename)
    step = max(20, max_words - overlap_words)
    records: List[Dict[str, Any]] = []
    idx = start_idx
    i = 0
    while i < len(words):
        chunk_text = " ".join(words[i : i + max_words])
        records.append({
            "id": f"{safe_prefix}_chunk_{idx:04d}",
            "text": chunk_text,
            "metadata": {"source": filename, "role": role},
        })
        idx += 1
        if i + max_words >= len(words):
            break
        i += step
    return records


def _parse_file_to_chunks(
    file_path: Path,
    role: str,
    max_words: int,
    overlap_words: int,
) -> List[Dict[str, Any]]:
    ext = file_path.suffix.lower()
    if ext == ".pdf":
        reader = PdfReader(str(file_path))
        pages = [page.extract_text() or "" for page in reader.pages]
        full_text = "\n\n".join(p.strip() for p in pages if p.strip())
        return _chunk_words(full_text, file_path.name, role, max_words, overlap_words)

    content = file_path.read_text(encoding="utf-8")
    if ext == ".md":
        sections = re.split(r"(?m)(?=^##\s+)", content)
        all_chunks: List[Dict[str, Any]] = []
        idx = 0
        for sec in sections:
            sec = sec.strip()
            if not sec:
                continue
            sec_chunks = _chunk_words(sec, file_path.name, role, max_words, overlap_words, start_idx=idx)
            all_chunks.extend(sec_chunks)
            idx += len(sec_chunks)
        return all_chunks

    return _chunk_words(content, file_path.name, role, max_words, overlap_words)


def reindex_workspace(db: Session, project: Project) -> int:
    with workspace_lock(project.id):
        return _reindex_workspace_locked(db, project)


def reindex_workspace_by_id(project_id: str) -> int:
    db = SessionLocal()
    try:
        project = db.query(Project).filter(Project.id == project_id).first()
        if project is None:
            return 0
        return reindex_workspace(db, project)
    finally:
        db.close()


def _reindex_workspace_locked(db: Session, project: Project) -> int:
    ws_dir = get_workspace_dir(project.id)
    raw_docs_dir = ws_dir / "raw_docs"
    chroma_dir = ws_dir / "chroma_db"
    raw_docs_dir.mkdir(parents=True, exist_ok=True)

    cfg_path = ws_dir / "bot_config.json"
    if cfg_path.is_file():
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    else:
        cfg = project.config_json or {}

    rag_cfg = cfg.get("rag", {})
    collection_name = str(rag_cfg.get("collection_name") or "chatbot_knowledge")
    max_words = int(rag_cfg.get("chunk_size_words") or 250)
    overlap_words = int(rag_cfg.get("chunk_overlap_words") or 40)

    default_role = "general"
    for r in cfg.get("roles", []):
        if r.get("is_default"):
            default_role = r.get("id", "general")
            break

    manifest = load_manifest(project.id)
    doc_rows = db.query(ProjectDoc).filter(ProjectDoc.project_id == project.id).all()
    docs_by_name = {d.filename: d for d in doc_rows}

    doc_files = sorted(
        p for p in raw_docs_dir.iterdir()
        if p.is_file() and p.suffix.lower() in ALLOWED_EXTENSIONS
    )

    all_chunks: List[Dict[str, Any]] = []
    for file_path in doc_files:
        doc_row = docs_by_name.get(file_path.name)
        role_tag = manifest.get(file_path.name) or (doc_row.role_tag if doc_row else default_role)
        try:
            chunks = _parse_file_to_chunks(file_path, role_tag, max_words, overlap_words)
            all_chunks.extend(chunks)
            if doc_row is not None:
                doc_row.status = "ready"
                doc_row.chunk_count = len(chunks)
                doc_row.error_message = None
        except Exception as exc:
            logger.exception("Failed to parse '%s' for project %s", file_path.name, project.id)
            if doc_row is not None:
                doc_row.status = "failed"
                doc_row.chunk_count = 0
                doc_row.error_message = str(exc)

    # Rebuild ChromaDB collection cleanly without deleting directory under SharedSystemClient
    chroma_dir.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(path=str(chroma_dir))
    try:
        client.delete_collection(name=collection_name)
    except Exception:
        pass
    collection = client.get_or_create_collection(
        name=collection_name,
        metadata={"hnsw:space": "cosine"},
    )

    if all_chunks:
        texts = [c["text"] for c in all_chunks]
        embeddings = embed_texts(texts).tolist()
        ids = [c["id"] for c in all_chunks]
        metadatas = [c["metadata"] for c in all_chunks]
        batch_size = 100
        for i in range(0, len(all_chunks), batch_size):
            end = min(i + batch_size, len(all_chunks))
            collection.add(
                ids=ids[i:end],
                documents=texts[i:end],
                embeddings=embeddings[i:end],
                metadatas=metadatas[i:end],
            )

    db.commit()
    return len(all_chunks)


def get_workspace_faqs(project_id: str) -> List[Dict[str, str]]:
    faq_path = get_workspace_dir(project_id) / "raw_docs" / "general_faq.json"
    if not faq_path.is_file():
        return []
    try:
        data = json.loads(faq_path.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return data
    except Exception as exc:
        logger.warning("Failed to read general_faq.json for %s: %s", project_id, exc)
    return []


def save_workspace_faqs(project_id: str, faqs: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    validated: List[Dict[str, str]] = []
    for item in faqs:
        q = str(item.get("question", "")).strip()
        a = str(item.get("answer", "")).strip()
        r = str(item.get("role", "all") or "all").strip().lower()
        if not q or not a:
            raise HTTPException(
                status_code=422,
                detail="Each FAQ entry must have non-empty 'question' and 'answer'.",
            )
        validated.append({"question": q, "answer": a, "role": r})

    faq_path = get_workspace_dir(project_id) / "raw_docs" / "general_faq.json"
    _atomic_write_json(faq_path, validated)
    return validated


def _is_disallowed_ip(ip_obj: ipaddress._BaseAddress) -> bool:
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_reserved
        or ip_obj.is_multicast
        or ip_obj.is_unspecified
    )


def _validate_public_url(url: str) -> str:
    clean = (url or "").strip()
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="URL must use http:// or https:// with a valid hostname.",
        )

    host = parsed.hostname.lower()
    if host in ("localhost", "0.0.0.0", "::1") or host.endswith(".local"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Localhost and internal hostnames are not allowed.",
        )

    try:
        ip = ipaddress.ip_address(host)
        if _is_disallowed_ip(ip):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Private or loopback IP addresses are not allowed.",
            )
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, None)
        except socket.gaierror as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Could not resolve hostname '{host}': {exc}",
            ) from exc
        for info in infos:
            addr = info[4][0].split("%")[0]
            try:
                resolved_ip = ipaddress.ip_address(addr)
                if _is_disallowed_ip(resolved_ip):
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Target hostname resolves to a private or internal IP address.",
                    )
            except ValueError:
                continue

    return clean


async def _safe_fetch_url(client: httpx.AsyncClient, url: str, headers: Dict[str, str], max_redirects: int = 5) -> httpx.Response:
    current = _validate_public_url(url)
    for _ in range(max_redirects + 1):
        resp = await client.get(current, headers=headers, follow_redirects=False)
        if resp.status_code in (301, 302, 303, 307, 308):
            location = resp.headers.get("location")
            if not location:
                break
            current = _validate_public_url(urljoin(current, location))
            continue
        return resp
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Too many HTTP redirects while fetching URL.",
    )


def _html_to_markdown(html_text: str, source_url: str) -> str:
    soup = BeautifulSoup(html_text, "html.parser")
    for tag in soup(["script", "style", "nav", "footer", "header", "noscript"]):
        tag.decompose()

    title_tag = soup.find("title")
    title = title_tag.get_text(" ", strip=True) if title_tag else urlparse(source_url).netloc

    lines: List[str] = [f"# {title}", "", f"Source URL: {source_url}", ""]
    seen = set()

    for el in soup.find_all(["h1", "h2", "h3", "p", "li"]):
        text = el.get_text(" ", strip=True)
        if not text or text in seen:
            continue
        seen.add(text)
        if el.name == "h1":
            lines.append(f"# {text}")
            lines.append("")
        elif el.name == "h2":
            lines.append(f"## {text}")
            lines.append("")
        elif el.name == "h3":
            lines.append(f"### {text}")
            lines.append("")
        elif el.name == "li":
            lines.append(f"- {text}")
        else:
            lines.append(text)
            lines.append("")

    return "\n".join(lines).strip() + "\n"


_PRIORITY_PATH_KEYWORDS = (
    "about",
    "service",
    "product",
    "feature",
    "pricing",
    "plan",
    "faq",
    "help",
    "support",
    "contact",
    "doc",
    "guide",
    "solution",
    "platform",
    "overview",
)

_SKIP_EXTENSIONS = (
    ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico",
    ".pdf", ".zip", ".tar", ".gz", ".css", ".js", ".xml", ".json",
    ".mp4", ".mp3", ".woff", ".woff2", ".ttf",
)


def _extract_important_links(html_text: str, base_url: str) -> List[str]:
    soup = BeautifulSoup(html_text, "html.parser")
    base_parsed = urlparse(base_url)
    base_host = base_parsed.netloc.lower()
    base_norm = f"{base_parsed.scheme}://{base_host}{base_parsed.path.rstrip('/') or '/'}"

    candidates: Dict[str, int] = {}
    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        joined = urljoin(base_url, href)
        p = urlparse(joined)
        if p.scheme not in ("http", "https") or p.netloc.lower() != base_host:
            continue
        lower_path = p.path.lower()
        if any(lower_path.endswith(ext) for ext in _SKIP_EXTENSIONS):
            continue

        clean_link = f"{p.scheme}://{p.netloc.lower()}{p.path.rstrip('/') or '/'}"
        if clean_link == base_norm:
            continue

        score = 1
        if any(kw in lower_path for kw in _PRIORITY_PATH_KEYWORDS):
            score += 10
        if p.path.count("/") <= 2:
            score += 2
        if clean_link not in candidates or score > candidates[clean_link]:
            candidates[clean_link] = score

    sorted_links = sorted(candidates.keys(), key=lambda u: (-candidates[u], len(u)))
    return sorted_links


async def ingest_website_url(
    db: Session,
    project: Project,
    url: str,
    role_tag: str = "general",
    max_pages: int = 8,
) -> List[ProjectDoc]:
    clean_url = _validate_public_url(url)
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )
    }

    visited: Set[str] = set()
    scraped_pages: List[tuple[str, str]] = []

    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
            resp = await _safe_fetch_url(client, clean_url, headers)
            resp.raise_for_status()
            ctype = resp.headers.get("content-type", "text/html")
            if "text/html" not in ctype and "text/plain" not in ctype:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Unsupported content-type '{ctype}' for webpage ingestion.",
                )
            final_url = str(resp.url)
            visited.add(final_url.rstrip("/"))
            scraped_pages.append((final_url, resp.text))

            if max_pages > 1:
                important_links = _extract_important_links(resp.text, final_url)
                for link in important_links:
                    if len(scraped_pages) >= max_pages:
                        break
                    norm = link.rstrip("/")
                    if norm in visited:
                        continue
                    visited.add(norm)
                    try:
                        sub_resp = await _safe_fetch_url(client, link, headers)
                        if sub_resp.status_code == 200 and "text/html" in sub_resp.headers.get("content-type", "text/html"):
                            scraped_pages.append((link, sub_resp.text))
                    except Exception:
                        continue
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to fetch URL: {exc}",
        ) from exc

    raw_docs_dir = get_workspace_dir(project.id) / "raw_docs"
    raw_docs_dir.mkdir(parents=True, exist_ok=True)
    clean_role = (role_tag or "general").strip().lower()
    manifest = load_manifest(project.id)
    saved_docs: List[ProjectDoc] = []
    docs_by_name: Dict[str, ProjectDoc] = {}

    for page_url, html_text in scraped_pages:
        markdown = _html_to_markdown(html_text, page_url)
        if len(markdown.strip()) < 30:
            continue
        parsed = urlparse(page_url)
        domain_slug = re.sub(r"[^a-zA-Z0-9]+", "_", parsed.netloc).strip("_").lower() or "site"
        path_slug = re.sub(r"[^a-zA-Z0-9]+", "_", parsed.path).strip("_").lower() or "home"
        url_hash = hashlib.sha256(page_url.encode("utf-8")).hexdigest()[:8]
        safe_name = sanitize_filename(f"web_{domain_slug}_{path_slug[:32]}_{url_hash}.md")

        target_path = raw_docs_dir / safe_name
        content_bytes = markdown.encode("utf-8")
        target_path.write_bytes(content_bytes)
        manifest[safe_name] = clean_role

        doc = docs_by_name.get(safe_name) or (
            db.query(ProjectDoc)
            .filter(ProjectDoc.project_id == project.id, ProjectDoc.filename == safe_name)
            .first()
        )
        if doc is None:
            doc = ProjectDoc(
                project_id=project.id,
                filename=safe_name,
                file_type="md",
                role_tag=clean_role,
                file_size_bytes=len(content_bytes),
                status="indexing",
            )
            db.add(doc)
        else:
            doc.file_type = "md"
            doc.role_tag = clean_role
            doc.file_size_bytes = len(content_bytes)
            doc.status = "indexing"
        if safe_name not in docs_by_name:
            docs_by_name[safe_name] = doc
            saved_docs.append(doc)

    if not saved_docs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No readable content could be extracted from the provided URL.",
        )

    save_manifest(project.id, manifest)
    db.commit()

    try:
        await asyncio.to_thread(reindex_workspace_by_id, project.id)
    except Exception:
        db.rollback()
        for d in saved_docs:
            d.status = "error"
        db.commit()
        raise
    for d in saved_docs:
        db.refresh(d)
    return saved_docs

