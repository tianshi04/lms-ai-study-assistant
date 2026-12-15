from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.domain import CourseStatus, ItemType
from src.modules.catalog.infrastructure.models import (
    CourseModel,
    InteractiveTranscriptModel,
    InVideoQuizModel,
    LearningItemModel,
    LessonModel,
    SpecializationModel,
    WeekModuleModel,
)
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository


@pytest.fixture
def mock_session():
    session = AsyncMock()
    session.add = MagicMock()
    return session


@pytest.fixture
def repo(mock_session):
    return SQLAlchemyCatalogRepository(session=mock_session)


@pytest.fixture
def sample_course_model():
    course = CourseModel(
        id="c1",
        title="Course 1",
        slug="c-1",
        description="Desc",
        partner_name="Partner",
        partner_logo_url="URL",
    )

    transcript = InteractiveTranscriptModel(
        id=1, timestamp_seconds=10, text="Hello", item_id="i1"
    )

    quiz = InVideoQuizModel(
        id=1,
        timestamp_seconds=20,
        question="Q?",
        options=["A", "B"],
        correct_option_index=0,
        explanation="Exp",
        item_id="i1",
    )

    item = LearningItemModel(
        id="i1",
        title="Item 1",
        type="video",
        estimated_minutes=5,
        video_url="v_url",
        reading_markdown="md",
        interactive_transcripts=[transcript],
        in_video_quizzes=[quiz],
        lesson_id="l1",
    )

    lesson = LessonModel(
        id="l1",
        title="Lesson 1",
        estimated_minutes=10,
        items=[item],
        week_module_id="w1",
    )

    week = WeekModuleModel(
        id="w1",
        week_number=1,
        title="Week 1",
        summary="Sum",
        lessons=[lesson],
        course_id="c1",
    )

    course.week_modules = [week]
    return course


@pytest.mark.asyncio
async def test_list_courses(repo, mock_session, sample_course_model):
    mock_result = MagicMock()
    mock_scalars = MagicMock()
    mock_scalars.all.return_value = [sample_course_model]
    mock_result.scalars.return_value = mock_scalars
    mock_session.execute.return_value = mock_result

    courses, _token = await repo.list_courses()

    mock_session.execute.assert_awaited_once()
    assert len(courses) == 1
    c = courses[0]
    assert c.id == "c1"
    assert c.title == "Course 1"
    assert len(c.week_modules) == 1
    assert (
        c.week_modules[0].lessons[0].items[0].interactive_transcripts[0].text == "Hello"
    )


@pytest.mark.asyncio
async def test_get_course_detail(repo, mock_session, sample_course_model):
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = sample_course_model
    mock_session.execute.return_value = mock_result

    course = await repo.get_course_detail("c1")

    mock_session.execute.assert_awaited_once()
    assert course is not None
    assert course.id == "c1"


@pytest.mark.asyncio
async def test_get_course_detail_not_found(repo, mock_session):
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = None
    mock_session.execute.return_value = mock_result

    course = await repo.get_course_detail("c1")

    mock_session.execute.assert_awaited_once()
    assert course is None


@pytest.mark.asyncio
async def test_get_lesson_detail(repo, mock_session, sample_course_model):
    sample_lesson_model = sample_course_model.week_modules[0].lessons[0]
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = sample_lesson_model
    mock_session.execute.return_value = mock_result

    lesson = await repo.get_lesson_detail("c1", "l1")

    assert lesson is not None
    assert lesson.id == "l1"
    assert lesson.title == "Lesson 1"


@pytest.mark.asyncio
async def test_get_lesson_detail_course_not_found(repo, mock_session):
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = None
    mock_session.execute.return_value = mock_result

    lesson = await repo.get_lesson_detail("c1", "l1")

    assert lesson is None


@pytest.mark.asyncio
async def test_get_lesson_detail_lesson_not_found(repo, mock_session):
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = None
    mock_session.execute.return_value = mock_result

    lesson = await repo.get_lesson_detail("c1", "nonexistent")

    assert lesson is None


@pytest.mark.asyncio
async def test_get_specialization(repo, mock_session, sample_course_model):
    spec_model = SpecializationModel(
        id="s1",
        title="Spec 1",
        description="Desc",
        partner_name="Partner",
        partner_logo_url="URL",
        course_ids=["c1", "c2"],
    )

    sample_course_2 = CourseModel(
        id="c2",
        title="Course 2",
        slug="c-2",
        description="Desc 2",
        partner_name="Partner",
        partner_logo_url="URL",
    )

    def mock_execute_side_effect(stmt):
        mock_res = MagicMock()
        stmt_str = str(stmt).lower()
        if "specializations" in stmt_str:
            mock_res.scalar_one_or_none.return_value = spec_model
        else:
            mock_res.scalars.return_value.all.return_value = [
                sample_course_model,
                sample_course_2,
            ]
            mock_res.scalar_one_or_none.return_value = sample_course_model
        return mock_res

    captured_stmts = []

    def wrapper(stmt):
        captured_stmts.append(stmt)
        return mock_execute_side_effect(stmt)

    mock_session.execute.side_effect = wrapper

    spec, courses = await repo.get_specialization("s1")

    assert spec is not None
    assert spec.id == "s1"
    assert len(courses) == 2
    assert courses[0].id == "c1"
    assert courses[1].id == "c2"
    assert len(captured_stmts) == 2
    assert "courses.status" in str(captured_stmts[1]).lower()


@pytest.mark.asyncio
async def test_get_specialization_not_found(repo, mock_session):
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = None
    mock_session.execute.return_value = mock_result

    spec, courses = await repo.get_specialization("s1")

    assert spec is None
    assert courses == []


@pytest.mark.asyncio
async def test_get_specialization_for_course_success(
    repo, mock_session, sample_course_model
):
    spec_model = SpecializationModel(
        id="s1",
        title="Spec 1",
        description="Desc",
        partner_name="Partner",
        partner_logo_url="URL",
        course_ids=["c1"],
    )
    sample_course_model.status = CourseStatus.PUBLISHED

    captured_stmts = []

    def mock_execute(stmt):
        captured_stmts.append(stmt)
        res = MagicMock()
        stmt_str = str(stmt).lower()
        if "specializations" in stmt_str:
            res.scalars.return_value.first.return_value = spec_model
        else:
            res.scalars.return_value.all.return_value = [sample_course_model]
        return res

    mock_session.execute.side_effect = mock_execute

    spec = await repo.get_specialization_for_course("c1")

    assert spec is not None
    assert spec.id == "s1"
    assert len(captured_stmts) == 2


@pytest.mark.asyncio
async def test_get_specialization_for_course_not_found(repo, mock_session):
    mock_result = MagicMock()
    mock_result.scalars.return_value.first.return_value = None
    mock_session.execute.return_value = mock_result

    spec = await repo.get_specialization_for_course("c-unknown")

    assert spec is None


@pytest.mark.asyncio
async def test_list_public_specializations_uses_sql_pagination_and_lightweight_loads(
    repo, mock_session, sample_course_model
):
    spec_1 = SpecializationModel(
        id="spec-1",
        title="Alpha Spec",
        description="Desc 1",
        partner_name="Partner",
        partner_logo_url="",
        course_ids=["c1"],
    )
    spec_2 = SpecializationModel(
        id="spec-2",
        title="Beta Spec",
        description="Desc 2",
        partner_name="Partner",
        partner_logo_url="",
        course_ids=["c2"],
    )
    sample_course_model.status = CourseStatus.PUBLISHED

    captured_stmts = []

    def mock_execute(stmt):
        captured_stmts.append(stmt)
        res = MagicMock()
        stmt_str = str(stmt).lower()
        if "from specializations" in stmt_str:
            # Return limit + 1 rows to verify next_page_token computation
            res.scalars.return_value.all.return_value = [spec_1, spec_2]
        else:
            res.scalars.return_value.all.return_value = [sample_course_model]
        return res

    mock_session.execute.side_effect = mock_execute

    specs, next_token = await repo.list_public_specializations(
        page_size=1, page_token="0"
    )

    assert len(specs) == 1
    assert specs[0].id == "spec-1"
    assert next_token == "1"
    assert len(captured_stmts) == 2

    spec_sql = str(captured_stmts[0]).lower()
    assert "exists" in spec_sql
    assert "limit" in spec_sql
    assert "offset" in spec_sql

    # Verify the course query uses raiseload for week_modules and collaborators
    course_stmt_options = captured_stmts[1]._with_options
    assert len(course_stmt_options) == 2
    assert all(
        opt.context[0].strategy == (("lazy", "raise"),) for opt in course_stmt_options
    )


@pytest.mark.asyncio
async def test_get_instructor_analytics_excludes_teaching_personnel(repo, mock_session):
    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="c1")
    repo.get_course_rating_stats = AsyncMock(return_value=(4.8, 12))

    res_owner = MagicMock()
    res_owner.scalar_one_or_none.return_value = "inst-1"

    res_collab = MagicMock()
    res_collab.scalars.return_value.all.return_value = ["inst-ta-1"]

    progress_inst = MagicMock(
        user_id="inst-1",
        overall_progress_percent=100.0,
        enrolled_at="2026-01-01T00:00:00Z",
    )
    progress_ta = MagicMock(
        user_id="inst-ta-1",
        overall_progress_percent=80.0,
        enrolled_at="2026-01-01T00:00:00Z",
    )
    progress_student = MagicMock(
        user_id="student-1",
        overall_progress_percent=50.0,
        enrolled_at="",
    )

    def mock_execute(stmt):
        stmt_str = str(stmt).lower()
        res = MagicMock()
        if "courses.owner_id" in stmt_str:
            res.scalar_one_or_none.return_value = "inst-1"
        elif "course_collaborators" in stmt_str:
            res.scalars.return_value.all.return_value = ["inst-ta-1"]
        elif "learning_progresses" in stmt_str:
            res.scalars.return_value.all.return_value = [
                progress_inst,
                progress_ta,
                progress_student,
            ]
        elif "users" in stmt_str:
            mock_user = MagicMock(
                id="student-1", full_name="Nguyễn Văn A", email="student@test.com"
            )
            res.scalars.return_value.all.return_value = [mock_user]
        else:
            res.all.return_value = []
            res.scalars.return_value.all.return_value = []
            res.scalar_one_or_none.return_value = None
            res.one_or_none.return_value = None
        return res

    mock_session.execute.side_effect = mock_execute

    with patch(
        "src.modules.identity.infrastructure.repository.IdentityRepository.get_by_id",
        new_callable=AsyncMock,
    ) as mock_get_user:
        user_entity = MagicMock(full_name="Nguyễn Văn A", email="student@test.com")
        mock_get_user.return_value = user_entity

        analytics = await repo.get_instructor_analytics("c1")

        assert analytics.total_enrolled_students == 1
        assert len(analytics.students) == 1
        assert analytics.students[0].user_id == "student-1"
        assert analytics.students[0].enrolled_at == ""
        assert analytics.average_completion_rate == 50.0


@pytest.mark.asyncio
async def test_resolve_course_video_item(repo, mock_session):
    assert await repo.resolve_course_video_item("", "i1") is None
    assert await repo.resolve_course_video_item("c1", " ") is None

    mock_res_missing = MagicMock()
    mock_res_missing.first.return_value = None

    mock_res_video = MagicMock()
    mock_res_video.first.return_value = MagicMock(
        id="c1", type=ItemType.VIDEO, video_url=""
    )

    mock_res_reading = MagicMock()
    mock_res_reading.first.return_value = MagicMock(
        id="c1", type=ItemType.READING, video_url=""
    )

    mock_session.execute.side_effect = [
        mock_res_missing,
        mock_res_video,
        mock_res_reading,
    ]

    assert await repo.resolve_course_video_item("c1", "missing") is None
    assert await repo.resolve_course_video_item("c-1", "i1") == ("c1", True)
    assert await repo.resolve_course_video_item("c1", "i2") == ("c1", False)


@pytest.mark.asyncio
async def test_delete_week_module_renumbers_remaining_weeks(repo, mock_session):
    deleted_wm = MagicMock(id="w1", course_id="c1", week_number=1)
    remaining_w2 = MagicMock(id="w2", week_number=2)
    remaining_w3 = MagicMock(id="w3", week_number=3)

    res_find = MagicMock()
    res_find.scalar_one_or_none.return_value = deleted_wm
    res_remaining = MagicMock()
    res_remaining.scalars.return_value.all.return_value = [remaining_w2, remaining_w3]

    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="c1")
    mock_session.execute.side_effect = [res_find, res_remaining]

    ok = await repo.delete_week_module("w1", "c1")

    assert ok is True
    mock_session.delete.assert_awaited_once_with(deleted_wm)
    assert remaining_w2.week_number == 1
    assert remaining_w3.week_number == 2
    mock_session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_list_course_item_revisions_returns_all_statuses(repo, mock_session):
    from datetime import UTC, datetime

    from src.modules.catalog.domain import LearningItemRevisionStatus

    now = datetime.now(UTC)
    rows = []
    for rev_id, status, reason in [
        ("rev-1", LearningItemRevisionStatus.PENDING_REVIEW, ""),
        ("rev-2", LearningItemRevisionStatus.APPROVED, ""),
        ("rev-3", LearningItemRevisionStatus.REJECTED, "Thiếu ví dụ minh họa"),
        ("rev-4", LearningItemRevisionStatus.CANCELLED, ""),
    ]:
        rev_model = MagicMock(
            id=rev_id,
            item_id="item-1",
            course_id="c1",
            lesson_id="l1",
            status=status,
            proposed_title=f"Title {rev_id}",
            proposed_estimated_minutes=15,
            proposed_video_url="",
            proposed_reading_markdown="",
            proposed_starter_code="",
            proposed_in_video_quizzes_json="[]",
            proposed_subtitle_tracks_json="[]",
            submitted_by="u1",
            submitted_at=now,
            reviewed_by="admin-1"
            if status != LearningItemRevisionStatus.PENDING_REVIEW
            else None,
            reviewed_at=now
            if status != LearningItemRevisionStatus.PENDING_REVIEW
            else None,
            rejection_reason=reason,
        )
        item_model = MagicMock(
            id="item-1",
            lesson_id="l1",
            title="Live Title",
            type=ItemType.READING,
            estimated_minutes=10,
            order_index=0,
            video_url="",
            reading_markdown="Body",
            starter_code="",
            test_cases_json="",
            language="",
            rubric_criteria_json="",
            essay_grading_mode=None,
            required_peer_reviews=0,
            cold_start_hours=0,
            essay_max_attempts=0,
            quiz_matrix_id="",
            in_video_quizzes=[],
            interactive_transcripts=[],
            subtitle_tracks=[],
        )
        rows.append((rev_model, item_model, "Course 1", "Lesson 1", "Instructor A"))

    mock_res = MagicMock()
    mock_res.all.return_value = rows
    mock_session.execute.return_value = mock_res

    result = await repo.list_course_item_revisions("c1")

    executed_stmt = mock_session.execute.call_args.args[0]
    compiled_sql = str(executed_stmt)
    assert "learning_item_revisions.status =" not in compiled_sql
    assert [r.status for r in result] == [
        LearningItemRevisionStatus.PENDING_REVIEW,
        LearningItemRevisionStatus.APPROVED,
        LearningItemRevisionStatus.REJECTED,
        LearningItemRevisionStatus.CANCELLED,
    ]
    assert result[2].rejection_reason == "Thiếu ví dụ minh họa"


@pytest.mark.asyncio
async def test_create_week_module_heals_gaps_and_assigns_next_number(
    repo, mock_session
):
    w1 = MagicMock(id="w1", week_number=1)
    w3 = MagicMock(id="w3", week_number=3)
    res_existing = MagicMock()
    res_existing.scalars.return_value.all.return_value = [w1, w3]

    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="c1")
    mock_session.execute.return_value = res_existing

    created = await repo.create_week_module("my-course-slug", "Tuần mới", "Tóm tắt")

    assert w1.week_number == 1
    assert w3.week_number == 2
    assert created.week_number == 3
    mock_session.add.assert_called_once()
    mock_session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_delete_week_module_not_found_returns_false(repo, mock_session):
    res_find = MagicMock()
    res_find.scalar_one_or_none.return_value = None

    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="c1")
    mock_session.execute.return_value = res_find

    ok = await repo.delete_week_module("missing", "my-slug")

    assert ok is False
    mock_session.delete.assert_not_called()
    mock_session.commit.assert_not_called()


@pytest.mark.asyncio
async def test_delete_week_module_sole_week(repo, mock_session):
    deleted_wm = MagicMock(id="w1", course_id="c1", week_number=1)
    res_find = MagicMock()
    res_find.scalar_one_or_none.return_value = deleted_wm
    res_remaining = MagicMock()
    res_remaining.scalars.return_value.all.return_value = []

    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="c1")
    mock_session.execute.side_effect = [res_find, res_remaining]

    ok = await repo.delete_week_module("w1", "my-slug")

    assert ok is True
    mock_session.delete.assert_awaited_once_with(deleted_wm)
    mock_session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_update_week_module_resolves_slug(repo, mock_session):
    wm = MagicMock(id="w1", course_id="c1", week_number=1, title="Old", summary="Old")
    res_find = MagicMock()
    res_find.scalar_one_or_none.return_value = wm

    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="c1")
    mock_session.execute.return_value = res_find

    updated = await repo.update_week_module("w1", "my-slug", "New", "New summary")

    repo.get_course_id_by_slug_or_id.assert_awaited_once_with("my-slug")
    assert updated is not None
    assert updated.title == "New"
    assert updated.summary == "New summary"
    mock_session.commit.assert_awaited_once()
