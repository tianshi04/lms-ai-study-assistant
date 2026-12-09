"""Unit tests for PUBLISHED course hard locks and LearningItemRevision workflow."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.application import CatalogUseCase
from src.modules.catalog.domain import (
    Course,
    CourseStatus,
    ItemType,
    LearningItem,
    LearningItemRevision,
    LearningItemRevisionStatus,
)
from src.shared.auth import CurrentUser


def _make_published_course(
    owner_id: str = "inst-1", org_id: str = "partner_community"
) -> Course:
    return Course(
        id="course-pub-1",
        title="Khóa học AI Thực chiến",
        slug="khoa-hoc-ai-thuc-chien",
        owner_id=owner_id,
        status=CourseStatus.PUBLISHED,
        organization_id=org_id,
    )


def _make_item(item_type: ItemType = ItemType.PEER_REVIEW) -> LearningItem:
    return LearningItem(
        id="item-1",
        title="Bài tập gốc",
        type=item_type,
        estimated_minutes=30,
        video_url="https://cdn.example.com/v1.mp4",
        vtt_subtitle_url="https://cdn.example.com/v1.vtt",
        reading_markdown="# Nội dung cũ",
        starter_code="print('old')",
        test_cases_json='[{"input":"1","expected":"1"}]',
        language="python",
        rubric_criteria_json='[{"id":"c1","title":"Tiêu chí 1","maxScore":10}]',
        quiz_matrix_id="matrix-1",
        essay_grading_mode="PEER_REVIEW",
        required_peer_reviews=3,
        cold_start_hours=48,
        essay_max_attempts=3,
    )


def test_learning_item_revision_entity_transitions():
    rev = LearningItemRevision(
        id="rev-1",
        course_id="c1",
        lesson_id="l1",
        item_id="item-1",
        status=LearningItemRevisionStatus.PENDING_REVIEW,
    )
    rev.approve("admin-1", "2026-12-09T00:00:00Z")
    assert rev.status == LearningItemRevisionStatus.APPROVED
    assert rev.reviewed_by == "admin-1"
    assert rev.rejection_reason == ""

    with pytest.raises(ValueError, match="đang chờ kiểm duyệt"):
        rev.approve("admin-1", "2026-12-09T00:00:01Z")

    with pytest.raises(ValueError, match="đang chờ kiểm duyệt"):
        rev.cancel()

    rev2 = LearningItemRevision(
        id="rev-2",
        course_id="c1",
        lesson_id="l1",
        item_id="item-1",
        status=LearningItemRevisionStatus.PENDING_REVIEW,
    )
    with pytest.raises(ValueError, match="Lý do từ chối"):
        rev2.reject("admin-1", "   ", "2026-12-09T00:00:00Z")

    rev2.reject("admin-1", "Link video bị lỗi", "2026-12-09T00:00:00Z")
    assert rev2.status == LearningItemRevisionStatus.REJECTED
    assert rev2.rejection_reason == "Link video bị lỗi"

    rev3 = LearningItemRevision(
        id="rev-3",
        course_id="c1",
        lesson_id="l1",
        item_id="item-1",
        status=LearningItemRevisionStatus.PENDING_REVIEW,
    )
    rev3.cancel()
    assert rev3.status == LearningItemRevisionStatus.CANCELLED


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "actor",
    [
        CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR"),
        CurrentUser(id="admin-1", email="admin@test.com", role="ADMIN"),
    ],
)
@patch("src.modules.catalog.application.curriculum_usecase.async_session_scope")
async def test_published_course_blocks_structural_mutations_for_all_roles(
    mock_scope, actor
):
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_published_course())
    uc = CatalogUseCase(repo_factory=lambda _: mock_repo)

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.create_week_module("course-pub-1", "Tuần 2", "", current_user=actor)

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.update_week_module(
            "w1", "course-pub-1", "Tuần 1 mới", "", current_user=actor
        )

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.reorder_week_modules("course-pub-1", ["w1"], current_user=actor)

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.create_lesson("course-pub-1", "w1", "Bài mới", 15, current_user=actor)

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.update_lesson(
            "l1", "course-pub-1", "w1", "Bài sửa", 15, current_user=actor
        )

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.reorder_lessons("course-pub-1", "w1", ["l1"], current_user=actor)

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.create_learning_item(
            "course-pub-1", "l1", "Item mới", ItemType.READING, current_user=actor
        )

    with pytest.raises(PermissionError, match="PUBLISHED"):
        await uc.reorder_learning_items(
            "course-pub-1", "l1", ["i1"], current_user=actor
        )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.curriculum_usecase.async_session_scope")
async def test_published_update_item_blocks_locked_grading_fields(mock_scope):
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    existing = _make_item(ItemType.PEER_REVIEW)
    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_published_course())
    mock_repo.get_learning_item_by_id = AsyncMock(return_value=existing)
    uc = CatalogUseCase(repo_factory=lambda _: mock_repo)
    instructor = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")

    # Changing item type must be blocked
    with pytest.raises(PermissionError, match="cấu hình chấm điểm"):
        await uc.update_learning_item(
            item_id="item-1",
            course_id="course-pub-1",
            lesson_id="l1",
            title=existing.title,
            item_type=2,  # READING instead of PEER_REVIEW
            estimated_minutes=existing.estimated_minutes,
            video_url=existing.video_url,
            reading_markdown=existing.reading_markdown,
            vtt_subtitle_url=existing.vtt_subtitle_url,
            starter_code=existing.starter_code,
            test_cases_json=existing.test_cases_json,
            language=existing.language,
            rubric_criteria_json=existing.rubric_criteria_json,
            quiz_matrix_id=existing.quiz_matrix_id,
            essay_grading_mode=existing.essay_grading_mode,
            required_peer_reviews=existing.required_peer_reviews,
            cold_start_hours=existing.cold_start_hours,
            essay_max_attempts=existing.essay_max_attempts,
            current_user=instructor,
        )

    # Changing rubric_criteria_json must be blocked
    with pytest.raises(PermissionError, match="cấu hình chấm điểm"):
        await uc.update_learning_item(
            item_id="item-1",
            course_id="course-pub-1",
            lesson_id="l1",
            title=existing.title,
            item_type=6,
            estimated_minutes=existing.estimated_minutes,
            video_url=existing.video_url,
            reading_markdown=existing.reading_markdown,
            vtt_subtitle_url=existing.vtt_subtitle_url,
            starter_code=existing.starter_code,
            test_cases_json=existing.test_cases_json,
            language=existing.language,
            rubric_criteria_json='[{"id":"c2","title":"Rubric mới","maxScore":20}]',
            quiz_matrix_id=existing.quiz_matrix_id,
            essay_grading_mode=existing.essay_grading_mode,
            required_peer_reviews=existing.required_peer_reviews,
            cold_start_hours=existing.cold_start_hours,
            essay_max_attempts=existing.essay_max_attempts,
            current_user=instructor,
        )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.curriculum_usecase.async_session_scope")
async def test_published_update_item_creates_pending_revision_for_safe_content(
    mock_scope,
):
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    existing = _make_item(ItemType.PEER_REVIEW)
    expected_rev = LearningItemRevision(
        id="rev-1",
        course_id="course-pub-1",
        lesson_id="l1",
        item_id="item-1",
        proposed_title="Bài tập đã sửa chính tả",
        proposed_reading_markdown="# Nội dung mới",
    )
    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_published_course())
    mock_repo.get_learning_item_by_id = AsyncMock(return_value=existing)
    mock_repo.upsert_pending_item_revision = AsyncMock(return_value=expected_rev)
    mock_repo.update_learning_item = AsyncMock()

    uc = CatalogUseCase(repo_factory=lambda _: mock_repo)
    instructor = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")

    live_item, pending_rev = await uc.update_learning_item(
        item_id="item-1",
        course_id="course-pub-1",
        lesson_id="l1",
        title="Bài tập đã sửa chính tả",
        item_type=6,
        estimated_minutes=35,
        video_url=existing.video_url,
        reading_markdown="# Nội dung mới",
        vtt_subtitle_url=existing.vtt_subtitle_url,
        starter_code="print('new')",
        test_cases_json=existing.test_cases_json,
        language=existing.language,
        rubric_criteria_json=existing.rubric_criteria_json,
        quiz_matrix_id=existing.quiz_matrix_id,
        essay_grading_mode=existing.essay_grading_mode,
        required_peer_reviews=existing.required_peer_reviews,
        cold_start_hours=existing.cold_start_hours,
        essay_max_attempts=existing.essay_max_attempts,
        current_user=instructor,
    )

    assert live_item is existing
    assert pending_rev is expected_rev
    mock_repo.update_learning_item.assert_not_called()
    mock_repo.upsert_pending_item_revision.assert_awaited_once()


@pytest.mark.asyncio
@patch(
    "src.modules.catalog.application.item_revision_usecase.EventBus.publish",
    new_callable=AsyncMock,
)
@patch("src.modules.catalog.application.item_revision_usecase.async_session_scope")
async def test_review_item_revision_approve_and_reject(mock_scope, mock_publish):
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    pending_rev = LearningItemRevision(
        id="rev-1",
        course_id="course-pub-1",
        course_title="Khóa học AI",
        lesson_id="l1",
        item_id="item-1",
        proposed_title="Tiêu đề mới",
        submitted_by="inst-1",
        status=LearningItemRevisionStatus.PENDING_REVIEW,
    )
    mock_repo = MagicMock()
    mock_repo.get_item_revision_by_id = AsyncMock(return_value=pending_rev)
    mock_repo.get_course_detail = AsyncMock(return_value=_make_published_course())
    mock_repo.update_item_revision_status = AsyncMock(
        side_effect=lambda rev, apply_to_live=False: rev
    )

    uc = CatalogUseCase(repo_factory=lambda _: mock_repo)
    admin = CurrentUser(id="admin-1", email="admin@test.com", role="ADMIN")

    updated = await uc.review_learning_item_revision(
        revision_id="rev-1",
        action="APPROVE",
        current_user=admin,
    )
    assert updated.status == LearningItemRevisionStatus.APPROVED
    mock_repo.update_item_revision_status.assert_awaited_once_with(
        pending_rev, apply_to_live=True
    )
    mock_publish.assert_awaited_once()
