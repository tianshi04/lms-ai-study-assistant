import asyncio
import logging
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from uuid6 import uuid7

from src.modules.identity.domain import IIdentityRepository, UserRole
from src.modules.notification.domain import (
    ACTION_URL_MAX_LENGTH,
    ADMIN_AUDIENCE_ALL_USERS,
    ADMIN_AUDIENCE_CUSTOM,
    ADMIN_AUDIENCE_INSTRUCTORS,
    ADMIN_AUDIENCE_LEARNERS,
    CONTENT_MAX_LENGTH,
    DEFAULT_PAGE_SIZE,
    EMAIL_ADDRESS_MAX_LENGTH,
    EMAIL_MAX_ATTEMPTS,
    EMAIL_OUTBOX_BATCH_SIZE,
    EMAIL_RETRY_BASE_SECONDS,
    EMAIL_STALE_SENDING_SECONDS,
    EMAIL_SUBJECT_MAX_LENGTH,
    MAX_PAGE_SIZE,
    EmailCategory,
    EmailDeliveryStatus,
    EmailMessagePayload,
    EmailOutbox,
    EmailOutboxRepository,
    IEmailProvider,
)
from src.modules.notification.infrastructure.email_providers import get_email_provider
from src.modules.notification.infrastructure.email_templates import (
    render_notification_email,
)
from src.modules.notification.infrastructure.repository import (
    PostgresEmailOutboxRepository,
)
from src.shared.config import settings
from src.shared.infrastructure.database import async_session_scope

logger = logging.getLogger(__name__)

_EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_wakeup_event: asyncio.Event | None = None
_wakeup_loop: asyncio.AbstractEventLoop | None = None


def get_email_outbox_wakeup_event() -> asyncio.Event:
    """Return an asyncio.Event bound to the current running event loop."""
    global _wakeup_event, _wakeup_loop
    loop = asyncio.get_running_loop()
    if _wakeup_event is None or _wakeup_loop is not loop:
        _wakeup_event = asyncio.Event()
        _wakeup_loop = loop
    return _wakeup_event


def trigger_email_outbox_wakeup() -> None:
    """Wake up the background email dispatcher loop if active on this event loop."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    if _wakeup_event is not None and _wakeup_loop is loop:
        _wakeup_event.set()


def is_valid_email_address(email: str) -> bool:
    cleaned = (email or "").strip()
    return (
        bool(cleaned)
        and len(cleaned) <= EMAIL_ADDRESS_MAX_LENGTH
        and bool(_EMAIL_REGEX.match(cleaned))
    )


def _require_admin(is_admin: bool) -> None:
    if not is_admin:
        raise PermissionError(
            "Chỉ quản trị viên mới được phép truy cập hệ thống Email."
        )


def _validate_optional_action_url(url: str) -> str:
    cleaned = (url or "").strip()
    if not cleaned:
        return ""
    if len(cleaned) > ACTION_URL_MAX_LENGTH:
        raise ValueError(f"Liên kết tối đa {ACTION_URL_MAX_LENGTH} ký tự.")
    is_relative = cleaned.startswith("/") and not cleaned.startswith("//")
    if is_relative:
        base = str(settings.FRONTEND_URL or "").rstrip("/")
        return f"{base}{cleaned}" if base else cleaned
    if cleaned.startswith(("https://", "http://")):
        return cleaned
    raise ValueError("Liên kết phải bắt đầu bằng '/', 'http://' hoặc 'https://'.")


@dataclass(frozen=True)
class EmailSystemSnapshot:
    provider: str
    from_address: str
    from_name: str
    smtp_host: str
    smtp_port: int
    is_configured: bool


@dataclass(frozen=True)
class AdminEmailOverview:
    config: EmailSystemSnapshot
    total_count: int
    sent_count: int
    pending_count: int
    failed_count: int


def _default_identity_repo_factory(session: Any) -> IIdentityRepository:
    from src.modules.identity.infrastructure.repository import IdentityRepository

    return IdentityRepository(session)


class EmailOutboxUseCase:
    """Application service for queuing, dispatching, and administering transactional emails."""

    def __init__(
        self,
        outbox_repo: EmailOutboxRepository | None = None,
        provider_factory: Callable[[], IEmailProvider] = get_email_provider,
        identity_repo_factory: Callable[
            [Any], IIdentityRepository
        ] = _default_identity_repo_factory,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._outbox_repo = outbox_repo
        self._provider_factory = provider_factory
        self._identity_repo_factory = identity_repo_factory
        self._now = clock

    def get_system_snapshot(self) -> EmailSystemSnapshot:
        provider = self._provider_factory()
        return EmailSystemSnapshot(
            provider=provider.provider_name,
            from_address=provider.from_address,
            from_name=provider.from_name,
            smtp_host=provider.smtp_host,
            smtp_port=provider.smtp_port,
            is_configured=provider.is_configured,
        )

    async def enqueue_email(
        self,
        *,
        recipient_email: str,
        subject: str,
        html_body: str,
        text_body: str = "",
        recipient_name: str = "",
        category: EmailCategory = EmailCategory.TRANSACTIONAL,
        idempotency_key: str | None = None,
        unsubscribe_url: str = "",
    ) -> EmailOutbox | None:
        clean_email = (
            (recipient_email or "")
            .replace("\r", "")
            .replace("\n", "")
            .replace("\x00", "")
            .strip()
            .lower()
        )
        if not is_valid_email_address(clean_email):
            logger.warning(
                "Skipped queuing email for invalid address: %s", recipient_email
            )
            return None

        clean_name = (
            (recipient_name or "")
            .replace("\r", " ")
            .replace("\n", " ")
            .replace("\x00", "")
            .strip()[:255]
        )
        clean_subject = (
            (subject or "")
            .replace("\r", " ")
            .replace("\n", " ")
            .replace("\x00", "")
            .strip()[:EMAIL_SUBJECT_MAX_LENGTH]
        )
        clean_unsub = (
            (unsubscribe_url or "")
            .replace("\r", "")
            .replace("\n", "")
            .replace("\x00", "")
            .strip()[:ACTION_URL_MAX_LENGTH]
        )

        now = self._now()
        item = EmailOutbox(
            id=f"mail_{uuid7().hex}",
            recipient_email=clean_email,
            recipient_name=clean_name,
            subject=clean_subject,
            html_body=html_body,
            text_body=text_body,
            category=category,
            status=EmailDeliveryStatus.PENDING,
            idempotency_key=idempotency_key,
            unsubscribe_url=clean_unsub,
            attempts=0,
            max_attempts=EMAIL_MAX_ATTEMPTS,
            next_attempt_at=now,
            created_at=now,
            updated_at=now,
        )

        if self._outbox_repo is not None:
            saved = await self._outbox_repo.enqueue(item)
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                saved = await repo.enqueue(item)

        if saved is not None:
            trigger_email_outbox_wakeup()
        return saved

    async def enqueue_batch_emails(self, items: Sequence[EmailOutbox]) -> int:
        valid_items = [i for i in items if is_valid_email_address(i.recipient_email)]
        if not valid_items:
            return 0
        if self._outbox_repo is not None:
            inserted = await self._outbox_repo.enqueue_batch(valid_items)
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                inserted = await repo.enqueue_batch(valid_items)

        if inserted > 0:
            trigger_email_outbox_wakeup()
        return inserted

    @staticmethod
    def _to_message_payload(item: EmailOutbox) -> EmailMessagePayload:
        return EmailMessagePayload(
            recipient_email=item.recipient_email,
            recipient_name=item.recipient_name,
            subject=item.subject,
            html_body=item.html_body,
            text_body=item.text_body,
            unsubscribe_url=item.unsubscribe_url,
        )

    @staticmethod
    def _redact_otp_body_if_needed(item: EmailOutbox) -> None:
        if "Mã xác thực OTP" in item.subject or "Xác thực OTP" in item.html_body:
            item.html_body = (
                "<!DOCTYPE html><html lang='vi'><body style='margin:0;padding:24px;"
                "background:#f8fafc;font-family:sans-serif;color:#334155;'>"
                "<div style='padding:16px;background:#ffffff;border:1px solid #cbd5e1;"
                "border-radius:12px;font-size:14px;'>"
                "[Nội dung mã xác thực OTP một lần đã được ẩn tự động sau khi gửi để bảo mật]"
                "</div></body></html>"
            )
            item.text_body = "[Nội dung mã xác thực OTP một lần đã được ẩn tự động sau khi gửi để bảo mật]"

    async def _persist_delivery_outcome(
        self,
        item: EmailOutbox,
        error: str | None,
        now: datetime,
        repo: EmailOutboxRepository | None = None,
    ) -> EmailOutbox:
        if error is None:
            item.mark_sent(now)
            self._redact_otp_body_if_needed(item)
            logger.info(
                "[EMAIL] Sent '%s' (%s) to %s",
                item.id,
                item.category.value,
                item.recipient_email,
            )
        else:
            item.record_failure(error, now, EMAIL_RETRY_BASE_SECONDS)
            logger.warning(
                "[EMAIL] Failed attempt %d/%d for '%s' (%s): %s",
                item.attempts,
                item.max_attempts,
                item.id,
                item.recipient_email,
                error,
            )

        target_repo = repo or self._outbox_repo
        if target_repo is not None:
            return await target_repo.save_delivery_result(item)
        async with async_session_scope() as session:
            pg_repo = PostgresEmailOutboxRepository(session)
            return await pg_repo.save_delivery_result(item)

    async def _deliver_claimed_item(
        self, item: EmailOutbox, provider: IEmailProvider
    ) -> EmailOutbox:
        payload = self._to_message_payload(item)
        now = self._now()
        err: str | None = None
        try:
            await provider.send_email(payload)
        except Exception as exc:  # noqa: BLE001
            err = str(exc)
        return await self._persist_delivery_outcome(item, err, now)

    async def dispatch_due_batch(self, limit: int = EMAIL_OUTBOX_BATCH_SIZE) -> int:
        """Recover stale locks and send due PENDING emails in priority order."""
        provider = self._provider_factory()
        if not provider.is_configured:
            return 0

        now = self._now()
        stale_before = now - timedelta(seconds=EMAIL_STALE_SENDING_SECONDS)

        if self._outbox_repo is not None:
            recovered = await self._outbox_repo.recover_stale_sending(stale_before, now)
            claimed = await self._outbox_repo.claim_due_batch(now, limit)
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                recovered = await repo.recover_stale_sending(stale_before, now)
                claimed = await repo.claim_due_batch(now, limit)

        if recovered:
            logger.info("[EMAIL] Recovered %d stale SENDING email(s)", recovered)

        if not claimed:
            return 0

        payloads = [self._to_message_payload(item) for item in claimed]
        try:
            errors = await provider.send_email_batch(payloads)
        except Exception as exc:  # noqa: BLE001
            errors = [str(exc)] * len(payloads)

        done_now = self._now()
        if self._outbox_repo is not None:
            for item, err in zip(claimed, errors, strict=False):
                await self._persist_delivery_outcome(
                    item, err, done_now, repo=self._outbox_repo
                )
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                for item, err in zip(claimed, errors, strict=False):
                    await self._persist_delivery_outcome(item, err, done_now, repo=repo)
        return len(claimed)

    async def dispatch_specific(self, email_id: str) -> EmailOutbox | None:
        provider = self._provider_factory()
        if not provider.is_configured:
            return await self._get_outbox_item(email_id)

        now = self._now()
        if self._outbox_repo is not None:
            claimed = await self._outbox_repo.claim_specific(email_id, now)
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                claimed = await repo.claim_specific(email_id, now)

        if claimed is None:
            return await self._get_outbox_item(email_id)
        return await self._deliver_claimed_item(claimed, provider)

    async def _get_outbox_item(self, email_id: str) -> EmailOutbox | None:
        if self._outbox_repo is not None:
            return await self._outbox_repo.get_by_id(email_id)
        async with async_session_scope() as session:
            repo = PostgresEmailOutboxRepository(session)
            return await repo.get_by_id(email_id)

    # ---------- Super Admin Management Commands ----------

    async def get_admin_overview(self, *, actor_is_admin: bool) -> AdminEmailOverview:
        _require_admin(actor_is_admin)
        if self._outbox_repo is not None:
            counts = await self._outbox_repo.get_overview_counts()
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                counts = await repo.get_overview_counts()

        pending_total = counts.get(EmailDeliveryStatus.PENDING.value, 0) + counts.get(
            EmailDeliveryStatus.SENDING.value, 0
        )
        return AdminEmailOverview(
            config=self.get_system_snapshot(),
            total_count=counts.get("TOTAL", 0),
            sent_count=counts.get(EmailDeliveryStatus.SENT.value, 0),
            pending_count=pending_total,
            failed_count=counts.get(EmailDeliveryStatus.FAILED.value, 0),
        )

    async def list_admin_outbox(
        self,
        *,
        actor_is_admin: bool,
        status_filter: EmailDeliveryStatus | None = None,
        search_query: str = "",
        page: int = 1,
        page_size: int = DEFAULT_PAGE_SIZE,
    ) -> tuple[Sequence[EmailOutbox], int, int, int]:
        _require_admin(actor_is_admin)
        safe_page = max(page, 1)
        safe_page_size = min(max(page_size, 1), MAX_PAGE_SIZE)
        if self._outbox_repo is not None:
            items, total = await self._outbox_repo.list_paginated(
                status_filter=status_filter,
                search_query=search_query,
                page=safe_page,
                page_size=safe_page_size,
            )
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                items, total = await repo.list_paginated(
                    status_filter=status_filter,
                    search_query=search_query,
                    page=safe_page,
                    page_size=safe_page_size,
                )
        return items, total, safe_page, safe_page_size

    async def retry_failed_email(
        self, *, actor_is_admin: bool, email_id: str
    ) -> tuple[EmailOutbox | None, bool, str]:
        _require_admin(actor_is_admin)
        clean_id = (email_id or "").strip()
        if not clean_id:
            raise ValueError("Thiếu mã email cần gửi lại.")

        now = self._now()
        if self._outbox_repo is not None:
            reset_item = await self._outbox_repo.reset_for_manual_retry(clean_id, now)
        else:
            async with async_session_scope() as session:
                repo = PostgresEmailOutboxRepository(session)
                reset_item = await repo.reset_for_manual_retry(clean_id, now)

        if reset_item is None:
            raise LookupError("Không tìm thấy bản ghi email trong hàng đợi.")

        provider = self._provider_factory()
        if not provider.is_configured:
            return (
                reset_item,
                True,
                "Đã đặt lại hàng đợi (PENDING). Bật EMAIL_PROVIDER trong .env để gửi ngay.",
            )

        delivered = await self.dispatch_specific(reset_item.id)
        final_item = delivered or reset_item
        if final_item.status == EmailDeliveryStatus.SENT:
            return final_item, True, "Đã gửi lại email thành công!"
        return (
            final_item,
            False,
            f"Gửi lại thất bại: {final_item.last_error or 'Lỗi kết nối máy chủ thư'}",
        )

    async def send_admin_test_email(
        self,
        *,
        actor_is_admin: bool,
        recipient_email: str,
        actor_name: str = "",
    ) -> tuple[EmailOutbox | None, bool, str]:
        _require_admin(actor_is_admin)
        clean_email = (recipient_email or "").strip().lower()
        if not is_valid_email_address(clean_email):
            raise ValueError("Địa chỉ email người nhận không hợp lệ.")

        snapshot = self.get_system_snapshot()
        rendered = render_notification_email(
            subject=f"[{snapshot.from_name}] Email kiểm tra kết nối hệ thống",
            heading="Kiểm tra kết nối gửi Email thành công",
            content=(
                f"Đây là email kiểm tra được gửi từ trang quản trị {snapshot.from_name}.\n"
                f"Người thao tác: {actor_name or 'Quản trị viên'}\n"
                f"Cấu hình đang dùng: {snapshot.provider.upper()} ({snapshot.smtp_host}:{snapshot.smtp_port})\n"
                f"Địa chỉ người gửi: {snapshot.from_name} <{snapshot.from_address}>"
            ),
            recipient_name="",
            badge_label="System Diagnostic",
            header_subtitle="Kiểm tra cấu hình Mail Outbound",
            action_label="Mở Bảng điều khiển Admin",
            action_url=f"{str(settings.FRONTEND_URL or '').rstrip('/')}/admin/emails",
            brand_name=snapshot.from_name,
        )
        queued = await self.enqueue_email(
            recipient_email=clean_email,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
        )
        if queued is None:
            return None, False, "Không thể xếp hàng email kiểm tra."

        if not snapshot.is_configured:
            return (
                queued,
                False,
                "Đã lưu vào Outbox nhưng EMAIL_PROVIDER đang tắt (disabled). Hãy cấu hình Mailpit/SMTP trong .env để gửi thật.",
            )

        delivered = await self.dispatch_specific(queued.id)
        final_item = delivered or queued
        if final_item.status == EmailDeliveryStatus.SENT:
            return (
                final_item,
                True,
                f"Đã gửi email kiểm tra tới {clean_email} qua {snapshot.provider.upper()}!",
            )
        return (
            final_item,
            False,
            f"Gửi email kiểm tra thất bại: {final_item.last_error or 'Không thể kết nối SMTP/API'}",
        )

    async def compose_admin_email(
        self,
        *,
        actor_is_admin: bool,
        recipient_emails: Sequence[str],
        target_audience: str,
        subject: str,
        content: str,
        action_label: str = "",
        action_url: str = "",
    ) -> tuple[int, bool, str]:
        _require_admin(actor_is_admin)
        clean_subject = (subject or "").strip()
        clean_content = (content or "").strip()
        if not clean_subject:
            raise ValueError("Tiêu đề email không được để trống.")
        if len(clean_subject) > EMAIL_SUBJECT_MAX_LENGTH:
            raise ValueError(f"Tiêu đề tối đa {EMAIL_SUBJECT_MAX_LENGTH} ký tự.")
        if not clean_content:
            raise ValueError("Nội dung email không được để trống.")
        if len(clean_content) > CONTENT_MAX_LENGTH * 4:
            raise ValueError(f"Nội dung tối đa {CONTENT_MAX_LENGTH * 4} ký tự.")

        resolved_action_url = _validate_optional_action_url(action_url)
        clean_action_label = (action_label or "").strip()[:80]
        audience = (target_audience or ADMIN_AUDIENCE_CUSTOM).strip().upper()

        recipients: dict[str, str] = {}
        if audience == ADMIN_AUDIENCE_CUSTOM:
            for raw in recipient_emails:
                addr = (raw or "").strip().lower()
                if is_valid_email_address(addr):
                    recipients[addr] = ""
            if not recipients:
                raise ValueError("Vui lòng nhập ít nhất một địa chỉ email hợp lệ.")
        elif audience in {
            ADMIN_AUDIENCE_ALL_USERS,
            ADMIN_AUDIENCE_LEARNERS,
            ADMIN_AUDIENCE_INSTRUCTORS,
        }:
            role_filter = ""
            if audience == ADMIN_AUDIENCE_LEARNERS:
                role_filter = UserRole.LEARNER.value
            elif audience == ADMIN_AUDIENCE_INSTRUCTORS:
                role_filter = UserRole.INSTRUCTOR.value

            async with async_session_scope() as session:
                id_repo = self._identity_repo_factory(session)
                users = await id_repo.list_users_for_broadcast(role_filter=role_filter)
            for u in users:
                addr = (u.email or "").strip().lower()
                if is_valid_email_address(addr):
                    recipients[addr] = u.full_name
            if not recipients:
                return 0, False, "Không tìm thấy người dùng phù hợp để gửi email."
        else:
            raise ValueError("Nhóm người nhận không hợp lệ.")

        snapshot = self.get_system_snapshot()
        now = self._now()
        outbox_items: list[EmailOutbox] = []
        for email_addr, full_name in recipients.items():
            rendered = render_notification_email(
                subject=f"[{snapshot.from_name}] {clean_subject}",
                heading=clean_subject,
                content=clean_content,
                recipient_name=full_name,
                badge_label="Thông báo chính thức",
                header_subtitle=f"Thông điệp từ Ban Quản Trị {snapshot.from_name}",
                action_label=clean_action_label,
                action_url=resolved_action_url,
                brand_name=snapshot.from_name,
            )
            outbox_items.append(
                EmailOutbox(
                    id=f"mail_{uuid7().hex}",
                    recipient_email=email_addr,
                    recipient_name=full_name[:255],
                    subject=rendered.subject[:EMAIL_SUBJECT_MAX_LENGTH],
                    html_body=rendered.html_body,
                    text_body=rendered.text_body,
                    category=EmailCategory.ANNOUNCEMENT,
                    status=EmailDeliveryStatus.PENDING,
                    next_attempt_at=now,
                    created_at=now,
                    updated_at=now,
                )
            )

        queued_count = await self.enqueue_batch_emails(outbox_items)
        return (
            queued_count,
            True,
            f"Đã đưa {queued_count} email vào hàng đợi gửi thành công!",
        )
