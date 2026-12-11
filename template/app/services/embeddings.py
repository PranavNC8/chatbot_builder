"""
AI Support Chatbot - Embedding Singleton Service
Loads sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2 exactly once on CPU.
Shares a single instance across the entire application to minimize memory footprint.
"""

import logging
import threading
from typing import List, Optional, Union
import numpy as np
from sentence_transformers import SentenceTransformer
from app.core.config import settings

logger = logging.getLogger(__name__)


class EmbeddingSingleton:
    """
    Thread-safe Singleton class providing text embedding capabilities.
    Forces CPU execution to keep GPU VRAM fully reserved for Tier 3 local models.
    """
    _instance: Optional["EmbeddingSingleton"] = None
    _lock: threading.Lock = threading.Lock()

    def __new__(cls, *args, **kwargs) -> "EmbeddingSingleton":
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = super(EmbeddingSingleton, cls).__new__(cls)
                    cls._instance._initialized = False
        return cls._instance

    def __init__(self, model_name: Optional[str] = None):
        if getattr(self, "_initialized", False):
            return

        with self._lock:
            if getattr(self, "_initialized", False):
                return

            self.model_name = model_name or settings.embedding_model_name
            self.device = "cpu"  # Strict constraint: CPU only to preserve GPU RAM
            logger.info(
                "Initializing EmbeddingSingleton: loading '%s' on %s...",
                self.model_name,
                self.device,
            )
            self._model = SentenceTransformer(self.model_name, device=self.device)
            if hasattr(self._model, "get_embedding_dimension"):
                self._embedding_dim = self._model.get_embedding_dimension()
            else:
                self._embedding_dim = self._model.get_sentence_embedding_dimension()
            self._initialized = True
            logger.info(
                "EmbeddingSingleton initialized successfully (dim=%d).",
                self._embedding_dim,
            )

    @property
    def embedding_dimension(self) -> int:
        """Returns the vector dimensionality of the loaded embedding model."""
        return self._embedding_dim

    @classmethod
    def get_model(cls) -> SentenceTransformer:
        """Returns the underlying SentenceTransformer model instance, initializing if needed."""
        instance = cls()
        return instance._model

    def embed_query(self, text: str) -> np.ndarray:
        """
        Generates a normalized 1D float32 embedding vector for a single query.
        Returns:
            np.ndarray of shape (D,) with L2 norm = 1.0.
        """
        if not text or not text.strip():
            return np.zeros(self._embedding_dim, dtype=np.float32)

        embedding = self._model.encode(
            text,
            convert_to_numpy=True,
            normalize_embeddings=True,
            show_progress_bar=False,
            device=self.device,
        )
        return np.asarray(embedding, dtype=np.float32).flatten()

    def embed_documents(self, texts: List[str]) -> np.ndarray:
        """
        Generates normalized 2D float32 embedding vectors for a list of document strings.
        Returns:
            np.ndarray of shape (N, D) where each row has L2 norm = 1.0.
        """
        if not texts:
            return np.empty((0, self._embedding_dim), dtype=np.float32)

        embeddings = self._model.encode(
            texts,
            convert_to_numpy=True,
            normalize_embeddings=True,
            show_progress_bar=False,
            device=self.device,
            batch_size=32,
        )
        return np.asarray(embeddings, dtype=np.float32)


def get_embedding_service() -> EmbeddingSingleton:
    """Returns the shared EmbeddingSingleton instance."""
    return EmbeddingSingleton()
