from unittest.mock import AsyncMock, MagicMock

import pytest
from connectrpc.code import Code
from connectrpc.errors import ConnectError

from src.gen.catalog.v1 import catalog_pb as pb
from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.presentation.catalog_handler import CatalogHandler
from src.shared.auth import CurrentUser


@pytest.mark.asyncio
async def test_handler_list_courses():
    usecase_mock = AsyncMock()
    # Mock return value: (list of courses, next_page_token)
    usecase_mock.list_courses.return_value = ([], "")

    handler = CatalogHandler(usecase_mock)

    # Create request with all filter/sort fields
    request = pb.ListCoursesRequest(
        page_size=10,
        page_token="token",
        search_query="python",
        subject="AI_ML",
        level="BEGINNER",
        sort_by="newest",
    )

    context_mock = MagicMock()

    response = await handler.list_courses(request, context_mock)

    assert response is not None
    usecase_mock.list_courses.assert_called_once_with(
        page_size=10,
        page_token="token",
        search_query="python",
        subject="AI_ML",
        level="BEGINNER",
        sort_by="newest",
        organization_id=None,
        status_filter=pb.CourseStatus.PUBLISHED,
    )


@pytest.mark.asyncio
async def test_handler_list_courses_unspecified():
    usecase_mock = AsyncMock()
    usecase_mock.list_courses.return_value = ([], "")

    handler = CatalogHandler(usecase_mock)

    # Create request with default/unspecified fields
    request = pb.ListCoursesRequest(page_size=10)

    context_mock = MagicMock()

    response = await handler.list_courses(request, context_mock)

    assert response is not None
    usecase_mock.list_courses.assert_called_once_with(
        page_size=10,
        page_token="",
        search_query="",
        subject="",
        level="",
        sort_by="",
        organization_id=None,
        status_filter=pb.CourseStatus.PUBLISHED,
    )


@pytest.mark.asyncio
async def test_handler_list_instructor_courses():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.list_instructor_courses.return_value = ([], "")

    handler = CatalogHandler(usecase_mock)
    request = pb.ListInstructorCoursesRequest(page_size=50)
    context_mock = MagicMock()

    set_current_user(CurrentUser(id="inst-123", email="inst@test.com"))
    try:
        response = await handler.list_instructor_courses(request, context_mock)
        assert response is not None
        usecase_mock.list_instructor_courses.assert_called_once_with(
            instructor_id="inst-123",
            page_size=50,
            page_token="",
            status_filter=None,
        )
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_handler_list_instructor_courses_null_safety():
    from src.modules.catalog.domain import (
        Course,
        ItemType,
        LearningItem,
        Lesson,
        WeekModule,
    )
    from src.shared.auth import CurrentUser, set_current_user

    # Create learning item with null/none attributes
    item = LearningItem(
        id="item-1",
        title="Sample Item",
        type=ItemType.VIDEO,
    )
    for attr in [
        "estimated_minutes",
        "video_url",
        "subtitle_tracks",
        "interactive_transcripts",
        "in_video_quizzes",
        "reading_markdown",
    ]:
        setattr(item, attr, None)

    lesson = Lesson(id="lesson-1", title="Sample Lesson", items=[item])
    setattr(lesson, "estimated_minutes", None)  # noqa: B010

    wm = WeekModule(id="wm-1", week_number=1, title="Week 1", lessons=[lesson])
    setattr(wm, "summary", None)  # noqa: B010

    course_with_nulls = Course(
        id="course-test",
        title="Test Course",
        slug="test-course",
        week_modules=[wm],
    )
    # Explicitly set nullable attributes to None to reproduce runtime HTTP 500 / TypeError
    for attr in [
        "description",
        "partner_name",
        "partner_logo_url",
        "instructor_names",
        "average_rating",
        "review_count",
        "subject",
        "level",
        "financial_aid_enabled",
        "rejection_reason",
        "organization_id",
        "owner_id",
        "co_instructor_ids",
    ]:
        setattr(course_with_nulls, attr, None)

    usecase_mock = AsyncMock()
    usecase_mock.list_instructor_courses.return_value = ([course_with_nulls], "")

    handler = CatalogHandler(usecase_mock)
    request = pb.ListInstructorCoursesRequest(page_size=50)
    context_mock = MagicMock()

    set_current_user(CurrentUser(id="inst-123", email="inst@test.com"))
    try:
        response = await handler.list_instructor_courses(request, context_mock)
        assert response is not None
        assert len(response.courses) == 1
        pb_course = response.courses[0]
        assert pb_course.id == "course-test"
        assert pb_course.average_rating == 0.0
        assert pb_course.review_count == 0
        assert pb_course.description == ""
        assert pb_course.partner_name == ""
        assert len(pb_course.week_modules) == 1
        assert len(pb_course.week_modules[0].lessons) == 1
        assert len(pb_course.week_modules[0].lessons[0].items) == 1
        assert pb_course.week_modules[0].lessons[0].items[0].estimated_minutes == 0
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_handler_get_course_detail_with_recommendations():
    from src.modules.catalog.domain import Course
    from src.modules.catalog.domain.constants import DEFAULT_RECOMMENDED_COURSES_COUNT

    usecase_mock = AsyncMock()
    mock_course = Course(
        id="c-detail",
        title="Detail Course",
        slug="detail-course",
        status=CourseStatus.PUBLISHED,
        description="Detail desc",
        partner_name="Test Partner",
        partner_logo_url="",
        instructor_names=["Dr. Test"],
        week_modules=[],
    )
    rec_course = Course(
        id="c-rec",
        title="Rec Course",
        slug="rec-course",
        description="Rec desc",
        partner_name="Rec Partner",
        partner_logo_url="",
        instructor_names=["Dr. Rec"],
        week_modules=[],
    )
    usecase_mock.get_course_detail.return_value = mock_course
    usecase_mock.get_specialization_for_course.return_value = None
    usecase_mock.get_course_recommendations.return_value = [
        (rec_course, "⭐ Cùng Giảng viên", 0.88),
    ]

    handler = CatalogHandler(usecase_mock)
    request = pb.GetCourseDetailRequest(id_or_slug="c-detail")
    context_mock = MagicMock()

    response = await handler.get_course_detail(request, context_mock)
    assert response is not None
    assert response.course is not None
    assert response.course.id == "c-detail"
    assert len(response.recommended_courses) == 1
    assert response.recommended_courses[0].course is not None
    assert response.recommended_courses[0].course.id == "c-rec"
    assert response.recommended_courses[0].badge_label == "⭐ Cùng Giảng viên"
    assert response.recommended_courses[0].score == 0.88
    usecase_mock.get_course_recommendations.assert_called_once_with(
        "c-detail", target_count=DEFAULT_RECOMMENDED_COURSES_COUNT
    )


@pytest.mark.asyncio
async def test_handler_get_course_detail_fallback_on_recommendation_error():
    from src.modules.catalog.domain import Course
    from src.modules.catalog.domain.constants import DEFAULT_RECOMMENDED_COURSES_COUNT

    usecase_mock = AsyncMock()
    mock_course = Course(
        id="c-fallback",
        title="Fallback Course",
        slug="fallback-course",
        status=CourseStatus.PUBLISHED,
        description="Desc",
        partner_name="Test",
        partner_logo_url="",
        instructor_names=[],
        week_modules=[],
    )
    usecase_mock.get_course_detail.return_value = mock_course
    usecase_mock.get_course_recommendations.side_effect = RuntimeError(
        "Vector DB unreachable"
    )

    handler = CatalogHandler(usecase_mock)
    request = pb.GetCourseDetailRequest(id_or_slug="c-fallback")
    context_mock = MagicMock()

    response = await handler.get_course_detail(request, context_mock)
    assert response is not None
    assert response.course is not None
    assert response.course.id == "c-fallback"
    assert len(response.recommended_courses) == 0
    usecase_mock.get_course_recommendations.assert_called_once_with(
        "c-fallback", target_count=DEFAULT_RECOMMENDED_COURSES_COUNT
    )


@pytest.mark.asyncio
async def test_handler_get_course_detail_with_specialization():
    from src.modules.catalog.domain import Course, Specialization

    usecase_mock = AsyncMock()
    mock_course = Course(
        id="c-econ-1",
        title="Microeconomics",
        slug="microeconomics",
        status=CourseStatus.PUBLISHED,
        price=790000.0,
    )
    mock_course_2 = Course(
        id="c-econ-2",
        title="Econometrics",
        slug="econometrics",
        price=1290000.0,
    )
    mock_spec = Specialization(
        id="spec-econ",
        title="Economics Specialization",
        partner_name="NEU",
        course_ids=["c-econ-1", "c-econ-2"],
        courses=[mock_course, mock_course_2],
        bundle_price=1560000.0,
        total_individual_price=2080000.0,
        discount_percent=25,
    )

    usecase_mock.get_course_detail.return_value = mock_course
    usecase_mock.get_course_recommendations.return_value = []
    usecase_mock.get_specialization_for_course.return_value = mock_spec

    handler = CatalogHandler(usecase_mock)
    request = pb.GetCourseDetailRequest(id_or_slug="c-econ-1")
    context_mock = MagicMock()

    response = await handler.get_course_detail(request, context_mock)
    assert response is not None
    assert response.specialization is not None
    assert response.specialization.id == "spec-econ"
    assert response.specialization.discount_percent == 25
    assert response.specialization.bundle_price == 1560000.0
    assert response.specialization.total_individual_price == 2080000.0
    assert len(response.specialization.courses) == 2


@pytest.mark.asyncio
async def test_handler_create_specialization():
    from src.modules.catalog.domain import Course, Specialization

    usecase_mock = AsyncMock()
    mock_spec = Specialization(
        id="spec-new-01",
        title="AI Engineering Track",
        description="Comprehensive track",
        partner_name="DeepLearning.AI",
        course_ids=["c-1", "c-2"],
        courses=[
            Course(id="c-1", title="AI 1", slug="ai-1", price=1000000.0),
            Course(id="c-2", title="AI 2", slug="ai-2", price=1000000.0),
        ],
        bundle_price=1500000.0,
        total_individual_price=2000000.0,
        discount_percent=25,
        owner_id="inst-1",
    )
    usecase_mock.create_specialization.return_value = mock_spec

    from src.shared.auth import set_current_user

    handler = CatalogHandler(usecase_mock)
    instructor_user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")
    set_current_user(instructor_user)

    req = pb.CreateSpecializationRequest(
        title="AI Engineering Track",
        description="Comprehensive track",
        partner_name="DeepLearning.AI",
        course_ids=["c-1", "c-2"],
    )
    ctx = MagicMock()
    try:
        res = await handler.create_specialization(req, ctx)
    finally:
        set_current_user(None)

    assert res.specialization is not None
    assert res.specialization.id == "spec-new-01"
    assert res.specialization.bundle_price == 1500000.0
    assert len(res.specialization.courses) == 2
    usecase_mock.create_specialization.assert_called_once()


@pytest.mark.asyncio
async def test_handler_list_instructor_specializations():
    from src.modules.catalog.domain import Specialization

    usecase_mock = AsyncMock()
    mock_spec = Specialization(
        id="spec-1",
        title="Track 1",
        owner_id="inst-1",
    )
    usecase_mock.list_instructor_specializations.return_value = ([mock_spec], "")

    from src.shared.auth import set_current_user

    handler = CatalogHandler(usecase_mock)
    instructor_user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")
    set_current_user(instructor_user)

    req = pb.ListInstructorSpecializationsRequest(page_size=20)
    ctx = MagicMock()
    try:
        res = await handler.list_instructor_specializations(req, ctx)
    finally:
        set_current_user(None)

    assert len(res.specializations) == 1
    assert res.specializations[0].id == "spec-1"
    usecase_mock.list_instructor_specializations.assert_called_once()


@pytest.mark.asyncio
async def test_handler_delete_specialization():
    usecase_mock = AsyncMock()
    usecase_mock.delete_specialization.return_value = True

    from src.shared.auth import set_current_user

    handler = CatalogHandler(usecase_mock)
    instructor_user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")
    set_current_user(instructor_user)

    req = pb.DeleteSpecializationRequest(id="spec-1")
    ctx = MagicMock()
    try:
        res = await handler.delete_specialization(req, ctx)
    finally:
        set_current_user(None)

    assert res.success is True
    usecase_mock.delete_specialization.assert_called_once_with(
        specialization_id="spec-1", current_user=instructor_user
    )


@pytest.mark.asyncio
async def test_handler_get_course_detail_fallback_on_specialization_error():
    from src.modules.catalog.domain import Course

    usecase_mock = AsyncMock()
    mock_course = Course(
        id="c-resilient",
        title="Resilient Course",
        slug="resilient-course",
        status=CourseStatus.PUBLISHED,
        price=500000.0,
    )
    usecase_mock.get_course_detail.return_value = mock_course
    usecase_mock.get_course_recommendations.return_value = []
    usecase_mock.get_specialization_for_course.side_effect = RuntimeError(
        "DB Query Failure"
    )

    handler = CatalogHandler(usecase_mock)
    request = pb.GetCourseDetailRequest(id_or_slug="c-resilient")
    context_mock = MagicMock()

    response = await handler.get_course_detail(request, context_mock)
    assert response is not None
    assert response.course is not None
    assert response.course.id == "c-resilient"
    # Specialization failure handled gracefully, does not break entire course detail
    assert not response.has_field("specialization")


@pytest.mark.asyncio
async def test_handler_create_course_maps_value_error_to_invalid_argument():
    from connectrpc.code import Code
    from connectrpc.errors import ConnectError

    usecase_mock = AsyncMock()
    usecase_mock.create_course.side_effect = ValueError(
        "Dữ liệu khóa học không hợp lệ."
    )

    from src.shared.auth import set_current_user

    handler = CatalogHandler(usecase_mock)
    instructor_user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")
    set_current_user(instructor_user)

    req = pb.CreateCourseRequest(
        title="ML",
        slug="ml",
    )
    ctx = MagicMock()

    try:
        with pytest.raises(ConnectError) as exc_info:
            await handler.create_course(req, ctx)
    finally:
        set_current_user(None)

    assert exc_info.value.code == Code.INVALID_ARGUMENT
    assert "không hợp lệ" in exc_info.value.message


@pytest.mark.asyncio
async def test_handler_update_course_maps_value_error_to_invalid_argument():
    from connectrpc.code import Code
    from connectrpc.errors import ConnectError

    usecase_mock = AsyncMock()
    usecase_mock.update_course.side_effect = ValueError(
        "Thông tin cập nhật khóa học không hợp lệ."
    )

    from src.shared.auth import set_current_user

    handler = CatalogHandler(usecase_mock)
    instructor_user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")
    set_current_user(instructor_user)

    req = pb.UpdateCourseRequest(
        id="c-1",
        title="ML",
    )
    ctx = MagicMock()

    try:
        with pytest.raises(ConnectError) as exc_info:
            await handler.update_course(req, ctx)
    finally:
        set_current_user(None)

    assert exc_info.value.code == Code.INVALID_ARGUMENT
    assert "không hợp lệ" in exc_info.value.message


@pytest.mark.asyncio
async def test_get_instructor_activity_timeline_success():
    from src.modules.catalog.domain.entities import (
        ActivityDataPoint,
        HeatmapCell,
        InstructorActivityTimeline,
    )
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.get_instructor_activity_timeline.return_value = (
        InstructorActivityTimeline(
            timeline=[
                ActivityDataPoint(
                    timestamp="2026-11-04",
                    label="T4",
                    active_learners=12,
                    completed_items=5,
                    in_progress=7,
                )
            ],
            heatmap=[
                HeatmapCell(
                    day="T4",
                    time_slot="Tối (18h-22h)",
                    count=12,
                    is_peak=True,
                )
            ],
            total_active_in_period=12,
        )
    )

    handler = CatalogHandler(usecase_mock)
    instructor = CurrentUser(
        id="inst-1", email="instructor@test.com", role="INSTRUCTOR"
    )
    set_current_user(instructor)
    try:
        req = pb.GetInstructorActivityTimelineRequest(
            course_id="course-ml",
            date_range="7d",
            learner_filter="all",
        )
        ctx = MagicMock()
        res = await handler.get_instructor_activity_timeline(req, ctx)
        assert len(res.timeline) == 1
        assert res.timeline[0].label == "T4"
        assert res.timeline[0].active_learners == 12
        assert len(res.heatmap) == 1
        assert res.heatmap[0].is_peak is True
        assert res.total_active_in_period == 12
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_get_instructor_activity_timeline_unauthorized():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.get_instructor_activity_timeline.side_effect = PermissionError(
        "Bạn không có quyền xem thống kê hoạt động này"
    )
    handler = CatalogHandler(usecase_mock)
    learner = CurrentUser(id="learner-1", email="learner@test.com", role="LEARNER")
    set_current_user(learner)
    try:
        req = pb.GetInstructorActivityTimelineRequest(course_id="course-ml")
        ctx = MagicMock()
        with pytest.raises(ConnectError) as exc_info:
            await handler.get_instructor_activity_timeline(req, ctx)
        assert exc_info.value.code == Code.PERMISSION_DENIED
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_handler_create_course_allows_partner_org_instructor_with_learner_global_role():
    from src.modules.catalog.domain import Course
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.create_course.return_value = Course(
        id="c-org-1",
        title="Partner AI Course",
        slug="partner-ai-course",
        owner_id="partner-inst-1",
        organization_id="org-uit-ai",
    )
    handler = CatalogHandler(usecase_mock)
    partner_inst = CurrentUser(
        id="partner-inst-1", email="partner@uit.edu.vn", role="LEARNER"
    )
    set_current_user(partner_inst)
    try:
        req = pb.CreateCourseRequest(
            title="Partner AI Course",
            slug="partner-ai-course",
            organization_id="org-uit-ai",
        )
        res = await handler.create_course(req, MagicMock())
        assert res.course is not None
        assert res.course.id == "c-org-1"
        usecase_mock.create_course.assert_called_once()
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_send_student_reminder_success():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.send_student_reminder.return_value = (2, ["student-1", "student-2"])
    handler = CatalogHandler(usecase_mock)
    instructor = CurrentUser(
        id="inst-1",
        email="instructor@test.com",
        role="INSTRUCTOR",
    )
    set_current_user(instructor)
    try:
        req = pb.SendStudentReminderRequest(
            course_id="course-ml",
            student_ids=["student-1", "student-2"],
            title="Nhắc nhở học tập",
            content="Hãy hoàn thành bài tập tuần này",
        )
        ctx = MagicMock()
        res = await handler.send_student_reminder(req, ctx)
        assert res.success is True
        assert res.sent_count == 2
        assert list(res.sent_student_ids) == ["student-1", "student-2"]
        usecase_mock.send_student_reminder.assert_called_once_with(
            course_id="course-ml",
            student_ids=["student-1", "student-2"],
            title="Nhắc nhở học tập",
            content="Hãy hoàn thành bài tập tuần này",
            current_user=instructor,
        )
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_send_student_reminder_permission_denied_for_learner():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.send_student_reminder.side_effect = PermissionError(
        "Bạn không có quyền gửi thông báo nhắc nhở học viên"
    )
    handler = CatalogHandler(usecase_mock)
    learner = CurrentUser(id="learner-1", email="learner@test.com", role="LEARNER")
    set_current_user(learner)
    try:
        req = pb.SendStudentReminderRequest(
            course_id="course-ml",
            student_ids=["student-1"],
            title="Nhắc nhở",
            content="Nội dung",
        )
        ctx = MagicMock()
        with pytest.raises(ConnectError) as exc:
            await handler.send_student_reminder(req, ctx)
        assert exc.value.code == Code.PERMISSION_DENIED
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_send_student_reminder_empty_title_or_content():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    handler = CatalogHandler(usecase_mock)
    instructor = CurrentUser(
        id="inst-1", email="instructor@test.com", role="INSTRUCTOR"
    )
    set_current_user(instructor)
    try:
        req1 = pb.SendStudentReminderRequest(
            course_id="course-ml",
            student_ids=["student-1"],
            title="   ",
            content="Nội dung",
        )
        ctx = MagicMock()
        with pytest.raises(ConnectError) as exc1:
            await handler.send_student_reminder(req1, ctx)
        assert exc1.value.code == Code.INVALID_ARGUMENT
        assert "Tiêu đề" in str(exc1.value)

        req2 = pb.SendStudentReminderRequest(
            course_id="course-ml",
            student_ids=["student-1"],
            title="Tiêu đề",
            content="   ",
        )
        with pytest.raises(ConnectError) as exc2:
            await handler.send_student_reminder(req2, ctx)
        assert exc2.value.code == Code.INVALID_ARGUMENT
        assert "Nội dung" in str(exc2.value)
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_send_student_reminder_empty_course_id():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    handler = CatalogHandler(usecase_mock)
    instructor = CurrentUser(
        id="inst-1",
        email="instructor@test.com",
        role="INSTRUCTOR",
    )
    set_current_user(instructor)
    try:
        req = pb.SendStudentReminderRequest(
            course_id="   ",
            student_ids=["student-1"],
            title="Nhắc nhở",
            content="Nội dung",
        )
        ctx = MagicMock()
        with pytest.raises(ConnectError) as exc:
            await handler.send_student_reminder(req, ctx)
        assert exc.value.code == Code.INVALID_ARGUMENT
        assert "Mã khóa học không được để trống" in str(exc.value)
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_send_student_reminder_usecase_permission_error():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.send_student_reminder.side_effect = PermissionError(
        "Bạn không có quyền quản lý khóa học"
    )
    handler = CatalogHandler(usecase_mock)
    instructor = CurrentUser(
        id="inst-2",
        email="other@test.com",
        role="INSTRUCTOR",
    )
    set_current_user(instructor)
    try:
        req = pb.SendStudentReminderRequest(
            course_id="course-other",
            student_ids=["student-1"],
            title="Nhắc nhở",
            content="Nội dung",
        )
        ctx = MagicMock()
        with pytest.raises(ConnectError) as exc:
            await handler.send_student_reminder(req, ctx)
        assert exc.value.code == Code.PERMISSION_DENIED
        assert "Bạn không có quyền quản lý khóa học" in str(exc.value)
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_get_instructor_analytics_with_students_and_pacing():
    from src.modules.catalog.domain import EnrolledStudent, InstructorAnalytics
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    analytics_obj = InstructorAnalytics(
        id="analytics-1",
        course_id="course-microeconomics-foundations",
        total_enrolled_students=2,
        average_completion_rate=77.8,
        average_rating=4.9,
        review_count=10,
        students=[
            EnrolledStudent(
                user_id="user_learner_08",
                user_name="tung.bui",
                user_email="tung.bui@coursera.ai",
                progress_percent=55.6,
                enrolled_at="2026-08-08T00:00:00Z",
            ),
            EnrolledStudent(
                user_id="user_learner_01",
                user_name="an.nguyen",
                user_email="an.nguyen@coursera.ai",
                progress_percent=100.0,
                enrolled_at="2026-10-25T00:00:00Z",
            ),
        ],
    )
    usecase_mock.get_instructor_analytics.return_value = analytics_obj
    handler = CatalogHandler(usecase_mock)
    instructor = CurrentUser(
        id="inst-1",
        email="instructor@test.com",
        role="INSTRUCTOR",
    )
    set_current_user(instructor)
    try:
        req = pb.GetInstructorAnalyticsRequest(
            course_id="course-microeconomics-foundations"
        )
        ctx = MagicMock()
        res = await handler.get_instructor_analytics(req, ctx)
        assert res.analytics is not None
        assert res.analytics.course_id == "course-microeconomics-foundations"
        assert res.analytics.total_enrolled_students == 2
        assert len(res.analytics.students) == 2
        assert res.analytics.students[0].user_id == "user_learner_08"
        assert res.analytics.students[0].progress_percent == 55.6
        assert res.analytics.students[0].enrolled_at == "2026-08-08T00:00:00Z"
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_generate_upload_url_allows_partner_org_learner_and_denies_plain_learner():
    from contextlib import asynccontextmanager
    from unittest.mock import patch

    from src.shared.auth import CurrentUser, set_current_user

    @asynccontextmanager
    async def fake_session_scope():
        yield AsyncMock()

    usecase_mock = AsyncMock()
    usecase_mock.generate_upload_url.return_value = (
        "https://minio.local/presigned",
        "/coursera-assets/videos/demo.mp4",
        "videos/demo.mp4",
    )
    handler = CatalogHandler(usecase_mock)
    req = pb.GenerateUploadUrlRequest(
        filename="demo.mp4", content_type="video/mp4", folder="videos"
    )

    partner_inst = CurrentUser(
        id="partner-inst-1", email="partner@uit.edu.vn", role="LEARNER"
    )
    set_current_user(partner_inst)
    try:
        with (
            patch(
                "src.shared.infrastructure.database.async_session_scope",
                fake_session_scope,
            ),
            patch(
                "src.shared.permissions.enforce_studio_teaching_permission",
                new=AsyncMock(return_value=None),
            ) as mock_enforce_ok,
        ):
            res = await handler.generate_upload_url(req, MagicMock())
            assert res.upload_url == "https://minio.local/presigned"
            assert res.object_key == "videos/demo.mp4"
            mock_enforce_ok.assert_awaited_once()
    finally:
        set_current_user(None)

    plain_learner = CurrentUser(
        id="learner-plain-1", email="learner@test.com", role="LEARNER"
    )
    set_current_user(plain_learner)
    try:
        with (
            patch(
                "src.shared.infrastructure.database.async_session_scope",
                fake_session_scope,
            ),
            patch(
                "src.shared.permissions.enforce_studio_teaching_permission",
                new=AsyncMock(side_effect=PermissionError("Không có quyền Studio")),
            ),
        ):
            with pytest.raises(ConnectError) as exc_info:
                await handler.generate_upload_url(req, MagicMock())
            assert exc_info.value.code == Code.PERMISSION_DENIED
    finally:
        set_current_user(None)


@pytest.mark.asyncio
async def test_create_course_announcement_and_analytics_map_permission_error():
    from src.shared.auth import CurrentUser, set_current_user

    usecase_mock = AsyncMock()
    usecase_mock.create_course_announcement.side_effect = PermissionError(
        "Bạn không có quyền đăng thông báo"
    )
    usecase_mock.get_instructor_analytics.side_effect = PermissionError(
        "Bạn không có quyền xem thống kê"
    )
    handler = CatalogHandler(usecase_mock)
    learner = CurrentUser(id="learner-1", email="learner@test.com", role="LEARNER")
    set_current_user(learner)
    try:
        with pytest.raises(ConnectError) as ann_exc:
            await handler.create_course_announcement(
                pb.CreateCourseAnnouncementRequest(
                    course_id="c-1", title="Hi", content="Body"
                ),
                MagicMock(),
            )
        assert ann_exc.value.code == Code.PERMISSION_DENIED

        with pytest.raises(ConnectError) as ana_exc:
            await handler.get_instructor_analytics(
                pb.GetInstructorAnalyticsRequest(course_id="c-1"),
                MagicMock(),
            )
        assert ana_exc.value.code == Code.PERMISSION_DENIED
    finally:
        set_current_user(None)
