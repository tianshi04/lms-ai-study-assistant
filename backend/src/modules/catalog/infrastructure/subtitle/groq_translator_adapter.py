"""Groq / OpenAI-compatible & Anthropic Messages LLM subtitle translation adapter preserving 100% timestamps."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable, Sequence
from urllib.parse import urlparse

import httpx

from src.modules.catalog.domain.constants import (
    SUBTITLE_HTTP_TIMEOUT_SECONDS,
    SUBTITLE_TRANSLATE_ANTHROPIC_MAX_TOKENS,
    SUBTITLE_TRANSLATE_ANTHROPIC_VERSION,
    SUBTITLE_TRANSLATE_BATCH_SIZE,
    SUBTITLE_TRANSLATE_CONTEXT_OVERLAP,
    SUBTITLE_TRANSLATE_MAX_BATCH_SIZE,
    SUBTITLE_TRANSLATE_MAX_CONCURRENCY,
    SUBTITLE_TRANSLATE_MAX_RETRIES,
    SUBTITLE_TRANSLATE_MIN_BATCH_SIZE,
)
from src.modules.catalog.domain.subtitle_generator import (
    TranscriptSegment,
    get_subtitle_language_label,
)
from src.shared.config import settings

logger = logging.getLogger(__name__)

_MAX_RATE_LIMIT_RETRIES = 6
_MAX_RETRY_AFTER_SECONDS = 65.0
_SENTENCE_END_CHARS = (".", "?", "!", "…", "。", "？", "！")
_TRAILING_CLOSERS = "\"'”’)]}»"
_MIN_NON_TRIVIAL_CUE_CHARS = 20


def _is_sentence_end(text: str) -> bool:
    """Return True if a subtitle cue terminates a complete sentence."""
    stripped = text.strip().rstrip(_TRAILING_CLOSERS).rstrip()
    return bool(stripped) and stripped.endswith(_SENTENCE_END_CHARS)


def split_translation_batches(
    segments: Sequence[TranscriptSegment],
    target_size: int = SUBTITLE_TRANSLATE_BATCH_SIZE,
    min_size: int = SUBTITLE_TRANSLATE_MIN_BATCH_SIZE,
    max_size: int = SUBTITLE_TRANSLATE_MAX_BATCH_SIZE,
) -> list[list[TranscriptSegment]]:
    """Split subtitle cues into batches aligned on sentence boundaries (. ? ! …)."""
    total = len(segments)
    if total == 0:
        return []

    target_size = max(1, target_size)
    min_size = max(1, min(min_size, target_size))
    max_size = max(target_size, max_size)

    batches: list[list[TranscriptSegment]] = []
    cursor = 0
    while cursor < total:
        remaining = total - cursor
        if remaining <= target_size:
            batches.append(list(segments[cursor:]))
            break

        # 1. Look forward from target_size up to max_size for the first sentence end
        forward_limit = min(cursor + max_size, total)
        split_end: int | None = None
        for idx in range(cursor + target_size - 1, forward_limit):
            if _is_sentence_end(segments[idx].text):
                split_end = idx + 1
                break

        # 2. Otherwise look backward from target_size down to min_size
        if split_end is None:
            backward_floor = cursor + min(min_size, target_size) - 1
            for idx in range(cursor + target_size - 2, backward_floor - 1, -1):
                if _is_sentence_end(segments[idx].text):
                    split_end = idx + 1
                    break

        # 3. Fallback if no punctuation exists within [min_size, max_size]
        if split_end is None:
            split_end = cursor + target_size

        batches.append(list(segments[cursor:split_end]))
        cursor = split_end

    return batches


def _normalize_text_for_comparison(text: str) -> str:
    return " ".join(text.strip().lower().split())


def _is_anthropic_base_url(base_url: str) -> bool:
    """Return True if base_url targets Anthropic's native Messages API."""
    host = (urlparse(base_url).hostname or "").lower()
    return host == "api.anthropic.com" or host.endswith(".anthropic.com")


def _strip_json_code_fences(raw_text: str) -> str:
    """Strip optional Markdown ```json ... ``` fences around a JSON payload."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = "\n".join(lines).strip()
    return cleaned


def _extract_response_content(payload: dict[str, object], is_anthropic: bool) -> str:
    """Extract raw JSON text content from either Anthropic Messages or OpenAI Chat responses."""
    if is_anthropic:
        blocks = payload.get("content")
        if not isinstance(blocks, list) or not blocks:
            raise KeyError("content")
        text_parts = [
            block["text"]
            for block in blocks
            if isinstance(block, dict)
            and block.get("type") == "text"
            and isinstance(block.get("text"), str)
        ]
        if not text_parts:
            raise KeyError("content.text")
        return _strip_json_code_fences("".join(text_parts))

    choices = payload["choices"]
    if not isinstance(choices, list) or not choices:
        raise KeyError("choices")
    message = choices[0]["message"]
    content = message["content"]
    if not isinstance(content, str):
        raise TypeError("message.content is not a string")
    return _strip_json_code_fences(content)


def _count_untranslated_cues(
    batch: Sequence[TranscriptSegment],
    translated: Sequence[str],
    source_language: str,
    target_language: str,
) -> tuple[int, int]:
    """Count non-trivial cues that were copied verbatim from source_language."""
    if source_language.strip().lower() == target_language.strip().lower():
        return 0, 0
    non_trivial = 0
    unchanged = 0
    for orig, new_text in zip(batch, translated, strict=True):
        norm_orig = _normalize_text_for_comparison(orig.text)
        if len(norm_orig) < _MIN_NON_TRIVIAL_CUE_CHARS:
            continue
        non_trivial += 1
        if norm_orig == _normalize_text_for_comparison(new_text):
            unchanged += 1
    return unchanged, non_trivial


class GroqSubtitleTranslatorAdapter:
    """Translates WebVTT segments in batches with automatic 429 retry-after pacing."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str | None = None,
        model: str | None = None,
    ) -> None:
        self.api_key = (
            api_key
            if api_key is not None
            else (settings.SUBTITLE_TRANSLATE_API_KEY or settings.STT_API_KEY)
        )
        self.base_url = (
            base_url
            or settings.SUBTITLE_TRANSLATE_API_BASE_URL
            or settings.STT_API_BASE_URL
        ).rstrip("/")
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
                "Chưa cấu hình SUBTITLE_TRANSLATE_API_KEY hoặc STT_API_KEY trên máy chủ để dịch phụ đề AI."
            )
        if not segments:
            return []

        source_label = get_subtitle_language_label(source_language)
        target_label = get_subtitle_language_label(target_language)

        batches = split_translation_batches(segments)
        total_batches = len(batches)

        # Precompute read-only preceding source cues for each batch so all batches can run in parallel
        prev_contexts: list[list[str]] = []
        preceding_source: list[TranscriptSegment] = []
        for batch in batches:
            prev_contexts.append(
                [
                    seg.text
                    for seg in preceding_source[-SUBTITLE_TRANSLATE_CONTEXT_OVERLAP:]
                ]
            )
            preceding_source.extend(batch)

        semaphore = asyncio.Semaphore(SUBTITLE_TRANSLATE_MAX_CONCURRENCY)
        progress_lock = asyncio.Lock()
        completed_batches = 0

        async with httpx.AsyncClient(timeout=SUBTITLE_HTTP_TIMEOUT_SECONDS) as client:

            async def _run_batch(
                batch: list[TranscriptSegment], prev_context: list[str]
            ) -> list[TranscriptSegment]:
                nonlocal completed_batches
                async with semaphore:
                    translated_texts = await self._translate_batch_with_retry(
                        client=client,
                        batch=batch,
                        source_language=source_language,
                        target_language=target_language,
                        source_label=source_label,
                        target_label=target_label,
                        context_title=context_title,
                        prev_context=prev_context,
                    )
                batch_result = [
                    TranscriptSegment(
                        start_seconds=orig.start_seconds,
                        end_seconds=orig.end_seconds,
                        text=new_text,
                    )
                    for orig, new_text in zip(batch, translated_texts, strict=True)
                ]
                if on_progress is not None:
                    async with progress_lock:
                        completed_batches += 1
                        await on_progress(completed_batches, total_batches)
                return batch_result

            results_per_batch = await asyncio.gather(
                *(
                    _run_batch(batch, prev_ctx)
                    for batch, prev_ctx in zip(batches, prev_contexts, strict=True)
                )
            )

        translated_all: list[TranscriptSegment] = []
        for batch_segments in results_per_batch:
            translated_all.extend(batch_segments)
        return translated_all

    async def _translate_batch_with_retry(
        self,
        client: httpx.AsyncClient,
        batch: list[TranscriptSegment],
        source_language: str,
        target_language: str,
        source_label: str,
        target_label: str,
        context_title: str,
        prev_context: list[str],
    ) -> list[str]:
        input_map = {str(i): seg.text for i, seg in enumerate(batch)}
        system_prompt = (
            f"You are a professional subtitle translator translating from {source_label} to natural {target_label}. "
            "Sentences often span multiple consecutive cue keys (0, 1, 2, ...). "
            f"First understand each COMPLETE sentence across consecutive cues (up to '.', '?', '!'), "
            f"translate the full sentence naturally using {target_label} grammar (reordering phrases across adjacent cues of the same sentence when needed), "
            "and then distribute the translated sentence smoothly across the exact same cue keys to preserve timing. "
            "Preserve technical terms (e.g. Docker, Prompt Engineering, API). "
            f"CRITICAL: Translate EVERY single key from '0' to '{len(batch) - 1}' into {target_label}; "
            f"NEVER leave any cue untranslated in {source_label}, and NEVER drop, omit, or merge keys. "
            'Return ONLY valid JSON: {"0": "...", "1": "..."}.'
        )
        user_payload: dict[str, object] = {
            "topic": context_title or "Online course lecture",
            "cues": input_map,
        }
        if prev_context:
            user_payload["prev"] = prev_context

        is_anthropic = _is_anthropic_base_url(self.base_url)
        user_content = json.dumps(user_payload, ensure_ascii=False)

        if is_anthropic:
            if self.base_url.endswith("/v1"):
                url = f"{self.base_url}/messages"
            else:
                url = f"{self.base_url}/v1/messages"
            headers = {
                "x-api-key": self.api_key,
                "anthropic-version": SUBTITLE_TRANSLATE_ANTHROPIC_VERSION,
                "Content-Type": "application/json",
            }
            body: dict[str, object] = {
                "model": self.model,
                "max_tokens": SUBTITLE_TRANSLATE_ANTHROPIC_MAX_TOKENS,
                # Claude Haiku 5.5 rejects `temperature` (400) and thinks by default;
                # translation needs neither, so keep the whole budget for output.
                "thinking": {"type": "disabled"},
                "output_config": {"effort": "low"},
                "system": system_prompt,
                "messages": [
                    {
                        "role": "user",
                        "content": user_content,
                    },
                ],
            }
        else:
            url = f"{self.base_url}/chat/completions"
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            }
            body = {
                "model": self.model,
                "temperature": 0.1,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {
                        "role": "user",
                        "content": user_content,
                    },
                ],
            }
            if "gpt-oss" in self.model:
                body["reasoning_effort"] = "low"

        last_error = "Không thể phân tích kết quả dịch từ AI."
        rate_limit_hits = 0
        error_attempts = 0

        while error_attempts <= SUBTITLE_TRANSLATE_MAX_RETRIES:
            try:
                response = await client.post(url, headers=headers, json=body)
            except httpx.HTTPError as exc:
                error_attempts += 1
                last_error = f"Lỗi kết nối tới LLM API: {exc}"
                logger.warning(
                    "Subtitle translation network error (attempt %d): %s",
                    error_attempts,
                    exc,
                )
                if error_attempts <= SUBTITLE_TRANSLATE_MAX_RETRIES:
                    await asyncio.sleep(1.5 * error_attempts)
                continue

            if response.status_code in (429, 529):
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
                    "Subtitle translation hit %d (hit %d/%d); sleeping %.1fs before retry",
                    response.status_code,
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
                if (
                    response.status_code >= 500
                    and error_attempts <= SUBTITLE_TRANSLATE_MAX_RETRIES
                ):
                    await asyncio.sleep(1.5 * error_attempts)
                continue

            try:
                content = _extract_response_content(response.json(), is_anthropic)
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
                missing_keys: list[str] = []
                for idx in range(len(batch)):
                    val = mapping.get(str(idx))
                    if not isinstance(val, str) or not val.strip():
                        missing_keys.append(str(idx))
                    else:
                        results.append(val.strip())

                if missing_keys and len(batch) > 1:
                    # The model merged neighbouring cues; resending the same batch
                    # often repeats that, so translate smaller batches instead.
                    logger.warning(
                        "Subtitle translation missing %d/%d keys; splitting batch",
                        len(missing_keys),
                        len(batch),
                    )
                    return await self._translate_in_smaller_batches(
                        client=client,
                        batch=batch,
                        source_language=source_language,
                        target_language=target_language,
                        source_label=source_label,
                        target_label=target_label,
                        context_title=context_title,
                        prev_context=prev_context,
                    )

                if missing_keys:
                    error_attempts += 1
                    last_error = (
                        f"AI trả thiếu {len(missing_keys)}/{len(batch)} câu thoại "
                        f"(keys: {', '.join(missing_keys[:5])})."
                    )
                    logger.warning(
                        "Subtitle translation missing keys (attempt %d): %s",
                        error_attempts,
                        last_error,
                    )
                    continue

                unchanged_count, non_trivial_count = _count_untranslated_cues(
                    batch, results, source_language, target_language
                )
                if (
                    non_trivial_count >= 2
                    and unchanged_count >= 2
                    and (unchanged_count / non_trivial_count) >= 0.3
                ) or (non_trivial_count == 1 and unchanged_count == 1):
                    error_attempts += 1
                    last_error = f"AI giữ nguyên ngôn ngữ gốc cho {unchanged_count}/{non_trivial_count} câu thoại."
                    logger.warning(
                        "Subtitle translation returned untranslated source text (attempt %d): %s",
                        error_attempts,
                        last_error,
                    )
                    continue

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

    async def _translate_in_smaller_batches(
        self,
        client: httpx.AsyncClient,
        batch: list[TranscriptSegment],
        source_language: str,
        target_language: str,
        source_label: str,
        target_label: str,
        context_title: str,
        prev_context: list[str],
    ) -> list[str]:
        """Retranslate a batch as smaller sentence-aligned parts, preserving cue order."""
        half = (len(batch) + 1) // 2
        parts = split_translation_batches(
            batch, target_size=half, min_size=1, max_size=len(batch) - 1
        )
        results: list[str] = []
        context = prev_context
        # Sequential on purpose: the caller already holds one concurrency slot.
        for part in parts:
            results.extend(
                await self._translate_batch_with_retry(
                    client=client,
                    batch=part,
                    source_language=source_language,
                    target_language=target_language,
                    source_label=source_label,
                    target_label=target_label,
                    context_title=context_title,
                    prev_context=context,
                )
            )
            context = [*context, *(seg.text for seg in part)][
                -SUBTITLE_TRANSLATE_CONTEXT_OVERLAP:
            ]
        return results
