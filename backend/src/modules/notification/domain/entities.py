from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from src.modules.notification.domain.constants import (
    EMAIL_MAX_ATTEMPTS,
    EMAIL_RETRY_BASE_SECONDS,
    AnnouncementStatus,
    EmailCategory,
    EmailDeliveryStatus,
    NotificationCategory,
)
from src.shared.domain.base import Entity, ValueObject


@dataclass
class Notification(Entity):
    id: str
    recipient_id: str
    category: NotificationCategory
    title: str
    content: str
    action_url: str = ""
    actor_avatar_url: str = ""
    is_read: bool = False
    read_at: datetime | None = None
    created_at: datetime | None = None

    def mark_as_read(self, now: datetime | None = None) -> None:
        self.is_read = True
        self.read_at = now or datetime.now(UTC)


@dataclass
class NotificationPreferences(ValueObject):
    user_id: str
    enable_in_app: bool = True
    enable_email: bool = True
    enable_academic_reminders: bool = True
    enable_community_replies: bool = True
    enable_announcements: bool = True
    updated_at: datetime | None = None

    def allows_in_app(self, category: NotificationCategory) -> bool:
        if category == NotificationCategory.SYSTEM:
            return True
        if not self.enable_in_app:
            return False
        if category == NotificationCategory.ACADEMIC:
            return self.enable_academic_reminders
        if category == NotificationCategory.COMMUNITY:
            return self.enable_community_replies
        if category == NotificationCategory.ANNOUNCEMENT:
            return self.enable_announcements
        return True

    def allows_email(self, category: NotificationCategory) -> bool:
        if not self.enable_email:
            return False
        if category == NotificationCategory.ACADEMIC:
            return self.enable_academic_reminders
        if category == NotificationCategory.COMMUNITY:
            return self.enable_community_replies
        if category == NotificationCategory.ANNOUNCEMENT:
            return self.enable_announcements
        return True


@dataclass
class SystemAnnouncement(Entity):
    id: str
    title: str
    content: str
    action_url: str
    status: AnnouncementStatus
    starts_at: datetime
    created_by: str
    sent_at: datetime | None = None
    recipient_count: int = 0
    last_user_id: str = ""
    created_at: datetime | None = None

    def cancel(self) -> None:
        if self.status != AnnouncementStatus.SCHEDULED:
            raise ValueError("Chỉ có thể huỷ thông báo đang ở trạng thái đã lên lịch")
        self.status = AnnouncementStatus.CANCELLED


@dataclass
class EmailMessagePayload(ValueObject):
    recipient_email: str
    subject: str
    html_body: str
    text_body: str = ""
    recipient_name: str = ""
    unsubscribe_url: str = ""


@dataclass
class EmailOutbox(Entity):
    id: str
    recipient_email: str
    subject: str
    html_body: str
    text_body: str = ""
    recipient_name: str = ""
    category: EmailCategory = EmailCategory.TRANSACTIONAL
    status: EmailDeliveryStatus = EmailDeliveryStatus.PENDING
    idempotency_key: str | None = None
    unsubscribe_url: str = ""
    attempts: int = 0
    max_attempts: int = EMAIL_MAX_ATTEMPTS
    next_attempt_at: datetime | None = None
    last_error: str = ""
    sent_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    def mark_sent(self, now: datetime | None = None) -> None:
        ts = now or datetime.now(UTC)
        self.status = EmailDeliveryStatus.SENT
        self.sent_at = ts
        self.updated_at = ts
        self.last_error = ""

    def record_failure(
        self,
        error: str,
        now: datetime | None = None,
        retry_base_seconds: int = EMAIL_RETRY_BASE_SECONDS,
    ) -> None:
        ts = now or datetime.now(UTC)
        self.last_error = (error or "Unknown delivery error")[:1000]
        self.updated_at = ts
        if self.attempts >= self.max_attempts:
            self.status = EmailDeliveryStatus.FAILED
            return
        delay_seconds = retry_base_seconds * (4 ** max(0, self.attempts - 1))
        self.status = EmailDeliveryStatus.PENDING
        self.next_attempt_at = ts + timedelta(seconds=delay_seconds)

    def reset_for_retry(self, now: datetime | None = None) -> None:
        ts = now or datetime.now(UTC)
        self.status = EmailDeliveryStatus.PENDING
        self.attempts = 0
        self.next_attempt_at = ts
        self.last_error = ""
        self.updated_at = ts
