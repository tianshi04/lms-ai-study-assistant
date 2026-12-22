import logging
from collections.abc import Sequence
from datetime import UTC, datetime

from uuid6 import uuid7

from src.modules.assessment.domain import (
    LabSubmittedDomainEvent,
    PeerAssignmentGradedDomainEvent,
    PeerReviewSubmittedDomainEvent,
    QuizSubmittedDomainEvent,
)
from src.modules.catalog.domain import (
    CourseAnnouncementCreatedDomainEvent,
    LearningItemRevisionReviewedDomainEvent,
    StudentReminderSentDomainEvent,
)
from src.modules.certificate.domain import (
    CertificateIssuedDomainEvent,
    CertificateRevokedDomainEvent,
    FinancialAidReviewedDomainEvent,
)
from src.modules.forum.domain import ForumReplyCreatedDomainEvent
from src.modules.identity.domain import (
    DEFAULT_INVITATION_EXPIRATION_DAYS,
    INTERNAL_SYSTEM_ORG_NAME,
    EmailOtpRequestedDomainEvent,
    EnterpriseSeatAssignedDomainEvent,
    EnterpriseSeatRevokedDomainEvent,
    InstructorApplicationReviewedDomainEvent,
    InvitationSentDomainEvent,
    UserRegisteredDomainEvent,
)
from src.modules.identity.infrastructure.repository import IdentityRepository
from src.modules.notification.domain import (
    EMAIL_SUBJECT_MAX_LENGTH,
    FORUM_EMAIL_BUCKET_SECONDS,
    EmailCategory,
    EmailDeliveryStatus,
    EmailOutbox,
    NotificationCategory,
    NotificationPreferences,
)
from src.modules.notification.infrastructure.email_templates import (
    render_certificate_email,
    render_invitation_email,
    render_notification_email,
    render_otp_email,
    render_payment_receipt_email,
)
from src.modules.notification.infrastructure.repository import (
    PostgresNotificationPreferenceRepository,
)
from src.modules.payment.domain import PaymentCompletedDomainEvent
from src.shared.config import settings
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.event_bus import EventBus

from .email_outbox_usecase import EmailOutboxUseCase
from .notification_usecase import NotificationUseCase

logger = logging.getLogger(__name__)


def _frontend_base() -> str:
    return str(settings.FRONTEND_URL or "http://localhost:3000").rstrip("/")


def _public_url(path: str) -> str:
    if not path:
        return ""
    if path.startswith(("https://", "http://")):
        return path
    clean = path if path.startswith("/") else f"/{path}"
    return f"{_frontend_base()}{clean}"


def _unsubscribe_url() -> str:
    return f"{_frontend_base()}/notifications"


def _brand_name() -> str:
    return settings.EMAIL_FROM_NAME or "LMS AI Platform"


def _format_currency(amount: float, currency: str) -> str:
    cur = (currency or "VND").upper()
    if cur == "VND":
        return f"{round(amount):,} ₫".replace(",", ".")
    return f"{amount:,.2f} {cur}"


def _format_invitation_labels(invitation_type: str, role: str) -> tuple[str, str]:
    inv_type_upper = (invitation_type or "").upper()
    if "COURSE" in inv_type_upper or "CO_INSTRUCTOR" in inv_type_upper:
        type_label = "Giảng dạy Khóa học"
    elif "ENTERPRISE" in inv_type_upper or "SEAT" in inv_type_upper:
        type_label = "Suất học Doanh nghiệp"
        return type_label, "Học viên tài trợ (Enterprise Seat)"
    else:
        type_label = "Tổ chức Đối tác"

    role_map = {
        "INSTRUCTOR": "Giảng viên",
        "CO_INSTRUCTOR": "Đồng giảng viên",
        "TA": "Trợ giảng (TA)",
        "MEMBER": "Thành viên",
        "OWNER": "Chủ sở hữu",
    }
    clean_role = (role or "MEMBER").strip().upper()
    role_label = role_map.get(clean_role, role or "Thành viên")
    return type_label, role_label


async def _load_users_and_prefs(
    user_ids: Sequence[str],
) -> tuple[dict[str, tuple[str, str]], dict[str, NotificationPreferences]]:
    unique_ids = list({uid for uid in user_ids if uid})
    if not unique_ids:
        return {}, {}
    async with async_session_scope() as session:
        id_repo = IdentityRepository(session)
        pref_repo = PostgresNotificationPreferenceRepository(session)
        users_map = await id_repo.get_users_by_ids(unique_ids)
        prefs_map = await pref_repo.get_by_user_ids(unique_ids)
    contact_map = {
        uid: (u.email, u.full_name)
        for uid, u in users_map.items()
        if getattr(u, "email", "")
    }
    return contact_map, prefs_map


async def _enqueue_preference_gated_emails(
    *,
    user_ids: Sequence[str],
    category: NotificationCategory,
    email_category: EmailCategory,
    subject: str,
    heading: str,
    content: str,
    badge_label: str,
    header_subtitle: str,
    action_label: str = "",
    action_path: str = "",
    idempotency_prefix: str = "",
) -> None:
    contacts, prefs_map = await _load_users_and_prefs(user_ids)
    if not contacts:
        return

    now = datetime.now(UTC)
    action_url = _public_url(action_path)
    unsub_url = _unsubscribe_url()
    brand = _brand_name()
    items: list[EmailOutbox] = []

    for uid, (email_addr, full_name) in contacts.items():
        prefs = prefs_map.get(uid) or NotificationPreferences(user_id=uid)
        if not prefs.allows_email(category):
            continue
        rendered = render_notification_email(
            subject=f"[{brand}] {subject}",
            heading=heading,
            content=content,
            recipient_name=full_name,
            badge_label=badge_label,
            header_subtitle=header_subtitle,
            action_label=action_label,
            action_url=action_url,
            unsubscribe_url=unsub_url,
            brand_name=brand,
        )
        idem_key = f"{idempotency_prefix}:{uid}" if idempotency_prefix else None
        items.append(
            EmailOutbox(
                id=f"mail_{uuid7().hex}",
                recipient_email=email_addr,
                recipient_name=(full_name or "")[:255],
                subject=rendered.subject[:EMAIL_SUBJECT_MAX_LENGTH],
                html_body=rendered.html_body,
                text_body=rendered.text_body,
                category=email_category,
                status=EmailDeliveryStatus.PENDING,
                idempotency_key=idem_key,
                unsubscribe_url=unsub_url,
                next_attempt_at=now,
                created_at=now,
                updated_at=now,
            )
        )

    if items:
        await EmailOutboxUseCase().enqueue_batch_emails(items)


async def handle_email_otp_requested(event: EmailOtpRequestedDomainEvent) -> None:
    if not event.email or not event.otp_code:
        return
    purpose_label = (
        "Đăng ký tài khoản mới" if event.purpose == "REGISTER" else "Đặt lại mật khẩu"
    )
    rendered = render_otp_email(
        otp_code=event.otp_code,
        purpose_label=purpose_label,
        expires_minutes=event.expires_minutes or 10,
        brand_name=_brand_name(),
    )
    await EmailOutboxUseCase().enqueue_email(
        recipient_email=event.email,
        subject=rendered.subject,
        html_body=rendered.html_body,
        text_body=rendered.text_body,
        category=EmailCategory.TRANSACTIONAL,
    )


async def handle_quiz_submitted(event: QuizSubmittedDomainEvent) -> None:
    status_str = "ĐẠT" if event.passed else "CHƯA ĐẠT"
    action_url = (
        f"/learn/{event.course_id}?itemId={event.item_id}"
        if event.course_id and event.item_id
        else ""
    )
    notif_uc = NotificationUseCase()
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.ACADEMIC,
        title=f"Kết quả bài kiểm tra: {event.score_percent}% - {status_str}",
        content=f"Bạn đã hoàn thành bài thi lần {event.attempt_number} với số điểm {event.score_percent}%.",
        action_url=action_url,
    )


async def handle_lab_submitted(event: LabSubmittedDomainEvent) -> None:
    status_str = "ĐẠT" if event.passed else "CHƯA ĐẠT"
    action_url = (
        f"/learn/{event.course_id}?itemId={event.item_id}"
        if event.course_id and event.item_id
        else ""
    )
    notif_uc = NotificationUseCase()
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.ACADEMIC,
        title=f"Kết quả bài thực hành Lab: {status_str}",
        content=f"Bạn đã vượt qua {event.test_cases_passed}/{event.total_test_cases} test cases.",
        action_url=action_url,
    )


async def handle_peer_assignment_graded(
    event: PeerAssignmentGradedDomainEvent,
) -> None:
    if not event.user_id:
        return
    status_str = "ĐẠT" if event.passed else "CHƯA ĐẠT"
    action_path = (
        f"/learn/{event.course_id}?itemId={event.item_id}"
        if event.course_id and event.item_id
        else ""
    )
    title = f"Bài tập đã được chấm điểm: {event.final_score:.1f}/100 ({status_str})"
    content = f"Giảng viên/Trợ giảng đã hoàn tất chấm điểm bài nộp của bạn với kết quả {event.final_score:.1f}/100."
    notif_uc = NotificationUseCase()
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.ACADEMIC,
        title=title,
        content=content,
        action_url=action_path,
    )
    await _enqueue_preference_gated_emails(
        user_ids=[event.user_id],
        category=NotificationCategory.ACADEMIC,
        email_category=EmailCategory.ACADEMIC,
        subject=title,
        heading=title,
        content=content,
        badge_label="Kết quả chấm điểm",
        header_subtitle="Đánh giá Học tập",
        action_label="Xem bài nộp & nhận xét",
        action_path=action_path,
    )


async def handle_peer_review_submitted(
    event: PeerReviewSubmittedDomainEvent,
) -> None:
    if not event.author_id:
        return
    action_url = (
        f"/learn/{event.course_id}?itemId={event.item_id}"
        if event.course_id and event.item_id
        else ""
    )
    notif_uc = NotificationUseCase()
    await notif_uc.send_notification(
        recipient_id=event.author_id,
        category=NotificationCategory.ACADEMIC,
        title="Bạn nhận được đánh giá đồng cấp mới",
        content="Một bạn học đã hoàn tất đánh giá bài nộp của bạn.",
        action_url=action_url,
    )


async def handle_course_announcement_created(
    event: CourseAnnouncementCreatedDomainEvent,
) -> None:
    if not event.student_ids:
        return
    title_prefix = (
        f"Thông báo mới từ Giảng viên {event.author_name}"
        if event.author_name
        else f"Thông báo mới: {event.title}"
    )
    content_snippet = (
        f"{event.title}: {event.content[:100]}..."
        if len(event.content) > 100
        else f"{event.title}: {event.content}"
    )
    action_path = f"/learn/{event.course_id}" if event.course_id else ""
    notif_uc = NotificationUseCase()
    await notif_uc.send_batch_notifications(
        recipient_ids=event.student_ids,
        category=NotificationCategory.ANNOUNCEMENT,
        title=title_prefix,
        content=content_snippet,
        action_url=action_path,
    )
    full_content = f"{event.title}\n\n{event.content}" if event.title else event.content
    await _enqueue_preference_gated_emails(
        user_ids=event.student_ids,
        category=NotificationCategory.ANNOUNCEMENT,
        email_category=EmailCategory.ANNOUNCEMENT,
        subject=title_prefix,
        heading=event.title or title_prefix,
        content=full_content,
        badge_label="Thông báo khóa học",
        header_subtitle="Tin tức từ Giảng viên",
        action_label="Vào khóa học",
        action_path=action_path,
        idempotency_prefix=(
            f"course_ann:{event.announcement_id}" if event.announcement_id else ""
        ),
    )


async def handle_student_reminder_sent(
    event: StudentReminderSentDomainEvent,
) -> None:
    if not event.student_ids:
        return
    title = (event.title or "").strip() or "Nhắc nhở học tập từ Giảng viên"
    action_path = f"/learn/{event.course_id}" if event.course_id else ""
    notif_uc = NotificationUseCase()
    await notif_uc.send_batch_notifications(
        recipient_ids=event.student_ids,
        category=NotificationCategory.ACADEMIC,
        title=title,
        content=event.content,
        action_url=action_path,
    )
    await _enqueue_preference_gated_emails(
        user_ids=event.student_ids,
        category=NotificationCategory.ACADEMIC,
        email_category=EmailCategory.ACADEMIC,
        subject=title,
        heading=title,
        content=event.content,
        badge_label="Nhắc nhở học tập",
        header_subtitle="Đồng hành cùng tiến độ học",
        action_label="Tiếp tục học ngay",
        action_path=action_path,
    )


async def handle_financial_aid_reviewed(
    event: FinancialAidReviewedDomainEvent,
) -> None:
    is_approved = event.is_approved or (event.status.upper() == "APPROVED")
    status_str = "chấp thuận" if is_approved else "chưa được duyệt"
    title = f"Đơn Hỗ trợ Tài chính đã được {status_str}"
    content = (
        event.notes
        or "Đơn nộp học bổng cho khóa học của bạn đã được quản trị viên xem xét."
    )
    action_path = f"/learn/{event.course_id}" if event.course_id else ""
    notif_uc = NotificationUseCase()
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.ACADEMIC,
        title=title,
        content=content,
        action_url=action_path,
    )
    contacts, _ = await _load_users_and_prefs([event.user_id])
    contact = contacts.get(event.user_id)
    if contact:
        email_addr, full_name = contact
        brand = _brand_name()
        rendered = render_notification_email(
            subject=f"[{brand}] {title}",
            heading=title,
            content=content,
            recipient_name=full_name,
            badge_label="Hỗ trợ Tài chính",
            header_subtitle="Kết quả xét duyệt học bổng",
            action_label="Xem khóa học" if action_path else "",
            action_url=_public_url(action_path),
            brand_name=brand,
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=email_addr,
            recipient_name=full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
            idempotency_key=(
                f"financial_aid:{event.application_id}"
                if event.application_id
                else None
            ),
        )


async def handle_certificate_issued(event: CertificateIssuedDomainEvent) -> None:
    notif_uc = NotificationUseCase()
    is_spec = event.certificate_type == "SPECIALIZATION" or bool(
        event.specialization_id
    )
    course_title_text = f' "{event.course_title}"' if event.course_title else ""
    verify_path = f"/verify/{event.certificate_id}"
    notif_title = (
        "Chúc mừng! Chứng chỉ Lộ trình của bạn đã được cấp"
        if is_spec
        else "Chúc mừng! Chứng chỉ xác minh của bạn đã được cấp"
    )
    notif_content = (
        f"Bạn đã hoàn thành toàn bộ lộ trình chuyên sâu{course_title_text}. Bấm để xem và chia sẻ chứng chỉ lộ trình."
        if is_spec
        else f"Bạn đã hoàn thành 100% khóa học{course_title_text}. Bấm để xem và chia sẻ chứng chỉ."
    )
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.ACADEMIC,
        title=notif_title,
        content=notif_content,
        action_url=verify_path,
    )
    contacts, _ = await _load_users_and_prefs([event.user_id])
    contact = contacts.get(event.user_id)
    if contact:
        email_addr, full_name = contact
        verify_base = str(
            getattr(settings, "CERTIFICATE_VERIFY_BASE_URL", "") or _frontend_base()
        ).rstrip("/")
        verify_url = f"{verify_base}{verify_path}"
        pdf_url = _public_url(
            f"/api/v1/certificates/{event.certificate_id}/pdf?download=1"
        )
        rendered = render_certificate_email(
            recipient_name=full_name,
            course_title=event.course_title,
            certificate_code=event.certificate_code or event.certificate_id,
            verify_url=verify_url,
            pdf_url=pdf_url,
            brand_name=_brand_name(),
            is_specialization=is_spec,
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=email_addr,
            recipient_name=full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
            idempotency_key=f"cert_issued:{event.certificate_id}",
        )


async def handle_certificate_revoked(event: CertificateRevokedDomainEvent) -> None:
    if not event.user_id:
        return
    is_spec = event.certificate_type == "SPECIALIZATION" or bool(
        event.specialization_id
    )
    course_title_text = f' "{event.course_title}"' if event.course_title else ""
    reason = event.revoked_reason or "Vi phạm quy chế liêm chính học thuật"
    cert_code = event.certificate_code or event.certificate_id
    verify_path = f"/verify/{event.certificate_id}"
    notif_title = (
        "Thông báo thu hồi Chứng chỉ Lộ trình"
        if is_spec
        else "Thông báo thu hồi Chứng chỉ xác minh"
    )
    notif_content = (
        f"Chứng chỉ Lộ trình{course_title_text} (mã {cert_code}) của bạn đã bị thu hồi. Lý do: {reason}."
        if is_spec
        else f"Chứng chỉ xác minh khóa học{course_title_text} (mã {cert_code}) của bạn đã bị thu hồi. Lý do: {reason}."
    )
    await NotificationUseCase().send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.ACADEMIC,
        title=notif_title,
        content=notif_content,
        action_url=verify_path,
    )
    contacts, _ = await _load_users_and_prefs([event.user_id])
    contact = contacts.get(event.user_id)
    if contact:
        email_addr, full_name = contact
        verify_base = str(
            getattr(settings, "CERTIFICATE_VERIFY_BASE_URL", "") or _frontend_base()
        ).rstrip("/")
        verify_url = f"{verify_base}{verify_path}"
        brand = _brand_name()
        rendered = render_notification_email(
            subject=f"[{brand}] {notif_title} ({cert_code})",
            heading=notif_title,
            content=(
                f"{notif_content}\n\n"
                "Liên kết xác thực công khai và tệp PDF của chứng chỉ này hiện không còn hiệu lực. "
                "Nếu bạn cho rằng đây là nhầm lẫn hoặc cần hỗ trợ, vui lòng liên hệ quản trị viên hệ thống."
            ),
            recipient_name=full_name,
            badge_label=(
                "Thu hồi Chứng chỉ Lộ trình" if is_spec else "Thu hồi Chứng chỉ"
            ),
            header_subtitle="Thông báo Liêm chính Học thuật",
            action_label="Xem trạng thái xác thực",
            action_url=verify_url,
            brand_name=brand,
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=email_addr,
            recipient_name=full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
            idempotency_key=f"cert_revoked:{event.certificate_id}",
        )


async def handle_payment_completed(event: PaymentCompletedDomainEvent) -> None:
    if not event.user_id:
        return
    amount_str = _format_currency(event.amount, event.currency)
    action_path = (
        f"/learn/{event.target_id}"
        if "COURSE" in (event.target_type or "").upper() and event.target_id
        else "/courses"
    )
    item_title = event.item_title or "Khóa học trực tuyến"
    notif_uc = NotificationUseCase()
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.SYSTEM,
        title=f"Thanh toán thành công: {item_title}",
        content=f"Giao dịch #{event.transaction_ref or event.order_id} ({amount_str}) đã được xác nhận.",
        action_url=action_path,
    )
    contacts, _ = await _load_users_and_prefs([event.user_id])
    contact = contacts.get(event.user_id)
    if contact:
        email_addr, full_name = contact
        paid_at_display = datetime.now(UTC).strftime("%d/%m/%Y %H:%M UTC")
        rendered = render_payment_receipt_email(
            recipient_name=full_name,
            order_ref=event.transaction_ref or event.order_id,
            item_title=item_title,
            amount_formatted=amount_str,
            paid_at_display=paid_at_display,
            action_url=_public_url(action_path),
            brand_name=_brand_name(),
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=email_addr,
            recipient_name=full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
            idempotency_key=f"payment_receipt:{event.order_id}",
        )


async def handle_instructor_application_reviewed(
    event: InstructorApplicationReviewedDomainEvent,
) -> None:
    is_approved = event.is_approved or (event.status.upper() == "APPROVED")
    notif_uc = NotificationUseCase()
    if is_approved:
        title = "Đơn đăng ký Giảng viên đã được phê duyệt"
        content = f"Chúc mừng! Tài khoản của bạn đã được nâng cấp lên vai trò Giảng viên và gán vào {INTERNAL_SYSTEM_ORG_NAME}."
        action_path = "/studio/courses"
    else:
        reason = (
            event.reviewer_notes
            or "Hồ sơ chưa đáp ứng tiêu chuẩn thẩm định năng lực giảng dạy."
        )
        title = "Đơn đăng ký Giảng viên chưa được chấp thuận"
        content = f"Lý do: {reason}"
        action_path = "/become-an-instructor"

    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.SYSTEM,
        title=title,
        content=content,
        action_url=action_path,
    )
    contacts, _ = await _load_users_and_prefs([event.user_id])
    contact = contacts.get(event.user_id)
    if contact:
        email_addr, full_name = contact
        brand = _brand_name()
        rendered = render_notification_email(
            subject=f"[{brand}] {title}",
            heading=title,
            content=content,
            recipient_name=full_name,
            badge_label="Hồ sơ Giảng viên",
            header_subtitle="Thẩm định Năng lực Giảng dạy",
            action_label="Mở Bàn làm việc Giảng viên"
            if is_approved
            else "Xem lại hồ sơ",
            action_url=_public_url(action_path),
            brand_name=brand,
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=email_addr,
            recipient_name=full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
            idempotency_key=(
                f"instructor_app:{event.application_id}"
                if event.application_id
                else None
            ),
        )


async def handle_invitation_sent(event: InvitationSentDomainEvent) -> None:
    inv_type_upper = (event.invitation_type or "").upper()
    is_enterprise_seat = "ENTERPRISE" in inv_type_upper or "SEAT" in inv_type_upper
    role = event.role or ("ENTERPRISE_SEAT" if is_enterprise_seat else "MEMBER")
    target = event.target_name or "không gian làm việc"
    inviter = event.inviter_name or "Quản trị viên"
    accept_path = f"/invitations/{event.raw_token}" if event.raw_token else ""
    type_label, role_label = _format_invitation_labels(event.invitation_type, role)

    if event.invitee_id:
        notif_uc = NotificationUseCase()
        notif_content = (
            f"{inviter} đã gửi lời mời kích hoạt Suất học Doanh nghiệp từ {target}."
            if is_enterprise_seat
            else f"{inviter} đã mời bạn tham gia {target} với vai trò {role_label}."
        )
        await notif_uc.send_notification(
            recipient_id=event.invitee_id,
            category=NotificationCategory.SYSTEM,
            title=f"Lời mời tham gia {target}",
            content=notif_content,
            action_url=accept_path,
            actor_avatar_url=event.actor_avatar_url,
        )

    if event.email and accept_path:
        rendered = render_invitation_email(
            inviter_name=inviter,
            target_name=target,
            role_label=role_label,
            invitation_type_label=type_label,
            personal_message=event.message or "",
            accept_url=_public_url(accept_path),
            expires_days=DEFAULT_INVITATION_EXPIRATION_DAYS,
            brand_name=_brand_name(),
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=event.email,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
        )


async def handle_user_registered(event: UserRegisteredDomainEvent) -> None:
    notif_uc = NotificationUseCase()
    title = "Chào mừng bạn đến với Hệ thống Đào tạo LMS!"
    content = "Tài khoản của bạn đã được đăng ký thành công. Hãy khám phá danh mục khóa học ngay!"
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.SYSTEM,
        title=title,
        content=content,
        action_url="",
    )
    if event.email:
        brand = _brand_name()
        rendered = render_notification_email(
            subject=f"[{brand}] Chào mừng bạn gia nhập {brand}!",
            heading=f"Chào mừng {event.full_name or 'bạn'} đến với {brand}!",
            content=(
                "Tài khoản học tập của bạn đã được khởi tạo thành công.\n"
                "Hãy khám phá kho khóa học chất lượng cao, thực hành Lab tương tác và đồng hành cùng Trợ lý học tập AI."
            ),
            recipient_name=event.full_name,
            badge_label="Tài khoản Mới",
            header_subtitle="Khởi đầu hành trình học tập",
            action_label="Khám phá Khóa học",
            action_url=_public_url("/courses"),
            brand_name=brand,
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=event.email,
            recipient_name=event.full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
            idempotency_key=f"welcome:{event.user_id}",
        )


async def handle_enterprise_seat_assigned(
    event: EnterpriseSeatAssignedDomainEvent,
) -> None:
    notif_uc = NotificationUseCase()
    content = (
        f"Tài khoản của bạn đã được liên kết với suất học đối tác {event.partner_name}."
        if event.partner_name
        else "Tài khoản của bạn đã được kích hoạt suất học doanh nghiệp."
    )
    title = "Kích hoạt Suất học Doanh nghiệp thành công"
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.SYSTEM,
        title=title,
        content=content,
        action_url="/courses",
    )
    contacts, _ = await _load_users_and_prefs([event.user_id])
    contact = contacts.get(event.user_id)
    if contact:
        email_addr, full_name = contact
        brand = _brand_name()
        rendered = render_notification_email(
            subject=f"[{brand}] {title}",
            heading=title,
            content=content,
            recipient_name=full_name,
            badge_label="Enterprise Seat",
            header_subtitle="Đặc quyền Học tập Doanh nghiệp",
            action_label="Vào danh mục khóa học",
            action_url=_public_url("/courses"),
            brand_name=brand,
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=email_addr,
            recipient_name=full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
        )


async def handle_enterprise_seat_revoked(
    event: EnterpriseSeatRevokedDomainEvent,
) -> None:
    if not event.user_id:
        return
    notif_uc = NotificationUseCase()
    title = "Thông báo thu hồi Suất học Doanh nghiệp"
    if event.partner_name and event.seat_key:
        content = f"Suất học Doanh nghiệp thuộc đối tác {event.partner_name} (mã {event.seat_key}) của bạn đã được quản trị viên thu hồi."
    elif event.partner_name:
        content = f"Suất học Doanh nghiệp thuộc đối tác {event.partner_name} của bạn đã được quản trị viên thu hồi."
    else:
        content = "Suất học Doanh nghiệp trên tài khoản của bạn đã được quản trị viên thu hồi."
    action_path = "/billing?tab=redeem"
    await notif_uc.send_notification(
        recipient_id=event.user_id,
        category=NotificationCategory.SYSTEM,
        title=title,
        content=content,
        action_url=action_path,
    )
    contacts, _ = await _load_users_and_prefs([event.user_id])
    contact = contacts.get(event.user_id)
    if contact:
        email_addr, full_name = contact
        brand = _brand_name()
        rendered = render_notification_email(
            subject=f"[{brand}] {title}",
            heading=title,
            content=(
                f"{content}\n\n"
                "Các quyền truy cập khóa học trả phí gắn với suất học này đã chấm dứt. "
                "Toàn bộ tiến độ học tập đã hoàn thành của bạn vẫn được bảo lưu và bạn có thể kích hoạt mã suất học khác hoặc đăng ký gói học cá nhân tại trang Thanh toán."
            ),
            recipient_name=full_name,
            badge_label="Thu hồi Enterprise Seat",
            header_subtitle="Cập nhật quyền lợi Doanh nghiệp",
            action_label="Kiểm tra trạng thái gói học",
            action_url=_public_url(action_path),
            brand_name=brand,
        )
        await EmailOutboxUseCase().enqueue_email(
            recipient_email=email_addr,
            recipient_name=full_name,
            subject=rendered.subject,
            html_body=rendered.html_body,
            text_body=rendered.text_body,
            category=EmailCategory.TRANSACTIONAL,
        )


async def handle_forum_reply_created(event: ForumReplyCreatedDomainEvent) -> None:
    recipient_id = event.thread_author_id
    if not recipient_id or recipient_id == event.author_id:
        return
    action_url = (
        f"/learn/{event.course_id}?itemId={event.item_id}&tab=forum&threadId={event.thread_id}"
        if event.item_id
        else f"/forum?courseId={event.course_id}&threadId={event.thread_id}"
    )
    author_name = event.author_name or "Một thành viên"
    content_snippet = (
        f'"{event.content[:100]}..."'
        if len(event.content) > 100
        else f'"{event.content}"'
    )
    title = f"{author_name} đã phản hồi bài viết của bạn"
    notif_uc = NotificationUseCase()
    await notif_uc.send_notification(
        recipient_id=recipient_id,
        category=NotificationCategory.COMMUNITY,
        title=title,
        content=content_snippet,
        action_url=action_url,
    )
    bucket = int(datetime.now(UTC).timestamp()) // FORUM_EMAIL_BUCKET_SECONDS
    await _enqueue_preference_gated_emails(
        user_ids=[recipient_id],
        category=NotificationCategory.COMMUNITY,
        email_category=EmailCategory.COMMUNITY,
        subject=title,
        heading=title,
        content=f"{author_name} vừa bình luận trong chủ đề thảo luận của bạn:\n\n{content_snippet}",
        badge_label="Diễn đàn Thảo luận",
        header_subtitle="Tương tác Cộng đồng",
        action_label="Xem thảo luận",
        action_path=action_url,
        idempotency_prefix=f"forum_reply:{event.thread_id}:{bucket}",
    )


async def handle_learning_item_revision_reviewed(
    event: LearningItemRevisionReviewedDomainEvent,
) -> None:
    """Notify instructor when their pending learning item update is approved or rejected."""
    if not event.instructor_id:
        return
    try:
        uc = NotificationUseCase()
        if event.approved:
            title = "Cập nhật học liệu đã được phê duyệt"
            message = (
                f"Đề xuất chỉnh sửa học liệu '{event.item_title}' trong khóa học "
                f"'{event.course_title}' đã được phê duyệt và áp dụng trực tiếp."
            )
        else:
            title = "Đề xuất cập nhật học liệu bị từ chối"
            message = (
                f"Đề xuất chỉnh sửa học liệu '{event.item_title}' trong khóa học "
                f"'{event.course_title}' chưa được duyệt. Lý do: {event.rejection_reason}"
            )
        await uc.send_notification(
            recipient_id=event.instructor_id,
            title=title,
            content=message,
            category=NotificationCategory.SYSTEM,
            action_url=f"/studio/courses/{event.course_id}/curriculum",
        )
    except Exception:
        logger.exception(
            "[NOTIFICATION] Failed to notify instructor %s for item revision %s",
            event.instructor_id,
            event.revision_id,
        )


def register_notification_event_handlers() -> None:
    """Register all notification domain event handlers into EventBus."""
    EventBus.subscribe(EmailOtpRequestedDomainEvent, handle_email_otp_requested)
    EventBus.subscribe(QuizSubmittedDomainEvent, handle_quiz_submitted)
    EventBus.subscribe(LabSubmittedDomainEvent, handle_lab_submitted)
    EventBus.subscribe(PeerReviewSubmittedDomainEvent, handle_peer_review_submitted)
    EventBus.subscribe(PeerAssignmentGradedDomainEvent, handle_peer_assignment_graded)
    EventBus.subscribe(
        CourseAnnouncementCreatedDomainEvent, handle_course_announcement_created
    )
    EventBus.subscribe(StudentReminderSentDomainEvent, handle_student_reminder_sent)
    EventBus.subscribe(FinancialAidReviewedDomainEvent, handle_financial_aid_reviewed)
    EventBus.subscribe(CertificateIssuedDomainEvent, handle_certificate_issued)
    EventBus.subscribe(CertificateRevokedDomainEvent, handle_certificate_revoked)
    EventBus.subscribe(PaymentCompletedDomainEvent, handle_payment_completed)
    EventBus.subscribe(
        InstructorApplicationReviewedDomainEvent,
        handle_instructor_application_reviewed,
    )
    EventBus.subscribe(InvitationSentDomainEvent, handle_invitation_sent)
    EventBus.subscribe(UserRegisteredDomainEvent, handle_user_registered)
    EventBus.subscribe(
        EnterpriseSeatAssignedDomainEvent, handle_enterprise_seat_assigned
    )
    EventBus.subscribe(EnterpriseSeatRevokedDomainEvent, handle_enterprise_seat_revoked)
    EventBus.subscribe(ForumReplyCreatedDomainEvent, handle_forum_reply_created)
    EventBus.subscribe(
        LearningItemRevisionReviewedDomainEvent,
        handle_learning_item_revision_reviewed,
    )
    logger.info("[NOTIFICATION] Registered all domain event handlers with EventBus.")
