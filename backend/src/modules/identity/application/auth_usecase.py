import asyncio
import hashlib
import hmac
import logging
import os
import re
import secrets
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlsplit

import httpx
from google.auth.transport import requests
from google.oauth2 import id_token
from uuid6 import uuid7

from src.modules.identity.domain import (
    DEFAULT_PBKDF2_ITERATIONS,
    EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
    EMAIL_OTP_TTL_SECONDS,
    PASSWORD_MIN_LENGTH,
    TEMP_TOKEN_SINGLE_USE_TTL_SECONDS,
    EmailOtpRequestedDomainEvent,
    EnterpriseSeatAssignedDomainEvent,
    IOtpStore,
    User,
    UserRegisteredDomainEvent,
    UserRole,
)
from src.modules.identity.infrastructure import repository as repo_module
from src.modules.identity.infrastructure.otp_store import RedisOtpStore
from src.modules.partner.domain import IPartnerRepository
from src.shared import auth
from src.shared.infrastructure import database, rate_limiter
from src.shared.infrastructure.event_bus import EventBus

logger = logging.getLogger(__name__)

_EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


GOOGLE_CALLBACK_PATH = "/auth/google/callback"
GOOGLE_CLOCK_SKEW_SECONDS = 10


def _should_sync_google_avatar(current_avatar: str | None, google_picture: str) -> bool:
    """Sync Google profile picture when current avatar is empty, a DiceBear placeholder,
    or an older Google avatar URL; preserve custom uploaded S3 avatars."""
    if not google_picture:
        return False
    if not current_avatar or "api.dicebear.com" in current_avatar:
        return True
    return (
        "googleusercontent.com" in current_avatar and current_avatar != google_picture
    )


def _resolve_google_redirect_uri(redirect_uri: str) -> str:
    """Return the redirect_uri to send to Google together with the client secret.

    The value is client-supplied, so it must be exactly
    `<allow-listed frontend origin>/auth/google/callback`; otherwise the server would
    forward its client secret for an attacker-chosen redirect_uri.
    """
    from src.shared.config import settings

    if not redirect_uri:
        frontend_url = str(settings.FRONTEND_URL or "").rstrip("/")
        if not frontend_url:
            raise ValueError("FRONTEND_URL chưa được cấu hình trên server")
        return f"{frontend_url}{GOOGLE_CALLBACK_PATH}"

    parsed = urlsplit(redirect_uri)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if (
        parsed.path != GOOGLE_CALLBACK_PATH
        or parsed.query
        or parsed.fragment
        or not settings.is_allowed_origin(origin)
    ):
        logger.warning("Rejected Google redirect_uri outside the allow-list")
        raise ValueError("redirect_uri không hợp lệ.")
    return redirect_uri


async def _exchange_google_code(
    code: str, nonce: str = "", redirect_uri: str = ""
) -> dict[str, str | bool]:
    """Exchange Google Authorization Code for user claims via back-channel HTTPS."""
    from src.shared.config import settings

    client_id = settings.GOOGLE_CLIENT_ID
    client_secret = settings.GOOGLE_CLIENT_SECRET

    if not client_id:
        raise ValueError("GOOGLE_CLIENT_ID chưa được cấu hình trên server")

    # If code is a direct JWT ID Token (from Google One Tap credential response)
    if code.count(".") == 2:
        try:
            payload = await asyncio.to_thread(
                id_token.verify_oauth2_token,
                code,
                requests.Request(),
                client_id,
                clock_skew_in_seconds=GOOGLE_CLOCK_SKEW_SECONDS,
            )
        except ValueError as e:
            logger.error("Google ID Token verification failed: %s", e)
            raise ValueError("Token Google không hợp lệ hoặc đã hết hạn.")
        return {
            "google_id": payload.get("sub", ""),
            "email": payload.get("email", ""),
            "name": payload.get("name", payload.get("email", "").split("@")[0]),
            "picture": payload.get("picture", ""),
            "email_verified": bool(payload.get("email_verified", False)),
        }

    if not client_secret:
        raise ValueError("GOOGLE_CLIENT_SECRET chưa được cấu hình trên server")

    effective_redirect_uri = _resolve_google_redirect_uri(redirect_uri)

    token_response = None
    async with httpx.AsyncClient(timeout=10.0) as http_client:
        token_response = await http_client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": effective_redirect_uri,
                "grant_type": "authorization_code",
            },
        )

    if not token_response or token_response.status_code != 200:
        logger.error(
            "Google token exchange failed: %s",
            token_response.text if token_response else "No response",
        )
        raise ValueError("Đổi Authorization Code thất bại. Vui lòng thử lại.")

    token_data = token_response.json()
    id_token_jwt = token_data.get("id_token")
    if not id_token_jwt:
        raise ValueError("Google không trả về ID Token trong phản hồi.")

    # Verify RS256 signature and audience (blocking I/O → offload to thread)
    try:
        payload = await asyncio.to_thread(
            id_token.verify_oauth2_token,
            id_token_jwt,
            requests.Request(),
            client_id,
            clock_skew_in_seconds=GOOGLE_CLOCK_SKEW_SECONDS,
        )
    except ValueError as e:
        logger.error("Google ID Token verification failed: %s", e)
        raise ValueError("Token Google không hợp lệ hoặc đã hết hạn.")

    if nonce:
        token_nonce = payload.get("nonce", "")
        if not isinstance(token_nonce, str) or not hmac.compare_digest(
            token_nonce, nonce
        ):
            logger.warning("Google ID token nonce mismatch")
            raise ValueError("Nonce không khớp — nghi ngờ tấn công Replay!")

    return {
        "google_id": payload.get("sub", ""),
        "email": payload.get("email", ""),
        "name": payload.get("name", payload.get("email", "").split("@")[0]),
        "picture": payload.get("picture", ""),
        "email_verified": bool(payload.get("email_verified", False)),
    }


def hash_password(password: str, salt: bytes | None = None) -> str:
    if salt is None:
        salt = os.urandom(16)
    hashed = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, DEFAULT_PBKDF2_ITERATIONS
    )
    return f"{salt.hex()}:{hashed.hex()}"


def verify_password(password: str, password_hash: str) -> bool:
    if ":" not in password_hash:
        return False
    salt_hex, hash_hex = password_hash.split(":", 1)
    salt = bytes.fromhex(salt_hex)
    new_hash = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, DEFAULT_PBKDF2_ITERATIONS
    ).hex()
    return hmac.compare_digest(new_hash, hash_hex)


def validate_password(password: str) -> str | None:
    """Validate password strength against policy.

    Returns error message string if invalid, None if valid.
    Rules:
      - Minimum PASSWORD_MIN_LENGTH characters
      - At least 1 uppercase letter
      - At least 1 digit
    """
    if not password or len(password) < PASSWORD_MIN_LENGTH:
        return f"Mật khẩu phải chứa ít nhất {PASSWORD_MIN_LENGTH} ký tự."
    if not any(c.isupper() for c in password):
        return "Mật khẩu phải chứa ít nhất 1 chữ in hoa."
    if not any(c.isdigit() for c in password):
        return "Mật khẩu phải chứa ít nhất 1 chữ số."
    return None


def _normalize_otp_purpose(purpose: str) -> str:
    p = str(purpose or "").strip().upper()
    if "REGISTER" in p or p == "1":
        return "REGISTER"
    if "RESET" in p or "PASSWORD" in p or p == "2":
        return "RESET_PASSWORD"
    raise ValueError("Mục đích xác thực OTP không hợp lệ.")


class AuthUseCase:
    def __init__(
        self,
        partner_repo_factory: Callable[[Any], IPartnerRepository] | None = None,
        otp_store: IOtpStore | None = None,
    ) -> None:
        self._partner_repo_factory = partner_repo_factory
        self._otp_store: IOtpStore = otp_store or RedisOtpStore()

    async def _try_auto_assign_partner_seat(
        self, session: Any, user: User
    ) -> EnterpriseSeatAssignedDomainEvent | None:
        """Auto-assigns an active Enterprise Seat when email matches Partner.allowed_domains (BR_PARTNER_001, BR_ACCESS_002)."""
        if (
            self._partner_repo_factory is None
            or not user.email
            or user.enterprise_seat_key
        ):
            return None

        partner_repo = self._partner_repo_factory(session)
        partners = await partner_repo.list_all()
        matched_partner = next(
            (
                p
                for p in partners
                if (getattr(p, "status", "ACTIVE") or "ACTIVE").upper() != "SUSPENDED"
                and p.matches_email_domain(user.email)
            ),
            None,
        )
        if not matched_partner:
            return None

        license_repo = repo_module.EnterpriseLicenseRepository(session)
        license_entity = await license_repo.get_active_available_license_for_org(
            matched_partner.id
        )
        if not license_entity:
            return None

        if not await license_repo.increment_enterprise_seat(license_entity.key):
            return None

        user.enterprise_seat_key = license_entity.key
        user.seat_assigned_at = datetime.now(UTC).isoformat()
        logger.info(
            "Auto-assigned enterprise seat %s (%s) to user %s via email domain match",
            license_entity.key,
            matched_partner.id,
            user.id,
        )
        return EnterpriseSeatAssignedDomainEvent(
            user_id=user.id,
            partner_name=license_entity.partner_name,
            seat_key=license_entity.key,
        )

    async def login(
        self, email: str, password: str
    ) -> tuple[User | None, str, str, str]:
        """Returns (user, access_token, refresh_token, error_message)."""
        is_allowed, remaining = await rate_limiter.check_login_rate_limit(email)
        if not is_allowed:
            mins = max(1, remaining // 60)
            return (
                None,
                "",
                "",
                f"Tài khoản tạm thời bị khóa do nhập sai mật khẩu quá 5 lần. Vui lòng thử lại sau {mins} phút.",
            )

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            user = await repo.get_by_email(email)
            if not user:
                logger.warning("Login failed for email %s: User not found", email)
                await rate_limiter.record_failed_login(email)
                return None, "", "", "Email hoặc mật khẩu không chính xác"

            if not verify_password(password, user.password_hash):
                logger.warning("Login failed for email %s: Invalid password", email)
                await rate_limiter.record_failed_login(email)
                return None, "", "", "Email hoặc mật khẩu không chính xác"

            await rate_limiter.clear_login_attempts(email)
            logger.info("User %s successfully logged in", user.id)
            access_token = auth.create_access_token(
                user_id=user.id,
                email=user.email,
                full_name=user.full_name,
                role=str(user.role),
                avatar_url=user.avatar_url,
            )
            refresh_token = auth.create_refresh_token(user.id)
            return user, access_token, refresh_token, ""

    async def refresh_token(self, refresh_token_str: str) -> tuple[str, str, str]:
        """Returns (new_access_token, new_refresh_token, error_message)."""
        payload = auth.decode_token(refresh_token_str)
        if not payload or payload.get("type") != "refresh":
            return "", "", "Refresh Token không hợp lệ hoặc đã hết hạn"

        user_id = payload.get("sub")
        if not user_id:
            return "", "", "Refresh Token chứa thông tin không hợp lệ"

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            user = await repo.get_by_id(user_id)
            if not user:
                return "", "", "Không tìm thấy người dùng sở hữu token"

            new_access_token = auth.create_access_token(
                user_id=user.id,
                email=user.email,
                full_name=user.full_name,
                role=str(user.role),
                avatar_url=user.avatar_url,
            )
            new_refresh_token = auth.create_refresh_token(user.id)
            return new_access_token, new_refresh_token, ""

    async def register(
        self, email: str, password: str, full_name: str, role_str: str
    ) -> tuple[User | None, str]:
        email = (email or "").strip().lower()
        val_err = validate_password(password)
        if val_err:
            return None, val_err

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            existing = await repo.get_by_email(email)
            if existing:
                logger.warning("Registration failed: Email %s already exists", email)
                return None, "Email đăng ký đã tồn tại trên hệ thống."

            user_role = UserRole.LEARNER
            if role_str:
                try:
                    parsed_role = UserRole(role_str)
                    if parsed_role != UserRole.LEARNER:
                        logger.warning(
                            "Blocked privilege escalation to %s during public register for %s",
                            parsed_role.value,
                            email,
                        )
                except ValueError:
                    pass

            new_id = f"user_{uuid7().hex}"
            hashed_pw = hash_password(password)

            user = User(
                id=new_id,
                email=email,
                full_name=full_name,
                role=user_role,
                avatar_url=f"https://api.dicebear.com/7.x/avataaars/svg?seed={email}",
                password_hash=hashed_pw,
            )

            # Do NOT auto-assign partner enterprise seats on unverified public Register;
            # only verified email flows (OTP / Google OAuth) may claim domain seats.
            saved_user = await repo.save(user)
            logger.info(
                "Successfully registered new user %s with email %s", new_id, email
            )

        # Trigger domain event AFTER DB transaction commit
        await EventBus.publish(
            UserRegisteredDomainEvent(
                user_id=new_id,
                email=email,
                full_name=full_name,
            )
        )

        return saved_user, ""

    async def google_register_verify(
        self, authorization_code: str, nonce: str = "", redirect_uri: str = ""
    ) -> tuple[str, str, str, str, bool, str]:
        """Returns (temp_token, email, full_name, avatar_url, is_already_registered, error_message)."""
        if not authorization_code:
            return "", "", "", "", False, "Mã Google Authorization Code không hợp lệ"

        claims = await _exchange_google_code(authorization_code, nonce, redirect_uri)
        email = str(claims["email"])
        google_id = str(claims["google_id"])
        full_name = str(claims["name"])
        avatar_url = str(claims["picture"])

        if not email or not google_id:
            return "", "", "", "", False, "Không thể xác thực thông tin từ Google"
        if claims.get("email_verified") is not True:
            return (
                "",
                "",
                "",
                "",
                False,
                "Tài khoản Google chưa xác minh địa chỉ email.",
            )

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            existing_user = await repo.get_by_google_id(google_id)
            if not existing_user:
                existing_user = await repo.get_by_email(email)

            if existing_user:
                return (
                    "",
                    existing_user.email,
                    existing_user.full_name,
                    existing_user.avatar_url,
                    True,
                    "Tài khoản với email này đã tồn tại. Vui lòng chuyển sang Đăng nhập!",
                )

            temp_token = auth.create_google_temp_token(
                email=email,
                google_id=google_id,
                full_name=full_name,
                avatar_url=avatar_url,
            )
            return temp_token, email, full_name, avatar_url, False, ""

    async def complete_google_registration(
        self, temp_token: str, password: str, full_name: str, role_str: str
    ) -> tuple[User | None, str, str, str]:
        """Returns (user, access_token, refresh_token, error_message)."""
        payload = auth.decode_token(temp_token)
        if not payload or payload.get("type") != "google_temp_registration":
            return (
                None,
                "",
                "",
                "Phiên xác thực Google đã hết hạn. Vui lòng thử lại từ bước 1.",
            )

        email = payload.get("email")
        google_id = payload.get("sub")
        avatar_url = payload.get("avatar_url", "")
        if not email or not google_id:
            return None, "", "", "Thông tin Google không hợp lệ."

        val_err = validate_password(password)
        if val_err:
            return None, "", "", val_err

        jti = str(payload.get("jti", "") or "")
        if jti:
            consumed = await self._otp_store.consume_temp_token_jti(
                jti, TEMP_TOKEN_SINGLE_USE_TTL_SECONDS
            )
            if not consumed:
                return (
                    None,
                    "",
                    "",
                    "Phiên xác thực Google đã được sử dụng. Vui lòng thử lại từ bước 1.",
                )

        if role_str and role_str not in (
            UserRole.LEARNER.value,
            "LEARNER",
            "learner",
            "USER_ROLE_UNSPECIFIED",
            "0",
        ):
            logger.warning(
                "Ignored non-learner role '%s' during Email OTP self-registration for %s",
                role_str,
                email,
            )
        role = UserRole.LEARNER

        final_name = (
            full_name or payload.get("full_name") or email.split("@")[0]
        ).strip()
        user_id = f"user_{uuid7().hex}"
        password_hash = hash_password(password)

        new_user = User(
            id=user_id,
            email=email,
            full_name=final_name,
            role=role,
            avatar_url=avatar_url,
            password_hash=password_hash,
            google_id=google_id,
        )

        seat_event: EnterpriseSeatAssignedDomainEvent | None = None
        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            existing = await repo.get_by_email(email)
            if existing:
                return None, "", "", "Tài khoản với email này đã tồn tại."

            seat_event = await self._try_auto_assign_partner_seat(session, new_user)
            saved_user = await repo.save(new_user)

        await EventBus.publish(
            UserRegisteredDomainEvent(
                user_id=user_id,
                email=email,
                full_name=final_name,
            )
        )
        if seat_event is not None:
            await EventBus.publish(seat_event)

        access_token = auth.create_access_token(
            user_id=saved_user.id,
            email=saved_user.email,
            full_name=saved_user.full_name,
            role=str(saved_user.role),
            avatar_url=saved_user.avatar_url,
        )
        refresh_token = auth.create_refresh_token(saved_user.id)
        return saved_user, access_token, refresh_token, ""

    async def send_email_otp(
        self, email: str, purpose: str
    ) -> tuple[bool, str, int, int]:
        """Generate and queue a single-use 6-digit OTP stored in Redis (fail-closed)."""
        clean_email = (email or "").strip().lower()
        if not clean_email or not _EMAIL_REGEX.match(clean_email):
            raise ValueError("Địa chỉ email không hợp lệ.")

        norm_purpose = _normalize_otp_purpose(purpose)
        allowed, retry_after, quota_msg = await self._otp_store.check_send_allowed(
            clean_email, norm_purpose
        )
        if not allowed:
            return False, quota_msg, 0, retry_after

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            existing = await repo.get_by_email(clean_email)

        if norm_purpose == "REGISTER" and existing is not None:
            raise ValueError(
                "Email này đã được đăng ký trên hệ thống. Vui lòng chuyển sang Đăng nhập!"
            )

        if norm_purpose == "RESET_PASSWORD" and existing is None:
            # Anti-enumeration: respond identically without dispatching email
            return (
                True,
                "Nếu email tồn tại trong hệ thống, mã xác thực OTP đã được gửi tới hộp thư của bạn.",
                EMAIL_OTP_TTL_SECONDS,
                EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
            )

        otp_code = f"{secrets.randbelow(1_000_000):06d}"
        await self._otp_store.save_otp(
            clean_email, norm_purpose, otp_code, EMAIL_OTP_TTL_SECONDS
        )
        await EventBus.publish(
            EmailOtpRequestedDomainEvent(
                email=clean_email,
                otp_code=otp_code,
                purpose=norm_purpose,
                expires_minutes=max(1, EMAIL_OTP_TTL_SECONDS // 60),
            )
        )
        return (
            True,
            "Đã gửi mã xác thực OTP tới hộp thư của bạn.",
            EMAIL_OTP_TTL_SECONDS,
            EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
        )

    async def verify_email_otp(
        self, email: str, otp_code: str, purpose: str
    ) -> tuple[str, str, str, str]:
        """Verify 6-digit OTP and issue isolated short-lived temp_token."""
        clean_email = (email or "").strip().lower()
        clean_code = (otp_code or "").strip()
        if not clean_email or not _EMAIL_REGEX.match(clean_email):
            return "", "", "", "Địa chỉ email không hợp lệ."
        if not clean_code or len(clean_code) != 6 or not clean_code.isdigit():
            return "", "", "", "Mã OTP phải gồm đúng 6 chữ số."

        norm_purpose = _normalize_otp_purpose(purpose)
        ok, err_msg = await self._otp_store.verify_and_consume_otp(
            clean_email, norm_purpose, clean_code
        )
        if not ok:
            return "", "", "", err_msg

        if norm_purpose == "REGISTER":
            temp_token = auth.create_email_register_temp_token(clean_email)
            return temp_token, clean_email, "", ""

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            user = await repo.get_by_email(clean_email)

        if not user:
            return "", "", "", "Không tìm thấy tài khoản tương ứng."

        temp_token = auth.create_password_reset_temp_token(
            email=clean_email,
            full_name=user.full_name,
        )
        return temp_token, clean_email, user.full_name, ""

    async def complete_email_registration(
        self, temp_token: str, password: str, full_name: str, role_str: str
    ) -> tuple[User | None, str, str, str]:
        """Complete registration after Email OTP verification (google_id stays NULL)."""
        payload = auth.decode_token(temp_token)
        if not payload or payload.get("type") != "email_temp_registration":
            return (
                None,
                "",
                "",
                "Phiên xác thực Email đã hết hạn. Vui lòng xác thực OTP lại từ bước 1.",
            )

        email = str(payload.get("email", "") or "").strip().lower()
        if not email:
            return None, "", "", "Thông tin xác thực Email không hợp lệ."

        val_err = validate_password(password)
        if val_err:
            return None, "", "", val_err

        jti = str(payload.get("jti", "") or "")
        if jti:
            consumed = await self._otp_store.consume_temp_token_jti(
                jti, TEMP_TOKEN_SINGLE_USE_TTL_SECONDS
            )
            if not consumed:
                return (
                    None,
                    "",
                    "",
                    "Phiên xác thực Email đã được sử dụng. Vui lòng thử lại từ bước 1.",
                )

        if role_str and role_str not in (
            UserRole.LEARNER.value,
            "LEARNER",
            "learner",
            "USER_ROLE_UNSPECIFIED",
            "0",
        ):
            logger.warning(
                "Ignored non-learner role '%s' during Email OTP self-registration for %s",
                role_str,
                email,
            )
        role = UserRole.LEARNER

        final_name = (full_name or email.split("@")[0]).strip()
        user_id = f"user_{uuid7().hex}"
        password_hash = hash_password(password)

        new_user = User(
            id=user_id,
            email=email,
            full_name=final_name,
            role=role,
            avatar_url=f"https://api.dicebear.com/7.x/avataaars/svg?seed={email}",
            password_hash=password_hash,
            google_id=None,
        )

        seat_event: EnterpriseSeatAssignedDomainEvent | None = None
        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            existing = await repo.get_by_email(email)
            if existing:
                return None, "", "", "Tài khoản với email này đã tồn tại."
            seat_event = await self._try_auto_assign_partner_seat(session, new_user)
            saved_user = await repo.save(new_user)

        await EventBus.publish(
            UserRegisteredDomainEvent(
                user_id=user_id,
                email=email,
                full_name=final_name,
            )
        )
        if seat_event is not None:
            await EventBus.publish(seat_event)

        access_token = auth.create_access_token(
            user_id=saved_user.id,
            email=saved_user.email,
            full_name=saved_user.full_name,
            role=str(saved_user.role),
            avatar_url=saved_user.avatar_url,
        )
        refresh_token = auth.create_refresh_token(saved_user.id)
        return saved_user, access_token, refresh_token, ""

    async def google_login(
        self, authorization_code: str, nonce: str = "", redirect_uri: str = ""
    ) -> tuple[User | None, str, str, str]:
        """Returns (user, access_token, refresh_token, error_message)."""
        if not authorization_code:
            return None, "", "", "Mã Google Authorization Code không hợp lệ"

        claims = await _exchange_google_code(authorization_code, nonce, redirect_uri)
        email = str(claims["email"])
        google_id = str(claims["google_id"])
        full_name = str(claims.get("name", "") or email.split("@")[0])
        avatar_url = str(claims.get("picture", ""))
        email_verified = claims.get("email_verified") is True

        if not email_verified:
            logger.warning(
                "Google auth denied for email %s: Google email_verified is False or missing",
                email,
            )
            return (
                None,
                "",
                "",
                "Không thể đăng nhập: Địa chỉ email chưa được Google xác minh.",
            )

        just_registered = False
        seat_event: EnterpriseSeatAssignedDomainEvent | None = None
        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            user = await repo.get_by_google_id(google_id)
            if not user:
                user = await repo.get_by_email(email)

            if not user:
                # Auto-provision new user on first Google sign-in (JIT Provisioning)
                user = User(
                    id=f"user_{uuid7().hex}",
                    email=email,
                    full_name=full_name,
                    role=UserRole.LEARNER,
                    avatar_url=avatar_url,
                    password_hash="",
                    google_id=google_id,
                )
                seat_event = await self._try_auto_assign_partner_seat(session, user)
                user = await repo.save(user)
                just_registered = True
            else:
                updated = False
                if not user.google_id:
                    user.google_id = google_id
                    updated = True
                if _should_sync_google_avatar(user.avatar_url, avatar_url):
                    user.avatar_url = avatar_url
                    updated = True
                if updated:
                    user = await repo.save(user)

        if just_registered:
            await EventBus.publish(
                UserRegisteredDomainEvent(
                    user_id=user.id,
                    email=email,
                    full_name=full_name,
                )
            )
            if seat_event is not None:
                await EventBus.publish(seat_event)

        access_token = auth.create_access_token(
            user_id=user.id,
            email=user.email,
            full_name=user.full_name,
            role=str(user.role),
            avatar_url=user.avatar_url,
        )
        refresh_token = auth.create_refresh_token(user.id)
        return user, access_token, refresh_token, ""

    async def google_reset_password_verify(
        self, authorization_code: str, nonce: str = "", redirect_uri: str = ""
    ) -> tuple[str, str, str, str]:
        """Returns (temp_token, email, full_name, error_message)."""
        payload = await _exchange_google_code(authorization_code, nonce, redirect_uri)
        if not payload:
            return "", "", "", "Mã xác thực Google không hợp lệ hoặc đã hết hạn."

        if payload.get("email_verified") is not True:
            return (
                "",
                "",
                "",
                "Không thể đặt lại mật khẩu: Địa chỉ email chưa được Google xác minh.",
            )

        raw_email = payload.get("email", "")
        email = (raw_email if isinstance(raw_email, str) else "").strip().lower()
        raw_name = payload.get("name", "")
        full_name = (raw_name if isinstance(raw_name, str) else "").strip()
        raw_google_id = payload.get("google_id", "")
        google_id = raw_google_id if isinstance(raw_google_id, str) else ""
        raw_picture = payload.get("picture", "")
        picture_str = raw_picture if isinstance(raw_picture, str) else ""

        if not email:
            return "", "", "", "Không tìm thấy email trong thông tin Google."

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            user = await repo.get_by_email(email)
            if not user:
                return (
                    "",
                    "",
                    "",
                    "Tài khoản chưa được đăng ký trong hệ thống. Vui lòng tạo tài khoản mới!",
                )

            temp_token = auth.create_password_reset_temp_token(
                email=email,
                google_id=google_id,
                full_name=full_name or user.full_name,
                avatar_url=picture_str or user.avatar_url,
            )
            return temp_token, email, user.full_name, ""

    async def complete_reset_password(
        self, temp_token: str, new_password: str
    ) -> tuple[User | None, str, str, str]:
        """Returns (user, access_token, refresh_token, error_message)."""
        payload = auth.decode_token(temp_token)
        if not payload or payload.get("type") != "password_reset_temp":
            return (
                None,
                "",
                "",
                "Mã xác thực quá hạn hoặc không hợp lệ. Vui lòng bấm Quên mật khẩu lại!",
            )

        email = str(payload.get("email", "") or "").strip().lower()
        if not email:
            return None, "", "", "Thông tin xác thực không hợp lệ."

        val_err = validate_password(new_password)
        if val_err:
            return None, "", "", val_err

        jti = str(payload.get("jti", "") or "")
        if jti:
            consumed = await self._otp_store.consume_temp_token_jti(
                jti, TEMP_TOKEN_SINGLE_USE_TTL_SECONDS
            )
            if not consumed:
                return (
                    None,
                    "",
                    "",
                    "Mã xác thực đã được sử dụng. Vui lòng yêu cầu đặt lại mật khẩu lại!",
                )

        async with database.async_session_scope() as session:
            repo = repo_module.IdentityRepository(session)
            user = await repo.get_by_email(email)
            if not user:
                return None, "", "", "Không tìm thấy tài khoản để đặt lại mật khẩu."

            user.password_hash = hash_password(new_password)
            google_id = str(payload.get("google_id", "") or "").strip()
            if google_id and not user.google_id:
                user.google_id = google_id

            saved_user = await repo.save(user)

        access_token = auth.create_access_token(
            user_id=saved_user.id,
            email=saved_user.email,
            full_name=saved_user.full_name,
            role=str(saved_user.role),
            avatar_url=saved_user.avatar_url,
        )
        refresh_token = auth.create_refresh_token(saved_user.id)
        return saved_user, access_token, refresh_token, ""
