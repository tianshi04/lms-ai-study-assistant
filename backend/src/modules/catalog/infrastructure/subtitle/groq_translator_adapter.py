"""Groq / OpenAI-compatible LLM subtitle translation adapter preserving 100% timestamps."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable, Sequence

import httpx

from src.modules.catalog.domain.constants import (
    SUBTITLE_HTTP_TIMEOUT_SECONDS,
    SUBTITLE_TRANSLATE_BATCH_SIZE,
    SUBTITLE_TRANSLATE_CONTEXT_OVERLAP,
    SUBTITLE_TRANSLATE_MAX_RETRIES,
)
from src.modules.catalog.domain.subtitle_generator import (
    TranscriptSegment,
    get_subtitle_language_label,
)
from src.shared.config import settings

logger = logging.getLogger(__name__)

_MAX_RATE_LIMIT_RETRIES = 6
_MAX_RETRY_AFTER_SECONDS = 65.0
_LOW_TOKEN_HEADROOM_THRESHOLD = 2200


class GroqSubtitleTranslatorAdapter:
    """Translates WebVTT segments in batches with automatic 429 retry-after pacing."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str | None = None,
    ) -> None:
        self.api_key = api_key if api_key is not None else settings.STT_API_KEY
        self.base_url = (base_url or settings.STT_API_BASE_URL).rstrip("/")
        self.model = model or settings.SUBTITLE_TRANSLATE_MODEL

    async def translate_segments(
        self,
        segments: Sequence[TranscriptSegment],
        source_language: str,
        target_language: str,
        context_title: str = "",
        on_progress: Callable[[int, int], Awaitable[None]] | None = None,
    ) -> list[TranscriptSegment]:
        if not self.api_key:
            raise RuntimeError(
                "Chưa cấu hình STT_API_KEY (Groq API key) trên máy chủ để dịch phụ đề AI."
            )
        if not segments:
            return []

        source_label = get_subtitle_language_label(source_language)
        target_label = get_subtitle_language_label(target_language)

        translated_all: list[TranscriptSegment] = []
        total = len(segments)
        total_batches = (
            total + SUBTITLE_TRANSLATE_BATCH_SIZE - 1
        ) // SUBTITLE_TRANSLATE_BATCH_SIZE

        async with httpx.AsyncClient(timeout=SUBTITLE_HTTP_TIMEOUT_SECONDS) as client:
            for batch_idx, start_idx in enumerate(
                range(0, total, SUBTITLE_TRANSLATE_BATCH_SIZE), start=1
            ):
                batch = list(
                    segments[start_idx : start_idx + SUBTITLE_TRANSLATE_BATCH_SIZE]
                )
                prev_context = [
                    seg.text
                    for seg in translated_all[-SUBTITLE_TRANSLATE_CONTEXT_OVERLAP:]
                ]
                translated_texts = await self._translate_batch_with_retry(
                    client=client,
                    batch=batch,
                    source_label=source_label,
                    target_label=target_label,
                    context_title=context_title,
                    prev_context=prev_context,
                )
                for orig, new_text in zip(batch, translated_texts, strict=True):
                    translated_all.append(
                        TranscriptSegment(
                            start_seconds=orig.start_seconds,
                            end_seconds=orig.end_seconds,
                            text=new_text,
                        )
                    )
                if on_progress is not None:
                    await on_progress(batch_idx, total_batches)

        return translated_all

    async def _translate_batch_with_retry(
        self,
        client: httpx.AsyncClient,
        batch: list[TranscriptSegment],
        source_label: str,
        target_label: str,
        context_title: str,
        prev_context: list[str],
    ) -> list[str]:
        input_map = {str(i): seg.text for i, seg in enumerate(batch)}
        system_prompt = (
            f"Translate every subtitle cue from {source_label} to natural {target_label}. "
            "Preserve technical terms, keep concise, never drop or merge keys. "
            'Return ONLY valid JSON: {"0": "...", "1": "..."}.'
        )
        user_payload: dict[str, object] = {
            "topic": context_title or "Online course lecture",
            "cues": input_map,
        }
        if prev_context:
            user_payload["prev"] = prev_context

        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        body: dict[str, object] = {
            "model": self.model,
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": system_prompt},
                {
                    "role": "user",
                    "content": json.dumps(user_payload, ensure_ascii=False),
                },
            ],
        }
        if "gpt-oss" in self.model:
            body["reasoning_effort"] = "low"

        last_error = "Không thể phân tích kết quả dịch từ AI."
        rate_limit_hits = 0
        error_attempts = 0

        while error_attempts <= SUBTITLE_TRANSLATE_MAX_RETRIES:
            response = await client.post(url, headers=headers, json=body)

            if response.status_code == 429:
                rate_limit_hits += 1
                if rate_limit_hits > _MAX_RATE_LIMIT_RETRIES:
                    raise RuntimeError(
                        "Dịch vụ AI dịch phụ đề đang chạm giới hạn tần suất (Rate Limit). "
                        "Vui lòng thử lại sau vài phút."
                    )
                retry_after_raw = response.headers.get("retry-after", "6")
                try:
                    wait_sec = min(
                        float(retry_after_raw) + 1.0, _MAX_RETRY_AFTER_SECONDS
                    )
                except ValueError:
                    wait_sec = 8.0
                logger.info(
                    "Groq translation hit 429 (hit %d/%d); sleeping %.1fs before retry",
                    rate_limit_hits,
                    _MAX_RATE_LIMIT_RETRIES,
                    wait_sec,
                )
                await asyncio.sleep(max(wait_sec, 2.0))
                continue

            if response.status_code >= 400:
                error_attempts += 1
                last_error = f"LLM API trả lỗi {response.status_code}"
                logger.warning(
                    "Subtitle translation batch failed (attempt %d): %s",
                    error_attempts,
                    response.text[:300],
                )
                continue

            # Proactive gentle pacing when TPM bucket is getting low
            rem_tokens_raw = response.headers.get("x-ratelimit-remaining-tokens")
            if rem_tokens_raw is not None:
                try:
                    if int(rem_tokens_raw) < _LOW_TOKEN_HEADROOM_THRESHOLD:
                        await asyncio.sleep(4.0)
                except ValueError:
                    pass

            try:
                content = response.json()["choices"][0]["message"]["content"]
                parsed = json.loads(content)
                if not isinstance(parsed, dict):
                    error_attempts += 1
                    last_error = "Phản hồi JSON từ AI không đúng định dạng đối tượng."
                    continue
                mapping = (
                    parsed.get("cues")
                    if isinstance(parsed.get("cues"), dict)
                    else parsed
                )
                results: list[str] = []
                for idx in range(len(batch)):
                    val = mapping.get(str(idx))
                    if val is None or not str(val).strip():
                        results.append(batch[idx].text)
                    else:
                        results.append(str(val).strip())
                return results
            except (KeyError, IndexError, TypeError, json.JSONDecodeError) as exc:
                error_attempts += 1
                last_error = f"Lỗi đọc kết quả dịch JSON: {exc}"
                logger.warning(
                    "Subtitle translation parse failed (attempt %d): %s",
                    error_attempts,
                    exc,
                )

        raise RuntimeError(f"Dịch phụ đề bằng AI thất bại: {last_error}")
