"""Application Use Case for LearningItem Revision review workflow on PUBLISHED courses."""

import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from src.modules.catalog.application.helpers import verify_catalog_course_ownership
from src.modules.catalog.domain import (
    DEFAULT_REVISION_PAGE_SIZE,
    MAX_REVISION_PAGE_SIZE,
    ICatalogRepository,
    LearningItemRevision,
    LearningItemRevisionReviewedDomainEvent,
    LearningItemRevisionsPage,
)
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.modules.identity.domain import (
    INTERNAL_SYSTEM_ORG_ID,
    IOrganizationRepository,
)
from src.shared.auth import CurrentUser
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.event_bus import EventBus
from src.shared.permissions import (
    CoursePermission,
    OrgPermission,
    enforce_strict_organization_permission,
)

logger = logging.getLogger(__name__)


class ItemRevisionUseCase:
    """Use Case managing pending LearningItem content revisions and Admin/Org review."""

    def __init__(
        self,
        repo_factory: Callable[[Any], ICatalogRepository] | None = None,
        org_repo_factory: Callable[[Any], IOrganizationRepository] | None = None,
    ) -> None:
        self.repo_factory = repo_factory or (
            lambda session: SQLAlchemyCatalogRepository(session)
        )
        self.org_repo_factory = org_repo_factory

    async def list_course_item_revisions(
        self,
        course_id: str,
        current_user: CurrentUser | None = None,
    ) -> list[LearningItemRevision]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            course = await verify_catalog_course_ownership(
                repo=repo,
                course_id=course_id,
                user=current_user,
                action_name="xem đề xuất cập nhật học liệu",
                allow_read_only_pending=True,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
            )
            return await repo.list_course_item_revisions(course.id)

    async def cancel_learning_item_revision(
        self,
        revision_id: str,
        course_id: str,
        current_user: CurrentUser | None = None,
    ) -> bool:
        clean_rev_id = (revision_id or "").strip()
        if not clean_rev_id:
            raise ValueError("Mã đề xuất không được để trống.")

        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            course = await verify_catalog_course_ownership(
                repo=repo,
                course_id=course_id,
                user=current_user,
                action_name="hủy đề xuất cập nhật học liệu",
                required_permission=CoursePermission.MANAGE_CURRICULUM,
            )
            revision = await repo.get_item_revision_by_id(clean_rev_id)
            if not revision or revision.course_id != course.id:
                raise ValueError("Không tìm thấy đề xuất cập nhật học liệu.")

            revision.cancel()
            await repo.update_item_revision_status(revision, apply_to_live=False)
            return True

    async def list_pending_item_revisions(
        self,
        organization_id: str = "",
        page: int = 1,
        page_size: int = DEFAULT_REVISION_PAGE_SIZE,
        current_user: CurrentUser | None = None,
    ) -> LearningItemRevisionsPage:
        if not current_user or not current_user.id:
            raise PermissionError(
                "Chỉ Quản trị viên hệ thống hoặc Quản trị Tổ chức mới có quyền xem hàng đợi duyệt cập nhật học liệu."
            )

        clean_org_id = (organization_id or "").strip()
        safe_page = max(1, page or 1)
        safe_size = max(
            1,
            min(MAX_REVISION_PAGE_SIZE, page_size or DEFAULT_REVISION_PAGE_SIZE),
        )

        async with async_session_scope() as session:
            target_org_id = clean_org_id
            if clean_org_id:
                org_factory = getattr(self, "org_repo_factory", None)
                if org_factory is not None:
                    org = await org_factory(session).get_organization_by_id(
                        clean_org_id
                    )
                    if org is not None:
                        target_org_id = org.id
                if not current_user.is_admin:
                    await enforce_strict_organization_permission(
                        session,
                        current_user,
                        target_org_id,
                        required_permission=OrgPermission.MANAGE_COURSES,
                    )
            elif not current_user.is_admin:
                raise PermissionError(
                    "Chỉ Quản trị viên hệ thống mới có quyền xem toàn bộ hàng đợi duyệt cập nhật học liệu."
                )

            repo = self.repo_factory(session)
            return await repo.list_pending_item_revisions(
                organization_id=target_org_id,
                page=safe_page,
                page_size=safe_size,
            )

    async def review_learning_item_revision(
        self,
        revision_id: str,
        action: Any,
        rejection_reason: str = "",
        current_user: CurrentUser | None = None,
    ) -> LearningItemRevision:
        if not current_user or not current_user.id:
            raise PermissionError(
                "Chỉ Quản trị viên hệ thống hoặc Chủ sở hữu Tổ chức mới có quyền phê duyệt cập nhật học liệu."
            )

        clean_rev_id = (revision_id or "").strip()
        if not clean_rev_id:
            raise ValueError("Mã đề xuất không được để trống.")

        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            revision = await repo.get_item_revision_by_id(clean_rev_id)
            if not revision:
                raise ValueError("Không tìm thấy đề xuất cập nhật học liệu.")

            course = await repo.get_course_detail(revision.course_id)
            if not course:
                raise ValueError("Không tìm thấy khóa học liên quan.")

            if not current_user.is_admin:
                target_org_id = (getattr(course, "issuer_partner_id", "") or "").strip()
                if (
                    not target_org_id
                    and course.organization_id
                    and course.organization_id != INTERNAL_SYSTEM_ORG_ID
                ):
                    target_org_id = course.organization_id.strip()
                if not target_org_id:
                    raise PermissionError(
                        "Chỉ Quản trị viên hệ thống mới có quyền duyệt cập nhật học liệu của khóa học thuộc cộng đồng chung."
                    )
                await enforce_strict_organization_permission(
                    session,
                    current_user,
                    target_org_id,
                    required_permission=OrgPermission.MANAGE_COURSES,
                )

            now_iso = datetime.now(UTC).isoformat()
            action_str = str(action).upper()
            approved = False
            if action_str in ("APPROVE", "COURSE_REVIEW_ACTION_APPROVE", "1"):
                revision.approve(current_user.id, now_iso)
                approved = True
            elif action_str in ("REJECT", "COURSE_REVIEW_ACTION_REJECT", "2"):
                revision.reject(current_user.id, rejection_reason, now_iso)
            else:
                raise ValueError("Hành động kiểm duyệt không hợp lệ.")

            updated = await repo.update_item_revision_status(
                revision, apply_to_live=approved
            )

        if updated.submitted_by:
            try:
                await EventBus.publish(
                    LearningItemRevisionReviewedDomainEvent(
                        revision_id=updated.id,
                        course_id=updated.course_id,
                        course_title=updated.course_title,
                        item_id=updated.item_id,
                        item_title=updated.proposed_title
                        or (updated.current_item.title if updated.current_item else ""),
                        instructor_id=updated.submitted_by,
                        approved=approved,
                        rejection_reason=updated.rejection_reason,
                    )
                )
            except Exception:
                logger.exception(
                    "Failed to publish LearningItemRevisionReviewedDomainEvent for revision %s",
                    updated.id,
                )

        return updated
