"""Hybrid Course Recommendation Service v2.

Single Formula (60 / 15 / 15 / 10):
  Score(A, B) = 0.60 * VectorSimilarity(A, B)
              + 0.15 * SameSubject(A, B)
              + 0.15 * Affiliation(A, B)
              + 0.10 * NormalizedRating(B)

Two-Stage Relevance Gate:
  1. Semantic floor: sim >= MIN_VECTOR_SIMILARITY_THRESHOLD (0.40)
  2. Hybrid threshold: total_score >= MIN_RECOMMENDATION_SCORE_THRESHOLD (0.45)
"""

from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import raiseload

from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.domain.constants import (
    AFFILIATION_SCORE_SAME_OWNER,
    AFFILIATION_SCORE_SAME_PARTNER,
    COLD_START_DEFAULT_RATING_SCORE,
    DEFAULT_RECOMMENDED_COURSES_COUNT,
    FALLBACK_SIMILARITY_SAME_SUBJECT,
    HYBRID_WEIGHT_AFFILIATION,
    HYBRID_WEIGHT_RATING,
    HYBRID_WEIGHT_SUBJECT,
    HYBRID_WEIGHT_VECTOR,
    MAX_RATING_STARS,
    MIN_RECOMMENDATION_SCORE_THRESHOLD,
    MIN_VECTOR_SIMILARITY_THRESHOLD,
)
from src.modules.catalog.infrastructure.models import (
    CourseEmbeddingModel,
    CourseModel,
)
from src.shared.auth import get_current_user
from src.shared.infrastructure.scopes import apply_organization_scope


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


def _compute_hybrid_score(
    target_course: CourseModel,
    candidate: CourseModel,
    sim: float,
) -> float:
    """Compute unified 60/15/15/10 hybrid score for recommended courses."""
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


async def get_recommended_courses(
    session: AsyncSession,
    current_course: CourseModel,
    target_count: int = DEFAULT_RECOMMENDED_COURSES_COUNT,
) -> list[RecommendedCourseDto]:
    """Retrieve up to `target_count` recommended courses using hybrid scoring v2 with two-stage relevance gate."""
    # Load current course embedding
    current_emb = await session.get(CourseEmbeddingModel, current_course.id)
    current_vector = current_emb.embedding if current_emb else None

    # Load all published candidates within tenant scope without cascading curriculum joins
    all_courses_stmt = (
        select(CourseModel)
        .where(
            CourseModel.id != current_course.id,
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
