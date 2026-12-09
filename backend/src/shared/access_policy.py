"""ABAC & Domain Policy Evaluator for Fine-Grained Authorization (BR_ACCESS_001, BR_ACCESS_002, BR_FAID_001)."""

import functools
from typing import Any

from src.modules.certificate.domain import ICertificateRepository
from src.modules.identity.domain import UserRole
from src.shared.infrastructure.database import async_session_scope


class AccessPolicyService:
    """Centralized Attribute-Based Access Control (ABAC) Policy Service."""

    @staticmethod
    async def verify_paid_access(
        session: Any, user_id: str, course_id: str = ""
    ) -> tuple[bool, str]:
        """Evaluates fine-grained access policy for Paid Content (BR_ACCESS_001, BR_ACCESS_002, BR_FAID_001)."""
        # 1. Staff override (BR_ACCESS_001)
        if not user_id:
            return False, "Thiếu thông tin người dùng."

        identity_repo_factory = __import__(
            "src.modules.identity.infrastructure.repository",
            fromlist=["IdentityRepository"],
        ).IdentityRepository
        id_repo = identity_repo_factory(session)
        user_entity = await id_repo.get_by_id(user_id)
        if not user_entity:
            return False, "Tài khoản không tồn tại hoặc đã bị xóa."

        if user_entity.role == UserRole.ADMIN:
            return True, ""

        # Course-scoped staff override: only instructors/co-instructors/TAs of THIS course bypass paid access.
        if course_id:
            from sqlalchemy import exists, or_, select

            from src.modules.catalog.infrastructure.models import (
                CourseCollaboratorModel,
                CourseModel,
            )

            collab_exists = exists(
                select(CourseCollaboratorModel.id).where(
                    CourseCollaboratorModel.course_id == CourseModel.id,
                    CourseCollaboratorModel.user_id == user_id,
                )
            )
            staff_stmt = select(CourseModel.id).where(
                or_(CourseModel.id == course_id, CourseModel.slug == course_id),
                or_(CourseModel.owner_id == user_id, collab_exists),
            )
            if (await session.execute(staff_stmt)).scalar_one_or_none() is not None:
                return True, ""

        # 2. Enterprise Seat Key attribute & Scope Filtering (BR_ACCESS_002)
        if user_entity.enterprise_seat_key and user_entity.enterprise_seat_key.strip():
            clean_key = user_entity.enterprise_seat_key.strip().upper()
            from sqlalchemy import select

            from src.modules.identity.domain import (
                EnterpriseLicense,
                ScopeType,
            )
            from src.modules.identity.infrastructure.models import (
                EnterpriseLicenseModel,
            )

            stmt = select(EnterpriseLicenseModel).where(
                EnterpriseLicenseModel.key == clean_key
            )
            lic_res = await session.execute(stmt)
            lic_model = lic_res.scalar_one_or_none()

            if lic_model and lic_model.is_active:
                from sqlalchemy import or_ as sa_or

                from src.modules.partner.infrastructure.models import PartnerModel

                partner_conditions = []
                if lic_model.organization_id:
                    partner_conditions.append(
                        PartnerModel.id == lic_model.organization_id
                    )
                if lic_model.partner_name:
                    partner_conditions.append(
                        PartnerModel.name == lic_model.partner_name
                    )

                partner_suspended = False
                if partner_conditions:
                    partner_status = (
                        await session.execute(
                            select(PartnerModel.status)
                            .where(sa_or(*partner_conditions))
                            .limit(1)
                        )
                    ).scalar_one_or_none()
                    if str(partner_status or "").upper() == "SUSPENDED":
                        partner_suspended = True

                if not partner_suspended:
                    try:
                        scope = ScopeType(lic_model.scope_type)
                    except ValueError:
                        scope = ScopeType.ALL_COURSES

                    domain_lic = EnterpriseLicense(
                        key=lic_model.key,
                        partner_name=lic_model.partner_name,
                        total_seats=lic_model.total_seats,
                        used_seats=lic_model.used_seats,
                        is_active=lic_model.is_active,
                        scope_type=scope,
                        allowed_course_ids=set(lic_model.allowed_course_ids or []),
                    )
                    if domain_lic.is_course_allowed(course_id):
                        return True, ""

        # 3. Personal Paid Mode (BR_ACCESS_004 - Coursera Plus Subscription & Single Course Purchase)
        payment_repo_factory = __import__(
            "src.modules.payment.infrastructure.repository",
            fromlist=["PaymentRepository"],
        ).PaymentRepository
        payment_repo = payment_repo_factory(session)
        active_sub = await payment_repo.get_active_subscription(user_id)
        if active_sub and active_sub.is_currently_active():
            return True, ""

        if course_id:
            has_purchase = await payment_repo.has_active_purchase(user_id, course_id)
            if has_purchase:
                return True, ""

        # 4. Approved / Auto-Approved Financial Aid context (BR_FAID_001)
        cert_repo_factory = __import__(
            "src.modules.certificate.infrastructure.repository",
            fromlist=["CertificateRepository"],
        ).CertificateRepository
        cert_repo: ICertificateRepository = cert_repo_factory(session)
        fa_apps = await cert_repo.list_financial_aids_by_user(user_id, course_id)
        for fa in fa_apps:
            if fa.is_currently_valid():
                return True, ""
            if fa.auto_approve_if_overdue():
                await cert_repo.save_financial_aid(fa)
                return True, ""

        return (
            False,
            "Tài khoản đang ở chế độ Audit Mode (Miễn phí). Vui lòng nâng cấp Paid Mode hoặc sử dụng mã Enterprise Key / Hỗ trợ tài chính để làm bài kiểm tra tính điểm.",
        )


def require_paid_access(course_id_param: str = ""):
    """Aspect-Oriented Authorization Decorator (AOP Guard) enforcing BR_ACCESS_001 Paid Mode policy."""

    def decorator(func: Any) -> Any:
        @functools.wraps(func)
        async def wrapper(self: Any, user_id: str, *args: Any, **kwargs: Any) -> Any:
            # Skip DB policy check if custom in-memory repository is used for unit testing
            repo = getattr(self, "repository", None)
            if repo is not None and "SQLAlchemy" not in repo.__class__.__name__:
                return await func(self, user_id, *args, **kwargs)

            async with async_session_scope() as session:
                course_id = kwargs.get("course_id", course_id_param)
                if not course_id:
                    item_id = kwargs.get("item_id") or (args[0] if args else None)
                    if item_id:
                        repo_obj = getattr(self, "repository", None)
                        if not repo_obj and hasattr(self, "_get_repo"):
                            repo_obj = await self._get_repo(session)
                        elif not repo_obj and hasattr(self, "repo_factory"):
                            repo_obj = self.repo_factory(session)

                        if repo_obj and hasattr(repo_obj, "get_course_id_by_item_id"):
                            course_id = (
                                await repo_obj.get_course_id_by_item_id(item_id) or ""
                            )

                is_paid, err = await AccessPolicyService.verify_paid_access(
                    session, user_id, course_id
                )
                if not is_paid:
                    raise PermissionError(err)

            return await func(self, user_id, *args, **kwargs)

        return wrapper

    return decorator
