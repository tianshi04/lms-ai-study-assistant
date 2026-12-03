"""drop course_bookmarks table

Revision ID: 0291c5c2be26
Revises: 0d3341671506
Create Date: 2026-12-03 21:43:17.295749

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0291c5c2be26"
down_revision: str | Sequence[str] | None = "0d3341671506"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_index(op.f("ix_course_bookmarks_course_id"), table_name="course_bookmarks")
    op.drop_table("course_bookmarks")


def downgrade() -> None:
    """Downgrade schema."""
    op.create_table(
        "course_bookmarks",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=64), nullable=False),
        sa.Column("course_id", sa.String(length=64), nullable=False),
        sa.Column(
            "created_at", sa.String(length=64), server_default="", nullable=False
        ),
        sa.ForeignKeyConstraint(["course_id"], ["courses.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "course_id", name="uq_course_bookmarks_user_course"
        ),
    )
    op.create_index(
        op.f("ix_course_bookmarks_course_id"),
        "course_bookmarks",
        ["course_id"],
        unique=False,
    )
