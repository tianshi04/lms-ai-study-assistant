"""flatten_ai_chat_last_suggestions

Revision ID: b7e2c4f19a35
Revises: 9c4a8d2e1b7f
Create Date: 2026-12-22 20:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7e2c4f19a35"
down_revision: str | Sequence[str] | None = "9c4a8d2e1b7f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Turn stored {title, message} objects into the plain message text."""
    op.execute(
        """
        UPDATE ai_chat_threads AS t
        SET last_suggestions = (
            SELECT COALESCE(json_agg(e.item ->> 'message' ORDER BY e.pos), '[]'::json)
            FROM json_array_elements(t.last_suggestions)
                WITH ORDINALITY AS e(item, pos)
            WHERE COALESCE(e.item ->> 'message', '') <> ''
        )
        WHERE json_array_length(t.last_suggestions) > 0
        """
    )


def downgrade() -> None:
    """Restore the {title, message} shape, using the text for both fields."""
    op.execute(
        """
        UPDATE ai_chat_threads AS t
        SET last_suggestions = (
            SELECT json_agg(
                json_build_object('title', e.item, 'message', e.item) ORDER BY e.pos
            )
            FROM json_array_elements_text(t.last_suggestions)
                WITH ORDINALITY AS e(item, pos)
        )
        WHERE json_array_length(t.last_suggestions) > 0
        """
    )
