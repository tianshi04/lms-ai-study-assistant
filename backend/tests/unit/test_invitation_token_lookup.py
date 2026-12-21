from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta

import pytest
from uuid6 import uuid7

from src.modules.identity.application import invitation_usecase as inv_uc_module
from src.modules.identity.application.invitation_usecase import InvitationUseCase
from src.modules.identity.domain import (
    Invitation,
    InvitationStatus,
    InvitationType,
    User,
    UserRole,
    hash_invitation_token,
)
from src.modules.identity.infrastructure import repository as repo_module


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
