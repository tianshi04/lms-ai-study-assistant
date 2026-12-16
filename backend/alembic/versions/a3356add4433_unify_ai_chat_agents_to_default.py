"""unify_ai_chat_agents_to_default

Revision ID: a3356add4433
Revises: a2d178e3b233
Create Date: 2026-12-16 12:49:15.006689

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a3356add4433"
down_revision: str | Sequence[str] | None = "a2d178e3b233"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Unify all legacy workspace AI chat thread agent IDs into 'default'."""
    op.execute(
        "UPDATE ai_chat_threads SET agent_id = 'default' WHERE agent_id <> 'default'"
    )


def downgrade() -> None:
    """Irreversible data unification (legacy agent IDs are retired)."""
