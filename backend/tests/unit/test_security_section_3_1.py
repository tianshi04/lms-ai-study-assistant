"""Regression & security tests for Section 3.1 (Quiz Integrity, Peer Review & Appeals)."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.assessment.application.grade_appeal_usecase import GradeAppealUseCase
from src.modules.assessment.application.peer_review_usecase import PeerReviewUseCase
from src.modules.assessment.application.quiz_usecase import QuizUseCase
from src.modules.assessment.domain import (
    PEER_SUBMISSION_STATUS_PENDING_STAFF_REVIEW,
    PEER_SUBMISSION_STATUS_PUBLISHED,
    GradeAppeal,
    PeerAssignmentSubmission,
    PeerReview,
    PeerReviewAssignment,
    QuizActiveSession,
    QuizCooldown,
    RubricCriteria,
)
from src.modules.assessment.domain.constants import MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN
from src.modules.catalog.domain import Course, CourseStatus
from src.shared.auth import CurrentUserContext


def test_quiz_cooldown_resets_attempt_counter_after_expiration():
    now = datetime(2026, 12, 9, 10, 0, tzinfo=UTC)
    cd = QuizCooldown(user_id="u1", item_id="q1")

    # 3 consecutive failures trigger 8-hour cooldown
    cd.record_failure(now, cooldown_hours=8, max_attempts=3)
    cd.record_failure(now + timedelta(minutes=1), cooldown_hours=8, max_attempts=3)
    cd.record_failure(now + timedelta(minutes=2), cooldown_hours=8, max_attempts=3)
    assert cd.failed_attempts_count == 3
    assert cd.is_in_cooldown(now + timedelta(hours=1)) is True

    # After 9 hours (cooldown expired), effective_failed_attempts is immediately 0 for UI display
    after_cd = now + timedelta(hours=9)
    assert cd.is_in_cooldown(after_cd) is False
    assert cd.effective_failed_attempts(after_cd) == 0
    cd.record_failure(after_cd, cooldown_hours=8, max_attempts=3)
    assert cd.failed_attempts_count == 1
    assert cd.cooldown_until is None
    assert cd.is_in_cooldown(after_cd + timedelta(minutes=1)) is False


@pytest.mark.asyncio
async def test_quiz_never_falls_back_to_other_courses_questions():
    mock_repo = AsyncMock()
    mock_repo.get_quiz_matrix.return_value = None
    mock_repo.get_questions_by_bank.return_value = []
    mock_repo.get_any_questions.return_value = [MagicMock(id="foreign_q")]

    uc = QuizUseCase(repository=mock_repo)
    questions = await uc.generate_quiz_session_questions(
        mock_repo, "item_empty", seed=1
    )
    assert questions == []
    mock_repo.get_any_questions.assert_not_awaited()


@pytest.mark.asyncio
async def test_graded_quiz_cannot_reroll_questions_on_last_attempt():
    now = datetime.now(UTC)
    existing_session = QuizActiveSession(
        user_id="u1",
        item_id="graded_q_1",
        session_id="qsess-existing",
        session_seed=42,
        questions_json=[{"id": "q1", "text": "2+2?", "options": []}],
        started_at=now.isoformat(),
        expires_at=(now + timedelta(minutes=15)).isoformat(),
        draft_answers=[[]],
        draft_updated_at="",
        draft_version=0,
    )

    mock_repo = AsyncMock()
    mock_repo.get_item_type.return_value = "GRADED_QUIZ"
    mock_repo.get_quiz_matrix.return_value = None
    mock_repo.get_quiz_active_session.return_value = existing_session
    mock_repo.get_quiz_submissions.return_value = []
    mock_repo.get_quiz_cooldown.return_value = QuizCooldown(
        user_id="u1",
        item_id="graded_q_1",
        failed_attempts_count=MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN - 1,
    )

    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    uc = QuizUseCase(repository=mock_repo)
    with (
        patch(
            "src.modules.assessment.application.quiz_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_ensure_not_course_staff_for_item", new_callable=AsyncMock),
        patch.object(uc, "_verify_paid_quiz_access", new_callable=AsyncMock),
        pytest.raises(ValueError, match="cuối cùng"),
    ):
        await uc.start_graded_quiz_session(
            user_id="u1",
            item_id="graded_q_1",
            force_new=True,
        )

    mock_repo.save_quiz_active_session.assert_not_awaited()
    mock_repo.delete_quiz_active_session.assert_not_awaited()


@pytest.mark.asyncio
async def test_staff_grading_derives_ta_role_server_side_and_blocks_instructor_override():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    now_iso = datetime.now(UTC).isoformat()
    sub = PeerAssignmentSubmission(
        id="sub_1",
        user_id="learner_1",
        item_id="essay_1",
        submission_url="",
        text_content="A" * 100,
        created_at=now_iso,
        status=PEER_SUBMISSION_STATUS_PUBLISHED,
        final_score=85.0,
        grade_source="INSTRUCTOR",
        graded_by_staff=True,
        graded_by_user_id="inst_owner",
        grader_role="INSTRUCTOR",
    )

    mock_repo = AsyncMock()
    mock_repo.get_peer_submission.return_value = sub
    mock_repo.get_course_id_by_item_id.return_value = "course_1"
    mock_repo.get_item_quiz_metadata.return_value = {
        "rubric_criteria_json": '[{"criteria_id":"c1","title":"Clarity","max_score":10}]'
    }

    course = Course(
        id="course_1",
        title="Course 1",
        slug="course-1",
        owner_id="inst_owner",
        ta_ids=["ta_user"],
        status=CourseStatus.PUBLISHED,
    )
    mock_cat_repo = AsyncMock()
    mock_cat_repo.get_course_detail.return_value = course

    ta_user = CurrentUserContext(id="ta_user", role="USER_ROLE_INSTRUCTOR")
    uc = PeerReviewUseCase(
        repository=mock_repo,
        catalog_repo_factory=lambda _s: mock_cat_repo,
    )

    with (
        patch(
            "src.modules.assessment.application.peer_review_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_verify_course_staff", new_callable=AsyncMock),
        pytest.raises(PermissionError, match="Trợ giảng không thể chấm đè"),
    ):
        # TA maliciously sends provenance="INSTRUCTOR" trying to spoof Instructor
        await uc.submit_staff_grading(
            submission_id="sub_1",
            staff_user_id="ta_user",
            graded_criteria=[
                RubricCriteria(
                    criteria_id="c1",
                    title="Clarity",
                    max_score=10.0,
                    score_given=5.0,
                    feedback="Spoof attempt feedback",
                )
            ],
            total_score=50.0,
            feedback="Trying to override instructor",
            provenance="INSTRUCTOR",
            current_user=ta_user,
        )


@pytest.mark.asyncio
async def test_peer_review_holds_publication_when_outliers_prevent_consensus():
    now = datetime.now(UTC)
    sub = PeerAssignmentSubmission(
        id="sub_out_1",
        user_id="author_1",
        item_id="essay_1",
        submission_url="",
        text_content="Detailed essay " * 20,
        created_at=now.isoformat(),
        status="SUBMITTED",
        attempt_number=1,
        locked_by_user_id="rev_2",
        locked_at=now.isoformat(),
        lock_expires_at=(now + timedelta(minutes=20)).isoformat(),
    )
    assignment = PeerReviewAssignment(
        id="asgn_2",
        submission_id="sub_out_1",
        reviewer_user_id="rev_2",
        item_id="essay_1",
        status="ASSIGNED",
        assigned_at=now.isoformat(),
        expires_at=(now + timedelta(minutes=20)).isoformat(),
    )
    # Existing review #1 gave 100%, new review #2 gives 20% -> >30% gap -> both flagged outlier
    rev1 = PeerReview(
        id="rev_old_1",
        submission_id="sub_out_1",
        reviewer_user_id="rev_1",
        item_id="essay_1",
        rubric_criteria=[],
        total_score=100.0,
        is_outlier=False,
        created_at=now.isoformat(),
        submission_attempt_number=1,
    )
    saved_reviews: list[PeerReview] = [rev1]

    async def _save_review(r: PeerReview) -> None:
        for i, old in enumerate(saved_reviews):
            if old.id == r.id:
                saved_reviews[i] = r
                return
        saved_reviews.append(r)

    mock_repo = AsyncMock()
    mock_repo.get_peer_review_assignment.return_value = assignment
    mock_repo.get_peer_submission.return_value = sub
    mock_repo.get_peer_submission_for_update.return_value = sub
    mock_repo.get_learning_item_details.return_value = {
        "required_peer_reviews": 2,
        "cold_start_hours": 48,
        "essay_grading_mode": "PEER_REVIEW",
        "rubric_criteria_json": '[{"criteria_id":"c1","title":"Quality","max_score":10}]',
    }
    mock_repo.get_course_id_by_item_id.return_value = "course_1"
    mock_repo.get_peer_reviews_for_submission.side_effect = (
        lambda _sid, attempt_number=None: list(saved_reviews)
    )
    mock_repo.release_submission_lock.return_value = True
    mock_repo.save_peer_review.side_effect = _save_review
    mock_repo.count_user_completed_reviews.return_value = 1
    mock_repo.count_available_pool_submissions.return_value = 1
    mock_repo.get_user_peer_submission.return_value = PeerAssignmentSubmission(
        id="sub_rev2",
        user_id="rev_2",
        item_id="essay_1",
        submission_url="",
        text_content="Reviewer 2 essay " * 10,
        created_at=now.isoformat(),
    )

    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    uc = PeerReviewUseCase(repository=mock_repo)
    with (
        patch(
            "src.modules.assessment.application.peer_review_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_verify_learner_item_access", new_callable=AsyncMock),
        patch(
            "src.modules.assessment.application.peer_review_usecase.EventBus.publish",
            new_callable=AsyncMock,
        ),
    ):
        ok, _msg = await uc.submit_peer_review_grade(
            review_id="asgn_2",
            reviewer_user_id="rev_2",
            graded_criteria=[
                RubricCriteria(
                    criteria_id="c1",
                    title="Quality",
                    max_score=10.0,
                    score_given=2.0,
                )
            ],
            feedback="Very low score review comment with detailed explanation.",
        )

    assert ok is True
    assert sub.status == PEER_SUBMISSION_STATUS_PENDING_STAFF_REVIEW
    assert sub.final_score is None

    # Resubmission must be blocked while held in PENDING_STAFF_REVIEW due to outlier
    with pytest.raises(ValueError, match="đang chờ Giảng viên/Trợ giảng thẩm định"):
        sub.prepare_resubmission(
            submission_url="",
            text_content="Trying to escape outlier review",
            now=now + timedelta(minutes=35),
            essay_mode="PEER_REVIEW",
        )


@pytest.mark.asyncio
async def test_report_peer_review_transitions_submission_to_pending_staff_review():
    now_iso = datetime.now(UTC).isoformat()
    sub = PeerAssignmentSubmission(
        id="sub_rep_1",
        user_id="author_1",
        item_id="essay_1",
        submission_url="",
        text_content="Essay " * 20,
        created_at=now_iso,
        status=PEER_SUBMISSION_STATUS_PUBLISHED,
        final_score=60.0,
        attempt_number=1,
    )
    rev = PeerReview(
        id="rev_bad_1",
        submission_id="sub_rep_1",
        reviewer_user_id="rev_x",
        item_id="essay_1",
        rubric_criteria=[],
        total_score=60.0,
        submission_attempt_number=1,
    )
    mock_repo = AsyncMock()
    mock_repo.get_peer_review_by_id.return_value = rev
    mock_repo.get_peer_submission.return_value = sub
    mock_repo.get_peer_review_report_by_user_and_review.return_value = None

    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    uc = PeerReviewUseCase(repository=mock_repo)
    with (
        patch(
            "src.modules.assessment.application.peer_review_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_verify_learner_item_access", new_callable=AsyncMock),
    ):
        ok, msg = await uc.report_peer_review("author_1", "rev_bad_1", "Spam review")

    assert ok is True
    assert "PENDING_STAFF_REVIEW" in msg
    assert sub.status == PEER_SUBMISSION_STATUS_PENDING_STAFF_REVIEW
    mock_repo.save_peer_submission.assert_awaited_once_with(sub)
    mock_repo.release_submission_lock.assert_awaited_once_with("sub_rep_1")
    mock_repo.cancel_pending_peer_review_assignments_for_submission.assert_awaited_once_with(
        "sub_rep_1"
    )


@pytest.mark.asyncio
async def test_grade_appeal_allows_new_appeal_on_resubmitted_attempt():
    now_iso = datetime.now(UTC).isoformat()
    sub_attempt_2 = PeerAssignmentSubmission(
        id="sub_resub_1",
        user_id="learner_1",
        item_id="essay_1",
        submission_url="",
        text_content="Improved essay " * 20,
        created_at=now_iso,
        status=PEER_SUBMISSION_STATUS_PUBLISHED,
        final_score=70.0,
        published_at=now_iso,
        attempt_number=2,
    )

    appeals_by_attempt: dict[int, GradeAppeal] = {
        1: GradeAppeal(
            id="appeal_1",
            user_id="learner_1",
            submission_id="sub_resub_1",
            appeal_reason="Old attempt 1 appeal",
            status="RESOLVED",
            attempt_number=1,
        )
    }

    async def _get_appeal(_sid: str, attempt_number: int | None = None):
        if attempt_number is not None:
            return appeals_by_attempt.get(attempt_number)
        return appeals_by_attempt.get(max(appeals_by_attempt))

    async def _save_appeal(a: GradeAppeal) -> None:
        appeals_by_attempt[a.attempt_number] = a

    mock_repo = AsyncMock()
    mock_repo.get_peer_submission.return_value = sub_attempt_2
    mock_repo.get_grade_appeal.side_effect = _get_appeal
    mock_repo.save_grade_appeal.side_effect = _save_appeal

    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    uc = GradeAppealUseCase(repository=mock_repo)
    with (
        patch(
            "src.modules.assessment.application.grade_appeal_usecase.async_session_scope",
            mock_scope,
        ),
        patch.object(uc, "_verify_learner_item_access", new_callable=AsyncMock),
    ):
        # Attempt 2 can submit a new appeal even though attempt 1 had one
        ok, status = await uc.submit_grade_appeal(
            user_id="learner_1",
            submission_id="sub_resub_1",
            appeal_reason="Attempt 2 grading seems unfair",
        )
        assert ok is True
        assert status == "PENDING"
        assert 2 in appeals_by_attempt

        # Second appeal on the SAME attempt 2 must still be blocked
        with pytest.raises(
            ValueError, match="Mỗi lần nộp chỉ được khiếu nại tối đa 1 lần"
        ):
            await uc.submit_grade_appeal(
                user_id="learner_1",
                submission_id="sub_resub_1",
                appeal_reason="Duplicate appeal on attempt 2",
            )
