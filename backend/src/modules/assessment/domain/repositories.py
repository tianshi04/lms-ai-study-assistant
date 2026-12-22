from abc import ABC, abstractmethod
from typing import Any

from src.modules.assessment.domain.constants import (
    ADMIN_ASSESSMENT_ALERT_LIMIT,
    GRADING_LOCK_TIMEOUT_MINUTES,
)
from src.modules.assessment.domain.entities import (
    AdminAssessmentAlert,
    GradeAppeal,
    HonorCodeAgreement,
    LabSubmission,
    PeerAssignmentSubmission,
    PeerReview,
    PeerReviewAssignment,
    PeerReviewReport,
    Question,
    QuestionBank,
    QuizActiveSession,
    QuizCooldown,
    QuizMatrix,
    QuizSubmission,
    QuizSubmissionAnswer,
)


class AssessmentRepositoryInterface(ABC):
    @abstractmethod
    async def save_honor_code(self, agreement: HonorCodeAgreement) -> None:
        pass

    @abstractmethod
    async def get_honor_code(
        self, user_id: str, item_id: str
    ) -> HonorCodeAgreement | None:
        pass

    @abstractmethod
    async def save_quiz_submission(self, submission: QuizSubmission) -> None:
        pass

    @abstractmethod
    async def get_quiz_submissions(
        self, user_id: str, item_id: str
    ) -> list[QuizSubmission]:
        pass

    @abstractmethod
    async def get_quiz_submission_by_id(
        self, submission_id: str
    ) -> QuizSubmission | None:
        pass

    @abstractmethod
    async def save_quiz_submission_answers(
        self, answers: list[QuizSubmissionAnswer]
    ) -> None:
        pass

    @abstractmethod
    async def get_quiz_submission_answers(
        self, submission_id: str
    ) -> list[QuizSubmissionAnswer]:
        pass

    @abstractmethod
    async def get_quiz_submission_answers_for_user_item(
        self, user_id: str, item_id: str
    ) -> list[QuizSubmissionAnswer]:
        pass

    @abstractmethod
    async def get_quiz_cooldown(
        self, user_id: str, item_id: str
    ) -> QuizCooldown | None:
        pass

    @abstractmethod
    async def save_quiz_cooldown(self, cooldown: QuizCooldown) -> None:
        pass

    @abstractmethod
    async def get_quiz_active_session(
        self, user_id: str, item_id: str
    ) -> QuizActiveSession | None:
        pass

    @abstractmethod
    async def save_quiz_active_session(self, session: QuizActiveSession) -> None:
        pass

    @abstractmethod
    async def update_quiz_draft_answers(
        self,
        user_id: str,
        item_id: str,
        session_id: str,
        draft_answers: list[list[int]],
        updated_at: str,
        draft_version: int,
    ) -> tuple[bool, int, str]:
        pass

    @abstractmethod
    async def delete_quiz_active_session(
        self, user_id: str, item_id: str, session_id: str | None = None
    ) -> bool:
        """Return True only for the caller that actually removed the session."""

    @abstractmethod
    async def save_lab_submission(self, submission: LabSubmission) -> None:
        pass

    @abstractmethod
    async def get_lab_submissions(
        self, user_id: str, item_id: str
    ) -> list[LabSubmission]:
        pass

    @abstractmethod
    async def save_peer_submission(self, submission: PeerAssignmentSubmission) -> None:
        pass

    @abstractmethod
    async def get_peer_submission(
        self, submission_id: str
    ) -> PeerAssignmentSubmission | None:
        pass

    @abstractmethod
    async def get_user_peer_submission(
        self, user_id: str, item_id: str
    ) -> PeerAssignmentSubmission | None:
        pass

    @abstractmethod
    async def get_peer_submissions_for_item(
        self, item_id: str, exclude_user_id: str = ""
    ) -> list[PeerAssignmentSubmission]:
        pass

    @abstractmethod
    async def get_learning_item_details(self, item_id: str) -> dict[str, Any] | None:
        pass

    @abstractmethod
    async def count_user_completed_reviews(
        self, item_id: str, reviewer_user_id: str
    ) -> int:
        pass

    @abstractmethod
    async def count_available_pool_submissions(
        self, item_id: str, reviewer_user_id: str
    ) -> int:
        pass

    @abstractmethod
    async def get_eligible_peer_submissions_to_review(
        self, item_id: str, reviewer_user_id: str, limit: int = 3
    ) -> list[PeerAssignmentSubmission]:
        pass

    @abstractmethod
    async def claim_submission_lock(
        self,
        submission_id: str,
        user_id: str,
        timeout_minutes: int = GRADING_LOCK_TIMEOUT_MINUTES,
        allow_extend_own: bool = True,
    ) -> bool:
        """Atomically claims a soft lock on a submission if unlocked, expired, or (when allowed) already held by user."""

    @abstractmethod
    async def claim_staff_grading_lock(
        self,
        submission_id: str,
        staff_user_id: str,
        timeout_minutes: int = GRADING_LOCK_TIMEOUT_MINUTES,
    ) -> bool:
        """Staff claims exclusive lock on a submission with preemption over learner locks."""

    @abstractmethod
    async def cancel_pending_peer_review_assignments_for_submission(
        self, submission_id: str
    ) -> int:
        """Cancels in-flight peer review assignments for a submission."""

    @abstractmethod
    async def renew_submission_lock(
        self,
        submission_id: str,
        user_id: str,
        timeout_minutes: int = GRADING_LOCK_TIMEOUT_MINUTES,
    ) -> bool:
        """Renews an active soft lock held by user."""

    @abstractmethod
    async def release_submission_lock(
        self,
        submission_id: str,
        user_id: str | None = None,
    ) -> bool:
        """Releases the soft lock on a submission."""

    @abstractmethod
    async def save_peer_review(self, review: PeerReview) -> None:
        pass

    @abstractmethod
    async def get_peer_submission_for_update(
        self, submission_id: str
    ) -> PeerAssignmentSubmission | None:
        pass

    @abstractmethod
    async def create_or_get_peer_review_assignment(
        self,
        submission_id: str,
        reviewer_user_id: str,
        item_id: str,
        assigned_at: str,
        expires_at: str,
        submission_attempt_number: int = 1,
    ) -> PeerReviewAssignment:
        pass

    @abstractmethod
    async def get_peer_review_assignment(
        self, assignment_id: str, reviewer_user_id: str
    ) -> PeerReviewAssignment | None:
        pass

    @abstractmethod
    async def save_peer_review_assignment(
        self, assignment: PeerReviewAssignment
    ) -> None:
        pass

    @abstractmethod
    async def get_peer_reviews_by_reviewer(
        self, reviewer_user_id: str, item_id: str
    ) -> list[PeerReview]:
        pass

    @abstractmethod
    async def get_peer_reviews_for_submission(
        self, submission_id: str, attempt_number: int | None = None
    ) -> list[PeerReview]:
        pass

    @abstractmethod
    async def get_peer_review_by_id(self, review_id: str) -> PeerReview | None:
        pass

    @abstractmethod
    async def save_peer_review_report(self, report: PeerReviewReport) -> None:
        pass

    @abstractmethod
    async def get_peer_review_report_by_user_and_review(
        self, reporter_user_id: str, peer_review_id: str
    ) -> PeerReviewReport | None:
        pass

    @abstractmethod
    async def get_pending_peer_review_reports_for_submission(
        self, submission_id: str
    ) -> list[PeerReviewReport]:
        pass

    @abstractmethod
    async def resolve_pending_peer_review_reports_for_submission(
        self, submission_id: str, reviewer_id: str, resolution_notes: str = ""
    ) -> None:
        pass

    @abstractmethod
    async def save_grade_appeal(self, appeal: GradeAppeal) -> None:
        pass

    @abstractmethod
    async def get_grade_appeal(
        self, submission_id: str, attempt_number: int | None = None
    ) -> GradeAppeal | None:
        pass

    @abstractmethod
    async def create_question_bank(
        self, course_id: str, title: str, category: str, description: str
    ) -> QuestionBank:
        pass

    @abstractmethod
    async def list_question_banks(self, course_id: str) -> list[QuestionBank]:
        pass

    async def count_quiz_matrices_by_bank_id(self, bank_id: str) -> int:
        del bank_id
        return 0

    async def get_quiz_matrices_by_bank_id(self, bank_id: str) -> list[QuizMatrix]:
        del bank_id
        return []

    async def get_question_by_id(self, question_id: str) -> Question | None:
        del question_id
        return None

    async def get_question_bank_difficulty_counts(
        self, bank_id: str
    ) -> dict[str, int] | None:
        del bank_id
        return None

    async def delete_question_bank(self, bank_id: str) -> bool:
        del bank_id
        return False

    @abstractmethod
    async def add_question_to_bank(
        self,
        bank_id: str,
        text: str,
        question_type: str,
        difficulty: str,
        explanation: str,
        options_data: list[dict],
        topic: str = "Tổng quan",
    ) -> Question:
        pass

    async def bulk_add_questions_to_bank(
        self,
        bank_id: str,
        questions_data: list[dict[str, Any]],
    ) -> list[Question]:
        created: list[Question] = []
        for item in questions_data:
            q = await self.add_question_to_bank(
                bank_id=bank_id,
                text=str(item.get("text") or ""),
                question_type=str(item.get("question_type") or "SINGLE_CHOICE"),
                difficulty=str(item.get("difficulty") or "EASY"),
                explanation=str(item.get("explanation") or ""),
                options_data=list(item.get("options_data") or []),
                topic=str(item.get("topic") or "Tổng quan"),
            )
            created.append(q)
        return created

    @abstractmethod
    async def delete_question(self, question_id: str) -> bool:
        pass

    @abstractmethod
    async def get_any_questions(self, limit: int = 20) -> list[Question]:
        pass

    @abstractmethod
    async def update_question(
        self,
        question_id: str,
        text: str,
        question_type: str,
        difficulty: str,
        explanation: str,
        options_data: list[dict],
        topic: str = "Tổng quan",
    ) -> Question:
        pass

    @abstractmethod
    async def configure_quiz_matrix(
        self,
        item_id: str,
        bank_id: str,
        time_limit_minutes: int,
        passing_threshold_percent: float,
        easy_count: int,
        medium_count: int,
        hard_count: int,
        shuffle_options: bool,
        max_attempts: int,
        cooldown_hours: int,
    ) -> QuizMatrix:
        pass

    @abstractmethod
    async def get_quiz_matrix(self, item_id: str) -> QuizMatrix | None:
        pass

    @abstractmethod
    async def get_item_type(self, item_id: str) -> str:
        pass

    @abstractmethod
    async def get_questions_by_bank(self, bank_id: str) -> list[Question]:
        pass

    @abstractmethod
    async def get_course_id_by_item_id(self, item_id: str) -> str | None:
        pass

    @abstractmethod
    async def get_course_id_by_bank_id(self, bank_id: str) -> str | None:
        pass

    @abstractmethod
    async def get_course_id_by_question_id(self, question_id: str) -> str | None:
        pass

    @abstractmethod
    async def is_course_staff_for_item(self, item_id: str, user_id: str) -> bool:
        """Verify whether ``user_id`` is owner or collaborator of the course owning ``item_id``."""

    @abstractmethod
    async def get_lab_test_cases_json(self, item_id: str) -> str | None:
        pass

    @abstractmethod
    async def get_item_rubric_criteria_json(self, item_id: str) -> str | None:
        pass

    @abstractmethod
    async def get_item_reading_markdown(self, item_id: str) -> str:
        pass

    async def get_item_grading_context(self, item_id: str) -> tuple[str | None, str]:
        """Fetch rubric_criteria_json and reading_markdown for an item."""
        rubric_json = await self.get_item_rubric_criteria_json(item_id)
        reading_md = await self.get_item_reading_markdown(item_id)
        return rubric_json, reading_md

    async def list_staff_course_ids(
        self, user_id: str, *, is_admin: bool = False
    ) -> list[str]:
        """Return course IDs where the user is owner, collaborator (co-instructor/TA), or all courses for admin."""
        del user_id, is_admin
        return []

    @abstractmethod
    async def list_grading_queue_items(
        self,
        course_id: str = "",
        item_id: str = "",
        course_ids: list[str] | None = None,
        submission_id: str = "",
    ) -> list[dict[str, Any]]:
        """Lists grading queue items for peer assignments across course(s), item, or single submission."""

    @abstractmethod
    async def get_user_display_profiles(
        self, user_ids: list[str]
    ) -> dict[str, dict[str, str]]:
        """Queries user display profile info (full_name, avatar_url) by user IDs."""

    @abstractmethod
    async def get_course_gradebook_data(
        self,
        course_id: str,
        search_query: str = "",
        status_filter: str = "",
        page_size: int = 50,
        page_token: str = "",
        sort_by: str = "",
        sort_order: str = "",
    ) -> dict[str, Any]:
        """Queries course gradebook data including columns, summary, and student rows."""

    @abstractmethod
    async def list_admin_assessment_alerts(
        self, limit: int = ADMIN_ASSESSMENT_ALERT_LIMIT
    ) -> tuple[list[AdminAssessmentAlert], int]:
        """Return ``(recent_alerts_without_user_names, total_unresolved_count)``."""
