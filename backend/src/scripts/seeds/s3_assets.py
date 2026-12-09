"""Sync bundled official partner PNG logos & calligraphic signatures into MinIO/S3."""

from __future__ import annotations

import logging
from pathlib import Path

from src.shared.infrastructure.s3_storage import get_s3_storage_service

logger = logging.getLogger(__name__)

ASSETS_DIR = Path(__file__).resolve().parent / "assets"
PARTNERS_ASSETS_DIR = ASSETS_DIR / "partners"
SIGNATURES_ASSETS_DIR = ASSETS_DIR / "signatures"

_S3_ASSET_PREFIX = "/coursera-assets"
_LOCAL_ASSET_PREFIX = "/images"


def _normalize_slug(slug: str) -> str:
    clean = (slug or "").strip().lower()
    if clean in ("coursera-project-network", "lms-ai-platform"):
        return "lms-ai-platform"
    if clean == "neu-business-school":
        return "neu"
    if clean.startswith("tech-uni-"):
        return "vnu-uet"
    return clean


def partner_logo_url(slug: str, *, use_s3: bool = True) -> str:
    clean_slug = _normalize_slug(slug)
    if use_s3:
        return f"{_S3_ASSET_PREFIX}/public/logos/{clean_slug}.png"
    return f"{_LOCAL_ASSET_PREFIX}/partners/{clean_slug}.png"


def signature_url(slug: str, *, use_s3: bool = True) -> str:
    clean_slug = _normalize_slug(slug)
    if clean_slug == "lms-ai-platform":
        clean_slug = "default"
    if use_s3:
        return f"{_S3_ASSET_PREFIX}/public/signatures/{clean_slug}-signature.png"
    return f"{_LOCAL_ASSET_PREFIX}/signatures/{clean_slug}-signature.png"


async def sync_seed_assets_to_s3() -> bool:
    """Upload bundled official PNG logos & signatures to MinIO S3 (idempotent).

    Returns True when all assets were uploaded cleanly; returns False (with a
    single warning) when MinIO/S3 is unreachable so offline SQLite tests keep working.
    """
    partner_files = sorted(PARTNERS_ASSETS_DIR.glob("*.png"))
    signature_files = sorted(SIGNATURES_ASSETS_DIR.glob("*.png"))
    if not partner_files and not signature_files:
        return False

    try:
        s3 = get_s3_storage_service()
        await s3.ensure_bucket_exists()
        for png_path in partner_files:
            await s3.upload_file(
                file_bytes=png_path.read_bytes(),
                object_key=f"public/logos/{png_path.name}",
                content_type="image/png",
            )
        for sig_path in signature_files:
            await s3.upload_file(
                file_bytes=sig_path.read_bytes(),
                object_key=f"public/signatures/{sig_path.name}",
                content_type="image/png",
            )
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "[SEED] Skipping MinIO/S3 asset sync (falling back to /images/): %s", exc
        )
        return False

    logger.info(
        "[SEED] Synchronized %d partner logos and %d calligraphic signatures to S3",
        len(partner_files),
        len(signature_files),
    )
    return True
