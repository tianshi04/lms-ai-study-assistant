from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from src.modules.notification.domain import (
    ACTION_URL_MAX_LENGTH,
    EMAIL_ADDRESS_MAX_LENGTH,
    EMAIL_MAX_ATTEMPTS,
    EMAIL_SUBJECT_MAX_LENGTH,
    TITLE_MAX_LENGTH,
    EmailCategory,
    EmailDeliveryStatus,
)
from src.shared.infrastructure.database import Base


class NotificationModel(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint(
            "announcement_id",
            "recipient_id",
            name="uq_notifications_announcement_recipient",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    recipient_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(TITLE_MAX_LENGTH), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    action_url: Mapped[str] = mapped_column(
        String(ACTION_URL_MAX_LENGTH), nullable=False, default=""
    )
    actor_avatar_url: Mapped[str] = mapped_column(
        String(500), nullable=False, default=""
    )
    announcement_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )
    is_read: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, index=True
    )
    read_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True
    )


class UserNotificationPreferenceModel(Base):
    __tablename__ = "user_notification_preferences"

    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    enable_in_app: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    enable_email: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    enable_academic_reminders: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    enable_community_replies: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    enable_announcements: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )


class SystemAnnouncementModel(Base):
    __tablename__ = "system_announcements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(TITLE_MAX_LENGTH), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    action_url: Mapped[str] = mapped_column(
        String(ACTION_URL_MAX_LENGTH), nullable=False, default=""
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    starts_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    created_by: Mapped[str] = mapped_column(String(64), nullable=False)
    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    recipient_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_user_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class EmailOutboxModel(Base):
    __tablename__ = "email_outbox"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    recipient_email: Mapped[str] = mapped_column(
        String(EMAIL_ADDRESS_MAX_LENGTH), nullable=False, index=True
    )
    recipient_name: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    subject: Mapped[str] = mapped_column(
        String(EMAIL_SUBJECT_MAX_LENGTH), nullable=False
    )
    html_body: Mapped[str] = mapped_column(Text, nullable=False)
    text_body: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    category: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=EmailCategory.TRANSACTIONAL.value,
        server_default=EmailCategory.TRANSACTIONAL.value,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=EmailDeliveryStatus.PENDING.value,
        server_default=EmailDeliveryStatus.PENDING.value,
        index=True,
    )
    idempotency_key: Mapped[str | None] = mapped_column(
        String(128), nullable=True, unique=True
    )
    unsubscribe_url: Mapped[str] = mapped_column(
        String(ACTION_URL_MAX_LENGTH), nullable=False, default="", server_default=""
    )
    attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    max_attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=EMAIL_MAX_ATTEMPTS,
        server_default=str(EMAIL_MAX_ATTEMPTS),
    )
    next_attempt_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        index=True,
    )
    last_error: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), index=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
