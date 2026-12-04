"""Unit tests verifying Course TA (USER_ROLE_LEARNER) ReBAC permissions for unified Studio."""

from unittest.mock import AsyncMock, MagicMock

import pytest

from src.modules.assessment.application.peer_review_usecase import PeerReviewUseCase
from src.modules.catalog.application.course_usecase import CourseUseCase
from src.modules.catalog.domain import Course, CourseStatus
from src.shared.auth import CurrentUser


def _make_course(owner_id: str = "inst-1", ta_ids: list[str] | None = None) -> Course:
    return Course(
        id="course-ta-test",
        title="Test TA Course",
        slug="test-ta-course",
        description="Course for TA ReBAC testing",
        partner_name="Test Partner",
        partner_logo_url="",
        owner_id=owner_id,
        ta_ids=ta_ids or [],
        status=CourseStatus.DRAFT,
    )


@pytest.mark.asyncio
async def test_learner_ta_can_access_grading_queue_via_course_rebac() -> None:
    ta_user = CurrentUser(
        id="user-ta-01",
        email="ta@coursera.ai",
        full_name="Course TA",
        role="USER_ROLE_LEARNER",
    )
    course = _make_course(owner_id="inst-1", ta_ids=["user-ta-01"])

    mock_repo = MagicMock()
    mock_repo.course_detail_map = {"course-ta-test": course}
    mock_repo.list_grading_queue_items = AsyncMock(return_value=[])

    uc = PeerReviewUseCase(repository=mock_repo)
    res = await uc.list_grading_queue(course_id="course-ta-test", current_user=ta_user)
    assert res["total_count"] == 0


@pytest.mark.asyncio
async def test_plain_learner_rejected_from_grading_queue() -> None:
    plain_learner = CurrentUser(
        id="user-learner-99",
        email="learner@coursera.ai",
        full_name="Plain Learner",
        role="USER_ROLE_LEARNER",
    )
    course = _make_course(owner_id="inst-1", ta_ids=["user-ta-01"])

    mock_repo = MagicMock()
    mock_repo.course_detail_map = {"course-ta-test": course}
    mock_repo.list_grading_queue_items = AsyncMock(return_value=[])

    uc = PeerReviewUseCase(repository=mock_repo)
    with pytest.raises(PermissionError):
        await uc.list_grading_queue(
            course_id="course-ta-test", current_user=plain_learner
        )


@pytest.mark.asyncio
async def test_course_ta_cannot_delete_or_submit_course_for_launch() -> None:
    ta_user = CurrentUser(
        id="user-ta-01",
        email="ta@coursera.ai",
        full_name="Course TA",
        role="USER_ROLE_LEARNER",
    )
    course = _make_course(owner_id="inst-1", ta_ids=["user-ta-01"])

    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=course)

    uc = CourseUseCase(repo_factory=lambda _s: mock_repo)

    with pytest.raises(PermissionError):
        await uc.delete_course("course-ta-test", current_user=ta_user)

    with pytest.raises(PermissionError):
        await uc.submit_course_for_launch("course-ta-test", current_user=ta_user)

    with pytest.raises(PermissionError):
        await uc.update_course(
            course_id="course-ta-test",
            title="Hacked",
            description="Desc",
            partner_name="Partner",
            partner_logo_url="",
            current_user=ta_user,
        )


@pytest.mark.asyncio
async def test_plain_learner_cannot_create_community_course() -> None:
    plain_learner = CurrentUser(
        id="user-learner-99",
        email="learner@coursera.ai",
        full_name="Plain Learner",
        role="USER_ROLE_LEARNER",
    )
    mock_repo = MagicMock()
    uc = CourseUseCase(repo_factory=lambda _s: mock_repo)

    with pytest.raises(PermissionError):
        await uc.create_course(
            title="Unauthorized",
            slug="unauthorized",
            description="Desc",
            partner_name="Community",
            partner_logo_url="",
            owner_id=plain_learner.id,
            organization_id="partner_community",
            current_user=plain_learner,
        )
