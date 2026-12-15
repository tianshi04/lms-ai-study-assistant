"""merge ai chat and peer review heads

Revision ID: a2d178e3b233
Revises: 1eadb958abb7, 76f2cb18951d
Create Date: 2026-12-16 00:44:09.078622

"""

from collections.abc import Sequence

# revision identifiers, used by Alembic.
revision: str = "a2d178e3b233"
down_revision: str | Sequence[str] | None = ("1eadb958abb7", "76f2cb18951d")
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""


def downgrade() -> None:
    """Downgrade schema."""
