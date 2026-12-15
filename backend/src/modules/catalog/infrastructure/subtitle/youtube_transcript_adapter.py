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
        available = list(transcript_list)
        manual_tracks = [t for t in available if not getattr(t, "is_generated", False)]
        generated_tracks = [t for t in available if getattr(t, "is_generated", False)]

        if target_lang:
            exact_manual = [
                t
                for t in manual_tracks
                if (getattr(t, "language_code", None) or "").strip().lower()
                == target_lang
            ]
            norm_manual = [
                t
                for t in manual_tracks
                if normalize_subtitle_language(getattr(t, "language_code", None))
                == target_lang
            ]
            exact_gen = [
                t
                for t in generated_tracks
                if (getattr(t, "language_code", None) or "").strip().lower()
                == target_lang
            ]
            norm_gen = [
                t
                for t in generated_tracks
                if normalize_subtitle_language(getattr(t, "language_code", None))
                == target_lang
            ]

            if exact_manual or norm_manual:
                selected = exact_manual[0] if exact_manual else norm_manual[0]
                resolved_lang = normalize_subtitle_language(
                    getattr(selected, "language_code", None)
                )
            elif exact_gen or norm_gen:
                selected = exact_gen[0] if exact_gen else norm_gen[0]
                resolved_lang = normalize_subtitle_language(
                    getattr(selected, "language_code", None)
                )
                warnings.append(
                    f"Đã dùng phụ đề tự động của YouTube ({resolved_lang}); "
                    "nên kiểm duyệt lại thuật ngữ chuyên ngành."
                )
            else:
                # Try translating from any translatable available track on YouTube
                for base_transcript in available:
                    if not getattr(base_transcript, "is_translatable", False):
                        continue
                    try:
                        selected = base_transcript.translate(target_lang)
                        resolved_lang = target_lang
                        warnings.append(
                            f"Video YouTube không có sẵn phụ đề '{target_lang}'; "
                            "đã dùng bản dịch tự động của YouTube."
                        )
                        break
                    except Exception:  # noqa: BLE001
                        selected = None
        else:
            # Auto-detect the video's original spoken language:
            # YouTube only auto-generates ASR tracks in the video's original spoken language,
            # while manual tracks may include community translations listed alphabetically.
            # Prefer a manual track matching the original spoken language; otherwise fall back
            # to the generated track itself.
            if generated_tracks:
                original_raw_codes = {
                    code
                    for t in generated_tracks
                    if (
                        code := (getattr(t, "language_code", None) or "")
                        .strip()
                        .lower()
                    )
                }
                original_norm_codes = {
                    norm
                    for t in generated_tracks
                    if (
                        norm := normalize_subtitle_language(
                            getattr(t, "language_code", None)
                        )
                    )
                }
                exact_manual = [
                    t
                    for t in manual_tracks
                    if (
                        code := (getattr(t, "language_code", None) or "")
                        .strip()
                        .lower()
                    )
                    and code in original_raw_codes
                ]
                norm_manual = [
                    t
                    for t in manual_tracks
                    if (
                        norm := normalize_subtitle_language(
                            getattr(t, "language_code", None)
                        )
                    )
                    and norm in original_norm_codes
                ]
                if exact_manual:
                    selected = exact_manual[0]
                    resolved_lang = normalize_subtitle_language(selected.language_code)
                elif norm_manual:
                    selected = norm_manual[0]
                    resolved_lang = normalize_subtitle_language(selected.language_code)
                else:
                    selected = generated_tracks[0]
                    resolved_lang = normalize_subtitle_language(selected.language_code)
                    warnings.append(
                        f"Đã dùng phụ đề tự động của YouTube ({resolved_lang}); "
                        "nên kiểm duyệt lại thuật ngữ chuyên ngành."
                    )
            elif manual_tracks:
                if len(manual_tracks) == 1:
                    selected = manual_tracks[0]
                else:
                    preferred = [
                        t
                        for t in manual_tracks
                        if normalize_subtitle_language(t.language_code)
                        == DEFAULT_SUBTITLE_LANGUAGE
                    ]
                    selected = preferred[0] if preferred else manual_tracks[0]
                resolved_lang = normalize_subtitle_language(selected.language_code)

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
