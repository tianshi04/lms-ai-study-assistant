import json
from datetime import UTC, datetime
from unittest.mock import AsyncMock

import jwt
import pytest

from src.modules.certificate.application.certificate_usecase import (
    CertificateUseCase,
    build_and_sign_open_badge,
)
from src.modules.certificate.domain import (
    BadgeIssuer,
    VerifiedCertificate,
    build_open_badge_credential,
)
from src.shared.crypto import generate_partner_key_pair, verify_open_badge_credential

ISSUED_AT = datetime(2026, 1, 2, tzinfo=UTC)


def _badge(encrypted_private_key_pem: str, certificate_id: str = "CERT-1") -> str:
    return build_and_sign_open_badge(
        certificate_id=certificate_id,
        user_id="u1",
        email="learner@example.com",
        title="Course 1",
        description="Completed Course 1",
        criteria_path="/courses/c1",
        issuer=BadgeIssuer("Partner", "partner", encrypted_private_key_pem),
        issued_at=ISSUED_AT,
    )


def _certificate(badge_jws: str) -> VerifiedCertificate:
    return VerifiedCertificate(
        certificate_id="CERT-1",
        user_id="u1",
        course_id="c1",
        learner_name="Learner",
        course_title="Course 1",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="02/01/2026",
        verification_url="/verify/CERT-1",
        qr_code_url="",
        open_badge_jws=badge_jws,
    )


def test_credential_follows_open_badges_3_and_hides_email():
    credential = build_open_badge_credential(
        base_url="https://lms.local/",
        certificate_id="CERT-1",
        user_id="u1",
        email="learner@example.com",
        title="Course 1",
        description="Completed Course 1",
        criteria_path="/courses/c1",
        issuer=BadgeIssuer("Partner", "partner", ""),
        issued_at=ISSUED_AT,
    )
    assert credential["type"] == ["VerifiableCredential", "OpenBadgeCredential"]
    assert credential["id"] == "https://lms.local/verify/CERT-1"
    assert credential["issuer"]["id"] == "https://lms.local/partners/partner"
    assert credential["validFrom"] == "2026-01-02T00:00:00+00:00"
    assert "learner@example.com" not in json.dumps(credential)


def test_signed_badge_carries_public_key_and_registered_claims():
    pub_pem, enc_priv_pem = generate_partner_key_pair()
    badge = _badge(enc_priv_pem)

    header = jwt.get_unverified_header(badge)
    assert set(header) == {"alg", "typ", "jwk"}
    assert header["alg"] == "RS256"
    assert set(header["jwk"]) == {"kty", "n", "e"}

    claims = verify_open_badge_credential(badge, [pub_pem])
    assert claims is not None
    assert claims["iss"] == claims["issuer"]["id"]
    assert claims["jti"] == claims["id"]
    assert claims["sub"] == claims["credentialSubject"]["id"]
    assert claims["nbf"] == int(ISSUED_AT.timestamp())


def test_verification_accepts_rotated_keys_but_not_the_embedded_key():
    old_pub, old_priv = generate_partner_key_pair()
    new_pub, _ = generate_partner_key_pair()
    badge = _badge(old_priv)
    assert verify_open_badge_credential(badge, ["not a key", new_pub, old_pub])
    assert verify_open_badge_credential(badge, [new_pub]) is None


def test_badge_is_empty_when_it_cannot_be_signed():
    assert _badge("not-an-encrypted-key") == ""


@pytest.mark.asyncio
async def test_public_verification_rejects_badge_of_another_certificate():
    pub_pem, enc_priv_pem = generate_partner_key_pair()
    repo = AsyncMock()
    repo.get_course_partner_public_keys.return_value = [pub_pem]
    uc = CertificateUseCase(repo=repo)

    repo.get_certificate_by_id.return_value = _certificate(_badge(enc_priv_pem))
    assert (await uc.verify_certificate_public("CERT-1"))[0] is True

    repo.get_certificate_by_id.return_value = _certificate(
        _badge(enc_priv_pem, certificate_id="CERT-2")
    )
    assert (await uc.verify_certificate_public("CERT-1"))[0] is False
