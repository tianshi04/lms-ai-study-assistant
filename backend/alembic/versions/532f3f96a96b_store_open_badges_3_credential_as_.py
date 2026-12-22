"""store open badges 3 credential as signed jws

Revision ID: 532f3f96a96b
Revises: b7e2c4f19a35
Create Date: 2026-12-23 02:07:10.019329

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "532f3f96a96b"
down_revision: str | Sequence[str] | None = "b7e2c4f19a35"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "verified_certificates",
        sa.Column("open_badge_jws", sa.Text(), server_default="", nullable=False),
    )
    op.drop_column("verified_certificates", "open_badges_json_ld")


def downgrade() -> None:
    """Downgrade schema."""
    op.add_column(
        "verified_certificates",
        sa.Column(
            "open_badges_json_ld",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default="{}",
            nullable=False,
        ),
    )
    op.drop_column("verified_certificates", "open_badge_jws")
