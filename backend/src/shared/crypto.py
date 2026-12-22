"""Shared cryptographic helpers for Partner RSA key encryption and Open Badges 3.0 signing."""

import base64
import hashlib
import logging
from datetime import datetime
from typing import Any

import jwt
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

from src.shared.config import settings

logger = logging.getLogger(__name__)

# RS256 is the algorithm every Open Badges 3.0 verifier must support
BADGE_SIGNING_ALGORITHM = "RS256"
PARTNER_KEY_SIZE_BITS = 2048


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
        hashlib.sha256(f"partner-signing-key:{raw_secret}".encode()).digest()
    )
    return Fernet(derived_key)


def generate_partner_key_pair() -> tuple[str, str]:
    """Generates an RSA key pair and returns (public_pem, encrypted_private_pem)."""
    priv = rsa.generate_private_key(
        public_exponent=65537, key_size=PARTNER_KEY_SIZE_BITS
    )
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


def is_partner_signing_key(public_key_pem: str) -> bool:
    """Tells whether a stored public key is an RSA key that can verify signed badges."""
    try:
        key = serialization.load_pem_public_key(public_key_pem.encode("utf-8"))
    except (ValueError, UnsupportedAlgorithm):
        return False
    return isinstance(key, rsa.RSAPublicKey)


def _load_partner_private_key(
    encrypted_private_key_pem: str,
) -> rsa.RSAPrivateKey:
    priv_pem = _get_partner_key_fernet().decrypt(
        encrypted_private_key_pem.encode("utf-8")
    )
    private_key = serialization.load_pem_private_key(priv_pem, password=None)
    if not isinstance(private_key, rsa.RSAPrivateKey):
        raise TypeError("Khóa bí mật đối tác không phải RSA.")
    return private_key


def sign_open_badge_credential(
    credential: dict[str, Any], encrypted_private_key_pem: str
) -> str:
    """Signs an Open Badges 3.0 credential as a VC-JWT (compact JWS, RS256).

    The public key travels in the `jwk` header so any third party can check the badge.
    """
    private_key = _load_partner_private_key(encrypted_private_key_pem)
    claims = {
        **credential,
        "iss": credential["issuer"]["id"],
        "jti": credential["id"],
        "nbf": int(datetime.fromisoformat(credential["validFrom"]).timestamp()),
        "sub": credential["credentialSubject"]["id"],
    }
    public_jwk = {
        name: value
        for name, value in RSAAlgorithm.to_jwk(
            private_key.public_key(), as_dict=True
        ).items()
        if name in {"kty", "n", "e"}
    }
    return jwt.encode(
        claims,
        private_key,
        algorithm=BADGE_SIGNING_ALGORITHM,
        headers={"jwk": public_jwk},
    )


def verify_open_badge_credential(
    badge_jws: str, public_key_pems: list[str]
) -> dict[str, Any] | None:
    """Returns the signed claims if one of the issuer's own keys signed the badge, else None.

    The key embedded in the badge header is ignored: anyone can embed their own key.
    """
    for pem in public_key_pems:
        try:
            return jwt.decode(
                badge_jws,
                pem,
                algorithms=[BADGE_SIGNING_ALGORITHM],
                options={"verify_nbf": False},
            )
        except (jwt.PyJWTError, ValueError, TypeError):
            continue
    return None
