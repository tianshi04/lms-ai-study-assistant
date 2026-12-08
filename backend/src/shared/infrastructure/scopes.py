from typing import Any

from sqlalchemy import Select, or_, select

from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
from src.shared.auth import CurrentUserContext


def apply_organization_scope[*Ts](
    stmt: Select[*Ts],
    model_cls: Any,
    ctx: CurrentUserContext | None,
) -> Select[*Ts]:
    """Applies SQL Scope Pushdown filtering for Organization-scoped models.

    Rules:
    1. Super Admin: Returns all records across all orgs.
    2. Authenticated user: Returns records from platform internal org (B2C public)
       OR any organization where the user is an ACTIVE member (B2B private).
    3. Unauthenticated / public query: Returns records from platform internal org only.
    """
    if ctx and ctx.is_admin:
        return stmt

    org_id_col = getattr(model_cls, "organization_id", None)
    if org_id_col is None:
        return stmt

    if ctx and ctx.id:
        from src.modules.identity.infrastructure.models import OrganizationMemberModel

        user_org_ids_sq = select(OrganizationMemberModel.organization_id).where(
            OrganizationMemberModel.user_id == ctx.id,
            OrganizationMemberModel.status == "ACTIVE",
        )
        return stmt.where(
            or_(
                org_id_col == INTERNAL_SYSTEM_ORG_ID,
                org_id_col.in_(user_org_ids_sq),
            )
        )

    return stmt.where(org_id_col == INTERNAL_SYSTEM_ORG_ID)
