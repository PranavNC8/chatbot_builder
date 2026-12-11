"""
AI Support Chatbot - In-Memory Circuit Breaker Service
Tracks health and cooldown states per (provider, model_name) pair.
Trips models into a cooldown window on rate limits (429), server errors (5xx),
or timeouts, while keeping the rest of the cascade operational.
"""

from functools import lru_cache
import logging
import threading
import time
from typing import Dict, Optional

from app.core.config import settings

logger = logging.getLogger(__name__)


class CircuitBreaker:
    """
    In-memory Circuit Breaker to manage per-model availability.
    Maps model_id (e.g. 'gemini:gemini-1.5-flash') to Unix expiration timestamp.
    """

    def __init__(self, default_cooldown_seconds: Optional[int] = None):
        self.default_cooldown: int = (
            default_cooldown_seconds
            if default_cooldown_seconds is not None
            else settings.circuit_cooldown_seconds
        )
        self.cooldowns: Dict[str, float] = {}
        self._lock: threading.Lock = threading.Lock()

    def is_available(self, model_id: str) -> bool:
        """
        Checks if the model is currently available (not in cooldown).
        Returns True if the current time has surpassed the cooldown timestamp.
        """
        now = time.time()
        with self._lock:
            cooldown_expiry = self.cooldowns.get(model_id)
            if cooldown_expiry is None:
                return True

            if now >= cooldown_expiry:
                # Cooldown expired; clear entry and restore availability
                del self.cooldowns[model_id]
                logger.info(
                    "CircuitBreaker: Cooldown expired for '%s'. Model restored to pool.",
                    model_id,
                )
                return True

            logger.debug(
                "CircuitBreaker: Model '%s' is in cooldown (%.1fs remaining).",
                model_id,
                cooldown_expiry - now,
            )
            return False

    def trip(self, model_id: str, cooldown_seconds: Optional[int] = None) -> float:
        """
        Trips the specified model into cooldown state for the given duration.
        Returns the Unix timestamp at which the cooldown expires.
        """
        duration = (
            cooldown_seconds
            if cooldown_seconds is not None
            else self.default_cooldown
        )
        expiry = time.time() + duration
        with self._lock:
            self.cooldowns[model_id] = expiry

        logger.warning(
            "CircuitBreaker: Tripped '%s' into cooldown for %ds (until %d).",
            model_id,
            duration,
            int(expiry),
        )
        return expiry

    def get_remaining_cooldown(self, model_id: str) -> float:
        """Returns the remaining cooldown duration in seconds, or 0.0 if available."""
        with self._lock:
            expiry = self.cooldowns.get(model_id)
            if expiry is None:
                return 0.0
            remaining = expiry - time.time()
            return max(0.0, remaining)

    def reset(self, model_id: Optional[str] = None) -> None:
        """
        Manually clears cooldown for a specific model or resets all models.
        Particularly helpful during unit and integration testing.
        """
        with self._lock:
            if model_id:
                self.cooldowns.pop(model_id, None)
                logger.info("CircuitBreaker: Manually reset '%s'.", model_id)
            else:
                self.cooldowns.clear()
                logger.info("CircuitBreaker: Reset all model cooldowns.")


@lru_cache()
def get_circuit_breaker() -> CircuitBreaker:
    """Returns a cached singleton instance of CircuitBreaker."""
    return CircuitBreaker()

