"""
Generic AI Support Chatbot - Offline RAG Vector Indexing Script
Parses .md, .txt, and .pdf documentation files from data/raw_docs/, chunks them
with semantic preservation, encodes them with EmbeddingSingleton, and saves them
into persistent ChromaDB.
"""

import json
import logging
import os
from pathlib import Path
import re
import shutil
import sys
from typing import Any, Dict, List, Optional

# Ensure repository root is on sys.path
BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

import chromadb
from app.core.bot_config import get_bot_config
from app.core.config import settings
from app.services.embeddings import EmbeddingSingleton

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("build_rag_index")


def load_docs_manifest(raw_docs_path: Path) -> Dict[str, str]:
    """
    Loads docs_manifest.json (format: {"filename.pdf": "role_id", ...}) if present.
    Returns a lowercase-filename -> role_id mapping.
    """
    manifest_path = raw_docs_path / "docs_manifest.json"
    if not manifest_path.is_file():
        return {}
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {str(k).strip().lower(): str(v).strip().lower() for k, v in data.items() if v}
    except Exception as exc:
        logger.warning("Failed to parse docs_manifest.json: %s", exc)
    return {}


def resolve_file_role(filename: str, manifest: Dict[str, str], default_role_id: str) -> str:
    """
    Looks up a documentation filename in docs_manifest.json.
    Defaults to bot_config's default role ID if not listed.
    """
    return manifest.get(Path(filename).name.lower(), default_role_id)


def chunk_markdown_section(
    header: str,
    body: str,
    max_words: int = 250,
    overlap_words: int = 40,
) -> List[str]:
    """
    Splits a single markdown section into chunks respecting max_words.
    If the section exceeds max_words, it is split into overlapping chunks
    using paragraph boundaries where possible to keep semantic context intact.
    """
    full_text = f"{header}\n\n{body}".strip() if body else header.strip()
    words = full_text.split()

    if len(words) <= max_words:
        return [full_text]

    if not body.strip():
        step = max(20, max_words - overlap_words)
        out: List[str] = []
        i = 0
        while i < len(words):
            out.append(" ".join(words[i : i + max_words]))
            if i + max_words >= len(words):
                break
            i += step
        return out

    # Section is too long; split body into paragraphs
    paragraphs = [p.strip() for p in body.split("\n\n") if p.strip()]
    header_word_count = len(header.split())
    avail_words = max(50, max_words - header_word_count)

    chunks: List[str] = []
    current_paras: List[str] = []
    current_word_count = 0

    for para in paragraphs:
        p_words = len(para.split())

        # If adding this paragraph fits inside avail_words
        if current_word_count + p_words <= avail_words:
            current_paras.append(para)
            current_word_count += p_words
        else:
            # Emit the current accumulated chunk
            if current_paras:
                chunk_str = f"{header}\n\n" + "\n\n".join(current_paras)
                chunks.append(chunk_str)

                # Build overlap from the end of current_paras
                overlap_paras: List[str] = []
                overlap_count = 0
                for op in reversed(current_paras):
                    op_w = len(op.split())
                    if overlap_count + op_w <= overlap_words:
                        overlap_paras.insert(0, op)
                        overlap_count += op_w
                    else:
                        break
                current_paras = list(overlap_paras)
                current_word_count = overlap_count

            # If the paragraph itself is longer than avail_words, split by sliding word window
            if p_words > avail_words:
                words_in_para = para.split()
                i = 0
                step = max(20, avail_words - overlap_words)
                while i < len(words_in_para):
                    sub_words = words_in_para[i : i + avail_words]
                    chunks.append(f"{header}\n\n" + " ".join(sub_words))
                    i += step
                current_paras = []
                current_word_count = 0
            else:
                current_paras.append(para)
                current_word_count += p_words

    if current_paras:
        chunk_str = f"{header}\n\n" + "\n\n".join(current_paras)
        chunks.append(chunk_str)

    return chunks


def parse_and_chunk_markdown(
    file_path: Path,
    role: str,
    max_words: int = 250,
    overlap_words: int = 40,
) -> List[Dict[str, Any]]:
    """
    Parses a markdown document into semantic chunks by '##' headers.
    Returns a list of dicts containing text, metadata, and an identifier.
    """
    content = file_path.read_text(encoding="utf-8")
    filename = file_path.name
    doc_stem = file_path.stem

    # Extract overall document title from first '# ' header if available
    doc_title_match = re.search(r"^#\s+(.+)$", content, flags=re.MULTILINE)
    doc_title = doc_title_match.group(1).strip() if doc_title_match else doc_stem

    # Split markdown by level-2 '## ' headers
    raw_sections = re.split(r"(?m)(?=^##\s+)", content)
    chunk_records: List[Dict[str, Any]] = []
    chunk_index = 0

    for sec in raw_sections:
        sec = sec.strip()
        if not sec:
            continue

        lines = sec.splitlines()
        header = lines[0].strip()
        body = "\n\n".join(lines[1:]).strip() if len(lines) > 1 else ""

        # Handle top-level intro before the first '##'
        if header.startswith("# ") and not header.startswith("## "):
            intro_lines = [l for l in lines if not l.startswith("# ")]
            intro_body = "\n\n".join(intro_lines).strip()
            if not intro_body:
                continue
            header = f"# {doc_title}"
            body = intro_body

        section_chunks = chunk_markdown_section(
            header=header,
            body=body,
            max_words=max_words,
            overlap_words=overlap_words,
        )

        for chunk_text in section_chunks:
            chunk_id = f"{filename}_chunk_{chunk_index:04d}"
            metadata = {
                "role": role,
                "source": filename,
                "document_title": doc_title,
                "header": header,
                "chunk_index": chunk_index,
            }
            chunk_records.append({
                "id": chunk_id,
                "text": chunk_text,
                "metadata": metadata,
            })
            chunk_index += 1

    return chunk_records


def chunk_plain_text(
    text: str,
    file_path: Path,
    role: str,
    max_words: int = 250,
    overlap_words: int = 40,
) -> List[Dict[str, Any]]:
    """Chunks plain text (from .txt or .pdf) into overlapping word windows."""
    words = text.split()
    if not words:
        return []

    filename = file_path.name
    doc_stem = file_path.stem
    step = max(20, max_words - overlap_words)
    chunk_records: List[Dict[str, Any]] = []
    chunk_index = 0
    i = 0
    while i < len(words):
        chunk_text = " ".join(words[i : i + max_words])
        chunk_records.append({
            "id": f"{filename}_chunk_{chunk_index:04d}",
            "text": chunk_text,
            "metadata": {
                "role": role,
                "source": filename,
                "document_title": doc_stem,
                "header": doc_stem,
                "chunk_index": chunk_index,
            },
        })
        chunk_index += 1
        if i + max_words >= len(words):
            break
        i += step
    return chunk_records


def parse_and_chunk_pdf(
    file_path: Path,
    role: str,
    max_words: int = 250,
    overlap_words: int = 40,
) -> List[Dict[str, Any]]:
    """Extracts text from a PDF file via pypdf.PdfReader and chunks it."""
    from pypdf import PdfReader

    reader = PdfReader(str(file_path))
    pages_text = [page.extract_text() or "" for page in reader.pages]
    full_text = "\n\n".join(p.strip() for p in pages_text if p.strip())
    return chunk_plain_text(full_text, file_path, role=role, max_words=max_words, overlap_words=overlap_words)


def build_rag_index(
    docs_dir: Optional[Path] = None,
    chroma_db_dir: Optional[Path] = None,
    collection_name: Optional[str] = None,
    max_words: Optional[int] = None,
    overlap_words: Optional[int] = None,
) -> int:
    """
    Reads .md, .txt, and .pdf files from docs_dir, chunks them, computes embeddings,
    resets the ChromaDB collection, and persists the index.
    Returns the total number of chunks indexed.
    """
    rag_cfg = get_bot_config().rag
    default_role_id = get_bot_config().get_default_role().id

    target_collection = collection_name or rag_cfg.collection_name
    target_max_words = max_words if max_words is not None else rag_cfg.chunk_size_words
    target_overlap = overlap_words if overlap_words is not None else rag_cfg.chunk_overlap_words

    raw_docs_path = docs_dir or (BASE_DIR / "data" / "raw_docs")
    chroma_path = chroma_db_dir or settings.chroma_db_dir

    logger.info("Starting RAG index build...")
    logger.info("Docs directory: %s", raw_docs_path)
    logger.info("ChromaDB target: %s (collection='%s')", chroma_path, target_collection)

    if not raw_docs_path.is_dir():
        raise FileNotFoundError(f"Documentation directory not found: {raw_docs_path}")

    # Discover supported documentation files (.md, .txt, .pdf)
    supported_exts = {".md", ".txt", ".pdf"}
    doc_files = sorted(
        p for p in raw_docs_path.iterdir()
        if p.is_file() and p.suffix.lower() in supported_exts
    )
    if not doc_files:
        raise FileNotFoundError(f"No .md, .txt, or .pdf files found in {raw_docs_path}")

    logger.info("Discovered %d documentation files for indexing: %s", len(doc_files), [f.name for f in doc_files])

    manifest = load_docs_manifest(raw_docs_path)

    # Parse and chunk all documentation files
    all_chunks: List[Dict[str, Any]] = []
    for doc_file in doc_files:
        role = resolve_file_role(doc_file.name, manifest, default_role_id)
        ext = doc_file.suffix.lower()
        if ext == ".md":
            chunks = parse_and_chunk_markdown(
                doc_file, role=role, max_words=target_max_words, overlap_words=target_overlap
            )
        elif ext == ".pdf":
            chunks = parse_and_chunk_pdf(
                doc_file, role=role, max_words=target_max_words, overlap_words=target_overlap
            )
        else:
            text_content = doc_file.read_text(encoding="utf-8")
            chunks = chunk_plain_text(
                text_content, doc_file, role=role, max_words=target_max_words, overlap_words=target_overlap
            )
        logger.info(
            "Parsed '%s' -> %d chunks (mapped role: '%s')",
            doc_file.name,
            len(chunks),
            role,
        )
        all_chunks.extend(chunks)

    if not all_chunks:
        raise ValueError("No text chunks generated from documentation files.")

    total_chunks = len(all_chunks)
    logger.info("Total chunks generated: %d across %d files.", total_chunks, len(doc_files))

    # Initialize EmbeddingSingleton (shared singleton on CPU)
    logger.info("Loading EmbeddingSingleton for vector encoding...")
    embedding_service = EmbeddingSingleton()
    texts = [c["text"] for c in all_chunks]

    logger.info("Encoding %d chunks into dense embeddings...", total_chunks)
    embeddings = embedding_service.embed_documents(texts)
    logger.info("Embeddings generated with shape: %s", embeddings.shape)

    # Clean up any orphaned HNSW UUID folders in chroma_path before connecting
    if chroma_path.exists():
        for item in chroma_path.iterdir():
            if item.is_dir():
                shutil.rmtree(item, ignore_errors=True)

    # Initialize ChromaDB persistent client
    chroma_path.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(path=str(chroma_path))

    # Reset collection if it already exists
    try:
        existing_collections = [c.name for c in client.list_collections()]
        if target_collection in existing_collections:
            logger.info("Collection '%s' exists. Deleting to ensure clean rebuild...", target_collection)
            client.delete_collection(name=target_collection)
            logger.info("Collection '%s' successfully deleted.", target_collection)
    except Exception as exc:
        logger.warning("Notice during collection reset check: %s", exc)

    logger.info("Creating fresh ChromaDB collection '%s' with cosine similarity...", target_collection)
    collection = client.create_collection(
        name=target_collection,
        metadata={"hnsw:space": "cosine"},
    )

    # Insert chunks in batches
    batch_size = 100
    ids = [c["id"] for c in all_chunks]
    metadatas = [c["metadata"] for c in all_chunks]
    embeddings_list = embeddings.tolist()

    for i in range(0, total_chunks, batch_size):
        end_idx = min(i + batch_size, total_chunks)
        collection.add(
            ids=ids[i:end_idx],
            documents=texts[i:end_idx],
            embeddings=embeddings_list[i:end_idx],
            metadatas=metadatas[i:end_idx],
        )
        logger.info("Indexed chunks %d to %d...", i + 1, end_idx)

    indexed_count = collection.count()
    logger.info(
        "Successfully indexed %d chunks into collection '%s' at '%s'.",
        indexed_count,
        target_collection,
        chroma_path,
    )

    # Invalidate Tier-0 semantic cache singleton
    try:
        from app.services.faq_cache import get_faq_cache
        get_faq_cache.cache_clear()
        logger.info("Cleared Tier-0 Semantic FAQ cache singleton.")
    except Exception as exc:
        logger.debug("Notice during FAQ cache clear: %s", exc)

    return indexed_count


if __name__ == "__main__":
    count = build_rag_index()
    print(f"\n[DONE] Successfully built RAG index ({count} chunks indexed).\n")

