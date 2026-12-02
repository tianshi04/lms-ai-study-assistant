import asyncio
import logging
import re
from datetime import UTC, datetime

from connectrpc.code import Code
from connectrpc.errors import ConnectError
from connectrpc.request import RequestContext

from src.gen.notification.v1 import notification_pb as pb
from src.gen.notification.v1.notification_connect import NotificationService
from src.modules.notification.application import (
    AnnouncementUseCase,
    EmailOutboxUseCase,
    NotificationUseCase,
)
from src.modules.notification.domain import (
    AnnouncementStatus,
    EmailDeliveryStatus,
    EmailOutbox,
    Notification,
    NotificationCategory,
    NotificationPreferences,
    SystemAnnouncement,
)
from src.shared.auth import require_current_user

logger = logging.getLogger(__name__)
_OTP_DIGIT_MASK_RE = re.compile(r"\b\d{6}\b")


def _to_pb_category(cat: NotificationCategory) -> pb.NotificationCategory:
    mapping = {
        NotificationCategory.SYSTEM: pb.NotificationCategory.SYSTEM,
        NotificationCategory.ACADEMIC: pb.NotificationCategory.ACADEMIC,
        NotificationCategory.COMMUNITY: pb.NotificationCategory.COMMUNITY,
        NotificationCategory.ANNOUNCEMENT: pb.NotificationCategory.ANNOUNCEMENT,
    }
    return mapping.get(cat, pb.NotificationCategory.UNSPECIFIED)


def _from_pb_category(pb_cat: pb.NotificationCategory) -> NotificationCategory:
    mapping = {
        pb.NotificationCategory.SYSTEM: NotificationCategory.SYSTEM,
        pb.NotificationCategory.ACADEMIC: NotificationCategory.ACADEMIC,
        pb.NotificationCategory.COMMUNITY: NotificationCategory.COMMUNITY,
        pb.NotificationCategory.ANNOUNCEMENT: NotificationCategory.ANNOUNCEMENT,
    }
    return mapping.get(pb_cat, NotificationCategory.UNSPECIFIED)


def _to_pb_status(st: AnnouncementStatus) -> pb.AnnouncementStatus:
    mapping = {
        AnnouncementStatus.SCHEDULED: pb.AnnouncementStatus.SCHEDULED,
        AnnouncementStatus.SENDING: pb.AnnouncementStatus.SENDING,
        AnnouncementStatus.SENT: pb.AnnouncementStatus.SENT,
        AnnouncementStatus.CANCELLED: pb.AnnouncementStatus.CANCELLED,
    }
    return mapping.get(st, pb.AnnouncementStatus.UNSPECIFIED)


def _to_pb_announcement(item: SystemAnnouncement) -> pb.SystemAnnouncement:
    return pb.SystemAnnouncement(
        id=item.id,
        title=item.title,
        content=item.content,
        action_url=item.action_url,
        status=_to_pb_status(item.status),
        starts_at=item.starts_at.isoformat() if item.starts_at else "",
        created_by=item.created_by,
        sent_at=item.sent_at.isoformat() if item.sent_at else "",
        recipient_count=item.recipient_count,
        created_at=item.created_at.isoformat() if item.created_at else "",
    )


def _parse_iso_datetime(value: str, field_name: str) -> datetime | None:
    val = (value or "").strip()
    if not val:
        return None
    try:
        dt = datetime.fromisoformat(val)
    except ValueError as e:
        raise ValueError(f"Định dạng thời gian '{field_name}' không hợp lệ") from e
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _to_pb_item(item: Notification) -> pb.NotificationItem:
    return pb.NotificationItem(
        id=item.id,
        recipient_id=item.recipient_id,
        category=_to_pb_category(item.category),
        title=item.title,
        content=item.content,
        action_url=item.action_url,
        actor_avatar_url=item.actor_avatar_url,
        is_read=item.is_read,
        read_at=item.read_at.isoformat() if item.read_at else "",
        created_at=item.created_at.isoformat() if item.created_at else "",
    )


def _to_pb_preferences(prefs: NotificationPreferences) -> pb.NotificationPreferences:
    return pb.NotificationPreferences(
        enable_in_app=prefs.enable_in_app,
        enable_email=prefs.enable_email,
        enable_academic_reminders=prefs.enable_academic_reminders,
        enable_community_replies=prefs.enable_community_replies,
        enable_announcements=prefs.enable_announcements,
    )


def _to_pb_email_status(status: EmailDeliveryStatus) -> pb.EmailDeliveryStatus:
    mapping = {
        EmailDeliveryStatus.PENDING: pb.EmailDeliveryStatus.PENDING,
        EmailDeliveryStatus.SENDING: pb.EmailDeliveryStatus.SENDING,
        EmailDeliveryStatus.SENT: pb.EmailDeliveryStatus.SENT,
        EmailDeliveryStatus.FAILED: pb.EmailDeliveryStatus.FAILED,
    }
    return mapping.get(status, pb.EmailDeliveryStatus.UNSPECIFIED)


def _from_pb_email_status(
    status: pb.EmailDeliveryStatus,
) -> EmailDeliveryStatus | None:
    mapping = {
        pb.EmailDeliveryStatus.PENDING: EmailDeliveryStatus.PENDING,
        pb.EmailDeliveryStatus.SENDING: EmailDeliveryStatus.SENDING,
        pb.EmailDeliveryStatus.SENT: EmailDeliveryStatus.SENT,
        pb.EmailDeliveryStatus.FAILED: EmailDeliveryStatus.FAILED,
    }
    return mapping.get(status)


def _to_pb_email_item(item: EmailOutbox) -> pb.EmailOutboxItem:
    is_otp = "Mã xác thực OTP" in item.subject or "Xác thực OTP" in item.html_body
    subject = _OTP_DIGIT_MASK_RE.sub("******", item.subject) if is_otp else item.subject
    html_body = (
        _OTP_DIGIT_MASK_RE.sub("******", item.html_body) if is_otp else item.html_body
    )
    text_body = (
        _OTP_DIGIT_MASK_RE.sub("******", item.text_body) if is_otp else item.text_body
    )
    return pb.EmailOutboxItem(
        id=item.id,
        recipient_email=item.recipient_email,
        recipient_name=item.recipient_name,
        subject=subject,
        category=item.category.value,
        status=_to_pb_email_status(item.status),
        attempts=item.attempts,
        max_attempts=item.max_attempts,
        last_error=item.last_error,
        sent_at=item.sent_at.isoformat() if item.sent_at else "",
        created_at=item.created_at.isoformat() if item.created_at else "",
        html_body=html_body,
        text_body=text_body,
    )


class NotificationHandler(NotificationService):
    def __init__(
        self,
        use_case: NotificationUseCase,
        announcement_use_case: AnnouncementUseCase | None = None,
        email_use_case: EmailOutboxUseCase | None = None,
    ) -> None:
        self._use_case = use_case
        self._announcement_use_case = announcement_use_case or AnnouncementUseCase()
        self._email_use_case = email_use_case or EmailOutboxUseCase()
        self._bg_tasks: set[asyncio.Task[int]] = set()

    def _on_dispatch_done(self, task: asyncio.Task[int]) -> None:
        self._bg_tasks.discard(task)
        if task.cancelled():
            return
        exc = task.exception()
        if exc is not None:
            logger.error("Background announcement dispatch failed: %s", exc)

    def _schedule_background_dispatch(self) -> None:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        task = loop.create_task(self._announcement_use_case.dispatch_due())
        self._bg_tasks.add(task)
        task.add_done_callback(self._on_dispatch_done)

    async def list_notifications(
        self,
        request: pb.ListNotificationsRequest,
        ctx: RequestContext[pb.ListNotificationsRequest, pb.ListNotificationsResponse],
    ) -> pb.ListNotificationsResponse:
        current_user = require_current_user()
        category_filter = _from_pb_category(request.category_filter)

        try:
            items, unread_count, next_token = await self._use_case.list_notifications(
                recipient_id=current_user.id,
                category_filter=category_filter,
                unread_only=request.unread_only,
                page_size=request.page_size or 20,
                page_token=request.page_token,
            )
            return pb.ListNotificationsResponse(
                notifications=[_to_pb_item(i) for i in items],
                unread_count=unread_count,
                next_page_token=next_token,
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def get_unread_count(
        self,
        request: pb.GetUnreadCountRequest,
        ctx: RequestContext[pb.GetUnreadCountRequest, pb.GetUnreadCountResponse],
    ) -> pb.GetUnreadCountResponse:
        current_user = require_current_user()
        try:
            unread_count = await self._use_case.get_unread_count(current_user.id)
            return pb.GetUnreadCountResponse(unread_count=unread_count)
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def mark_as_read(
        self,
        request: pb.MarkAsReadRequest,
        ctx: RequestContext[pb.MarkAsReadRequest, pb.MarkAsReadResponse],
    ) -> pb.MarkAsReadResponse:
        current_user = require_current_user()
        try:
            count = await self._use_case.mark_as_read(
                recipient_id=current_user.id,
                notification_ids=request.notification_ids,
            )
            return pb.MarkAsReadResponse(success=True, updated_count=count)
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def mark_all_as_read(
        self,
        request: pb.MarkAllAsReadRequest,
        ctx: RequestContext[pb.MarkAllAsReadRequest, pb.MarkAllAsReadResponse],
    ) -> pb.MarkAllAsReadResponse:
        current_user = require_current_user()
        category_filter = _from_pb_category(request.category_filter)
        try:
            count = await self._use_case.mark_all_as_read(
                recipient_id=current_user.id,
                category_filter=category_filter,
            )
            return pb.MarkAllAsReadResponse(success=True, updated_count=count)
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def get_notification_preferences(
        self,
        request: pb.GetNotificationPreferencesRequest,
        ctx: RequestContext[
            pb.GetNotificationPreferencesRequest, pb.GetNotificationPreferencesResponse
        ],
    ) -> pb.GetNotificationPreferencesResponse:
        current_user = require_current_user()
        try:
            prefs = await self._use_case.get_preferences(current_user.id)
            return pb.GetNotificationPreferencesResponse(
                preferences=_to_pb_preferences(prefs)
            )
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def update_notification_preferences(
        self,
        request: pb.UpdateNotificationPreferencesRequest,
        ctx: RequestContext[
            pb.UpdateNotificationPreferencesRequest,
            pb.UpdateNotificationPreferencesResponse,
        ],
    ) -> pb.UpdateNotificationPreferencesResponse:
        current_user = require_current_user()
        p = request.preferences
        if p is None:
            raise ConnectError(Code.INVALID_ARGUMENT, "Preferences payload is required")

        try:
            updated = await self._use_case.update_preferences(
                user_id=current_user.id,
                enable_in_app=p.enable_in_app,
                enable_email=p.enable_email,
                enable_academic_reminders=p.enable_academic_reminders,
                enable_community_replies=p.enable_community_replies,
                enable_announcements=p.enable_announcements,
            )
            return pb.UpdateNotificationPreferencesResponse(
                preferences=_to_pb_preferences(updated)
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def create_system_announcement(
        self,
        request: pb.CreateSystemAnnouncementRequest,
        ctx: RequestContext[
            pb.CreateSystemAnnouncementRequest, pb.CreateSystemAnnouncementResponse
        ],
    ) -> pb.CreateSystemAnnouncementResponse:
        current_user = require_current_user()
        try:
            starts_at = _parse_iso_datetime(request.starts_at, "starts_at")
            ann = await self._announcement_use_case.create(
                actor_id=current_user.id,
                actor_is_admin=current_user.is_admin,
                title=request.title,
                content=request.content,
                action_url=request.action_url,
                starts_at=starts_at,
            )
            if starts_at is None:
                self._schedule_background_dispatch()
            return pb.CreateSystemAnnouncementResponse(
                announcement=_to_pb_announcement(ann)
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def list_system_announcements(
        self,
        request: pb.ListSystemAnnouncementsRequest,
        ctx: RequestContext[
            pb.ListSystemAnnouncementsRequest, pb.ListSystemAnnouncementsResponse
        ],
    ) -> pb.ListSystemAnnouncementsResponse:
        current_user = require_current_user()
        try:
            items, total = await self._announcement_use_case.list_all(
                actor_is_admin=current_user.is_admin,
                page=request.page or 1,
                page_size=request.page_size or 20,
            )
            return pb.ListSystemAnnouncementsResponse(
                announcements=[_to_pb_announcement(a) for a in items],
                total=total,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def cancel_system_announcement(
        self,
        request: pb.CancelSystemAnnouncementRequest,
        ctx: RequestContext[
            pb.CancelSystemAnnouncementRequest, pb.CancelSystemAnnouncementResponse
        ],
    ) -> pb.CancelSystemAnnouncementResponse:
        current_user = require_current_user()
        try:
            ann = await self._announcement_use_case.cancel(
                actor_is_admin=current_user.is_admin,
                announcement_id=request.id,
            )
            return pb.CancelSystemAnnouncementResponse(
                announcement=_to_pb_announcement(ann)
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except LookupError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.FAILED_PRECONDITION, str(e)) from e
        except Exception as e:
            raise ConnectError(Code.INTERNAL, f"Internal server error: {e}") from e

    async def get_admin_email_overview(
        self,
        request: pb.GetAdminEmailOverviewRequest,
        ctx: RequestContext[
            pb.GetAdminEmailOverviewRequest, pb.GetAdminEmailOverviewResponse
        ],
    ) -> pb.GetAdminEmailOverviewResponse:
        current_user = require_current_user()
        try:
            overview = await self._email_use_case.get_admin_overview(
                actor_is_admin=current_user.is_admin
            )
            return pb.GetAdminEmailOverviewResponse(
                config=pb.AdminEmailSystemConfig(
                    provider=overview.config.provider,
                    from_address=overview.config.from_address,
                    from_name=overview.config.from_name,
                    smtp_host=overview.config.smtp_host,
                    smtp_port=overview.config.smtp_port,
                    is_configured=overview.config.is_configured,
                ),
                total_count=overview.total_count,
                sent_count=overview.sent_count,
                pending_count=overview.pending_count,
                failed_count=overview.failed_count,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except Exception as e:
            logger.exception("Admin email overview failed")
            raise ConnectError(
                Code.INTERNAL, "Lỗi hệ thống nội bộ khi tải thống kê Email."
            ) from e

    async def list_admin_email_outbox(
        self,
        request: pb.ListAdminEmailOutboxRequest,
        ctx: RequestContext[
            pb.ListAdminEmailOutboxRequest, pb.ListAdminEmailOutboxResponse
        ],
    ) -> pb.ListAdminEmailOutboxResponse:
        current_user = require_current_user()
        try:
            (
                items,
                total,
                page,
                page_size,
            ) = await self._email_use_case.list_admin_outbox(
                actor_is_admin=current_user.is_admin,
                status_filter=_from_pb_email_status(request.status_filter),
                search_query=request.search_query,
                page=request.page or 1,
                page_size=request.page_size or 20,
            )
            return pb.ListAdminEmailOutboxResponse(
                items=[_to_pb_email_item(i) for i in items],
                total_count=total,
                page=page,
                page_size=page_size,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except Exception as e:
            logger.exception("List admin email outbox failed")
            raise ConnectError(
                Code.INTERNAL, "Lỗi hệ thống nội bộ khi tải hàng đợi Email."
            ) from e

    async def retry_admin_email(
        self,
        request: pb.RetryAdminEmailRequest,
        ctx: RequestContext[pb.RetryAdminEmailRequest, pb.RetryAdminEmailResponse],
    ) -> pb.RetryAdminEmailResponse:
        current_user = require_current_user()
        try:
            item, ok, msg = await self._email_use_case.retry_failed_email(
                actor_is_admin=current_user.is_admin,
                email_id=request.email_id,
            )
            return pb.RetryAdminEmailResponse(
                item=_to_pb_email_item(item) if item else None,
                success=ok,
                message=msg,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except LookupError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            logger.exception("Retry admin email failed")
            raise ConnectError(
                Code.INTERNAL, "Lỗi hệ thống nội bộ khi gửi lại Email."
            ) from e

    async def send_admin_test_email(
        self,
        request: pb.SendAdminTestEmailRequest,
        ctx: RequestContext[
            pb.SendAdminTestEmailRequest, pb.SendAdminTestEmailResponse
        ],
    ) -> pb.SendAdminTestEmailResponse:
        current_user = require_current_user()
        try:
            item, ok, msg = await self._email_use_case.send_admin_test_email(
                actor_is_admin=current_user.is_admin,
                recipient_email=request.recipient_email,
                actor_name=current_user.full_name,
            )
            return pb.SendAdminTestEmailResponse(
                item=_to_pb_email_item(item) if item else None,
                success=ok,
                message=msg,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            logger.exception("Send admin test email failed")
            raise ConnectError(
                Code.INTERNAL, "Lỗi hệ thống nội bộ khi gửi Email kiểm tra."
            ) from e

    async def compose_admin_email(
        self,
        request: pb.ComposeAdminEmailRequest,
        ctx: RequestContext[pb.ComposeAdminEmailRequest, pb.ComposeAdminEmailResponse],
    ) -> pb.ComposeAdminEmailResponse:
        current_user = require_current_user()
        try:
            queued_count, ok, msg = await self._email_use_case.compose_admin_email(
                actor_is_admin=current_user.is_admin,
                recipient_emails=list(request.recipient_emails),
                target_audience=request.target_audience,
                subject=request.subject,
                content=request.content,
                action_label=request.action_label,
                action_url=request.action_url,
            )
            return pb.ComposeAdminEmailResponse(
                queued_count=queued_count,
                success=ok,
                message=msg,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:
            logger.exception("Compose admin email failed")
            raise ConnectError(
                Code.INTERNAL, "Lỗi hệ thống nội bộ khi soạn Email."
            ) from e
