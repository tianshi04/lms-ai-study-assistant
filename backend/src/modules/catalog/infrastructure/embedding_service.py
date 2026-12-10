"""Course Content Embedding Service using FastEmbed (ONNX Runtime, CPU-optimized).

This service converts course titles, subjects, concise descriptions, and real syllabus
titles into 384-dimensional multilingual dense vectors for semantic similarity.
"""

import asyncio
import hashlib
import logging
import os
import threading
from collections import OrderedDict
from collections.abc import Sequence
from datetime import UTC, datetime

from fastembed import TextEmbedding
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.domain.constants import (
    CATEGORY_LABEL_MAP,
    DRAFT_EMBEDDING_CACHE_MAX_SIZE,
    MAX_EMBEDDING_DESCRIPTION_CHARS,
    MAX_EMBEDDING_SYLLABUS_CHARS,
)
from src.modules.catalog.infrastructure.models import (
    CourseEmbeddingModel,
    CourseModel,
    WeekModuleModel,
)

logger = logging.getLogger(__name__)

# Multilingual sentence transformer (384 dimensions, ~50 languages including Vietnamese, CPU ONNX)
DEFAULT_EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"

_embedding_model: TextEmbedding | None = None
_model_lock = threading.Lock()
_draft_embedding_cache: OrderedDict[str, list[float]] = OrderedDict()
_draft_cache_lock = threading.Lock()


def clear_draft_embedding_cache() -> None:
    """Clear the bounded in-memory LRU cache for draft course embeddings."""
    with _draft_cache_lock:
        _draft_embedding_cache.clear()


async def get_or_compute_draft_embedding(
    course: CourseModel,
    max_cache_size: int = DRAFT_EMBEDDING_CACHE_MAX_SIZE,
) -> list[float] | None:
    """Return a cached or freshly computed 384-d vector for a DRAFT course without DB writes.

    Uses a bounded in-memory LRU cache keyed by SHA-256(payload) so pagination and repeated
    searches are O(1) cache hits (0ms), while edits to title/description automatically
    invalidate via a new content hash.
    """
    payload = build_course_payload(course)
    if not payload.strip():
        return None

    payload_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()

    with _draft_cache_lock:
        cached = _draft_embedding_cache.get(payload_hash)
        if cached is not None:
            _draft_embedding_cache.move_to_end(payload_hash)
            return list(cached)

    vector = await asyncio.to_thread(generate_embedding, payload)

    with _draft_cache_lock:
        _draft_embedding_cache[payload_hash] = vector
        _draft_embedding_cache.move_to_end(payload_hash)
        while len(_draft_embedding_cache) > max(1, max_cache_size):
            _draft_embedding_cache.popitem(last=False)

    return list(vector)


def get_embedding_model() -> TextEmbedding:
    """Lazy-load the singleton FastEmbed model instance with double-checked locking."""
    global _embedding_model
    if _embedding_model is None:
        with _model_lock:
            if _embedding_model is None:
                cache_dir = os.environ.get("FASTEMBED_CACHE_PATH") or None
                logger.info(
                    "[EMBEDDING] Loading FastEmbed model: %s (cache_dir=%s)...",
                    DEFAULT_EMBEDDING_MODEL,
                    cache_dir,
                )
                _embedding_model = TextEmbedding(
                    model_name=DEFAULT_EMBEDDING_MODEL,
                    cache_dir=cache_dir,
                )
    return _embedding_model


def _truncate_text(text: str, max_chars: int) -> str:
    cleaned = " ".join((text or "").split())
    if len(cleaned) <= max_chars:
        return cleaned
    return cleaned[:max_chars].rsplit(" ", 1)[0].strip()


def build_course_payload(course: CourseModel) -> str:
    """Construct clean, topic-focused text representation of a course for semantic vectorization.

    Deliberately excludes partner_name (handled separately by affiliation weight to avoid
    double-counting) and level (handled separately by pedagogical level fit).
    """
    lines: list[str] = []

    title = (course.title or "").strip()
    if title:
        lines.append(title)

    raw_subject = (course.subject or "").strip()
    if raw_subject and raw_subject.upper() != "UNSPECIFIED":
        subject_label = CATEGORY_LABEL_MAP.get(raw_subject, raw_subject)
        lines.append(f"Lĩnh vực: {subject_label}")

    if course.week_modules:
        syllabus_parts: list[str] = []
        for week in course.week_modules:
            week_title = (week.title or "").strip()
            lesson_titles = [
                lesson.title.strip()
                for lesson in week.lessons
                if (lesson.title or "").strip()
            ]
            if week_title and lesson_titles:
                syllabus_parts.append(f"{week_title}: {', '.join(lesson_titles)}")
            elif week_title:
                syllabus_parts.append(week_title)
            elif lesson_titles:
                syllabus_parts.append(", ".join(lesson_titles))

        if syllabus_parts:
            syllabus_text = _truncate_text(
                "; ".join(syllabus_parts), MAX_EMBEDDING_SYLLABUS_CHARS
            )
            if syllabus_text:
                lines.append(f"Nội dung: {syllabus_text}")

    desc = _truncate_text(course.description or "", MAX_EMBEDDING_DESCRIPTION_CHARS)
    if desc:
        lines.append(desc)

    return "\n".join(lines)


def generate_embedding(text: str) -> list[float]:
    """Generate 384-dimensional vector embedding for a single text."""
    model = get_embedding_model()
    vectors = list(model.embed([text]))
    return [float(x) for x in vectors[0]]


def generate_embeddings_batch(texts: Sequence[str]) -> list[list[float]]:
    """Generate vector embeddings for a batch of texts efficiently."""
    if not texts:
        return []
    model = get_embedding_model()
    vectors = list(model.embed(texts))
    return [[float(x) for x in v] for v in vectors]


async def sync_course_embedding(
    session: AsyncSession, course: CourseModel
) -> CourseEmbeddingModel:
    """Compute and upsert vector embedding for a published course offloaded to worker thread."""
    # Ensure week modules and lessons are loaded
    if not course.week_modules:
        stmt = (
            select(CourseModel)
            .where(CourseModel.id == course.id)
            .options(
                selectinload(CourseModel.week_modules).selectinload(
                    WeekModuleModel.lessons
                )
            )
        )
        loaded = (await session.execute(stmt)).scalar_one_or_none()
        if loaded:
            course = loaded

    payload = build_course_payload(course)
    # Offload CPU-bound inference to worker thread so async event loop stays responsive
    vector = await asyncio.to_thread(generate_embedding, payload)
    now_iso = datetime.now(UTC).isoformat()

    embedding_record = CourseEmbeddingModel(
        course_id=course.id,
        embedding=vector,
        payload_text=payload,
        updated_at=now_iso,
    )
    await session.merge(embedding_record)
    return embedding_record


async def sync_all_course_embeddings(session: AsyncSession) -> int:
    """Batch compute and persist vector embeddings for all published courses."""
    stmt = (
        select(CourseModel)
        .where(CourseModel.status == CourseStatus.PUBLISHED)
        .options(
            selectinload(CourseModel.week_modules).selectinload(WeekModuleModel.lessons)
        )
    )
    courses = list((await session.execute(stmt)).scalars().all())
    if not courses:
        return 0

    payloads = [build_course_payload(course) for course in courses]
    vectors = await asyncio.to_thread(generate_embeddings_batch, payloads)
    now_iso = datetime.now(UTC).isoformat()

    for course, payload, vector in zip(courses, payloads, vectors, strict=True):
        embedding_record = CourseEmbeddingModel(
            course_id=course.id,
            embedding=vector,
            payload_text=payload,
            updated_at=now_iso,
        )
        await session.merge(embedding_record)

    await session.commit()
    logger.info(
        "[EMBEDDING] Successfully synchronized embeddings for %d courses", len(courses)
    )
    return len(courses)
