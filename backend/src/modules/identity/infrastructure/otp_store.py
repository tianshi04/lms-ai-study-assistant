import hashlib
import hmac
import json
import logging
import time
from typing import Any

from src.modules.identity.domain import (
    EMAIL_OTP_MAX_SENDS_PER_WINDOW,
    EMAIL_OTP_MAX_VERIFY_ATTEMPTS,
    EMAIL_OTP_RATE_WINDOW_SECONDS,
    EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
    IOtpStore,
)
from src.shared.config import settings
from src.shared.infrastructure.redis import get_redis_client

logger = logging.getLogger(__name__)

# Atomic Lua scripts prevent TOCTOU race conditions under concurrent requests
_SAVE_OTP_LUA = """
redis.call('SETEX', KEYS[1], tonumber(ARGV[2]), ARGV[1])
redis.call('SETEX', KEYS[2], tonumber(ARGV[3]), '1')
local cnt = redis.call('INCR', KEYS[3])
if cnt == 1 then
    redis.call('EXPIRE', KEYS[3], tonumber(ARGV[4]))
end
return cnt
"""

_VERIFY_AND_CONSUME_OTP_LUA = """
local raw = redis.call('GET', KEYS[1])
if not raw then
    return {0, -1}
end
local data = cjson.decode(raw)
local expected = tostring(data['digest'] or '')
local actual = tostring(ARGV[1] or '')
local diff = 0
if #expected ~= #actual then
    diff = 1
else
    for i = 1, #expected do
        if string.byte(expected, i) ~= string.byte(actual, i) then
            diff = 1
        end
    end
end
if diff == 0 and #expected > 0 then
    redis.call('DEL', KEYS[1])
    return {1, 0}
end
local attempts = tonumber(data['attempts'] or 0) + 1
local max_att = tonumber(ARGV[2])
if attempts >= max_att then
    redis.call('DEL', KEYS[1])
    return {0, 0}
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl and pttl > 0 then
    data['attempts'] = attempts
    redis.call('PSETEX', KEYS[1], pttl, cjson.encode(data))
    return {0, max_att - attempts}
end
redis.call('DEL', KEYS[1])
return {0, -1}
"""


def _hash_otp_digest(email: str, purpose: str, otp_code: str) -> str:
    msg = f"{purpose}:{email.strip().lower()}:{otp_code.strip()}".encode()
    return hmac.new(settings.JWT_SECRET.encode(), msg, hashlib.sha256).hexdigest()


class RedisOtpStore(IOtpStore):
    """Fail-closed Redis store for single-use Email OTP and temp-token replay protection."""

    def _otp_key(self, email: str, purpose: str) -> str:
        return f"otp:code:{purpose}:{email.strip().lower()}"

    def _cooldown_key(self, email: str, purpose: str) -> str:
        return f"otp:cooldown:{purpose}:{email.strip().lower()}"

    def _window_key(self, email: str, purpose: str) -> str:
        return f"otp:window:{purpose}:{email.strip().lower()}"

    def _jti_key(self, jti: str) -> str:
        return f"auth:temp_jti_used:{jti}"

    async def check_send_allowed(
        self, email: str, purpose: str
    ) -> tuple[bool, int, str]:
        try:
            client = await get_redis_client()
            cooldown_ttl = await client.ttl(self._cooldown_key(email, purpose))
            if isinstance(cooldown_ttl, int) and cooldown_ttl > 0:
                return (
                    False,
                    cooldown_ttl,
                    f"Vui lòng chờ {cooldown_ttl} giây trước khi yêu cầu mã OTP mới.",
                )

            window_raw = await client.get(self._window_key(email, purpose))
            send_count = int(window_raw) if window_raw else 0
            if send_count >= EMAIL_OTP_MAX_SENDS_PER_WINDOW:
                win_ttl = await client.ttl(self._window_key(email, purpose))
                wait_sec = max(
                    1,
                    int(win_ttl)
                    if isinstance(win_ttl, int) and win_ttl > 0
                    else EMAIL_OTP_RATE_WINDOW_SECONDS,
                )
                mins = max(1, (wait_sec + 59) // 60)
                return (
                    False,
                    wait_sec,
                    f"Bạn đã yêu cầu gửi mã OTP quá nhiều lần. Vui lòng thử lại sau {mins} phút.",
                )
            return True, 0, ""
        except Exception as exc:
            logger.error("[OTP] Redis fail-closed on check_send_allowed: %s", exc)
            raise RuntimeError(
                "Dịch vụ xác thực OTP tạm thời gián đoạn. Vui lòng thử lại sau."
            ) from exc

    async def save_otp(
        self, email: str, purpose: str, otp_code: str, ttl_seconds: int
    ) -> None:
        digest = _hash_otp_digest(email, purpose, otp_code)
        payload = json.dumps({"digest": digest, "attempts": 0})
        try:
            client = await get_redis_client()
            otp_key = self._otp_key(email, purpose)
            cooldown_key = self._cooldown_key(email, purpose)
            window_key = self._window_key(email, purpose)
            await client.eval(  # type: ignore[misc]
                _SAVE_OTP_LUA,
                3,
                otp_key,
                cooldown_key,
                window_key,
                payload,
                str(max(1, ttl_seconds)),
                str(EMAIL_OTP_RESEND_COOLDOWN_SECONDS),
                str(EMAIL_OTP_RATE_WINDOW_SECONDS),
            )
        except Exception as exc:
            logger.error("[OTP] Redis fail-closed on save_otp: %s", exc)
            raise RuntimeError(
                "Không thể khởi tạo mã xác thực OTP. Vui lòng thử lại sau."
            ) from exc

    async def verify_and_consume_otp(
        self, email: str, purpose: str, otp_code: str
    ) -> tuple[bool, str]:
        try:
            client = await get_redis_client()
            otp_key = self._otp_key(email, purpose)
            actual_digest = _hash_otp_digest(email, purpose, otp_code)
            res: Any = await client.eval(  # type: ignore[misc]
                _VERIFY_AND_CONSUME_OTP_LUA,
                1,
                otp_key,
                actual_digest,
                str(EMAIL_OTP_MAX_VERIFY_ATTEMPTS),
            )
            matched = int(res[0]) == 1
            remaining_or_code = int(res[1])
            if matched:
                return True, ""
            if remaining_or_code < 0:
                return False, "Mã OTP không tồn tại hoặc đã hết hạn."
            if remaining_or_code == 0:
                return (
                    False,
                    "Bạn đã nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu mã mới.",
                )
            return False, f"Mã OTP không chính xác (còn {remaining_or_code} lần thử)."
        except Exception as exc:
            logger.error("[OTP] Redis fail-closed on verify_and_consume_otp: %s", exc)
            raise RuntimeError(
                "Dịch vụ xác thực OTP tạm thời gián đoạn. Vui lòng thử lại sau."
            ) from exc

    async def consume_temp_token_jti(self, jti: str, ttl_seconds: int) -> bool:
        if not jti:
            return False
        try:
            client = await get_redis_client()
            res = await client.set(
                self._jti_key(jti), "1", ex=max(60, ttl_seconds), nx=True
            )
            return bool(res)
        except Exception as exc:
            logger.error("[OTP] Redis fail-closed on consume_temp_token_jti: %s", exc)
            raise RuntimeError(
                "Không thể xác minh trạng thái phiên xác thực. Vui lòng thử lại."
            ) from exc


class InMemoryOtpStore(IOtpStore):
    """In-memory deterministic OTP store for isolated unit tests."""

    def __init__(self) -> None:
        self._otps: dict[tuple[str, str], tuple[str, int, float]] = {}
        self._cooldowns: dict[tuple[str, str], float] = {}
        self._windows: dict[tuple[str, str], tuple[int, float]] = {}
        self._used_jtis: dict[str, float] = {}

    async def check_send_allowed(
        self, email: str, purpose: str
    ) -> tuple[bool, int, str]:
        now = time.monotonic()
        key = (email.strip().lower(), purpose)
        cd_exp = self._cooldowns.get(key, 0.0)
        if cd_exp > now:
            rem = max(1, int(cd_exp - now))
            return False, rem, f"Vui lòng chờ {rem} giây trước khi yêu cầu mã OTP mới."
        win_cnt, win_exp = self._windows.get(key, (0, 0.0))
        if win_exp > now and win_cnt >= EMAIL_OTP_MAX_SENDS_PER_WINDOW:
            rem = max(1, int(win_exp - now))
            mins = max(1, (rem + 59) // 60)
            return (
                False,
                rem,
                f"Bạn đã yêu cầu gửi mã OTP quá nhiều lần. Vui lòng thử lại sau {mins} phút.",
            )
        return True, 0, ""

    async def save_otp(
        self, email: str, purpose: str, otp_code: str, ttl_seconds: int
    ) -> None:
        now = time.monotonic()
        key = (email.strip().lower(), purpose)
        digest = _hash_otp_digest(email, purpose, otp_code)
        self._otps[key] = (digest, 0, now + ttl_seconds)
        self._cooldowns[key] = now + EMAIL_OTP_RESEND_COOLDOWN_SECONDS
        win_cnt, win_exp = self._windows.get(key, (0, 0.0))
        if win_exp <= now:
            self._windows[key] = (1, now + EMAIL_OTP_RATE_WINDOW_SECONDS)
        else:
            self._windows[key] = (win_cnt + 1, win_exp)

    async def verify_and_consume_otp(
        self, email: str, purpose: str, otp_code: str
    ) -> tuple[bool, str]:
        now = time.monotonic()
        key = (email.strip().lower(), purpose)
        entry = self._otps.get(key)
        if not entry or entry[2] <= now:
            self._otps.pop(key, None)
            return False, "Mã OTP không tồn tại hoặc đã hết hạn."

        expected_digest, attempts, exp = entry
        actual_digest = _hash_otp_digest(email, purpose, otp_code)
        if hmac.compare_digest(expected_digest, actual_digest):
            self._otps.pop(key, None)
            return True, ""

        attempts += 1
        if attempts >= EMAIL_OTP_MAX_VERIFY_ATTEMPTS:
            self._otps.pop(key, None)
            return False, "Bạn đã nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu mã mới."

        self._otps[key] = (expected_digest, attempts, exp)
        left = EMAIL_OTP_MAX_VERIFY_ATTEMPTS - attempts
        return False, f"Mã OTP không chính xác (còn {left} lần thử)."

    async def consume_temp_token_jti(self, jti: str, ttl_seconds: int) -> bool:
        if not jti:
            return False
        now = time.monotonic()
        exp = self._used_jtis.get(jti, 0.0)
        if exp > now:
            return False
        self._used_jtis[jti] = now + max(60, ttl_seconds)
        return True
