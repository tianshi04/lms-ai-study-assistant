"""Unified Hybrid Recommendation & Auto-Foundational Service v3.

Single Formula (60 / 15 / 15 / 10):
  Score(A, B) = 0.60 * VectorSimilarity(A, B)
              + 0.15 * SameSubject(A, B)
              + 0.15 * Affiliation(A, B)
              + 0.10 * NormalizedRating(B)

Two-Stage Relevance Gate:
  1. Semantic floor: sim >= MIN_VECTOR_SIMILARITY_THRESHOLD (0.40)
  2. Hybrid threshold: total_score >= MIN_RECOMMENDATION_SCORE_THRESHOLD (0.45)

Sections:
  1. Foundational Courses (max 4): Pre-computed on PUBLISHED approval using the unified formula
     plus a hard pedagogical level guard: level(B) <= level(A).
  2. Recommended Courses (max 6): Uses the same unified formula without level restriction,
     automatically excluding courses already shown in Section 1.
"""

import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import raiseload

from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.domain.constants import (
    AFFILIATION_SCORE_SAME_OWNER,
    AFFILIATION_SCORE_SAME_PARTNER,
    AUTO_FOUNDATIONAL_COURSES_COUNT,
    AUTO_FOUNDATIONAL_MAX_NEIGHBOR_DISTANCE,
    AUTO_FOUNDATIONAL_NEIGHBOR_REFRESH_LIMIT,
    COLD_START_DEFAULT_RATING_SCORE,
    DEFAULT_RECOMMENDED_COURSES_COUNT,
    FALLBACK_SIMILARITY_SAME_SUBJECT,
    HYBRID_WEIGHT_AFFILIATION,
    HYBRID_WEIGHT_RATING,
    HYBRID_WEIGHT_SUBJECT,
    HYBRID_WEIGHT_VECTOR,
    LEVEL_RANK_MAP,
    MAX_RATING_STARS,
    MIN_RECOMMENDATION_SCORE_THRESHOLD,
    MIN_VECTOR_SIMILARITY_THRESHOLD,
)
from src.modules.catalog.infrastructure.models import (
    CourseEmbeddingModel,
    CourseModel,
)
from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
from src.shared.auth import get_current_user
from src.shared.infrastructure.scopes import apply_organization_scope

logger = logging.getLogger(__name__)


@dataclass
class RecommendedCourseDto:
    course: CourseModel
    score: float
    badge_label: str


def raw_cosine_similarity(v1: Sequence[float], v2: Sequence[float]) -> float:
    """Calculate raw cosine similarity between two normalized or arbitrary vectors with epsilon guard."""
    if not v1 or not v2 or len(v1) != len(v2):
        return 0.0
    dot = sum(a * b for a, b in zip(v1, v2))
    norm_a = sum(a * a for a in v1) ** 0.5
    norm_b = sum(b * b for b in v2) ** 0.5
    denominator = norm_a * norm_b
    if denominator <= 1e-12:
        return 0.0
    val = dot / denominator
    return max(-1.0, min(1.0, val))


def cosine_similarity(v1: Sequence[float], v2: Sequence[float]) -> float:
    """Calculate clamped cosine similarity in [0.0, 1.0]."""
    val = raw_cosine_similarity(v1, v2)
    return max(0.0, min(1.0, val))


def _is_valid_subject(subject: str | None) -> bool:
    cleaned = (subject or "").strip()
    return bool(cleaned) and cleaned.upper() != "UNSPECIFIED"


def _allowed_org_ids_for_course(course: CourseModel) -> set[str]:
    org_id = (course.organization_id or "").strip()
    if not org_id or org_id == INTERNAL_SYSTEM_ORG_ID:
        return {INTERNAL_SYSTEM_ORG_ID}
    return {org_id, INTERNAL_SYSTEM_ORG_ID}


def _compute_hybrid_score(
    target_course: CourseModel,
    candidate: CourseModel,
    sim: float,
) -> float:
    """Compute unified 60/15/15/10 hybrid score shared across foundational and recommended courses."""
    is_same_subject = (
        _is_valid_subject(target_course.subject)
        and _is_valid_subject(candidate.subject)
        and candidate.subject == target_course.subject
    )
    subject_score = 1.0 if is_same_subject else 0.0

    if candidate.owner_id and candidate.owner_id == target_course.owner_id:
        affiliation_score = AFFILIATION_SCORE_SAME_OWNER
    elif (
        candidate.partner_name and candidate.partner_name == target_course.partner_name
    ):
        affiliation_score = AFFILIATION_SCORE_SAME_PARTNER
    else:
        affiliation_score = 0.0

    max_stars = float(MAX_RATING_STARS)
    if (
        candidate.review_count
        and candidate.review_count > 0
        and candidate.average_rating is not None
    ):
        rating_score = min(max_stars, max(0.0, candidate.average_rating)) / max_stars
    else:
        rating_score = COLD_START_DEFAULT_RATING_SCORE

    return (
        (HYBRID_WEIGHT_VECTOR * sim)
        + (HYBRID_WEIGHT_SUBJECT * subject_score)
        + (HYBRID_WEIGHT_AFFILIATION * affiliation_score)
        + (HYBRID_WEIGHT_RATING * rating_score)
    )


def compute_auto_foundational_ids(
    target_course: CourseModel,
    target_vector: Sequence[float] | None,
    candidate_courses: Sequence[CourseModel],
    candidate_vectors: Mapping[str, Sequence[float]],
    max_count: int = AUTO_FOUNDATIONAL_COURSES_COUNT,
) -> list[str]:
    """Compute up to `max_count` (default 4) auto-attached foundational course IDs.

    Uses the unified 60/15/15/10 formula + two-stage gate (sim >= 0.40 & score >= 0.45)
    plus a hard pedagogical level guard: level(candidate) <= level(target).
    """
    if not target_vector:
        return []

    allowed_orgs = _allowed_org_ids_for_course(target_course)
    target_level_rank = LEVEL_RANK_MAP.get((target_course.level or "").strip())

    scored: list[tuple[float, float, float, int, str]] = []
    for cand in candidate_courses:
        if cand.id == target_course.id or cand.status != CourseStatus.PUBLISHED:
            continue
        cand_org = (cand.organization_id or "").strip() or INTERNAL_SYSTEM_ORG_ID
        if cand_org not in allowed_orgs:
            continue

        # Hard pedagogical level guard: foundational course must never be harder than target
        cand_level_rank = LEVEL_RANK_MAP.get((cand.level or "").strip())
        if (
            target_level_rank is not None
            and cand_level_rank is not None
            and cand_level_rank > target_level_rank
        ):
            continue

        cand_vec = candidate_vectors.get(cand.id)
        if not cand_vec:
            continue

        sim = cosine_similarity(target_vector, cand_vec)
        if sim < MIN_VECTOR_SIMILARITY_THRESHOLD:
            continue

        total_score = _compute_hybrid_score(target_course, cand, sim)
        if total_score >= MIN_RECOMMENDATION_SCORE_THRESHOLD:
            scored.append(
                (
                    total_score,
                    sim,
                    float(cand.average_rating or 0.0),
                    int(cand.review_count or 0),
                    cand.id,
                )
            )

    scored.sort(key=lambda item: (-item[0], -item[1], -item[2], -item[3], item[4]))
    return [item[4] for item in scored[:max_count]]


async def refresh_auto_foundational_courses(
    session: AsyncSession,
    target_course: CourseModel,
    *,
    refresh_neighbors: bool = True,
) -> list[str]:
    """Auto-attach up to 4 foundational courses to `target_course` after approval,
    and locally refresh up to 20 closest published neighbors (via pgvector HNSW on PostgreSQL)
    without re-running AI inference.
    """
    if target_course.status != CourseStatus.PUBLISHED:
        return []

    target_emb = await session.get(CourseEmbeddingModel, target_course.id)
    if not target_emb or target_emb.embedding is None:
        return []
    target_vector = target_emb.embedding

    # Load published courses (without curriculum trees) and their precomputed embeddings
    courses_stmt = (
        select(CourseModel)
        .where(CourseModel.status == CourseStatus.PUBLISHED)
        .options(
            raiseload(CourseModel.week_modules), raiseload(CourseModel.collaborators)
        )
    )
    all_published = list((await session.execute(courses_stmt)).scalars().all())
    if not all_published:
        target_course.foundational_course_ids = []
        return []

    emb_stmt = select(CourseEmbeddingModel).where(
        CourseEmbeddingModel.course_id.in_([c.id for c in all_published])
    )
    all_vectors: dict[str, Sequence[float]] = {
        e.course_id: e.embedding
        for e in (await session.execute(emb_stmt)).scalars().all()
        if e.embedding is not None
    }
    all_vectors[target_course.id] = target_vector

    new_ids = compute_auto_foundational_ids(
        target_course,
        target_vector,
        all_published,
        all_vectors,
    )
    target_course.foundational_course_ids = new_ids

    if refresh_neighbors:
        target_org = (
            target_course.organization_id or ""
        ).strip() or INTERNAL_SYSTEM_ORG_ID
        target_level_rank = LEVEL_RANK_MAP.get((target_course.level or "").strip())
        published_by_id = {c.id: c for c in all_published}

        dialect_name = getattr(getattr(session.bind, "dialect", None), "name", "")
        neighbors_to_refresh: list[CourseModel] = []

        if dialect_name == "postgresql":
            # Use pgvector HNSW index (idx_course_embeddings_hnsw) for O(log N) Top-20 neighbor lookup
            dist_expr = CourseEmbeddingModel.embedding.cosine_distance(target_vector)
            hnsw_stmt = (
                select(CourseEmbeddingModel.course_id)
                .where(
                    CourseEmbeddingModel.course_id != target_course.id,
                    dist_expr <= AUTO_FOUNDATIONAL_MAX_NEIGHBOR_DISTANCE,
                )
                .order_by(dist_expr.asc())
                .limit(AUTO_FOUNDATIONAL_NEIGHBOR_REFRESH_LIMIT * 2)
            )
            neighbor_ids = list((await session.execute(hnsw_stmt)).scalars().all())
            for nid in neighbor_ids:
                cand = published_by_id.get(nid)
                if not cand:
                    continue
                if target_org not in _allowed_org_ids_for_course(cand):
                    continue
                cand_level_rank = LEVEL_RANK_MAP.get((cand.level or "").strip())
                if (
                    target_level_rank is not None
                    and cand_level_rank is not None
                    and target_level_rank > cand_level_rank
                ):
                    continue
                neighbors_to_refresh.append(cand)
                if (
                    len(neighbors_to_refresh)
                    >= AUTO_FOUNDATIONAL_NEIGHBOR_REFRESH_LIMIT
                ):
                    break
        else:
            min_neighbor_sim = 1.0 - AUTO_FOUNDATIONAL_MAX_NEIGHBOR_DISTANCE
            scored_neighbors: list[tuple[float, CourseModel]] = []
            for cand in all_published:
                if cand.id == target_course.id:
                    continue
                if target_org not in _allowed_org_ids_for_course(cand):
                    continue
                cand_level_rank = LEVEL_RANK_MAP.get((cand.level or "").strip())
                if (
                    target_level_rank is not None
                    and cand_level_rank is not None
                    and target_level_rank > cand_level_rank
                ):
                    continue
                cand_vec = all_vectors.get(cand.id)
                if not cand_vec:
                    continue
                sim = cosine_similarity(target_vector, cand_vec)
                if sim >= min_neighbor_sim:
                    scored_neighbors.append((sim, cand))
            scored_neighbors.sort(key=lambda item: (-item[0], item[1].id))
            neighbors_to_refresh = [
                cand
                for _sim, cand in scored_neighbors[
                    :AUTO_FOUNDATIONAL_NEIGHBOR_REFRESH_LIMIT
                ]
            ]

        for neighbor in neighbors_to_refresh:
            neighbor_vec = all_vectors.get(neighbor.id)
            neighbor.foundational_course_ids = compute_auto_foundational_ids(
                neighbor,
                neighbor_vec,
                all_published,
                all_vectors,
            )

    await session.flush()
    return new_ids


async def refresh_all_auto_foundational_courses(session: AsyncSession) -> int:
    """Batch recompute auto-attached foundational_course_ids for all published courses."""
    courses_stmt = (
        select(CourseModel)
        .where(CourseModel.status == CourseStatus.PUBLISHED)
        .options(
            raiseload(CourseModel.week_modules), raiseload(CourseModel.collaborators)
        )
    )
    all_published = list((await session.execute(courses_stmt)).scalars().all())
    if not all_published:
        return 0

    emb_stmt = select(CourseEmbeddingModel).where(
        CourseEmbeddingModel.course_id.in_([c.id for c in all_published])
    )
    all_vectors: dict[str, Sequence[float]] = {
        e.course_id: e.embedding
        for e in (await session.execute(emb_stmt)).scalars().all()
        if e.embedding is not None
    }

    updated = 0
    for course in all_published:
        vec = all_vectors.get(course.id)
        course.foundational_course_ids = compute_auto_foundational_ids(
            course,
            vec,
            all_published,
            all_vectors,
        )
        updated += 1

    await session.commit()
    logger.info(
        "[RECOMMENDATION] Auto-attached foundational courses for %d published courses",
        updated,
    )
    return updated


async def get_foundational_courses(
    session: AsyncSession, current_course: CourseModel
) -> list[CourseModel]:
    """Retrieve explicit foundational prerequisite courses configured by instructor.

    Returns published courses preserving instructor-configured ordering; filters out unpublished or non-existent IDs.
    """
    course_ids = current_course.foundational_course_ids or []
    if not course_ids:
        return []

    stmt = (
        select(CourseModel)
        .where(
            CourseModel.id.in_(course_ids),
            CourseModel.status == CourseStatus.PUBLISHED,
        )
        .options(
            raiseload(CourseModel.week_modules), raiseload(CourseModel.collaborators)
        )
    )
    stmt = apply_organization_scope(stmt, CourseModel, get_current_user())
    result = await session.execute(stmt)
    courses_by_id = {c.id: c for c in result.scalars().all()}
    return [courses_by_id[cid] for cid in course_ids if cid in courses_by_id]


async def get_recommended_courses(
    session: AsyncSession,
    current_course: CourseModel,
    target_count: int = DEFAULT_RECOMMENDED_COURSES_COUNT,
    exclude_ids: set[str] | None = None,
) -> list[RecommendedCourseDto]:
    """Retrieve up to `target_count` recommended courses using hybrid scoring v2 with two-stage relevance gate."""
    excluded = set(exclude_ids) if exclude_ids else set()
    excluded.add(current_course.id)

    # Load current course embedding
    current_emb = await session.get(CourseEmbeddingModel, current_course.id)
    current_vector = current_emb.embedding if current_emb else None

    # Load all published candidates within tenant scope without cascading curriculum joins
    all_courses_stmt = (
        select(CourseModel)
        .where(
            CourseModel.id.notin_(excluded),
            CourseModel.status == CourseStatus.PUBLISHED,
        )
        .options(
            raiseload(CourseModel.week_modules), raiseload(CourseModel.collaborators)
        )
    )
    all_courses_stmt = apply_organization_scope(
        all_courses_stmt, CourseModel, get_current_user()
    )
    candidate_courses = (await session.execute(all_courses_stmt)).scalars().all()

    if not candidate_courses:
        return []

    # Pre-fetch embeddings for candidates if current vector exists
    candidate_vectors: dict[str, list[float]] = {}
    if current_vector:
        cand_ids = [c.id for c in candidate_courses]
        cand_emb_stmt = select(CourseEmbeddingModel).where(
            CourseEmbeddingModel.course_id.in_(cand_ids)
        )
        cand_embs = (await session.execute(cand_emb_stmt)).scalars().all()
        for ce in cand_embs:
            candidate_vectors[ce.course_id] = ce.embedding

    current_has_subject = _is_valid_subject(current_course.subject)
    scored_candidates: list[RecommendedCourseDto] = []

    for course in candidate_courses:
        is_same_subject = (
            current_has_subject
            and _is_valid_subject(course.subject)
            and course.subject == current_course.subject
        )

        # Stage 1: Semantic similarity & semantic floor gate
        cand_vec = candidate_vectors.get(course.id)
        if current_vector and cand_vec:
            sim = cosine_similarity(current_vector, cand_vec)
            if sim < MIN_VECTOR_SIMILARITY_THRESHOLD:
                continue
        else:
            if not is_same_subject:
                continue
            sim = FALLBACK_SIMILARITY_SAME_SUBJECT

        total_score = _compute_hybrid_score(current_course, course, sim)

        # Stage 2: Overall relevance threshold gate (no affiliation bypass)
        if total_score >= MIN_RECOMMENDATION_SCORE_THRESHOLD:
            scored_candidates.append(
                RecommendedCourseDto(course=course, score=total_score, badge_label="")
            )

    # Sort descending by score
    scored_candidates.sort(key=lambda x: x.score, reverse=True)
    return scored_candidates[:target_count]
