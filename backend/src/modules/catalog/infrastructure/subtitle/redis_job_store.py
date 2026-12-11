"""Redis-backed async subtitle job state store with graceful in-memory fallback."""

from __future__ import annotations

import json
import logging

from src.modules.catalog.domain.constants import SUBTITLE_JOB_TTL_SECONDS
from src.modules.catalog.domain.subtitle_generator import (
    SubtitleJobState,
    SubtitleJobStatus,
    SubtitleSource,
    SubtitleTrack,
    SubtitleVerificationStatus,
    TranscriptSegment,
)
from src.shared.infrastructure.redis import get_redis_client

logger = logging.getLogger(__name__)

_MEMORY_FALLBACK_STORE: dict[str, str] = {}
_REDIS_KEY_PREFIX = "subtitle:job:"


def _serialize_job(job: SubtitleJobState) -> str:
    track_data = None
    if job.track is not None:
        track_data = {
            "id": job.track.id,
            "language": job.track.language,
            "label": job.track.label,
            "vtt_url": job.track.vtt_url,
            "source": job.track.source.value,
            "verification_status": job.track.verification_status.value,
            "is_default": job.track.is_default,
            "is_visible": job.track.is_visible,
            "cue_count": job.track.cue_count,
            "content_version": job.track.content_version,
            "source_version": job.track.source_version,
            "verified_by": job.track.verified_by,
            "verified_at": job.track.verified_at,
        }
    payload = {
        "job_id": job.job_id,
        "course_id": job.course_id,
        "owner_user_id": job.owner_user_id,
        "status": job.status.value,
        "progress_percent": job.progress_percent,
        "status_message": job.status_message,
        "track": track_data,
        "preview_cues": [
            {
                "start_seconds": cue.start_seconds,
                "end_seconds": cue.end_seconds,
                "text": cue.text,
            }
            for cue in job.preview_cues
        ],
        "warnings": list(job.warnings),
        "error_message": job.error_message,
    }
    return json.dumps(payload, ensure_ascii=False)


def _deserialize_job(raw: str) -> SubtitleJobState:
    data = json.loads(raw)
    track = None
    if data.get("track"):
        t = data["track"]
        track = SubtitleTrack(
            id=str(t["id"]),
            language=str(t["language"]),
            label=str(t["label"]),
            vtt_url=str(t["vtt_url"]),
            source=SubtitleSource(t.get("source", SubtitleSource.MANUAL.value)),
            verification_status=SubtitleVerificationStatus(
                t.get(
                    "verification_status", SubtitleVerificationStatus.UNVERIFIED.value
                )
            ),
            is_default=bool(t.get("is_default", False)),
            is_visible=bool(t.get("is_visible", True)),
            cue_count=int(t.get("cue_count", 0)),
            content_version=int(t.get("content_version", 1)),
            source_version=t.get("source_version"),
            verified_by=str(t.get("verified_by", "")),
            verified_at=str(t.get("verified_at", "")),
        )
    cues = [
        TranscriptSegment(
            start_seconds=float(c["start_seconds"]),
            end_seconds=float(c["end_seconds"]),
            text=str(c["text"]),
        )
        for c in data.get("preview_cues") or []
    ]
    return SubtitleJobState(
        job_id=str(data["job_id"]),
        course_id=str(data["course_id"]),
        owner_user_id=str(data["owner_user_id"]),
        status=SubtitleJobStatus(data.get("status", SubtitleJobStatus.QUEUED.value)),
        progress_percent=int(data.get("progress_percent", 0)),
        status_message=str(data.get("status_message", "")),
        track=track,
        preview_cues=cues,
        warnings=[str(w) for w in data.get("warnings") or []],
        error_message=str(data.get("error_message", "")),
    )


class RedisSubtitleJobStore:
    """Stores transient subtitle job state in Redis with TTL and in-memory fallback."""

    async def save_job(self, job: SubtitleJobState) -> None:
        raw = _serialize_job(job)
        key = f"{_REDIS_KEY_PREFIX}{job.job_id}"
        try:
            redis = await get_redis_client()
            await redis.set(key, raw, ex=SUBTITLE_JOB_TTL_SECONDS)
            return
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "Redis unavailable for subtitle job save, using memory fallback: %s",
                exc,
            )
        _MEMORY_FALLBACK_STORE[key] = raw

    async def get_job(self, job_id: str) -> SubtitleJobState | None:
        key = f"{_REDIS_KEY_PREFIX}{job_id}"
        raw: str | None = None
        try:
            redis = await get_redis_client()
            val = await redis.get(key)
            if isinstance(val, bytes):
                raw = val.decode("utf-8")
            elif isinstance(val, str):
                raw = val
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "Redis unavailable for subtitle job get, using memory fallback: %s", exc
            )
            raw = _MEMORY_FALLBACK_STORE.get(key)
        if raw is None:
            raw = _MEMORY_FALLBACK_STORE.get(key)
        if not raw:
            return None
        return _deserialize_job(raw)
