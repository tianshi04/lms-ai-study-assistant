from dataclasses import dataclass, field
from enum import Enum
from typing import Any

from src.shared.domain import ADMIN_PAGE_SIZE_DEFAULT
from src.shared.domain.base import Entity, ValueObject

from .constants import DEFAULT_ESSAY_MAX_ATTEMPTS
from .subtitle_generator import (
    SubtitleTrack,
    SubtitleVerificationStatus,
)


class ItemType(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    VIDEO = "VIDEO"
    READING = "READING"
    PRACTICE_QUIZ = "PRACTICE_QUIZ"
    GRADED_QUIZ = "GRADED_QUIZ"
    AUTO_GRADED_LAB = "AUTO_GRADED_LAB"
    PEER_REVIEW = "PEER_REVIEW"


class CourseStatus(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    DRAFT = "DRAFT"
    PENDING_REVIEW = "PENDING_REVIEW"
    PUBLISHED = "PUBLISHED"
    REJECTED = "REJECTED"


class LearningItemRevisionStatus(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    PENDING_REVIEW = "PENDING_REVIEW"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    CANCELLED = "CANCELLED"


class CourseRole(str, Enum):
    PRIMARY_INSTRUCTOR = "PRIMARY_INSTRUCTOR"
    CO_INSTRUCTOR = "CO_INSTRUCTOR"
    COURSE_TA = "COURSE_TA"


class CourseAuditAction(str, Enum):
    UNSPECIFIED = "COURSE_AUDIT_ACTION_UNSPECIFIED"
    COLLABORATOR_JOINED = "COURSE_AUDIT_ACTION_COLLABORATOR_JOINED"
    COLLABORATOR_ADDED = "COURSE_AUDIT_ACTION_COLLABORATOR_ADDED"
    COLLABORATOR_REMOVED = "COURSE_AUDIT_ACTION_COLLABORATOR_REMOVED"
    ROLE_CHANGED = "COURSE_AUDIT_ACTION_ROLE_CHANGED"


@dataclass
class CourseCollaborator:
    id: str
    course_id: str
    user_id: str
    role: CourseRole
    created_at: str = ""


@dataclass
class CourseAuditLog:
    id: str
    course_id: str
    actor_id: str
    target_user_id: str
    action: CourseAuditAction
    actor_name: str = ""
    target_user_name: str = ""
    details: str = ""
    created_at: str = ""


@dataclass(frozen=True)
class Category(ValueObject):
    id: str
    name: str
    slug: str
    type: str
    created_at: str


@dataclass(frozen=True)
class InteractiveTranscript(ValueObject):
    timestamp_seconds: int
    text: str


@dataclass(frozen=True)
class InVideoQuiz(ValueObject):
    timestamp_seconds: int
    question: str
    options: list[str]
    correct_option_index: int
    explanation: str


class LearningItem(Entity):
    def __init__(
        self,
        id: str,
        title: str,
        type: ItemType,
        estimated_minutes: int = 10,
        video_url: str = "",
        subtitle_tracks: list[SubtitleTrack] | None = None,
        interactive_transcripts: list[InteractiveTranscript] | None = None,
        in_video_quizzes: list[InVideoQuiz] | None = None,
        reading_markdown: str = "",
        order_index: int = 0,
        starter_code: str = "",
        test_cases_json: str = "",
        language: str = "",
        rubric_criteria_json: str = "",
        quiz_matrix_id: str = "",
        essay_grading_mode: str = "PEER_REVIEW",
        required_peer_reviews: int = 3,
        cold_start_hours: int = 48,
        essay_max_attempts: int = DEFAULT_ESSAY_MAX_ATTEMPTS,
    ) -> None:
        super().__init__(id=id)
        self.title = title
        self.type = type
        self.estimated_minutes = estimated_minutes
        self.video_url = video_url
        self.subtitle_tracks = subtitle_tracks or []
        self.interactive_transcripts = interactive_transcripts or []
        self.in_video_quizzes = in_video_quizzes or []
        self.reading_markdown = reading_markdown
        self.order_index = order_index
        self.starter_code = starter_code
        self.test_cases_json = test_cases_json
        self.language = language
        self.rubric_criteria_json = rubric_criteria_json
        self.quiz_matrix_id = quiz_matrix_id
        self.essay_grading_mode = essay_grading_mode
        self.required_peer_reviews = required_peer_reviews
        self.cold_start_hours = cold_start_hours
        self.essay_max_attempts = essay_max_attempts


class Lesson(Entity):
    def __init__(
        self,
        id: str,
        title: str,
        estimated_minutes: int = 30,
        items: list[LearningItem] | None = None,
        order_index: int = 0,
    ) -> None:
        super().__init__(id=id)
        self.title = title
        self.estimated_minutes = estimated_minutes
        self.items = items or []
        self.order_index = order_index


class WeekModule(Entity):
    def __init__(
        self,
        id: str,
        week_number: int,
        title: str,
        summary: str = "",
        lessons: list[Lesson] | None = None,
    ) -> None:
        super().__init__(id=id)
        self.week_number = week_number
        self.title = title
        self.summary = summary
        self.lessons = lessons or []


class CourseReview(Entity):
    def __init__(
        self,
        id: str,
        user_id: str,
        user_name: str,
        course_id: str,
        rating_stars: int,
        comment_text: str = "",
        created_at: str = "",
        is_verified_completer: bool = False,
        helpful_count: int = 0,
        is_helpful_by_me: bool = False,
    ) -> None:
        super().__init__(id=id)
        self.user_id = user_id
        self.user_name = user_name
        self.course_id = course_id
        self.rating_stars = rating_stars
        self.comment_text = comment_text
        self.created_at = created_at
        self.is_verified_completer = is_verified_completer
        self.helpful_count = helpful_count
        self.is_helpful_by_me = is_helpful_by_me


class Course(Entity):
    def __init__(
        self,
        id: str,
        title: str,
        slug: str,
        description: str = "",
        partner_name: str = "DeepLearning.AI",
        partner_logo_url: str = "",
        instructor_names: list[str] | None = None,
        week_modules: list[WeekModule] | None = None,
        average_rating: float = 0.0,
        review_count: int = 0,
        subject: str = "",
        level: str = "",
        owner_id: str = "",
        co_instructor_ids: list[str] | None = None,
        ta_ids: list[str] | None = None,
        financial_aid_enabled: bool = True,
        status: CourseStatus = CourseStatus.DRAFT,
        rejection_reason: str = "",
        organization_id: str = "partner_community",
        price: float = 0.0,
        foundational_course_ids: list[str] | None = None,
        issuer_partner_id: str = "",
    ) -> None:
        super().__init__(id=id)
        self.title = title
        self.slug = slug
        self.description = description
        self.partner_name = partner_name
        self.partner_logo_url = partner_logo_url
        self.instructor_names = instructor_names or []
        self.week_modules = week_modules or []
        self.average_rating = average_rating
        self.review_count = review_count
        self.subject = subject
        self.level = level
        self.owner_id = owner_id
        self.co_instructor_ids = co_instructor_ids or []
        self.ta_ids = ta_ids or []
        self.financial_aid_enabled = financial_aid_enabled
        self.status = status
        self.rejection_reason = rejection_reason
        self.organization_id = organization_id
        self.price = price
        self.foundational_course_ids = foundational_course_ids or []
        self.issuer_partner_id = issuer_partner_id

    def check_pre_submit_checklist(self) -> list[str]:
        """Validates BR_CATALOG_003 pre-submit 4 criteria."""
        errors: list[str] = []
        if not self.owner_id:
            errors.append(
                "Khóa học chưa được gán Giảng viên phụ trách chính (owner_id)."
            )

        # Collect all items across week_modules -> lessons
        items: list[LearningItem] = []
        for week in self.week_modules:
            for lesson in week.lessons:
                items.extend(lesson.items)

        if not items:
            errors.append(
                "Khóa học phải có ít nhất một tuần học và một học liệu trước khi gửi duyệt xuất bản."
            )

        for item in items:
            if item.type == ItemType.VIDEO:
                default_track = next(
                    (t for t in item.subtitle_tracks if t.is_default),
                    item.subtitle_tracks[0] if item.subtitle_tracks else None,
                )
                if not default_track or not default_track.vtt_url:
                    errors.append(f"Bài video '{item.title}' chưa có tệp phụ đề VTT.")
                elif (
                    default_track.verification_status
                    != SubtitleVerificationStatus.VERIFIED
                ):
                    errors.append(
                        f"Bài video '{item.title}' chưa được xác nhận kiểm duyệt phụ đề gốc ({default_track.label})."
                    )
            elif item.type == ItemType.GRADED_QUIZ and not item.quiz_matrix_id:
                errors.append(
                    f"Bài trắc nghiệm tính điểm '{item.title}' chưa chọn Ma trận đề thi."
                )
            elif item.type == ItemType.PEER_REVIEW and not item.rubric_criteria_json:
                errors.append(
                    f"Bài tập chấm chéo '{item.title}' chưa được thiết lập bộ Tiêu chí Rubric."
                )

        return errors

    def submit_for_launch(self) -> None:
        if self.status not in (CourseStatus.DRAFT, CourseStatus.REJECTED):
            raise ValueError(
                "Chỉ khóa học ở trạng thái Nháp (DRAFT) hoặc Bị từ chối (REJECTED) mới được gửi xét duyệt."
            )
        checklist_errors = self.check_pre_submit_checklist()
        if checklist_errors:
            raise ValueError("; ".join(checklist_errors))
        self.status = CourseStatus.PENDING_REVIEW

    def approve(self) -> None:
        if self.status == CourseStatus.PUBLISHED:
            raise ValueError("Khóa học đã được xuất bản trước đó.")
        if self.status not in (CourseStatus.PENDING_REVIEW, CourseStatus.DRAFT):
            raise ValueError(
                "Chỉ khóa học đang chờ duyệt (PENDING_REVIEW) hoặc bản nháp (DRAFT) mới có thể được phê duyệt."
            )
        self.status = CourseStatus.PUBLISHED
        self.rejection_reason = ""

    def reject(self, reason: str) -> None:
        if self.status == CourseStatus.PUBLISHED:
            raise ValueError("Không thể từ chối khóa học đã xuất bản (PUBLISHED).")
        if self.status != CourseStatus.PENDING_REVIEW:
            raise ValueError(
                "Chỉ khóa học đang chờ duyệt (PENDING_REVIEW) mới có thể bị từ chối."
            )
        if not reason.strip():
            raise ValueError("Lý do từ chối không được để trống.")
        self.status = CourseStatus.REJECTED
        self.rejection_reason = reason.strip()

    def can_edit(
        self,
        user: Any,
        allow_read_only_pending: bool = False,
    ) -> bool:
        if not user or not getattr(user, "id", None):
            return False
        if getattr(user, "is_admin", False):
            return True
        if not allow_read_only_pending and self.status == CourseStatus.PENDING_REVIEW:
            return False
        return bool(
            (self.owner_id and user.id == self.owner_id)
            or (self.co_instructor_ids and user.id in self.co_instructor_ids)
            or (getattr(self, "ta_ids", None) and user.id in self.ta_ids)
        )


class Specialization(Entity):
    def __init__(
        self,
        id: str,
        title: str,
        description: str = "",
        partner_name: str = "DeepLearning.AI",
        partner_logo_url: str = "",
        course_ids: list[str] | None = None,
        courses: list[Course] | None = None,
        bundle_price: float = 0.0,
        total_individual_price: float = 0.0,
        discount_percent: int = 0,
        owner_id: str = "",
        organization_id: str = "partner_community",
        issuer_partner_id: str = "",
        slug: str = "",
    ) -> None:
        super().__init__(id=id)
        self.title = title
        self.slug = slug or (id.removeprefix("spec-") if id.startswith("spec-") else id)
        self.description = description
        self.partner_name = partner_name
        self.partner_logo_url = partner_logo_url
        self.course_ids = course_ids or []
        self.courses = courses or []
        self.bundle_price = bundle_price
        self.total_individual_price = total_individual_price
        self.discount_percent = discount_percent
        self.owner_id = owner_id
        self.organization_id = organization_id
        self.issuer_partner_id = issuer_partner_id


class CourseAnnouncement(Entity):
    def __init__(
        self,
        id: str,
        course_id: str,
        author_id: str,
        author_name: str,
        title: str,
        content: str,
        created_at: str = "",
    ) -> None:
        super().__init__(id=id)
        self.course_id = course_id
        self.author_id = author_id
        self.author_name = author_name
        self.title = title
        self.content = content
        self.created_at = created_at


class StudentReminderLog(Entity):
    def __init__(
        self,
        id: str,
        course_id: str,
        sender_id: str,
        sender_name: str,
        title: str,
        content: str,
        recipient_ids: list[str] | None = None,
        recipient_names: list[str] | None = None,
        recipient_count: int = 0,
        created_at: str = "",
    ) -> None:
        super().__init__(id=id)
        self.course_id = course_id
        self.sender_id = sender_id
        self.sender_name = sender_name
        self.title = title
        self.content = content
        self.recipient_ids = list(recipient_ids) if recipient_ids else []
        self.recipient_names = list(recipient_names) if recipient_names else []
        self.recipient_count = recipient_count or len(self.recipient_ids)
        self.created_at = created_at


@dataclass(frozen=True)
class StudentDailyActivity(ValueObject):
    study_date: str
    total_seconds: int = 0
    is_streak_qualified: bool = False


@dataclass(frozen=True)
class EnrolledStudent(ValueObject):
    user_id: str
    user_name: str
    user_email: str
    progress_percent: float
    enrolled_at: str
    enrollment_type: str = "AUDIT"
    total_time_spent_seconds: int = 0
    last_accessed_at: str = ""
    last_accessed_item_title: str = ""
    average_quiz_score: float = 0.0
    quiz_attempts_count: int = 0
    is_in_cooldown: bool = False
    cooldown_until: str = ""
    peer_review_duty_status: str = "NONE"
    completed_items_count: int = 0
    total_course_items: int = 0
    daily_activities: list[StudentDailyActivity] = field(default_factory=list)
    current_streak: int = 0
    longest_streak: int = 0
    is_peer_review_overdue: bool = False
    has_certificate: bool = False
    certificate_id: str = ""
    certificate_issued_at: str = ""


class InstructorAnalytics(Entity):
    def __init__(
        self,
        id: str,
        course_id: str,
        total_enrolled_students: int = 0,
        average_completion_rate: float = 0.0,
        average_rating: float = 0.0,
        review_count: int = 0,
        students: list[EnrolledStudent] | None = None,
        paid_students_count: int = 0,
        audit_students_count: int = 0,
        total_learning_hours: float = 0.0,
        course_average_quiz_score: float = 0.0,
        paid_learning_hours: float = 0.0,
        audit_learning_hours: float = 0.0,
    ) -> None:
        super().__init__(id=id)
        self.course_id = course_id
        self.total_enrolled_students = total_enrolled_students
        self.average_completion_rate = average_completion_rate
        self.average_rating = average_rating
        self.review_count = review_count
        self.students = students or []
        self.paid_students_count = paid_students_count
        self.audit_students_count = audit_students_count
        self.total_learning_hours = total_learning_hours
        self.course_average_quiz_score = course_average_quiz_score
        self.paid_learning_hours = paid_learning_hours
        self.audit_learning_hours = audit_learning_hours


@dataclass
class UserSearchHistory(Entity):
    id: str
    user_id: str
    search_query: str
    filters_json: str
    result_count: int
    created_at: str


@dataclass(frozen=True)
class ActivityDataPoint(ValueObject):
    timestamp: str
    label: str
    active_learners: int
    completed_items: int
    in_progress: int


@dataclass(frozen=True)
class HeatmapCell(ValueObject):
    day: str
    time_slot: str
    count: int
    is_peak: bool


class InstructorActivityTimeline(ValueObject):
    def __init__(
        self,
        timeline: list[ActivityDataPoint] | None = None,
        heatmap: list[HeatmapCell] | None = None,
        total_active_in_period: int = 0,
    ) -> None:
        self.timeline = timeline or []
        self.heatmap = heatmap or []
        self.total_active_in_period = total_active_in_period


@dataclass(frozen=True)
class AdminLowReviewAlert(ValueObject):
    review_id: str
    course_id: str
    course_title: str
    user_name: str
    rating_stars: int
    comment_text: str = ""
    created_at: str = ""


@dataclass(frozen=True)
class AdminCatalogStats(ValueObject):
    total_courses: int = 0
    published_courses: int = 0
    pending_review_courses: int = 0
    draft_courses: int = 0
    rejected_courses: int = 0
    category_count: int = 0
    total_reviews: int = 0
    average_rating: float = 0.0
    rating_distribution: tuple[int, ...] = (0, 0, 0, 0, 0)
    low_reviews: tuple[AdminLowReviewAlert, ...] = ()
    low_review_total: int = 0
    pending_item_revisions: int = 0


@dataclass(frozen=True)
class AdminCatalogTrendPoint(ValueObject):
    """Review volume and mean star rating for one UTC day."""

    date: str
    review_count: int = 0
    average_rating: float = 0.0


@dataclass(frozen=True)
class AdminCourseSummaryRow(ValueObject):
    course_id: str
    title: str
    partner_name: str
    status: CourseStatus
    average_rating: float = 0.0
    review_count: int = 0


@dataclass(frozen=True)
class AdminCourseQualityMetric(ValueObject):
    course_id: str
    title: str
    partner_name: str
    status: CourseStatus
    enrolled_count: int = 0
    completed_count: int = 0
    average_rating: float = 0.0
    review_count: int = 0
    revenue: float = 0.0


@dataclass(frozen=True)
class AdminCourseMetricsPage(ValueObject):
    courses: tuple[AdminCourseQualityMetric, ...] = ()
    total_count: int = 0
    page: int = 1
    page_size: int = ADMIN_PAGE_SIZE_DEFAULT


@dataclass(frozen=True)
class StudentDayItemLog(ValueObject):
    item_id: str
    item_title: str
    item_type: str = ""
    seconds_spent: int = 0


@dataclass(frozen=True)
class StudentCourseDailyLog(ValueObject):
    study_date: str
    total_seconds: int = 0
    is_streak_qualified: bool = False
    items: tuple[StudentDayItemLog, ...] = ()


@dataclass(frozen=True)
class StudentAssessmentSummaryItem(ValueObject):
    item_id: str
    week_number: int
    week_title: str
    item_title: str
    item_type: str
    weight: float = 0.0
    score: float = 0.0
    max_score: float = 100.0
    is_submitted: bool = False
    is_passed: bool = False
    attempts_count: int = 0
    provenance: str = ""
    status_note: str = ""
    submitted_at: str = ""


@dataclass(frozen=True)
class InstructorStudentDossier(ValueObject):
    enrolled_at: str = ""
    furthest_item_title: str = ""
    furthest_week_number: int = 0
    last_accessed_item_title: str = ""
    last_accessed_week_number: int = 0
    final_weighted_grade: float = 0.0
    is_suspicious_fast_pace: bool = False
    assessments: tuple[StudentAssessmentSummaryItem, ...] = ()
    daily_logs: tuple[StudentCourseDailyLog, ...] = ()


@dataclass(frozen=True)
class OrganizationCatalogStats(ValueObject):
    """Organization/Partner-scoped course lifecycle and rating counters."""

    total_courses: int = 0
    published_courses: int = 0
    pending_review_courses: int = 0
    draft_courses: int = 0
    rejected_courses: int = 0
    total_reviews: int = 0
    average_rating: float = 0.0
    pending_item_revisions: int = 0


class LearningItemRevision(Entity):
    """Pending or historical content revision for a LearningItem in a PUBLISHED course."""

    def __init__(
        self,
        id: str,
        course_id: str,
        lesson_id: str,
        item_id: str,
        organization_id: str = "",
        item_type: ItemType = ItemType.UNSPECIFIED,
        status: LearningItemRevisionStatus = LearningItemRevisionStatus.PENDING_REVIEW,
        proposed_title: str = "",
        proposed_estimated_minutes: int = 10,
        proposed_video_url: str = "",
        proposed_subtitle_tracks: list[SubtitleTrack] | None = None,
        proposed_reading_markdown: str = "",
        proposed_starter_code: str = "",
        proposed_in_video_quizzes: list[InVideoQuiz] | None = None,
        current_item: LearningItem | None = None,
        course_title: str = "",
        lesson_title: str = "",
        submitted_by: str = "",
        submitted_by_name: str = "",
        submitted_at: str = "",
        reviewed_by: str = "",
        reviewed_at: str = "",
        rejection_reason: str = "",
    ) -> None:
        super().__init__(id)
        self.course_id = course_id
        self.lesson_id = lesson_id
        self.item_id = item_id
        self.organization_id = organization_id
        self.item_type = item_type
        self.status = status
        self.proposed_title = proposed_title
        self.proposed_estimated_minutes = proposed_estimated_minutes
        self.proposed_video_url = proposed_video_url
        self.proposed_subtitle_tracks = proposed_subtitle_tracks or []
        self.proposed_reading_markdown = proposed_reading_markdown
        self.proposed_starter_code = proposed_starter_code
        self.proposed_in_video_quizzes = proposed_in_video_quizzes or []
        self.current_item = current_item
        self.course_title = course_title
        self.lesson_title = lesson_title
        self.submitted_by = submitted_by
        self.submitted_by_name = submitted_by_name
        self.submitted_at = submitted_at
        self.reviewed_by = reviewed_by
        self.reviewed_at = reviewed_at
        self.rejection_reason = rejection_reason

    def approve(self, reviewer_id: str, reviewed_at: str) -> None:
        if self.status != LearningItemRevisionStatus.PENDING_REVIEW:
            raise ValueError("Chỉ có thể phê duyệt đề xuất đang chờ kiểm duyệt.")
        self.status = LearningItemRevisionStatus.APPROVED
        self.reviewed_by = reviewer_id
        self.reviewed_at = reviewed_at
        self.rejection_reason = ""

    def reject(self, reviewer_id: str, reason: str, reviewed_at: str) -> None:
        if self.status != LearningItemRevisionStatus.PENDING_REVIEW:
            raise ValueError("Chỉ có thể từ chối đề xuất đang chờ kiểm duyệt.")
        clean_reason = (reason or "").strip()
        if not clean_reason:
            raise ValueError("Lý do từ chối không được để trống.")
        self.status = LearningItemRevisionStatus.REJECTED
        self.reviewed_by = reviewer_id
        self.reviewed_at = reviewed_at
        self.rejection_reason = clean_reason

    def cancel(self) -> None:
        if self.status != LearningItemRevisionStatus.PENDING_REVIEW:
            raise ValueError("Chỉ có thể hủy đề xuất đang chờ kiểm duyệt.")
        self.status = LearningItemRevisionStatus.CANCELLED


@dataclass(frozen=True)
class LearningItemRevisionsPage(ValueObject):
    revisions: tuple[LearningItemRevision, ...] = ()
    total_count: int = 0
    page: int = 1
    page_size: int = ADMIN_PAGE_SIZE_DEFAULT
