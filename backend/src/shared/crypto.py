"""Shared cryptographic helpers for Partner ECDSA P-256 key encryption and OpenBadges signing."""

import base64
import hashlib
import json
import logging
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from src.shared.config import settings

logger = logging.getLogger(__name__)


def _get_partner_key_fernet() -> Fernet:
    """Derives a 32-byte Fernet key from PARTNER_KEY_ENCRYPTION_SECRET (fallback to JWT_SECRET)."""
    raw_secret = (settings.PARTNER_KEY_ENCRYPTION_SECRET or "").strip()
    if not raw_secret:
        if settings.ENV != "development":
            logger.warning(
                "PARTNER_KEY_ENCRYPTION_SECRET is empty in %s; falling back to JWT_SECRET derivation.",
                settings.ENV,
            )
        raw_secret = settings.JWT_SECRET
    derived_key = base64.urlsafe_b64encode(
        hashlib.sha256(f"partner-ecdsa-key:{raw_secret}".encode()).digest()
    )
    return Fernet(derived_key)


def generate_ec_key_pair() -> tuple[str, str]:
    """Generates an ECDSA P-256 key pair and returns (public_pem, encrypted_private_pem)."""
    priv = ec.generate_private_key(ec.SECP256R1())
    pub_pem = (
        priv.public_key()
        .public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        .decode("utf-8")
    )
    priv_pem = priv.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    encrypted_priv_pem = _get_partner_key_fernet().encrypt(priv_pem).decode("utf-8")
    return pub_pem, encrypted_priv_pem


def sign_with_partner_private_key(
    encrypted_private_key_pem: str, payload_bytes: bytes
) -> str:
    """Signs payload_bytes using the partner's encrypted ECDSA P-256 private key (base64url)."""
    if not encrypted_private_key_pem:
        return ""
    priv_pem = _get_partner_key_fernet().decrypt(
        encrypted_private_key_pem.encode("utf-8")
    )
    private_key = serialization.load_pem_private_key(priv_pem, password=None)
    if not isinstance(private_key, ec.EllipticCurvePrivateKey):
        raise TypeError("Khóa bí mật đối tác không phải ECDSA.")
    signature = private_key.sign(payload_bytes, ec.ECDSA(hashes.SHA256()))
    return base64.urlsafe_b64encode(signature).decode("ascii").rstrip("=")


def _canonical_open_badges_payload(assertion: dict[str, Any]) -> bytes:
    """Builds canonical JSON bytes of an OpenBadges assertion excluding the signature value."""
    clone = dict(assertion)
    verification = clone.get("verification")
    if isinstance(verification, dict):
        clone["verification"] = {
            k: v for k, v in verification.items() if k != "signature"
        }
    return json.dumps(clone, sort_keys=True, separators=(",", ":")).encode("utf-8")


def sign_open_badges_assertion(
    assertion: dict[str, Any], encrypted_private_key_pem: str
) -> dict[str, Any]:
    """Signs an OpenBadges assertion in-place-safe manner so the signature verifies against the final document."""
    if not encrypted_private_key_pem:
        return assertion
    signed_doc = dict(assertion)
    signed_doc["verification"] = {
        "type": "SignedBadge",
        "algorithm": "ES256",
    }
    canonical = _canonical_open_badges_payload(signed_doc)
    sig = sign_with_partner_private_key(encrypted_private_key_pem, canonical)
    if not sig:
        return assertion
    signed_doc["verification"] = {
        "type": "SignedBadge",
        "algorithm": "ES256",
        "signature": sig,
    }
    return signed_doc


def verify_open_badges_signature(
    assertion: dict[str, Any], public_key_pems: list[str]
) -> bool:
    """Verifies an ES256 SignedBadge assertion against active/historical ECDSA public keys."""
    verification = assertion.get("verification")
    if not isinstance(verification, dict) or verification.get("type") != "SignedBadge":
        return False
    sig_b64 = str(verification.get("signature") or "").strip()
    if not sig_b64:
        return False

    padding = "=" * (-len(sig_b64) % 4)
    try:
        sig_bytes = base64.urlsafe_b64decode(sig_b64 + padding)
    except Exception:  # noqa: BLE001
        return False

    canonical = _canonical_open_badges_payload(assertion)
    for raw_pem in public_key_pems:
        pem = (raw_pem or "").strip()
        if not pem:
            continue
        try:
            pub_key = serialization.load_pem_public_key(pem.encode("utf-8"))
            if isinstance(pub_key, ec.EllipticCurvePublicKey):
                pub_key.verify(sig_bytes, canonical, ec.ECDSA(hashes.SHA256()))
                return True
        except (InvalidSignature, ValueError, TypeError):
            continue
    return False
