import json
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.application.course_review_usecase import CourseReviewUseCase
from src.modules.catalog.domain import Course, CourseStatus, StudentReminderLog
from src.modules.catalog.infrastructure.models import CourseStudentReminderModel
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.shared.auth import CurrentUser


def _make_user(
    user_id: str = "inst-1",
    role: str = "INSTRUCTOR",
    email: str = "inst@lms.edu",
    full_name: str = "PGS.TS Nguyễn Văn A",
) -> CurrentUser:
    return CurrentUser(
        id=user_id,
        role=role,
        email=email,
        full_name=full_name,
    )


def _make_course(course_id: str = "course-1", owner_id: str = "inst-1") -> Course:
    return Course(
        id=course_id,
        slug=course_id,
        title="Khóa học AI",
        description="Mô tả",
        partner_name="LMS",
        status=CourseStatus.PUBLISHED,
        owner_id=owner_id,
    )


def test_student_reminder_log_entity_defaults() -> None:
    log = StudentReminderLog(
        id="rem_1",
        course_id="course-1",
        sender_id="inst-1",
        sender_name="Thầy A",
        title="Nhắc nộp bài",
        content="Hạn nộp vào tối Chủ nhật.",
        recipient_ids=["u1", "u2"],
        recipient_names=["Học viên 1", "Học viên 2"],
    )
    assert log.recipient_count == 2
    assert log.recipient_names == ["Học viên 1", "Học viên 2"]


@pytest.mark.asyncio
async def test_send_student_reminder_persists_log_and_emits_event() -> None:
    repo = MagicMock()
    repo.get_course_detail = AsyncMock(return_value=_make_course())
    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="course-1")
    repo.get_enrolled_user_ids = AsyncMock(return_value=["stu-1", "stu-2"])
    repo.create_student_reminder_log = AsyncMock(
        return_value=StudentReminderLog(
            id="rem_1",
            course_id="course-1",
            sender_id="inst-1",
            sender_name="PGS.TS Nguyễn Văn A",
            title="Nhắc học Tuần 2",
            content="Các bạn nhớ hoàn thành bài tập Tuần 2 nhé!",
            recipient_ids=["stu-1"],
            recipient_names=["Trần Minh"],
            recipient_count=1,
            created_at="2026-12-11T10:00:00+00:00",
        )
    )

    uc = CourseReviewUseCase(repo_factory=lambda _s: repo)
    instructor = _make_user()

    with patch(
        "src.modules.catalog.application.course_review_usecase.EventBus.publish",
        new_callable=AsyncMock,
    ) as mock_publish:
        sent_count, sent_ids = await uc.send_student_reminder(
            course_id="course-1",
            student_ids=["stu-1", "stu-not-enrolled", "stu-1"],
            title="Nhắc học Tuần 2",
            content="Các bạn nhớ hoàn thành bài tập Tuần 2 nhé!",
            current_user=instructor,
        )

    assert sent_count == 1
    assert sent_ids == ["stu-1"]
    repo.create_student_reminder_log.assert_awaited_once_with(
        course_id="course-1",
        sender_id="inst-1",
        sender_name="PGS.TS Nguyễn Văn A",
        title="Nhắc học Tuần 2",
        content="Các bạn nhớ hoàn thành bài tập Tuần 2 nhé!",
        recipient_ids=["stu-1"],
    )
    mock_publish.assert_awaited_once()
    assert mock_publish.await_args is not None
    emitted = mock_publish.await_args.args[0]
    assert emitted.student_ids == ["stu-1"]
    assert emitted.instructor_name == "PGS.TS Nguyễn Văn A"


@pytest.mark.asyncio
async def test_list_student_reminders_enforces_course_ownership() -> None:
    repo = MagicMock()
    repo.get_course_detail = AsyncMock(return_value=_make_course(owner_id="inst-1"))
    repo.list_student_reminder_logs = AsyncMock(
        return_value=[
            StudentReminderLog(
                id="rem_1",
                course_id="course-1",
                sender_id="inst-1",
                sender_name="Thầy A",
                title="Nhắc nhở",
                content="Nội dung",
                recipient_ids=["stu-1"],
                recipient_names=["Học viên A"],
                recipient_count=1,
                created_at="2026-12-11T10:00:00+00:00",
            )
        ]
    )

    uc = CourseReviewUseCase(repo_factory=lambda _s: repo)

    logs = await uc.list_student_reminders(
        "course-1", current_user=_make_user("inst-1")
    )
    assert len(logs) == 1
    assert logs[0].recipient_names == ["Học viên A"]

    with pytest.raises(PermissionError):
        await uc.list_student_reminders(
            "course-1", current_user=_make_user("other-inst")
        )

    with pytest.raises(ValueError, match="Mã khóa học"):
        await uc.list_student_reminders("   ", current_user=_make_user("inst-1"))


@pytest.mark.asyncio
async def test_repository_create_and_list_student_reminder_logs() -> None:
    session = MagicMock()
    added_models: list[CourseStudentReminderModel] = []
    session.add = MagicMock(side_effect=lambda obj: added_models.append(obj))
    session.commit = AsyncMock()

    user_rows_res = MagicMock()
    user_rows_res.all.return_value = [
        ("u-1", "Nguyễn An", "a@lms.edu"),
        ("u-2", "", "b@lms.edu"),
    ]
    session.execute = AsyncMock(return_value=user_rows_res)

    repo = SQLAlchemyCatalogRepository(session)
    with patch.object(
        repo,
        "get_course_id_by_slug_or_id",
        new_callable=AsyncMock,
        return_value="course-rem-1",
    ):
        created = await repo.create_student_reminder_log(
            course_id="course-rem-1",
            sender_id="inst-1",
            sender_name="ThS. Khôi",
            title="Nhắc học Tuần 2",
            content="Các bạn nhớ hoàn thành Tuần 2 nhé!",
            recipient_ids=["u-1", "u-2"],
        )

    assert created.id.startswith("rem_")
    assert created.recipient_count == 2
    assert created.recipient_names == ["Nguyễn An", "b@lms.edu"]
    assert len(added_models) == 1
    assert json.loads(added_models[0].recipient_names_json) == [
        "Nguyễn An",
        "b@lms.edu",
    ]
    session.commit.assert_awaited_once()

    list_res = MagicMock()
    list_res.scalars.return_value.all.return_value = added_models
    session.execute = AsyncMock(return_value=list_res)

    with patch.object(
        repo,
        "get_course_id_by_slug_or_id",
        new_callable=AsyncMock,
        return_value="course-rem-1",
    ):
        listed = await repo.list_student_reminder_logs("course-rem-1")

    assert len(listed) == 1
    assert listed[0].title == "Nhắc học Tuần 2"
    assert listed[0].recipient_ids == ["u-1", "u-2"]
    assert listed[0].recipient_names == ["Nguyễn An", "b@lms.edu"]
