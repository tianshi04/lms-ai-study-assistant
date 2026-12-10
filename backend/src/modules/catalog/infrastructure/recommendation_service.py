"""Hybrid Recommendation Service v2 for Course Detail Page.

Formula:
  Score(A, B) = 0.60 * VectorSimilarity(A, B)
              + 0.15 * SameSubject(A, B)
              + 0.15 * Affiliation(A, B)
              + 0.10 * NormalizedRating(B)

Relevance Gate (Two-Stage):
  1. Semantic floor: sim >= MIN_VECTOR_SIMILARITY_THRESHOLD (or same subject when vector unavailable).
  2. Hybrid threshold: total_score >= MIN_RECOMMENDATION_SCORE_THRESHOLD.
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
    AUTO_FOUNDATIONAL_MIN_TOTAL_SCORE,
    AUTO_FOUNDATIONAL_MIN_VECTOR_SIMILARITY,
    AUTO_FOUNDATIONAL_NEIGHBOR_REFRESH_LIMIT,
    COLD_START_DEFAULT_RATING_SCORE,
    DEFAULT_RECOMMENDED_COURSES_COUNT,
    FALLBACK_SIMILARITY_SAME_SUBJECT,
    FOUNDATIONAL_LEVEL_FIT_EQUAL,
    FOUNDATIONAL_LEVEL_FIT_HIGHER,
    FOUNDATIONAL_LEVEL_FIT_LOWER,
    FOUNDATIONAL_LEVEL_FIT_UNKNOWN,
    FOUNDATIONAL_WEIGHT_AFFILIATION,
    FOUNDATIONAL_WEIGHT_LEVEL_FIT,
    FOUNDATIONAL_WEIGHT_RATING,
    FOUNDATIONAL_WEIGHT_SUBJECT,
    FOUNDATIONAL_WEIGHT_VECTOR,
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


def compute_auto_foundational_ids(
    target_course: CourseModel,
    target_vector: Sequence[float] | None,
    candidate_courses: Sequence[CourseModel],
    candidate_vectors: Mapping[str, Sequence[float]],
    max_count: int = AUTO_FOUNDATIONAL_COURSES_COUNT,
) -> list[str]:
    """Compute up to `max_count` auto-attached foundational/similar course IDs for a published course.

    Balanced multi-factor scoring:
      0.50 * Vector + 0.20 * Subject + 0.15 * LevelFit + 0.10 * Affiliation + 0.05 * Rating
    Two-stage gate:
      sim >= AUTO_FOUNDATIONAL_MIN_VECTOR_SIMILARITY (0.40)
      AND total_score >= AUTO_FOUNDATIONAL_MIN_TOTAL_SCORE (0.45).
    """
    if not target_vector:
        return []

    allowed_orgs = _allowed_org_ids_for_course(target_course)
    target_has_subject = _is_valid_subject(target_course.subject)
    target_level_rank = LEVEL_RANK_MAP.get((target_course.level or "").strip())
    max_stars = float(MAX_RATING_STARS)

    scored: list[tuple[float, float, float, int, str]] = []
    for cand in candidate_courses:
        if cand.id == target_course.id or cand.status != CourseStatus.PUBLISHED:
            continue
        cand_org = (cand.organization_id or "").strip() or INTERNAL_SYSTEM_ORG_ID
        if cand_org not in allowed_orgs:
            continue

        cand_vec = candidate_vectors.get(cand.id)
        if not cand_vec:
            continue

        sim = cosine_similarity(target_vector, cand_vec)
        if sim < AUTO_FOUNDATIONAL_MIN_VECTOR_SIMILARITY:
            continue

        is_same_subject = (
            target_has_subject
            and _is_valid_subject(cand.subject)
            and cand.subject == target_course.subject
        )
        subject_score = 1.0 if is_same_subject else 0.0

        cand_level_rank = LEVEL_RANK_MAP.get((cand.level or "").strip())
        if target_level_rank is None or cand_level_rank is None:
            level_fit_score = FOUNDATIONAL_LEVEL_FIT_UNKNOWN
        elif cand_level_rank < target_level_rank:
            level_fit_score = FOUNDATIONAL_LEVEL_FIT_LOWER
        elif cand_level_rank == target_level_rank:
            level_fit_score = FOUNDATIONAL_LEVEL_FIT_EQUAL
        else:
            level_fit_score = FOUNDATIONAL_LEVEL_FIT_HIGHER

        if cand.owner_id and cand.owner_id == target_course.owner_id:
            affiliation_score = AFFILIATION_SCORE_SAME_OWNER
        elif cand.partner_name and cand.partner_name == target_course.partner_name:
            affiliation_score = AFFILIATION_SCORE_SAME_PARTNER
        else:
            affiliation_score = 0.0

        if (
            cand.review_count
            and cand.review_count > 0
            and cand.average_rating is not None
        ):
            rating_score = min(max_stars, max(0.0, cand.average_rating)) / max_stars
        else:
            rating_score = COLD_START_DEFAULT_RATING_SCORE

        total_score = (
            (FOUNDATIONAL_WEIGHT_VECTOR * sim)
            + (FOUNDATIONAL_WEIGHT_SUBJECT * subject_score)
            + (FOUNDATIONAL_WEIGHT_LEVEL_FIT * level_fit_score)
            + (FOUNDATIONAL_WEIGHT_AFFILIATION * affiliation_score)
            + (FOUNDATIONAL_WEIGHT_RATING * rating_score)
        )

        if total_score >= AUTO_FOUNDATIONAL_MIN_TOTAL_SCORE:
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
    """Auto-attach top 6 similar/foundational courses to `target_course` after approval,
    and locally refresh up to 20 closest published neighbors without re-running AI inference.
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
        min_neighbor_sim = 1.0 - AUTO_FOUNDATIONAL_MAX_NEIGHBOR_DISTANCE
        neighbor_candidates: list[tuple[float, CourseModel]] = []
        for cand in all_published:
            if cand.id == target_course.id:
                continue
            # Neighbor can only reference target_course if target_org is allowed for neighbor
            if target_org not in _allowed_org_ids_for_course(cand):
                continue
            cand_vec = all_vectors.get(cand.id)
            if not cand_vec:
                continue
            sim = cosine_similarity(target_vector, cand_vec)
            if sim >= min_neighbor_sim:
                neighbor_candidates.append((sim, cand))

        neighbor_candidates.sort(key=lambda item: (-item[0], item[1].id))
        for _sim, neighbor in neighbor_candidates[
            :AUTO_FOUNDATIONAL_NEIGHBOR_REFRESH_LIMIT
        ]:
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

        # 2. Subject match (15%)
        subject_score = 1.0 if is_same_subject else 0.0

        # 3. Affiliation: separated owner vs partner (15%)
        if course.owner_id and course.owner_id == current_course.owner_id:
            affiliation_score = AFFILIATION_SCORE_SAME_OWNER
        elif course.partner_name and course.partner_name == current_course.partner_name:
            affiliation_score = AFFILIATION_SCORE_SAME_PARTNER
        else:
            affiliation_score = 0.0

        # 4. Rating score (10%) - apply rating if course has actual reviews, else cold-start
        max_stars = float(MAX_RATING_STARS)
        if (
            course.review_count
            and course.review_count > 0
            and course.average_rating is not None
        ):
            rating_score = min(max_stars, max(0.0, course.average_rating)) / max_stars
        else:
            rating_score = COLD_START_DEFAULT_RATING_SCORE

        total_score = (
            (HYBRID_WEIGHT_VECTOR * sim)
            + (HYBRID_WEIGHT_SUBJECT * subject_score)
            + (HYBRID_WEIGHT_AFFILIATION * affiliation_score)
            + (HYBRID_WEIGHT_RATING * rating_score)
        )

        # Stage 2: Overall relevance threshold gate (no affiliation bypass)
        if total_score >= MIN_RECOMMENDATION_SCORE_THRESHOLD:
            scored_candidates.append(
                RecommendedCourseDto(course=course, score=total_score, badge_label="")
            )

    # Sort descending by score
    scored_candidates.sort(key=lambda x: x.score, reverse=True)
    return scored_candidates[:target_count]
