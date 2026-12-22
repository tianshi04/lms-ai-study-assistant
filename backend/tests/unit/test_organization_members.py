from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.identity.application import IdentityUseCase
from src.modules.identity.domain import User, UserRole
from src.shared.auth import CurrentUserContext


@pytest.fixture(autouse=True)
def _mock_org_members_session_scope():
    mock_session = AsyncMock()
    mock_scope = MagicMock()
    mock_scope.return_value.__aenter__.return_value = mock_session
    with (
        patch(
            "src.modules.identity.application.organization_usecase.database.async_session_scope",
            mock_scope,
        ),
        patch(
            "src.modules.identity.infrastructure.repository.OrganizationRepository.get_organization_by_id",
            new_callable=AsyncMock,
            return_value=None,
        ),
        patch(
            "src.modules.identity.infrastructure.repository.OrganizationRepository.get_member",
            new_callable=AsyncMock,
            return_value=None,
        ),
        patch(
            "src.modules.identity.infrastructure.repository.OrganizationRepository.create_audit_log",
            new_callable=AsyncMock,
        ),
    ):
        yield mock_session


@pytest.mark.asyncio
async def test_add_organization_member_success():
    use_case = IdentityUseCase()
    admin_user = CurrentUserContext(id="admin_1", role="ADMIN")
    mock_user = User(
        id="user_123",
        email="testmember@example.com",
        full_name="Test Member",
        role=UserRole.INSTRUCTOR,
    )

    with (
        patch(
            "src.modules.identity.infrastructure.repository.IdentityRepository.get_by_email",
            new_callable=AsyncMock,
            return_value=mock_user,
        ),
        patch(
            "src.modules.identity.infrastructure.repository.OrganizationRepository.add_member",
            new_callable=AsyncMock,
        ) as mock_add_member,
        patch(
            "src.modules.identity.infrastructure.repository.OrganizationRepository.list_members_with_details",
            new_callable=AsyncMock,
            return_value=[
                {
                    "member_id": "member_001",
                    "user_id": "user_123",
                    "email": "testmember@example.com",
                    "full_name": "Test Member",
                    "avatar_url": "",
                    "role_id": "INSTRUCTOR",
                    "role_name": "Giảng viên Org",
                    "status": "ACTIVE",
                    "joined_at": "2026-08-03",
                }
            ],
        ),
    ):
        result = await use_case.add_organization_member(
            email="testmember@example.com",
            role_id="INSTRUCTOR",
            organization_id="org_default",
            current_user=admin_user,
        )

        assert result["user_id"] == "user_123"
        assert result["email"] == "testmember@example.com"
        assert result["role_id"] == "INSTRUCTOR"
        mock_add_member.assert_called_once_with(
            user_id="user_123",
            org_id="org_default",
            role_id="INSTRUCTOR",
            status="ACTIVE",
        )


@pytest.mark.asyncio
async def test_add_organization_member_permission_denied():
    use_case = IdentityUseCase()
    learner_user = CurrentUserContext(id="learner_1", role="LEARNER")

    with (
        patch(
            "src.modules.identity.application.organization_usecase.enforce_strict_organization_permission",
            new_callable=AsyncMock,
            side_effect=PermissionError(
                "Tài khoản của bạn chưa thuộc hoặc không có quyền truy cập Tổ chức 'org_default'"
            ),
        ),
        pytest.raises(PermissionError, match="chưa thuộc"),
    ):
        await use_case.add_organization_member(
            email="test@example.com",
            role_id="role_org_instructor",
            organization_id="org_default",
            current_user=learner_user,
        )


@pytest.mark.asyncio
async def test_add_organization_member_user_not_found():
    use_case = IdentityUseCase()
    admin_user = CurrentUserContext(id="admin_1", role="ADMIN")

    with (
        patch(
            "src.modules.identity.infrastructure.repository.IdentityRepository.get_by_email",
            new_callable=AsyncMock,
            return_value=None,
        ),
        pytest.raises(ValueError, match="Không tìm thấy người dùng với email"),
    ):
        await use_case.add_organization_member(
            email="nonexistent@example.com",
            role_id="role_org_instructor",
            organization_id="org_default",
            current_user=admin_user,
        )


@pytest.mark.asyncio
async def test_list_and_remove_organization_members():
    use_case = IdentityUseCase()
    admin_user = CurrentUserContext(id="admin_1", role="ADMIN")

    with patch(
        "src.modules.identity.infrastructure.repository.OrganizationRepository.list_members_with_details",
        new_callable=AsyncMock,
        return_value=[
            {
                "member_id": "member_001",
                "user_id": "user_123",
                "email": "testmember@example.com",
                "full_name": "Test Member",
                "avatar_url": "",
                "role_id": "role_org_instructor",
                "role_name": "Giảng viên Org",
                "status": "ACTIVE",
                "joined_at": "2026-08-03",
            }
        ],
    ):
        members = await use_case.list_organization_members(
            "org_default", current_user=admin_user
        )
        assert len(members) == 1
        assert members[0]["user_id"] == "user_123"

    with patch(
        "src.modules.identity.infrastructure.repository.OrganizationRepository.remove_member",
        new_callable=AsyncMock,
        return_value=True,
    ):
        success = await use_case.remove_organization_member(
            "user_123", "org_default", current_user=admin_user
        )
        assert success is True


@pytest.mark.asyncio
async def test_list_organization_members_blocks_cross_tenant_member():
    use_case = IdentityUseCase()
    org_a_owner = CurrentUserContext(id="owner_org_a", role="INSTRUCTOR")

    with (
        patch(
            "src.modules.identity.infrastructure.repository.OrganizationRepository.get_member",
            new_callable=AsyncMock,
            return_value=None,
        ),
        patch(
            "src.modules.identity.infrastructure.repository.OrganizationRepository.list_members_with_details",
            new_callable=AsyncMock,
            return_value=[{"user_id": "secret_org_b_member"}],
        ) as mock_list_details,
    ):
        members = await use_case.list_organization_members(
            "org_b", current_user=org_a_owner
        )
        assert members == []
        mock_list_details.assert_not_awaited()


@pytest.mark.asyncio
async def test_list_my_organizations_success():
    use_case = IdentityUseCase()
    current_user = CurrentUserContext(id="user_123", role="INSTRUCTOR")

    expected_orgs = [
        {
            "id": "partner_community",
            "name": "Coursera Project Network",
            "slug": "partner_community",
            "avatar_url": "",
            "role_in_org": "INSTRUCTOR",
            "status": "ACTIVE",
            "joined_at": "2026-08-01",
        }
    ]

    with patch(
        "src.modules.identity.infrastructure.repository.OrganizationRepository.list_user_organization_details",
        new_callable=AsyncMock,
        return_value=expected_orgs,
    ):
        result = await use_case.list_my_organizations(current_user=current_user)
        assert len(result) == 1
        assert result[0]["id"] == "partner_community"
        assert result[0]["role_in_org"] == "INSTRUCTOR"
