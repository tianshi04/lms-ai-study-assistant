"""Rate limiter using Redis sliding window counter for brute-force protection."""

import logging
import time

from src.modules.identity.domain import (
    LOGIN_LOCKOUT_SECONDS,
    LOGIN_MAX_ATTEMPTS,
)
from src.modules.learning.domain import (
    HEARTBEAT_CLOCK_SKEW_SECONDS,
    MAX_HEARTBEAT_DELTA_SECONDS,
    MIN_HEARTBEAT_DELTA_SECONDS,
)
from src.shared.infrastructure.redis import get_redis_client

logger = logging.getLogger(__name__)


async def check_login_rate_limit(identifier: str) -> tuple[bool, int]:
    """Check if login attempt is allowed for the given identifier (email).

    Returns:
        (is_allowed, remaining_seconds_if_blocked).
        If blocked, remaining_seconds > 0 indicates how long until unblocked.
    """
    try:
        redis = await get_redis_client()
        key = f"login_attempts:{identifier}"

        attempts = await redis.get(key)
        if attempts is not None and int(attempts) >= LOGIN_MAX_ATTEMPTS:
            ttl = await redis.ttl(key)
            logger.warning(
                "[RATE_LIMIT] Login blocked for identifier=%s (attempts=%s, ttl=%ss)",
                identifier,
                attempts,
                ttl,
            )
            return False, max(ttl, 0)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "[RATE_LIMIT] Redis error in check_login_rate_limit, failing open: %s", exc
        )

    return True, 0


async def record_failed_login(identifier: str) -> None:
    """Increment the failed login counter for the given identifier."""
    try:
        redis = await get_redis_client()
        key = f"login_attempts:{identifier}"

        pipe = redis.pipeline()
        pipe.incr(key)
        pipe.expire(key, LOGIN_LOCKOUT_SECONDS)
        await pipe.execute()

        logger.info("[RATE_LIMIT] Recorded failed login for identifier=%s", identifier)
    except Exception as exc:  # noqa: BLE001
        logger.warning("[RATE_LIMIT] Redis error in record_failed_login: %s", exc)


async def clear_login_attempts(identifier: str) -> None:
    """Clear the failed login counter after a successful login."""
    try:
        redis = await get_redis_client()
        key = f"login_attempts:{identifier}"
        await redis.delete(key)
    except Exception as exc:  # noqa: BLE001
        logger.warning("[RATE_LIMIT] Redis error in clear_login_attempts: %s", exc)


async def check_learning_heartbeat_rate_limit(
    user_id: str, cooldown_seconds: int = 5
) -> bool:
    """Rate limit study heartbeat to prevent spam script attacks.

    Returns True if allowed, False if throttled.
    Fails open on Redis errors to prevent interrupting legitimate learning.
    """
    try:
        redis = await get_redis_client()
        key = f"rate_limit:study_hb:{user_id}"
        acquired = await redis.set(key, "1", ex=cooldown_seconds, nx=True)
        if not acquired:
            logger.warning(
                "[RATE_LIMIT] Study heartbeat throttled for user_id=%s", user_id
            )
            return False
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "[RATE_LIMIT] Redis error in check_learning_heartbeat_rate_limit, failing open: %s",
            exc,
        )
    return True


async def cap_learning_heartbeat_delta(user_id: str, requested_delta: int) -> int:
    """Cap heartbeat delta_seconds to real elapsed time since the previous heartbeat.

    Prevents claiming 120s of study time every 5s (24x real-time velocity cheat).
    Fails open to ``min(requested_delta, MAX_HEARTBEAT_DELTA_SECONDS)`` on Redis errors.
    """
    clamped = min(requested_delta, MAX_HEARTBEAT_DELTA_SECONDS)
    if clamped < MIN_HEARTBEAT_DELTA_SECONDS:
        return 0
    try:
        redis = await get_redis_client()
        key = f"rate_limit:study_hb_ts:{user_id}"
        now_ts = time.time()
        prev_raw = await redis.get(key)
        await redis.set(key, str(now_ts), ex=MAX_HEARTBEAT_DELTA_SECONDS * 2)
        if prev_raw is not None:
            elapsed = max(0.0, now_ts - float(prev_raw))
            max_realistic = max(
                MIN_HEARTBEAT_DELTA_SECONDS,
                int(elapsed) + HEARTBEAT_CLOCK_SKEW_SECONDS,
            )
            clamped = min(clamped, max_realistic)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "[RATE_LIMIT] Redis error in cap_learning_heartbeat_delta, failing open: %s",
            exc,
        )
    return clamped


async def check_subtitle_job_rate_limit(
    user_id: str,
    max_jobs_per_window: int = 15,
    window_seconds: int = 3600,
) -> tuple[bool, int]:
    """Rate limit subtitle generation/translation jobs per user per hour."""
    try:
        redis = await get_redis_client()
        key = f"subtitle_jobs:{user_id}"
        pipe = redis.pipeline()
        pipe.incr(key)
        pipe.ttl(key)
        results = await pipe.execute()
        count = int(results[0])
        ttl = int(results[1])
        if count == 1 or ttl < 0:
            await redis.expire(key, window_seconds)
            ttl = window_seconds
        if count > max_jobs_per_window:
            return False, max(ttl, 60)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "[RATE_LIMIT] Redis error in check_subtitle_job_rate_limit, failing open: %s",
            exc,
        )
    return True, 0
