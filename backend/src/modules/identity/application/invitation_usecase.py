import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from uuid6 import uuid7

from src.modules.catalog.domain import ICatalogRepository
from src.modules.identity.domain import (
    DEFAULT_INVITATION_EXPIRATION_DAYS,
    Invitation,
    InvitationSentDomainEvent,
    InvitationStatus,
    InvitationType,
    UserRole,
    hash_invitation_token,
)
from src.modules.identity.infrastructure import repository as repo_module
from src.shared import permissions
from src.shared.auth import (
    CurrentUser,
)
from src.shared.infrastructure import database
from src.shared.infrastructure.event_bus import EventBus
from src.shared.permissions import (
    OrgPermission,
    OrgRole,
)

logger = logging.getLogger(__name__)


class InvitationUseCase:
    def __init__(
        self,
        catalog_repo_factory: Callable[[Any], ICatalogRepository] | None = None,
    ) -> None:
        self.catalog_repo_factory = catalog_repo_factory

    async def _resolve_target_org_id(
        self,
        org_repo: Any,
        user: CurrentUser | None,
        organization_id: str,
    ) -> str:
        clean_org_id = (organization_id or "").strip()
        if clean_org_id:
            org = await org_repo.get_organization_by_id(clean_org_id)
            if org:
                return org.id
            return clean_org_id
        if user:
            user_orgs = await org_repo.list_user_organizations(user.id)
            if user_orgs:
                return user_orgs[0].id
        return ""

    async def _verify_org_admin_permission(
        self,
        session: Any,
        user: CurrentUser | None,
        organization_id: str,
    ) -> None:
        await permissions.enforce_strict_organization_permission(
            session,
            user,
            organization_id,
            required_permission=OrgPermission.MANAGE_MEMBERS,
        )

    def _invitation_to_dict(self, inv: Invitation) -> dict:
        type_str = inv.type.value if hasattr(inv.type, "value") else str(inv.type)
        status_str = (
            inv.status.value if hasattr(inv.status, "value") else str(inv.status)
        )
        return {
            "id": inv.id,
            "type": type_str,
            "status": status_str,
            "inviter_id": inv.inviter_id,
            "inviter_name": inv.inviter_name,
            "inviter_email": inv.inviter_email,
            "invitee_email": inv.invitee_email,
            "invitee_id": inv.invitee_id or "",
            "target_id": inv.target_id,
            "target_name": inv.target_name,
            "role_id": inv.role_id,
            "token": "",
            "message": inv.message,
            "expires_at": inv.expires_at,
            "created_at": inv.created_at,
            "responded_at": inv.responded_at,
        }

    async def create_invitation(
        self,
        invitation_type: str,
        invitee_email: str,
        target_id: str,
        target_name: str = "",
        role_id: str = "",
        message: str = "",
        current_user: CurrentUser | None = None,
    ) -> dict:
        if not current_user:
            raise PermissionError("Yêu cầu đăng nhập để gửi lời mời.")

        invitee_email_clean = invitee_email.strip().lower()
        if not invitee_email_clean:
            raise ValueError("Email người nhận không được để trống.")

        async with database.async_session_scope() as session:
            inv_repo = repo_module.InvitationRepository(session)
            org_repo = repo_module.OrganizationRepository(session)
            user_repo = repo_module.IdentityRepository(session)

            inviter = await user_repo.get_by_id(current_user.id)
            inviter_id = current_user.id
            inviter_name = inviter.full_name if inviter else current_user.full_name
            inviter_email = inviter.email if inviter else current_user.email

            type_str = str(invitation_type).upper()
            if "ORGANIZATION" in type_str or type_str == "1":
                clean_role = (role_id or "INSTRUCTOR").upper().strip()
                if clean_role == "ORG_OWNER":
                    clean_role = OrgRole.OWNER.value
                if clean_role == OrgRole.OWNER.value:
                    if not current_user.is_admin:
                        raise PermissionError(
                            "Chỉ Quản trị viên hệ thống mới có quyền gửi lời mời vai trò Chủ sở hữu Tổ chức (OWNER)."
                        )
                else:
                    allowed_org_invite_roles = [
                        OrgRole.INSTRUCTOR.value,
                        OrgRole.MEMBER.value,
                    ]
                    if clean_role not in allowed_org_invite_roles:
                        raise ValueError(
                            f"Vai trò '{role_id}' không thuộc danh sách vai trò hợp lệ để mời vào Tổ chức ({', '.join(allowed_org_invite_roles)})."
                        )
                role_id = clean_role
                type_enum = InvitationType.ORGANIZATION_MEMBER
                target_org_id = await self._resolve_target_org_id(
                    org_repo, current_user, target_id
                )
                await self._verify_org_admin_permission(
                    session, current_user, target_org_id
                )
                if not target_name:
                    org = await org_repo.get_organization_by_id(target_org_id)
                    target_name = org.name if org else "Tổ chức"
                target_id = target_org_id
            elif "COURSE" in type_str or "CO_INSTRUCTOR" in type_str or type_str == "2":
                clean_course_role = (role_id or "CO_INSTRUCTOR").upper().strip()
                if clean_course_role in {"COURSE_OWNER", "OWNER"}:
                    raise PermissionError(
                        "Không thể gửi lời mời cho vai trò Chủ sở hữu Khóa học."
                    )
                role_id = clean_course_role
                type_enum = InvitationType.COURSE_CO_INSTRUCTOR
                if not target_id:
                    raise ValueError("Thiếu ID khóa học (target_id).")

                if self.catalog_repo_factory is None:
                    raise RuntimeError("catalog_repo_factory chưa được cấu hình.")
                cat_repo = self.catalog_repo_factory(session)
                course = await cat_repo.get_course_detail(target_id)
                if (
                    not course
                    or (
                        course.owner_id != current_user.id
                        and current_user.id
                        not in getattr(course, "co_instructor_ids", [])
                    )
                ) and current_user.role not in [
                    UserRole.ADMIN.value,
                    UserRole.ADMIN,
                    "ADMIN",
                ]:
                    raise PermissionError(
                        "Bạn không có quyền mời giảng viên cho khóa học này."
                    )
                if not target_name:
                    target_name = course.title if course else f"Khóa học {target_id}"
            elif "ENTERPRISE" in type_str or "SEAT" in type_str or type_str == "3":
                target_id = target_id.strip().upper() if target_id else ""
                license_repo = repo_module.EnterpriseLicenseRepository(session)
                license_entity = (
                    await license_repo.get_by_key(target_id) if target_id else None
                )
                is_super_admin = current_user.role in [
                    UserRole.ADMIN.value,
                    UserRole.ADMIN,
                    "ADMIN",
                ]
                if not license_entity or not license_entity.is_active:
                    raise ValueError(
                        "Mã Suất học Doanh nghiệp không tồn tại hoặc đã bị vô hiệu hóa."
                    )
                if (await license_repo.is_partner_suspended(license_entity)) is True:
                    raise PermissionError(
                        "Đối tác của mã Suất học Doanh nghiệp này hiện đang bị tạm khóa."
                    )
                if not is_super_admin:
                    if not license_entity.organization_id:
                        raise PermissionError(
                            "Chỉ Quản trị viên hoặc Chủ sở hữu Tổ chức mới có quyền gửi lời mời Suất học Doanh nghiệp."
                        )
                    await permissions.enforce_strict_organization_permission(
                        session,
                        current_user,
                        license_entity.organization_id,
                        required_permission=OrgPermission.MANAGE_MEMBERS,
                    )
                if not license_entity.can_assign_seat():
                    raise ValueError(
                        f"Mã Suất học Doanh nghiệp '{target_id}' đã hết số lượng khả dụng ({license_entity.used_seats}/{license_entity.total_seats})."
                    )
                type_enum = InvitationType.ENTERPRISE_SEAT
                if not target_name:
                    target_name = f"Suất học {license_entity.partner_name}"
            else:
                raise ValueError(
                    "Loại lời mời không hợp lệ. Vui lòng chọn ORGANIZATION_MEMBER, COURSE_CO_INSTRUCTOR hoặc ENTERPRISE_SEAT."
                )

            invitee_user = await user_repo.get_by_email(invitee_email_clean)
            invitee_id = invitee_user.id if invitee_user else None

            # Check if user is already an active member of the organization
            if invitee_user and type_enum == InvitationType.ORGANIZATION_MEMBER:
                existing_member = await org_repo.get_member(invitee_user.id, target_id)
                if existing_member and existing_member.status == "ACTIVE":
                    existing_is_owner = (
                        "OWNER" in (existing_member.role_id or "").upper()
                    )
                    if role_id == OrgRole.OWNER.value and not existing_is_owner:
                        # Allow Super Admin to invite an existing org member/instructor to become OWNER
                        pass
                    elif existing_is_owner and role_id == OrgRole.OWNER.value:
                        raise ValueError(
                            f"Người dùng '{invitee_email_clean}' đã là Chủ sở hữu của Tổ chức này."
                        )
                    else:
                        raise ValueError(
                            f"Người dùng '{invitee_email_clean}' đã là thành viên của Tổ chức này."
                        )

            # Check if user already holds this Enterprise Seat key
            if (
                invitee_user
                and type_enum == InvitationType.ENTERPRISE_SEAT
                and (invitee_user.enterprise_seat_key or "").strip().upper()
                == target_id
            ):
                raise ValueError(
                    f"Người dùng '{invitee_email_clean}' đã kích hoạt mã Suất học '{target_id}' trước đó."
                )

            # Check if a PENDING invitation already exists for this email and target
            existing_invite = await inv_repo.find_pending_invitation(
                invitee_email_clean, target_id, type_enum.value
            )
            if existing_invite and isinstance(existing_invite, Invitation):
                raise ValueError(
                    f"Đã có một lời mời đang chờ phản hồi (PENDING) gửi tới '{invitee_email_clean}' cho Tổ chức này."
                )

            raw_token = f"inv_tok_{uuid7().hex}"
            token_hash = hash_invitation_token(raw_token)
            now_dt = datetime.now(UTC)
            expires_dt = now_dt + timedelta(days=DEFAULT_INVITATION_EXPIRATION_DAYS)

            inv = Invitation(
                id=f"inv_{uuid7().hex}",
                type=type_enum,
                status=InvitationStatus.PENDING,
                inviter_id=inviter_id,
                inviter_name=inviter_name,
                inviter_email=inviter_email,
                invitee_email=invitee_email_clean,
                invitee_id=invitee_id,
                target_id=target_id,
                target_name=target_name,
                role_id=role_id,
                token_hash=token_hash,
                message=message,
                expires_at=expires_dt.isoformat(),
                created_at=now_dt.isoformat(),
            )

            saved = await inv_repo.save(inv)

            res_dict = self._invitation_to_dict(saved)
            res_dict["token"] = raw_token

        await EventBus.publish(
            InvitationSentDomainEvent(
                invitation_id=saved.id,
                email=invitee_email_clean,
                organization_id=target_id,
                role=role_id,
                invited_by=current_user.id if current_user else "",
                invitee_id=invitee_id or "",
                target_name=target_name,
                inviter_name=inviter_name,
                raw_token=raw_token,
                actor_avatar_url=getattr(current_user, "avatar_url", "") or "",
                invitation_type=type_enum.value,
                message=message,
            )
        )

        return res_dict

    async def list_sent_invitations(
        self,
        invitation_type: str = "",
        target_id: str = "",
        current_user: CurrentUser | None = None,
    ) -> list[dict]:
        if not current_user:
            return []
        async with database.async_session_scope() as session:
            inv_repo = repo_module.InvitationRepository(session)
            org_repo = repo_module.OrganizationRepository(session)
            clean_target_id = (target_id or "").strip()
            clean_type = (invitation_type or "").strip()
            type_upper = clean_type.upper()

            invs: list[Invitation]
            org = (
                await org_repo.get_organization_by_id(clean_target_id)
                if clean_target_id
                and "COURSE" not in type_upper
                and "CO_INSTRUCTOR" not in type_upper
                else None
            )
            if org is not None:
                await permissions.enforce_strict_organization_permission(
                    session,
                    current_user,
                    org.id,
                    required_permission=OrgPermission.MANAGE_MEMBERS,
                )
                license_repo = repo_module.EnterpriseLicenseRepository(session)
                org_licenses = await license_repo.list_licenses(organization_id=org.id)
                org_license_keys = [lic.key for lic in org_licenses if lic.key]

                if "ORGANIZATION" in type_upper or type_upper == "1":
                    invs = await inv_repo.list_sent_invitations(
                        inv_type=InvitationType.ORGANIZATION_MEMBER.value,
                        target_id=org.id,
                    )
                elif (
                    "ENTERPRISE" in type_upper
                    or "SEAT" in type_upper
                    or type_upper == "3"
                ):
                    invs = await inv_repo.list_sent_invitations(
                        inv_type=InvitationType.ENTERPRISE_SEAT.value,
                        target_ids=org_license_keys,
                    )
                else:
                    invs = await inv_repo.list_sent_invitations(
                        target_ids=[org.id, *org_license_keys],
                    )
            else:
                invs = await inv_repo.list_sent_invitations(
                    inviter_id=current_user.id,
                    inv_type=clean_type,
                    target_id=clean_target_id,
                )

            now_dt = datetime.now(UTC)
            for inv in invs:
                if inv.status == InvitationStatus.PENDING and inv.expires_at:
                    try:
                        if now_dt > datetime.fromisoformat(inv.expires_at):
                            inv.status = InvitationStatus.EXPIRED
                            await inv_repo.save(inv)
                    except (ValueError, TypeError):
                        pass

            return [self._invitation_to_dict(i) for i in invs]

    async def list_my_invitations(
        self,
        status_filter: str = "",
        current_user: CurrentUser | None = None,
    ) -> list[dict]:
        if not current_user or not current_user.email:
            return []
        async with database.async_session_scope() as session:
            inv_repo = repo_module.InvitationRepository(session)
            invs = await inv_repo.list_my_invitations(
                email=current_user.email.lower(),
                user_id=current_user.id,
                status_filter=status_filter,
            )
            return [self._invitation_to_dict(i) for i in invs]

    async def get_invitation_by_token(self, token: str) -> dict:
        if not token:
            raise ValueError("Token không hợp lệ.")
        token_hash = hash_invitation_token(token)
        async with database.async_session_scope() as session:
            inv_repo = repo_module.InvitationRepository(session)
            user_repo = repo_module.IdentityRepository(session)
            inv = await inv_repo.get_by_token_hash(token_hash)
            if not inv:
                raise ValueError("Lời mời không tồn tại hoặc đã hết hạn.")

            if inv.status == InvitationStatus.PENDING and inv.expires_at:
                try:
                    exp_dt = datetime.fromisoformat(inv.expires_at)
                    if datetime.now(UTC) > exp_dt:
                        inv.status = InvitationStatus.EXPIRED
                        await inv_repo.save(inv)
                except Exception:  # noqa: BLE001, S110
                    pass

            res = self._invitation_to_dict(inv)
            clean_email = (inv.invitee_email or "").strip().lower()
            if clean_email:
                existing_user = await user_repo.get_by_email(clean_email)
                res["invitee_id"] = existing_user.id if existing_user else ""
            return res

    async def respond_to_invitation(
        self,
        invitation_id: str,
        action: str,
        token: str = "",
        current_user: CurrentUser | None = None,
    ) -> tuple[dict, bool, str]:
        if not current_user:
            raise PermissionError("Yêu cầu đăng nhập để phản hồi lời mời.")
        async with database.async_session_scope() as session:
            inv_repo = repo_module.InvitationRepository(session)
            inv: Invitation | None = None
            if invitation_id:
                inv = await inv_repo.get_by_id(invitation_id)
            if not inv and token:
                token_hash = hash_invitation_token(token)
                inv = await inv_repo.get_by_token_hash(token_hash)

            if not inv:
                return {}, False, "Lời mời không tồn tại."

            if inv.invitee_email.lower() != current_user.email.lower():
                return (
                    self._invitation_to_dict(inv),
                    False,
                    "Bạn không phải người nhận của lời mời này.",
                )

            if inv.status != InvitationStatus.PENDING:
                return (
                    self._invitation_to_dict(inv),
                    False,
                    f"Lời mời đã ở trạng thái {inv.status}.",
                )

            if inv.expires_at:
                try:
                    exp_dt = datetime.fromisoformat(inv.expires_at)
                    if datetime.now(UTC) > exp_dt:
                        inv.status = InvitationStatus.EXPIRED
                        await inv_repo.save(inv)
                        return (
                            self._invitation_to_dict(inv),
                            False,
                            "Lời mời đã hết hạn.",
                        )
                except Exception as exc:  # noqa: BLE001
                    logger.warning(
                        "Failed to parse invitation expiration date %s: %s",
                        inv.expires_at,
                        exc,
                    )

            now_str = datetime.now(UTC).isoformat()
            act_str = str(action).upper()

            if "DECLINE" in act_str:
                inv.status = InvitationStatus.DECLINED
                inv.responded_at = now_str
                saved = await inv_repo.save(inv)
                return self._invitation_to_dict(saved), True, "Đã từ chối lời mời."
            if "ACCEPT" in act_str:
                inv.status = InvitationStatus.ACCEPTED
                inv.responded_at = now_str
                inv.invitee_id = current_user.id
            else:
                return (
                    self._invitation_to_dict(inv),
                    False,
                    "Hành động phản hồi không hợp lệ.",
                )

            inv_type_str = (
                inv.type.value if hasattr(inv.type, "value") else str(inv.type)
            )

            if "ORGANIZATION" in inv_type_str:
                org_repo = repo_module.OrganizationRepository(session)
                if (await org_repo.is_partner_suspended(inv.target_id)) is True:
                    return (
                        self._invitation_to_dict(inv),
                        False,
                        "Tổ chức đối tác này hiện đang bị tạm khóa.",
                    )
                clean_org_role = (inv.role_id or "MEMBER").strip().upper()
                if clean_org_role == "ORG_OWNER":
                    clean_org_role = OrgRole.OWNER.value
                if clean_org_role == OrgRole.OWNER.value:
                    user_repo = repo_module.IdentityRepository(session)
                    inviter = (
                        await user_repo.get_by_id(inv.inviter_id)
                        if inv.inviter_id
                        else None
                    )
                    inviter_role = (
                        inviter.role.value
                        if inviter and hasattr(inviter.role, "value")
                        else str(inviter.role)
                        if inviter
                        else ""
                    )
                    if inviter is None or inviter_role != UserRole.ADMIN.value:
                        return (
                            self._invitation_to_dict(inv),
                            False,
                            "Chỉ lời mời vai trò OWNER từ Quản trị viên hệ thống mới được chấp nhận.",
                        )
                else:
                    allowed_invite_roles = {
                        OrgRole.INSTRUCTOR.value,
                        OrgRole.MEMBER.value,
                    }
                    if clean_org_role not in allowed_invite_roles:
                        return (
                            self._invitation_to_dict(inv),
                            False,
                            f"Vai trò '{inv.role_id}' không hợp lệ để gia nhập Tổ chức (chỉ chấp nhận OWNER, INSTRUCTOR hoặc MEMBER).",
                        )
                await org_repo.add_member(
                    user_id=current_user.id,
                    org_id=inv.target_id,
                    role_id=clean_org_role,
                    status="ACTIVE",
                )
                await org_repo.create_audit_log(
                    org_id=inv.target_id,
                    actor_id=inv.inviter_id or current_user.id,
                    target_user_id=current_user.id,
                    action="ORGANIZATION_AUDIT_ACTION_MEMBER_JOINED",
                    details=f"Gia nhập với vai trò {clean_org_role} qua lời mời.",
                )
            elif "COURSE" in inv_type_str or "CO_INSTRUCTOR" in inv_type_str:
                if self.catalog_repo_factory is None:
                    raise RuntimeError("catalog_repo_factory chưa được cấu hình.")
                cat_repo = self.catalog_repo_factory(session)
                await cat_repo.add_course_collaborator(
                    course_id=inv.target_id,
                    user_id=current_user.id,
                    role=inv.role_id or "co_instructor",
                )
                await cat_repo.create_audit_log(
                    course_id=inv.target_id,
                    actor_id=inv.inviter_id or current_user.id,
                    target_user_id=current_user.id,
                    action="COURSE_AUDIT_ACTION_COLLABORATOR_JOINED",
                    details=f"Gia nhập đội ngũ giảng dạy với vai trò {(inv.role_id or 'co_instructor').upper()} qua lời mời.",
                )
            elif "ENTERPRISE" in inv_type_str or "SEAT" in inv_type_str:
                lic_key = inv.target_id.strip().upper()
                license_repo = repo_module.EnterpriseLicenseRepository(session)
                license_entity = await license_repo.get_by_key(lic_key)
                if not license_entity or not license_entity.is_active:
                    return (
                        self._invitation_to_dict(inv),
                        False,
                        "Mã Suất học Doanh nghiệp không tồn tại hoặc đã bị vô hiệu hóa.",
                    )
                if (await license_repo.is_partner_suspended(license_entity)) is True:
                    return (
                        self._invitation_to_dict(inv),
                        False,
                        "Đối tác của mã Suất học Doanh nghiệp này hiện đang bị tạm khóa.",
                    )
                if license_entity.used_seats >= license_entity.total_seats:
                    return (
                        self._invitation_to_dict(inv),
                        False,
                        "Mã Suất học Doanh nghiệp đã hết số lượng khả dụng.",
                    )

                user_repo = repo_module.IdentityRepository(session)
                user = await user_repo.get_by_id(current_user.id)
                if user and (user.enterprise_seat_key or "").strip().upper() != lic_key:
                    old_seat_key = (user.enterprise_seat_key or "").strip().upper()
                    success = await license_repo.increment_enterprise_seat(lic_key)
                    if not success:
                        return (
                            self._invitation_to_dict(inv),
                            False,
                            "Mã Suất học Doanh nghiệp đã hết số lượng khả dụng.",
                        )
                    if old_seat_key and old_seat_key != lic_key:
                        await license_repo.decrement_enterprise_seat(old_seat_key)
                    user.enterprise_seat_key = lic_key
                    user.seat_assigned_at = now_str
                    await user_repo.save(user)

            saved = await inv_repo.save(inv)
            return (
                self._invitation_to_dict(saved),
                True,
                "Đã chấp nhận lời mời thành công!",
            )

    async def _verify_invitation_management_permission(
        self,
        session: Any,
        current_user: CurrentUser,
        inv: Invitation,
        action_label: str,
    ) -> None:
        if current_user.is_admin:
            return
        inv_type_str = (
            inv.type.value if hasattr(inv.type, "value") else str(inv.type)
        ).upper()
        if "ORGANIZATION" in inv_type_str:
            await self._verify_org_admin_permission(
                session, current_user, inv.target_id
            )
            return
        if "ENTERPRISE" in inv_type_str or "SEAT" in inv_type_str:
            license_repo = repo_module.EnterpriseLicenseRepository(session)
            license_entity = await license_repo.get_by_key(
                inv.target_id.strip().upper()
            )
            if not license_entity or not license_entity.organization_id:
                raise PermissionError(
                    f"Chỉ Quản trị viên hệ thống mới có quyền {action_label} lời mời Suất học này."
                )
            await self._verify_org_admin_permission(
                session, current_user, license_entity.organization_id
            )
            return
        if inv.inviter_id != current_user.id:
            raise PermissionError(
                f"Chỉ người gửi lời mời hoặc Admin mới được phép {action_label} lời mời này."
            )

    async def cancel_invitation(
        self,
        invitation_id: str,
        current_user: CurrentUser | None = None,
    ) -> bool:
        if not current_user:
            raise PermissionError("Yêu cầu đăng nhập.")
        async with database.async_session_scope() as session:
            inv_repo = repo_module.InvitationRepository(session)
            inv = await inv_repo.get_by_id(invitation_id)
            if not inv:
                return False
            await self._verify_invitation_management_permission(
                session, current_user, inv, "hủy"
            )
            inv.status = InvitationStatus.CANCELLED
            await inv_repo.save(inv)
            return True

    async def resend_invitation(
        self,
        invitation_id: str,
        current_user: CurrentUser | None = None,
    ) -> tuple[dict, bool, str]:
        if not current_user:
            raise PermissionError("Yêu cầu đăng nhập để gửi lại lời mời.")
        clean_id = (invitation_id or "").strip()
        if not clean_id:
            raise ValueError("Thiếu mã lời mời.")

        async with database.async_session_scope() as session:
            inv_repo = repo_module.InvitationRepository(session)
            inv = await inv_repo.get_by_id(clean_id)
            if not inv:
                raise LookupError("Không tìm thấy lời mời.")

            inv_type_str = (
                inv.type.value if hasattr(inv.type, "value") else str(inv.type)
            )
            await self._verify_invitation_management_permission(
                session, current_user, inv, "gửi lại"
            )

            if inv.status not in {
                InvitationStatus.PENDING,
                InvitationStatus.EXPIRED,
            }:
                raise ValueError(
                    "Chỉ có thể gửi lại lời mời đang ở trạng thái chờ hoặc đã hết hạn."
                )

            if "ENTERPRISE" in inv_type_str.upper() or "SEAT" in inv_type_str.upper():
                license_repo = repo_module.EnterpriseLicenseRepository(session)
                license_entity = await license_repo.get_by_key(
                    inv.target_id.strip().upper()
                )
                if not license_entity or not license_entity.is_active:
                    raise ValueError(
                        "Mã Suất học Doanh nghiệp không tồn tại hoặc đã bị vô hiệu hóa."
                    )
                if (await license_repo.is_partner_suspended(license_entity)) is True:
                    raise PermissionError(
                        "Đối tác của mã Suất học Doanh nghiệp này hiện đang bị tạm khóa."
                    )
                if not license_entity.can_assign_seat():
                    raise ValueError(
                        f"Mã Suất học Doanh nghiệp '{license_entity.key}' đã hết số lượng khả dụng."
                    )

            raw_token = f"inv_tok_{uuid7().hex}"
            inv.token_hash = hash_invitation_token(raw_token)
            inv.status = InvitationStatus.PENDING
            now_dt = datetime.now(UTC)
            inv.expires_at = (
                now_dt + timedelta(days=DEFAULT_INVITATION_EXPIRATION_DAYS)
            ).isoformat()

            saved = await inv_repo.save(inv)
            res_dict = self._invitation_to_dict(saved)
            res_dict["token"] = raw_token

        await EventBus.publish(
            InvitationSentDomainEvent(
                invitation_id=saved.id,
                email=saved.invitee_email,
                organization_id=saved.target_id,
                role=saved.role_id,
                invited_by=current_user.id,
                invitee_id=saved.invitee_id or "",
                target_name=saved.target_name,
                inviter_name=saved.inviter_name or current_user.full_name,
                raw_token=raw_token,
                actor_avatar_url=getattr(current_user, "avatar_url", "") or "",
                invitation_type=inv_type_str,
                message=saved.message,
            )
        )

        return (
            res_dict,
            True,
            f"Đã gửi lại email lời mời tới {saved.invitee_email}!",
        )
