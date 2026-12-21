"""Security regression tests for Section 2.1 (Identity, Authorization & Multi-Tenant)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.identity.application.auth_usecase import AuthUseCase
from src.modules.identity.application.invitation_usecase import InvitationUseCase
from src.modules.identity.application.organization_usecase import OrganizationUseCase
from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID, User, UserRole
from src.modules.partner.application.partner_usecase import PartnerUseCase
from src.modules.partner.domain import Partner
from src.shared.access_policy import AccessPolicyService
from src.shared.auth import CurrentUserContext


@pytest.mark.asyncio
async def test_public_register_forces_learner_role_even_when_instructor_requested():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    mock_repo = AsyncMock()
    mock_repo.get_by_email.return_value = None
    mock_repo.save.side_effect = lambda u: u

    with (
        patch(
            "src.modules.identity.application.auth_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.auth_usecase.repo_module.IdentityRepository",
            return_value=mock_repo,
        ),
        patch(
            "src.modules.identity.application.auth_usecase.EventBus.publish",
            new_callable=AsyncMock,
        ),
    ):
        auth_uc = AuthUseCase()
        user, err = await auth_uc.register(
            email="attacker@example.com",
            password="Password1",
            full_name="Attacker",
            role_str=UserRole.INSTRUCTOR.value,
        )

    assert err == ""
    assert user is not None
    assert user.role == UserRole.LEARNER


@pytest.mark.asyncio
async def test_google_register_verify_blocks_unverified_email():
    with patch(
        "src.modules.identity.application.auth_usecase._exchange_google_code",
        new_callable=AsyncMock,
        return_value={
            "email": "spoof@stanford.edu",
            "google_id": "g_123",
            "name": "Spoof",
            "picture": "",
            "email_verified": False,
        },
    ):
        auth_uc = AuthUseCase()
        temp_tok, _em, _fn, _av, _exists, err = await auth_uc.google_register_verify(
            authorization_code="code_1"
        )
    assert temp_tok == ""
    assert "chưa xác minh" in err


@pytest.mark.asyncio
async def test_verify_paid_access_blocks_instructor_on_other_instructors_course():
    instructor_user = User(
        id="inst_other",
        email="other@example.com",
        full_name="Other Instructor",
        role=UserRole.INSTRUCTOR,
    )
    mock_session = AsyncMock()
    # Course belongs to inst_owner, NOT inst_other -> is_staff=False on community course
    course_result = MagicMock()
    course_result.first.return_value = (
        "course_owned_by_someone_else",
        "partner_community",
        None,
        False,
    )
    mock_session.execute.return_value = course_result

    mock_id_repo = AsyncMock()
    mock_id_repo.get_by_id.return_value = instructor_user

    mock_payment_repo = AsyncMock()
    mock_payment_repo.get_active_subscription.return_value = None
    mock_payment_repo.has_active_purchase.return_value = False

    mock_cert_repo = AsyncMock()
    mock_cert_repo.list_financial_aids_by_user.return_value = []

    with (
        patch(
            "src.modules.identity.infrastructure.repository.IdentityRepository",
            return_value=mock_id_repo,
        ),
        patch(
            "src.modules.payment.infrastructure.repository.PaymentRepository",
            return_value=mock_payment_repo,
        ),
        patch(
            "src.modules.certificate.infrastructure.repository.CertificateRepository",
            return_value=mock_cert_repo,
        ),
    ):
        is_paid, err = await AccessPolicyService.verify_paid_access(
            mock_session, "inst_other", "course_owned_by_someone_else"
        )

    assert is_paid is False
    assert "Audit Mode" in err


@pytest.mark.asyncio
async def test_verify_paid_access_allows_course_owner_and_co_instructor():
    instructor_user = User(
        id="inst_owner",
        email="owner@example.com",
        full_name="Course Owner",
        role=UserRole.INSTRUCTOR,
    )
    mock_session = AsyncMock()
    course_result = MagicMock()
    course_result.first.return_value = (
        "course_1",
        "partner_community",
        None,
        True,
    )
    mock_session.execute.return_value = course_result

    mock_id_repo = AsyncMock()
    mock_id_repo.get_by_id.return_value = instructor_user

    with patch(
        "src.modules.identity.infrastructure.repository.IdentityRepository",
        return_value=mock_id_repo,
    ):
        is_paid, err = await AccessPolicyService.verify_paid_access(
            mock_session, "inst_owner", "course_1"
        )

    assert is_paid is True
    assert err == ""


@pytest.mark.asyncio
async def test_create_invitation_rejects_unspecified_type():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id.return_value = User(
        id="attacker_1",
        email="attacker@example.com",
        full_name="Attacker",
        role=UserRole.LEARNER,
    )

    inv_uc = InvitationUseCase()
    attacker = CurrentUserContext(
        id="attacker_1", email="attacker@example.com", role="USER_ROLE_LEARNER"
    )

    with (
        patch(
            "src.modules.identity.application.invitation_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.IdentityRepository",
            return_value=mock_user_repo,
        ),
        pytest.raises(ValueError, match="Loại lời mời không hợp lệ"),
    ):
        await inv_uc.create_invitation(
            invitation_type="",
            invitee_email="attacker@example.com",
            target_id="partner-stanford",
            role_id="OWNER",
            current_user=attacker,
        )


@pytest.mark.asyncio
async def test_organization_usecase_blocks_partner_community_bypass_and_owner_escalation():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    mock_org_repo = AsyncMock()
    mock_org_repo.get_organization_by_id.return_value = None

    org_uc = OrganizationUseCase()
    learner = CurrentUserContext(
        id="learner_1", email="learner@example.com", role="USER_ROLE_LEARNER"
    )

    with (
        patch(
            "src.modules.identity.application.organization_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.repo_module.OrganizationRepository",
            return_value=mock_org_repo,
        ),
        pytest.raises(PermissionError, match="tổ chức mặc định"),
    ):
        await org_uc.add_organization_member(
            email="victim@example.com",
            role_id="INSTRUCTOR",
            organization_id=INTERNAL_SYSTEM_ORG_ID,
            current_user=learner,
        )

    # Non-admin Org Owner cannot directly assign OWNER role
    org_owner = CurrentUserContext(
        id="owner_1", email="owner@acme.com", role="USER_ROLE_INSTRUCTOR"
    )
    mock_identity_repo = AsyncMock()
    mock_identity_repo.get_by_email.return_value = User(
        id="u_2", email="u2@acme.com", full_name="User 2", role=UserRole.LEARNER
    )

    with (
        patch(
            "src.modules.identity.application.organization_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.repo_module.OrganizationRepository",
            return_value=mock_org_repo,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.repo_module.IdentityRepository",
            return_value=mock_identity_repo,
        ),
        patch(
            "src.modules.identity.application.organization_usecase.enforce_strict_organization_permission",
            new_callable=AsyncMock,
        ),
        pytest.raises(PermissionError, match="Chủ sở hữu Tổ chức"),
    ):
        await org_uc.add_organization_member(
            email="u2@acme.com",
            role_id="OWNER",
            organization_id="org-acme",
            current_user=org_owner,
        )


@pytest.mark.asyncio
async def test_partner_allowed_domains_blocks_public_and_duplicate_domains():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session

    existing_partner = Partner(
        id="partner-stanford",
        name="Stanford Online",
        slug="stanford-online",
        allowed_domains=["stanford.edu"],
    )
    target_partner = Partner(
        id="partner-acme",
        name="Acme Corp",
        slug="acme-corp",
        allowed_domains=["acme.com"],
    )

    mock_repo = AsyncMock()
    mock_repo.get_by_slug.return_value = None
    mock_repo.get_by_id.return_value = target_partner
    mock_repo.list_all.return_value = [existing_partner, target_partner]

    admin_user = CurrentUserContext(id="admin_1", role="USER_ROLE_ADMIN")
    partner_uc = PartnerUseCase(repo=mock_repo)

    with (
        patch(
            "src.modules.partner.application.partner_usecase.async_session_scope",
            mock_scope,
        ),
        pytest.raises(ValueError, match="tên miền công cộng"),
    ):
        await partner_uc.create_partner(
            name="Bad Org",
            slug="bad-org",
            allowed_domains=["@gmail.com"],
            current_user=admin_user,
        )

    with (
        patch(
            "src.modules.partner.application.partner_usecase.async_session_scope",
            mock_scope,
        ),
        pytest.raises(ValueError, match="đã được đăng ký bởi đối tác"),
    ):
        await partner_uc.update_partner(
            partner_id="partner-acme",
            allowed_domains=["stanford.edu"],
            current_user=admin_user,
        )
