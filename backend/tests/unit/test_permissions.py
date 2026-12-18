from unittest.mock import AsyncMock, MagicMock

import pytest

from src.shared.auth import CurrentUserContext
from src.shared.permissions import (
    CoursePermission,
    OrgPermission,
    enforce_course_ownership,
    enforce_organization_permission,
)


@pytest.mark.asyncio
async def test_enforce_organization_permission_public_org():
    session = AsyncMock()
    user = CurrentUserContext(id="user_1", role="LEARNER")

    # Should not raise for partner_community or empty org_id
    await enforce_organization_permission(session, user, "partner_community")
    await enforce_organization_permission(session, user, "")


@pytest.mark.asyncio
@pytest.mark.asyncio
async def test_enforce_organization_permission_unauthenticated():
    session = AsyncMock()

    with pytest.raises(PermissionError):
        await enforce_organization_permission(session, None, "org_custom")


@pytest.mark.asyncio
async def test_enforce_organization_permission_super_admin():
    session = AsyncMock()
    user = CurrentUserContext(id="admin_1", role="ADMIN")

    # Super Admin should bypass checks
    await enforce_organization_permission(
        session, user, "org_custom", OrgPermission.MANAGE_MEMBERS
    )


@pytest.mark.asyncio
async def test_enforce_organization_permission_valid_member():
    session = AsyncMock()
    user = CurrentUserContext(id="instructor_1", role="INSTRUCTOR")

    mock_member = MagicMock()
    mock_member.role_id = "INSTRUCTOR"

    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = mock_member
    session.execute.return_value = mock_result

    # Valid permission check
    await enforce_organization_permission(
        session, user, "org_custom", OrgPermission.CREATE_COURSE
    )


@pytest.mark.asyncio
async def test_enforce_organization_permission_missing_permission():
    session = AsyncMock()
    user = CurrentUserContext(id="instructor_1", role="INSTRUCTOR")

    mock_member = MagicMock()
    mock_member.role_id = "INSTRUCTOR"

    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = mock_member
    session.execute.return_value = mock_result

    with pytest.raises(PermissionError):
        await enforce_organization_permission(
            session, user, "org_custom", OrgPermission.MANAGE_MEMBERS
        )


@pytest.mark.asyncio
async def test_enforce_organization_permission_non_member():
    session = AsyncMock()
    user = CurrentUserContext(id="stranger_1", role="LEARNER")

    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = None
    session.execute.return_value = mock_result

    with pytest.raises(PermissionError):
        await enforce_organization_permission(session, user, "org_custom")


def test_enforce_course_ownership_unauthenticated():
    course = MagicMock()
    with pytest.raises(PermissionError):
        enforce_course_ownership(course, None)


def test_enforce_course_ownership_admin():
    course = MagicMock()
    user = CurrentUserContext(id="admin_1", role="ADMIN")
    enforce_course_ownership(course, user)


def test_enforce_course_ownership_can_edit_true():
    course = MagicMock()
    course.can_edit.return_value = True
    course.owner_id = "owner_1"
    course.co_instructor_ids = []
    user = CurrentUserContext(id="owner_1", role="INSTRUCTOR")
    enforce_course_ownership(course, user)
    course.can_edit.assert_called_once_with(user, allow_read_only_pending=False)


def test_enforce_course_ownership_can_edit_false():
    course = MagicMock()
    course.can_edit.return_value = False
    user = CurrentUserContext(id="stranger_1", role="INSTRUCTOR")
    with pytest.raises(PermissionError):
        enforce_course_ownership(course, user)


def test_enforce_course_ownership_fallback_attributes():
    class CustomCourse:
        def __init__(self):
            self.owner_id = "owner_123"
            self.co_instructor_ids = ["co_1", "co_2"]

        def can_edit(self, user, allow_read_only_pending=False):
            return True

    course = CustomCourse()

    # Owner succeeds for all actions
    owner_user = CurrentUserContext(id="owner_123", role="INSTRUCTOR")
    enforce_course_ownership(
        course, owner_user, required_permission=CoursePermission.DELETE_COURSE
    )

    # Co-instructor succeeds for curriculum editing
    co_user = CurrentUserContext(id="co_1", role="INSTRUCTOR")
    enforce_course_ownership(
        course, co_user, required_permission=CoursePermission.MANAGE_CURRICULUM
    )

    # Co-instructor fails when attempting owner-only action (DELETE_COURSE)
    with pytest.raises(PermissionError):
        enforce_course_ownership(
            course, co_user, required_permission=CoursePermission.DELETE_COURSE
        )

    # Stranger fails
    stranger = CurrentUserContext(id="stranger_99", role="INSTRUCTOR")
    with pytest.raises(PermissionError):
        enforce_course_ownership(course, stranger)


@pytest.mark.asyncio
async def test_enforce_organization_permission_slug_success():
    session = AsyncMock()
    mock_member = MagicMock()
    mock_member.role_id = "ORG_OWNER"
    mock_result = MagicMock()
    mock_result.scalar_one_or_none.return_value = mock_member
    session.execute.return_value = mock_result

    user = CurrentUserContext(id="user_owner_01", role="INSTRUCTOR")
    # Should succeed matching by slug 'stanford'
    await enforce_organization_permission(
        session, user, "stanford", required_permission=OrgPermission.MANAGE_MEMBERS
    )


@pytest.mark.asyncio
async def test_has_studio_teaching_permission_partner_org_instructor():
    from src.shared.permissions import (
        enforce_studio_teaching_permission,
        has_studio_teaching_permission,
    )

    session = AsyncMock()
    org_result = MagicMock()
    org_result.all.return_value = [("org_uit_ai", "INSTRUCTOR")]
    session.execute.return_value = org_result

    partner_instructor = CurrentUserContext(id="user_partner_inst", role="LEARNER")
    assert await has_studio_teaching_permission(session, partner_instructor) is True
    await enforce_studio_teaching_permission(session, partner_instructor)


@pytest.mark.asyncio
async def test_has_studio_teaching_permission_rejects_plain_learner():
    from src.shared.permissions import (
        enforce_studio_teaching_permission,
        has_studio_teaching_permission,
    )

    session = AsyncMock()
    org_result = MagicMock()
    org_result.all.return_value = [("org_uit_ai", "MEMBER")]
    empty_scalar = MagicMock()
    empty_scalar.scalar_one_or_none.return_value = None
    session.execute.side_effect = [org_result, empty_scalar, empty_scalar]

    learner = CurrentUserContext(id="user_plain_learner", role="LEARNER")
    assert await has_studio_teaching_permission(session, learner) is False

    session.execute.side_effect = [org_result, empty_scalar, empty_scalar]
    with pytest.raises(PermissionError):
        await enforce_studio_teaching_permission(session, learner)


@pytest.mark.asyncio
async def test_has_studio_teaching_permission_course_owner_learner():
    from src.shared.permissions import has_studio_teaching_permission

    session = AsyncMock()
    org_result = MagicMock()
    org_result.all.return_value = []
    owned_course_result = MagicMock()
    owned_course_result.scalar_one_or_none.return_value = "course_123"
    session.execute.side_effect = [org_result, owned_course_result]

    owner_learner = CurrentUserContext(id="user_course_owner", role="LEARNER")
    assert await has_studio_teaching_permission(session, owner_learner) is True


@pytest.mark.asyncio
async def test_has_studio_teaching_permission_none_or_empty_user_id():
    from src.shared.permissions import has_studio_teaching_permission

    session = AsyncMock()
    assert await has_studio_teaching_permission(session, None) is False
    assert (
        await has_studio_teaching_permission(
            session, CurrentUserContext(id="", role="LEARNER")
        )
        is False
    )
    session.execute.assert_not_called()


@pytest.mark.asyncio
async def test_has_studio_teaching_permission_global_admin_and_instructor_fast_path():
    from src.shared.permissions import has_studio_teaching_permission

    session = AsyncMock()
    admin = CurrentUserContext(id="admin_1", role="ADMIN")
    instructor = CurrentUserContext(id="inst_1", role="INSTRUCTOR")

    assert await has_studio_teaching_permission(session, admin) is True
    assert await has_studio_teaching_permission(session, instructor) is True
    session.execute.assert_not_called()


@pytest.mark.asyncio
async def test_has_studio_teaching_permission_ignores_internal_system_org():
    from src.shared.permissions import (
        INTERNAL_SYSTEM_ORG_ID,
        has_studio_teaching_permission,
    )

    session = AsyncMock()
    org_result = MagicMock()
    org_result.all.return_value = [
        (INTERNAL_SYSTEM_ORG_ID, "OWNER"),
        (INTERNAL_SYSTEM_ORG_ID, "INSTRUCTOR"),
    ]
    empty_scalar = MagicMock()
    empty_scalar.scalar_one_or_none.return_value = None
    session.execute.side_effect = [org_result, empty_scalar, empty_scalar]

    learner = CurrentUserContext(id="user_community_only", role="LEARNER")
    assert await has_studio_teaching_permission(session, learner) is False


@pytest.mark.asyncio
async def test_has_studio_teaching_permission_course_collaborator_learner():
    from src.shared.permissions import has_studio_teaching_permission

    session = AsyncMock()
    org_result = MagicMock()
    org_result.all.return_value = []
    no_owned_course = MagicMock()
    no_owned_course.scalar_one_or_none.return_value = None
    collab_result = MagicMock()
    collab_result.scalar_one_or_none.return_value = "collab_1"
    session.execute.side_effect = [org_result, no_owned_course, collab_result]

    ta_learner = CurrentUserContext(id="user_course_ta", role="LEARNER")
    assert await has_studio_teaching_permission(session, ta_learner) is True
