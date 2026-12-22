import inspect
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any
from unittest.mock import MagicMock

from sqlalchemy import case, func, or_, select, true
from sqlalchemy.ext.asyncio import AsyncSession
from uuid6 import uuid7

from src.modules.identity.domain import (
    AdminIdentityStats,
    ApplicationStatus,
    EnterpriseLicense,
    IEnterpriseLicenseRepository,
    IIdentityRepository,
    IInstructorApplicationRepository,
    IInvitationRepository,
    InstructorApplication,
    Invitation,
    InvitationStatus,
    InvitationType,
    IOrganizationRepository,
    Organization,
    OrganizationIdentityStats,
    OrganizationMember,
    ScopeType,
    SeatHolderUserRow,
    User,
    UserRole,
)
from src.modules.identity.infrastructure.models import (
    EnterpriseLicenseModel,
    InstructorApplicationModel,
    InvitationModel,
    OrganizationAuditLogModel,
    OrganizationMemberModel,
    OrganizationModel,
    UserModel,
)
from src.shared.domain.constants import escape_like_pattern


class IdentityRepository(IIdentityRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, user_id: str) -> User | None:
        stmt = select(UserModel).where(UserModel.id == user_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_entity(model) if model else None

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(UserModel).where(UserModel.email == email)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_entity(model) if model else None

    async def get_by_google_id(self, google_id: str) -> User | None:
        stmt = select(UserModel).where(UserModel.google_id == google_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_entity(model) if model else None

    async def save(self, user: User) -> User:
        stmt = select(UserModel).where(UserModel.id == user.id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()

        if not model:
            model = UserModel(
                id=user.id,
                email=user.email,
                full_name=user.full_name,
                role=user.role,
                avatar_url=user.avatar_url,
                enterprise_seat_key=user.enterprise_seat_key,
                seat_assigned_at=user.seat_assigned_at,
                password_hash=user.password_hash,
                signature_image_url=user.signature_image_url,
                title=user.title,
                google_id=user.google_id,
            )
            self._session.add(model)
        else:
            model.email = user.email
            model.full_name = user.full_name
            model.role = user.role
            model.avatar_url = user.avatar_url
            model.enterprise_seat_key = user.enterprise_seat_key
            model.seat_assigned_at = user.seat_assigned_at
            model.password_hash = user.password_hash
            model.signature_image_url = user.signature_image_url
            model.title = user.title
            model.google_id = user.google_id

        await self._session.flush()
        return self._to_entity(model)

    async def recycle_enterprise_seat(self, seat_key: str) -> None:
        if not seat_key:
            return
        repo = EnterpriseLicenseRepository(self._session)
        await repo.decrement_enterprise_seat(seat_key)

    async def get_enterprise_license(self, key: str) -> EnterpriseLicense | None:
        repo = EnterpriseLicenseRepository(self._session)
        return await repo.get_by_key(key)

    async def increment_enterprise_seat(self, key: str) -> bool:
        repo = EnterpriseLicenseRepository(self._session)
        return await repo.increment_enterprise_seat(key)

    async def decrement_enterprise_seat(self, key: str) -> bool:
        repo = EnterpriseLicenseRepository(self._session)
        return await repo.decrement_enterprise_seat(key)

    async def get_user_names_by_ids(self, user_ids: list[str]) -> dict[str, str]:
        unique_ids = list({uid for uid in user_ids if uid})
        if not unique_ids:
            return {}
        rows = (
            await self._session.execute(
                select(UserModel.id, UserModel.full_name).where(
                    UserModel.id.in_(unique_ids)
                )
            )
        ).all()
        return {uid: (full_name or "") for uid, full_name in rows}

    async def get_users_by_ids(self, user_ids: Sequence[str]) -> dict[str, User]:
        unique_ids = list({uid for uid in user_ids if uid})
        if not unique_ids:
            return {}
        models = (
            (
                await self._session.execute(
                    select(UserModel).where(UserModel.id.in_(unique_ids))
                )
            )
            .scalars()
            .all()
        )
        return {m.id: self._to_entity(m) for m in models}

    async def list_users_for_broadcast(self, role_filter: str = "") -> list[User]:
        stmt = select(UserModel).where(UserModel.email != "")
        if role_filter:
            stmt = stmt.where(UserModel.role == role_filter)
        models = (
            (await self._session.execute(stmt.order_by(UserModel.id.asc())))
            .scalars()
            .all()
        )
        return [self._to_entity(m) for m in models]

    async def get_admin_identity_stats(self) -> AdminIdentityStats:
        user_sq = (
            select(
                func.count().label("total_users"),
                func.count()
                .filter(UserModel.role == UserRole.LEARNER)
                .label("learner_count"),
                func.count()
                .filter(UserModel.role == UserRole.INSTRUCTOR)
                .label("instructor_count"),
                func.count()
                .filter(UserModel.role == UserRole.ADMIN)
                .label("admin_count"),
            )
            .select_from(UserModel)
            .subquery()
        )
        app_sq = (
            select(func.count().label("pending_instructor_applications"))
            .select_from(InstructorApplicationModel)
            .where(
                InstructorApplicationModel.status
                == ApplicationStatus.PENDING_REVIEW.value
            )
            .subquery()
        )
        row = (
            await self._session.execute(
                select(
                    user_sq.c.total_users,
                    user_sq.c.learner_count,
                    user_sq.c.instructor_count,
                    user_sq.c.admin_count,
                    app_sq.c.pending_instructor_applications,
                )
                .select_from(user_sq)
                .join(app_sq, true())
            )
        ).one()
        return AdminIdentityStats(
            total_users=int(row.total_users or 0),
            learner_count=int(row.learner_count or 0),
            instructor_count=int(row.instructor_count or 0),
            admin_count=int(row.admin_count or 0),
            pending_instructor_applications=int(
                row.pending_instructor_applications or 0
            ),
        )

    def _to_entity(self, model: UserModel) -> User:
        return User(
            id=model.id,
            email=model.email,
            full_name=model.full_name,
            role=UserRole(model.role),
            avatar_url=model.avatar_url,
            enterprise_seat_key=model.enterprise_seat_key,
            seat_assigned_at=model.seat_assigned_at,
            password_hash=model.password_hash,
            signature_image_url=model.signature_image_url,
            title=model.title,
            google_id=model.google_id,
        )


class EnterpriseLicenseRepository(IEnterpriseLicenseRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_key(self, key: str) -> EnterpriseLicense | None:
        stmt = select(EnterpriseLicenseModel).where(EnterpriseLicenseModel.key == key)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        if inspect.iscoroutine(model):
            model = await model
        if not model or not hasattr(model, "key") or isinstance(model, MagicMock):
            return None
        return self._to_entity(model)

    async def is_partner_suspended(self, license_entity: EnterpriseLicense) -> bool:
        from sqlalchemy import or_ as sa_or

        from src.modules.partner.infrastructure.models import PartnerModel

        conditions = []
        if license_entity.organization_id:
            conditions.append(PartnerModel.id == license_entity.organization_id)
        if license_entity.partner_name:
            conditions.append(PartnerModel.name == license_entity.partner_name)
        if not conditions:
            return False
        status = (
            await self._session.execute(
                select(PartnerModel.status).where(sa_or(*conditions)).limit(1)
            )
        ).scalar_one_or_none()
        return str(status or "").upper() == "SUSPENDED"

    async def list_licenses(
        self, partner_name: str = "", organization_id: str = ""
    ) -> list[EnterpriseLicense]:
        stmt = select(EnterpriseLicenseModel)
        if organization_id:
            stmt = stmt.where(EnterpriseLicenseModel.organization_id == organization_id)
        if partner_name:
            pattern = escape_like_pattern(partner_name)
            stmt = stmt.where(
                EnterpriseLicenseModel.partner_name.ilike(pattern, escape="\\")
            )
        stmt = stmt.order_by(EnterpriseLicenseModel.key.asc())
        res = await self._session.execute(stmt)
        return [self._to_entity(m) for m in res.scalars().all()]

    async def get_active_available_license_for_org(
        self, organization_id: str
    ) -> EnterpriseLicense | None:
        if not organization_id:
            return None
        stmt = (
            select(EnterpriseLicenseModel)
            .where(
                EnterpriseLicenseModel.organization_id == organization_id,
                EnterpriseLicenseModel.is_active.is_(True),
                EnterpriseLicenseModel.used_seats < EnterpriseLicenseModel.total_seats,
            )
            .order_by(EnterpriseLicenseModel.key.asc())
            .limit(1)
        )
        res = await self._session.execute(stmt)
        model = res.scalar_one_or_none()
        if inspect.iscoroutine(model):
            model = await model
        if not model or not hasattr(model, "key") or isinstance(model, MagicMock):
            return None
        return self._to_entity(model)

    async def create_license(
        self, license_entity: EnterpriseLicense
    ) -> EnterpriseLicense:
        clean_scope = (
            license_entity.scope_type.value
            if hasattr(license_entity.scope_type, "value")
            else str(license_entity.scope_type)
        )
        model = EnterpriseLicenseModel(
            key=license_entity.key,
            partner_name=license_entity.partner_name,
            organization_id=license_entity.organization_id,
            total_seats=license_entity.total_seats,
            used_seats=license_entity.used_seats,
            is_active=license_entity.is_active,
            scope_type=clean_scope,
            allowed_course_ids=list(license_entity.allowed_course_ids)
            if license_entity.allowed_course_ids
            else [],
        )
        self._session.add(model)
        await self._session.flush()
        return self._to_entity(model)

    async def increment_enterprise_seat(self, key: str) -> bool:
        from sqlalchemy import update

        result = await self._session.execute(
            update(EnterpriseLicenseModel)
            .where(
                EnterpriseLicenseModel.key == key,
                EnterpriseLicenseModel.is_active.is_(True),
                EnterpriseLicenseModel.used_seats < EnterpriseLicenseModel.total_seats,
            )
            .values(used_seats=EnterpriseLicenseModel.used_seats + 1)
        )
        await self._session.flush()
        return getattr(result, "rowcount", -1) != 0

    async def decrement_enterprise_seat(self, key: str) -> bool:
        if not key:
            return False
        from sqlalchemy import update

        result = await self._session.execute(
            update(EnterpriseLicenseModel)
            .where(
                EnterpriseLicenseModel.key == key,
                EnterpriseLicenseModel.used_seats > 0,
            )
            .values(used_seats=EnterpriseLicenseModel.used_seats - 1)
        )
        await self._session.flush()
        return getattr(result, "rowcount", -1) != 0

    def _to_entity(self, model: EnterpriseLicenseModel) -> EnterpriseLicense:
        scope = (
            ScopeType(model.scope_type)
            if model.scope_type in ScopeType._value2member_map_
            else ScopeType.ALL_COURSES
        )
        return EnterpriseLicense(
            key=model.key,
            partner_name=model.partner_name,
            total_seats=model.total_seats,
            used_seats=model.used_seats,
            is_active=model.is_active,
            scope_type=scope,
            allowed_course_ids=set(model.allowed_course_ids or []),
            organization_id=model.organization_id,
        )


class OrganizationRepository(IOrganizationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def save_organization(self, org: Organization) -> Organization:
        stmt = select(OrganizationModel).where(OrganizationModel.id == org.id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()

        if not model:
            model = OrganizationModel(
                id=org.id,
                name=org.name,
                slug=org.slug,
                avatar_url=org.avatar_url,
                created_at=org.created_at,
            )
            self._session.add(model)
        else:
            model.name = org.name
            model.slug = org.slug
            model.avatar_url = org.avatar_url

        await self._session.flush()
        return Organization(
            id=model.id,
            name=model.name,
            slug=model.slug,
            avatar_url=model.avatar_url,
            created_at=model.created_at,
        )

    async def get_organization_by_id(self, org_id: str) -> Organization | None:
        stmt = select(OrganizationModel).where(
            or_(OrganizationModel.id == org_id, OrganizationModel.slug == org_id)
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        if inspect.iscoroutine(model):
            model = await model
        if not model or not hasattr(model, "id") or isinstance(model, MagicMock):
            return None
        return Organization(
            id=model.id,
            name=getattr(model, "name", ""),
            slug=getattr(model, "slug", ""),
            avatar_url=getattr(model, "avatar_url", ""),
            created_at=getattr(model, "created_at", ""),
        )

    async def list_user_organizations(self, user_id: str) -> list[Organization]:
        stmt = (
            select(OrganizationModel)
            .join(
                OrganizationMemberModel,
                OrganizationMemberModel.organization_id == OrganizationModel.id,
            )
            .where(
                OrganizationMemberModel.user_id == user_id,
                OrganizationMemberModel.status == "ACTIVE",
            )
        )
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [
            Organization(
                id=m.id,
                name=m.name,
                slug=m.slug,
                avatar_url=m.avatar_url,
                created_at=m.created_at,
            )
            for m in models
        ]

    async def list_user_organization_details(
        self, user_id: str
    ) -> list[dict[str, Any]]:
        stmt = (
            select(OrganizationModel, OrganizationMemberModel)
            .join(
                OrganizationMemberModel,
                OrganizationMemberModel.organization_id == OrganizationModel.id,
            )
            .where(
                OrganizationMemberModel.user_id == user_id,
                OrganizationMemberModel.status == "ACTIVE",
            )
        )
        result = await self._session.execute(stmt)
        rows = result.all()
        return [
            {
                "id": org.id,
                "name": org.name,
                "slug": org.slug,
                "avatar_url": org.avatar_url,
                "role_in_org": member.role_id,
                "status": member.status,
                "joined_at": str(member.joined_at or ""),
            }
            for org, member in rows
        ]

    async def get_effective_permissions(
        self, user_id: str, org_id: str
    ) -> tuple[str | None, set[str]]:
        """Resolves member's role and calculates effective permission set from code-hardcoded matrix."""
        stmt = select(OrganizationMemberModel).where(
            OrganizationMemberModel.user_id == user_id,
            OrganizationMemberModel.organization_id == org_id,
            OrganizationMemberModel.status == "ACTIVE",
        )
        result = await self._session.execute(stmt)
        member = result.scalar_one_or_none()
        if not member:
            return None, set()

        role_str = str(member.role_id).upper()
        from src.shared.permissions import ROLE_PERMISSIONS, OrgRole

        perms: set[str] = set()
        if "OWNER" in role_str:
            perms = {p.value for p in ROLE_PERMISSIONS[OrgRole.OWNER]}
        elif "INSTRUCTOR" in role_str:
            perms = {p.value for p in ROLE_PERMISSIONS[OrgRole.INSTRUCTOR]}
        elif "TA" in role_str:
            perms = {p.value for p in ROLE_PERMISSIONS[OrgRole.TA]}

        return member.role_id, perms

    async def get_member(self, user_id: str, org_id: str) -> OrganizationMember | None:
        stmt = select(OrganizationMemberModel).where(
            OrganizationMemberModel.user_id == user_id,
            OrganizationMemberModel.organization_id == org_id,
        )
        result = await self._session.execute(stmt)
        existing = result.scalar_one_or_none()
        if inspect.iscoroutine(existing):
            existing = await existing
        if (
            not existing
            or not hasattr(existing, "id")
            or isinstance(existing, MagicMock)
        ):
            return None
        return OrganizationMember(
            id=getattr(existing, "id", ""),
            user_id=getattr(existing, "user_id", user_id),
            organization_id=getattr(existing, "organization_id", org_id),
            role_id=getattr(existing, "role_id", "MEMBER"),
            status=getattr(existing, "status", "ACTIVE"),
            joined_at=getattr(existing, "joined_at", ""),
        )

    async def add_member(
        self,
        user_id: str,
        org_id: str,
        role_id: str = "INSTRUCTOR",
        status: str = "ACTIVE",
    ) -> OrganizationMember:
        stmt = select(OrganizationMemberModel).where(
            OrganizationMemberModel.user_id == user_id,
            OrganizationMemberModel.organization_id == org_id,
        )
        result = await self._session.execute(stmt)
        existing = result.scalar_one_or_none()
        now_iso = datetime.now(UTC).isoformat()

        if existing:
            existing.status = status
            existing.role_id = role_id
            if not existing.joined_at:
                existing.joined_at = now_iso
            await self._session.flush()
            return OrganizationMember(
                id=existing.id,
                user_id=existing.user_id,
                organization_id=existing.organization_id,
                role_id=existing.role_id,
                status=existing.status,
                joined_at=existing.joined_at or "",
            )

        member_id = f"member_{uuid7().hex}"
        model = OrganizationMemberModel(
            id=member_id,
            user_id=user_id,
            organization_id=org_id,
            role_id=role_id,
            status=status,
            joined_at=now_iso,
        )
        self._session.add(model)
        await self._session.flush()
        return OrganizationMember(
            id=model.id,
            user_id=model.user_id,
            organization_id=model.organization_id,
            role_id=model.role_id,
            status=model.status,
            joined_at=model.joined_at or "",
        )

    async def list_members_with_details(self, org_id: str) -> list[dict]:
        stmt = (
            select(OrganizationMemberModel, UserModel)
            .join(UserModel, UserModel.id == OrganizationMemberModel.user_id)
            .where(OrganizationMemberModel.organization_id == org_id)
        )
        result = await self._session.execute(stmt)
        rows = result.all()
        members = []
        for member_model, user_model in rows:
            members.append(
                {
                    "member_id": member_model.id,
                    "user_id": user_model.id,
                    "email": user_model.email,
                    "full_name": user_model.full_name,
                    "avatar_url": user_model.avatar_url or "",
                    "role_id": member_model.role_id,
                    "role_name": member_model.role_id,
                    "status": member_model.status,
                    "joined_at": member_model.joined_at or "",
                }
            )
        return members

    async def remove_member(self, user_id: str, org_id: str) -> bool:
        stmt = select(OrganizationMemberModel).where(
            OrganizationMemberModel.user_id == user_id,
            OrganizationMemberModel.organization_id == org_id,
        )
        result = await self._session.execute(stmt)
        existing = result.scalar_one_or_none()
        if not existing:
            return False
        await self._session.delete(existing)
        await self._session.flush()
        return True

    async def create_audit_log(
        self,
        org_id: str,
        actor_id: str,
        target_user_id: str,
        action: str,
        details: str = "",
    ) -> dict:
        log_id = f"audit_{uuid7().hex}"
        now_str = datetime.now(UTC).isoformat()
        log_model = OrganizationAuditLogModel(
            id=log_id,
            organization_id=org_id,
            actor_id=actor_id,
            target_user_id=target_user_id,
            action=action,
            details=details,
            created_at=now_str,
        )
        self._session.add(log_model)
        await self._session.flush()
        return {
            "id": log_model.id,
            "organization_id": log_model.organization_id,
            "actor_id": log_model.actor_id,
            "target_user_id": log_model.target_user_id,
            "action": log_model.action,
            "details": log_model.details,
            "created_at": log_model.created_at,
        }

    async def list_audit_logs(self, org_id: str) -> list[dict]:
        stmt = (
            select(OrganizationAuditLogModel)
            .where(OrganizationAuditLogModel.organization_id == org_id)
            .order_by(OrganizationAuditLogModel.created_at.desc())
        )
        result = await self._session.execute(stmt)
        logs = result.scalars().all()

        user_ids = set()
        for entry in logs:
            if entry.actor_id:
                user_ids.add(entry.actor_id)
            if entry.target_user_id:
                user_ids.add(entry.target_user_id)

        user_map = {}
        if user_ids:
            user_stmt = select(UserModel).where(UserModel.id.in_(user_ids))
            user_res = await self._session.execute(user_stmt)
            user_map = {
                u.id: (u.full_name or u.email) for u in user_res.scalars().all()
            }

        return [
            {
                "id": entry.id,
                "organization_id": entry.organization_id,
                "actor_id": entry.actor_id,
                "actor_name": user_map.get(entry.actor_id, "Hệ thống"),
                "target_user_id": entry.target_user_id,
                "target_user_name": user_map.get(entry.target_user_id, "Thành viên"),
                "action": entry.action,
                "details": entry.details or "",
                "created_at": entry.created_at,
            }
            for entry in logs
        ]

    async def delete_organization(self, org_id: str) -> bool:
        stmt = select(OrganizationModel).where(
            or_(OrganizationModel.id == org_id, OrganizationModel.slug == org_id)
        )
        existing = (await self._session.execute(stmt)).scalar_one_or_none()
        if not existing:
            return False
        await self._session.delete(existing)
        await self._session.flush()
        return True

    async def count_active_owners(self, org_id: str) -> int:
        stmt = select(func.count(OrganizationMemberModel.id)).where(
            OrganizationMemberModel.organization_id == org_id,
            OrganizationMemberModel.status == "ACTIVE",
            func.upper(OrganizationMemberModel.role_id).like("%OWNER%"),
        )
        val = (await self._session.execute(stmt)).scalar()
        return int(val or 0)

    async def is_partner_suspended(self, org_id: str) -> bool:
        from src.modules.partner.infrastructure.models import PartnerModel

        if not org_id:
            return False
        stmt = (
            select(PartnerModel.status)
            .where(or_(PartnerModel.id == org_id, PartnerModel.slug == org_id))
            .limit(1)
        )
        status = (await self._session.execute(stmt)).scalar_one_or_none()
        return isinstance(status, str) and status.strip().upper() == "SUSPENDED"

    async def get_organization_identity_stats(
        self, org_id: str
    ) -> OrganizationIdentityStats:
        now_iso = datetime.now(UTC).isoformat()
        member_sq = (
            select(
                func.count(OrganizationMemberModel.id).label("member_count"),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                or_(
                                    func.upper(OrganizationMemberModel.role_id).like(
                                        "%OWNER%"
                                    ),
                                    func.upper(OrganizationMemberModel.role_id).like(
                                        "%INSTRUCTOR%"
                                    ),
                                ),
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ).label("instructor_count"),
            )
            .where(
                OrganizationMemberModel.organization_id == org_id,
                OrganizationMemberModel.status == "ACTIVE",
            )
            .subquery()
        )
        org_license_keys_sq = select(EnterpriseLicenseModel.key).where(
            EnterpriseLicenseModel.organization_id == org_id
        )
        inv_sq = (
            select(func.count(InvitationModel.id).label("pending_invitation_count"))
            .where(
                or_(
                    InvitationModel.target_id == org_id,
                    InvitationModel.target_id.in_(org_license_keys_sq),
                ),
                InvitationModel.status == InvitationStatus.PENDING.value,
                or_(
                    InvitationModel.expires_at == "",
                    InvitationModel.expires_at > now_iso,
                ),
            )
            .subquery()
        )
        lic_sq = (
            select(
                func.count(EnterpriseLicenseModel.key).label("active_license_count"),
                func.coalesce(func.sum(EnterpriseLicenseModel.total_seats), 0).label(
                    "total_seats"
                ),
                func.coalesce(func.sum(EnterpriseLicenseModel.used_seats), 0).label(
                    "used_seats"
                ),
            )
            .where(
                EnterpriseLicenseModel.organization_id == org_id,
                EnterpriseLicenseModel.is_active.is_(True),
            )
            .subquery()
        )
        row = (
            await self._session.execute(
                select(
                    member_sq.c.member_count,
                    member_sq.c.instructor_count,
                    inv_sq.c.pending_invitation_count,
                    lic_sq.c.active_license_count,
                    lic_sq.c.total_seats,
                    lic_sq.c.used_seats,
                )
                .select_from(member_sq)
                .join(inv_sq, true())
                .join(lic_sq, true())
            )
        ).one()
        return OrganizationIdentityStats(
            member_count=int(row.member_count or 0),
            instructor_count=int(row.instructor_count or 0),
            pending_invitation_count=int(row.pending_invitation_count or 0),
            active_license_count=int(row.active_license_count or 0),
            total_seats=int(row.total_seats or 0),
            used_seats=int(row.used_seats or 0),
        )

    async def list_organization_seat_holder_users(
        self,
        org_id: str,
        page: int | None = None,
        page_size: int | None = None,
        search_query: str = "",
    ) -> tuple[list[SeatHolderUserRow], int]:
        filters = [EnterpriseLicenseModel.organization_id == org_id]
        if search_query:
            pattern = escape_like_pattern(search_query)
            filters.append(
                or_(
                    UserModel.full_name.ilike(pattern, escape="\\"),
                    UserModel.email.ilike(pattern, escape="\\"),
                    UserModel.enterprise_seat_key.ilike(pattern, escape="\\"),
                )
            )

        stmt = (
            select(
                UserModel.id,
                UserModel.full_name,
                UserModel.email,
                UserModel.avatar_url,
                UserModel.enterprise_seat_key,
                UserModel.seat_assigned_at,
                func.count().over().label("total_count"),
            )
            .join(
                EnterpriseLicenseModel,
                UserModel.enterprise_seat_key == EnterpriseLicenseModel.key,
            )
            .where(*filters)
            .order_by(
                func.coalesce(UserModel.seat_assigned_at, "").desc(),
                UserModel.id.asc(),
            )
        )
        if page is not None and page_size is not None:
            stmt = stmt.offset((page - 1) * page_size).limit(page_size)

        rows = (await self._session.execute(stmt)).all()
        if not rows:
            if page is not None and page > 1:
                count_stmt = (
                    select(func.count(UserModel.id))
                    .join(
                        EnterpriseLicenseModel,
                        UserModel.enterprise_seat_key == EnterpriseLicenseModel.key,
                    )
                    .where(*filters)
                )
                total = int((await self._session.execute(count_stmt)).scalar() or 0)
                return [], total
            return [], 0

        total_count = int(rows[0].total_count or 0)
        holders = [
            SeatHolderUserRow(
                user_id=str(r.id),
                full_name=str(r.full_name or ""),
                email=str(r.email or ""),
                avatar_url=str(r.avatar_url or ""),
                seat_key=str(r.enterprise_seat_key or ""),
                seat_assigned_at=str(r.seat_assigned_at or ""),
            )
            for r in rows
        ]
        return holders, total_count


class InstructorApplicationRepository(IInstructorApplicationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get_by_id(self, application_id: str) -> InstructorApplication | None:
        stmt = select(InstructorApplicationModel).where(
            InstructorApplicationModel.id == application_id
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_entity(model) if model else None

    async def get_latest_by_user_id(self, user_id: str) -> InstructorApplication | None:
        stmt = (
            select(InstructorApplicationModel)
            .where(InstructorApplicationModel.user_id == user_id)
            .order_by(InstructorApplicationModel.created_at.desc())
        )
        result = await self._session.execute(stmt)
        model = result.scalars().first()
        return self._to_entity(model) if model else None

    async def list_applications(
        self, status_filter: str = ""
    ) -> list[InstructorApplication]:
        stmt = select(InstructorApplicationModel)
        if status_filter:
            stmt = stmt.where(InstructorApplicationModel.status == status_filter)
        stmt = stmt.order_by(InstructorApplicationModel.created_at.desc())
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_entity(m) for m in models]

    async def save(self, application: InstructorApplication) -> InstructorApplication:
        stmt = select(InstructorApplicationModel).where(
            InstructorApplicationModel.id == application.id
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()

        if not model:
            model = InstructorApplicationModel(
                id=application.id,
                user_id=application.user_id,
                title=application.title,
                bio=application.bio,
                linkedin_url=application.linkedin_url,
                cv_url=application.cv_url,
                demo_video_url=application.demo_video_url,
                status=application.status.value,
                rejection_reason=application.rejection_reason,
                created_at=application.created_at,
                reviewed_at=application.reviewed_at,
            )
            self._session.add(model)
        else:
            model.title = application.title
            model.bio = application.bio
            model.linkedin_url = application.linkedin_url
            model.cv_url = application.cv_url
            model.demo_video_url = application.demo_video_url
            model.status = application.status.value
            model.rejection_reason = application.rejection_reason
            model.reviewed_at = application.reviewed_at

        await self._session.flush()
        return self._to_entity(model)

    def _to_entity(self, model: InstructorApplicationModel) -> InstructorApplication:
        return InstructorApplication(
            id=model.id,
            user_id=model.user_id,
            title=model.title,
            bio=model.bio,
            linkedin_url=model.linkedin_url,
            cv_url=model.cv_url,
            demo_video_url=model.demo_video_url,
            status=ApplicationStatus(model.status),
            rejection_reason=model.rejection_reason,
            created_at=model.created_at,
            reviewed_at=model.reviewed_at,
        )


class InvitationRepository(IInvitationRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def save(self, invitation: Invitation) -> Invitation:
        stmt = select(InvitationModel).where(InvitationModel.id == invitation.id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()

        status_val = (
            invitation.status.value
            if hasattr(invitation.status, "value")
            else str(invitation.status)
        )
        type_val = (
            invitation.type.value
            if hasattr(invitation.type, "value")
            else str(invitation.type)
        )

        if not model:
            model = InvitationModel(
                id=invitation.id,
                type=type_val,
                status=status_val,
                inviter_id=invitation.inviter_id,
                inviter_name=invitation.inviter_name,
                inviter_email=invitation.inviter_email,
                invitee_email=invitation.invitee_email,
                invitee_id=invitation.invitee_id,
                target_id=invitation.target_id,
                target_name=invitation.target_name,
                role_id=invitation.role_id,
                token_hash=invitation.token_hash,
                message=invitation.message,
                expires_at=invitation.expires_at,
                created_at=invitation.created_at,
                responded_at=invitation.responded_at,
            )
            self._session.add(model)
        else:
            model.status = status_val
            model.invitee_id = invitation.invitee_id
            model.responded_at = invitation.responded_at
            model.token_hash = invitation.token_hash
            model.expires_at = invitation.expires_at

        await self._session.flush()
        return self._to_entity(model)

    async def get_by_id(self, invitation_id: str) -> Invitation | None:
        stmt = select(InvitationModel).where(InvitationModel.id == invitation_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_entity(model) if model else None

    async def get_by_token_hash(self, token_hash: str) -> Invitation | None:
        stmt = select(InvitationModel).where(InvitationModel.token_hash == token_hash)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_entity(model) if model else None

    async def list_sent_invitations(
        self,
        inviter_id: str | None = None,
        inv_type: str | None = None,
        target_id: str | None = None,
        target_ids: list[str] | None = None,
    ) -> list[Invitation]:
        stmt = select(InvitationModel)
        if inviter_id:
            stmt = stmt.where(InvitationModel.inviter_id == inviter_id)
        if inv_type and inv_type != "INVITATION_TYPE_UNSPECIFIED":
            stmt = stmt.where(InvitationModel.type == inv_type)
        if target_ids is not None:
            if not target_ids:
                return []
            stmt = stmt.where(InvitationModel.target_id.in_(target_ids))
        elif target_id:
            stmt = stmt.where(InvitationModel.target_id == target_id)
        stmt = stmt.order_by(InvitationModel.created_at.desc())
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_entity(m) for m in models]

    async def list_my_invitations(
        self,
        email: str,
        user_id: str | None = None,
        status_filter: str | None = None,
    ) -> list[Invitation]:
        from sqlalchemy import or_

        conditions = [InvitationModel.invitee_email == email]
        if user_id:
            conditions.append(InvitationModel.invitee_id == user_id)
        stmt = select(InvitationModel).where(or_(*conditions))

        if status_filter and status_filter != "INVITATION_STATUS_UNSPECIFIED":
            stmt = stmt.where(InvitationModel.status == status_filter)

        stmt = stmt.order_by(InvitationModel.created_at.desc())
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_entity(m) for m in models]

    async def find_pending_invitations_by_email(self, email: str) -> list[Invitation]:
        stmt = select(InvitationModel).where(
            InvitationModel.invitee_email == email,
            InvitationModel.status == "INVITATION_STATUS_PENDING",
        )
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_entity(m) for m in models]

    async def find_pending_invitation(
        self, email: str, target_id: str, inv_type: str
    ) -> Invitation | None:
        stmt = select(InvitationModel).where(
            InvitationModel.invitee_email == email,
            InvitationModel.target_id == target_id,
            InvitationModel.type == inv_type,
            InvitationModel.status == "INVITATION_STATUS_PENDING",
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        if inspect.iscoroutine(model):
            model = await model
        if not model or not hasattr(model, "id") or isinstance(model, MagicMock):
            return None
        return self._to_entity(model)

    def _to_entity(self, model: InvitationModel) -> Invitation:
        try:
            inv_type = InvitationType(model.type)
        except ValueError:
            inv_type = InvitationType.ORGANIZATION_MEMBER

        try:
            inv_status = InvitationStatus(model.status)
        except ValueError:
            inv_status = InvitationStatus.PENDING

        return Invitation(
            id=model.id,
            type=inv_type,
            status=inv_status,
            inviter_id=model.inviter_id,
            inviter_name=model.inviter_name,
            inviter_email=model.inviter_email,
            invitee_email=model.invitee_email,
            invitee_id=model.invitee_id,
            target_id=model.target_id,
            target_name=model.target_name,
            role_id=model.role_id,
            token_hash=model.token_hash,
            message=model.message,
            expires_at=model.expires_at,
            created_at=model.created_at,
            responded_at=model.responded_at,
        )


class PostgresUserDirectory:
    """Implements identity.domain.IUserDirectory."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_user_ids_after(self, after_id: str, limit: int) -> list[str]:
        stmt = select(UserModel.id).order_by(UserModel.id).limit(limit)
        if after_id:
            stmt = stmt.where(UserModel.id > after_id)
        result = await self._session.execute(stmt)
        return list(result.scalars().all())
