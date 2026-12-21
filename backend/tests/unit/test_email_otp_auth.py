import pytest
from uuid6 import uuid7

from src.modules.identity.application.auth_usecase import AuthUseCase
from src.modules.identity.application.invitation_usecase import InvitationUseCase
from src.modules.identity.domain import (
    EnterpriseLicense,
    InvitationStatus,
    InvitationType,
    ScopeType,
    User,
    UserRole,
)
from src.modules.identity.domain.events import (
    EmailOtpRequestedDomainEvent,
    InvitationSentDomainEvent,
)
from src.modules.identity.infrastructure import otp_store as otp_store_module
from src.modules.identity.infrastructure.otp_store import (
    InMemoryOtpStore,
    RedisOtpStore,
)
from src.modules.identity.infrastructure.repository import (
    EnterpriseLicenseRepository,
    IdentityRepository,
    InvitationRepository,
)
from src.shared import auth
from src.shared.auth import CurrentUserContext
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.event_bus import EventBus
from tests.conftest import check_postgres_available


@pytest.mark.asyncio
async def test_in_memory_otp_store_cooldown_lockout_and_jti_single_use():
    store = InMemoryOtpStore()
    email = "otp_unit@example.com"

    allowed, retry, _msg = await store.check_send_allowed(email, "REGISTER")
    assert allowed is True
    assert retry == 0

    await store.save_otp(email, "REGISTER", "123456", ttl_seconds=600)

    # Immediate resend blocked by cooldown
    allowed2, retry2, msg2 = await store.check_send_allowed(email, "REGISTER")
    assert allowed2 is False
    assert retry2 > 0
    assert "chờ" in msg2.lower()

    # 5 wrong attempts invalidate the OTP
    for i in range(4):
        ok, err = await store.verify_and_consume_otp(email, "REGISTER", "000000")
        assert ok is False
        assert f"còn {4 - i}" in err

    ok_5, err_5 = await store.verify_and_consume_otp(email, "REGISTER", "000000")
    assert ok_5 is False
    assert "5 lần" in err_5

    # Even correct code no longer works after lockout invalidation
    ok_after, _ = await store.verify_and_consume_otp(email, "REGISTER", "123456")
    assert ok_after is False

    # Valid code succeeds once and is consumed immediately
    await store.save_otp(email, "RESET_PASSWORD", "654321", ttl_seconds=600)
    ok_good, err_good = await store.verify_and_consume_otp(
        email, "RESET_PASSWORD", "654321"
    )
    assert ok_good is True
    assert err_good == ""
    ok_reuse, _ = await store.verify_and_consume_otp(email, "RESET_PASSWORD", "654321")
    assert ok_reuse is False

    # Temp token JTI single-use check
    assert await store.consume_temp_token_jti("jti_abc", 900) is True
    assert await store.consume_temp_token_jti("jti_abc", 900) is False


@pytest.mark.asyncio
async def test_redis_otp_store_fail_closed_on_redis_outage(monkeypatch):
    async def _broken_redis():
        raise ConnectionError("Redis unavailable")

    monkeypatch.setattr(otp_store_module, "get_redis_client", _broken_redis)
    store = RedisOtpStore()

    with pytest.raises(RuntimeError):
        await store.check_send_allowed("fail@example.com", "REGISTER")

    with pytest.raises(RuntimeError):
        await store.verify_and_consume_otp("fail@example.com", "REGISTER", "123456")

    with pytest.raises(RuntimeError):
        await store.consume_temp_token_jti("jti_fail", 900)


@pytest.mark.asyncio(loop_scope="function")
async def test_email_otp_register_reset_and_token_isolation(monkeypatch):
    check_postgres_available()
    published_events: list[object] = []

    async def _capture_publish(event: object) -> None:
        published_events.append(event)

    monkeypatch.setattr(EventBus, "publish", _capture_publish)

    otp_store = InMemoryOtpStore()
    auth_uc = AuthUseCase(otp_store=otp_store)
    unique_email = f"otp_learner_{uuid7().hex}@example.com"

    # 1. Anti-enumeration on RESET_PASSWORD for unknown email
    ok_unknown, msg_unknown, _, _ = await auth_uc.send_email_otp(
        unique_email, "RESET_PASSWORD"
    )
    assert ok_unknown is True
    assert "nếu email tồn tại" in msg_unknown.lower()
    assert not any(
        isinstance(ev, EmailOtpRequestedDomainEvent) for ev in published_events
    )

    # 2. Send OTP for REGISTER
    ok_send, _msg, ttl, cooldown = await auth_uc.send_email_otp(
        unique_email, "REGISTER"
    )
    assert ok_send is True
    assert ttl == 600
    assert cooldown == 60
    otp_events = [
        ev for ev in published_events if isinstance(ev, EmailOtpRequestedDomainEvent)
    ]
    assert len(otp_events) == 1
    otp_code = otp_events[0].otp_code

    # 3. Verify OTP -> issues email_temp_registration token
    temp_token, ret_email, _full_name, err = await auth_uc.verify_email_otp(
        unique_email, otp_code, "REGISTER"
    )
    assert err == ""
    assert ret_email == unique_email
    assert temp_token != ""

    # Token-type confusion rejected across Google & Reset flows
    g_user, _, _, g_err = await auth_uc.complete_google_registration(
        temp_token=temp_token,
        password="StrongPass123",
        full_name="Test",
        role_str=UserRole.LEARNER.value,
    )
    assert g_user is None
    assert g_err != ""

    r_user, _, _, r_err = await auth_uc.complete_reset_password(
        temp_token=temp_token, new_password="StrongPass123"
    )
    assert r_user is None
    assert r_err != ""

    google_temp = auth.create_google_temp_token(
        email=unique_email, google_id="g_fake", full_name="G"
    )
    e_user, _, _, e_err = await auth_uc.complete_email_registration(
        temp_token=google_temp,
        password="StrongPass123",
        full_name="Email User",
        role_str=UserRole.LEARNER.value,
    )
    assert e_user is None
    assert e_err != ""

    # 4. Complete Email Registration (verify ADMIN escalation attempt is forced down to LEARNER)
    (
        saved_user,
        access_tok,
        refresh_tok,
        reg_err,
    ) = await auth_uc.complete_email_registration(
        temp_token=temp_token,
        password="InitialPassword123",
        full_name="Học Viên Email",
        role_str=UserRole.ADMIN.value,
    )
    assert reg_err == ""
    assert saved_user is not None
    assert saved_user.email == unique_email
    assert saved_user.role == UserRole.LEARNER
    assert saved_user.google_id is None
    assert access_tok != ""
    assert refresh_tok != ""

    # Replaying the same single-use temp_token must fail
    replay_user, _, _, replay_err = await auth_uc.complete_email_registration(
        temp_token=temp_token,
        password="InitialPassword123",
        full_name="Replay",
        role_str=UserRole.LEARNER.value,
    )
    assert replay_user is None
    assert "đã được sử dụng" in replay_err.lower()

    # Cooldown prevents immediate resend, and after cooldown duplicate REGISTER raises ValueError
    ok_cd, msg_cd, _, retry_cd = await auth_uc.send_email_otp(unique_email, "REGISTER")
    assert ok_cd is False
    assert retry_cd > 0
    assert "chờ" in msg_cd.lower()

    otp_store._cooldowns.clear()
    with pytest.raises(ValueError, match="đã được đăng ký"):
        await auth_uc.send_email_otp(unique_email, "REGISTER")

    # 5. Reset Password via Email OTP (preserves google_id=None)
    published_events.clear()
    ok_reset_send, _, _, _ = await auth_uc.send_email_otp(
        unique_email, "RESET_PASSWORD"
    )
    assert ok_reset_send is True
    reset_events = [
        ev for ev in published_events if isinstance(ev, EmailOtpRequestedDomainEvent)
    ]
    assert len(reset_events) == 1

    reset_token, reset_email, reset_name, reset_verr = await auth_uc.verify_email_otp(
        unique_email, reset_events[0].otp_code, "RESET_PASSWORD"
    )
    assert reset_verr == ""
    assert reset_email == unique_email
    assert reset_name == "Học Viên Email"

    # Weak password fails validation
    weak_user, _, _, weak_err = await auth_uc.complete_reset_password(
        temp_token=reset_token, new_password="weak"
    )
    assert weak_user is None
    assert weak_err != ""

    # Valid password reset succeeds and keeps google_id=None
    updated_user, _, _, reset_done_err = await auth_uc.complete_reset_password(
        temp_token=reset_token, new_password="UpdatedSecret456"
    )
    assert reset_done_err == ""
    assert updated_user is not None
    assert updated_user.google_id is None

    # Replay of reset_token rejected
    reused_reset, _, _, reused_err = await auth_uc.complete_reset_password(
        temp_token=reset_token, new_password="AnotherSecret789"
    )
    assert reused_reset is None
    assert "đã được sử dụng" in reused_err.lower()

    # New password works for standard login
    logged_in_user, _, _, login_err = await auth_uc.login(
        unique_email, "UpdatedSecret456"
    )
    assert login_err == ""
    assert logged_in_user is not None
    assert logged_in_user.id == saved_user.id


@pytest.mark.asyncio(loop_scope="function")
async def test_resend_invitation_renews_expired_and_emits_event(monkeypatch):
    check_postgres_available()
    published: list[object] = []

    async def _capture_publish(event: object) -> None:
        published.append(event)

    monkeypatch.setattr(EventBus, "publish", _capture_publish)

    inv_uc = InvitationUseCase()
    admin_id = f"admin_{uuid7().hex}"
    admin_email = f"admin_{uuid7().hex}@example.com"
    seat_key = f"ENT-RESEND-{uuid7().hex[:8].upper()}"
    async with async_session_scope() as session:
        await IdentityRepository(session).save(
            User(
                id=admin_id,
                email=admin_email,
                full_name="Super Admin",
                role=UserRole.ADMIN,
            )
        )
        await EnterpriseLicenseRepository(session).create_license(
            EnterpriseLicense(
                key=seat_key,
                partner_name="Resend Test Enterprise",
                total_seats=10,
                used_seats=0,
                is_active=True,
                scope_type=ScopeType.ALL_COURSES,
            )
        )

    admin_user = CurrentUserContext(
        id=admin_id,
        email=admin_email,
        full_name="Super Admin",
        role=UserRole.ADMIN.value,
    )
    invitee_email = f"guest_{uuid7().hex}@example.com"

    created = await inv_uc.create_invitation(
        invitation_type=InvitationType.ENTERPRISE_SEAT.value,
        invitee_email=invitee_email,
        target_id=seat_key,
        target_name="Resend Test Enterprise",
        role_id="MEMBER",
        current_user=admin_user,
    )
    inv_id = created["id"]
    first_token = created["token"]

    async with async_session_scope() as session:
        inv_repo = InvitationRepository(session)
        inv = await inv_repo.get_by_id(inv_id)
        assert inv is not None
        inv.status = InvitationStatus.EXPIRED
        await inv_repo.save(inv)

    published.clear()
    resent, ok, msg = await inv_uc.resend_invitation(
        current_user=admin_user, invitation_id=inv_id
    )
    assert ok is True
    assert invitee_email in msg
    assert resent["status"] == InvitationStatus.PENDING.value
    assert resent["token"] != first_token

    # Verify rotated token_hash was persisted in PostgreSQL (old token invalid, new token valid)
    with pytest.raises(ValueError, match="không tồn tại"):
        await inv_uc.get_invitation_by_token(first_token)
    loaded_by_new_token = await inv_uc.get_invitation_by_token(resent["token"])
    assert loaded_by_new_token is not None
    assert loaded_by_new_token["id"] == inv_id
    assert loaded_by_new_token["status"] == InvitationStatus.PENDING.value

    sent_events = [ev for ev in published if isinstance(ev, InvitationSentDomainEvent)]
    assert len(sent_events) == 1
    assert sent_events[0].email == invitee_email
    assert sent_events[0].raw_token == resent["token"]


@pytest.mark.asyncio(loop_scope="function")
async def test_register_blocks_admin_privilege_escalation(monkeypatch):
    check_postgres_available()

    async def _noop_publish(_event: object) -> None:
        return None

    monkeypatch.setattr(EventBus, "publish", _noop_publish)
    auth_uc = AuthUseCase(otp_store=InMemoryOtpStore())
    email = f"block_admin_{uuid7().hex}@example.com"
    user, err = await auth_uc.register(
        email=email,
        password="StrongPassword123",
        full_name="Attacker",
        role_str=UserRole.ADMIN.value,
    )
    assert err == ""
    assert user is not None
    assert user.role == UserRole.LEARNER


@pytest.mark.asyncio(loop_scope="function")
async def test_redis_otp_store_atomic_lua_concurrent_race():
    import asyncio

    from src.shared.infrastructure.redis import get_redis_client

    try:
        client = await get_redis_client()
        await client.ping()  # type: ignore[misc]
    except Exception:  # noqa: BLE001
        pytest.skip("Redis container is not reachable")

    store = RedisOtpStore()
    email = f"race_{uuid7().hex}@example.com"
    await store.save_otp(email, "REGISTER", "492817", ttl_seconds=300)

    # Fire 10 concurrent verifications with the valid OTP — Lua atomicity guarantees ONLY 1 wins
    outcomes = await asyncio.gather(
        *[store.verify_and_consume_otp(email, "REGISTER", "492817") for _ in range(10)]
    )
    success_count = sum(1 for ok, _ in outcomes if ok)
    assert success_count == 1

    # Fire 10 concurrent wrong guesses on a fresh OTP — must lock out cleanly after 5 attempts
    email2 = f"race_wrong_{uuid7().hex}@example.com"
    await store.save_otp(email2, "REGISTER", "112233", ttl_seconds=300)
    wrong_outcomes = await asyncio.gather(
        *[store.verify_and_consume_otp(email2, "REGISTER", "999999") for _ in range(10)]
    )
    assert all(not ok for ok, _ in wrong_outcomes)
    ok_after, _ = await store.verify_and_consume_otp(email2, "REGISTER", "112233")
    assert ok_after is False
