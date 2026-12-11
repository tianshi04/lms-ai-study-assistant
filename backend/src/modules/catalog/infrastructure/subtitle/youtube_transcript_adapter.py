"""YouTube transcript adapter backed by youtube-transcript-api."""

from __future__ import annotations

import asyncio
import logging

from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api._errors import (
    CouldNotRetrieveTranscript,
    NoTranscriptFound,
    TranscriptsDisabled,
    VideoUnavailable,
)

from src.modules.catalog.domain.constants import DEFAULT_SUBTITLE_LANGUAGE
from src.modules.catalog.domain.subtitle_generator import (
    TranscriptSegment,
    normalize_subtitle_language,
)

logger = logging.getLogger(__name__)


class YouTubeCaptionsUnavailableError(RuntimeError):
    """Raised when a YouTube video has no captions available (eligible for audio fallback)."""


class YouTubeBlockedError(RuntimeError):
    """Raised when YouTube blocks automated requests from the server IP."""


class YouTubeTranscriptAdapter:
    """Fetches manual or auto-generated transcripts from YouTube without blocking the event loop."""

    async def fetch_transcript(
        self,
        video_id: str,
        target_language: str | None = None,
    ) -> tuple[list[TranscriptSegment], str, list[str]]:
        return await asyncio.to_thread(
            self._fetch_sync, video_id, normalize_subtitle_language(target_language)
        )

    def _fetch_sync(
        self, video_id: str, target_lang: str
    ) -> tuple[list[TranscriptSegment], str, list[str]]:
        api = YouTubeTranscriptApi()
        warnings: list[str] = []

        try:
            transcript_list = api.list(video_id)
        except (TranscriptsDisabled, NoTranscriptFound) as exc:
            raise YouTubeCaptionsUnavailableError(
                "Video YouTube này không có phụ đề sẵn."
            ) from exc
        except VideoUnavailable as exc:
            raise ValueError(
                "Video YouTube không tồn tại hoặc đang ở chế độ riêng tư (Private)."
            ) from exc
        except CouldNotRetrieveTranscript as exc:
            msg = str(exc).lower()
            if "ip" in msg or "block" in msg or "bot" in msg or "429" in msg:
                raise YouTubeBlockedError(
                    "YouTube đang giới hạn truy cập tự động từ máy chủ. "
                    "Vui lòng tải lên tệp .VTT/.SRT thủ công hoặc tải video lên hệ thống."
                ) from exc
            raise YouTubeCaptionsUnavailableError(
                f"Không thể lấy phụ đề từ YouTube: {exc}"
            ) from exc

        selected = None
        resolved_lang = target_lang

        if target_lang:
            try:
                selected = transcript_list.find_manually_created_transcript(
                    [target_lang]
                )
                resolved_lang = normalize_subtitle_language(selected.language_code)
            except NoTranscriptFound:
                try:
                    selected = transcript_list.find_generated_transcript([target_lang])
                    resolved_lang = normalize_subtitle_language(selected.language_code)
                    warnings.append(
                        f"Đã dùng phụ đề tự động của YouTube ({resolved_lang}); "
                        "nên kiểm duyệt lại thuật ngữ chuyên ngành."
                    )
                except NoTranscriptFound:
                    # Try translating from any available transcript on YouTube
                    available = list(transcript_list)
                    if available:
                        base_transcript = available[0]
                        if getattr(base_transcript, "is_translatable", False):
                            try:
                                selected = base_transcript.translate(target_lang)
                                resolved_lang = target_lang
                                warnings.append(
                                    f"Video YouTube không có sẵn phụ đề '{target_lang}'; "
                                    "đã dùng bản dịch tự động của YouTube."
                                )
                            except Exception:  # noqa: BLE001
                                selected = None
        else:
            # Auto-detect: prefer manual transcript first, then generated
            available = list(transcript_list)
            manual_tracks = [
                t for t in available if not getattr(t, "is_generated", False)
            ]
            generated_tracks = [
                t for t in available if getattr(t, "is_generated", False)
            ]
            if manual_tracks:
                # Prefer default platform language if present among manual tracks
                preferred = [
                    t
                    for t in manual_tracks
                    if normalize_subtitle_language(t.language_code)
                    == DEFAULT_SUBTITLE_LANGUAGE
                ]
                selected = preferred[0] if preferred else manual_tracks[0]
                resolved_lang = normalize_subtitle_language(selected.language_code)
            elif generated_tracks:
                selected = generated_tracks[0]
                resolved_lang = normalize_subtitle_language(selected.language_code)
                warnings.append(
                    f"Đã dùng phụ đề tự động của YouTube ({resolved_lang}); "
                    "nên kiểm duyệt lại thuật ngữ chuyên ngành."
                )

        if selected is None:
            raise YouTubeCaptionsUnavailableError(
                "Video YouTube này không có phụ đề phù hợp."
            )

        try:
            fetched = selected.fetch()
        except Exception as exc:
            raise YouTubeCaptionsUnavailableError(
                f"Không thể tải nội dung phụ đề YouTube: {exc}"
            ) from exc

        segments: list[TranscriptSegment] = []
        for snippet in fetched:
            start = float(getattr(snippet, "start", 0.0))
            duration = float(getattr(snippet, "duration", 0.0))
            text = str(getattr(snippet, "text", "")).strip()
            if text:
                segments.append(
                    TranscriptSegment(
                        start_seconds=start,
                        end_seconds=start + max(duration, 0.5),
                        text=text,
                    )
                )

        if not segments:
            raise YouTubeCaptionsUnavailableError("Phụ đề YouTube trả về rỗng.")

        return segments, resolved_lang or DEFAULT_SUBTITLE_LANGUAGE, warnings
