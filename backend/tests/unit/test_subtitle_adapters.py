"""Unit tests for subtitle infrastructure adapters (mocked HTTP, subprocess, Redis)."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.domain.subtitle_generator import (
    SubtitleJobState,
    SubtitleJobStatus,
    SubtitleSource,
    SubtitleTrack,
    SubtitleVerificationStatus,
    TranscriptSegment,
)
from src.modules.catalog.infrastructure.subtitle.groq_translator_adapter import (
    GroqSubtitleTranslatorAdapter,
)
from src.modules.catalog.infrastructure.subtitle.groq_whisper_adapter import (
    GroqWhisperAdapter,
)
from src.modules.catalog.infrastructure.subtitle.redis_job_store import (
    _deserialize_job,
    _serialize_job,
)
from src.shared.infrastructure.s3_storage import S3StorageService


def test_s3_extract_object_key_ssrf_guard() -> None:
    s3 = S3StorageService()
    s3.endpoint_url = "http://minio:9000"
    s3.public_endpoint_url = "http://localhost:9000"
    s3.bucket_name = "coursera-assets"

    assert (
        s3.extract_object_key_from_url(
            "http://localhost:9000/coursera-assets/videos/abc.mp4?token=1"
        )
        == "videos/abc.mp4"
    )
    assert (
        s3.extract_object_key_from_url(
            "http://minio:9000/coursera-assets/public/subtitles/c1/vi.vtt"
        )
        == "public/subtitles/c1/vi.vtt"
    )
    # Path traversal blocked
    assert (
        s3.extract_object_key_from_url(
            "http://localhost:9000/coursera-assets/../secret/key"
        )
        is None
    )
    # External URL blocked (SSRF guard)
    assert (
        s3.extract_object_key_from_url("http://169.254.169.254/latest/meta-data/")
        is None
    )


def test_redis_job_serialization_roundtrip() -> None:
    job = SubtitleJobState(
        job_id="job-123",
        course_id="course-1",
        owner_user_id="user-1",
        status=SubtitleJobStatus.COMPLETED,
        progress_percent=100,
        status_message="Hoàn tất",
        track=SubtitleTrack(
            id="trk-1",
            language="vi",
            label="Tiếng Việt",
            vtt_url="http://localhost:9000/coursera-assets/public/subtitles/c1/vi.vtt",
            source=SubtitleSource.AUTO_ASR,
            verification_status=SubtitleVerificationStatus.UNVERIFIED,
            is_default=True,
            is_visible=True,
            cue_count=2,
            content_version=1,
        ),
        preview_cues=[TranscriptSegment(0.0, 2.5, "Xin chào")],
        warnings=["Cảnh báo nhỏ"],
    )
    raw = _serialize_job(job)
    restored = _deserialize_job(raw)
    assert restored.job_id == "job-123"
    assert restored.status == SubtitleJobStatus.COMPLETED
    assert restored.track is not None
    assert restored.track.language == "vi"
    assert restored.track.source == SubtitleSource.AUTO_ASR
    assert len(restored.preview_cues) == 1
    assert restored.warnings == ["Cảnh báo nhỏ"]


@pytest.mark.asyncio
async def test_groq_whisper_adapter_parses_verbose_json(tmp_path: Path) -> None:
    audio_file = tmp_path / "sample.mp3"
    audio_file.write_bytes(b"fake-mp3-bytes")

    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "language": "vi",
        "segments": [
            {"start": 0.0, "end": 3.5, "text": " Xin chào học viên. "},
            {"start": 3.5, "end": 7.0, "text": "Hôm nay học Docker."},
        ],
    }

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_response
    mock_client.__aenter__.return_value = mock_client

    adapter = GroqWhisperAdapter(
        api_key="gsk_test_key",
        base_url="https://api.groq.com/openai/v1",
        model="whisper-large-v3-turbo",
    )
    with patch("httpx.AsyncClient", return_value=mock_client):
        segments, lang = await adapter.transcribe(
            audio_file, language="vi", prompt="Docker Basics"
        )

    assert lang == "vi"
    assert len(segments) == 2
    assert segments[0].text == "Xin chào học viên."
    assert segments[1].end_seconds == pytest.approx(7.0)


@pytest.mark.asyncio
async def test_groq_translator_adapter_preserves_timestamps() -> None:
    orig_segments = [
        TranscriptSegment(0.0, 3.0, "Xin chào các bạn."),
        TranscriptSegment(3.0, 6.5, "Hôm nay chúng ta học về Docker."),
    ]
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "choices": [
            {
                "message": {
                    "content": json.dumps(
                        {"0": "Hello everyone.", "1": "Today we learn about Docker."}
                    )
                }
            }
        ]
    }

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_response
    mock_client.__aenter__.return_value = mock_client

    adapter = GroqSubtitleTranslatorAdapter(
        api_key="gsk_test_key",
        base_url="https://api.groq.com/openai/v1",
        model="llama-3.3-70b-versatile",
    )
    with patch("httpx.AsyncClient", return_value=mock_client):
        translated = await adapter.translate_segments(
            orig_segments,
            source_language="vi",
            target_language="en",
            context_title="Docker 101",
        )

    assert len(translated) == 2
    assert translated[0].start_seconds == pytest.approx(0.0)
    assert translated[0].end_seconds == pytest.approx(3.0)
    assert translated[0].text == "Hello everyone."
    assert translated[1].start_seconds == pytest.approx(3.0)
    assert translated[1].end_seconds == pytest.approx(6.5)
    assert translated[1].text == "Today we learn about Docker."
