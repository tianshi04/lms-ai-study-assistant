"""Audio-only YouTube downloader fallback using yt-dlp subprocess."""

from __future__ import annotations

import asyncio
import logging
from pathlib import Path

from src.modules.catalog.domain.constants import (
    SUBTITLE_SUBPROCESS_TIMEOUT_SECONDS,
    SUBTITLE_YTDLP_MAX_FILESIZE,
)
from src.shared.config import settings

logger = logging.getLogger(__name__)


class YtDlpAudioDownloader:
    """Downloads audio-only stream from a validated 11-char YouTube video_id."""

    def __init__(self, ytdlp_bin: str | None = None) -> None:
        self.ytdlp_bin = ytdlp_bin or settings.YTDLP_BIN

    async def download_audio(self, video_id: str, work_dir: Path) -> Path:
        canonical_url = f"https://www.youtube.com/watch?v={video_id}"
        output_template = str(work_dir / "yt_audio.%(ext)s")

        cmd = [
            self.ytdlp_bin,
            "--no-playlist",
            "--no-warnings",
            "-f",
            "bestaudio/best",
            "--max-filesize",
            SUBTITLE_YTDLP_MAX_FILESIZE,
            "-o",
            output_template,
            canonical_url,
        ]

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
                "Chưa cài đặt yt-dlp trên máy chủ nên không thể tải âm thanh dự phòng từ YouTube."
            ) from exc
        except TimeoutError as exc:
            if proc is not None and proc.returncode is None:
                proc.kill()
                await proc.wait()
            raise RuntimeError(
                "Tải âm thanh từ YouTube vượt quá thời gian cho phép."
            ) from exc

        if proc.returncode != 0:
            err_text = stderr.decode("utf-8", errors="ignore").strip()
            lowered = err_text.lower()
            if "sign in" in lowered or "bot" in lowered or "429" in lowered:
                raise RuntimeError(
                    "YouTube đang chặn tải âm thanh tự động từ máy chủ. "
                    "Vui lòng tải tệp .VTT/.SRT thủ công hoặc upload video lên máy chủ."
                )
            raise RuntimeError(f"Không thể tải âm thanh từ YouTube: {err_text[:300]}")

        candidates = sorted(work_dir.glob("yt_audio.*"))
        if not candidates:
            raise RuntimeError("yt-dlp không tạo ra tệp âm thanh đầu ra.")
        return candidates[0]
