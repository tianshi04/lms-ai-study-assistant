"""FFmpeg-based audio extraction and chunking adapter."""

from __future__ import annotations

import asyncio
import logging
import math
from pathlib import Path

from src.modules.catalog.domain.constants import (
    SUBTITLE_AUDIO_BITRATE,
    SUBTITLE_AUDIO_CHANNELS,
    SUBTITLE_AUDIO_SAMPLE_RATE,
    SUBTITLE_CHUNK_DURATION_SECONDS,
    SUBTITLE_FFPROBE_TIMEOUT_SECONDS,
    SUBTITLE_MAX_CHUNK_BYTES,
    SUBTITLE_MAX_VIDEO_DURATION_SECONDS,
    SUBTITLE_SUBPROCESS_TIMEOUT_SECONDS,
)
from src.modules.catalog.domain.subtitle_generator import AudioChunk
from src.shared.config import settings

logger = logging.getLogger(__name__)


class FFmpegAudioExtractor:
    """Extracts 16kHz mono mp3 audio and splits long files into Whisper-safe chunks."""

    def __init__(
        self,
        ffmpeg_bin: str | None = None,
        ffprobe_bin: str | None = None,
    ) -> None:
        self.ffmpeg_bin = ffmpeg_bin or settings.FFMPEG_BIN
        self.ffprobe_bin = ffprobe_bin or settings.FFPROBE_BIN

    async def probe_duration(self, media_path: Path) -> float:
        cmd = [
            self.ffprobe_bin,
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(media_path),
        ]
        proc: asyncio.subprocess.Process | None = None
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            stdout, _ = await asyncio.wait_for(
                proc.communicate(), timeout=SUBTITLE_FFPROBE_TIMEOUT_SECONDS
            )
        except FileNotFoundError as exc:
            raise RuntimeError(
                "Chưa cài đặt FFmpeg/FFprobe trên máy chủ. "
                "Vui lòng cài FFmpeg (hoặc chạy qua Docker) để tạo phụ đề từ video."
            ) from exc
        except TimeoutError as exc:
            if proc is not None and proc.returncode is None:
                proc.kill()
                await proc.wait()
            raise RuntimeError(
                "Kiểm tra thời lượng video vượt quá thời gian cho phép."
            ) from exc

        raw = stdout.decode("utf-8", errors="ignore").strip()
        try:
            return float(raw)
        except ValueError:
            return 0.0

    async def _run_ffmpeg(self, args: list[str]) -> None:
        cmd = [self.ffmpeg_bin, "-y", *args]
        proc: asyncio.subprocess.Process | None = None
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _, stderr = await asyncio.wait_for(
                proc.communicate(), timeout=SUBTITLE_SUBPROCESS_TIMEOUT_SECONDS
            )
        except FileNotFoundError as exc:
            raise RuntimeError(
                "Chưa cài đặt FFmpeg trên máy chủ. "
                "Vui lòng cài FFmpeg (hoặc chạy qua Docker) để tạo phụ đề từ video."
            ) from exc
        except TimeoutError as exc:
            if proc is not None and proc.returncode is None:
                proc.kill()
                await proc.wait()
            raise RuntimeError(
                "Trích xuất âm thanh bằng FFmpeg vượt quá thời gian cho phép."
            ) from exc

        if proc.returncode != 0:
            err_msg = stderr.decode("utf-8", errors="ignore").strip()
            raise RuntimeError(f"FFmpeg lỗi khi tách âm thanh: {err_msg[-300:]}")

    async def extract_audio_chunks(
        self, media_path: Path, work_dir: Path
    ) -> list[AudioChunk]:
        duration = await self.probe_duration(media_path)
        if duration > SUBTITLE_MAX_VIDEO_DURATION_SECONDS:
            max_minutes = SUBTITLE_MAX_VIDEO_DURATION_SECONDS // 60
            raise ValueError(
                f"Video vượt quá thời lượng hỗ trợ tối đa ({max_minutes} phút)."
            )

        compressed_path = work_dir / "audio_full.mp3"
        await self._run_ffmpeg(
            [
                "-i",
                str(media_path),
                "-vn",
                "-ac",
                str(SUBTITLE_AUDIO_CHANNELS),
                "-ar",
                str(SUBTITLE_AUDIO_SAMPLE_RATE),
                "-b:a",
                SUBTITLE_AUDIO_BITRATE,
                str(compressed_path),
            ]
        )

        if not compressed_path.exists() or compressed_path.stat().st_size == 0:
            raise RuntimeError("Không trích xuất được âm thanh từ tệp video.")

        if compressed_path.stat().st_size <= SUBTITLE_MAX_CHUNK_BYTES:
            return [
                AudioChunk(
                    file_path=compressed_path,
                    offset_seconds=0.0,
                    duration_seconds=duration,
                )
            ]

        # Split into 30-minute chunks to stay safely below Groq 25 MB limit
        effective_duration = (
            duration if duration > 0 else float(SUBTITLE_CHUNK_DURATION_SECONDS * 2)
        )
        chunk_count = max(
            1, math.ceil(effective_duration / SUBTITLE_CHUNK_DURATION_SECONDS)
        )
        chunks: list[AudioChunk] = []

        for idx in range(chunk_count):
            offset = float(idx * SUBTITLE_CHUNK_DURATION_SECONDS)
            chunk_dur = min(
                float(SUBTITLE_CHUNK_DURATION_SECONDS),
                max(1.0, effective_duration - offset),
            )
            chunk_path = work_dir / f"chunk_{idx:03d}.mp3"
            await self._run_ffmpeg(
                [
                    "-ss",
                    str(offset),
                    "-t",
                    str(chunk_dur),
                    "-i",
                    str(compressed_path),
                    "-c",
                    "copy",
                    str(chunk_path),
                ]
            )
            if chunk_path.exists() and chunk_path.stat().st_size > 0:
                chunks.append(
                    AudioChunk(
                        file_path=chunk_path,
                        offset_seconds=offset,
                        duration_seconds=chunk_dur,
                    )
                )

        if not chunks:
            raise RuntimeError("Không thể chia đoạn âm thanh để nhận diện giọng nói.")
        return chunks
