"""Seed data for Identity, Organizations, Partners, and Enterprise Licenses."""

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.identity.application import hash_password
from src.modules.identity.domain import (
    INTERNAL_SYSTEM_ORG_ID,
    INTERNAL_SYSTEM_ORG_NAME,
    INTERNAL_SYSTEM_ORG_SLUG,
    UserRole,
)
from src.modules.identity.infrastructure.models import (
    EnterpriseLicenseModel,
    OrganizationMemberModel,
    OrganizationModel,
    UserModel,
)
from src.modules.partner.infrastructure.models import PartnerModel
from src.scripts.seeds.s3_assets import partner_logo_url, signature_url


async def seed_identity_and_partners(
    session: AsyncSession, *, use_s3: bool = False
) -> None:
    """Seed partners, enterprise licenses, organizations, and standard role users."""
    partner_stanford = PartnerModel(
        id="partner-stanford",
        name="Stanford Online",
        slug="stanford-online",
        description="Stanford Online offers lifelong learning opportunities from Stanford University.",
        logo_url=partner_logo_url("stanford-online", use_s3=use_s3),
        banner_url="https://images.unsplash.com/photo-1541339907198-e08756dedf3f",
        website_url="https://online.stanford.edu",
        allowed_domains=["stanford.edu", "online.stanford.edu"],
        signature_image_url=signature_url("stanford-online", use_s3=use_s3),
        signer_name="Prof. Jennifer Widom",
        signer_title="Dean of Stanford Engineering",
        public_key_pem="-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAstanford...\n-----END PUBLIC KEY-----",
        created_at="2026-07-20T00:00:00Z",
        updated_at="2026-07-20T00:00:00Z",
    )
    partner_dl = PartnerModel(
        id="partner-deeplearning-ai",
        name="DeepLearning.AI",
        slug="deeplearning-ai",
        description="Empowering people to build an AI-powered future through world-class education.",
        logo_url=partner_logo_url("deeplearning-ai", use_s3=use_s3),
        banner_url="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe",
        website_url="https://www.deeplearning.ai",
        allowed_domains=["deeplearning.ai"],
        signature_image_url=signature_url("deeplearning-ai", use_s3=use_s3),
        signer_name="Andrew Ng",
        signer_title="Founder, DeepLearning.AI",
        public_key_pem="-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAdeeplearning...\n-----END PUBLIC KEY-----",
        created_at="2026-07-20T00:00:00Z",
        updated_at="2026-07-20T00:00:00Z",
    )
    partner_gcp = PartnerModel(
        id="partner-google-cloud",
        name="Google Cloud",
        slug="google-cloud",
        description="Build your cloud skills with Google Cloud training and certifications.",
        logo_url=partner_logo_url("google-cloud", use_s3=use_s3),
        banner_url="https://images.unsplash.com/photo-1573164713988-8665fc963095",
        website_url="https://cloud.google.com/training",
        allowed_domains=["cloud.google.com", "google.com"],
        signature_image_url=signature_url("google-cloud", use_s3=use_s3),
        signer_name="Thomas Kurian",
        signer_title="CEO, Google Cloud",
        public_key_pem="-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAgooglecloud...\n-----END PUBLIC KEY-----",
        created_at="2026-07-20T00:00:00Z",
        updated_at="2026-07-20T00:00:00Z",
    )
    partner_neu = PartnerModel(
        id="partner-neu",
        name="NEU Business School",
        slug="neu-business-school",
        description="NEU Business School - Trường Đại học Kinh tế Quốc dân đào tạo kinh tế & quản trị kinh doanh hàng đầu.",
        logo_url=partner_logo_url("neu", use_s3=use_s3),
        banner_url="https://images.unsplash.com/photo-1541339907198-e08756dedf3f",
        website_url="https://neu.edu.vn",
        allowed_domains=["neu.edu.vn"],
        signature_image_url=signature_url("neu", use_s3=use_s3),
        signer_name="GS. TS. Phạm Hồng Chương",
        signer_title="Hiệu trưởng Trường Đại học Kinh tế Quốc dân",
        public_key_pem="-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAneu...\n-----END PUBLIC KEY-----",
        created_at="2026-07-20T00:00:00Z",
        updated_at="2026-07-20T00:00:00Z",
    )
    platform_logo = partner_logo_url(INTERNAL_SYSTEM_ORG_SLUG, use_s3=use_s3)
    existing_platform = await session.get(PartnerModel, INTERNAL_SYSTEM_ORG_ID)
    if existing_platform is None:
        partner_platform = PartnerModel(
            id=INTERNAL_SYSTEM_ORG_ID,
            name=INTERNAL_SYSTEM_ORG_NAME,
            slug=INTERNAL_SYSTEM_ORG_SLUG,
            description="Tổ chức phát hành chứng chỉ chính thức của nền tảng LMS AI Platform dành cho các khóa học và chương trình chuyên ngành mở.",
            logo_url=platform_logo,
            banner_url="https://images.unsplash.com/photo-1522202176988-66273c2fd55f",
            website_url="https://lmsaiplatform.click",
            allowed_domains=[],
            signature_image_url=signature_url("default", use_s3=use_s3),
            signer_name="Ban Giám đốc LMS AI Platform",
            signer_title="Đại diện Nền tảng LMS AI Platform",
            public_key_pem="",
            created_at="2026-07-20T00:00:00Z",
            updated_at="2026-07-20T00:00:00Z",
        )
        session.add(partner_platform)
    else:
        if existing_platform.name == "Coursera Project Network":
            existing_platform.name = INTERNAL_SYSTEM_ORG_NAME
        if existing_platform.slug == "coursera-project-network":
            existing_platform.slug = INTERNAL_SYSTEM_ORG_SLUG
        if (
            not existing_platform.logo_url
            or "coursera-project-network" in existing_platform.logo_url
        ):
            existing_platform.logo_url = platform_logo
        if (
            not existing_platform.signature_image_url
            or "coursera-project-network" in existing_platform.signature_image_url
        ):
            existing_platform.signature_image_url = signature_url(
                "default", use_s3=use_s3
            )

    for partner in (
        partner_stanford,
        partner_dl,
        partner_gcp,
        partner_neu,
    ):
        await session.merge(partner)

    # Clean up legacy underscore org IDs before merging 1-to-1 Partner <-> Organization rows
    legacy_org_ids = ("partner_stanford", "partner_neu")
    await session.execute(
        delete(OrganizationMemberModel).where(
            OrganizationMemberModel.organization_id.in_(legacy_org_ids)
        )
    )
    await session.execute(
        delete(OrganizationModel).where(OrganizationModel.id.in_(legacy_org_ids))
    )
    await session.flush()

    organizations = [
        OrganizationModel(
            id="org_system_internal",
            name="System Internal Organization",
            slug="system-internal",
            avatar_url="",
        ),
        OrganizationModel(
            id=INTERNAL_SYSTEM_ORG_ID,
            name=INTERNAL_SYSTEM_ORG_NAME,
            slug=INTERNAL_SYSTEM_ORG_SLUG,
            avatar_url=platform_logo,
        ),
        OrganizationModel(
            id="partner-stanford",
            name="Stanford Online",
            slug="stanford-online",
            avatar_url=partner_logo_url("stanford-online", use_s3=use_s3),
        ),
        OrganizationModel(
            id="partner-deeplearning-ai",
            name="DeepLearning.AI",
            slug="deeplearning-ai",
            avatar_url=partner_logo_url("deeplearning-ai", use_s3=use_s3),
        ),
        OrganizationModel(
            id="partner-google-cloud",
            name="Google Cloud",
            slug="google-cloud",
            avatar_url=partner_logo_url("google-cloud", use_s3=use_s3),
        ),
        OrganizationModel(
            id="partner-neu",
            name="NEU Business School",
            slug="neu-business-school",
            avatar_url=partner_logo_url("neu", use_s3=use_s3),
        ),
    ]
    for org in organizations:
        await session.merge(org)
    await session.flush()

    # Enterprise Licenses (merged after organizations exist so FK organization_id succeeds)
    licenses = [
        EnterpriseLicenseModel(
            key="ENT-DEMO-2026-X99",
            partner_name="DeepLearning.AI Partner Program",
            organization_id="partner-deeplearning-ai",
            total_seats=500,
            used_seats=1,
            is_active=True,
            scope_type="ORG_COURSES",
        ),
        EnterpriseLicenseModel(
            key="ENT-STANFORD-2026",
            partner_name="Stanford Online Enterprise",
            organization_id="partner-stanford",
            total_seats=300,
            used_seats=0,
            is_active=True,
            scope_type="ORG_COURSES",
        ),
        EnterpriseLicenseModel(
            key="ENT-UNI-HCMUT-2026",
            partner_name="Trường Đại học Bách Khoa TP.HCM",
            organization_id=None,
            total_seats=1000,
            used_seats=1,
            is_active=True,
            scope_type="ALL_COURSES",
        ),
        EnterpriseLicenseModel(
            key="ENT-TECH-FPT-2026",
            partner_name="FPT Software Enterprise Academy",
            organization_id=None,
            total_seats=250,
            used_seats=0,
            is_active=True,
            scope_type="ALL_COURSES",
        ),
    ]
    for lic in licenses:
        await session.merge(lic)

    # Standard Users across Roles (Password for all seed accounts: 123456)
    default_pw_hash = hash_password("123456")

    users = [
        UserModel(
            id="user_learner_demo",
            email="learner@coursera.ai",
            full_name="Nguyễn Văn A",
            role=UserRole.LEARNER,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=learner@coursera.ai",
            enterprise_seat_key="ENT-DEMO-2026-X99",
            password_hash=default_pw_hash,
        ),
        UserModel(
            id="user_learner_02",
            email="learner2@coursera.ai",
            full_name="Trần Thu Hà",
            role=UserRole.LEARNER,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=learner2@coursera.ai",
            enterprise_seat_key="ENT-UNI-HCMUT-2026",
            password_hash=default_pw_hash,
        ),
        UserModel(
            id="user_learner_03",
            email="learner3@coursera.ai",
            full_name="Phạm Quốc Bảo",
            role=UserRole.LEARNER,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=learner3@coursera.ai",
            enterprise_seat_key="",
            password_hash=default_pw_hash,
        ),
        UserModel(
            id="user_instructor_01",
            email="instructor@coursera.ai",
            full_name="Prof. Andrew Ng",
            role=UserRole.INSTRUCTOR,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=instructor@coursera.ai",
            enterprise_seat_key="",
            password_hash=default_pw_hash,
            title="Founder, DeepLearning.AI & Adjunct Professor, Stanford University",
            signature_image_url=signature_url("deeplearning-ai", use_s3=use_s3),
        ),
        UserModel(
            id="user_ta_01",
            email="ta@coursera.ai",
            full_name="ThS. Nguyễn Hoàng Nam",
            role=UserRole.LEARNER,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=ta@coursera.ai",
            enterprise_seat_key="",
            password_hash=default_pw_hash,
        ),
        UserModel(
            id="user_admin_01",
            email="admin@coursera.ai",
            full_name="Platform Admin",
            role=UserRole.ADMIN,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=admin@coursera.ai",
            enterprise_seat_key="",
            password_hash=default_pw_hash,
        ),
        UserModel(
            id="user_partner_01",
            email="partner@coursera.ai",
            full_name="Stanford Organization Admin",
            role=UserRole.LEARNER,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=partner@coursera.ai",
            enterprise_seat_key="",
            password_hash=default_pw_hash,
        ),
        UserModel(
            id="user_instructor_econ",
            email="tuan.tran@neu.edu.vn",
            full_name="PGS. TS. Trần Minh Tuấn",
            role=UserRole.INSTRUCTOR,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=tuan.tran@neu.edu.vn",
            enterprise_seat_key="",
            password_hash=default_pw_hash,
            signature_image_url=signature_url("neu", use_s3=use_s3),
        ),
    ]
    for user in users:
        existing_u = await session.get(UserModel, user.id)
        if existing_u is not None:
            if (
                existing_u.avatar_url
                and "api.dicebear.com" not in existing_u.avatar_url
            ):
                user.avatar_url = existing_u.avatar_url
            if existing_u.google_id and not user.google_id:
                user.google_id = existing_u.google_id
        await session.merge(user)
    await session.flush()

    org_members = [
        OrganizationMemberModel(
            id="member_admin_01",
            user_id="user_admin_01",
            organization_id="partner_community",
            role_id="OWNER",
            status="ACTIVE",
        ),
        OrganizationMemberModel(
            id="member_partner_01",
            user_id="user_partner_01",
            organization_id="partner-stanford",
            role_id="OWNER",
            status="ACTIVE",
        ),
        OrganizationMemberModel(
            id="member_instructor_01",
            user_id="user_instructor_01",
            organization_id="partner-stanford",
            role_id="INSTRUCTOR",
            status="ACTIVE",
        ),
        OrganizationMemberModel(
            id="member_instructor_dl_01",
            user_id="user_instructor_01",
            organization_id="partner-deeplearning-ai",
            role_id="OWNER",
            status="ACTIVE",
        ),
        OrganizationMemberModel(
            id="member_ta_01",
            user_id="user_ta_01",
            organization_id="partner-stanford",
            role_id="TA",
            status="ACTIVE",
        ),
        OrganizationMemberModel(
            id="member_instructor_econ",
            user_id="user_instructor_econ",
            organization_id="partner-neu",
            role_id="OWNER",
            status="ACTIVE",
        ),
    ]
    for member in org_members:
        await session.merge(member)
