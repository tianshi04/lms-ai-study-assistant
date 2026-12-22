"""Open Badges 3.0 (W3C Verifiable Credentials) document for issued certificates."""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from src.modules.certificate.domain.constants import (
    OPEN_BADGE_ACHIEVEMENT_TYPE,
    OPEN_BADGE_CONTEXTS,
    OPEN_BADGE_SCHEMA_URL,
)


@dataclass(frozen=True)
class BadgeIssuer:
    """Partner that signs a badge."""

    name: str
    slug: str
    encrypted_private_key_pem: str


def build_open_badge_credential(
    *,
    base_url: str,
    certificate_id: str,
    user_id: str,
    email: str,
    title: str,
    description: str,
    criteria_path: str,
    issuer: BadgeIssuer,
    issued_at: datetime,
) -> dict[str, Any]:
    """Builds the unsigned OpenBadgeCredential. The recipient's email is only stored salted and hashed."""
    base_url = base_url.rstrip("/")
    issuer_url = f"{base_url}/partners/{issuer.slug}"
    criteria_url = f"{base_url}{criteria_path}"
    salt = secrets.token_hex(16)
    email_hash = hashlib.sha256(f"{email}{salt}".encode()).hexdigest()
    return {
        "@context": list(OPEN_BADGE_CONTEXTS),
        "id": f"{base_url}/verify/{certificate_id}",
        "type": ["VerifiableCredential", "OpenBadgeCredential"],
        "name": title,
        "issuer": {
            "id": issuer_url,
            "type": ["Profile"],
            "name": issuer.name,
            "url": issuer_url,
        },
        "validFrom": issued_at.astimezone(UTC).isoformat(timespec="seconds"),
        "credentialSubject": {
            "id": uuid5(NAMESPACE_URL, f"{base_url}/users/{user_id}").urn,
            "type": ["AchievementSubject"],
            "identifier": [
                {
                    "type": "IdentityObject",
                    "identityType": "emailAddress",
                    "hashed": True,
                    "salt": salt,
                    "identityHash": f"sha256${email_hash}",
                }
            ],
            "achievement": {
                "id": criteria_url,
                "type": ["Achievement"],
                "achievementType": OPEN_BADGE_ACHIEVEMENT_TYPE,
                "name": title,
                "description": description,
                "criteria": {"id": criteria_url, "narrative": description},
            },
        },
        "credentialSchema": [
            {"id": OPEN_BADGE_SCHEMA_URL, "type": "1EdTechJsonSchemaValidator2019"}
        ],
    }
