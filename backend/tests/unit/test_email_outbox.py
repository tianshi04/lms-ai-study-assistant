from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest

from src.modules.certificate.domain.events import CertificateIssuedDomainEvent
from src.modules.forum.domain.events import ForumReplyCreatedDomainEvent
from src.modules.identity.domain.entities import User, UserRole
from src.modules.identity.domain.events import (
    EmailOtpRequestedDomainEvent,
    InvitationSentDomainEvent,
)
from src.modules.notification.application import event_handlers
from src.modules.notification.application.email_outbox_usecase import EmailOutboxUseCase
from src.modules.notification.domain import (
    EmailDeliveryStatus,
    EmailMessagePayload,
    EmailOutbox,
    IEmailProvider,
    NotificationCategory,
    NotificationPreferences,
)
from src.modules.notification.infrastructure.email_providers import (
    DisabledEmailProvider,
    ResendEmailProvider,
    SmtpEmailProvider,
    get_email_provider,
)
from src.modules.notification.infrastructure.email_templates import (
    render_certificate_email,
    render_invitation_email,
    render_notification_email,
    render_otp_email,
    render_payment_receipt_email,
)
from src.modules.payment.domain.events import PaymentCompletedDomainEvent
from src.shared.config import settings


def test_email_templates_render_brand_and_escape_html():
    otp = render_otp_email(
        otp_code="482910",
        purpose_label="Đăng ký tài khoản mới",
        expires_minutes=10,
        brand_name="LMS AI Platform",
    )
    assert "482910" in otp.html_body
    assert "482910" in otp.text_body
    assert "LMS AI Platform" in otp.subject

    xss_name = '<script>alert("xss")</script>'
    inv = render_invitation_email(
        inviter_name=xss_name,
        target_name="Đội ngũ <b>AI</b>",
        role_label="Giảng viên",
        invitation_type_label="Lời mời Tổ chức",
        personal_message="Chào mừng & hợp tác",
        accept_url="https://example.com/invitations/tok123",
        expires_days=7,
    )
    assert "<script>" not in inv.html_body
    assert "&lt;script&gt;" in inv.html_body
    assert "<b>AI</b>" not in inv.html_body
    assert "&lt;b&gt;AI&lt;/b&gt;" in inv.html_body
    assert "https://example.com/invitations/tok123" in inv.text_body

    cert = render_certificate_email(
        recipient_name="Nguyễn Văn A",
        course_title="Machine Learning Cơ Bản",
        certificate_code="CERT-999",
        verify_url="https://example.com/verify/cert-1",
        pdf_url="https://example.com/api/v1/certificates/cert-1/pdf?download=1",
    )
    assert "CERT-999" in cert.html_body
    assert "tải xuống bản in PDF chính thức" in cert.html_body
    assert "https://example.com/verify/cert-1" in cert.text_body

    receipt = render_payment_receipt_email(
        recipient_name="Trần Thị B",
        order_ref="ORD12345",
        item_title="Khóa học Python",
        amount_formatted="499.000 ₫",
        paid_at_display="29/11/2026 09:30 (UTC+7)",
        action_url="https://example.com/learn/c1",
    )
    assert "ORD12345" in receipt.html_body
    assert "499.000 ₫" in receipt.html_body
    assert "Khóa học Python" in receipt.text_body

    notif = render_notification_email(
        subject="[LMS AI Platform] Thông báo",
        heading="Bài tập mới",
        content="Line 1\nLine 2 & <img src=x onerror=alert(1)>",
        recipient_name="Học viên",
        action_label="Làm bài ngay",
        action_url="https://example.com/learn/c1",
        unsubscribe_url="https://example.com/account-settings",
    )
    assert "<img" not in notif.html_body
    assert "&lt;img" in notif.html_body
    assert "Quản lý tùy chọn nhận thông báo qua Email" in notif.html_body
    assert "https://example.com/account-settings" in notif.text_body


def test_email_outbox_entity_backoff_and_retry():
    base = datetime(2026, 11, 29, 10, 0, 0, tzinfo=UTC)
    item = EmailOutbox(
        id="mail_1",
        recipient_email="learner@example.com",
        subject="Hello",
        html_body="<p>Hi</p>",
        max_attempts=4,
    )

    # Exponential backoff: 60s -> 240s -> 960s -> FAILED on attempt 4
    item.attempts = 1
    item.record_failure("smtp timeout", now=base, retry_base_seconds=60)
    assert item.status == EmailDeliveryStatus.PENDING
    assert item.next_attempt_at == base + timedelta(seconds=60)

    item.attempts = 2
    item.record_failure("smtp timeout", now=base, retry_base_seconds=60)
    assert item.status == EmailDeliveryStatus.PENDING
    assert item.next_attempt_at == base + timedelta(seconds=240)

    item.attempts = 3
    item.record_failure("smtp timeout", now=base, retry_base_seconds=60)
    assert item.status == EmailDeliveryStatus.PENDING
    assert item.next_attempt_at == base + timedelta(seconds=960)

    item.attempts = 4
    item.record_failure("permanent bounce", now=base, retry_base_seconds=60)
    assert item.status == EmailDeliveryStatus.FAILED
    assert item.last_error == "permanent bounce"

    item.reset_for_retry(now=base)
    assert item.status == EmailDeliveryStatus.PENDING
    assert item.attempts == 0
    assert item.last_error == ""

    item.mark_sent(now=base)
    assert item.status == EmailDeliveryStatus.SENT
    assert item.sent_at == base


def test_notification_preferences_allows_in_app_and_email():
    prefs_off = NotificationPreferences(
        user_id="u1",
        enable_in_app=False,
        enable_email=False,
        enable_academic_reminders=False,
        enable_community_replies=False,
        enable_announcements=False,
    )
    assert prefs_off.allows_in_app(NotificationCategory.SYSTEM) is True
    assert prefs_off.allows_in_app(NotificationCategory.ACADEMIC) is False
    assert prefs_off.allows_email(NotificationCategory.SYSTEM) is False
    assert prefs_off.allows_email(NotificationCategory.ANNOUNCEMENT) is False

    prefs_partial = NotificationPreferences(
        user_id="u2",
        enable_in_app=True,
        enable_email=True,
        enable_academic_reminders=True,
        enable_community_replies=False,
        enable_announcements=True,
    )
    assert prefs_partial.allows_email(NotificationCategory.ACADEMIC) is True
    assert prefs_partial.allows_email(NotificationCategory.COMMUNITY) is False
    assert prefs_partial.allows_email(NotificationCategory.ANNOUNCEMENT) is True


@pytest.mark.asyncio
async def test_email_providers_mime_and_resend(monkeypatch):
    disabled = DisabledEmailProvider()
    assert disabled.is_configured is False
    with pytest.raises(RuntimeError):
        await disabled.send_email(
            EmailMessagePayload(
                recipient_email="u@example.com",
                subject="Test",
                html_body="<p>Hi</p>",
            )
        )

    smtp = SmtpEmailProvider(
        host="localhost",
        port=1025,
        from_address="no-reply@lms-ai.edu.vn",
        from_name="LMS AI Platform",
        reply_to="support@lms-ai.edu.vn",
    )
    assert smtp.is_configured is True
    mime = smtp._build_mime_message(
        EmailMessagePayload(
            recipient_email="student@example.com",
            recipient_name="Sinh Viên",
            subject="Chào mừng",
            html_body="<p>Xin chào</p>",
            text_body="Xin chào",
            unsubscribe_url="https://example.com/account-settings",
        )
    )
    assert "no-reply@lms-ai.edu.vn" in mime["From"]
    assert mime["Reply-To"] == "support@lms-ai.edu.vn"
    assert mime["List-Unsubscribe"] == "<https://example.com/account-settings>"

    captured_req: dict[str, Any] = {}

    class _FakeResponse:
        status_code = 200
        text = '{"id": "email_1"}'

    class _FakeAsyncClient:
        def __init__(self, timeout: float = 15.0) -> None:
            _ = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb) -> None:
            _ = (exc_type, exc, tb)

        async def post(self, url: str, headers: dict, json: dict):
            captured_req["url"] = url
            captured_req["headers"] = headers
            captured_req["json"] = json
            return _FakeResponse()

    monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)
    resend = ResendEmailProvider(
        api_key="re_test_123",
        api_url="https://api.resend.com/emails",
        from_address="no-reply@lms-ai.edu.vn",
        from_name="LMS AI Platform",
    )
    assert resend.is_configured is True
    await resend.send_email(
        EmailMessagePayload(
            recipient_email="student@example.com",
            subject="Resend Subject",
            html_body="<p>Body</p>",
            unsubscribe_url="https://example.com/account-settings",
        )
    )
    assert captured_req["url"] == "https://api.resend.com/emails"
    assert captured_req["json"]["to"] == ["student@example.com"]  # type: ignore[index]

    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "disabled")
    assert isinstance(get_email_provider(), DisabledEmailProvider)


@pytest.mark.asyncio
async def test_email_outbox_usecase_dispatch_and_admin_rbac():
    class _FakeProvider(IEmailProvider):
        def __init__(self, should_fail: bool = False) -> None:
            self.should_fail = should_fail
            self.sent: list[EmailMessagePayload] = []

        @property
        def provider_name(self) -> str:
            return "smtp"

        @property
        def is_configured(self) -> bool:
            return True

        @property
        def from_address(self) -> str:
            return "no-reply@lms-ai.edu.vn"

        @property
        def from_name(self) -> str:
            return "LMS AI Platform"

        @property
        def smtp_host(self) -> str:
            return "localhost"

        @property
        def smtp_port(self) -> int:
            return 1025

        async def send_email(self, message: EmailMessagePayload) -> None:
            if self.should_fail:
                raise ConnectionError("SMTP connection refused")
            self.sent.append(message)

    outbox_repo = AsyncMock()
    outbox_repo.enqueue.side_effect = lambda item: item
    outbox_repo.enqueue_batch.side_effect = lambda items: len(items)
    outbox_repo.recover_stale_sending.return_value = 0

    provider = _FakeProvider()
    now = datetime(2026, 11, 29, 10, 0, 0, tzinfo=UTC)
    uc = EmailOutboxUseCase(
        outbox_repo=outbox_repo,
        provider_factory=lambda: provider,
        clock=lambda: now,
    )

    # Invalid address skipped
    skipped = await uc.enqueue_email(
        recipient_email="not-an-email",
        subject="Bad",
        html_body="<p>Bad</p>",
    )
    assert skipped is None

    queued = await uc.enqueue_email(
        recipient_email="User@Example.COM",
        subject="Xin chào",
        html_body="<p>Xin chào</p>",
    )
    assert queued is not None
    assert queued.recipient_email == "user@example.com"

    # Dispatch batch success
    queued.attempts = 1
    outbox_repo.claim_due_batch.return_value = [queued]
    outbox_repo.save_delivery_result.side_effect = lambda item: item
    processed = await uc.dispatch_due_batch()
    assert processed == 1
    assert len(provider.sent) == 1
    assert queued.status == EmailDeliveryStatus.SENT

    # Admin RBAC enforcement
    with pytest.raises(PermissionError):
        await uc.get_admin_overview(actor_is_admin=False)
    with pytest.raises(PermissionError):
        await uc.list_admin_outbox(actor_is_admin=False)
    with pytest.raises(PermissionError):
        await uc.retry_failed_email(actor_is_admin=False, email_id="m1")
    with pytest.raises(PermissionError):
        await uc.send_admin_test_email(
            actor_is_admin=False, recipient_email="a@example.com"
        )
    with pytest.raises(PermissionError):
        await uc.compose_admin_email(
            actor_is_admin=False,
            recipient_emails=["a@example.com"],
            target_audience="CUSTOM",
            subject="Hi",
            content="Body",
        )

    # Compose custom emails deduplicated cleanly
    count, ok, _msg = await uc.compose_admin_email(
        actor_is_admin=True,
        recipient_emails=["a@example.com", "A@example.com", "invalid"],
        target_audience="CUSTOM",
        subject="Bảo trì hệ thống",
        content="Hệ thống nâng cấp lúc 23:00.",
        action_label="Xem thêm",
        action_url="/courses",
    )
    assert ok is True
    assert count == 1


@pytest.mark.asyncio
async def test_event_handlers_invitation_payment_certificate_forum(monkeypatch):
    enqueued_calls: list[dict] = []
    batch_calls: list[list[EmailOutbox]] = []

    class _FakeEmailUC:
        async def enqueue_email(self, **kwargs):
            enqueued_calls.append(kwargs)

        async def enqueue_batch_emails(self, items):
            batch_calls.append(list(items))
            return len(items)

    monkeypatch.setattr(event_handlers, "EmailOutboxUseCase", _FakeEmailUC)

    class _FakeNotifUC:
        async def send_notification(self, **kwargs):
            _ = kwargs

    monkeypatch.setattr(event_handlers, "NotificationUseCase", _FakeNotifUC)

    # 1. InvitationSentDomainEvent without invitee_id (external invitee email)
    await event_handlers.handle_invitation_sent(
        InvitationSentDomainEvent(
            invitation_id="inv_1",
            email="external.guest@example.com",
            organization_id="org_1",
            role="INSTRUCTOR",
            invited_by="u_owner",
            invitee_id="",
            target_name="Đại học Bách Khoa",
            inviter_name="Admin Org",
            raw_token="tok_abc_123",
            invitation_type="ORGANIZATION_MEMBER",
        )
    )
    assert len(enqueued_calls) == 1
    assert enqueued_calls[0]["recipient_email"] == "external.guest@example.com"
    assert "tok_abc_123" in enqueued_calls[0]["text_body"]

    # 2. EmailOtpRequestedDomainEvent
    await event_handlers.handle_email_otp_requested(
        EmailOtpRequestedDomainEvent(
            email="newuser@example.com",
            otp_code="654321",
            purpose="REGISTER",
            expires_minutes=10,
        )
    )
    assert enqueued_calls[-1]["recipient_email"] == "newuser@example.com"
    assert "654321" not in enqueued_calls[-1]["subject"]
    assert "654321" in enqueued_calls[-1]["html_body"]

    # Mock contacts & preferences for payment, certificate, forum
    contacts_map = {
        "u_paid": ("buyer@example.com", "Người Mua"),
        "u_cert": ("grad@example.com", "Tốt Nghiệp"),
        "u_author_muted": ("muted@example.com", "Tác Giả Tắt Mail"),
        "u_author_active": ("active@example.com", "Tác Giả Bật Mail"),
    }
    prefs_map = {
        "u_author_muted": NotificationPreferences(
            user_id="u_author_muted",
            enable_email=True,
            enable_community_replies=False,
        ),
        "u_author_active": NotificationPreferences(
            user_id="u_author_active",
            enable_email=True,
            enable_community_replies=True,
        ),
    }

    async def _fake_load(user_ids):
        return (
            {uid: contacts_map[uid] for uid in user_ids if uid in contacts_map},
            {uid: prefs_map[uid] for uid in user_ids if uid in prefs_map},
        )

    monkeypatch.setattr(event_handlers, "_load_users_and_prefs", _fake_load)

    # 3. PaymentCompletedDomainEvent
    await event_handlers.handle_payment_completed(
        PaymentCompletedDomainEvent(
            order_id="ord_99",
            user_id="u_paid",
            target_type="COURSE",
            target_id="c_1",
            item_title="Khóa học AI Thực chiến",
            amount=599000.0,
            currency="VND",
            transaction_ref="VNPAY99",
        )
    )
    assert enqueued_calls[-1]["recipient_email"] == "buyer@example.com"
    assert enqueued_calls[-1]["idempotency_key"] == "payment_receipt:ord_99"
    assert "599.000 ₫" in enqueued_calls[-1]["html_body"]

    # 4. CertificateIssuedDomainEvent
    await event_handlers.handle_certificate_issued(
        CertificateIssuedDomainEvent(
            certificate_id="cert_1",
            user_id="u_cert",
            course_id="c_1",
            course_title="Python Nâng Cao",
            certificate_code="CODE-CERT-1",
        )
    )
    assert enqueued_calls[-1]["recipient_email"] == "grad@example.com"
    assert enqueued_calls[-1]["idempotency_key"] == "cert_issued:cert_1"

    # 5. Forum reply: self-reply skipped, muted pref skipped, active pref queued with 10m bucket
    await event_handlers.handle_forum_reply_created(
        ForumReplyCreatedDomainEvent(
            reply_id="r1",
            thread_id="t1",
            course_id="c1",
            author_id="u_author_active",
            thread_author_id="u_author_active",
            author_name="Self",
            content="Own reply",
        )
    )
    assert len(batch_calls) == 0

    await event_handlers.handle_forum_reply_created(
        ForumReplyCreatedDomainEvent(
            reply_id="r2",
            thread_id="t1",
            course_id="c1",
            author_id="u_replier",
            thread_author_id="u_author_muted",
            author_name="Replier",
            content="Muted reply",
        )
    )
    assert len(batch_calls) == 0

    await event_handlers.handle_forum_reply_created(
        ForumReplyCreatedDomainEvent(
            reply_id="r3",
            thread_id="t1",
            course_id="c1",
            author_id="u_replier",
            thread_author_id="u_author_active",
            author_name="Replier",
            content="Helpful answer",
        )
    )
    assert len(batch_calls) == 1
    assert batch_calls[0][0].recipient_email == "active@example.com"
    assert (batch_calls[0][0].idempotency_key or "").startswith("forum_reply:t1:")


@pytest.mark.asyncio
async def test_compose_admin_email_audience_learners():
    sample_users = [
        User(
            id="u1",
            email="learner1@example.com",
            full_name="Học Viên 1",
            role=UserRole.LEARNER,
        ),
        User(
            id="u2",
            email="learner2@example.com",
            full_name="Học Viên 2",
            role=UserRole.LEARNER,
        ),
    ]
    outbox_repo = AsyncMock()
    outbox_repo.enqueue_batch.side_effect = lambda items: len(items)

    id_repo = AsyncMock()
    id_repo.list_users_for_broadcast.return_value = sample_users

    uc = EmailOutboxUseCase(
        outbox_repo=outbox_repo,
        identity_repo_factory=lambda _session: id_repo,
    )
    queued, ok, _msg = await uc.compose_admin_email(
        actor_is_admin=True,
        recipient_emails=[],
        target_audience="LEARNERS",
        subject="Lịch học tuần mới",
        content="Chúc các bạn học tập hiệu quả!",
    )
    assert ok is True
    assert queued == 2


@pytest.mark.asyncio
async def test_otp_redaction_and_crlf_header_sanitization():
    from src.modules.notification.presentation.notification_handler import (
        _to_pb_email_item,
    )

    rendered = render_otp_email(
        otp_code="739182",
        purpose_label="Đăng ký tài khoản mới",
        expires_minutes=10,
    )
    assert "739182" not in rendered.subject
    assert "739182" in rendered.html_body

    delivered_payloads: list[EmailMessagePayload] = []

    class _RecordingProvider(IEmailProvider):
        @property
        def provider_name(self) -> str:
            return "smtp"

        @property
        def is_configured(self) -> bool:
            return True

        @property
        def from_address(self) -> str:
            return "no-reply@lmsaiplatform.click"

        @property
        def from_name(self) -> str:
            return "LMS AI Platform"

        @property
        def smtp_host(self) -> str:
            return "localhost"

        @property
        def smtp_port(self) -> int:
            return 1025

        async def send_email(self, message: EmailMessagePayload) -> None:
            delivered_payloads.append(message)

    outbox_repo = AsyncMock()
    outbox_repo.enqueue.side_effect = lambda item: item
    outbox_repo.recover_stale_sending.return_value = 0
    outbox_repo.save_delivery_result.side_effect = lambda item: item

    uc = EmailOutboxUseCase(
        outbox_repo=outbox_repo,
        provider_factory=_RecordingProvider,
    )

    queued = await uc.enqueue_email(
        recipient_email="learner@example.com",
        recipient_name="Học Viên\r\nBcc: attacker@evil.com",
        subject=f"{rendered.subject}\r\nX-Injected: 1",
        html_body=rendered.html_body,
        text_body=rendered.text_body,
    )
    assert queued is not None
    assert "\r" not in queued.subject
    assert "\n" not in queued.subject
    assert "\r" not in queued.recipient_name
    assert "\n" not in queued.recipient_name

    # Before sending, Admin Outbox mapper masks live 6-digit OTP
    pb_pending = _to_pb_email_item(queued)
    assert "739182" not in pb_pending.html_body
    assert "739182" not in pb_pending.text_body
    assert "******" in pb_pending.html_body

    # Provider receives the real OTP, then DB body is scrubbed automatically
    queued.attempts = 1
    outbox_repo.claim_due_batch.return_value = [queued]
    await uc.dispatch_due_batch()
    assert len(delivered_payloads) == 1
    assert "739182" in delivered_payloads[0].html_body
    assert "739182" not in queued.html_body
    assert "739182" not in queued.text_body
    assert "ẩn tự động" in queued.html_body


@pytest.mark.asyncio
async def test_resend_batch_api_chunking_and_partial_dispatch(monkeypatch):
    from src.modules.notification.domain import EmailCategory
    from src.modules.notification.infrastructure import email_providers

    post_calls: list[tuple[str, Any]] = []
    sleep_calls: list[float] = []

    class _FakeResp:
        def __init__(self, status_code: int = 200, text: str = '{"data":[]}') -> None:
            self.status_code = status_code
            self.text = text

    class _FakeBatchClient:
        def __init__(self, timeout: float = 15.0) -> None:
            _ = timeout

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb) -> None:
            _ = (exc_type, exc, tb)

        async def post(self, url: str, headers: dict, json: Any):
            _ = headers
            post_calls.append((url, json))
            # Simulate HTTP 429 on the 2nd chunk only
            if len(post_calls) == 2:
                return _FakeResp(429, "rate_limit_exceeded")
            return _FakeResp(200, '{"data":[{"id":"e1"}]}')

    async def _fake_sleep(delay: float) -> None:
        sleep_calls.append(delay)

    monkeypatch.setattr(httpx, "AsyncClient", _FakeBatchClient)
    monkeypatch.setattr(email_providers, "RESEND_MAX_BATCH_SIZE", 2)
    monkeypatch.setattr(email_providers.asyncio, "sleep", _fake_sleep)

    resend = ResendEmailProvider(
        api_key="re_test_batch",
        api_url="https://api.resend.com/emails",
        from_address="no-reply@lmsaiplatform.click",
        from_name="LMS AI Platform",
        reply_to="contact@lmsaiplatform.click",
    )

    messages = [
        EmailMessagePayload(
            recipient_email=f"user{i}@example.com",
            subject=f"Thông báo #{i}\r\nInjected: bad",
            html_body=f"<p>Xin chào {i}</p>",
        )
        for i in range(5)
    ]
    batch_errors = await resend.send_email_batch(messages)

    # 5 messages with chunk size 2 -> 3 POST requests ([2, 2, 1]) to /emails/batch
    assert len(post_calls) == 3
    assert all(url == "https://api.resend.com/emails/batch" for url, _ in post_calls)
    assert [len(payload) for _, payload in post_calls] == [2, 2, 1]
    assert "\r" not in post_calls[0][1][0]["subject"]
    # Paced 0.55s between chunk 1->2 and chunk 2->3 (not after final chunk)
    assert sleep_calls == [0.55, 0.55]
    # Chunk 1 succeeded, chunk 2 got 429, chunk 3 succeeded
    assert batch_errors[0] is None
    assert batch_errors[1] is None
    assert batch_errors[2] is not None
    assert "429" in batch_errors[2]
    assert batch_errors[3] is not None
    assert "429" in batch_errors[3]
    assert batch_errors[4] is None

    # Verify EmailOutboxUseCase.dispatch_due_batch maps per-item batch results cleanly
    now = datetime(2026, 12, 1, 15, 0, 0, tzinfo=UTC)
    item_ok = EmailOutbox(
        id="mail_batch_ok",
        recipient_email="ok@example.com",
        subject="OK",
        html_body="<p>OK</p>",
        category=EmailCategory.ANNOUNCEMENT,
        attempts=1,
    )
    item_retry = EmailOutbox(
        id="mail_batch_retry",
        recipient_email="retry@example.com",
        subject="Retry",
        html_body="<p>Retry</p>",
        category=EmailCategory.ANNOUNCEMENT,
        attempts=1,
    )

    class _PartialBatchProvider(IEmailProvider):
        @property
        def provider_name(self) -> str:
            return "resend"

        @property
        def is_configured(self) -> bool:
            return True

        @property
        def from_address(self) -> str:
            return "no-reply@lmsaiplatform.click"

        @property
        def from_name(self) -> str:
            return "LMS AI Platform"

        @property
        def smtp_host(self) -> str:
            return "api.resend.com"

        @property
        def smtp_port(self) -> int:
            return 443

        async def send_email(self, message: EmailMessagePayload) -> None:
            _ = message

        async def send_email_batch(self, messages):
            _ = messages
            return [None, "Resend Batch API error (429): rate_limit_exceeded"]

    outbox_repo = AsyncMock()
    outbox_repo.recover_stale_sending.return_value = 0
    outbox_repo.claim_due_batch.return_value = [item_ok, item_retry]
    outbox_repo.save_delivery_result.side_effect = lambda item: item

    uc = EmailOutboxUseCase(
        outbox_repo=outbox_repo,
        provider_factory=_PartialBatchProvider,
        clock=lambda: now,
    )
    processed = await uc.dispatch_due_batch()
    assert processed == 2
    assert item_ok.status == EmailDeliveryStatus.SENT
    assert item_retry.status == EmailDeliveryStatus.PENDING
    assert item_retry.next_attempt_at == now + timedelta(seconds=60)
    assert "429" in item_retry.last_error


def test_outbox_priority_queue_sql_ordering():
    from typing import cast

    from sqlalchemy import Table, create_engine, insert
    from sqlalchemy.dialects import postgresql

    from src.modules.notification.domain import EmailCategory
    from src.modules.notification.infrastructure.models import EmailOutboxModel
    from src.modules.notification.infrastructure.repository import (
        PostgresEmailOutboxRepository,
    )

    now = datetime(2026, 12, 1, 15, 30, 0, tzinfo=UTC)
    stmt = PostgresEmailOutboxRepository._build_claim_due_ids_stmt(now, limit=100)

    # 1. Verify PostgreSQL dialect SQL compilation includes CASE priority + attempts + created_at
    pg_sql = str(stmt.compile(dialect=postgresql.dialect()))
    assert "CASE WHEN" in pg_sql
    assert "ORDER BY" in pg_sql
    assert "email_outbox.attempts ASC" in pg_sql
    assert "email_outbox.created_at ASC" in pg_sql

    # 2. Execute real SQL query on in-memory SQLite to prove exact 5-tier preemption + retry tie-break
    engine = create_engine("sqlite:///:memory:")
    cast("Table", EmailOutboxModel.__table__).create(engine)

    def _row(
        mail_id: str,
        category: EmailCategory,
        subject: str,
        minutes_ago: int,
        attempts: int = 0,
    ) -> dict[str, Any]:
        ts = now - timedelta(minutes=minutes_ago)
        return {
            "id": mail_id,
            "recipient_email": f"{mail_id}@example.com",
            "recipient_name": "Tester",
            "subject": subject,
            "html_body": "<p>Body</p>",
            "text_body": "Body",
            "category": category.value,
            "status": EmailDeliveryStatus.PENDING.value,
            "idempotency_key": None,
            "unsubscribe_url": "",
            "attempts": attempts,
            "max_attempts": 4,
            "next_attempt_at": ts,
            "last_error": "",
            "sent_at": None,
            "created_at": ts,
            "updated_at": ts,
        }

    with engine.begin() as conn:
        conn.execute(
            insert(EmailOutboxModel),
            [
                _row("m_ann", EmailCategory.ANNOUNCEMENT, "Thông báo chung", 30),
                _row("m_com", EmailCategory.COMMUNITY, "Bình luận mới", 25),
                _row("m_aca", EmailCategory.ACADEMIC, "Nhắc học tập", 20),
                _row(
                    "m_tx_retry",
                    EmailCategory.TRANSACTIONAL,
                    "Biên lai thanh toán",
                    15,
                    attempts=2,
                ),
                _row(
                    "m_tx_fresh",
                    EmailCategory.TRANSACTIONAL,
                    "Lời mời tham gia tổ chức",
                    5,
                    attempts=0,
                ),
                _row(
                    "m_otp_newest",
                    EmailCategory.TRANSACTIONAL,
                    "[LMS AI Platform] Mã xác thực OTP của bạn",
                    0,
                    attempts=0,
                ),
            ],
        )
        ordered_ids = list(conn.execute(stmt).scalars().all())

    assert ordered_ids == [
        "m_otp_newest",
        "m_tx_fresh",
        "m_tx_retry",
        "m_aca",
        "m_com",
        "m_ann",
    ]
