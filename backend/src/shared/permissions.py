"""Centralized Resource Authorization Guards for Organization and Course resources (BR_AUTH_001, BR_AUTH_002)."""

from enum import Enum
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.identity.domain import (
    INTERNAL_SYSTEM_ORG_ID,
    INTERNAL_SYSTEM_ORG_SLUG,
)
from src.shared.auth import CurrentUserContext


class OrgRole(str, Enum):
    """Hardcoded static Organization roles."""

    OWNER = "OWNER"
    INSTRUCTOR = "INSTRUCTOR"
    TA = "TA"
    MEMBER = "MEMBER"


class OrgPermission(str, Enum):
    """Fine-grained Organization permission tokens."""

    MANAGE_MEMBERS = "org:manage_members"
    CREATE_COURSE = "org:create_course"
    MANAGE_COURSES = "org:manage_courses"
    VIEW_ANALYTICS = "org:view_analytics"


# Hardcoded Role-Permission Matrix in Backend Code
ROLE_PERMISSIONS: dict[OrgRole, set[OrgPermission]] = {
    OrgRole.OWNER: {
        OrgPermission.MANAGE_MEMBERS,
        OrgPermission.CREATE_COURSE,
        OrgPermission.MANAGE_COURSES,
        OrgPermission.VIEW_ANALYTICS,
    },
    OrgRole.INSTRUCTOR: {
        OrgPermission.CREATE_COURSE,
        OrgPermission.VIEW_ANALYTICS,
    },
    OrgRole.TA: set(),
    OrgRole.MEMBER: set(),
}

_MUTATING_ORG_PERMISSIONS: frozenset[OrgPermission] = frozenset(
    {
        OrgPermission.MANAGE_MEMBERS,
        OrgPermission.CREATE_COURSE,
        OrgPermission.MANAGE_COURSES,
    }
)


def normalize_org_role(raw_role: str | None) -> OrgRole | None:
    """Normalizes any org role string (e.g. 'ORG_OWNER', 'role_member', 'TA') into OrgRole."""
    role_str = str(raw_role or "").strip().upper()
    if not role_str:
        return None
    role_tokens = {tok for tok in role_str.replace("-", "_").split("_") if tok}
    if "OWNER" in role_tokens or role_str == "ORG_OWNER":
        return OrgRole.OWNER
    if "INSTRUCTOR" in role_tokens or role_str == "ORG_INSTRUCTOR":
        return OrgRole.INSTRUCTOR
    if "TA" in role_tokens or role_str == "ORG_TA":
        return OrgRole.TA
    if "MEMBER" in role_tokens or role_str == "ORG_MEMBER":
        return OrgRole.MEMBER
    return None


async def enforce_organization_permission(
    session: AsyncSession,
    user: CurrentUserContext | None,
    organization_id: str,
    required_permission: OrgPermission | None = None,
) -> None:
    """Enforces Organization membership and code-hardcoded role permissions (ReBAC).

    Rules:
    1. Unauthenticated users are rejected if accessing private orgs.
    2. Super Admins bypass all org restrictions.
    3. Platform internal org (partner_community) or empty org_id allows public/general access.
    4. Authenticated users must belong to organization_id with active status.
    5. Validates required_permission against backend hardcoded ROLE_PERMISSIONS matrix.
    """
    if not organization_id or organization_id == INTERNAL_SYSTEM_ORG_ID:
        return

    if not user or not user.id:
        raise PermissionError("Vui lòng đăng nhập để truy cập Tổ chức này")

    if user.is_admin:
        return

    from sqlalchemy import or_

    from src.modules.identity.infrastructure.models import (
        OrganizationMemberModel,
        OrganizationModel,
    )

    stmt = (
        select(OrganizationMemberModel)
        .join(
            OrganizationModel,
            OrganizationMemberModel.organization_id == OrganizationModel.id,
        )
        .where(
            or_(
                OrganizationMemberModel.organization_id == organization_id,
                OrganizationModel.slug == organization_id,
            ),
            OrganizationMemberModel.user_id == user.id,
            OrganizationMemberModel.status == "ACTIVE",
        )
    )
    result = await session.execute(stmt)
    member = result.scalar_one_or_none()

    if not member:
        raise PermissionError(
            f"Tài khoản của bạn chưa thuộc hoặc không có quyền truy cập Tổ chức '{organization_id}'"
        )

    if required_permission is not None:
        role_str = str(
            getattr(member, "role_id", "") or getattr(member, "role", "")
        ).upper()
        normalized_role = normalize_org_role(role_str)
        allowed_permissions: set[OrgPermission] = (
            ROLE_PERMISSIONS.get(normalized_role, set())
            if normalized_role is not None
            else set()
        )

        if required_permission not in allowed_permissions:
            raise PermissionError(
                f"Tài khoản của bạn không có quyền '{required_permission.value}' trong Tổ chức này"
            )

        if required_permission in _MUTATING_ORG_PERMISSIONS:
            from src.modules.partner.infrastructure.models import PartnerModel

            member_org_id = getattr(member, "organization_id", None)
            partner_lookup = (
                member_org_id
                if isinstance(member_org_id, str) and member_org_id.strip()
                else organization_id
            )
            partner_stmt = (
                select(PartnerModel.status)
                .where(
                    or_(
                        PartnerModel.id == partner_lookup,
                        PartnerModel.slug == partner_lookup,
                    )
                )
                .limit(1)
            )
            partner_status = (await session.execute(partner_stmt)).scalar_one_or_none()
            if (
                isinstance(partner_status, str)
                and partner_status.strip().upper() == "SUSPENDED"
            ):
                raise PermissionError(
                    "Đối tác Tổ chức này hiện đang bị tạm khóa. Vui lòng liên hệ Quản trị viên hệ thống."
                )


async def enforce_strict_organization_permission(
    session: AsyncSession,
    user: CurrentUserContext | None,
    organization_id: str,
    required_permission: OrgPermission | None = None,
) -> None:
    """Enforces strict Organization membership/permissions without public/internal org bypass.

    Used by Organization Dashboard, Partner Self-Service, Seat Management, and Org Course Review
    where empty organization_id or INTERNAL_SYSTEM_ORG_ID must NOT bypass authorization.
    """
    clean_org_id = organization_id.strip() if organization_id else ""
    if not clean_org_id:
        raise ValueError("Thiếu mã tổ chức.")

    if not user or not user.id:
        raise PermissionError("Vui lòng đăng nhập để truy cập Tổ chức này")

    if user.is_admin:
        return

    if clean_org_id in {INTERNAL_SYSTEM_ORG_ID, INTERNAL_SYSTEM_ORG_SLUG}:
        raise PermissionError(
            "Tài khoản của bạn không có quyền quản trị tổ chức mặc định của hệ thống"
        )

    await enforce_organization_permission(
        session,
        user,
        clean_org_id,
        required_permission=required_permission,
    )


class CourseRole(str, Enum):
    """Hardcoded static Course roles."""

    OWNER = "OWNER"
    CO_INSTRUCTOR = "CO_INSTRUCTOR"
    TA = "TA"


class CoursePermission(str, Enum):
    """Fine-grained Course permission tokens."""

    EDIT_DETAILS = "course:edit_details"
    MANAGE_CURRICULUM = "course:manage_curriculum"
    SUBMIT_LAUNCH = "course:submit_launch"
    DELETE_COURSE = "course:delete"
    MANAGE_COLLABORATORS = "course:manage_collaborators"
    GRADE_ASSESSMENTS = "course:grade_assessments"


# Hardcoded Course Role-Permission Matrix in Backend Code
COURSE_ROLE_PERMISSIONS: dict[CourseRole, set[CoursePermission]] = {
    CourseRole.OWNER: {
        CoursePermission.EDIT_DETAILS,
        CoursePermission.MANAGE_CURRICULUM,
        CoursePermission.SUBMIT_LAUNCH,
        CoursePermission.DELETE_COURSE,
        CoursePermission.MANAGE_COLLABORATORS,
        CoursePermission.GRADE_ASSESSMENTS,
    },
    CourseRole.CO_INSTRUCTOR: {
        CoursePermission.EDIT_DETAILS,
        CoursePermission.MANAGE_CURRICULUM,
        CoursePermission.GRADE_ASSESSMENTS,
    },
    CourseRole.TA: {
        CoursePermission.MANAGE_CURRICULUM,
        CoursePermission.GRADE_ASSESSMENTS,
    },
}


COURSE_STAFF_PREVIEW_ONLY_MESSAGE = (
    "Giảng viên và nhân sự phụ trách khóa học không thể tự ghi danh hoặc nộp bài "
    "tính điểm trong khóa học của chính mình. Vui lòng sử dụng chế độ Xem trước (Preview)."
)


def is_course_staff(
    course: Any,
    user_id: str,
    user: Any = None,
) -> bool:
    """Returns True if user is an owner, co-instructor, TA, or Admin for the course."""
    if user is not None and getattr(user, "is_admin", False):
        return True
    if course is None or not user_id:
        return False
    owner_id = getattr(course, "owner_id", "")
    co_instructors = getattr(course, "co_instructor_ids", []) or []
    ta_ids = getattr(course, "ta_ids", []) or []
    return bool(
        (owner_id and user_id == owner_id)
        or user_id in co_instructors
        or user_id in ta_ids
    )


def enforce_course_ownership(
    course: Any,
    user: CurrentUserContext | None,
    required_permission: CoursePermission | None = None,
    action_name: str = "quản lý khóa học",
    allow_read_only_pending: bool = False,
) -> None:
    """Enforces Course resource ownership, lifecycle states, and fine-grained action permissions.

    Rules:
    1. Unauthenticated users are rejected.
    2. Super Admins possess global editing rights across all courses.
    3. Course owners (owner_id) and co-instructors (co_instructor_ids) have editing rights.
    4. Validates required_permission against COURSE_ROLE_PERMISSIONS matrix.
    5. Delegates lifecycle restriction checks to domain entity (can_edit).
    """
    if not user or not user.id:
        raise PermissionError("Vui lòng đăng nhập để thao tác trên khóa học")

    if user.is_admin:
        return

    if course is None:
        raise ValueError("Khóa học không tồn tại")

    if hasattr(course, "can_edit") and not course.can_edit(
        user, allow_read_only_pending=allow_read_only_pending
    ):
        raise PermissionError(
            f"Bạn không có quyền {action_name} này vì khóa học đang ở trạng thái không cho phép chỉnh sửa"
        )

    owner_id = getattr(course, "owner_id", "")
    co_instructors = getattr(course, "co_instructor_ids", []) or []
    ta_ids = getattr(course, "ta_ids", []) or []

    is_owner = user.id == owner_id
    is_co_instructor = user.id in co_instructors
    is_ta = user.id in ta_ids

    if not is_owner and not is_co_instructor and not is_ta:
        raise PermissionError(
            f"Bạn không có quyền {action_name} này vì bạn không phải là chủ sở hữu, giảng viên hoặc trợ giảng phụ trách"
        )

    if required_permission is not None:
        user_course_role: CourseRole | None = None
        if is_owner:
            user_course_role = CourseRole.OWNER
        elif is_co_instructor:
            user_course_role = CourseRole.CO_INSTRUCTOR
        elif is_ta:
            user_course_role = CourseRole.TA

        if (
            user_course_role is None
            or required_permission not in COURSE_ROLE_PERMISSIONS[user_course_role]
        ):
            raise PermissionError(
                f"Tài khoản của bạn không có quyền '{required_permission.value}' đối với khóa học này"
            )


async def has_studio_teaching_permission(
    session: AsyncSession,
    user: CurrentUserContext | None,
) -> bool:
    """Returns True if user is a global Instructor/Admin, an active Partner Org
    OWNER/INSTRUCTOR/TA, or an owner/collaborator on at least one course.
    """
    if not user or not user.id:
        return False
    if user.is_admin or user.is_instructor:
        return True

    from src.modules.catalog.infrastructure.models import (
        CourseCollaboratorModel,
        CourseModel,
    )
    from src.modules.identity.infrastructure.models import OrganizationMemberModel

    org_stmt = select(
        OrganizationMemberModel.organization_id,
        OrganizationMemberModel.role_id,
    ).where(
        OrganizationMemberModel.user_id == user.id,
        OrganizationMemberModel.status == "ACTIVE",
    )
    org_rows = (await session.execute(org_stmt)).all()
    for org_id, role_id in org_rows:
        if org_id == INTERNAL_SYSTEM_ORG_ID:
            continue
        role_str = str(role_id or "").upper()
        role_tokens = {tok for tok in role_str.replace("-", "_").split("_") if tok}
        if role_tokens & {"OWNER", "INSTRUCTOR", "TA"}:
            return True

    owned_course_id = (
        await session.execute(
            select(CourseModel.id).where(CourseModel.owner_id == user.id).limit(1)
        )
    ).scalar_one_or_none()
    if owned_course_id is not None:
        return True

    collab_id = (
        await session.execute(
            select(CourseCollaboratorModel.id)
            .where(CourseCollaboratorModel.user_id == user.id)
            .limit(1)
        )
    ).scalar_one_or_none()
    return collab_id is not None


async def enforce_studio_teaching_permission(
    session: AsyncSession,
    user: CurrentUserContext | None,
    detail: str = "Chỉ tài khoản Giảng viên, Trợ giảng hoặc nhân sự Tổ chức đối tác mới có quyền thực hiện thao tác này.",
) -> None:
    """Enforces that the user holds Studio teaching/authoring permission."""
    if not await has_studio_teaching_permission(session, user):
        raise PermissionError(detail)
