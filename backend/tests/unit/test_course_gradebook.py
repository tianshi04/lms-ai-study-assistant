"""Unit tests for CourseGradebook domain logic, use case, and repository behavior."""

from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest

from src.modules.assessment.application.gradebook_usecase import CourseGradebookUseCase
from src.modules.assessment.domain import (
    GRADEBOOK_CELL_STATUS_GRADED,
    GRADEBOOK_CELL_STATUS_NOT_SUBMITTED,
    GRADEBOOK_CELL_STATUS_PENDING_GRADE,
    PEER_SUBMISSION_STATUS_PUBLISHED,
    PEER_SUBMISSION_STATUS_SUBMITTED,
    REVIEW_DUTY_COMPLETED,
    evaluate_gradebook_course_completion,
    normalize_vietnamese_search_text,
)
from src.modules.assessment.infrastructure.repository import (
    SQLAlchemyAssessmentRepository,
)
from src.shared.auth import CurrentUser


class _FakeResult:
    def __init__(
        self,
        *,
        scalar_one: Any = None,
        scalars_list: list[Any] | None = None,
        all_rows: list[Any] | None = None,
    ) -> None:
        self._scalar_one = scalar_one
        self._scalars_list = scalars_list if scalars_list is not None else []
        self._all_rows = all_rows if all_rows is not None else []

    def scalar_one_or_none(self) -> Any:
        return self._scalar_one

    def scalars(self) -> "_FakeResult":
        return self

    def all(self) -> list[Any]:
        return self._all_rows or self._scalars_list


def _make_gradebook_session(
    *,
    quiz_threshold: float = 60.0,
    pending_appeal_ids: list[str] | None = None,
) -> AsyncMock:
    course = SimpleNamespace(id="course-1", title="Khóa học AI & RAG")
    item_rows = [
        (
            SimpleNamespace(id="item-quiz", title="Quiz 1", type="GRADED_QUIZ"),
            1,
            "Tuần 1: Nền tảng RAG",
            "Bài 1: Đánh giá mô hình",
        ),
        (
            SimpleNamespace(
                id="item-peer", title="Đồ án cuối khóa", type="PEER_REVIEW"
            ),
            4,
            "Tuần 4: Tổng kết",
            "Bài 4: Dự án thực tế",
        ),
    ]
    user_a = SimpleNamespace(
        id="u-1", full_name="An Nguyễn", email="an@ptit.edu.vn", avatar_url=""
    )
    user_b = SimpleNamespace(
        id="u-2", full_name="Bình Trần", email="binh@ptit.edu.vn", avatar_url=""
    )
    user_c = SimpleNamespace(
        id="u-3", full_name="Chi Lê", email="chi@ptit.edu.vn", avatar_url=""
    )
    lp_a = SimpleNamespace(
        user_id="u-1",
        course_id="course-1",
        overall_progress_percent=100.0,
        completed_at=None,
        enrolled_at="2026-10-01T00:00:00Z",
    )
    lp_b = SimpleNamespace(
        user_id="u-2",
        course_id="course-1",
        overall_progress_percent=50.0,
        completed_at=None,
        enrolled_at="2026-10-02T00:00:00Z",
    )
    lp_c = SimpleNamespace(
        user_id="u-3",
        course_id="course-1",
        overall_progress_percent=0.0,
        completed_at=None,
        enrolled_at="2026-10-03T00:00:00Z",
    )

    # User A passes Quiz at 65% (>= custom 60% threshold!) AND Peer at 85% (>= 80%)
    # Weighted grade = 75.0% (< 80%!), yet all 2/2 items passed + 100% progress -> COMPLETED!
    quiz_subs = [
        SimpleNamespace(
            user_id="u-1",
            item_id="item-quiz",
            score_percent=65.0,
            created_at="2026-10-05T10:00:00Z",
        ),
        SimpleNamespace(
            user_id="u-2",
            item_id="item-quiz",
            score_percent=50.0,
            created_at="2026-10-06T10:00:00Z",
        ),
    ]
    lab_subs: list[Any] = []
    peer_subs = [
        SimpleNamespace(
            id="psub-1",
            user_id="u-1",
            item_id="item-peer",
            status=PEER_SUBMISSION_STATUS_PUBLISHED,
            final_score=85.0,
            grade_source="PEER_REVIEW",
            published_at="2026-10-07T10:00:00Z",
            created_at="2026-10-06T10:00:00Z",
            review_duty_status=REVIEW_DUTY_COMPLETED,
            attempt_number=1,
            previous_best_score=None,
            previous_best_grade_source=None,
            previous_best_published_at=None,
        ),
        SimpleNamespace(
            id="psub-2",
            user_id="u-2",
            item_id="item-peer",
            status=PEER_SUBMISSION_STATUS_SUBMITTED,
            final_score=None,
            grade_source=None,
            published_at=None,
            created_at="2026-10-08T10:00:00Z",
            review_duty_status=REVIEW_DUTY_COMPLETED,
            attempt_number=1,
            previous_best_score=None,
            previous_best_grade_source=None,
            previous_best_published_at=None,
        ),
    ]

    responses = [
        _FakeResult(scalar_one=course),  # 1. Course
        _FakeResult(all_rows=item_rows),  # 2. Learning items + week/lesson location
        _FakeResult(
            all_rows=[("item-quiz", quiz_threshold)]
        ),  # 3. QuizMatrix thresholds
        _FakeResult(
            all_rows=[(lp_c, user_c), (lp_b, user_b), (lp_a, user_a)]
        ),  # 4. Enrolled students
        _FakeResult(scalars_list=quiz_subs),  # 5. Quiz submissions
        _FakeResult(scalars_list=lab_subs),  # 6. Lab submissions
        _FakeResult(scalars_list=peer_subs),  # 7. Peer submissions
        _FakeResult(
            scalars_list=pending_appeal_ids or []
        ),  # 8. Pending appeals/reports
    ]
    session = AsyncMock()
    session.execute = AsyncMock(side_effect=responses)
    return session


@pytest.mark.asyncio
async def test_gradebook_distinguishes_not_submitted_pending_and_custom_thresholds():
    session = _make_gradebook_session(quiz_threshold=60.0)
    repo = SQLAlchemyAssessmentRepository(session)

    result = await repo.get_course_gradebook_data(course_id="course-1")

    assert result["course_title"] == "Khóa học AI & RAG"
    assert len(result["columns"]) == 2

    quiz_col, peer_col = result["columns"]
    assert quiz_col["passing_threshold"] == 60.0
    assert quiz_col["submitted_count"] == 2
    assert quiz_col["average_score"] == 57.5  # (65 + 50) / 2
    assert quiz_col["week_number"] == 1
    assert quiz_col["week_title"] == "Tuần 1: Nền tảng RAG"
    assert quiz_col["lesson_title"] == "Bài 1: Đánh giá mô hình"

    assert peer_col["passing_threshold"] == 80.0
    assert peer_col["submitted_count"] == 2  # u-1 graded + u-2 pending
    assert peer_col["average_score"] == 85.0  # only u-1 graded
    assert peer_col["week_number"] == 4
    assert peer_col["lesson_title"] == "Bài 4: Dự án thực tế"

    rows_by_uid = {r["user_id"]: r for r in result["rows"]}

    # User A: Quiz 65% >= 60% (pass), Peer 85% >= 80% (pass), final_grade 75% < 80%
    # MUST be completed because all individual items passed & progress == 100%!
    row_a = rows_by_uid["u-1"]
    assert row_a["final_weighted_grade"] == 75.0
    assert row_a["passed_items_count"] == 2
    assert row_a["total_graded_items"] == 2
    assert row_a["is_course_completed"] is True
    assert row_a["enrollment_status"] == "COMPLETED"
    assert row_a["cells"][0]["status"] == GRADEBOOK_CELL_STATUS_GRADED
    assert row_a["cells"][0]["is_passed"] is True
    assert row_a["cells"][0]["provenance"] == "AUTO"
    assert row_a["cells"][1]["status"] == GRADEBOOK_CELL_STATUS_GRADED
    assert row_a["cells"][1]["is_passed"] is True
    assert row_a["cells"][1]["provenance"] == "PEER"

    # User B: Quiz 50% (fail), Peer submitted without score -> PENDING_GRADE with empty provenance
    row_b = rows_by_uid["u-2"]
    assert row_b["is_course_completed"] is False
    assert row_b["enrollment_status"] == "IN_PROGRESS"
    assert row_b["cells"][1]["status"] == GRADEBOOK_CELL_STATUS_PENDING_GRADE
    assert row_b["cells"][1]["provenance"] == ""
    assert row_b["cells"][1]["submission_id"] == "psub-2"

    # User C: Never submitted anything -> NOT_SUBMITTED with empty provenance (NOT "AUTO"!)
    row_c = rows_by_uid["u-3"]
    assert row_c["is_course_completed"] is False
    assert row_c["enrollment_status"] == "ACTIVE"
    assert row_c["passed_items_count"] == 0
    for cell in row_c["cells"]:
        assert cell["status"] == GRADEBOOK_CELL_STATUS_NOT_SUBMITTED
        assert cell["provenance"] == ""
        assert cell["score"] == 0.0
        assert cell["is_passed"] is False

    # Full-course summary
    summary = result["summary"]
    assert summary["total_enrolled"] == 3
    assert summary["completed_count"] == 1
    assert summary["completion_rate"] == 33.3
    assert summary["class_average_grade"] == 33.3  # (75 + 25 + 0) / 3
    assert summary["active_graded_students"] == 2
    assert summary["active_average_grade"] == 50.0  # (75 + 25) / 2


@pytest.mark.asyncio
async def test_gradebook_pending_appeal_blocks_peer_pass_and_completion():
    session = _make_gradebook_session(
        quiz_threshold=60.0, pending_appeal_ids=["psub-1"]
    )
    repo = SQLAlchemyAssessmentRepository(session)

    result = await repo.get_course_gradebook_data(course_id="course-1")
    row_a = next(r for r in result["rows"] if r["user_id"] == "u-1")

    assert row_a["cells"][1]["is_passed"] is False
    assert row_a["passed_items_count"] == 1
    assert row_a["is_course_completed"] is False
    assert result["summary"]["completed_count"] == 0


@pytest.mark.asyncio
async def test_gradebook_summary_unaffected_by_filter_and_supports_sort_pagination():
    session = _make_gradebook_session(quiz_threshold=60.0)
    repo = SQLAlchemyAssessmentRepository(session)

    # Filter to only "Chi" -> 1 row returned, but summary still reflects all 3 enrolled learners
    result = await repo.get_course_gradebook_data(
        course_id="course-1",
        search_query="chi",
        sort_by="full_name",
        sort_order="asc",
    )
    assert result["total_students"] == 1
    assert [r["user_id"] for r in result["rows"]] == ["u-3"]
    assert result["summary"]["total_enrolled"] == 3
    assert result["summary"]["completed_count"] == 1

    # Sort by final_grade desc with page_size=2
    session2 = _make_gradebook_session(quiz_threshold=60.0)
    repo2 = SQLAlchemyAssessmentRepository(session2)
    page1 = await repo2.get_course_gradebook_data(
        course_id="course-1",
        sort_by="final_grade",
        sort_order="desc",
        page_size=2,
        page_token="",
    )
    assert [r["user_id"] for r in page1["rows"]] == ["u-1", "u-2"]
    assert page1["total_students"] == 3
    assert page1["next_page_token"] == "2"

    session3 = _make_gradebook_session(quiz_threshold=60.0)
    repo3 = SQLAlchemyAssessmentRepository(session3)
    page2 = await repo3.get_course_gradebook_data(
        course_id="course-1",
        sort_by="final_grade",
        sort_order="desc",
        page_size=2,
        page_token="2",
    )
    assert [r["user_id"] for r in page2["rows"]] == ["u-3"]
    assert page2["next_page_token"] == ""


@pytest.mark.asyncio
async def test_gradebook_usecase_forwards_sort_params():
    mock_repo = AsyncMock()
    mock_repo.get_course_gradebook_data = AsyncMock(
        return_value={"course_id": "c-1", "columns": [], "rows": []}
    )
    usecase = CourseGradebookUseCase(repository=mock_repo)
    await usecase.get_course_gradebook(
        course_id="c-1",
        search_query="mai",
        status_filter="IN_PROGRESS",
        page_size=25,
        page_token="25",
        sort_by="final_grade",
        sort_order="asc",
        current_user=None,
    )
    mock_repo.get_course_gradebook_data.assert_awaited_once_with(
        course_id="c-1",
        search_query="mai",
        status_filter="IN_PROGRESS",
        page_size=25,
        page_token="25",
        sort_by="final_grade",
        sort_order="asc",
    )


def test_evaluate_gradebook_course_completion_boundary_cases():
    assert (
        evaluate_gradebook_course_completion(
            completed_at=None,
            overall_progress_percent=99.9,
            passed_items_count=3,
            total_graded_items=3,
        )
        is False
    )
    assert (
        evaluate_gradebook_course_completion(
            completed_at="2026-12-10T00:00:00Z",
            overall_progress_percent=100.0,
            passed_items_count=3,
            total_graded_items=3,
        )
        is True
    )
    assert (
        evaluate_gradebook_course_completion(
            completed_at=None,
            overall_progress_percent=100.0,
            passed_items_count=0,
            total_graded_items=0,
        )
        is True
    )


def test_current_user_placeholder_import():
    # Ensure CurrentUser type stays compatible with usecase signature
    user = CurrentUser(id="inst-1", email="inst@ptit.edu.vn", role="INSTRUCTOR")
    assert user.id == "inst-1"


def test_normalize_vietnamese_search_text_handles_diacritics_and_d():
    assert normalize_vietnamese_search_text("Huỳnh Tuyết Mai") == "huynh tuyet mai"
    assert normalize_vietnamese_search_text("Đặng Quang Huy") == "dang quang huy"
    assert normalize_vietnamese_search_text("  đỗ   thị  Ánh  ") == "do thi anh"
    assert normalize_vietnamese_search_text("") == ""


@pytest.mark.asyncio
async def test_gradebook_accent_insensitive_vietnamese_search():
    session = _make_gradebook_session(quiz_threshold=60.0)
    repo = SQLAlchemyAssessmentRepository(session)

    # Search "an nguyen" without accents matches "An Nguyễn"
    result = await repo.get_course_gradebook_data(
        course_id="course-1",
        search_query="  an   nguyen ",
    )
    assert result["total_students"] == 1
    assert [r["user_id"] for r in result["rows"]] == ["u-1"]

    # Search "binh tran" without accents matches "Bình Trần"
    session2 = _make_gradebook_session(quiz_threshold=60.0)
    repo2 = SQLAlchemyAssessmentRepository(session2)
    result2 = await repo2.get_course_gradebook_data(
        course_id="course-1",
        search_query="binh tran",
    )
    assert result2["total_students"] == 1
    assert [r["user_id"] for r in result2["rows"]] == ["u-2"]
