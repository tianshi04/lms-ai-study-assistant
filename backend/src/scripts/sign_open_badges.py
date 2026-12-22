"""Sign an Open Badges 3.0 credential for every certificate that does not have one yet.

Safe to run repeatedly: certificates that already carry a badge are left untouched.
Partners without a usable RSA key pair get a new pair (their old public key is archived).

Usage: uv run python -m src.scripts.sign_open_badges
"""

import asyncio
import logging
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.certificate.application.certificate_usecase import (
    build_and_sign_open_badge,
)
from src.modules.certificate.domain import (
    CERTIFICATE_ISSUE_DATE_FORMAT,
    SPECIALIZATION_COURSE_ID_PREFIX,
)
from src.modules.certificate.infrastructure.models import CertificateModel
from src.modules.certificate.infrastructure.repository import CertificateRepository
from src.modules.partner.infrastructure.models import PartnerModel
from src.shared.crypto import generate_partner_key_pair, is_partner_signing_key
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.logging import setup_logging

logger = logging.getLogger(__name__)


async def _ensure_partner_keys(session: AsyncSession) -> None:
    for partner in await session.scalars(select(PartnerModel)):
        if partner.encrypted_private_key_pem and is_partner_signing_key(
            partner.public_key_pem
        ):
            continue
        if partner.public_key_pem:
            partner.historical_public_keys = [
                *(partner.historical_public_keys or []),
                partner.public_key_pem,
            ]
        partner.public_key_pem, partner.encrypted_private_key_pem = (
            generate_partner_key_pair()
        )
        logger.info("Generated signing key pair for partner %s", partner.id)
    await session.flush()


def _parse_issue_date(value: str) -> datetime:
    try:
        return datetime.strptime(value, CERTIFICATE_ISSUE_DATE_FORMAT).replace(
            tzinfo=UTC
        )
    except ValueError:
        return datetime.now(UTC)


async def sign_missing_open_badges(session: AsyncSession) -> int:
    """Signs badges for certificates without one and returns how many were signed."""
    await _ensure_partner_keys(session)
    repo = CertificateRepository(session)
    certificates = await session.scalars(
        select(CertificateModel).where(CertificateModel.open_badge_jws == "")
    )
    signed = 0
    for cert in certificates.all():
        email, _ = await repo.get_user_identity_info(cert.user_id)
        spec_id = cert.specialization_id or (
            cert.course_id.removeprefix(SPECIALIZATION_COURSE_ID_PREFIX)
            if cert.course_id.startswith(SPECIALIZATION_COURSE_ID_PREFIX)
            else None
        )
        issuer = (
            await repo.get_specialization_badge_issuer(spec_id)
            if spec_id
            else await repo.get_course_badge_issuer(cert.course_id)
        )
        program = "lộ trình" if spec_id else "khóa học"
        cert.open_badge_jws = build_and_sign_open_badge(
            certificate_id=cert.certificate_id,
            user_id=cert.user_id,
            email=email,
            title=cert.course_title,
            description=f"Chứng nhận xác thực hoàn thành {program} {cert.course_title}",
            criteria_path=(
                f"/specializations/{spec_id}"
                if spec_id
                else f"/courses/{cert.course_id}"
            ),
            issuer=issuer,
            issued_at=_parse_issue_date(cert.issue_date),
        )
        signed += bool(cert.open_badge_jws)
    await session.flush()
    logger.info("Signed %s Open Badges 3.0 credentials", signed)
    return signed


async def main() -> None:
    async with async_session_scope() as session:
        await sign_missing_open_badges(session)
        await session.commit()


if __name__ == "__main__":
    setup_logging()
    asyncio.run(main())
