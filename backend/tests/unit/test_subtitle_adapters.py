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
    split_translation_batches,
)
from src.modules.catalog.infrastructure.subtitle.groq_whisper_adapter import (
    GroqWhisperAdapter,
)
from src.modules.catalog.infrastructure.subtitle.redis_job_store import (
    _deserialize_job,
    _serialize_job,
)
from src.modules.catalog.infrastructure.subtitle.youtube_transcript_adapter import (
    YouTubeTranscriptAdapter,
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


def test_split_translation_batches_respects_sentence_boundaries() -> None:
    segments = [
        TranscriptSegment(float(i), float(i + 1), f"Mảnh câu số {i},")
        for i in range(25)
    ]
    # Mark cue index 21 as the end of a sentence (just past target_size=20)
    segments[21] = TranscriptSegment(21.0, 22.0, "kết thúc câu hoàn chỉnh.")

    batches = split_translation_batches(
        segments, target_size=20, min_size=12, max_size=28
    )
    assert len(batches) == 2
    assert len(batches[0]) == 22
    assert batches[0][-1].text.endswith(".")
    assert len(batches[1]) == 3


@pytest.mark.asyncio
async def test_groq_translator_retries_on_missing_keys_instead_of_fallback() -> None:
    orig_segments = [
        TranscriptSegment(
            0.0, 3.0, "Đó chính là lúc chúng ta cần đến Prompt Engineering."
        ),
        TranscriptSegment(
            3.0, 6.0, "Hiểu một cách đơn giản, đây là kỹ thuật thiết kế câu lệnh."
        ),
    ]
    incomplete_resp = MagicMock()
    incomplete_resp.status_code = 200
    incomplete_resp.headers = {}
    incomplete_resp.json.return_value = {
        "choices": [
            {
                "message": {
                    "content": json.dumps(
                        {"0": "That is when we need Prompt Engineering."}
                    )
                }
            }
        ]
    }
    complete_resp = MagicMock()
    complete_resp.status_code = 200
    complete_resp.headers = {}
    complete_resp.json.return_value = {
        "choices": [
            {
                "message": {
                    "content": json.dumps(
                        {
                            "0": "That is when we need Prompt Engineering.",
                            "1": "Simply put, this is the technique of designing prompts.",
                        }
                    )
                }
            }
        ]
    }

    mock_client = AsyncMock()
    mock_client.post.side_effect = [incomplete_resp, complete_resp]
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
            context_title="Prompt Engineering",
        )

    assert mock_client.post.call_count == 2
    assert (
        translated[1].text == "Simply put, this is the technique of designing prompts."
    )


@pytest.mark.asyncio
async def test_groq_translator_retries_on_untranslated_source_leakage() -> None:
    orig_segments = [
        TranscriptSegment(
            0.0, 3.0, "Đó chính là lúc chúng ta cần đến Prompt Engineering."
        ),
        TranscriptSegment(
            3.0, 6.0, "Hiểu một cách đơn giản, đây là kỹ thuật thiết kế câu lệnh."
        ),
    ]
    leaked_resp = MagicMock()
    leaked_resp.status_code = 200
    leaked_resp.headers = {}
    leaked_resp.json.return_value = {
        "choices": [
            {
                "message": {
                    "content": json.dumps(
                        {
                            "0": orig_segments[0].text,
                            "1": orig_segments[1].text,
                        }
                    )
                }
            }
        ]
    }
    good_resp = MagicMock()
    good_resp.status_code = 200
    good_resp.headers = {}
    good_resp.json.return_value = {
        "choices": [
            {
                "message": {
                    "content": json.dumps(
                        {
                            "0": "That is when we need Prompt Engineering.",
                            "1": "Simply put, this is the technique of designing prompts.",
                        }
                    )
                }
            }
        ]
    }

    mock_client = AsyncMock()
    mock_client.post.side_effect = [leaked_resp, good_resp]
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
            context_title="Prompt Engineering",
        )

    assert mock_client.post.call_count == 2
    assert translated[0].text == "That is when we need Prompt Engineering."


def _make_fake_yt_track(
    language_code: str,
    *,
    is_generated: bool,
    text: str,
) -> MagicMock:
    snippet = MagicMock()
    snippet.start = 0.0
    snippet.duration = 2.5
    snippet.text = text

    track = MagicMock()
    track.language_code = language_code
    track.is_generated = is_generated
    track.is_translatable = True
    track.fetch.return_value = [snippet]
    return track


@pytest.mark.asyncio
async def test_youtube_auto_detect_prefers_original_spoken_language_over_vi_translation() -> (
    None
):
    tracks = [
        _make_fake_yt_track("ar", is_generated=False, text="مرحبا"),
        _make_fake_yt_track(
            "en", is_generated=False, text="Hello, welcome to Economics."
        ),
        _make_fake_yt_track(
            "vi", is_generated=False, text="Xin chào đến với Kinh tế học."
        ),
        _make_fake_yt_track("en", is_generated=True, text="hello welcome to economics"),
    ]
    mock_api = MagicMock()
    mock_api.list.return_value = tracks

    adapter = YouTubeTranscriptAdapter()
    with patch(
        "src.modules.catalog.infrastructure.subtitle.youtube_transcript_adapter.YouTubeTranscriptApi",
        return_value=mock_api,
    ):
        segments, lang, warnings = await adapter.fetch_transcript(
            video_id="g9aDizJpd_s", target_language=None
        )

    assert lang == "en"
    assert warnings == []
    assert len(segments) == 1
    assert segments[0].text == "Hello, welcome to Economics."


@pytest.mark.asyncio
async def test_youtube_auto_detect_matches_regional_manual_track_to_generated_language() -> (
    None
):
    tracks = [
        _make_fake_yt_track("vi", is_generated=False, text="Bản dịch tiếng Việt"),
        _make_fake_yt_track("en-US", is_generated=False, text="Original US English"),
        _make_fake_yt_track("en", is_generated=True, text="original us english"),
    ]
    mock_api = MagicMock()
    mock_api.list.return_value = tracks

    adapter = YouTubeTranscriptAdapter()
    with patch(
        "src.modules.catalog.infrastructure.subtitle.youtube_transcript_adapter.YouTubeTranscriptApi",
        return_value=mock_api,
    ):
        segments, lang, warnings = await adapter.fetch_transcript(
            video_id="abc12345678", target_language=None
        )

    assert lang == "en"
    assert warnings == []
    assert segments[0].text == "Original US English"


@pytest.mark.asyncio
async def test_youtube_auto_detect_falls_back_to_generated_when_only_translated_manual_exists() -> (
    None
):
    tracks = [
        _make_fake_yt_track("vi", is_generated=False, text="Bản dịch tiếng Việt"),
        _make_fake_yt_track("en", is_generated=True, text="original english speech"),
    ]
    mock_api = MagicMock()
    mock_api.list.return_value = tracks

    adapter = YouTubeTranscriptAdapter()
    with patch(
        "src.modules.catalog.infrastructure.subtitle.youtube_transcript_adapter.YouTubeTranscriptApi",
        return_value=mock_api,
    ):
        segments, lang, warnings = await adapter.fetch_transcript(
            video_id="abc12345678", target_language=None
        )

    assert lang == "en"
    assert len(warnings) == 1
    assert segments[0].text == "original english speech"


@pytest.mark.asyncio
async def test_youtube_auto_detect_uses_single_manual_track_when_no_generated_exists() -> (
    None
):
    tracks = [
        _make_fake_yt_track("fr", is_generated=False, text="Bonjour à tous"),
    ]
    mock_api = MagicMock()
    mock_api.list.return_value = tracks

    adapter = YouTubeTranscriptAdapter()
    with patch(
        "src.modules.catalog.infrastructure.subtitle.youtube_transcript_adapter.YouTubeTranscriptApi",
        return_value=mock_api,
    ):
        segments, lang, warnings = await adapter.fetch_transcript(
            video_id="abc12345678", target_language=None
        )

    assert lang == "fr"
    assert warnings == []
    assert segments[0].text == "Bonjour à tous"


@pytest.mark.asyncio
async def test_youtube_auto_detect_ignores_empty_or_none_language_codes() -> None:
    manual_none = _make_fake_yt_track("", is_generated=False, text="Invalid manual")
    manual_none.language_code = None
    gen_none = _make_fake_yt_track("", is_generated=True, text="Fallback generated")
    gen_none.language_code = None
    tracks = [manual_none, gen_none]

    mock_api = MagicMock()
    mock_api.list.return_value = tracks

    adapter = YouTubeTranscriptAdapter()
    with patch(
        "src.modules.catalog.infrastructure.subtitle.youtube_transcript_adapter.YouTubeTranscriptApi",
        return_value=mock_api,
    ):
        segments, lang, warnings = await adapter.fetch_transcript(
            video_id="abc12345678", target_language=None
        )

    assert lang == "vi"
    assert len(warnings) == 1
    assert segments[0].text == "Fallback generated"


@pytest.mark.asyncio
async def test_youtube_explicit_target_lang_matches_regional_manual_track() -> None:
    tracks = [
        _make_fake_yt_track("vi", is_generated=False, text="Bản dịch tiếng Việt"),
        _make_fake_yt_track("en-US", is_generated=False, text="Regional US English"),
        _make_fake_yt_track("en", is_generated=True, text="auto generated english"),
    ]
    mock_api = MagicMock()
    mock_api.list.return_value = tracks

    adapter = YouTubeTranscriptAdapter()
    with patch(
        "src.modules.catalog.infrastructure.subtitle.youtube_transcript_adapter.YouTubeTranscriptApi",
        return_value=mock_api,
    ):
        segments, lang, warnings = await adapter.fetch_transcript(
            video_id="abc12345678", target_language="en"
        )

    assert lang == "en"
    assert warnings == []
    assert segments[0].text == "Regional US English"
