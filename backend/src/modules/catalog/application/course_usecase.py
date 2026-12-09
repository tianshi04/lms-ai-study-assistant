import logging
from collections.abc import Callable
from typing import Any

from src.modules.catalog.application.helpers import verify_catalog_course_ownership
from src.modules.catalog.domain import (
    Category,
    Course,
    CourseStatus,
    ICatalogRepository,
    InstructorActivityTimeline,
    Specialization,
)
from src.modules.catalog.domain.constants import (
    DEFAULT_COURSE_PAGE_SIZE,
    DEFAULT_RECOMMENDED_COURSES_COUNT,
    DEFAULT_SPECIALIZATION_PARTNER_NAME,
    MAX_FOUNDATIONAL_COURSES_COUNT,
    MAX_SPECIALIZATION_LOGO_URL_LENGTH,
    MAX_SPECIALIZATION_PARTNER_NAME_LENGTH,
    MAX_SPECIALIZATION_SLUG_LENGTH,
    MAX_SPECIALIZATION_TITLE_LENGTH,
)
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
from src.shared.auth import CurrentUser
from src.shared.infrastructure.database import async_session_scope
from src.shared.permissions import (
    CoursePermission,
    OrgPermission,
    enforce_organization_permission,
    enforce_strict_organization_permission,
)

logger = logging.getLogger(__name__)


class CourseUseCase:
    """Application Use Case for Course lifecycle, search, management, and categories."""

    def __init__(
        self,
        repo_factory: Callable[[Any], ICatalogRepository] | None = None,
    ) -> None:
        self.repo_factory = repo_factory or (
            lambda session: SQLAlchemyCatalogRepository(session)
        )

    async def _verify_ownership(
        self,
        repo: ICatalogRepository,
        course_id: str,
        user: CurrentUser | None,
        action_name: str = "quản lý khóa học",
        allow_read_only_pending: bool = False,
        required_permission: CoursePermission | None = None,
        disallow_published_mutation: bool = False,
    ):
        return await verify_catalog_course_ownership(
            repo=repo,
            course_id=course_id,
            user=user,
            action_name=action_name,
            allow_read_only_pending=allow_read_only_pending,
            required_permission=required_permission,
            disallow_published_mutation=disallow_published_mutation,
        )

    async def submit_course_for_launch(
        self, course_id: str, current_user: CurrentUser | None = None
    ) -> Course:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "nộp khóa học phê duyệt",
                allow_read_only_pending=True,
                required_permission=CoursePermission.SUBMIT_LAUNCH,
            )
            course = await repo.get_course_detail(course_id)
            if not course:
                raise ValueError("Không tìm thấy khóa học.")

            course.submit_for_launch()
            updated = await repo.update_course_status(
                course.id, course.status, course.rejection_reason
            )
            return updated or course

    async def review_course(
        self,
        course_id: str,
        action: Any,
        rejection_reason: str = "",
        current_user: CurrentUser | None = None,
    ) -> Course:
        if not current_user or not current_user.id:
            raise PermissionError(
                "Chỉ Quản trị viên hệ thống hoặc Chủ sở hữu Tổ chức mới có quyền phê duyệt/từ chối khóa học."
            )

        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            course = await repo.get_course_detail(course_id)
            if not course:
                raise ValueError("Không tìm thấy khóa học.")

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
                        "Chỉ Quản trị viên hệ thống mới có quyền phê duyệt/từ chối khóa học thuộc cộng đồng chung."
                    )
                await enforce_strict_organization_permission(
                    session,
                    current_user,
                    target_org_id,
                    required_permission=OrgPermission.MANAGE_COURSES,
                )

            action_str = str(action).upper()
            if action_str in ("APPROVE", "COURSE_REVIEW_ACTION_APPROVE", "1"):
                course.approve()
            elif action_str in ("REJECT", "COURSE_REVIEW_ACTION_REJECT", "2"):
                course.reject(rejection_reason)
            else:
                raise ValueError("Hành động kiểm duyệt không hợp lệ.")

            updated = await repo.update_course_status(
                course.id, course.status, course.rejection_reason
            )
            return updated or course

    async def list_courses(
        self,
        page_size: int = DEFAULT_COURSE_PAGE_SIZE,
        page_token: str = "",
        search_query: str = "",
        subject: str = "",
        level: str = "",
        sort_by: str = "",
        organization_id: str | None = None,
        status_filter: Any = "",
    ) -> tuple[list[Course], str]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.list_courses(
                page_size,
                page_token,
                search_query,
                subject,
                level,
                sort_by,
                status_filter,
                organization_id=organization_id,
            )

    async def list_instructor_courses(
        self,
        instructor_id: str,
        page_size: int = 50,
        page_token: str = "",
        status_filter: str | CourseStatus | None = None,
    ) -> tuple[list[Course], str]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.list_instructor_courses(
                instructor_id=instructor_id,
                page_size=page_size,
                page_token=page_token,
                status_filter=status_filter,
            )

    async def get_course_detail(self, course_id: str) -> Course | None:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.get_course_detail(course_id)

    async def get_course_recommendations(
        self, course_id: str, target_count: int = DEFAULT_RECOMMENDED_COURSES_COUNT
    ) -> tuple[list[Course], list[tuple[Course, str, float]]]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.get_course_recommendations(course_id, target_count)

    async def get_specialization(
        self, specialization_id: str
    ) -> tuple[Specialization | None, list[Course]]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.get_specialization(specialization_id)

    async def get_specialization_for_course(
        self, course_id: str
    ) -> Specialization | None:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.get_specialization_for_course(course_id)

    async def list_specializations(
        self,
        page_size: int = 20,
        page_token: str = "",
        search_query: str = "",
    ) -> tuple[list[Specialization], str]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.list_public_specializations(
                page_size=page_size,
                page_token=page_token,
                search_query=search_query,
            )

    @staticmethod
    def _validate_specialization_fields(
        title: str,
        partner_name: str,
        partner_logo_url: str,
        slug: str = "",
    ) -> None:
        clean_title = (title or "").strip()
        if not clean_title:
            raise ValueError("Tên Chuyên ngành không được để trống.")
        if len(clean_title) > MAX_SPECIALIZATION_TITLE_LENGTH:
            raise ValueError(
                f"Tên Chuyên ngành không được vượt quá {MAX_SPECIALIZATION_TITLE_LENGTH} ký tự."
            )
        if len((partner_name or "").strip()) > MAX_SPECIALIZATION_PARTNER_NAME_LENGTH:
            raise ValueError(
                f"Tên tổ chức / đối tác không được vượt quá {MAX_SPECIALIZATION_PARTNER_NAME_LENGTH} ký tự."
            )
        if len((partner_logo_url or "").strip()) > MAX_SPECIALIZATION_LOGO_URL_LENGTH:
            raise ValueError(
                f"Đường dẫn logo đối tác không được vượt quá {MAX_SPECIALIZATION_LOGO_URL_LENGTH} ký tự."
            )
        if len((slug or "").strip()) > MAX_SPECIALIZATION_SLUG_LENGTH:
            raise ValueError(
                f"Đường dẫn tĩnh (slug) Chuyên ngành không được vượt quá {MAX_SPECIALIZATION_SLUG_LENGTH} ký tự."
            )

    async def create_specialization(
        self,
        title: str,
        slug: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        course_ids: list[str],
        organization_id: str = "partner_community",
        current_user: CurrentUser | None = None,
    ) -> Specialization:
        self._validate_specialization_fields(
            title=title,
            partner_name=partner_name,
            partner_logo_url=partner_logo_url,
            slug=slug,
        )
        course_ids = list(dict.fromkeys(course_ids or []))
        if not course_ids or len(course_ids) < 1:
            raise ValueError("Chuyên ngành phải bao gồm ít nhất 1 khóa học.")

        owner_id = current_user.id if current_user else ""
        if not owner_id:
            raise PermissionError(
                "Bạn cần đăng nhập với vai trò Giảng viên để tạo Chuyên ngành."
            )

        async with async_session_scope() as session:
            target_org_id = organization_id or INTERNAL_SYSTEM_ORG_ID
            if current_user:
                if target_org_id == INTERNAL_SYSTEM_ORG_ID:
                    if not (current_user.is_instructor or current_user.is_admin):
                        raise PermissionError(
                            "Chỉ Giảng viên hoặc Quản trị viên mới có quyền tạo khóa học cộng đồng."
                        )
                else:
                    await enforce_organization_permission(
                        session,
                        current_user,
                        target_org_id,
                        required_permission=OrgPermission.CREATE_COURSE,
                    )
            repo = self.repo_factory(session)
            for cid in course_ids:
                course = await repo.get_course_detail(cid)
                if not course:
                    raise ValueError(f"Khóa học với mã {cid} không tồn tại.")
                if (
                    not (current_user and current_user.is_admin)
                    and course.owner_id != owner_id
                    and owner_id not in (course.co_instructor_ids or [])
                ):
                    raise PermissionError(
                        f"Bạn không có quyền quản lý khóa học '{course.title}'."
                    )
                if course.status != CourseStatus.PUBLISHED:
                    raise ValueError(
                        f"Khóa học '{course.title}' chưa được xuất bản nên không thể thêm vào Chuyên ngành."
                    )

            return await repo.create_specialization(
                title=title.strip(),
                description=description.strip(),
                partner_name=partner_name.strip()
                or DEFAULT_SPECIALIZATION_PARTNER_NAME,
                partner_logo_url=partner_logo_url.strip(),
                course_ids=course_ids,
                owner_id=owner_id,
                organization_id=organization_id or "partner_community",
                slug=slug.strip(),
            )

    async def list_instructor_specializations(
        self,
        current_user: CurrentUser | None = None,
        page_size: int = 50,
        page_token: str = "",
    ) -> tuple[list[Specialization], str]:
        owner_id = current_user.id if current_user else ""
        if not owner_id:
            raise PermissionError("Yêu cầu xác thực tài khoản giảng viên.")
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.list_instructor_specializations(
                owner_id=owner_id,
                page_size=page_size,
                page_token=page_token,
            )

    async def update_specialization(
        self,
        specialization_id: str,
        title: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        course_ids: list[str],
        current_user: CurrentUser | None = None,
    ) -> Specialization:
        owner_id = current_user.id if current_user else ""
        if not owner_id:
            raise PermissionError("Yêu cầu xác thực tài khoản giảng viên.")
        self._validate_specialization_fields(
            title=title,
            partner_name=partner_name,
            partner_logo_url=partner_logo_url,
        )
        course_ids = list(dict.fromkeys(course_ids or []))
        if not course_ids or len(course_ids) < 1:
            raise ValueError("Chuyên ngành phải bao gồm ít nhất 1 khóa học.")

        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            existing_spec, _ = await repo.get_specialization(
                specialization_id, published_only=False
            )
            if not existing_spec:
                raise ValueError("Không tìm thấy Chuyên ngành cần cập nhật.")
            if (
                not (current_user and current_user.is_admin)
                and getattr(existing_spec, "owner_id", "") != owner_id
            ):
                raise PermissionError("Bạn không có quyền chỉnh sửa Chuyên ngành này.")

            for cid in course_ids:
                course = await repo.get_course_detail(cid)
                if not course:
                    raise ValueError(f"Khóa học với mã {cid} không tồn tại.")
                if (
                    not (current_user and current_user.is_admin)
                    and course.owner_id != owner_id
                    and owner_id not in (course.co_instructor_ids or [])
                ):
                    raise PermissionError(
                        f"Bạn không có quyền quản lý khóa học '{course.title}'."
                    )
                if course.status != CourseStatus.PUBLISHED:
                    raise ValueError(
                        f"Khóa học '{course.title}' chưa được xuất bản nên không thể thêm vào Chuyên ngành."
                    )

            updated = await repo.update_specialization(
                specialization_id=specialization_id,
                title=title.strip(),
                description=description.strip(),
                partner_name=partner_name.strip()
                or DEFAULT_SPECIALIZATION_PARTNER_NAME,
                partner_logo_url=partner_logo_url.strip(),
                course_ids=course_ids,
            )
            if not updated:
                raise ValueError("Cập nhật Chuyên ngành thất bại.")
            return updated

    async def delete_specialization(
        self,
        specialization_id: str,
        current_user: CurrentUser | None = None,
    ) -> bool:
        owner_id = current_user.id if current_user else ""
        if not owner_id:
            raise PermissionError("Yêu cầu xác thực tài khoản giảng viên.")
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            existing_spec, _ = await repo.get_specialization(
                specialization_id, published_only=False
            )
            if not existing_spec:
                return False
            if (
                not (current_user and current_user.is_admin)
                and getattr(existing_spec, "owner_id", "") != owner_id
            ):
                raise PermissionError("Bạn không có quyền xóa Chuyên ngành này.")
            return await repo.delete_specialization(specialization_id, owner_id)

    async def list_foundational_course_candidates(
        self,
        current_user_id: str,
        course_id: str = "",
        search_query: str = "",
        page_size: int = 10,
        page_token: str = "",
    ) -> tuple[list[Course], str]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.list_foundational_course_candidates(
                current_user_id=current_user_id,
                course_id=course_id,
                search_query=search_query,
                page_size=page_size,
                page_token=page_token,
            )

    async def create_course(
        self,
        title: str,
        slug: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        subject: str = "",
        level: str = "",
        owner_id: str = "",
        financial_aid_enabled: bool = True,
        organization_id: str = "partner_community",
        foundational_course_ids: list[str] | None = None,
        current_user: CurrentUser | None = None,
    ) -> Course:
        if (
            foundational_course_ids
            and len(foundational_course_ids) > MAX_FOUNDATIONAL_COURSES_COUNT
        ):
            raise ValueError(
                f"Số lượng môn học nền tảng tối đa được phép là {MAX_FOUNDATIONAL_COURSES_COUNT}."
            )

        async with async_session_scope() as session:
            target_org_id = organization_id or INTERNAL_SYSTEM_ORG_ID
            if current_user:
                if target_org_id == INTERNAL_SYSTEM_ORG_ID:
                    if not (current_user.is_instructor or current_user.is_admin):
                        raise PermissionError(
                            "Chỉ Giảng viên hoặc Quản trị viên mới có quyền tạo khóa học cộng đồng."
                        )
                else:
                    await enforce_organization_permission(
                        session,
                        current_user,
                        target_org_id,
                        required_permission=OrgPermission.CREATE_COURSE,
                    )
            repo = self.repo_factory(session)
            course = await repo.create_course(
                title=title,
                slug=slug,
                description=description,
                partner_name=partner_name,
                partner_logo_url=partner_logo_url,
                subject=subject,
                level=level,
                owner_id=owner_id,
                financial_aid_enabled=financial_aid_enabled,
                organization_id=organization_id or "partner_community",
                foundational_course_ids=foundational_course_ids,
            )
            logger.info(
                "Created course %s by owner %s",
                course.id if hasattr(course, "id") else title,
                owner_id,
            )
            return course

    async def update_course(
        self,
        course_id: str,
        title: str,
        description: str,
        partner_name: str,
        partner_logo_url: str,
        subject: str = "",
        level: str = "",
        financial_aid_enabled: bool = True,
        foundational_course_ids: list[str] | None = None,
        current_user: CurrentUser | None = None,
    ) -> Course | None:
        if (
            foundational_course_ids
            and len(foundational_course_ids) > MAX_FOUNDATIONAL_COURSES_COUNT
        ):
            raise ValueError(
                f"Số lượng môn học nền tảng tối đa được phép là {MAX_FOUNDATIONAL_COURSES_COUNT}."
            )

        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "chỉnh sửa khóa học",
                required_permission=CoursePermission.EDIT_DETAILS,
            )
            return await repo.update_course(
                course_id=course_id,
                title=title,
                description=description,
                partner_name=partner_name,
                partner_logo_url=partner_logo_url,
                subject=subject,
                level=level,
                financial_aid_enabled=financial_aid_enabled,
                foundational_course_ids=foundational_course_ids,
            )

    async def delete_course(
        self, course_id: str, current_user: CurrentUser | None = None
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "xóa khóa học",
                required_permission=CoursePermission.DELETE_COURSE,
                disallow_published_mutation=True,
            )
            return await repo.delete_course(course_id)

    async def get_instructor_activity_timeline(
        self,
        course_id: str = "",
        date_range: str = "7d",
        start_date: str = "",
        end_date: str = "",
        learner_filter: str = "all",
        current_user: CurrentUser | None = None,
    ) -> InstructorActivityTimeline:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            if course_id:
                await self._verify_ownership(
                    repo, course_id, current_user, "xem thống kê hoạt động"
                )
                real_id = await repo.get_course_id_by_slug_or_id(course_id)
                course_ids = [real_id]
            else:
                instructor_id = current_user.id if current_user else ""
                courses, _ = await repo.list_instructor_courses(
                    instructor_id=instructor_id, page_size=200
                )
                course_ids = [c.id for c in courses]

            return await repo.get_instructor_activity_timeline(
                course_ids=course_ids,
                date_range=date_range,
                start_date=start_date,
                end_date=end_date,
                learner_filter=learner_filter,
            )

    async def get_instructor_analytics(
        self, course_id: str, current_user: CurrentUser | None = None
    ):
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo, course_id, current_user, "xem báo cáo lớp học"
            )
            return await repo.get_instructor_analytics(course_id=course_id)

    async def get_instructor_student_dossier(
        self,
        course_id: str,
        student_id: str,
        current_user: CurrentUser | None = None,
    ):
        if not course_id or not student_id:
            raise ValueError("Thiếu mã khóa học hoặc mã học viên.")
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "xem hồ sơ học tập học viên",
                allow_read_only_pending=True,
                required_permission=CoursePermission.GRADE_ASSESSMENTS,
            )
            return await repo.get_instructor_student_dossier(
                course_id=course_id, student_id=student_id
            )

    async def list_categories(self, type_filter: str = "") -> list[Category]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.list_categories(type_filter)

    async def create_category(self, name: str, category_type: str) -> Category:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.create_category(name, category_type)

    async def delete_category(self, category_id: str) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.delete_category(category_id)

    async def record_course_search(
        self,
        user_id: str,
        query: str,
        filters_json: str = "",
        result_count: int = 0,
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.record_search_query(
                user_id=user_id,
                query=query,
                filters_json=filters_json,
                result_count=result_count,
            )
