from collections.abc import Sequence
from datetime import UTC, datetime

from sqlalchemy import case, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.notification.domain import (
    EMAIL_MAX_ATTEMPTS,
    EmailCategory,
    EmailDeliveryStatus,
    EmailOutbox,
    EmailOutboxRepository,
    Notification,
    NotificationCategory,
    NotificationPreferenceRepository,
    NotificationPreferences,
    NotificationRepository,
)
from src.modules.notification.infrastructure.models import (
    EmailOutboxModel,
    NotificationModel,
    UserNotificationPreferenceModel,
)


class PostgresNotificationRepository(NotificationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _to_domain(self, model: NotificationModel) -> Notification:
        category_enum = NotificationCategory.UNSPECIFIED
        try:
            category_enum = NotificationCategory(model.category)
        except ValueError:
            pass

        return Notification(
            id=model.id,
            recipient_id=model.recipient_id,
            category=category_enum,
            title=model.title,
            content=model.content,
            action_url=model.action_url,
            actor_avatar_url=model.actor_avatar_url,
            is_read=model.is_read,
            read_at=model.read_at,
            created_at=model.created_at,
        )

    async def create(self, notification: Notification) -> Notification:
        model = NotificationModel(
            id=notification.id,
            recipient_id=notification.recipient_id,
            category=notification.category.value,
            title=notification.title,
            content=notification.content,
            action_url=notification.action_url,
            actor_avatar_url=notification.actor_avatar_url,
            is_read=notification.is_read,
            read_at=notification.read_at,
            created_at=notification.created_at or datetime.now(UTC),
        )
        self._session.add(model)
        await self._session.flush()
        return self._to_domain(model)

    async def create_batch(self, notifications: Sequence[Notification]) -> int:
        if not notifications:
            return 0
        now = datetime.now(UTC)
        models = [
            NotificationModel(
                id=n.id,
                recipient_id=n.recipient_id,
                category=n.category.value,
                title=n.title,
                content=n.content,
                action_url=n.action_url,
                actor_avatar_url=n.actor_avatar_url,
                is_read=n.is_read,
                read_at=n.read_at,
                created_at=n.created_at or now,
            )
            for n in notifications
        ]
        self._session.add_all(models)
        await self._session.flush()
        return len(models)

    async def get_by_id(self, notification_id: str) -> Notification | None:
        stmt = select(NotificationModel).where(NotificationModel.id == notification_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_domain(model) if model else None

    async def list_by_recipient(
        self,
        recipient_id: str,
        category_filter: NotificationCategory | None = None,
        unread_only: bool = False,
        limit: int = 20,
        offset: int = 0,
    ) -> Sequence[Notification]:
        stmt = select(NotificationModel).where(
            NotificationModel.recipient_id == recipient_id
        )
        if category_filter and category_filter != NotificationCategory.UNSPECIFIED:
            stmt = stmt.where(NotificationModel.category == category_filter.value)
        if unread_only:
            stmt = stmt.where(NotificationModel.is_read.is_(False))

        stmt = (
            stmt.order_by(NotificationModel.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_domain(m) for m in models]

    async def get_unread_count(self, recipient_id: str) -> int:
        stmt = (
            select(func.count())
            .select_from(NotificationModel)
            .where(
                NotificationModel.recipient_id == recipient_id,
                NotificationModel.is_read.is_(False),
            )
        )
        result = await self._session.execute(stmt)
        return result.scalar_one() or 0

    async def mark_as_read(
        self, recipient_id: str, notification_ids: Sequence[str]
    ) -> int:
        if not notification_ids:
            return 0
        now = datetime.now(UTC)
        stmt = (
            update(NotificationModel)
            .where(
                NotificationModel.recipient_id == recipient_id,
                NotificationModel.id.in_(notification_ids),
                NotificationModel.is_read.is_(False),
            )
            .values(is_read=True, read_at=now)
        )
        result = await self._session.execute(stmt)
        return int(getattr(result, "rowcount", 0))

    async def mark_all_as_read(
        self,
        recipient_id: str,
        category_filter: NotificationCategory | None = None,
    ) -> int:
        now = datetime.now(UTC)
        stmt = (
            update(NotificationModel)
            .where(
                NotificationModel.recipient_id == recipient_id,
                NotificationModel.is_read.is_(False),
            )
            .values(is_read=True, read_at=now)
        )
        if category_filter and category_filter != NotificationCategory.UNSPECIFIED:
            stmt = stmt.where(NotificationModel.category == category_filter.value)

        result = await self._session.execute(stmt)
        return int(getattr(result, "rowcount", 0))


class PostgresNotificationPreferenceRepository(NotificationPreferenceRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _to_domain(
        self, model: UserNotificationPreferenceModel
    ) -> NotificationPreferences:
        return NotificationPreferences(
            user_id=model.user_id,
            enable_in_app=model.enable_in_app,
            enable_email=model.enable_email,
            enable_academic_reminders=model.enable_academic_reminders,
            enable_community_replies=model.enable_community_replies,
            enable_announcements=model.enable_announcements,
            updated_at=model.updated_at,
        )

    async def get_by_user_id(self, user_id: str) -> NotificationPreferences | None:
        stmt = select(UserNotificationPreferenceModel).where(
            UserNotificationPreferenceModel.user_id == user_id
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_domain(model) if model else None

    async def get_by_user_ids(
        self, user_ids: Sequence[str]
    ) -> dict[str, NotificationPreferences]:
        unique_ids = list({uid for uid in user_ids if uid})
        if not unique_ids:
            return {}
        models = (
            (
                await self._session.execute(
                    select(UserNotificationPreferenceModel).where(
                        UserNotificationPreferenceModel.user_id.in_(unique_ids)
                    )
                )
            )
            .scalars()
            .all()
        )
        return {m.user_id: self._to_domain(m) for m in models}

    async def save(
        self, preferences: NotificationPreferences
    ) -> NotificationPreferences:
        stmt = select(UserNotificationPreferenceModel).where(
            UserNotificationPreferenceModel.user_id == preferences.user_id
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        now = datetime.now(UTC)

        if model is None:
            model = UserNotificationPreferenceModel(
                user_id=preferences.user_id,
                enable_in_app=preferences.enable_in_app,
                enable_email=preferences.enable_email,
                enable_academic_reminders=preferences.enable_academic_reminders,
                enable_community_replies=preferences.enable_community_replies,
                enable_announcements=preferences.enable_announcements,
                updated_at=now,
            )
            self._session.add(model)
        else:
            model.enable_in_app = preferences.enable_in_app
            model.enable_email = preferences.enable_email
            model.enable_academic_reminders = preferences.enable_academic_reminders
            model.enable_community_replies = preferences.enable_community_replies
            model.enable_announcements = preferences.enable_announcements
            model.updated_at = now

        await self._session.flush()
        return self._to_domain(model)


def _aware_dt(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _aware_opt_dt(dt: datetime | None) -> datetime | None:
    return _aware_dt(dt) if dt is not None else None


class PostgresEmailOutboxRepository(EmailOutboxRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _to_domain(self, m: EmailOutboxModel) -> EmailOutbox:
        category = EmailCategory.TRANSACTIONAL
        try:
            category = EmailCategory(m.category)
        except ValueError:
            pass
        status = EmailDeliveryStatus.PENDING
        try:
            status = EmailDeliveryStatus(m.status)
        except ValueError:
            pass
        return EmailOutbox(
            id=m.id,
            recipient_email=m.recipient_email,
            recipient_name=m.recipient_name,
            subject=m.subject,
            html_body=m.html_body,
            text_body=m.text_body,
            category=category,
            status=status,
            idempotency_key=m.idempotency_key,
            unsubscribe_url=m.unsubscribe_url,
            attempts=m.attempts,
            max_attempts=m.max_attempts,
            next_attempt_at=_aware_opt_dt(m.next_attempt_at),
            last_error=m.last_error,
            sent_at=_aware_opt_dt(m.sent_at),
            created_at=_aware_opt_dt(m.created_at),
            updated_at=_aware_opt_dt(m.updated_at),
        )

    def _build_model(self, item: EmailOutbox, now: datetime) -> EmailOutboxModel:
        return EmailOutboxModel(
            id=item.id,
            recipient_email=item.recipient_email.strip().lower(),
            recipient_name=item.recipient_name,
            subject=item.subject,
            html_body=item.html_body,
            text_body=item.text_body,
            category=item.category.value,
            status=item.status.value,
            idempotency_key=item.idempotency_key,
            unsubscribe_url=item.unsubscribe_url,
            attempts=item.attempts,
            max_attempts=item.max_attempts or EMAIL_MAX_ATTEMPTS,
            next_attempt_at=item.next_attempt_at or now,
            last_error=item.last_error,
            sent_at=item.sent_at,
            created_at=item.created_at or now,
            updated_at=item.updated_at or now,
        )

    async def enqueue(self, item: EmailOutbox) -> EmailOutbox | None:
        now = datetime.now(UTC)
        if item.idempotency_key:
            existing = (
                await self._session.execute(
                    select(EmailOutboxModel.id).where(
                        EmailOutboxModel.idempotency_key == item.idempotency_key
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                return None

        model = self._build_model(item, now)
        try:
            async with self._session.begin_nested():
                self._session.add(model)
                await self._session.flush()
        except IntegrityError:
            if item.idempotency_key:
                return None
            raise
        return self._to_domain(model)

    async def enqueue_batch(self, items: Sequence[EmailOutbox]) -> int:
        if not items:
            return 0
        now = datetime.now(UTC)
        keys = [i.idempotency_key for i in items if i.idempotency_key]
        existing_keys: set[str] = set()
        if keys:
            raw_keys = (
                (
                    await self._session.execute(
                        select(EmailOutboxModel.idempotency_key).where(
                            EmailOutboxModel.idempotency_key.in_(keys)
                        )
                    )
                )
                .scalars()
                .all()
            )
            existing_keys = {k for k in raw_keys if k is not None}
        seen_keys: set[str] = set()
        models: list[EmailOutboxModel] = []
        for item in items:
            if item.idempotency_key:
                if (
                    item.idempotency_key in existing_keys
                    or item.idempotency_key in seen_keys
                ):
                    continue
                seen_keys.add(item.idempotency_key)
            models.append(self._build_model(item, now))

        if not models:
            return 0
        self._session.add_all(models)
        await self._session.flush()
        return len(models)

    async def get_by_id(self, email_id: str) -> EmailOutbox | None:
        model = await self._session.get(EmailOutboxModel, email_id)
        return self._to_domain(model) if model else None

    @staticmethod
    def _build_claim_due_ids_stmt(now: datetime, limit: int):
        priority_rank = case(
            (
                (EmailOutboxModel.category == EmailCategory.TRANSACTIONAL.value)
                & EmailOutboxModel.subject.contains("Mã xác thực OTP"),
                0,
            ),
            (EmailOutboxModel.category == EmailCategory.TRANSACTIONAL.value, 1),
            (EmailOutboxModel.category == EmailCategory.ACADEMIC.value, 2),
            (EmailOutboxModel.category == EmailCategory.COMMUNITY.value, 3),
            else_=4,
        )
        return (
            select(EmailOutboxModel.id)
            .where(
                EmailOutboxModel.status == EmailDeliveryStatus.PENDING.value,
                EmailOutboxModel.next_attempt_at <= now,
            )
            .order_by(
                priority_rank.asc(),
                EmailOutboxModel.attempts.asc(),
                EmailOutboxModel.created_at.asc(),
            )
            .limit(limit)
        )

    async def claim_due_batch(self, now: datetime, limit: int) -> Sequence[EmailOutbox]:
        stmt = self._build_claim_due_ids_stmt(now, limit)
        candidate_ids = (await self._session.execute(stmt)).scalars().all()
        claimed: list[EmailOutbox] = []
        for email_id in candidate_ids:
            item = await self.claim_specific(email_id, now)
            if item is not None:
                claimed.append(item)
        return claimed

    async def claim_specific(self, email_id: str, now: datetime) -> EmailOutbox | None:
        result = await self._session.execute(
            update(EmailOutboxModel)
            .where(
                EmailOutboxModel.id == email_id,
                EmailOutboxModel.status == EmailDeliveryStatus.PENDING.value,
            )
            .values(
                status=EmailDeliveryStatus.SENDING.value,
                attempts=EmailOutboxModel.attempts + 1,
                updated_at=now,
            )
        )
        await self._session.flush()
        if int(getattr(result, "rowcount", 0) or 0) != 1:
            return None
        self._session.expire_all()
        return await self.get_by_id(email_id)

    async def recover_stale_sending(self, stale_before: datetime, now: datetime) -> int:
        result = await self._session.execute(
            update(EmailOutboxModel)
            .where(
                EmailOutboxModel.status == EmailDeliveryStatus.SENDING.value,
                EmailOutboxModel.updated_at <= stale_before,
            )
            .values(
                status=EmailDeliveryStatus.PENDING.value,
                next_attempt_at=now,
                updated_at=now,
            )
        )
        await self._session.flush()
        return int(getattr(result, "rowcount", 0) or 0)

    async def save_delivery_result(self, item: EmailOutbox) -> EmailOutbox:
        model = await self._session.get(EmailOutboxModel, item.id)
        if model is None:
            raise LookupError(f"Email outbox item '{item.id}' not found")
        model.status = item.status.value
        model.html_body = item.html_body
        model.text_body = item.text_body
        model.attempts = item.attempts
        model.next_attempt_at = item.next_attempt_at or datetime.now(UTC)
        model.last_error = item.last_error
        model.sent_at = item.sent_at
        model.updated_at = item.updated_at or datetime.now(UTC)
        await self._session.flush()
        return self._to_domain(model)

    async def reset_for_manual_retry(
        self, email_id: str, now: datetime
    ) -> EmailOutbox | None:
        item = await self.get_by_id(email_id)
        if item is None:
            return None
        item.reset_for_retry(now)
        model = await self._session.get(EmailOutboxModel, email_id)
        if model is None:
            return None
        model.status = item.status.value
        model.attempts = item.attempts
        model.next_attempt_at = item.next_attempt_at or now
        model.last_error = item.last_error
        model.updated_at = item.updated_at or now
        await self._session.flush()
        return self._to_domain(model)

    async def get_overview_counts(self) -> dict[str, int]:
        rows = (
            await self._session.execute(
                select(
                    EmailOutboxModel.status, func.count(EmailOutboxModel.id)
                ).group_by(EmailOutboxModel.status)
            )
        ).all()
        counts: dict[str, int] = {
            EmailDeliveryStatus.SENT.value: 0,
            EmailDeliveryStatus.PENDING.value: 0,
            EmailDeliveryStatus.SENDING.value: 0,
            EmailDeliveryStatus.FAILED.value: 0,
        }
        total = 0
        for status_val, cnt in rows:
            c = int(cnt or 0)
            counts[str(status_val)] = c
            total += c
        counts["TOTAL"] = total
        return counts

    async def list_paginated(
        self,
        status_filter: EmailDeliveryStatus | None = None,
        search_query: str = "",
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[Sequence[EmailOutbox], int]:
        stmt = select(EmailOutboxModel)
        count_stmt = select(func.count(EmailOutboxModel.id))

        if status_filter and status_filter != EmailDeliveryStatus.UNSPECIFIED:
            stmt = stmt.where(EmailOutboxModel.status == status_filter.value)
            count_stmt = count_stmt.where(
                EmailOutboxModel.status == status_filter.value
            )

        clean_q = search_query.strip().lower()
        if clean_q:
            pattern = f"%{clean_q}%"
            search_cond = or_(
                func.lower(EmailOutboxModel.recipient_email).like(pattern),
                func.lower(EmailOutboxModel.subject).like(pattern),
                func.lower(EmailOutboxModel.recipient_name).like(pattern),
            )
            stmt = stmt.where(search_cond)
            count_stmt = count_stmt.where(search_cond)

        total = int((await self._session.execute(count_stmt)).scalar_one() or 0)
        offset = max(page - 1, 0) * page_size
        rows = (
            (
                await self._session.execute(
                    stmt.order_by(EmailOutboxModel.created_at.desc())
                    .offset(offset)
                    .limit(page_size)
                )
            )
            .scalars()
            .all()
        )
        return [self._to_domain(m) for m in rows], total
