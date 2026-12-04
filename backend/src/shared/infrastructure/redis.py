"""Shared Async Redis infrastructure module for caching and message broker connections."""

import asyncio
import logging

from redis.asyncio import Redis, from_url

from src.shared.config import settings

logger = logging.getLogger(__name__)

_redis_client: Redis | None = None
_redis_loop: asyncio.AbstractEventLoop | None = None


async def get_redis_client() -> Redis:
    """Return singleton async Redis client instance bound to the running event loop."""
    global _redis_client, _redis_loop
    current_loop = asyncio.get_running_loop()
    if (
        _redis_client is not None
        and _redis_loop is not None
        and _redis_loop is not current_loop
    ):
        _redis_client = None
        _redis_loop = None

    if _redis_client is None:
        logger.info(
            "[REDIS] Initializing async Redis connection: %s", settings.REDIS_URL
        )
        _redis_client = from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
        )
        _redis_loop = current_loop
    return _redis_client


async def close_redis_client() -> None:
    """Close active async Redis client connection pool."""
    global _redis_client, _redis_loop
    if _redis_client is not None:
        logger.info("[REDIS] Closing async Redis connection pool...")
        try:
            await _redis_client.aclose()
        except Exception:  # noqa: BLE001, S110
            pass
        _redis_client = None
        _redis_loop = None
        logger.info("[REDIS] Async Redis connection pool closed.")
