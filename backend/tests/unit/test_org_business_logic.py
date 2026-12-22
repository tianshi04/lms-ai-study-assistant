"""Unit tests for Organization business logic fixes, Org-scoped Enterprise Seats, and Org MEMBER Paid Access."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.application.item_revision_usecase import ItemRevisionUseCase
from src.modules.identity.application.enterprise_usecase import EnterpriseLicenseUseCase
from src.modules.identity.application.invitation_usecase import InvitationUseCase
from src.modules.identity.application.organization_usecase import OrganizationUseCase
from src.modules.identity.domain import (
    EnterpriseLicense,
    Invitation,
    InvitationStatus,
    InvitationType,
    Organization,
    OrganizationMember,
    ScopeType,
    User,
    UserRole,
)
from src.modules.identity.infrastructure.models import InvitationModel
from src.modules.identity.infrastructure.repository import InvitationRepository
from src.modules.partner.application.partner_usecase import PartnerUseCase
from src.modules.partner.domain import Partner
from src.shared.access_policy import AccessPolicyService
from src.shared.auth import CurrentUser, CurrentUserContext
from src.shared.permissions import OrgPermission, enforce_organization_permission


# ---------------------------------------------------------------------------
# 1. Domain: EnterpriseLicense org-scoping (ORG_COURSES & legacy org-bound)
# ---------------------------------------------------------------------------
def test_enterprise_license_org_scoped_course_matching():
    org_lic = EnterpriseLicense(
        key="ENT-STANFORD-2026",
        partner_name="Stanford Online",
        organization_id="partner-stanford",
        total_seats=100,
        used_seats=5,
        is_active=True,
        scope_type=ScopeType.ORG_COURSES,
    )
    assert org_lic.is_org_scoped is True
    assert org_lic.is_course_allowed("c1", course_org_id="partner-stanford") is True
    assert (
        org_lic.is_course_allowed(
            "c2",
            course_org_id="partner_community",
            course_issuer_partner_id="partner-stanford",
        )
        is True
    )
    assert org_lic.is_course_allowed("c3", course_org_id="partner-ibm") is False
    assert org_lic.is_course_allowed("c4", course_org_id="partner_community") is False
    assert org_lic.is_course_allowed("c5") is False

    # Legacy DB row with organization_id set and scope_type=ALL_COURSES must STILL be org-scoped
    legacy_org_lic = EnterpriseLicense(
        key="ENT-LEGACY-ORG",
        partner_name="Stanford Online",
        organization_id="partner-stanford",
        total_seats=50,
        used_seats=1,
        is_active=True,
        scope_type=ScopeType.ALL_COURSES,
    )
    assert legacy_org_lic.is_org_scoped is True
    assert (
        legacy_org_lic.is_course_allowed("c1", course_org_id="partner-stanford") is True
    )
    assert legacy_org_lic.is_course_allowed("c3", course_org_id="partner-ibm") is False

    # Standalone platform-wide license (organization_id=None) keeps ALL_COURSES
    platform_lic = EnterpriseLicense(
        key="ENT-UNI-HCMUT-2026",
        partner_name="HCMUT",
        organization_id=None,
        total_seats=1000,
        used_seats=10,
        is_active=True,
        scope_type=ScopeType.ALL_COURSES,
    )
    assert platform_lic.is_org_scoped is False
    assert platform_lic.is_course_allowed("c3", course_org_id="partner-ibm") is True

    # ORG_COURSES without a bound org fails closed
    orphan_org_lic = EnterpriseLicense(
        key="ENT-ORPHAN",
        partner_name="Orphan",
        organization_id=None,
        total_seats=10,
        used_seats=0,
        is_active=True,
        scope_type=ScopeType.ORG_COURSES,
    )
    assert (
        orphan_org_lic.is_course_allowed("c1", course_org_id="partner-stanford")
        is False
    )


@pytest.mark.asyncio
async def test_create_enterprise_seat_auto_sets_org_courses_when_org_linked():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    mock_org_repo = AsyncMock()
    mock_org_repo.get_organization_by_id.return_value = Organization(
        id="partner-stanford", name="Stanford Online", slug="stanford-online"
    )
    mock_lic_repo = AsyncMock()
    mock_lic_repo.create_license.side_effect = lambda lic: lic

    uc = EnterpriseLicenseUseCase()
    admin = CurrentUser(id="admin-1", email="admin@lms.ai", role="USER_ROLE_ADMIN")

    with (
        patch(
            "src.modules.identity.application.enterprise_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.enterprise_usecase.repo_module.OrganizationRepository",
            return_value=mock_org_repo,
        ),
        patch(
            "src.modules.identity.application.enterprise_usecase.repo_module.EnterpriseLicenseRepository",
            return_value=mock_lic_repo,
        ),
    ):
        # Org-linked key forces ORG_COURSES even if caller sent ALL_COURSES
        org_seat = await uc.create_enterprise_seat(
            partner_name="",
            seat_key="ENT-STF-1",
            scope_type="ALL_COURSES",
            organization_id="stanford-online",
            total_seats=100,
            current_user=admin,
        )
        assert org_seat.scope_type == "ORG_COURSES"
        assert org_seat.organization_id == "partner-stanford"
        assert org_seat.partner_name == "Stanford Online"

        # Standalone key defaults to ALL_COURSES
        platform_seat = await uc.create_enterprise_seat(
            partner_name="HCMUT",
            seat_key="ENT-HCMUT-1",
            scope_type="",
            organization_id="",
            total_seats=500,
            current_user=admin,
        )
        assert platform_seat.scope_type == "ALL_COURSES"
        assert platform_seat.organization_id == ""

        # Explicitly ORG_COURSES without organization_id fails validation
        with pytest.raises(ValueError, match="ORG_COURSES"):
            await uc.create_enterprise_seat(
                partner_name="Bad Seat",
                seat_key="ENT-BAD",
                scope_type="ORG_COURSES",
                organization_id="",
                total_seats=10,
                current_user=admin,
            )


# ---------------------------------------------------------------------------
# 2. AccessPolicyService: Org MEMBER & Org-Scoped Enterprise Seat Paid Access
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_verify_paid_access_allows_active_org_member_on_org_course():
    learner = User(
        id="u-mem",
        email="member@stanford.edu",
        full_name="Stanford Member",
        role=UserRole.LEARNER,
    )
    res_course = MagicMock()
    res_course.first.return_value = (
        "c-stanford",
        "partner_community",
        "partner-stanford",
        False,
    )
    res_org_mem = MagicMock()
    res_org_mem.all.return_value = [("MEMBER", "ACTIVE")]

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(side_effect=[res_course, res_org_mem])

    mock_id_repo = AsyncMock()
    mock_id_repo.get_by_id.return_value = learner

    with patch(
        "src.modules.identity.infrastructure.repository.IdentityRepository",
        return_value=mock_id_repo,
    ):
        allowed, err = await AccessPolicyService.verify_paid_access(
            mock_session, "u-mem", "c-stanford"
        )
    assert allowed is True
    assert err == ""


@pytest.mark.asyncio
async def test_verify_paid_access_blocks_org_member_when_partner_suspended_or_wrong_org():
    learner = User(
        id="u-mem",
        email="member@stanford.edu",
        full_name="Stanford Member",
        role=UserRole.LEARNER,
    )
    mock_id_repo = AsyncMock()
    mock_id_repo.get_by_id.return_value = learner
    mock_pay_repo = AsyncMock()
    mock_pay_repo.get_active_subscription.return_value = None
    mock_pay_repo.has_active_purchase.return_value = False
    mock_cert_repo = AsyncMock()
    mock_cert_repo.list_financial_aids_by_user.return_value = []

    # Case A: Partner is SUSPENDED -> MEMBER loses Paid Access
    res_course = MagicMock()
    res_course.first.return_value = (
        "c-stanford",
        "partner-stanford",
        "partner-stanford",
        False,
    )
    res_org_mem_susp = MagicMock()
    res_org_mem_susp.all.return_value = [("MEMBER", "SUSPENDED")]
    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(side_effect=[res_course, res_org_mem_susp])

    with (
        patch(
            "src.modules.identity.infrastructure.repository.IdentityRepository",
            return_value=mock_id_repo,
        ),
        patch(
            "src.modules.payment.infrastructure.repository.PaymentRepository",
            return_value=mock_pay_repo,
        ),
        patch(
            "src.modules.certificate.infrastructure.repository.CertificateRepository",
            return_value=mock_cert_repo,
        ),
    ):
        allowed, err = await AccessPolicyService.verify_paid_access(
            mock_session, "u-mem", "c-stanford"
        )
    assert allowed is False
    assert "Audit Mode" in err

    # Case B: User is INSTRUCTOR (not MEMBER/OWNER, not course staff) -> blocked
    res_org_inst = MagicMock()
    res_org_inst.all.return_value = [("INSTRUCTOR", "ACTIVE")]
    mock_session2 = AsyncMock()
    mock_session2.execute = AsyncMock(side_effect=[res_course, res_org_inst])
    with (
        patch(
            "src.modules.identity.infrastructure.repository.IdentityRepository",
            return_value=mock_id_repo,
        ),
        patch(
            "src.modules.payment.infrastructure.repository.PaymentRepository",
            return_value=mock_pay_repo,
        ),
        patch(
            "src.modules.certificate.infrastructure.repository.CertificateRepository",
            return_value=mock_cert_repo,
        ),
    ):
        allowed2, err2 = await AccessPolicyService.verify_paid_access(
            mock_session2, "u-mem", "c-stanford"
        )
    assert allowed2 is False
    assert "Audit Mode" in err2


@pytest.mark.asyncio
async def test_verify_paid_access_org_seat_allows_own_org_and_blocks_other_org():
    learner = User(
        id="u-seat",
        email="seat@stanford.edu",
        full_name="Seat Learner",
        role=UserRole.LEARNER,
        enterprise_seat_key="ENT-STANFORD-2026",
    )
    stanford_lic = SimpleNamespace(
        key="ENT-STANFORD-2026",
        partner_name="Stanford Online",
        organization_id="partner-stanford",
        total_seats=100,
        used_seats=5,
        is_active=True,
        scope_type="ORG_COURSES",
        allowed_course_ids=[],
    )
    mock_id_repo = AsyncMock()
    mock_id_repo.get_by_id.return_value = learner
    mock_pay_repo = AsyncMock()
    mock_pay_repo.get_active_subscription.return_value = None
    mock_pay_repo.has_active_purchase.return_value = False
    mock_cert_repo = AsyncMock()
    mock_cert_repo.list_financial_aids_by_user.return_value = []

    # 1. Course issued by Stanford -> ALLOWED
    res_course_own = MagicMock()
    res_course_own.first.return_value = (
        "c-stf",
        "partner_community",
        "partner-stanford",
        False,
    )
    res_no_mem = MagicMock()
    res_no_mem.all.return_value = []
    res_lic = MagicMock()
    res_lic.scalar_one_or_none.return_value = stanford_lic
    res_active = MagicMock()
    res_active.scalar_one_or_none.return_value = "ACTIVE"

    mock_session_own = AsyncMock()
    mock_session_own.execute = AsyncMock(
        side_effect=[res_course_own, res_no_mem, res_lic, res_active]
    )

    with patch(
        "src.modules.identity.infrastructure.repository.IdentityRepository",
        return_value=mock_id_repo,
    ):
        allowed_own, err_own = await AccessPolicyService.verify_paid_access(
            mock_session_own, "u-seat", "c-stf"
        )
    assert allowed_own is True
    assert err_own == ""

    # 2. Course issued by DeepLearning.AI -> BLOCKED with clear org-scope message
    res_course_other = MagicMock()
    res_course_other.first.return_value = (
        "c-dl",
        "partner-deeplearning-ai",
        "partner-deeplearning-ai",
        False,
    )
    mock_session_other = AsyncMock()
    mock_session_other.execute = AsyncMock(
        side_effect=[res_course_other, res_no_mem, res_lic, res_active]
    )

    with (
        patch(
            "src.modules.identity.infrastructure.repository.IdentityRepository",
            return_value=mock_id_repo,
        ),
        patch(
            "src.modules.payment.infrastructure.repository.PaymentRepository",
            return_value=mock_pay_repo,
        ),
        patch(
            "src.modules.certificate.infrastructure.repository.CertificateRepository",
            return_value=mock_cert_repo,
        ),
    ):
        allowed_other, err_other = await AccessPolicyService.verify_paid_access(
            mock_session_other, "u-seat", "c-dl"
        )
    assert allowed_other is False
    assert "Audit Mode" in err_other
    assert "Stanford Online" in err_other


# ---------------------------------------------------------------------------
# 3. P0 Fixes: ResendInvitation token_hash persistence & ItemRevision slug->id
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_invitation_repository_save_updates_token_hash_and_expires_at():
    existing_model = InvitationModel(
        id="inv-1",
        type=InvitationType.ORGANIZATION_MEMBER.value,
        inviter_id="owner-1",
        inviter_name="Owner 1",
        inviter_email="owner1@org.edu",
        invitee_email="guest@org.edu",
        target_id="partner-stanford",
        target_name="Stanford Online",
        role_id="INSTRUCTOR",
        token_hash="old_hash_aaa",
        status=InvitationStatus.PENDING.value,
        message="Welcome",
        expires_at="2026-01-01T00:00:00+00:00",
        created_at="2025-12-25T00:00:00+00:00",
    )
    res = MagicMock()
    res.scalar_one_or_none.return_value = existing_model
    mock_session = AsyncMock()
    mock_session.execute.return_value = res

    repo = InvitationRepository(mock_session)
    updated_inv = Invitation(
        id="inv-1",
        type=InvitationType.ORGANIZATION_MEMBER,
        inviter_id="owner-1",
        inviter_name="Owner 1",
        inviter_email="owner1@org.edu",
        invitee_email="guest@org.edu",
        target_id="partner-stanford",
        target_name="Stanford Online",
        role_id="INSTRUCTOR",
        token_hash="new_rotated_hash_bbb",
        status=InvitationStatus.PENDING,
        message="Welcome",
        expires_at="2026-02-01T00:00:00+00:00",
        created_at="2025-12-25T00:00:00+00:00",
    )
    saved = await repo.save(updated_inv)

    assert existing_model.token_hash == "new_rotated_hash_bbb"
    assert existing_model.expires_at == "2026-02-01T00:00:00+00:00"
    assert saved.token_hash == "new_rotated_hash_bbb"


@pytest.mark.asyncio
async def test_item_revision_list_pending_resolves_org_slug_to_id():
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session

    mock_repo = MagicMock()
    mock_repo.list_pending_item_revisions = AsyncMock(return_value=([], 0))

    mock_org_repo = AsyncMock()
    mock_org_repo.get_organization_by_id.return_value = Organization(
        id="partner-stanford", name="Stanford Online", slug="stanford-online"
    )

    uc = ItemRevisionUseCase(
        repo_factory=lambda _s: mock_repo,
        org_repo_factory=lambda _s: mock_org_repo,
    )
    owner = CurrentUser(id="owner-1", email="owner@stanford.edu", role="INSTRUCTOR")

    with (
        patch(
            "src.modules.catalog.application.item_revision_usecase.async_session_scope",
            return_value=mock_ctx,
        ),
        patch(
            "src.modules.catalog.application.item_revision_usecase.enforce_strict_organization_permission",
            new_callable=AsyncMock,
        ) as mock_enforce,
    ):
        await uc.list_pending_item_revisions(
            organization_id="stanford-online", current_user=owner
        )

    mock_enforce.assert_awaited_once()
    assert mock_enforce.await_args is not None
    assert mock_enforce.await_args.args[2] == "partner-stanford"
    mock_repo.list_pending_item_revisions.assert_awaited_once_with(
        organization_id="partner-stanford",
        page=1,
        page_size=20,
    )


# ---------------------------------------------------------------------------
# 4. Partner SUSPENDED enforcement & DeletePartner org cleanup
# ---------------------------------------------------------------------------
def test_partner_matches_email_domain_returns_false_when_suspended():
    p = Partner(
        id="p1",
        name="Stanford",
        slug="stanford",
        allowed_domains=["stanford.edu"],
        status="SUSPENDED",
    )
    assert p.matches_email_domain("student@stanford.edu") is False
    p.activate()
    assert p.matches_email_domain("student@stanford.edu") is True


@pytest.mark.asyncio
async def test_enforce_organization_permission_blocks_mutating_when_partner_suspended():
    session = AsyncMock()
    owner_user = CurrentUserContext(id="owner-1", role="INSTRUCTOR")

    mock_member = MagicMock()
    mock_member.role_id = "OWNER"
    res_member = MagicMock()
    res_member.scalar_one_or_none.return_value = mock_member
    res_partner_susp = MagicMock()
    res_partner_susp.scalar_one_or_none.return_value = "SUSPENDED"

    session.execute = AsyncMock(side_effect=[res_member, res_partner_susp])
    with pytest.raises(PermissionError, match="tạm khóa"):
        await enforce_organization_permission(
            session, owner_user, "partner-stanford", OrgPermission.MANAGE_MEMBERS
        )

    # Read-only VIEW_ANALYTICS is still permitted when partner is suspended
    session2 = AsyncMock()
    session2.execute = AsyncMock(return_value=res_member)
    await enforce_organization_permission(
        session2, owner_user, "partner-stanford", OrgPermission.VIEW_ANALYTICS
    )


@pytest.mark.asyncio
async def test_partner_usecase_blocks_suspended_updates_and_deletes_paired_org():
    suspended_p = Partner(
        id="p-susp", name="Susp Org", slug="susp-org", status="SUSPENDED"
    )
    mock_repo = AsyncMock()
    mock_repo.get_by_id.return_value = suspended_p
    mock_repo.delete.return_value = True

    mock_org_repo = AsyncMock()
    mock_org_repo.delete_organization.return_value = True

    owner = CurrentUser(id="owner-1", email="owner@susp.edu", role="INSTRUCTOR")
    admin = CurrentUser(id="admin-1", email="admin@lms.ai", role="USER_ROLE_ADMIN")

    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    uc = PartnerUseCase(
        repo=mock_repo,
        org_repo_factory=lambda _s: mock_org_repo,
    )

    with (
        patch(
            "src.modules.partner.application.partner_usecase.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.partner.application.partner_usecase.enforce_strict_organization_permission",
            new_callable=AsyncMock,
        ),
    ):
        with pytest.raises(PermissionError, match="tạm khóa"):
            await uc.update_partner(
                partner_id="p-susp", name="Renamed", current_user=owner
            )
        with pytest.raises(PermissionError, match="tạm khóa"):
            await uc.rotate_key_pair(partner_id="p-susp", current_user=owner)

        deleted = await uc.delete_partner(partner_id="p-susp", current_user=admin)
        assert deleted is True
        mock_org_repo.delete_organization.assert_awaited_once_with("p-susp")


# ---------------------------------------------------------------------------
# 5. Organization Member role guard, audit logs, multi-owner self-leave,
#    and multi-owner invitation governance
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_add_member_blocks_non_admin_modifying_owner_and_logs_role_change():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    owner_actor = CurrentUserContext(id="owner-1", role="INSTRUCTOR")
    target_user = User(
        id="u-target",
        email="target@org.edu",
        full_name="Target User",
        role=UserRole.INSTRUCTOR,
    )

    mock_id_repo = AsyncMock()
    mock_id_repo.get_by_email.return_value = target_user

    mock_org_repo = AsyncMock()
    mock_org_repo.get_organization_by_id.return_value = Organization(
        id="org-1", name="Org 1", slug="org-1"
    )
    mock_org_repo.get_member.return_value = OrganizationMember(
        id="m-owner",
        user_id="u-target",
        organization_id="org-1",
        role_id="OWNER",
        status="ACTIVE",
    )

    uc = OrganizationUseCase()
    with (
        patch(
            "src.modules.identity.application.organization_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.enforce_strict_organization_permission",
            new_callable=AsyncMock,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.repo_module.IdentityRepository",
            return_value=mock_id_repo,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.repo_module.OrganizationRepository",
            return_value=mock_org_repo,
        ),
    ):
        with pytest.raises(PermissionError, match="Chủ sở hữu"):
            await uc.add_organization_member(
                email="target@org.edu",
                role_id="MEMBER",
                organization_id="org-1",
                current_user=owner_actor,
            )

        # Updating a non-owner role writes ORGANIZATION_AUDIT_ACTION_ROLE_CHANGED
        mock_org_repo.get_member.return_value = OrganizationMember(
            id="m-inst",
            user_id="u-target",
            organization_id="org-1",
            role_id="INSTRUCTOR",
            status="ACTIVE",
        )
        # Adding/assigning TA at the Organization level is rejected (TA is course-level only)
        with pytest.raises(ValueError, match="không hợp lệ"):
            await uc.add_organization_member(
                email="target@org.edu",
                role_id="TA",
                organization_id="org-1",
                current_user=owner_actor,
            )

        mock_org_repo.list_members_with_details.return_value = [
            {"user_id": "u-target", "role_id": "MEMBER"}
        ]
        res = await uc.add_organization_member(
            email="target@org.edu",
            role_id="MEMBER",
            organization_id="org-1",
            current_user=owner_actor,
        )
        assert res["role_id"] == "MEMBER"
        mock_org_repo.create_audit_log.assert_awaited_once()
        assert mock_org_repo.create_audit_log.await_args is not None
        assert (
            mock_org_repo.create_audit_log.await_args.kwargs["action"]
            == "ORGANIZATION_AUDIT_ACTION_ROLE_CHANGED"
        )


@pytest.mark.asyncio
async def test_remove_member_allows_owner_self_leave_when_another_owner_exists():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    owner_actor = CurrentUserContext(id="owner-1", role="INSTRUCTOR")
    mock_org_repo = AsyncMock()
    mock_org_repo.get_organization_by_id.return_value = Organization(
        id="org-1", name="Org 1", slug="org-1"
    )
    mock_org_repo.get_member.return_value = OrganizationMember(
        id="m-owner-1",
        user_id="owner-1",
        organization_id="org-1",
        role_id="OWNER",
        status="ACTIVE",
    )
    mock_org_repo.remove_member.return_value = True

    uc = OrganizationUseCase()
    with (
        patch(
            "src.modules.identity.application.organization_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.repo_module.OrganizationRepository",
            return_value=mock_org_repo,
        ),
    ):
        # Sole owner -> blocked
        mock_org_repo.count_active_owners.return_value = 1
        with pytest.raises(PermissionError, match="duy nhất"):
            await uc.remove_organization_member(
                user_id="owner-1", organization_id="org-1", current_user=owner_actor
            )

        # 2 active owners -> allowed
        mock_org_repo.count_active_owners.return_value = 2
        ok = await uc.remove_organization_member(
            user_id="owner-1", organization_id="org-1", current_user=owner_actor
        )
        assert ok is True
        mock_org_repo.remove_member.assert_awaited_once_with(
            user_id="owner-1", org_id="org-1"
        )


@pytest.mark.asyncio
async def test_enterprise_seat_invitation_validates_quota_and_allows_sibling_owner_cancel():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    owner_2 = CurrentUserContext(
        id="owner-2", email="owner2@org.edu", role="INSTRUCTOR"
    )

    exhausted_lic = EnterpriseLicense(
        key="ENT-FULL",
        partner_name="Org 1",
        organization_id="org-1",
        total_seats=5,
        used_seats=5,
        is_active=True,
        scope_type=ScopeType.ORG_COURSES,
    )
    mock_lic_repo = AsyncMock()
    mock_lic_repo.get_by_key.return_value = exhausted_lic
    mock_lic_repo.is_partner_suspended.return_value = False

    mock_inv_repo = AsyncMock()
    mock_inv_repo.find_pending.return_value = None

    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id.return_value = User(
        id="owner-2",
        email="owner2@org.edu",
        full_name="Owner 2",
        role=UserRole.INSTRUCTOR,
    )
    mock_user_repo.get_by_email.return_value = None

    uc = InvitationUseCase()
    with (
        patch(
            "src.modules.identity.application.invitation_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.permissions.enforce_strict_organization_permission",
            new_callable=AsyncMock,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.IdentityRepository",
            return_value=mock_user_repo,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.EnterpriseLicenseRepository",
            return_value=mock_lic_repo,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.InvitationRepository",
            return_value=mock_inv_repo,
        ),
    ):
        with pytest.raises(ValueError, match="hết số lượng"):
            await uc.create_invitation(
                invitation_type="INVITATION_TYPE_ENTERPRISE_SEAT",
                invitee_email="learner@org.edu",
                target_id="ENT-FULL",
                target_name="Org 1",
                current_user=owner_2,
            )

        # Sibling owner can cancel an invitation created by owner-1
        pending_inv = Invitation(
            id="inv-seat-1",
            type=InvitationType.ENTERPRISE_SEAT,
            inviter_id="owner-1",
            inviter_name="Owner 1",
            inviter_email="owner1@org.edu",
            invitee_email="learner@org.edu",
            target_id="ENT-FULL",
            target_name="Org 1",
            role_id="MEMBER",
            token_hash="hash",
            status=InvitationStatus.PENDING,
            expires_at=(datetime.now(UTC) + timedelta(days=5)).isoformat(),
        )
        mock_inv_repo.get_by_id.return_value = pending_inv
        mock_inv_repo.save.side_effect = lambda inv: inv
        cancelled = await uc.cancel_invitation(
            invitation_id="inv-seat-1", current_user=owner_2
        )
        assert cancelled is True
        assert pending_inv.status == InvitationStatus.CANCELLED
