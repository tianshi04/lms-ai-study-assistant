"""Groq / OpenAI-compatible Whisper ASR transcription adapter."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path

import httpx

from src.modules.catalog.domain.constants import (
    DEFAULT_SUBTITLE_LANGUAGE,
    SUBTITLE_HTTP_TIMEOUT_SECONDS,
)
from src.modules.catalog.domain.subtitle_generator import (
    TranscriptSegment,
    normalize_subtitle_language,
)
from src.shared.config import settings

logger = logging.getLogger(__name__)


class GroqWhisperAdapter:
    """Transcribes audio files using Groq (or any OpenAI-compatible) Whisper endpoint."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str | None = None,
    ) -> None:
        self.api_key = api_key if api_key is not None else settings.STT_API_KEY
        self.base_url = (base_url or settings.STT_API_BASE_URL).rstrip("/")
        self.model = model or settings.STT_MODEL

    async def transcribe(
        self,
        audio_path: Path,
        language: str | None = None,
        prompt: str | None = None,
    ) -> tuple[list[TranscriptSegment], str]:
        if settings.STT_PROVIDER.strip().lower() == "disabled":
            raise RuntimeError(
                "Tính năng nhận diện giọng nói AI đang bị tắt trong cấu hình."
            )
        if not self.api_key:
            raise RuntimeError(
                "Chưa cấu hình STT_API_KEY (Groq API key) trên máy chủ để tạo phụ đề AI."
            )

        url = f"{self.base_url}/audio/transcriptions"
        headers = {"Authorization": f"Bearer {self.api_key}"}

        data: dict[str, str] = {
            "model": self.model,
            "response_format": "verbose_json",
            "temperature": "0",
        }
        norm_lang = normalize_subtitle_language(language)
        if norm_lang:
            data["language"] = norm_lang
        if prompt and prompt.strip():
            data["prompt"] = prompt.strip()[:220]

        file_bytes = await asyncio.to_thread(audio_path.read_bytes)
        files = {"file": (audio_path.name, file_bytes, "audio/mpeg")}

        async with httpx.AsyncClient(timeout=SUBTITLE_HTTP_TIMEOUT_SECONDS) as client:
            response = await client.post(url, headers=headers, data=data, files=files)

        if response.status_code == 429:
            raise RuntimeError(
                "Dịch vụ AI nhận diện giọng nói đang chạm giới hạn tần suất (Rate Limit). "
                "Vui lòng thử lại sau vài phút."
            )
        if response.status_code >= 400:
            detail = response.text[:300]
            logger.warning(
                "STT API failed with status %s: %s", response.status_code, detail
            )
            raise RuntimeError(
                f"Dịch vụ AI nhận diện giọng nói trả lỗi ({response.status_code})."
            )

        payload = response.json()
        raw_segments = payload.get("segments") or []
        detected_lang = normalize_subtitle_language(
            payload.get("language") or norm_lang or DEFAULT_SUBTITLE_LANGUAGE
        )

        segments: list[TranscriptSegment] = []
        for seg in raw_segments:
            text = str(seg.get("text", "")).strip()
            if not text:
                continue
            start = float(seg.get("start", 0.0))
            end = float(seg.get("end", start + 1.0))
            segments.append(
                TranscriptSegment(start_seconds=start, end_seconds=end, text=text)
            )

        # Fallback if provider returned only full text without segments
        if not segments and payload.get("text"):
            full_text = str(payload["text"]).strip()
            duration = float(payload.get("duration") or 10.0)
            if full_text:
                segments.append(
                    TranscriptSegment(
                        start_seconds=0.0,
                        end_seconds=max(duration, 1.0),
                        text=full_text,
                    )
                )

        if not segments:
            raise RuntimeError("Không nhận diện được lời nói nào trong tệp âm thanh.")

        return segments, detected_lang or DEFAULT_SUBTITLE_LANGUAGE
