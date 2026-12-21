"""backfill_published_partner_courses_and_taxonomy

Revision ID: 9c4a8d2e1b7f
Revises: 78797e1ca6b6
Create Date: 2026-12-21 14:20:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "9c4a8d2e1b7f"
down_revision: str | Sequence[str] | None = "78797e1ca6b6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Promote already-published partner courses/specializations to the public catalog and normalize legacy Studio category labels."""
    op.execute(
        """
        UPDATE courses AS c
        SET issuer_partner_id = p.id
        FROM partners AS p
        WHERE c.status = 'PUBLISHED'
          AND c.issuer_partner_id IS NULL
          AND c.organization_id <> 'partner_community'
          AND (c.organization_id = p.id OR c.organization_id = p.slug)
        """
    )
    op.execute(
        """
        UPDATE courses
        SET organization_id = 'partner_community'
        WHERE status = 'PUBLISHED'
          AND issuer_partner_id IS NOT NULL
          AND organization_id <> 'partner_community'
        """
    )
    op.execute(
        """
        UPDATE specializations AS s
        SET issuer_partner_id = p.id
        FROM partners AS p
        WHERE s.issuer_partner_id IS NULL
          AND s.organization_id <> 'partner_community'
          AND (s.organization_id = p.id OR s.organization_id = p.slug)
        """
    )
    op.execute(
        """
        UPDATE specializations
        SET organization_id = 'partner_community'
        WHERE issuer_partner_id IS NOT NULL
          AND organization_id <> 'partner_community'
        """
    )
    op.execute(
        """
        UPDATE courses AS c
        SET subject = cat.id
        FROM categories AS cat
        WHERE cat.type = 'SUBJECT'
          AND (
            (c.subject = 'Khoa học Máy tính' AND cat.slug = 'computer-science')
            OR (c.subject = 'Trí tuệ Nhân tạo & AI' AND cat.slug = 'ai')
            OR (c.subject = 'Khoa học Dữ liệu' AND cat.slug = 'data-science')
            OR (c.subject = 'Kinh doanh & Quản trị' AND cat.slug = 'business')
          )
        """
    )
    op.execute(
        """
        UPDATE courses AS c
        SET level = cat.id
        FROM categories AS cat
        WHERE cat.type = 'LEVEL'
          AND (
            (c.level = 'Sơ cấp' AND cat.slug = 'beginner')
            OR (c.level = 'Trung cấp' AND cat.slug = 'intermediate')
            OR (c.level = 'Nâng cao' AND cat.slug = 'advanced')
          )
        """
    )


def downgrade() -> None:
    """Data backfill cannot safely distinguish historical org scope intent on downgrade."""
