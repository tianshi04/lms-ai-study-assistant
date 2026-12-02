from abc import ABC, abstractmethod
from collections.abc import Sequence
from datetime import datetime
from typing import Protocol

from src.modules.notification.domain.constants import (
    EmailDeliveryStatus,
    NotificationCategory,
)
from src.modules.notification.domain.entities import (
    EmailMessagePayload,
    EmailOutbox,
    Notification,
    NotificationPreferences,
)


class NotificationRepository(ABC):
    @abstractmethod
    async def create(self, notification: Notification) -> Notification:
        pass

    @abstractmethod
    async def create_batch(self, notifications: Sequence[Notification]) -> int:
        pass

    @abstractmethod
    async def get_by_id(self, notification_id: str) -> Notification | None:
        pass

    @abstractmethod
    async def list_by_recipient(
        self,
        recipient_id: str,
        category_filter: NotificationCategory | None = None,
        unread_only: bool = False,
        limit: int = 20,
        offset: int = 0,
    ) -> Sequence[Notification]:
        pass

    @abstractmethod
    async def get_unread_count(self, recipient_id: str) -> int:
        pass

    @abstractmethod
    async def mark_as_read(
        self, recipient_id: str, notification_ids: Sequence[str]
    ) -> int:
        pass

    @abstractmethod
    async def mark_all_as_read(
        self,
        recipient_id: str,
        category_filter: NotificationCategory | None = None,
    ) -> int:
        pass


class NotificationPreferenceRepository(ABC):
    @abstractmethod
    async def get_by_user_id(self, user_id: str) -> NotificationPreferences | None:
        pass

    @abstractmethod
    async def get_by_user_ids(
        self, user_ids: Sequence[str]
    ) -> dict[str, NotificationPreferences]:
        pass

    @abstractmethod
    async def save(
        self, preferences: NotificationPreferences
    ) -> NotificationPreferences:
        pass


class IEmailProvider(Protocol):
    @property
    def provider_name(self) -> str: ...

    @property
    def is_configured(self) -> bool: ...

    @property
    def from_address(self) -> str: ...

    @property
    def from_name(self) -> str: ...

    @property
    def smtp_host(self) -> str: ...

    @property
    def smtp_port(self) -> int: ...

    async def send_email(self, message: EmailMessagePayload) -> None: ...

    async def send_email_batch(
        self, messages: Sequence[EmailMessagePayload]
    ) -> list[str | None]:
        """Deliver multiple independent emails. Returns None on success or error text per item."""
        errors: list[str | None] = []
        for msg in messages:
            try:
                await self.send_email(msg)
                errors.append(None)
            except Exception as exc:  # noqa: BLE001
                errors.append(str(exc))
        return errors


class EmailOutboxRepository(ABC):
    @abstractmethod
    async def enqueue(self, item: EmailOutbox) -> EmailOutbox | None:
        pass

    @abstractmethod
    async def enqueue_batch(self, items: Sequence[EmailOutbox]) -> int:
        pass

    @abstractmethod
    async def get_by_id(self, email_id: str) -> EmailOutbox | None:
        pass

    @abstractmethod
    async def claim_due_batch(self, now: datetime, limit: int) -> Sequence[EmailOutbox]:
        pass

    @abstractmethod
    async def claim_specific(self, email_id: str, now: datetime) -> EmailOutbox | None:
        pass

    @abstractmethod
    async def recover_stale_sending(self, stale_before: datetime, now: datetime) -> int:
        pass

    @abstractmethod
    async def save_delivery_result(self, item: EmailOutbox) -> EmailOutbox:
        pass

    @abstractmethod
    async def reset_for_manual_retry(
        self, email_id: str, now: datetime
    ) -> EmailOutbox | None:
        pass

    @abstractmethod
    async def get_overview_counts(self) -> dict[str, int]:
        pass

    @abstractmethod
    async def list_paginated(
        self,
        status_filter: EmailDeliveryStatus | None = None,
        search_query: str = "",
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[Sequence[EmailOutbox], int]:
        pass
