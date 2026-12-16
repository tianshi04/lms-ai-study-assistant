from abc import ABC, abstractmethod
from typing import Any

from src.modules.catalog.domain.constants import (
    DEFAULT_COURSE_PAGE_SIZE,
    DEFAULT_RECOMMENDED_COURSES_COUNT,
)
from src.modules.catalog.domain.entities import (
    AdminCatalogStats,
    AdminCatalogTrendPoint,
    AdminCourseSummaryRow,
    Category,
    Course,
    CourseAnnouncement,
    CourseReview,
    CourseStatus,
    InstructorActivityTimeline,
    InstructorAnalytics,
    InstructorStudentDossier,
    ItemType,
    LearningItem,
    LearningItemRevision,
    LearningItemRevisionsPage,
    Lesson,
    OrganizationCatalogStats,
    Specialization,
    StudentReminderLog,
)
from src.modules.catalog.domain.subtitle_generator import SubtitleTrack


class ICatalogRepository(ABC):
    """Abstract Repository Interface for Catalog Domain (DIP)."""

    @abstractmethod
    async def list_courses(
        self,
        page_size: int = DEFAULT_COURSE_PAGE_SIZE,
        page_token: str = "",
        search_query: str = "",
        subject: str = "",
        level: str = "",
        sort_by: str = "",
        status_filter: str | CourseStatus = "",
        organization_id: str | None = None,
    ) -> tuple[list[Course], str]:
        pass

    @abstractmethod
    async def list_instructor_courses(
        self,
        instructor_id: str,
        page_size: int = 50,
        page_token: str = "",
        status_filter: str | CourseStatus | None = None,
    ) -> tuple[list[Course], str]:
        pass

    @abstractmethod
    async def get_course_detail(self, course_id: str) -> Course | None:
        pass

    async def get_course_access_metadata(self, course_id: str) -> Course | None:
        """Fetch lightweight course metadata (ownership, collaborators, status) without curriculum tree."""
        return await self.get_course_detail(course_id)

    @abstractmethod
    async def get_course_recommendations(
        self, course_id: str, target_count: int = DEFAULT_RECOMMENDED_COURSES_COUNT
    ) -> list[tuple[Course, str, float]]:
        pass

    @abstractmethod
    async def get_lesson_detail(self, course_id: str, lesson_id: str) -> Lesson | None:
        pass

    @abstractmethod
    async def get_specialization(
        self, specialization_id: str, published_only: bool = True
    ) -> tuple[Specialization | None, list[Course]]:
        pass

    @abstractmethod
    async def get_specialization_for_course(
        self, course_id: str
    ) -> Specialization | None:
        pass

    @abstractmethod
    async def create_specialization(
        self,
        title: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        course_ids: list[str],
        owner_id: str,
        organization_id: str = "partner_community",
        slug: str = "",
        issuer_partner_id: str = "",
    ) -> Specialization:
        pass

    @abstractmethod
    async def list_instructor_specializations(
        self,
        owner_id: str,
        page_size: int = 50,
        page_token: str = "",
    ) -> tuple[list[Specialization], str]:
        pass

    @abstractmethod
    async def update_specialization(
        self,
        specialization_id: str,
        title: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        course_ids: list[str],
    ) -> Specialization | None:
        pass

    @abstractmethod
    async def delete_specialization(
        self,
        specialization_id: str,
        owner_id: str,
    ) -> bool:
        pass

    async def list_public_specializations(
        self,
        page_size: int = 20,
        page_token: str = "",
        search_query: str = "",
    ) -> tuple[list[Specialization], str]:
        _ = (page_size, page_token, search_query)
        return [], ""

    async def list_specializations_for_course(
        self,
        course_id: str,
        *,
        include_all_orgs: bool = False,
    ) -> list[Specialization]:
        _ = (course_id, include_all_orgs)
        return []

    async def list_organization_specialization_ids(
        self, organization_id: str
    ) -> list[str]:
        _ = organization_id
        return []

    @abstractmethod
    async def create_course(
        self,
        title: str,
        slug: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        subject: str = "",
        level: str = "",
        owner_id: str = "",
        co_instructor_ids: list[str] | None = None,
        financial_aid_enabled: bool = True,
        organization_id: str = "partner_community",
        issuer_partner_id: str = "",
    ) -> Course:
        pass

    @abstractmethod
    async def update_course(
        self,
        course_id: str,
        title: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        subject: str = "",
        level: str = "",
        financial_aid_enabled: bool = True,
    ) -> Course | None:
        pass

    @abstractmethod
    async def update_course_status(
        self, course_id: str, status: CourseStatus, rejection_reason: str = ""
    ) -> Course | None:
        pass

    @abstractmethod
    async def create_week_module(
        self,
        course_id: str,
        title: str,
        summary: str,
    ):
        pass

    @abstractmethod
    async def create_lesson(
        self,
        course_id: str,
        week_module_id: str,
        title: str,
        estimated_minutes: int,
    ):
        pass

    @abstractmethod
    async def submit_course_review(
        self,
        user_id: str,
        user_name: str,
        course_id: str,
        rating_stars: int,
        comment_text: str,
        is_verified_completer: bool,
    ) -> CourseReview:
        pass

    @abstractmethod
    async def list_course_reviews(
        self,
        course_id: str,
        page_size: int = 10,
        page_token: str = "",
        current_user_id: str | None = None,
    ) -> tuple[list[CourseReview], float, int, str]:
        pass

    @abstractmethod
    async def get_review_by_id(self, review_id: str) -> CourseReview | None:
        pass

    @abstractmethod
    async def toggle_course_review_helpful(
        self, user_id: str, review_id: str
    ) -> tuple[bool, int]:
        pass

    @abstractmethod
    async def get_course_rating_stats(self, course_id: str) -> tuple[float, int]:
        pass

    @abstractmethod
    async def get_course_id_by_slug_or_id(self, course_id_or_slug: str) -> str:
        pass

    @abstractmethod
    async def list_categories(self, type_filter: str = "") -> list[Category]:
        pass

    @abstractmethod
    async def create_category(self, name: str, category_type: str) -> Category:
        pass

    @abstractmethod
    async def delete_category(self, category_id: str) -> bool:
        pass

    @abstractmethod
    async def delete_course(self, course_id: str) -> bool: ...

    @abstractmethod
    async def update_week_module(
        self, module_id: str, course_id: str, title: str, summary: str
    ):
        pass

    @abstractmethod
    async def delete_week_module(self, module_id: str, course_id: str) -> bool:
        pass

    @abstractmethod
    async def update_lesson(
        self,
        lesson_id: str,
        course_id: str,
        week_module_id: str,
        title: str,
        estimated_minutes: int,
    ):
        pass

    @abstractmethod
    async def delete_lesson(self, lesson_id: str, course_id: str) -> bool:
        pass

    @abstractmethod
    async def create_learning_item(
        self,
        course_id: str,
        lesson_id: str,
        title: str,
        item_type: int | ItemType | str,
        estimated_minutes: int,
        video_url: str,
        reading_markdown: str,
        subtitle_tracks: list[SubtitleTrack] | None = None,
        in_video_quizzes: list | None = None,
        starter_code: str = "",
        test_cases_json: str = "",
        language: str = "",
        rubric_criteria_json: str = "",
        quiz_matrix_id: str = "",
        essay_grading_mode: str = "PEER_REVIEW",
        required_peer_reviews: int = 3,
        cold_start_hours: int = 48,
        essay_max_attempts: int = 3,
    ):
        pass

    @abstractmethod
    async def update_learning_item(
        self,
        item_id: str,
        course_id: str,
        lesson_id: str,
        title: str,
        item_type: int,
        estimated_minutes: int,
        video_url: str,
        reading_markdown: str,
        subtitle_tracks: list[SubtitleTrack] | None = None,
        in_video_quizzes: list | None = None,
        starter_code: str = "",
        test_cases_json: str = "",
        language: str = "",
        rubric_criteria_json: str = "",
        quiz_matrix_id: str = "",
        essay_grading_mode: str | None = None,
        required_peer_reviews: int | None = None,
        cold_start_hours: int | None = None,
        essay_max_attempts: int | None = None,
    ):
        pass

    @abstractmethod
    async def delete_learning_item(self, item_id: str, course_id: str) -> bool:
        pass

    @abstractmethod
    async def create_course_announcement(
        self, course_id: str, author_id: str, author_name: str, title: str, content: str
    ) -> CourseAnnouncement:
        pass

    @abstractmethod
    async def list_course_announcements(
        self, course_id: str
    ) -> list[CourseAnnouncement]:
        pass

    @abstractmethod
    async def create_student_reminder_log(
        self,
        course_id: str,
        sender_id: str,
        sender_name: str,
        title: str,
        content: str,
        recipient_ids: list[str],
    ) -> StudentReminderLog:
        pass

    @abstractmethod
    async def list_student_reminder_logs(
        self, course_id: str
    ) -> list[StudentReminderLog]:
        pass

    @abstractmethod
    async def get_instructor_activity_timeline(
        self,
        course_ids: list[str],
        date_range: str,
        start_date: str = "",
        end_date: str = "",
        learner_filter: str = "all",
    ) -> InstructorActivityTimeline:
        pass

    @abstractmethod
    async def get_instructor_analytics(self, course_id: str) -> InstructorAnalytics:
        pass

    @abstractmethod
    async def get_instructor_student_dossier(
        self, course_id: str, student_id: str
    ) -> InstructorStudentDossier:
        pass

    @abstractmethod
    async def reorder_week_modules(
        self, course_id: str, ordered_week_module_ids: list[str]
    ) -> bool:
        pass

    @abstractmethod
    async def reorder_lessons(
        self, course_id: str, week_module_id: str, ordered_lesson_ids: list[str]
    ) -> bool:
        pass

    @abstractmethod
    async def reorder_learning_items(
        self, course_id: str, lesson_id: str, ordered_item_ids: list[str]
    ) -> bool:
        pass

    @abstractmethod
    async def add_course_collaborator(
        self, course_id: str, user_id: str, role: str = "co_instructor"
    ) -> bool:
        pass

    @abstractmethod
    async def remove_course_collaborator(self, course_id: str, user_id: str) -> bool:
        pass

    @abstractmethod
    async def list_course_collaborators_with_details(
        self, course_id: str
    ) -> list[dict]:
        pass

    @abstractmethod
    async def create_audit_log(
        self,
        course_id: str,
        actor_id: str,
        target_user_id: str,
        action: str,
        details: str = "",
    ) -> Any:
        pass

    @abstractmethod
    async def list_audit_logs(self, course_id: str, limit: int = 100) -> list[dict]:
        pass

    @abstractmethod
    async def get_enrolled_user_ids(self, course_ids: list[str]) -> list[str]:
        pass

    @abstractmethod
    async def clear_course_outline(self, course_id: str) -> bool:
        pass

    @abstractmethod
    async def get_quiz_questions_for_export(self, quiz_matrix_id: str) -> list[dict]:
        pass

    @abstractmethod
    async def record_search_query(
        self,
        user_id: str,
        query: str,
        filters_json: str = "",
        result_count: int = 0,
    ) -> bool:
        pass

    @abstractmethod
    async def list_scoped_course_ids(self) -> list[str]:
        pass

    @abstractmethod
    async def get_admin_catalog_stats(self) -> AdminCatalogStats:
        pass

    @abstractmethod
    async def get_admin_review_trend(
        self, window: list[str]
    ) -> list[AdminCatalogTrendPoint]:
        """Daily review count and mean rating for scoped courses, zero-filled per ``window`` date."""

    @abstractmethod
    async def list_admin_course_summaries(
        self,
        search_query: str = "",
        status: CourseStatus | None = None,
    ) -> list[AdminCourseSummaryRow]:
        pass

    @abstractmethod
    async def acknowledge_low_review(self, review_id: str, admin_id: str) -> bool:
        pass

    @abstractmethod
    async def resolve_course_video_item(
        self, course_id_or_slug: str, item_id: str
    ) -> tuple[str, bool] | None:
        """Resolve (course_id, is_video_item) if item belongs to course, else None."""

    @abstractmethod
    async def list_organization_course_ids(self, organization_id: str) -> list[str]:
        """Return course IDs where organization_id or issuer_partner_id matches."""

    @abstractmethod
    async def get_organization_catalog_stats(
        self, organization_id: str
    ) -> OrganizationCatalogStats:
        """Aggregate course status and review counters for an Organization/Partner."""

    @abstractmethod
    async def list_organization_course_summaries(
        self,
        organization_id: str,
        search_query: str = "",
        status: CourseStatus | None = None,
    ) -> list[AdminCourseSummaryRow]:
        """List summary rows for courses belonging to or issued by an Organization/Partner."""

    @abstractmethod
    async def get_learning_item_by_id(
        self, item_id: str, course_id: str
    ) -> LearningItem | None:
        """Return a single LearningItem belonging to course_id, or None."""

    @abstractmethod
    async def upsert_pending_item_revision(
        self,
        course_id: str,
        lesson_id: str,
        item_id: str,
        organization_id: str,
        proposed_payload: dict[str, Any],
        previous_snapshot: dict[str, Any],
        submitted_by: str,
    ) -> LearningItemRevision:
        """Create or update the single active PENDING_REVIEW revision for item_id."""

    @abstractmethod
    async def get_item_revision_by_id(
        self, revision_id: str
    ) -> LearningItemRevision | None:
        """Fetch a LearningItemRevision by ID including current live item context."""

    @abstractmethod
    async def list_course_item_revisions(
        self, course_id: str
    ) -> list[LearningItemRevision]:
        """List all item revision history records for a course (for Studio display)."""

    @abstractmethod
    async def list_pending_item_revisions(
        self,
        organization_id: str = "",
        page: int = 1,
        page_size: int = 20,
    ) -> LearningItemRevisionsPage:
        """List PENDING_REVIEW item revisions for Admin/Org review queue."""

    @abstractmethod
    async def update_item_revision_status(
        self,
        revision: LearningItemRevision,
        apply_to_live: bool = False,
    ) -> LearningItemRevision:
        """Persist revision status transition; optionally apply proposed payload to live item atomically."""
