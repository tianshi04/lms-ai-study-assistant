"""Pure domain contracts, value objects, and WebVTT/SRT utilities for video subtitles."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path
from typing import Protocol

from .constants import (
    DEFAULT_SUBTITLE_LANGUAGE,
    SUBTITLE_LANGUAGE_NAME_TO_CODE,
    SUBTITLE_MAX_CHARS_PER_LINE,
    SUBTITLE_MAX_CUE_DURATION_SECONDS,
    SUBTITLE_MAX_LINES_PER_CUE,
    SUBTITLE_MIN_CUE_DURATION_SECONDS,
    SUPPORTED_SUBTITLE_LANGUAGES,
)

_YOUTUBE_ID_PATTERN = re.compile(
    r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|embed/|v/|shorts/)|youtu\.be/)([A-Za-z0-9_-]{11})(?:[?&#/]|$)"
)
_YOUTUBE_BARE_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{11}$")
_VTT_TIMESTAMP_PATTERN = re.compile(r"(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})")
_CUE_TIMING_LINE_PATTERN = re.compile(
    r"^\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})"
)
_HTML_TAG_PATTERN = re.compile(r"<[^>]+>")


class SubtitleSource(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    MANUAL = "MANUAL"
    AUTO_YOUTUBE = "AUTO_YOUTUBE"
    AUTO_ASR = "AUTO_ASR"
    AUTO_TRANSLATED = "AUTO_TRANSLATED"


class SubtitleVerificationStatus(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    UNVERIFIED = "UNVERIFIED"
    VERIFIED = "VERIFIED"
    OUTDATED = "OUTDATED"


class SubtitleJobStatus(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    QUEUED = "QUEUED"
    DOWNLOADING_AUDIO = "DOWNLOADING_AUDIO"
    EXTRACTING_AUDIO = "EXTRACTING_AUDIO"
    TRANSCRIBING = "TRANSCRIBING"
    TRANSLATING = "TRANSLATING"
    FORMATTING = "FORMATTING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"


@dataclass(frozen=True, slots=True)
class TranscriptSegment:
    """Single timed subtitle cue in seconds."""

    start_seconds: float
    end_seconds: float
    text: str


@dataclass(frozen=True, slots=True)
class AudioChunk:
    """Extracted audio file segment ready for STT transcription."""

    file_path: Path
    offset_seconds: float
    duration_seconds: float


@dataclass(frozen=True, slots=True)
class SubtitleTrack:
    """Domain representation of a single language subtitle track for a video item."""

    id: str
    language: str
    label: str
    vtt_url: str
    source: SubtitleSource = SubtitleSource.MANUAL
    verification_status: SubtitleVerificationStatus = (
        SubtitleVerificationStatus.VERIFIED
    )
    is_default: bool = False
    is_visible: bool = True
    cue_count: int = 0
    content_version: int = 1
    source_version: int | None = None
    verified_by: str = ""
    verified_at: str = ""


@dataclass(slots=True)
class SubtitleJobState:
    """Transient async subtitle generation/translation job state stored in Redis."""

    job_id: str
    course_id: str
    owner_user_id: str
    status: SubtitleJobStatus = SubtitleJobStatus.QUEUED
    progress_percent: int = 0
    status_message: str = "Đang đưa vào hàng đợi xử lý..."
    track: SubtitleTrack | None = None
    preview_cues: list[TranscriptSegment] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    error_message: str = ""


def normalize_subtitle_language(code: str | None) -> str:
    """Normalize an ISO 639-1 language code or Whisper language name ('Vietnamese' -> 'vi')."""
    if not code:
        return ""
    cleaned = code.strip().lower().replace("_", "-")
    primary = cleaned.split("-")[0]
    return SUBTITLE_LANGUAGE_NAME_TO_CODE.get(primary, primary)


def is_supported_subtitle_language(code: str) -> bool:
    """Return True if the normalized language code is in SUPPORTED_SUBTITLE_LANGUAGES."""
    return normalize_subtitle_language(code) in SUPPORTED_SUBTITLE_LANGUAGES


def get_subtitle_language_label(code: str) -> str:
    """Return human-readable native label for a language code."""
    normalized = normalize_subtitle_language(code)
    if normalized in SUPPORTED_SUBTITLE_LANGUAGES:
        return SUPPORTED_SUBTITLE_LANGUAGES[normalized]
    return (
        normalized.upper()
        if normalized
        else SUPPORTED_SUBTITLE_LANGUAGES[DEFAULT_SUBTITLE_LANGUAGE]
    )


def extract_youtube_video_id(url: str) -> str | None:
    """Extract a validated 11-character YouTube video ID from a URL, or return None."""
    if not url:
        return None
    stripped = url.strip()
    match = _YOUTUBE_ID_PATTERN.search(stripped)
    if match:
        candidate = match.group(1)
        if _YOUTUBE_BARE_ID_PATTERN.fullmatch(candidate):
            return candidate
    return None


def format_vtt_timestamp(seconds: float) -> str:
    """Format non-negative seconds into canonical WebVTT timestamp HH:MM:SS.mmm."""
    clamped = max(0.0, float(seconds))
    total_ms = round(clamped * 1000)
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, millis = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{millis:03d}"


def parse_vtt_timestamp(timestamp: str) -> float:
    """Parse WebVTT/SRT timestamp (HH:MM:SS.mmm or MM:SS.mmm) into seconds."""
    match = _VTT_TIMESTAMP_PATTERN.fullmatch(timestamp.strip())
    if not match:
        raise ValueError(f"Định dạng mốc thời gian không hợp lệ: {timestamp!r}")
    hours_str, minutes_str, secs_str, millis_str = match.groups()
    hours = int(hours_str) if hours_str is not None else 0
    minutes = int(minutes_str)
    secs = int(secs_str)
    millis = int(millis_str)
    return hours * 3600 + minutes * 60 + secs + millis / 1000.0


def _clean_cue_text(raw_text: str) -> str:
    """Strip WebVTT/HTML inline tags and collapse whitespace cleanly."""
    without_tags = _HTML_TAG_PATTERN.sub("", raw_text)
    return " ".join(without_tags.split()).strip()


def wrap_subtitle_text(
    text: str,
    max_chars_per_line: int = SUBTITLE_MAX_CHARS_PER_LINE,
    max_lines: int = SUBTITLE_MAX_LINES_PER_CUE,
) -> list[str]:
    """Split text into balanced caption blocks, each up to max_lines of max_chars_per_line."""
    cleaned = _clean_cue_text(text)
    if not cleaned:
        return []

    words = cleaned.split(" ")
    lines: list[str] = []
    current_line = ""

    for word in words:
        if not current_line:
            current_line = word
        elif len(current_line) + 1 + len(word) <= max_chars_per_line:
            current_line = f"{current_line} {word}"
        else:
            lines.append(current_line)
            current_line = word
    if current_line:
        lines.append(current_line)

    return [
        "\n".join(lines[idx : idx + max_lines])
        for idx in range(0, len(lines), max_lines)
    ]


def normalize_segments(
    segments: Sequence[TranscriptSegment],
    max_chars_per_line: int = SUBTITLE_MAX_CHARS_PER_LINE,
    max_lines: int = SUBTITLE_MAX_LINES_PER_CUE,
    max_cue_duration: float = SUBTITLE_MAX_CUE_DURATION_SECONDS,
) -> list[TranscriptSegment]:
    """Normalize raw transcript segments into readable, monotonic subtitle cues."""
    normalized: list[TranscriptSegment] = []
    last_end = 0.0

    for seg in segments:
        cleaned = _clean_cue_text(seg.text)
        if not cleaned:
            continue

        start = max(float(seg.start_seconds), last_end)
        raw_end = float(seg.end_seconds)
        end = max(raw_end, start + SUBTITLE_MIN_CUE_DURATION_SECONDS)
        blocks = wrap_subtitle_text(cleaned, max_chars_per_line, max_lines)
        if not blocks:
            continue

        total_duration = end - start
        if len(blocks) == 1 and total_duration <= max_cue_duration:
            normalized.append(TranscriptSegment(start, end, blocks[0]))
            last_end = end
            continue

        # Distribute duration proportionally by character length across wrapped blocks
        total_chars = sum(len(b) for b in blocks) or 1
        cursor = start
        for idx, block in enumerate(blocks):
            if idx == len(blocks) - 1:
                block_end = (
                    min(end, cursor + max_cue_duration) if len(blocks) == 1 else end
                )
            else:
                share = total_duration * (len(block) / total_chars)
                block_end = cursor + max(SUBTITLE_MIN_CUE_DURATION_SECONDS, share)
            block_end = max(block_end, cursor + SUBTITLE_MIN_CUE_DURATION_SECONDS)
            normalized.append(TranscriptSegment(cursor, block_end, block))
            cursor = block_end
        last_end = cursor

    return normalized


def segments_to_webvtt(
    segments: Sequence[TranscriptSegment],
    *,
    rewrap: bool = True,
) -> str:
    """Serialize timed transcript segments into a canonical WebVTT document."""
    cues = normalize_segments(segments) if rewrap else list(segments)
    lines: list[str] = ["WEBVTT", ""]

    for cue in cues:
        text = cue.text.strip()
        if not text:
            continue
        start_ts = format_vtt_timestamp(cue.start_seconds)
        end_ts = format_vtt_timestamp(
            max(cue.end_seconds, cue.start_seconds + SUBTITLE_MIN_CUE_DURATION_SECONDS)
        )
        lines.append(f"{start_ts} --> {end_ts}")
        lines.append(text)
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def parse_webvtt(vtt_text: str) -> list[TranscriptSegment]:
    """Parse a WebVTT (or SRT-formatted) string into ordered TranscriptSegments."""
    cleaned_input = vtt_text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    raw_lines = cleaned_input.split("\n")

    segments: list[TranscriptSegment] = []
    idx = 0
    total = len(raw_lines)

    while idx < total:
        line = raw_lines[idx].strip()
        if not line or line.startswith(("WEBVTT", "NOTE", "STYLE", "REGION")):
            idx += 1
            continue

        timing_match = _CUE_TIMING_LINE_PATTERN.match(line)
        if not timing_match:
            # Could be a numeric/text cue identifier right before the timing line
            idx += 1
            continue

        start_sec = parse_vtt_timestamp(timing_match.group(1))
        end_sec = parse_vtt_timestamp(timing_match.group(2))
        idx += 1

        text_lines: list[str] = []
        while idx < total and raw_lines[idx].strip() != "":
            text_lines.append(raw_lines[idx].strip())
            idx += 1

        cue_text = "\n".join(text_lines).strip()
        if cue_text:
            segments.append(
                TranscriptSegment(
                    start_seconds=start_sec,
                    end_seconds=max(
                        end_sec, start_sec + SUBTITLE_MIN_CUE_DURATION_SECONDS
                    ),
                    text=cue_text,
                )
            )
        idx += 1

    return segments


def convert_srt_to_webvtt(srt_text: str) -> str:
    """Convert an SRT subtitle document into canonical WebVTT format."""
    segments = parse_webvtt(srt_text)
    if not segments:
        raise ValueError(
            "Tệp phụ đề không chứa câu thoại hợp lệ theo định dạng .SRT hoặc .VTT."
        )
    return segments_to_webvtt(segments, rewrap=False)


# ---------------------------------------------------------------------------
# Infrastructure Ports (Protocols)
# ---------------------------------------------------------------------------


class AudioTranscriptionPort(Protocol):
    """Port for speech-to-text transcription engines (e.g. Groq Whisper / OpenAI)."""

    async def transcribe(
        self,
        audio_path: Path,
        language: str | None = None,
        prompt: str | None = None,
    ) -> tuple[list[TranscriptSegment], str]:
        """Transcribe an audio file and return (segments, detected_language_code)."""
        ...


class YouTubeTranscriptPort(Protocol):
    """Port for fetching existing transcripts from YouTube."""

    async def fetch_transcript(
        self,
        video_id: str,
        target_language: str | None = None,
    ) -> tuple[list[TranscriptSegment], str, list[str]]:
        """Fetch YouTube captions and return (segments, resolved_language, warnings)."""
        ...


class YouTubeAudioDownloaderPort(Protocol):
    """Port for downloading audio-only stream from YouTube as fallback."""

    async def download_audio(self, video_id: str, work_dir: Path) -> Path:
        """Download audio stream into work_dir and return local file path."""
        ...


class AudioExtractorPort(Protocol):
    """Port for extracting & chunking compressed mono audio via FFmpeg."""

    async def extract_audio_chunks(
        self, media_path: Path, work_dir: Path
    ) -> list[AudioChunk]:
        """Extract 16kHz mono mp3 chunks under max chunk size."""
        ...


class SubtitleTranslatorPort(Protocol):
    """Port for translating subtitle segments while preserving timestamps."""

    async def translate_segments(
        self,
        segments: Sequence[TranscriptSegment],
        source_language: str,
        target_language: str,
        context_title: str = "",
        on_progress: object | None = None,
    ) -> list[TranscriptSegment]:
        """Translate all segments and return exact 1-to-1 aligned TranscriptSegments."""
        ...


class SubtitleJobStorePort(Protocol):
    """Port for persisting transient async subtitle job state (e.g. Redis)."""

    async def save_job(self, job: SubtitleJobState) -> None:
        """Create or update job state with TTL."""
        ...

    async def get_job(self, job_id: str) -> SubtitleJobState | None:
        """Fetch job state by ID, or None if missing/expired."""
        ...
