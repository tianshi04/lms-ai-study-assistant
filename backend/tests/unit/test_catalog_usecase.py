from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.application import CatalogUseCase
from src.modules.catalog.domain import (
    Course,
    CourseStatus,
    ItemType,
    LearningItem,
    Lesson,
    Specialization,
)
from src.shared.auth import CurrentUser


@pytest.fixture
def mock_session():
    return AsyncMock()


@pytest.fixture
def mock_repo():
    repo = AsyncMock()
    # Mock methods returning specific types
    repo.list_courses.return_value = (
        [
            Course(
                id="c1",
                title="Course 1",
                slug="c-1",
                description="",
                partner_name="",
                partner_logo_url="",
                instructor_names=[],
                week_modules=[],
            )
        ],
        "token",
    )
    repo.get_course_detail.return_value = Course(
        id="c1",
        title="Course 1",
        slug="c-1",
        description="",
        partner_name="",
        partner_logo_url="",
        instructor_names=[],
        week_modules=[],
    )
    repo.get_lesson_detail.return_value = Lesson(
        id="l1", title="Lesson 1", estimated_minutes=10, items=[]
    )
    repo.get_specialization.return_value = (
        Specialization(
            id="s1",
            title="Spec 1",
            description="",
            partner_name="",
            partner_logo_url="",
            course_ids=[],
        ),
        [],
    )
    repo.seed_if_empty = AsyncMock()
    return repo


@pytest.fixture
def repo_factory(mock_repo):
    return lambda session: mock_repo


@pytest.fixture
def catalog_usecase(repo_factory):
    return CatalogUseCase(repo_factory=repo_factory)


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_list_courses(mock_scope, catalog_usecase, mock_repo, mock_session):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    courses, token = await catalog_usecase.list_courses(page_size=5, page_token="pt")

    mock_scope.assert_called_once()
    mock_repo.list_courses.assert_awaited_once_with(
        5, "pt", "", "", "", "", "", organization_id=None
    )
    assert len(courses) == 1
    assert courses[0].id == "c1"
    assert token == "token"


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_get_course_detail(mock_scope, catalog_usecase, mock_repo, mock_session):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    course = await catalog_usecase.get_course_detail("c1")

    mock_scope.assert_called_once()
    mock_repo.get_course_detail.assert_awaited_once_with("c1")
    assert course is not None
    assert course.id == "c1"


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_get_course_recommendations(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    from src.modules.catalog.domain.constants import DEFAULT_RECOMMENDED_COURSES_COUNT

    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    rec_course = Course(
        id="c2",
        title="Course 2",
        slug="c-2",
        description="",
        partner_name="",
        partner_logo_url="",
        instructor_names=[],
        week_modules=[],
    )
    mock_repo.get_course_recommendations.return_value = (
        None,
        [(rec_course, "Gợi ý", 0.95)],
    )

    foundational, recs = await catalog_usecase.get_course_recommendations("c1")

    mock_scope.assert_called_once()
    mock_repo.get_course_recommendations.assert_awaited_once_with(
        "c1", DEFAULT_RECOMMENDED_COURSES_COUNT
    )
    assert foundational is None
    assert len(recs) == 1
    assert recs[0][0].id == "c2"
    assert recs[0][1] == "Gợi ý"
    assert recs[0][2] == 0.95


@pytest.mark.asyncio
@patch("src.modules.catalog.application.curriculum_usecase.async_session_scope")
async def test_get_lesson_detail(mock_scope, catalog_usecase, mock_repo, mock_session):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    lesson = await catalog_usecase.get_lesson_detail("c1", "l1")

    mock_scope.assert_called_once()
    mock_repo.get_lesson_detail.assert_awaited_once_with("c1", "l1")
    assert lesson is not None
    assert lesson.id == "l1"


@pytest.mark.asyncio
@patch("src.modules.catalog.application.curriculum_usecase.async_session_scope")
async def test_get_lesson_detail_with_empty_course_id(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    lesson = await catalog_usecase.get_lesson_detail("", "l1")

    mock_scope.assert_called_once()
    mock_repo.get_lesson_detail.assert_awaited_once_with("", "l1")
    assert lesson is not None
    assert lesson.id == "l1"


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_get_specialization(mock_scope, catalog_usecase, mock_repo, mock_session):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    spec, courses = await catalog_usecase.get_specialization("s1")

    mock_scope.assert_called_once()
    mock_repo.get_specialization.assert_awaited_once_with("s1")
    assert spec is not None
    assert spec.id == "s1"
    assert isinstance(courses, list)


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_without_repo_factory(mock_scope, mock_session):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    with patch(
        "src.modules.catalog.application.catalog_usecase.SQLAlchemyCatalogRepository"
    ) as mock_repo_class:
        mock_repo_instance = AsyncMock()
        mock_repo_instance.list_courses.return_value = ([], "")
        # Remove seed_if_empty from the mock to test the `if callable(seed_fn)` logic branch
        del mock_repo_instance.seed_if_empty

        mock_repo_class.return_value = mock_repo_instance

        usecase = CatalogUseCase()
        courses, _token = await usecase.list_courses()

        mock_repo_class.assert_called_once_with(mock_session)
        mock_repo_instance.list_courses.assert_awaited_once()
        assert courses == []


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_create_and_update_course_financial_aid_toggle(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst-1", email="instructor@coursera.ai", role="INSTRUCTOR"
    )
    mock_repo.get_course_detail.return_value = Course(
        id="c2",
        title="AI Course",
        slug="ai-course",
        owner_id="inst-1",
        financial_aid_enabled=False,
    )
    mock_repo.create_course.return_value = Course(
        id="c2",
        title="AI Course",
        slug="ai-course",
        owner_id="inst-1",
        financial_aid_enabled=False,
    )
    mock_repo.update_course.return_value = Course(
        id="c2",
        title="AI Course Updated",
        slug="ai-course",
        owner_id="inst-1",
        financial_aid_enabled=True,
    )

    created = await catalog_usecase.create_course(
        title="AI Course",
        slug="ai-course",
        description="Desc",
        partner_name="Partner",
        partner_logo_url="",
        financial_aid_enabled=False,
    )
    assert created.financial_aid_enabled is False

    updated = await catalog_usecase.update_course(
        course_id="c2",
        title="AI Course Updated",
        description="Desc",
        partner_name="Partner",
        partner_logo_url="",
        financial_aid_enabled=True,
        current_user=instructor,
    )
    assert updated.financial_aid_enabled is True


@pytest.mark.asyncio
@patch("src.modules.catalog.application.scorm_usecase.async_session_scope")
@patch("src.modules.catalog.application.scorm_usecase.get_s3_storage_service")
async def test_export_course_to_scorm(
    mock_s3_service, mock_scope, catalog_usecase, mock_repo, mock_session
):
    # 1. Setup mock storage service
    from unittest.mock import MagicMock

    from src.modules.catalog.domain import (
        Course,
        ItemType,
        LearningItem,
        Lesson,
        WeekModule,
    )

    mock_s3 = MagicMock()
    mock_s3.endpoint_url = "http://localhost:9000"
    mock_s3.bucket_name = "lms-bucket"
    mock_s3.to_public_url.return_value = "http://public-url/file.zip"
    mock_s3.ensure_bucket_exists = AsyncMock()
    mock_s3.upload_file = AsyncMock()
    mock_s3.generate_presigned_download_url = AsyncMock(
        return_value="http://public-url/file.zip"
    )
    mock_s3_service.return_value = mock_s3

    # 2. Setup mock scope & session
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    mock_result = AsyncMock()
    mock_result.fetchall.return_value = []
    mock_session.execute.return_value = mock_result

    # 3. Setup mock course with modules, lessons, items
    item_video = LearningItem(
        id="item-video",
        title="Video Item",
        type=ItemType.VIDEO,
        video_url="http://test.com/video.mp4",
    )
    lesson = Lesson(id="l1", title="Lesson 1", items=[item_video])
    wm = WeekModule(id="wm1", week_number=1, title="Week 1", lessons=[lesson])

    mock_repo.get_course_detail.return_value = Course(
        id="c1",
        title="Course 1",
        slug="c-1",
        description="Desc",
        partner_name="Partner",
        partner_logo_url="http://logo.png",
        instructor_names=["Instr 1"],
        week_modules=[wm],
        owner_id="instructor-id",
    )

    # 4. Patch ownership verification to bypass
    with patch.object(catalog_usecase, "_verify_ownership", AsyncMock()):
        # 5. Call export
        download_url, object_key = await catalog_usecase.export_course_to_scorm(
            course_id="c1", current_user=None
        )

    # 6. Assertions
    assert download_url == "http://public-url/file.zip"
    assert "scorm/exports/" in object_key
    mock_s3.upload_file.assert_called_once()


@pytest.mark.asyncio
@patch("src.modules.catalog.application.scorm_usecase.get_s3_storage_service")
async def test_parse_scorm_package_native(mock_s3_service, catalog_usecase):
    import io
    import json
    import zipfile

    # Create mock zip with openlms-course.json
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, "w") as z:
        course_data = {
            "exporter": "OpenLMS",
            "course": {"id": "c1", "title": "Restored Course", "weekModules": []},
        }
        z.writestr("openlms-course.json", json.dumps(course_data))

    mock_s3 = AsyncMock()
    mock_s3.download_file.return_value = zip_buffer.getvalue()
    mock_s3_service.return_value = mock_s3

    course_preview, is_single, item_preview = await catalog_usecase.parse_scorm_package(
        scorm_object_key="some-key"
    )

    assert course_preview is not None
    assert course_preview.title == "Restored Course"
    assert is_single is False
    assert item_preview is None


@pytest.mark.asyncio
@patch("src.modules.catalog.application.scorm_usecase.get_s3_storage_service")
async def test_parse_scorm_package_standard(mock_s3_service, catalog_usecase):
    import io
    import zipfile

    # Create mock zip with imsmanifest.xml
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, "w") as z:
        manifest_xml = """<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="standard_scorm" version="1.2" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2">
  <organizations>
    <organization>
      <title>Standard SCORM Title</title>
    </organization>
  </organizations>
  <resources>
    <resource identifier="r1" href="index_lms.html" />
  </resources>
</manifest>"""
        z.writestr("imsmanifest.xml", manifest_xml)

    mock_s3 = AsyncMock()
    mock_s3.download_file.return_value = zip_buffer.getvalue()
    mock_s3_service.return_value = mock_s3

    with pytest.raises(ValueError, match="Level 2"):
        await catalog_usecase.parse_scorm_package(scorm_object_key="some-key")


@pytest.mark.asyncio
@patch("src.modules.catalog.application.scorm_usecase.async_session_scope")
@patch("src.modules.catalog.application.scorm_usecase.get_s3_storage_service")
async def test_import_course_from_scorm_native(
    mock_s3_service, mock_scope, catalog_usecase, mock_repo, mock_session
):
    import io
    import json
    import zipfile

    # Create mock zip with openlms-course.json
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, "w") as z:
        course_data = {
            "exporter": "OpenLMS",
            "course": {
                "id": "c1",
                "title": "Restored Course",
                "weekModules": [
                    {
                        "id": "w1",
                        "weekNumber": 1,
                        "title": "Week 1",
                        "summary": "Summary 1",
                        "lessons": [
                            {
                                "id": "l1",
                                "title": "Lesson 1",
                                "estimatedMinutes": 15,
                                "items": [
                                    {
                                        "id": "i1",
                                        "title": "Item 1",
                                        "type": 1,
                                        "estimatedMinutes": 10,
                                        "videoUrl": "http://youtube.com/v1",
                                    }
                                ],
                            }
                        ],
                    }
                ],
            },
        }
        z.writestr("openlms-course.json", json.dumps(course_data))

    mock_s3 = AsyncMock()
    mock_s3.download_file.return_value = zip_buffer.getvalue()
    mock_s3_service.return_value = mock_s3

    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    # Setup repo mocks
    instructor = CurrentUser(
        id="inst_1", email="instructor@test.com", role="INSTRUCTOR"
    )
    mock_repo.get_course_detail.return_value = Course(
        id="c1",
        title="Original",
        slug="orig",
        description="",
        partner_name="",
        partner_logo_url="",
        instructor_names=[],
        week_modules=[],
        owner_id="inst_1",
    )
    mock_repo.create_week_module.return_value = AsyncMock(id="w1_new")
    mock_repo.create_lesson.return_value = AsyncMock(id="l1_new")

    course, item = await catalog_usecase.import_course_from_scorm(
        scorm_object_key="some-key", course_id="c1", current_user=instructor
    )

    assert course is not None
    assert item is None
    mock_repo.create_week_module.assert_called_once()
    mock_repo.create_lesson.assert_called_once()
    mock_repo.create_learning_item.assert_called_once()


@pytest.mark.asyncio
@patch("src.modules.catalog.application.scorm_usecase.async_session_scope")
@patch("src.modules.catalog.application.scorm_usecase.get_s3_storage_service")
async def test_import_course_from_scorm_standard(
    mock_s3_service, mock_scope, catalog_usecase, mock_repo, mock_session
):
    import io
    import zipfile

    # Create mock zip with imsmanifest.xml
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, "w") as z:
        manifest_xml = """<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="standard_scorm" version="1.2" xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2">
  <organizations>
    <organization>
      <title>Standard SCORM Title</title>
    </organization>
  </organizations>
  <resources>
    <resource identifier="r1" href="index_lms.html" />
  </resources>
</manifest>"""
        z.writestr("imsmanifest.xml", manifest_xml)
        z.writestr("index_lms.html", "<html></html>")

    mock_s3 = AsyncMock()
    mock_s3.download_file.return_value = zip_buffer.getvalue()
    mock_s3.endpoint_url = "http://localhost:9000"
    mock_s3.bucket_name = "lms-media"
    mock_s3.to_public_url = lambda url: url
    mock_s3_service.return_value = mock_s3

    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    with pytest.raises(ValueError, match="Level 2"):
        await catalog_usecase.import_course_from_scorm(
            scorm_object_key="some-key", course_id="c1", current_user=None
        )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.collaborator_usecase.async_session_scope")
async def test_remove_course_collaborator_audit_log(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    mock_repo.get_course_detail.return_value = MagicMock(
        owner_id="owner_1", co_instructor_ids=[]
    )
    mock_repo.remove_course_collaborator.return_value = True

    owner = CurrentUser(
        id="owner_1", email="owner@test.com", full_name="Owner", role="INSTRUCTOR"
    )
    res = await catalog_usecase.remove_course_collaborator(
        course_id="c1", user_id="user_2", current_user=owner
    )
    assert res["success"] is True
    mock_repo.create_audit_log.assert_called_once()
    call_kwargs = mock_repo.create_audit_log.call_args[1]
    assert call_kwargs["action"] == "COURSE_AUDIT_ACTION_COLLABORATOR_REMOVED"
    assert call_kwargs["target_user_id"] == "user_2"


# =========================================================================
# Specialization Zero-Trust Security & Ownership Tests
# =========================================================================


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_create_specialization_success(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    # Both courses owned by inst_1 and published
    c1 = Course(
        id="c1",
        title="AI 1",
        slug="ai-1",
        owner_id="inst_1",
        price=1000000.0,
        status=CourseStatus.PUBLISHED,
    )
    c2 = Course(
        id="c2",
        title="AI 2",
        slug="ai-2",
        owner_id="inst_1",
        price=1000000.0,
        status=CourseStatus.PUBLISHED,
    )
    mock_repo.get_course_detail.side_effect = lambda cid: c1 if cid == "c1" else c2
    mock_repo.create_specialization.return_value = Specialization(
        id="spec-ai",
        title="AI Track",
        owner_id="inst_1",
        course_ids=["c1", "c2"],
        bundle_price=1500000.0,
        total_individual_price=2000000.0,
        discount_percent=25,
    )

    res = await catalog_usecase.create_specialization(
        title="AI Track",
        slug="ai-track",
        description="Master AI",
        partner_name="DeepLearning.AI",
        partner_logo_url="",
        course_ids=["c1", "c2"],
        current_user=instructor,
    )
    assert res.id == "spec-ai"
    assert res.bundle_price == 1500000.0
    mock_repo.create_specialization.assert_called_once()


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_create_specialization_rejects_unowned_course(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor_a = CurrentUser(
        id="inst_A",
        email="inst_a@coursera.ai",
        full_name="Instructor A",
        role="INSTRUCTOR",
    )
    # Course owned by instructor_b
    c_other = Course(
        id="c_other",
        title="Other Course",
        slug="other",
        owner_id="inst_B",
        price=500000.0,
    )
    mock_repo.get_course_detail.return_value = c_other

    with pytest.raises(PermissionError, match="không có quyền quản lý khóa học"):
        await catalog_usecase.create_specialization(
            title="Hacked Track",
            slug="hacked-track",
            description="",
            partner_name="",
            partner_logo_url="",
            course_ids=["c_other"],
            current_user=instructor_a,
        )


@pytest.mark.asyncio
async def test_create_specialization_validates_empty_courses(catalog_usecase):
    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    with pytest.raises(ValueError, match="ít nhất 1 khóa học"):
        await catalog_usecase.create_specialization(
            title="Empty Track",
            slug="empty",
            description="",
            partner_name="",
            partner_logo_url="",
            course_ids=[],
            current_user=instructor,
        )


@pytest.mark.asyncio
async def test_create_specialization_rejects_unauthenticated(catalog_usecase):
    with pytest.raises(PermissionError, match="đăng nhập với vai trò Giảng viên"):
        await catalog_usecase.create_specialization(
            title="Anon Track",
            slug="anon",
            description="",
            partner_name="",
            partner_logo_url="",
            course_ids=["c1"],
            current_user=None,
        )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_list_instructor_specializations_success(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    mock_repo.list_instructor_specializations.return_value = (
        [Specialization(id="s1", title="Spec 1", owner_id="inst_1")],
        "",
    )

    specs, _token = await catalog_usecase.list_instructor_specializations(
        current_user=instructor
    )
    assert len(specs) == 1
    assert specs[0].id == "s1"
    mock_repo.list_instructor_specializations.assert_called_once_with(
        owner_id="inst_1", page_size=50, page_token=""
    )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_delete_specialization_success(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    mock_repo.get_specialization.return_value = (
        Specialization(id="s1", title="Spec 1", owner_id="inst_1"),
        [],
    )
    mock_repo.delete_specialization.return_value = True

    success = await catalog_usecase.delete_specialization(
        specialization_id="s1", current_user=instructor
    )
    assert success is True
    mock_repo.delete_specialization.assert_called_once_with("s1", "inst_1")


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.enforce_organization_permission")
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_create_specialization_deduplicates_and_enforces_org_permission(
    mock_scope, mock_enforce, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    c1 = Course(
        id="c1",
        title="AI 1",
        slug="ai-1",
        owner_id="inst_1",
        price=1000000.0,
        status=CourseStatus.PUBLISHED,
    )
    mock_repo.get_course_detail.return_value = c1
    mock_repo.create_specialization.return_value = Specialization(
        id="spec-ai",
        title="AI Track",
        owner_id="inst_1",
        course_ids=["c1"],
        bundle_price=1000000.0,
        total_individual_price=1000000.0,
        discount_percent=0,
    )

    # Pass duplicated c1 IDs: ["c1", "c1"]
    res = await catalog_usecase.create_specialization(
        title="AI Track",
        slug="ai-track",
        description="Master AI",
        partner_name="Test Partner",
        partner_logo_url="",
        course_ids=["c1", "c1"],
        organization_id="org_test",
        current_user=instructor,
    )
    assert res.id == "spec-ai"
    # Verify course_ids was deduplicated to ["c1"]
    mock_repo.create_specialization.assert_called_once()
    call_kwargs = mock_repo.create_specialization.call_args.kwargs
    assert call_kwargs["course_ids"] == ["c1"]

    # Verify Layer 3 organization permission was enforced
    from src.shared.permissions import OrgPermission

    mock_enforce.assert_called_once_with(
        mock_session,
        instructor,
        "org_test",
        required_permission=OrgPermission.CREATE_COURSE,
    )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_update_specialization_deduplicates_courses(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    c1 = Course(
        id="c1",
        title="AI 1",
        slug="ai-1",
        owner_id="inst_1",
        price=1000000.0,
        status=CourseStatus.PUBLISHED,
    )
    c2 = Course(
        id="c2",
        title="AI 2",
        slug="ai-2",
        owner_id="inst_1",
        price=1000000.0,
        status=CourseStatus.PUBLISHED,
    )
    mock_repo.get_specialization.return_value = (
        Specialization(id="s1", title="Spec 1", owner_id="inst_1"),
        [],
    )
    mock_repo.get_course_detail.side_effect = lambda cid: c1 if cid == "c1" else c2
    mock_repo.update_specialization.return_value = Specialization(
        id="s1",
        title="Spec 1 Updated",
        owner_id="inst_1",
        course_ids=["c1", "c2"],
    )

    await catalog_usecase.update_specialization(
        specialization_id="s1",
        title="Spec 1 Updated",
        description="",
        partner_name="",
        partner_logo_url="",
        course_ids=["c1", "c1", "c2", "c2"],
        current_user=instructor,
    )
    mock_repo.update_specialization.assert_called_once()
    call_kwargs = mock_repo.update_specialization.call_args.kwargs
    assert call_kwargs["course_ids"] == ["c1", "c2"]
    assert call_kwargs["partner_name"] == "Hệ thống LMS"


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_create_specialization_rejects_draft_course(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    draft_course = Course(
        id="c_draft",
        title="Draft Course",
        slug="draft",
        owner_id="inst_1",
        price=500000.0,
        status=CourseStatus.DRAFT,
    )
    mock_repo.get_course_detail.return_value = draft_course

    with pytest.raises(ValueError, match="chưa được xuất bản"):
        await catalog_usecase.create_specialization(
            title="Draft Track",
            slug="draft-track",
            description="",
            partner_name="",
            partner_logo_url="",
            course_ids=["c_draft"],
            current_user=instructor,
        )


@pytest.mark.asyncio
async def test_create_specialization_validates_field_lengths(catalog_usecase):
    instructor = CurrentUser(
        id="inst_1",
        email="inst1@coursera.ai",
        full_name="Instructor 1",
        role="INSTRUCTOR",
    )
    with pytest.raises(ValueError, match="255"):
        await catalog_usecase.create_specialization(
            title="A" * 256,
            slug="",
            description="",
            partner_name="",
            partner_logo_url="",
            course_ids=["c1"],
            current_user=instructor,
        )
    with pytest.raises(ValueError, match="128"):
        await catalog_usecase.create_specialization(
            title="Valid Title",
            slug="",
            description="",
            partner_name="P" * 129,
            partner_logo_url="",
            course_ids=["c1"],
            current_user=instructor,
        )
    with pytest.raises(ValueError, match="50"):
        await catalog_usecase.create_specialization(
            title="Valid Title",
            slug="s" * 51,
            description="",
            partner_name="",
            partner_logo_url="",
            course_ids=["c1"],
            current_user=instructor,
        )
    with pytest.raises(ValueError, match="512"):
        await catalog_usecase.create_specialization(
            title="Valid Title",
            slug="",
            description="",
            partner_name="",
            partner_logo_url="https://example.com/" + "a" * 500,
            course_ids=["c1"],
            current_user=instructor,
        )


def test_specialization_half_up_rounding_and_slug():
    from src.modules.catalog.infrastructure.models import SpecializationModel
    from src.modules.catalog.infrastructure.repository import (
        _model_to_domain_specialization,
    )

    model = SpecializationModel(
        id="spec-econ-bundle",
        title="Econ Bundle",
        description="",
        partner_name="NEU",
        partner_logo_url="",
        course_ids=["c1", "c2"],
        owner_id="inst_1",
    )
    c1 = Course(
        id="c1",
        title="Micro",
        slug="micro",
        price=790000.0,
        status=CourseStatus.PUBLISHED,
    )
    c2 = Course(
        id="c2",
        title="Python",
        slug="python",
        price=1190000.0,
        status=CourseStatus.PUBLISHED,
    )
    spec = _model_to_domain_specialization(model, [c1, c2])
    # 1,980,000 * 0.75 = 1,485,000 -> 148.5 -> ROUND_HALF_UP -> 149 * 10,000 = 1,490,000
    assert spec.total_individual_price == 1980000.0
    assert spec.discount_percent == 25
    assert spec.bundle_price == 1490000.0
    assert spec.slug == "econ-bundle"


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_create_course_with_foundational_course_ids(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    user = CurrentUser(
        id="inst_1", email="i1@coursera.ai", full_name="Inst 1", role="INSTRUCTOR"
    )
    mock_repo.create_course.return_value = Course(
        id="c-new",
        title="Deep Learning",
        slug="deep-learning",
        foundational_course_ids=["c-math-101", "c-stats-101"],
    )

    created = await catalog_usecase.create_course(
        title="Deep Learning",
        slug="deep-learning",
        description="Advanced ML",
        partner_name="DeepLearning.AI",
        partner_logo_url="",
        foundational_course_ids=["c-math-101", "c-stats-101"],
        current_user=user,
    )
    assert created.foundational_course_ids == ["c-math-101", "c-stats-101"]
    mock_repo.create_course.assert_called_once()
    assert mock_repo.create_course.call_args[1]["foundational_course_ids"] == [
        "c-math-101",
        "c-stats-101",
    ]


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_update_course_with_foundational_course_ids(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    user = CurrentUser(
        id="inst_1", email="i1@coursera.ai", full_name="Inst 1", role="INSTRUCTOR"
    )
    mock_repo.get_course_detail.return_value = Course(
        id="c-new", title="ML", slug="ml", owner_id="inst_1"
    )
    mock_repo.update_course.return_value = Course(
        id="c-new",
        title="ML Updated",
        slug="ml",
        foundational_course_ids=["c-python-101"],
    )

    updated = await catalog_usecase.update_course(
        course_id="c-new",
        title="ML Updated",
        description="Desc",
        partner_name="Partner",
        partner_logo_url="",
        foundational_course_ids=["c-python-101"],
        current_user=user,
    )
    assert updated is not None
    assert updated.foundational_course_ids == ["c-python-101"]
    assert mock_repo.update_course.call_args[1]["foundational_course_ids"] == [
        "c-python-101"
    ]


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_list_foundational_course_candidates(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    cand = Course(id="c-cand-1", title="Math Foundations", slug="math-foundations")
    mock_repo.list_foundational_course_candidates.return_value = ([cand], "")

    courses, next_token = await catalog_usecase.list_foundational_course_candidates(
        current_user_id="inst_1",
        course_id="c-target",
        search_query="Math",
        page_size=10,
        page_token="",
    )
    assert len(courses) == 1
    assert courses[0].id == "c-cand-1"
    assert next_token == ""
    mock_repo.list_foundational_course_candidates.assert_awaited_once_with(
        current_user_id="inst_1",
        course_id="c-target",
        search_query="Math",
        page_size=10,
        page_token="",
    )


@pytest.mark.asyncio
async def test_create_course_exceeds_max_foundational_courses(catalog_usecase):
    user = CurrentUser(
        id="inst_1", email="i1@coursera.ai", full_name="Inst 1", role="INSTRUCTOR"
    )
    with pytest.raises(
        ValueError, match="Số lượng môn học nền tảng tối đa được phép là 10"
    ):
        await catalog_usecase.create_course(
            title="Course",
            slug="course",
            description="Desc",
            partner_name="Partner",
            partner_logo_url="",
            foundational_course_ids=[f"fc-{i}" for i in range(11)],
            current_user=user,
        )


@pytest.mark.asyncio
async def test_update_course_exceeds_max_foundational_courses(catalog_usecase):
    user = CurrentUser(
        id="inst_1", email="i1@coursera.ai", full_name="Inst 1", role="INSTRUCTOR"
    )
    with pytest.raises(
        ValueError, match="Số lượng môn học nền tảng tối đa được phép là 10"
    ):
        await catalog_usecase.update_course(
            course_id="c-1",
            title="Course",
            description="Desc",
            partner_name="Partner",
            partner_logo_url="",
            foundational_course_ids=[f"fc-{i}" for i in range(11)],
            current_user=user,
        )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.course_usecase.async_session_scope")
async def test_verify_ownership_course_not_found_raises_value_error(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx
    mock_repo.get_course_detail.return_value = None

    instructor = CurrentUser(
        id="inst-1", email="instructor@test.com", role="INSTRUCTOR"
    )
    with pytest.raises(ValueError, match="Khóa học không tồn tại"):
        await catalog_usecase.submit_course_for_launch(
            "non-existent-course", current_user=instructor
        )


@pytest.mark.asyncio
@patch("src.modules.catalog.application.curriculum_usecase.async_session_scope")
async def test_create_and_update_learning_item_essay_max_attempts(
    mock_scope, catalog_usecase, mock_repo, mock_session
):
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    instructor = CurrentUser(
        id="inst-1", email="instructor@test.com", role="INSTRUCTOR"
    )
    mock_repo.get_course_detail.return_value = Course(
        id="c1",
        title="Course 1",
        slug="course-1",
        owner_id="inst-1",
        status=CourseStatus.DRAFT,
    )
    mock_item = LearningItem(
        id="item-essay-1",
        title="Bài tập Tự luận",
        type=ItemType.PEER_REVIEW,
        essay_max_attempts=5,
    )
    mock_repo.create_learning_item.return_value = mock_item
    mock_repo.update_learning_item.return_value = mock_item

    # 1. Create with custom essay_max_attempts = 5
    created = await catalog_usecase.create_learning_item(
        course_id="c1",
        lesson_id="l1",
        title="Bài tập Tự luận",
        item_type=ItemType.PEER_REVIEW,
        estimated_minutes=30,
        video_url="",
        reading_markdown="# Prompt",
        essay_max_attempts=5,
        current_user=instructor,
    )
    assert created.essay_max_attempts == 5
    mock_repo.create_learning_item.assert_called_once()
    assert mock_repo.create_learning_item.call_args[1]["essay_max_attempts"] == 5

    # 2. Update with essay_max_attempts = 2
    mock_item.essay_max_attempts = 2
    updated, pending_revision = await catalog_usecase.update_learning_item(
        item_id="item-essay-1",
        course_id="c1",
        lesson_id="l1",
        title="Bài tập Tự luận Updated",
        item_type=6,
        estimated_minutes=45,
        video_url="",
        reading_markdown="# Updated Prompt",
        essay_max_attempts=2,
        current_user=instructor,
    )
    assert updated is not None
    assert pending_revision is None
    assert updated.essay_max_attempts == 2
    mock_repo.update_learning_item.assert_called_once()
    assert mock_repo.update_learning_item.call_args[1]["essay_max_attempts"] == 2
