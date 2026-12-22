"""Unit tests for Whisper config, language normalization, and parallel subtitle translation."""

from __future__ import annotations

import asyncio
import json as json_mod
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.domain.constants import (
    SUBTITLE_AUDIO_BITRATE,
    SUBTITLE_TRANSLATE_MAX_CONCURRENCY,
)
from src.modules.catalog.domain.subtitle_generator import (
    TranscriptSegment,
    normalize_subtitle_language,
)
from src.modules.catalog.infrastructure.subtitle.groq_translator_adapter import (
    GroqSubtitleTranslatorAdapter,
)
from src.modules.catalog.infrastructure.subtitle.groq_whisper_adapter import (
    GroqWhisperAdapter,
)
from src.shared.config import Settings


def test_subtitle_optimization_constants_and_defaults() -> None:
    assert SUBTITLE_AUDIO_BITRATE == "64k"
    assert SUBTITLE_TRANSLATE_MAX_CONCURRENCY == 3
    fresh = Settings(_env_file=None)  # type: ignore[call-arg]
    assert fresh.STT_MODEL == "whisper-large-v3"
    assert fresh.SUBTITLE_TRANSLATE_MODEL == "gemini-2.5-flash"
    assert fresh.SUBTITLE_TRANSLATE_API_KEY == ""
    assert (
        fresh.SUBTITLE_TRANSLATE_API_BASE_URL
        == "https://generativelanguage.googleapis.com/v1beta/openai"
    )


def test_translator_adapter_prefers_dedicated_translate_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from src.modules.catalog.infrastructure.subtitle import (
        groq_translator_adapter as mod,
    )

    monkeypatch.setattr(mod.settings, "STT_API_KEY", "groq-key")
    monkeypatch.setattr(
        mod.settings, "STT_API_BASE_URL", "https://api.groq.com/openai/v1"
    )
    monkeypatch.setattr(mod.settings, "SUBTITLE_TRANSLATE_API_KEY", "gemini-key")
    monkeypatch.setattr(
        mod.settings,
        "SUBTITLE_TRANSLATE_API_BASE_URL",
        "https://generativelanguage.googleapis.com/v1beta/openai/",
    )
    monkeypatch.setattr(mod.settings, "SUBTITLE_TRANSLATE_MODEL", "gemini-2.5-flash")

    adapter = GroqSubtitleTranslatorAdapter()
    assert adapter.api_key == "gemini-key"
    assert adapter.base_url == "https://generativelanguage.googleapis.com/v1beta/openai"
    assert adapter.model == "gemini-2.5-flash"


def test_normalize_whisper_full_language_names() -> None:
    assert normalize_subtitle_language("Vietnamese") == "vi"
    assert normalize_subtitle_language("vietnamese") == "vi"
    assert normalize_subtitle_language("English") == "en"
    assert normalize_subtitle_language("Japanese") == "ja"
    assert normalize_subtitle_language("vi-VN") == "vi"


@pytest.mark.asyncio
async def test_groq_whisper_adapter_omits_temperature_zero(tmp_path: Path) -> None:
    audio_file = tmp_path / "sample.mp3"
    audio_file.write_bytes(b"fake-mp3-bytes")

    captured_data: dict[str, Any] = {}

    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "language": "Vietnamese",
        "segments": [{"start": 0.0, "end": 2.5, "text": "Xin chào các bạn."}],
    }

    async def fake_post(
        url: str,
        *,
        headers: dict[str, str],
        data: dict[str, str],
        files: dict[str, Any],
    ) -> MagicMock:
        captured_data.update(data)
        return mock_response

    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    mock_client.post = AsyncMock(side_effect=fake_post)

    adapter = GroqWhisperAdapter(
        api_key="test-key",
        base_url="https://api.groq.com/openai/v1",
        model="whisper-large-v3-turbo",
    )

    with patch(
        "src.modules.catalog.infrastructure.subtitle.groq_whisper_adapter.httpx.AsyncClient",
        return_value=mock_client,
    ):
        segments, lang = await adapter.transcribe(
            audio_file, language="vi", prompt="Prompt Engineering"
        )

    assert lang == "vi"
    assert len(segments) == 1
    assert "temperature" not in captured_data
    assert captured_data["model"] == "whisper-large-v3-turbo"
    assert captured_data["language"] == "vi"


@pytest.mark.asyncio
async def test_parallel_translation_respects_semaphore_and_preserves_order() -> None:
    # 60 segments -> 3 batches of 20 cues each
    segments = [
        TranscriptSegment(
            start_seconds=float(i * 2),
            end_seconds=float(i * 2 + 2),
            text=f"Câu tiếng Việt số {i}.",
        )
        for i in range(60)
    ]

    in_flight = 0
    max_in_flight = 0
    captured_prevs: list[list[str] | None] = []
    progress_calls: list[tuple[int, int]] = []

    async def fake_post(
        url: str, *, headers: dict[str, str], json: dict[str, Any]
    ) -> MagicMock:
        nonlocal in_flight, max_in_flight
        in_flight += 1
        max_in_flight = max(max_in_flight, in_flight)
        try:
            user_payload = json_mod.loads(json["messages"][1]["content"])
            cues: dict[str, str] = user_payload["cues"]
            captured_prevs.append(user_payload.get("prev"))
            # First batch sleeps longer so later batches finish out-of-order
            first_text = cues["0"]
            if "số 0." in first_text:
                await asyncio.sleep(0.05)
            else:
                await asyncio.sleep(0.01)

            translated_map = {
                k: v.replace("Câu tiếng Việt", "English sentence")
                for k, v in cues.items()
            }
            resp = MagicMock()
            resp.status_code = 200
            resp.headers = {}
            resp.json.return_value = {
                "choices": [
                    {
                        "message": {
                            "content": json_mod.dumps(
                                translated_map, ensure_ascii=False
                            )
                        }
                    }
                ]
            }
            return resp
        finally:
            in_flight -= 1

    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    mock_client.post = AsyncMock(side_effect=fake_post)

    adapter = GroqSubtitleTranslatorAdapter(
        api_key="test-key",
        base_url="https://api.groq.com/openai/v1",
        model="gemini-2.5-flash",
    )

    async def on_progress(done: int, total: int) -> None:
        progress_calls.append((done, total))

    with patch(
        "src.modules.catalog.infrastructure.subtitle.groq_translator_adapter.httpx.AsyncClient",
        return_value=mock_client,
    ):
        result = await adapter.translate_segments(
            segments=segments,
            source_language="vi",
            target_language="en",
            context_title="Prompt Engineering",
            on_progress=on_progress,
        )

    assert len(result) == 60
    # Verify concurrent execution occurred and stayed <= SUBTITLE_TRANSLATE_MAX_CONCURRENCY
    assert 2 <= max_in_flight <= SUBTITLE_TRANSLATE_MAX_CONCURRENCY
    # Verify exact original order and timestamps preserved despite out-of-order completion
    for i, seg in enumerate(result):
        assert seg.start_seconds == float(i * 2)
        assert seg.end_seconds == float(i * 2 + 2)
        assert seg.text == f"English sentence số {i}."
    # Progress reported 1/3, 2/3, 3/3
    assert progress_calls == [(1, 3), (2, 3), (3, 3)]
    # Batch 2 & 3 received 3 preceding source cues as context
    non_empty_prevs = [p for p in captured_prevs if p]
    assert len(non_empty_prevs) == 2
    assert all(len(p) == 3 for p in non_empty_prevs)


@pytest.mark.asyncio
async def test_anthropic_messages_api_translation_and_fenced_json() -> None:
    segments = [
        TranscriptSegment(
            start_seconds=0.0,
            end_seconds=3.0,
            text="Chào mừng các bạn đến với khóa học trí tuệ nhân tạo.",
        ),
        TranscriptSegment(
            start_seconds=3.0,
            end_seconds=6.5,
            text="Hôm nay chúng ta sẽ tìm hiểu về Prompt Engineering.",
        ),
    ]

    captured_url = ""
    captured_headers: dict[str, str] = {}
    captured_body: dict[str, Any] = {}

    async def fake_post(
        url: str, *, headers: dict[str, str], json: dict[str, Any]
    ) -> MagicMock:
        nonlocal captured_url
        captured_url = url
        captured_headers.update(headers)
        captured_body.update(json)

        resp = MagicMock()
        resp.status_code = 200
        resp.headers = {}
        resp.json.return_value = {
            "content": [
                {
                    "type": "text",
                    "text": (
                        "```json\n"
                        '{"0": "Welcome to the Artificial Intelligence course.", '
                        '"1": "Today we will learn about Prompt Engineering."}\n'
                        "```"
                    ),
                }
            ]
        }
        return resp

    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    mock_client.post = AsyncMock(side_effect=fake_post)

    adapter = GroqSubtitleTranslatorAdapter(
        api_key="sk-ant-test-key",
        base_url="https://api.anthropic.com/v1",
        model="claude-haiku-5-5",
    )

    with patch(
        "src.modules.catalog.infrastructure.subtitle.groq_translator_adapter.httpx.AsyncClient",
        return_value=mock_client,
    ):
        result = await adapter.translate_segments(
            segments=segments,
            source_language="vi",
            target_language="en",
            context_title="Prompt Engineering",
        )

    assert captured_url == "https://api.anthropic.com/v1/messages"
    assert captured_headers["x-api-key"] == "sk-ant-test-key"
    assert captured_headers["anthropic-version"] == "2023-06-01"
    assert "Authorization" not in captured_headers
    assert captured_body["model"] == "claude-haiku-5-5"
    assert isinstance(captured_body["system"], str)
    assert "response_format" not in captured_body
    assert "temperature" not in captured_body
    assert captured_body["thinking"] == {"type": "disabled"}
    assert captured_body["output_config"] == {"effort": "low"}
    assert len(captured_body["messages"]) == 1
    assert captured_body["messages"][0]["role"] == "user"

    assert len(result) == 2
    assert result[0].text == "Welcome to the Artificial Intelligence course."
    assert result[1].text == "Today we will learn about Prompt Engineering."
    assert result[0].start_seconds == 0.0
    assert result[1].end_seconds == 6.5


@pytest.mark.asyncio
async def test_anthropic_base_url_without_v1_and_529_retry() -> None:
    segments = [
        TranscriptSegment(
            start_seconds=0.0,
            end_seconds=2.5,
            text="Xin chào các bạn học viên thân mến.",
        ),
    ]

    attempts = 0
    captured_urls: list[str] = []

    async def fake_post(
        url: str, *, headers: dict[str, str], json: dict[str, Any]
    ) -> MagicMock:
        nonlocal attempts
        attempts += 1
        captured_urls.append(url)
        resp = MagicMock()
        if attempts == 1:
            resp.status_code = 529
            resp.headers = {"retry-after": "0"}
            return resp
        resp.status_code = 200
        resp.headers = {}
        resp.json.return_value = {
            "content": [{"type": "text", "text": '{"0": "Hello dear students."}'}]
        }
        return resp

    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    mock_client.post = AsyncMock(side_effect=fake_post)

    adapter = GroqSubtitleTranslatorAdapter(
        api_key="sk-ant-test-key",
        base_url="https://api.anthropic.com",
        model="claude-haiku-5-5",
    )

    with (
        patch(
            "src.modules.catalog.infrastructure.subtitle.groq_translator_adapter.httpx.AsyncClient",
            return_value=mock_client,
        ),
        patch(
            "src.modules.catalog.infrastructure.subtitle.groq_translator_adapter.asyncio.sleep",
            new=AsyncMock(),
        ),
    ):
        result = await adapter.translate_segments(
            segments=segments,
            source_language="vi",
            target_language="en",
        )

    assert attempts == 2
    assert captured_urls == [
        "https://api.anthropic.com/v1/messages",
        "https://api.anthropic.com/v1/messages",
    ]
    assert len(result) == 1
    assert result[0].text == "Hello dear students."


@pytest.mark.asyncio
async def test_incomplete_batch_is_split_and_retranslated_in_order() -> None:
    segments = [
        TranscriptSegment(
            start_seconds=float(i), end_seconds=float(i + 1), text=f"Câu số {i}."
        )
        for i in range(4)
    ]
    requested: list[list[str]] = []
    contexts: list[list[str]] = []

    async def fake_post(
        url: str, *, headers: dict[str, str], json: dict[str, Any]
    ) -> MagicMock:
        payload = json_mod.loads(json["messages"][0]["content"])
        cues: dict[str, str] = payload["cues"]
        requested.append(list(cues.values()))
        contexts.append(payload.get("prev", []))
        translated = {key: f"EN {text}" for key, text in cues.items()}
        if len(cues) > 2:
            # Simulate the model merging cues and leaving the last one empty
            translated[str(len(cues) - 1)] = ""
        resp = MagicMock()
        resp.status_code = 200
        resp.json.return_value = {
            "content": [{"type": "text", "text": json_mod.dumps(translated)}]
        }
        return resp

    mock_client = MagicMock()
    mock_client.__aenter__ = AsyncMock(return_value=mock_client)
    mock_client.__aexit__ = AsyncMock(return_value=None)
    mock_client.post = AsyncMock(side_effect=fake_post)

    adapter = GroqSubtitleTranslatorAdapter(
        api_key="sk-ant-test-key",
        base_url="https://api.anthropic.com/v1",
        model="claude-haiku-5-5",
    )

    with patch(
        "src.modules.catalog.infrastructure.subtitle.groq_translator_adapter.httpx.AsyncClient",
        return_value=mock_client,
    ):
        result = await adapter.translate_segments(
            segments=segments,
            source_language="vi",
            target_language="en",
        )

    assert [len(cues) for cues in requested] == [4, 2, 2]
    assert contexts[2] == ["Câu số 0.", "Câu số 1."]
    assert [seg.text for seg in result] == [f"EN Câu số {i}." for i in range(4)]
