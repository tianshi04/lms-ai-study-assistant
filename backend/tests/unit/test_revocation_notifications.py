from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from unittest.mock import AsyncMock, patch

import pytest

from src.modules.certificate.application import CertificateUseCase
from src.modules.certificate.domain import (
    CertificateRevokedDomainEvent,
    CertificateType,
    VerifiedCertificate,
)
from src.modules.identity.application import enterprise_usecase as ent_uc_module
from src.modules.identity.application.enterprise_usecase import EnterpriseLicenseUseCase
from src.modules.identity.domain import (
    EnterpriseLicense,
    EnterpriseSeatRevokedDomainEvent,
    User,
    UserRole,
)
from src.modules.identity.infrastructure import repository as identity_repo_module
from src.modules.notification.application import event_handlers
from src.modules.notification.domain import EmailCategory, NotificationCategory
from src.shared.auth import CurrentUser
from src.shared.infrastructure.event_bus import EventBus


def _admin_user() -> CurrentUser:
    return CurrentUser(
        id="u_admin", email="admin@lms.ai", full_name="Super Admin", role="ADMIN"
    )


def _make_cert(
    *,
    certificate_id: str,
    user_id: str,
    course_id: str,
    course_title: str,
    certificate_type: CertificateType = CertificateType.COURSE,
    specialization_id: str | None = None,
    is_revoked: bool = False,
) -> VerifiedCertificate:
    return VerifiedCertificate(
        certificate_id=certificate_id,
        user_id=user_id,
        learner_name="Học viên Demo",
        course_id=course_id,
        course_title=course_title,
        partner_name="LMS AI Platform",
        partner_logo_url="",
        issue_date="2026-12-21",
        verification_url=f"https://lms.ai/verify/{certificate_id}",
        qr_code_url="",
        open_badges_json_ld={},
        certificate_type=certificate_type,
        specialization_id=specialization_id,
        is_revoked=is_revoked,
    )


@pytest.mark.asyncio
@patch(
    "src.modules.certificate.application.certificate_usecase.EventBus.publish",
    new_callable=AsyncMock,
)
@patch("src.modules.certificate.application.certificate_usecase.CertificateRepository")
@patch("src.modules.certificate.application.certificate_usecase.async_session_scope")
async def test_revoke_certificate_emits_primary_and_cascaded_events(
    mock_session_scope, mock_repo_class, mock_publish
):
    mock_session_scope.return_value.__aenter__.return_value = AsyncMock()
    mock_repo = mock_repo_class.return_value

    course_cert = _make_cert(
        certificate_id="CERT-COURSE-1",
        user_id="u_learner_1",
        course_id="course_ml_1",
        course_title="Machine Learning 101",
        certificate_type=CertificateType.COURSE,
        is_revoked=False,
    )
    spec_cert = _make_cert(
        certificate_id="SPEC-ML-1",
        user_id="u_learner_1",
        course_id="",
        specialization_id="spec_ml",
        course_title="AI & ML Specialization",
        certificate_type=CertificateType.SPECIALIZATION,
        is_revoked=False,
    )

    mock_repo.get_certificate_by_id = AsyncMock(return_value=course_cert)
    mock_repo.save_certificate = AsyncMock(side_effect=lambda c: c)
    mock_repo.list_specialization_ids_containing_course = AsyncMock(
        return_value=["spec_ml"]
    )
    mock_repo.get_certificates_by_user = AsyncMock(
        return_value=[course_cert, spec_cert]
    )

    ok, msg = await CertificateUseCase().revoke_certificate(
        certificate_id="CERT-COURSE-1",
        reason="Gian lận bài thi cuối kỳ",
        current_user=_admin_user(),
    )

    assert ok is True
    assert "CERT-COURSE-1" in msg
    assert mock_publish.await_count == 2

    primary_event = mock_publish.await_args_list[0].args[0]
    cascaded_event = mock_publish.await_args_list[1].args[0]

    assert isinstance(primary_event, CertificateRevokedDomainEvent)
    assert primary_event.certificate_id == "CERT-COURSE-1"
    assert primary_event.user_id == "u_learner_1"
    assert primary_event.revoked_reason == "Gian lận bài thi cuối kỳ"
    assert primary_event.is_cascaded is False

    assert isinstance(cascaded_event, CertificateRevokedDomainEvent)
    assert cascaded_event.certificate_id == "SPEC-ML-1"
    assert cascaded_event.specialization_id == "spec_ml"
    assert cascaded_event.certificate_type == CertificateType.SPECIALIZATION.value
    assert cascaded_event.is_cascaded is True
    assert "CERT-COURSE-1" in cascaded_event.revoked_reason


@pytest.mark.asyncio
@patch(
    "src.modules.certificate.application.certificate_usecase.EventBus.publish",
    new_callable=AsyncMock,
)
@patch("src.modules.certificate.application.certificate_usecase.CertificateRepository")
@patch("src.modules.certificate.application.certificate_usecase.async_session_scope")
async def test_revoke_certificate_no_event_when_missing_or_already_revoked(
    mock_session_scope, mock_repo_class, mock_publish
):
    mock_session_scope.return_value.__aenter__.return_value = AsyncMock()
    mock_repo = mock_repo_class.return_value

    mock_repo.get_certificate_by_id = AsyncMock(return_value=None)
    ok_missing, _ = await CertificateUseCase().revoke_certificate(
        certificate_id="CERT-404", current_user=_admin_user()
    )
    assert ok_missing is False
    mock_publish.assert_not_awaited()

    already_revoked = _make_cert(
        certificate_id="CERT-OLD",
        user_id="u_learner_1",
        course_id="course_ml_1",
        course_title="ML",
        is_revoked=True,
    )
    mock_repo.get_certificate_by_id = AsyncMock(return_value=already_revoked)
    ok_revoked, _ = await CertificateUseCase().revoke_certificate(
        certificate_id="CERT-OLD", current_user=_admin_user()
    )
    assert ok_revoked is False
    mock_publish.assert_not_awaited()


@pytest.mark.asyncio
async def test_revoke_enterprise_seat_publishes_event_only_on_success(
    monkeypatch: pytest.MonkeyPatch,
):
    published: list[object] = []

    async def _capture_publish(event: object) -> None:
        published.append(event)

    @asynccontextmanager
    async def _fake_session_scope():
        yield object()

    assigned_recently = (datetime.now(UTC) - timedelta(days=2)).isoformat()

    users: dict[str, User] = {
        "u_ok": User(
            id="u_ok",
            email="ok@partner.edu.vn",
            full_name="Học viên A",
            role=UserRole.LEARNER,
            enterprise_seat_key="UIT-SEAT-2026",
            seat_assigned_at=assigned_recently,
        ),
        "u_blocked": User(
            id="u_blocked",
            email="blocked@partner.edu.vn",
            full_name="Học viên B",
            role=UserRole.LEARNER,
            enterprise_seat_key="UIT-SEAT-2026",
            seat_assigned_at=assigned_recently,
        ),
        "u_none": User(
            id="u_none",
            email="none@partner.edu.vn",
            full_name="Học viên C",
            role=UserRole.LEARNER,
            enterprise_seat_key=None,
        ),
    }
    license_obj = EnterpriseLicense(
        key="UIT-SEAT-2026",
        partner_name="Đại học CNTT (UIT)",
        organization_id="org_uit",
        total_seats=50,
        used_seats=2,
        is_active=True,
    )

    class _FakeIdentityRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def get_by_id(self, uid: str) -> User | None:
            return users.get(uid)

        async def save(self, user: User) -> User:
            users[user.id] = user
            return user

    class _FakeLicenseRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def get_by_key(self, key: str) -> EnterpriseLicense | None:
            return license_obj if key == license_obj.key else None

        async def decrement_enterprise_seat(self, key: str) -> bool:
            if key == license_obj.key:
                license_obj.used_seats = max(0, license_obj.used_seats - 1)
                return True
            return False

    class _FakeOrgRepo:
        def __init__(self, _session: object) -> None:
            pass

    class _FakeLearningRepo:
        async def get_user_progress_summaries(
            self, user_ids: list[str]
        ) -> dict[str, tuple[int, float]]:
            return {uid: (1, 55.0 if uid == "u_blocked" else 5.0) for uid in user_ids}

    monkeypatch.setattr(ent_uc_module.EventBus, "publish", _capture_publish)
    monkeypatch.setattr(
        ent_uc_module.database, "async_session_scope", _fake_session_scope
    )
    monkeypatch.setattr(identity_repo_module, "IdentityRepository", _FakeIdentityRepo)
    monkeypatch.setattr(
        identity_repo_module, "EnterpriseLicenseRepository", _FakeLicenseRepo
    )
    monkeypatch.setattr(identity_repo_module, "OrganizationRepository", _FakeOrgRepo)

    uc = EnterpriseLicenseUseCase(
        learning_repo_factory=lambda _s: cast("Any", _FakeLearningRepo())
    )

    # 1. User without seat -> False, no event
    ok_none, _ = await uc.revoke_enterprise_seat("u_none", current_user=_admin_user())
    assert ok_none is False
    assert published == []

    # 2. User within 30 days with >= 20% progress -> False (BR_ACCESS_003), no event
    ok_blocked, _ = await uc.revoke_enterprise_seat(
        "u_blocked", current_user=_admin_user()
    )
    assert ok_blocked is False
    assert published == []

    # 3. Eligible user -> True, publishes EnterpriseSeatRevokedDomainEvent
    ok_revoked, msg = await uc.revoke_enterprise_seat(
        "u_ok", current_user=_admin_user()
    )
    assert ok_revoked is True
    assert "UIT-SEAT-2026" in msg
    assert users["u_ok"].enterprise_seat_key is None
    assert license_obj.used_seats == 1
    assert len(published) == 1
    ev = published[0]
    assert isinstance(ev, EnterpriseSeatRevokedDomainEvent)
    assert ev.user_id == "u_ok"
    assert ev.partner_name == "Đại học CNTT (UIT)"
    assert ev.seat_key == "UIT-SEAT-2026"
    assert ev.organization_id == "org_uit"


@pytest.mark.asyncio
async def test_handle_certificate_revoked_sends_bell_and_email(
    monkeypatch: pytest.MonkeyPatch,
):
    sent_notifs: list[dict] = []
    sent_emails: list[dict] = []

    async def _fake_send_notification(self, **kwargs):
        sent_notifs.append(kwargs)

    async def _fake_enqueue_email(self, **kwargs):
        sent_emails.append(kwargs)

    async def _fake_load_users_and_prefs(_user_ids):
        return {"u_learner_1": ("learner@example.com", "Nguyễn Văn A")}, {}

    monkeypatch.setattr(
        event_handlers.NotificationUseCase,
        "send_notification",
        _fake_send_notification,
    )
    monkeypatch.setattr(
        event_handlers.EmailOutboxUseCase, "enqueue_email", _fake_enqueue_email
    )
    monkeypatch.setattr(
        event_handlers, "_load_users_and_prefs", _fake_load_users_and_prefs
    )

    # 1. Course certificate with HTML characters in reason
    await event_handlers.handle_certificate_revoked(
        CertificateRevokedDomainEvent(
            certificate_id="CERT-100",
            user_id="u_learner_1",
            course_id="c_1",
            certificate_code="CERT-100",
            course_title="Deep Learning",
            revoked_reason="Phát hiện <script>alert(1)</script> sao chép",
            certificate_type="COURSE",
            is_cascaded=False,
        )
    )
    assert len(sent_notifs) == 1
    assert sent_notifs[0]["category"] == NotificationCategory.ACADEMIC
    assert sent_notifs[0]["action_url"] == "/verify/CERT-100"
    assert "Chứng chỉ xác minh" in sent_notifs[0]["title"]

    assert len(sent_emails) == 1
    assert sent_emails[0]["recipient_email"] == "learner@example.com"
    assert sent_emails[0]["category"] == EmailCategory.TRANSACTIONAL
    assert sent_emails[0]["idempotency_key"] == "cert_revoked:CERT-100"
    assert "<script>" not in sent_emails[0]["html_body"]
    assert "&lt;script&gt;" in sent_emails[0]["html_body"]
    assert "/verify/CERT-100" in sent_emails[0]["text_body"]

    # 2. Cascaded Specialization certificate uses "Chứng chỉ Lộ trình"
    sent_notifs.clear()
    sent_emails.clear()
    await event_handlers.handle_certificate_revoked(
        CertificateRevokedDomainEvent(
            certificate_id="SPEC-200",
            user_id="u_learner_1",
            certificate_code="SPEC-200",
            course_title="AI Engineer Track",
            revoked_reason="Thu hồi liên đới",
            certificate_type="SPECIALIZATION",
            specialization_id="spec_1",
            is_cascaded=True,
        )
    )
    assert "Chứng chỉ Lộ trình" in sent_notifs[0]["title"]
    assert sent_emails[0]["idempotency_key"] == "cert_revoked:SPEC-200"

    # 3. Empty user_id guard skips both channels
    sent_notifs.clear()
    sent_emails.clear()
    await event_handlers.handle_certificate_revoked(
        CertificateRevokedDomainEvent(certificate_id="CERT-EMPTY", user_id="")
    )
    assert sent_notifs == []
    assert sent_emails == []


@pytest.mark.asyncio
async def test_handle_enterprise_seat_revoked_sends_bell_and_email(
    monkeypatch: pytest.MonkeyPatch,
):
    sent_notifs: list[dict] = []
    sent_emails: list[dict] = []

    async def _fake_send_notification(self, **kwargs):
        sent_notifs.append(kwargs)

    async def _fake_enqueue_email(self, **kwargs):
        sent_emails.append(kwargs)

    async def _fake_load_users_and_prefs(_user_ids):
        return {"u_seat_1": ("seat@partner.edu.vn", "Trần Thị B")}, {}

    monkeypatch.setattr(
        event_handlers.NotificationUseCase,
        "send_notification",
        _fake_send_notification,
    )
    monkeypatch.setattr(
        event_handlers.EmailOutboxUseCase, "enqueue_email", _fake_enqueue_email
    )
    monkeypatch.setattr(
        event_handlers, "_load_users_and_prefs", _fake_load_users_and_prefs
    )

    await event_handlers.handle_enterprise_seat_revoked(
        EnterpriseSeatRevokedDomainEvent(
            user_id="u_seat_1",
            partner_name="Đại học CNTT",
            seat_key="UIT-2026",
            organization_id="org_uit",
        )
    )
    assert len(sent_notifs) == 1
    assert sent_notifs[0]["recipient_id"] == "u_seat_1"
    assert sent_notifs[0]["category"] == NotificationCategory.SYSTEM
    assert sent_notifs[0]["action_url"] == "/billing?tab=redeem"
    assert "UIT-2026" in sent_notifs[0]["content"]
    assert "Đại học CNTT" in sent_notifs[0]["content"]

    assert len(sent_emails) == 1
    assert sent_emails[0]["recipient_email"] == "seat@partner.edu.vn"
    assert sent_emails[0]["category"] == EmailCategory.TRANSACTIONAL
    assert "idempotency_key" not in sent_emails[0]
    assert "/billing?tab=redeem" in sent_emails[0]["text_body"]

    # Empty user_id skips both channels
    sent_notifs.clear()
    sent_emails.clear()
    await event_handlers.handle_enterprise_seat_revoked(
        EnterpriseSeatRevokedDomainEvent(user_id="", seat_key="UIT-2026")
    )
    assert sent_notifs == []
    assert sent_emails == []


def test_revocation_handlers_registered_on_event_bus():
    event_handlers.register_notification_event_handlers()
    assert event_handlers.handle_certificate_revoked in EventBus._subscribers.get(
        CertificateRevokedDomainEvent, []
    )
    assert event_handlers.handle_enterprise_seat_revoked in EventBus._subscribers.get(
        EnterpriseSeatRevokedDomainEvent, []
    )
