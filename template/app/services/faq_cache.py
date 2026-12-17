"""
AI Support Chatbot - Tier 0 Semantic FAQ Cache
Pre-computes normalized embeddings for curated FAQ documents on startup.
Matches user queries in ultra-fast constant time using numpy dot-product cosine similarity.
"""

from functools import lru_cache
import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Union
import numpy as np

from app.core.bot_config import get_bot_config
from app.core.config import settings
from app.services.embeddings import EmbeddingSingleton, get_embedding_service

logger = logging.getLogger(__name__)


class FAQSemanticCache:
    """
    Tier 0 Semantic Cache for instant (<10ms) deterministic responses to common questions.
    Filters by configured user role (or 'general' / 'all' to search all entries) and enforces
    a high cosine similarity threshold (default 0.92) to eliminate hallucinations.
    """

    def __init__(
        self,
        faq_file_path: Optional[Union[str, Path]] = None,
        threshold: Optional[float] = None,
        embedding_service: Optional[EmbeddingSingleton] = None,
    ):
        self._explicit_threshold: Optional[float] = threshold
        self.threshold: float = (
            threshold if threshold is not None else get_bot_config().rag.faq_cache_threshold
        )
        self.embedding_service: EmbeddingSingleton = (
            embedding_service or get_embedding_service()
        )
        self.faq_file_path: Path = self._resolve_faq_path(faq_file_path)
        self.faq_items: List[Dict[str, Any]] = []
        self.cached_embeddings: np.ndarray = np.empty((0, 0), dtype=np.float32)
        self._cached_mtime: Optional[float] = None

        self._load_and_index_faqs()

    def _resolve_faq_path(self, path: Optional[Union[str, Path]]) -> Path:
        """Resolves the FAQ JSON file location with fallback heuristics."""
        candidate_paths = []
        if path:
            candidate_paths.append(Path(path))

        candidate_paths.extend([
            settings.faq_data_path,
            Path("data/raw_docs/general_faq.json"),
            Path(__file__).resolve().parent.parent.parent / "data" / "raw_docs" / "general_faq.json",
        ])

        for candidate in candidate_paths:
            resolved = candidate.resolve()
            if resolved.is_file():
                return resolved

        raise FileNotFoundError(
            f"Unable to locate FAQ data file. Searched candidates: {[str(p) for p in candidate_paths]}"
        )

    def _load_and_index_faqs(self) -> None:
        """Loads FAQ items from JSON and pre-computes normalized question embeddings."""
        logger.info("Loading FAQ semantic cache from '%s'...", self.faq_file_path)
        with open(self.faq_file_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        if not isinstance(data, list):
            raise ValueError(f"FAQ JSON format error: expected list of items, got {type(data)}")

        self.faq_items = data
        try:
            self._cached_mtime = self.faq_file_path.stat().st_mtime
        except OSError:
            self._cached_mtime = None
        questions = [item.get("question", "").strip() for item in self.faq_items]

        if questions:
            self.cached_embeddings = self.embedding_service.embed_documents(questions)
            logger.info(
                "FAQSemanticCache loaded %d FAQ entries with embedding matrix shape %s.",
                len(self.faq_items),
                self.cached_embeddings.shape,
            )
        else:
            self.cached_embeddings = np.empty((0, self.embedding_service.embedding_dimension), dtype=np.float32)
            logger.warning("FAQSemanticCache: No questions found in FAQ file.")

    def _reload_if_modified(self) -> None:
        """Reloads and re-embeds FAQ entries if the JSON file mtime changed on disk."""
        try:
            current_mtime = self.faq_file_path.stat().st_mtime
        except OSError:
            return
        if self._cached_mtime is None or current_mtime != self._cached_mtime:
            logger.info("FAQ file modified on disk (%s); reloading...", self.faq_file_path)
            self._load_and_index_faqs()

    def check_cache(
        self,
        user_query: str,
        user_role: str = "all",
    ) -> Optional[Dict[str, Any]]:
        """
        Calculates cosine similarity between user query and cached FAQ embeddings using numpy dot product.
        Returns the verified FAQ entry if similarity is >= threshold and role matches (or is 'all').

        Args:
            user_query: Raw or sanitized user query string.
            user_role: Persona role or 'all'.

        Returns:
            Dictionary with verified answer, matched question, score, and role if cache hit; else None.
        """
        if not user_query or not user_query.strip():
            return None

        self._reload_if_modified()

        if len(self.faq_items) == 0 or self.cached_embeddings.size == 0:
            return None

        cfg = get_bot_config()
        threshold = self._explicit_threshold if self._explicit_threshold is not None else cfg.rag.faq_cache_threshold
        default_role_id = cfg.get_default_role().id

        clean_query = user_query.strip()
        target_role = (user_role or "").strip().lower()
        if target_role in ("all", "default", ""):
            target_role = (default_role_id or "general").strip().lower()
        allowed_roles = {target_role, "general", "all"}

        # Step 1: Pre-filter eligible FAQ indices BEFORE semantic matching
        eligible_indices = []
        for idx, item in enumerate(self.faq_items):
            item_role = str(item.get("role", "all") or "all").strip().lower()
            if item_role in allowed_roles:
                eligible_indices.append(idx)

        if not eligible_indices:
            logger.debug("FAQ Cache: No eligible FAQs for role '%s'.", target_role)
            return None

        # Step 2: Generate normalized query embedding (1D unit vector)
        query_vec = self.embedding_service.embed_query(clean_query)

        # Step 3: Compute cosine similarity only for eligible FAQ embeddings
        eligible_embeddings = self.cached_embeddings[eligible_indices]
        similarity_scores = np.dot(eligible_embeddings, query_vec)

        # Step 4: Find best matching FAQ satisfying threshold
        best_match_pos = int(np.argmax(similarity_scores))
        best_score = float(similarity_scores[best_match_pos])
        best_idx = eligible_indices[best_match_pos]

        # Step 5: Verify against threshold
        if best_score >= threshold:
            matched_item = self.faq_items[best_idx]
            logger.info(
                "FAQ Cache HIT: score=%.4f (threshold=%.2f), question='%s', role='%s'",
                best_score,
                threshold,
                matched_item.get("question"),
                matched_item.get("role"),
            )
            return {
                "hit": True,
                "answer": matched_item.get("answer"),
                "question": matched_item.get("question"),
                "role": matched_item.get("role"),
                "similarity": best_score,
            }

        logger.debug(
            "FAQ Cache MISS: best_score=%.4f (threshold=%.2f, role='%s')",
            best_score,
            threshold,
            target_role,
        )
        return None

    def get_verified_answer(self, user_query: str, user_role: str = "all") -> Optional[str]:
        """Convenience method returning just the answer string on cache hit, else None."""
        hit = self.check_cache(user_query=user_query, user_role=user_role)
        return hit.get("answer") if hit else None

    def __len__(self) -> int:
        """Returns total count of cached FAQ entries."""
        return len(self.faq_items)


@lru_cache()
def get_faq_cache() -> FAQSemanticCache:
    """Returns a cached singleton instance of FAQSemanticCache."""
    return FAQSemanticCache()
