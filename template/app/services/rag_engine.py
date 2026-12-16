"""
AI Support Chatbot - Lightweight Runtime RAG Engine
Retrieves top-K semantically relevant document chunks from persistent ChromaDB
filtered by configured user role (e.g., 'general', 'all', or a custom role slug).
"""

from functools import lru_cache
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

import chromadb
from app.core.bot_config import get_bot_config
from app.core.config import settings
from app.services.embeddings import EmbeddingSingleton, get_embedding_service

logger = logging.getLogger(__name__)

CHUNK_SEPARATOR = "\n\n---\n\n"


class RAGEngine:
    """
    Lightweight Runtime RAG Retrieval Engine.
    Connects to local ChromaDB vector store and retrieves relevant product/workflow
    documentation chunks tailored to the active user role.
    """

    def __init__(
        self,
        chroma_dir: Optional[Union[str, Path]] = None,
        collection_name: Optional[str] = None,
        embedding_service: Optional[EmbeddingSingleton] = None,
        top_k: Optional[int] = None,
    ):
        cfg_rag = get_bot_config().rag
        self.chroma_dir: Path = (
            Path(chroma_dir) if chroma_dir else settings.chroma_db_dir
        )
        self._explicit_collection: bool = collection_name is not None
        self.collection_name: str = collection_name or cfg_rag.collection_name
        self.top_k: int = top_k if top_k is not None else cfg_rag.rag_top_k
        self.embedding_service: EmbeddingSingleton = (
            embedding_service or get_embedding_service()
        )

        logger.info(
            "Initializing RAGEngine (dir='%s', collection='%s', top_k=%d)...",
            self.chroma_dir,
            self.collection_name,
            self.top_k,
        )

        # Initialize persistent client and get or create target collection
        self.chroma_dir.mkdir(parents=True, exist_ok=True)
        self.client = chromadb.PersistentClient(path=str(self.chroma_dir))
        self.collection = self.client.get_or_create_collection(
            name=self.collection_name,
            metadata={"hnsw:space": "cosine"},
        )
        logger.info(
            "RAGEngine ready. Collection '%s' contains %d items.",
            self.collection_name,
            self.collection.count(),
        )

    def _get_collection(self):
        """Returns the active ChromaDB collection, re-fetching if config collection_name changed."""
        if not self._explicit_collection:
            desired_name = get_bot_config().rag.collection_name
            if desired_name != self.collection_name:
                logger.info(
                    "RAG collection changed from '%s' to '%s'. Re-fetching collection.",
                    self.collection_name,
                    desired_name,
                )
                self.collection_name = desired_name
                self.collection = self.client.get_or_create_collection(
                    name=self.collection_name,
                    metadata={"hnsw:space": "cosine"},
                )
        return self.collection

    @staticmethod
    def _build_where_filter(user_role: Optional[str]) -> Optional[Dict[str, Any]]:
        """
        Builds strict ChromaDB metadata query filter based on user role:
        - Empty, 'all', or 'default' -> falls back to default_role_id (or 'general')
        - Always filters to {clean_role, 'general', 'all'} so one persona never leaks another's docs
        """
        default_role_id = (get_bot_config().get_default_role().id or "general").strip().lower()
        clean_role = (user_role or "").strip().lower()
        if clean_role in ("all", "default", ""):
            clean_role = default_role_id
        allowed_roles = list({clean_role, "general", "all"})
        return {"role": {"$in": allowed_roles}}

    def retrieve_context(
        self,
        query: str,
        user_role: str = "all",
        top_k: Optional[int] = None,
    ) -> str:
        """
        Generates query embedding, performs role-filtered vector search in ChromaDB,
        and joins top matching chunks with separator '\\n\\n---\\n\\n'.

        Args:
            query: The user inquiry or search query.
            user_role: Configured user role slug (or 'general' / 'all' for unfiltered search).
            top_k: Optional override for number of chunks to retrieve (defaults to settings.rag_top_k).

        Returns:
            Concatenated context string of retrieved document chunks, or empty string.
        """
        if not query or not query.strip():
            logger.debug("Empty query passed to retrieve_context; returning empty string.")
            return ""

        collection = self._get_collection()
        total_items = collection.count()
        if total_items == 0:
            logger.warning(
                "RAG collection '%s' is empty. Context retrieval will return empty results. "
                "Ensure scripts/build_rag_index.py has been executed.",
                self.collection_name,
            )
            return ""

        k = top_k if top_k is not None else get_bot_config().rag.rag_top_k
        actual_k = min(k, total_items)
        if actual_k <= 0:
            return ""

        # Generate dense query embedding vector
        query_vector = self.embedding_service.embed_query(query.strip())

        query_kwargs: Dict[str, Any] = {
            "query_embeddings": [query_vector.tolist()],
            "n_results": actual_k,
        }

        where_filter = self._build_where_filter(user_role)
        if where_filter is not None:
            query_kwargs["where"] = where_filter

        logger.debug(
            "Executing ChromaDB query (k=%d, where=%s) for: '%s'",
            actual_k,
            where_filter,
            query[:60],
        )

        try:
            results = collection.query(**query_kwargs)
        except Exception as exc:
            logger.error("Error querying ChromaDB collection '%s': %s", self.collection_name, exc)
            return ""

        documents = results.get("documents", [[]])
        if not documents or not documents[0]:
            logger.debug("No documents matched RAG query for role '%s'.", user_role)
            return ""

        matched_chunks: List[str] = documents[0]
        logger.info(
            "Retrieved %d context chunks for role '%s' (query: '%s').",
            len(matched_chunks),
            user_role,
            query[:50],
        )

        return CHUNK_SEPARATOR.join(matched_chunks)


@lru_cache()
def get_rag_engine() -> RAGEngine:
    """Returns a cached singleton instance of RAGEngine."""
    return RAGEngine()

