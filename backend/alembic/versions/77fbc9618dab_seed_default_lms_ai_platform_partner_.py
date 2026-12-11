"""seed_default_lms_ai_platform_partner_and_org_rename

Revision ID: 77fbc9618dab
Revises: 1cf3683c136d
Create Date: 2026-12-09 21:46:07.772528

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "77fbc9618dab"
down_revision: str | Sequence[str] | None = "1cf3683c136d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Ensure LMS AI Platform default organization and partner exist on all environments."""
    # 1. Rename legacy Coursera Project Network organization to LMS AI Platform
    op.execute(
        sa.text(
            """
            UPDATE organizations
            SET name = 'LMS AI Platform',
                slug = 'lms-ai-platform'
            WHERE id = 'partner_community'
              AND (slug = 'coursera-project-network' OR name = 'Coursera Project Network')
              AND NOT EXISTS (
                  SELECT 1 FROM organizations
                  WHERE slug = 'lms-ai-platform' AND id <> 'partner_community'
              )
            """
        )
    )

    # 2. Insert default platform organization if missing
    op.execute(
        sa.text(
            """
            INSERT INTO organizations (id, name, slug, avatar_url, created_at)
            SELECT
                'partner_community',
                'LMS AI Platform',
                'lms-ai-platform',
                '',
                '2026-07-20T00:00:00Z'
            WHERE NOT EXISTS (
                SELECT 1 FROM organizations
                WHERE id = 'partner_community' OR slug = 'lms-ai-platform'
            )
            """
        )
    )

    # 3. Insert default platform partner if missing (never overwrites existing signer/keys)
    op.execute(
        sa.text(
            """
            INSERT INTO partners (
                id,
                name,
                slug,
                description,
                logo_url,
                banner_url,
                website_url,
                allowed_domains,
                signature_image_url,
                signer_name,
                signer_title,
                public_key_pem,
                encrypted_private_key_pem,
                created_at,
                updated_at,
                historical_public_keys,
                status
            )
            SELECT
                'partner_community',
                'LMS AI Platform',
                'lms-ai-platform',
                'Tổ chức phát hành chứng chỉ chính thức của nền tảng LMS AI Platform dành cho các khóa học và chương trình chuyên ngành mở.',
                '',
                'https://images.unsplash.com/photo-1522202176988-66273c2fd55f',
                'https://lmsaiplatform.click',
                '{}'::varchar[],
                '',
                'Ban Giám đốc LMS AI Platform',
                'Đại diện Nền tảng LMS AI Platform',
                '',
                '',
                '2026-07-20T00:00:00Z',
                '2026-07-20T00:00:00Z',
                '{}'::text[],
                'ACTIVE'
            WHERE NOT EXISTS (
                SELECT 1 FROM partners
                WHERE id = 'partner_community' OR slug = 'lms-ai-platform'
            )
            """
        )
    )


def downgrade() -> None:
    """No-op downgrade to preserve Admin-configured platform partner signature and keys."""
