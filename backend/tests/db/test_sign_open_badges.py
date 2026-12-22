import jwt
import pytest
from sqlalchemy import select

from src.modules.catalog.infrastructure.models import CourseModel
from src.modules.certificate.application.certificate_usecase import CertificateUseCase
from src.modules.certificate.infrastructure.models import CertificateModel
from src.modules.certificate.infrastructure.repository import CertificateRepository
from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
from src.modules.partner.infrastructure.models import PartnerModel
from src.scripts.sign_open_badges import sign_missing_open_badges
from src.shared.infrastructure.database import async_session_scope


@pytest.mark.asyncio
async def test_sign_missing_open_badges_is_idempotent_and_verifiable():
    async with async_session_scope() as session:
        course = (
            await session.scalars(
                select(CourseModel).where(CourseModel.issuer_partner_id.is_not(None))
            )
        ).first()
        if course is None:
            course = CourseModel(
                id="badge-course",
                title="Badge",
                slug="badge-course",
                description="Badge",
                issuer_partner_id=INTERNAL_SYSTEM_ORG_ID,
            )
            session.add(course)
        # A partner whose stored public key is not usable
        partner = await session.get(PartnerModel, course.issuer_partner_id)
        assert partner is not None
        partner.public_key_pem = "old-public-key"
        partner.encrypted_private_key_pem = ""
        session.add(
            CertificateModel(
                certificate_id="CERT-BADGETEST1",
                user_id="badge-test-user",
                course_id=course.id,
                learner_name="Learner",
                course_title="Badge",
                partner_name=partner.name,
                partner_logo_url="",
                issue_date="02/01/2026",
                verification_url="/verify/CERT-BADGETEST1",
                qr_code_url="",
            )
        )
        await session.flush()

        assert await sign_missing_open_badges(session) >= 1
        cert = await session.get(CertificateModel, "CERT-BADGETEST1")
        assert cert is not None
        first_badge = cert.open_badge_jws
        assert jwt.decode(first_badge, options={"verify_signature": False})[
            "validFrom"
        ].startswith("2026-01-02")
        assert "old-public-key" in partner.historical_public_keys

        assert await sign_missing_open_badges(session) == 0
        assert cert.open_badge_jws == first_badge

        repo = CertificateRepository(session)
        ok, _, _ = await CertificateUseCase(repo=repo).verify_certificate_public(
            "CERT-BADGETEST1"
        )
        assert ok is True

        # A usable public key without its private key cannot sign, so it is replaced too
        orphan_key = partner.public_key_pem
        partner.encrypted_private_key_pem = ""
        await sign_missing_open_badges(session)
        assert partner.encrypted_private_key_pem
        assert orphan_key in partner.historical_public_keys

        # Without its own key the partner is replaced by the platform as issuer
        partner.encrypted_private_key_pem = ""
        issuer = await repo.get_course_badge_issuer(course.id)
        platform = await session.get(PartnerModel, INTERNAL_SYSTEM_ORG_ID)
        assert platform is not None
        if partner.id != platform.id:
            assert issuer is not None
            assert issuer.slug == platform.slug
