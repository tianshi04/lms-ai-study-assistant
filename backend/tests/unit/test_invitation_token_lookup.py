from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta

import pytest
from uuid6 import uuid7

from src.modules.identity.application import invitation_usecase as inv_uc_module
from src.modules.identity.application.invitation_usecase import InvitationUseCase
from src.modules.identity.domain import (
    Invitation,
    InvitationSentDomainEvent,
    InvitationStatus,
    InvitationType,
    Organization,
    OrganizationMember,
    User,
    UserRole,
    hash_invitation_token,
)
from src.modules.identity.infrastructure import repository as repo_module
from src.shared.auth import CurrentUser


def _build_invitation(
    *,
    raw_token: str,
    invitee_email: str,
    invitee_id: str | None = None,
    status: InvitationStatus = InvitationStatus.PENDING,
    expires_at: str | None = None,
) -> Invitation:
    now = datetime.now(UTC)
    return Invitation(
        id=f"inv_{uuid7().hex}",
        type=InvitationType.ORGANIZATION_MEMBER,
        status=status,
        inviter_id="usr_owner",
        inviter_name="Owner",
        inviter_email="owner@partner.edu.vn",
        invitee_email=invitee_email,
        invitee_id=invitee_id,
        target_id="org_demo",
        target_name="Demo University",
        role_id="MEMBER",
        token_hash=hash_invitation_token(raw_token),
        message="Welcome aboard",
        expires_at=expires_at or (now + timedelta(days=7)).isoformat(),
        created_at=now.isoformat(),
    )


def _patch_repos(
    monkeypatch: pytest.MonkeyPatch,
    *,
    invitations_by_hash: dict[str, Invitation],
    users_by_email: dict[str, User],
) -> None:
    @asynccontextmanager
    async def _fake_session_scope():
        yield object()

    class _FakeInvitationRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def get_by_token_hash(self, token_hash: str) -> Invitation | None:
            return invitations_by_hash.get(token_hash)

        async def save(self, inv: Invitation) -> Invitation:
            invitations_by_hash[inv.token_hash] = inv
            return inv

    class _FakeIdentityRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def get_by_email(self, email: str) -> User | None:
            return users_by_email.get(email)

    monkeypatch.setattr(
        inv_uc_module.database, "async_session_scope", _fake_session_scope
    )
    monkeypatch.setattr(repo_module, "InvitationRepository", _FakeInvitationRepo)
    monkeypatch.setattr(repo_module, "IdentityRepository", _FakeIdentityRepo)


@pytest.mark.asyncio
async def test_get_invitation_by_token_reflects_unregistered_and_late_registered_user(
    monkeypatch: pytest.MonkeyPatch,
):
    raw_token = f"inv_tok_{uuid7().hex}"
    email = "newbie@partner.edu.vn"
    inv = _build_invitation(raw_token=raw_token, invitee_email=email, invitee_id=None)
    invitations = {inv.token_hash: inv}
    users: dict[str, User] = {}
    _patch_repos(monkeypatch, invitations_by_hash=invitations, users_by_email=users)

    uc = InvitationUseCase()

    # Before the invitee registers, invitee_id must be empty so FE shows Register CTA only
    res_before = await uc.get_invitation_by_token(raw_token)
    assert res_before["invitee_email"] == email
    assert res_before["invitee_id"] == ""

    # After the invitee registers separately, live lookup resolves their user ID
    registered_user = User(
        id=f"usr_{uuid7().hex}",
        email=email,
        full_name="Newbie User",
        role=UserRole.LEARNER,
    )
    users[email] = registered_user

    res_after = await uc.get_invitation_by_token(raw_token)
    assert res_after["invitee_id"] == registered_user.id


@pytest.mark.asyncio
async def test_get_invitation_by_token_clears_stale_invitee_id_when_account_missing(
    monkeypatch: pytest.MonkeyPatch,
):
    raw_token = f"inv_tok_{uuid7().hex}"
    email = "removed@partner.edu.vn"
    inv = _build_invitation(
        raw_token=raw_token,
        invitee_email=email,
        invitee_id="usr_deleted_previously",
    )
    invitations = {inv.token_hash: inv}
    users: dict[str, User] = {}
    _patch_repos(monkeypatch, invitations_by_hash=invitations, users_by_email=users)

    res = await InvitationUseCase().get_invitation_by_token(raw_token)
    assert res["invitee_id"] == ""


@pytest.mark.asyncio
async def test_get_invitation_by_token_resolves_existing_account_and_marks_expired(
    monkeypatch: pytest.MonkeyPatch,
):
    raw_token = f"inv_tok_{uuid7().hex}"
    email = "existing@partner.edu.vn"
    existing_user = User(
        id=f"usr_{uuid7().hex}",
        email=email,
        full_name="Existing User",
        role=UserRole.LEARNER,
    )
    expired_at = (datetime.now(UTC) - timedelta(hours=2)).isoformat()
    inv = _build_invitation(
        raw_token=raw_token,
        invitee_email=email,
        invitee_id=existing_user.id,
        expires_at=expired_at,
    )
    invitations = {inv.token_hash: inv}
    users = {email: existing_user}
    _patch_repos(monkeypatch, invitations_by_hash=invitations, users_by_email=users)

    res = await InvitationUseCase().get_invitation_by_token(raw_token)
    assert res["status"] == InvitationStatus.EXPIRED.value
    assert res["invitee_id"] == existing_user.id


@pytest.mark.asyncio
async def test_super_admin_can_invite_partner_owner_including_unregistered_and_non_owner_member(
    monkeypatch: pytest.MonkeyPatch,
):
    published: list[object] = []

    async def _capture_publish(event: object) -> None:
        published.append(event)

    @asynccontextmanager
    async def _fake_session_scope():
        yield object()

    org = Organization(id="partner-uit", name="UIT", slug="uit")
    admin_user = CurrentUser(
        id="u_admin", email="admin@lms.ai", full_name="Super Admin", role="ADMIN"
    )
    non_admin_user = CurrentUser(
        id="u_org_owner",
        email="owner@uit.edu.vn",
        full_name="Org Owner",
        role="LEARNER",
    )

    users_by_id: dict[str, User] = {
        "u_admin": User(
            id="u_admin",
            email="admin@lms.ai",
            full_name="Super Admin",
            role=UserRole.ADMIN,
        ),
        "u_org_owner": User(
            id="u_org_owner",
            email="owner@uit.edu.vn",
            full_name="Org Owner",
            role=UserRole.LEARNER,
        ),
        "u_instructor": User(
            id="u_instructor",
            email="gv@uit.edu.vn",
            full_name="Giảng viên UIT",
            role=UserRole.INSTRUCTOR,
        ),
    }
    users_by_email = {u.email: u for u in users_by_id.values()}
    members_by_key: dict[tuple[str, str], OrganizationMember] = {
        ("u_org_owner", "partner-uit"): OrganizationMember(
            id="m_1",
            user_id="u_org_owner",
            organization_id="partner-uit",
            role_id="OWNER",
            status="ACTIVE",
        ),
        ("u_instructor", "partner-uit"): OrganizationMember(
            id="m_2",
            user_id="u_instructor",
            organization_id="partner-uit",
            role_id="INSTRUCTOR",
            status="ACTIVE",
        ),
    }
    saved_invitations: list[Invitation] = []

    class _FakeIdentityRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def get_by_id(self, uid: str) -> User | None:
            return users_by_id.get(uid)

        async def get_by_email(self, email: str) -> User | None:
            return users_by_email.get(email)

    class _FakeOrgRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def get_organization_by_id(self, org_id: str) -> Organization | None:
            return org if org_id in (org.id, org.slug) else None

        async def get_member(
            self, user_id: str, org_id: str
        ) -> OrganizationMember | None:
            return members_by_key.get((user_id, org_id))

    class _FakeInvRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def find_pending_invitation(
            self, email: str, target_id: str, inv_type: str
        ) -> Invitation | None:
            for item in saved_invitations:
                if (
                    item.invitee_email == email
                    and item.target_id == target_id
                    and item.type.value == inv_type
                    and item.status == InvitationStatus.PENDING
                ):
                    return item
            return None

        async def save(self, inv: Invitation) -> Invitation:
            saved_invitations.append(inv)
            return inv

        async def list_sent_invitations(
            self,
            inviter_id: str | None = None,
            inv_type: str | None = None,
            target_id: str | None = None,
            target_ids: list[str] | None = None,
        ) -> list[Invitation]:
            return [
                i
                for i in saved_invitations
                if (not inviter_id or i.inviter_id == inviter_id)
                and (not inv_type or i.type.value == inv_type)
                and (
                    (target_ids is not None and i.target_id in target_ids)
                    or (
                        target_ids is None
                        and (not target_id or i.target_id == target_id)
                    )
                )
            ]

    class _FakeLicenseRepo:
        def __init__(self, _session: object) -> None:
            pass

        async def list_licenses(
            self, partner_name: str = "", organization_id: str = ""
        ) -> list[object]:
            return []

    async def _allow_org_perm(*_args, **_kwargs) -> None:
        return None

    monkeypatch.setattr(inv_uc_module.EventBus, "publish", _capture_publish)
    monkeypatch.setattr(
        inv_uc_module.database, "async_session_scope", _fake_session_scope
    )
    monkeypatch.setattr(repo_module, "IdentityRepository", _FakeIdentityRepo)
    monkeypatch.setattr(repo_module, "OrganizationRepository", _FakeOrgRepo)
    monkeypatch.setattr(repo_module, "InvitationRepository", _FakeInvRepo)
    monkeypatch.setattr(repo_module, "EnterpriseLicenseRepository", _FakeLicenseRepo)
    monkeypatch.setattr(
        inv_uc_module.permissions,
        "enforce_strict_organization_permission",
        _allow_org_perm,
    )

    uc = InvitationUseCase()

    # 1. Non-admin cannot invite OWNER
    with pytest.raises(PermissionError, match="Chủ sở hữu Tổ chức"):
        await uc.create_invitation(
            invitation_type=InvitationType.ORGANIZATION_MEMBER.value,
            invitee_email="newowner@uit.edu.vn",
            target_id="partner-uit",
            role_id="OWNER",
            current_user=non_admin_user,
        )

    # 2. Super Admin can invite an unregistered email as OWNER
    res_new = await uc.create_invitation(
        invitation_type=InvitationType.ORGANIZATION_MEMBER.value,
        invitee_email="newowner@uit.edu.vn",
        target_id="partner-uit",
        target_name="UIT",
        role_id="ORG_OWNER",
        current_user=admin_user,
    )
    assert res_new["role_id"] == "OWNER"
    assert res_new["invitee_id"] == ""
    assert res_new["token"].startswith("inv_tok_")
    assert len(published) == 1
    assert isinstance(published[0], InvitationSentDomainEvent)
    assert published[0].role == "OWNER"

    # 3. Super Admin can invite an existing non-owner INSTRUCTOR to upgrade to OWNER
    res_upgrade = await uc.create_invitation(
        invitation_type=InvitationType.ORGANIZATION_MEMBER.value,
        invitee_email="gv@uit.edu.vn",
        target_id="partner-uit",
        role_id="OWNER",
        current_user=admin_user,
    )
    assert res_upgrade["role_id"] == "OWNER"
    assert res_upgrade["invitee_id"] == "u_instructor"

    # 4. Super Admin cannot invite someone who is already an OWNER
    with pytest.raises(ValueError, match="đã là Chủ sở hữu"):
        await uc.create_invitation(
            invitation_type=InvitationType.ORGANIZATION_MEMBER.value,
            invitee_email="owner@uit.edu.vn",
            target_id="partner-uit",
            role_id="OWNER",
            current_user=admin_user,
        )

    # 5. Another Super Admin listing sent invitations for the partner sees all pending invites
    other_admin = CurrentUser(
        id="u_admin_2", email="admin2@lms.ai", full_name="Admin 2", role="ADMIN"
    )
    all_partner_invites = await uc.list_sent_invitations(
        invitation_type=InvitationType.ORGANIZATION_MEMBER.value,
        target_id="partner-uit",
        current_user=other_admin,
    )
    assert {i["invitee_email"] for i in all_partner_invites} == {
        "newowner@uit.edu.vn",
        "gv@uit.edu.vn",
    }
