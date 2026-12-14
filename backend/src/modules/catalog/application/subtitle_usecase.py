"""Application Use Cases for automated video subtitle generation, AI translation, and verification."""

from __future__ import annotations

import asyncio
import logging
import tempfile
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from uuid6 import uuid7

from src.modules.catalog.application.helpers import verify_catalog_course_ownership
from src.modules.catalog.domain import (
    ICatalogRepository,
    SubtitleJobState,
    SubtitleJobStatus,
    SubtitleSource,
    SubtitleTrack,
    SubtitleVerificationStatus,
    TranscriptSegment,
)
from src.modules.catalog.domain.constants import (
    DEFAULT_SUBTITLE_LANGUAGE,
    SUBTITLE_ALLOWED_SOURCE_VTT_PREFIXES,
    SUBTITLE_ALLOWED_VIDEO_KEY_PREFIXES,
    SUBTITLE_MAX_CONCURRENT_JOBS,
    SUBTITLE_MAX_VIDEO_BYTES,
    SUBTITLE_MAX_VTT_BYTES,
    SUBTITLE_PREVIEW_CUE_LIMIT,
    SUBTITLE_RATE_LIMIT_PER_HOUR,
    SUBTITLE_RATE_LIMIT_WINDOW_SECONDS,
    SUPPORTED_SUBTITLE_LANGUAGES,
)
from src.modules.catalog.domain.subtitle_generator import (
    AudioExtractorPort,
    AudioTranscriptionPort,
    SubtitleJobStorePort,
    SubtitleTranslatorPort,
    YouTubeAudioDownloaderPort,
    YouTubeTranscriptPort,
    extract_youtube_video_id,
    get_subtitle_language_label,
    is_supported_subtitle_language,
    normalize_subtitle_language,
    parse_webvtt,
    segments_to_webvtt,
)
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.modules.catalog.infrastructure.subtitle import (
    FFmpegAudioExtractor,
    GroqSubtitleTranslatorAdapter,
    GroqWhisperAdapter,
    RedisSubtitleJobStore,
    YouTubeBlockedError,
    YouTubeCaptionsUnavailableError,
    YouTubeTranscriptAdapter,
    YtDlpAudioDownloader,
)
from src.shared.auth import CurrentUser
from src.shared.config import settings
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.rate_limiter import check_subtitle_job_rate_limit
from src.shared.infrastructure.s3_storage import get_s3_storage_service
from src.shared.permissions import CoursePermission

logger = logging.getLogger(__name__)

# Module-level background task registry & concurrency semaphore
_BACKGROUND_TASKS: set[asyncio.Task[Any]] = set()
_JOB_SEMAPHORE = asyncio.Semaphore(SUBTITLE_MAX_CONCURRENT_JOBS)


def _track_background_task(task: asyncio.Task[Any]) -> None:
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)


class SubtitleUseCase:
    """Orchestrates async subtitle generation, AI translation, job status polling, and verification."""

    def __init__(
        self,
        repo_factory: Callable[[Any], ICatalogRepository] = SQLAlchemyCatalogRepository,
        youtube_adapter: YouTubeTranscriptPort | None = None,
        ytdlp_downloader: YouTubeAudioDownloaderPort | None = None,
        audio_extractor: AudioExtractorPort | None = None,
        asr_adapter: AudioTranscriptionPort | None = None,
        translator_adapter: SubtitleTranslatorPort | None = None,
        job_store: SubtitleJobStorePort | None = None,
    ) -> None:
        self.repo_factory = repo_factory
        self.youtube_adapter = youtube_adapter or YouTubeTranscriptAdapter()
        self.ytdlp_downloader = ytdlp_downloader or YtDlpAudioDownloader()
        self.audio_extractor = audio_extractor or FFmpegAudioExtractor()
        self.asr_adapter = asr_adapter or GroqWhisperAdapter()
        self.translator_adapter = translator_adapter or GroqSubtitleTranslatorAdapter()
        self.job_store = job_store or RedisSubtitleJobStore()

    async def _verify_course_permission(
        self,
        course_id: str,
        current_user: CurrentUser,
        permission: CoursePermission,
    ) -> str:
        """Verify course access and return course title for AI prompt context."""
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            course = await verify_catalog_course_ownership(
                repo=repo,
                course_id=course_id,
                user=current_user,
                action_name="quản lý phụ đề video",
                required_permission=permission,
            )
            return course.title if course else ""

    async def start_subtitle_generation(
        self,
        course_id: str,
        video_url: str,
        language: str,
        lesson_title: str,
        is_default: bool,
        current_user: CurrentUser,
    ) -> SubtitleJobState:
        if not course_id.strip():
            raise ValueError("Thiếu mã khóa học (course_id).")
        cleaned_url = video_url.strip()
        if not cleaned_url:
            raise ValueError(
                "Vui lòng nhập đường dẫn video hoặc tải video lên trước khi tạo phụ đề."
            )

        norm_lang = normalize_subtitle_language(language)
        if norm_lang and not is_supported_subtitle_language(norm_lang):
            supported = ", ".join(SUPPORTED_SUBTITLE_LANGUAGES.keys())
            raise ValueError(
                f"Ngôn ngữ '{language}' chưa được hỗ trợ. Các ngôn ngữ hỗ trợ: {supported}."
            )

        course_title = await self._verify_course_permission(
            course_id=course_id,
            current_user=current_user,
            permission=CoursePermission.MANAGE_CURRICULUM,
        )

        # Validate URL source early (SSRF & cross-tenant S3 prefix guard)
        yt_video_id = extract_youtube_video_id(cleaned_url)
        s3 = get_s3_storage_service()
        minio_key = None if yt_video_id else s3.extract_object_key_from_url(cleaned_url)
        if minio_key and not minio_key.startswith(SUBTITLE_ALLOWED_VIDEO_KEY_PREFIXES):
            raise ValueError(
                "Đường dẫn video lưu trữ không thuộc thư mục video hợp lệ của hệ thống."
            )
        if not yt_video_id and not minio_key:
            raise ValueError(
                "Chỉ hỗ trợ tự động tạo phụ đề cho liên kết YouTube hợp lệ hoặc video đã tải lên máy chủ hệ thống."
            )

        allowed, retry_after = await check_subtitle_job_rate_limit(
            user_id=current_user.id,
            max_jobs_per_window=SUBTITLE_RATE_LIMIT_PER_HOUR,
            window_seconds=SUBTITLE_RATE_LIMIT_WINDOW_SECONDS,
        )
        if not allowed:
            raise ValueError(
                f"Bạn đã vượt quá giới hạn {SUBTITLE_RATE_LIMIT_PER_HOUR} lượt tạo/dịch phụ đề mỗi giờ. "
                f"Vui lòng thử lại sau khoảng {max(1, retry_after // 60)} phút."
            )

        job_id = f"subjob-{uuid7().hex}"
        job = SubtitleJobState(
            job_id=job_id,
            course_id=course_id,
            owner_user_id=current_user.id,
            status=SubtitleJobStatus.QUEUED,
            progress_percent=5,
            status_message="Đang đưa yêu cầu tạo phụ đề vào hàng đợi...",
        )
        await self.job_store.save_job(job)

        prompt_context = " - ".join(
            part for part in (course_title.strip(), lesson_title.strip()) if part
        )
        task = asyncio.create_task(
            self._run_generation_pipeline(
                job=job,
                yt_video_id=yt_video_id,
                minio_key=minio_key,
                target_language=norm_lang,
                prompt_context=prompt_context,
                is_default=is_default,
            )
        )
        _track_background_task(task)
        return job

    async def _run_generation_pipeline(
        self,
        job: SubtitleJobState,
        yt_video_id: str | None,
        minio_key: str | None,
        target_language: str,
        prompt_context: str,
        is_default: bool,
    ) -> None:
        async with _JOB_SEMAPHORE:
            try:
                segments: list[TranscriptSegment] = []
                resolved_lang = target_language or DEFAULT_SUBTITLE_LANGUAGE
                source = SubtitleSource.AUTO_ASR
                warnings: list[str] = []

                if yt_video_id:
                    job.status = SubtitleJobStatus.TRANSCRIBING
                    job.progress_percent = 25
                    job.status_message = "Đang lấy phụ đề có sẵn từ YouTube..."
                    await self.job_store.save_job(job)

                    try:
                        (
                            segments,
                            resolved_lang,
                            yt_warnings,
                        ) = await self.youtube_adapter.fetch_transcript(
                            video_id=yt_video_id,
                            target_language=target_language or None,
                        )
                        source = SubtitleSource.AUTO_YOUTUBE
                        warnings.extend(yt_warnings)
                    except YouTubeBlockedError as exc:
                        raise RuntimeError(str(exc)) from exc
                    except YouTubeCaptionsUnavailableError as exc:
                        if not settings.ENABLE_YOUTUBE_AUDIO_FALLBACK:
                            raise RuntimeError(
                                "Video YouTube này chưa bật phụ đề sẵn. "
                                "Vui lòng tải lên tệp .VTT/.SRT thủ công hoặc tải video lên máy chủ."
                            ) from exc

                        warnings.append(
                            "Video YouTube không có phụ đề sẵn; đã tự động chuyển sang trích xuất âm thanh và nhận diện bằng AI."
                        )
                        with tempfile.TemporaryDirectory(prefix="lms_sub_yt_") as tmp:
                            work_dir = Path(tmp)
                            job.status = SubtitleJobStatus.DOWNLOADING_AUDIO
                            job.progress_percent = 30
                            job.status_message = "Video không có phụ đề sẵn — đang tải luồng âm thanh nhẹ từ YouTube..."
                            await self.job_store.save_job(job)

                            audio_media = await self.ytdlp_downloader.download_audio(
                                yt_video_id, work_dir
                            )
                            segments, resolved_lang = await self._transcribe_media_file(
                                job=job,
                                media_path=audio_media,
                                work_dir=work_dir,
                                target_language=target_language,
                                prompt_context=prompt_context,
                            )
                            source = SubtitleSource.AUTO_ASR
                elif minio_key:
                    s3 = get_s3_storage_service()
                    with tempfile.TemporaryDirectory(prefix="lms_sub_s3_") as tmp:
                        work_dir = Path(tmp)
                        job.status = SubtitleJobStatus.DOWNLOADING_AUDIO
                        job.progress_percent = 15
                        job.status_message = "Đang đọc tệp video từ máy chủ lưu trữ..."
                        await self.job_store.save_job(job)

                        ext = Path(minio_key).suffix or ".mp4"
                        local_video = work_dir / f"source{ext}"
                        await s3.download_file_to_path(
                            minio_key,
                            local_video,
                            max_bytes=SUBTITLE_MAX_VIDEO_BYTES,
                        )

                        segments, resolved_lang = await self._transcribe_media_file(
                            job=job,
                            media_path=local_video,
                            work_dir=work_dir,
                            target_language=target_language,
                            prompt_context=prompt_context,
                        )
                        source = SubtitleSource.AUTO_ASR

                job.status = SubtitleJobStatus.FORMATTING
                job.progress_percent = 88
                job.status_message = "Đang chuẩn hóa tệp WebVTT và lưu lên máy chủ..."
                await self.job_store.save_job(job)

                vtt_content = segments_to_webvtt(segments, rewrap=True)
                final_cues = parse_webvtt(vtt_content)
                if not final_cues:
                    raise RuntimeError(
                        "Không tạo được câu thoại hợp lệ từ nguồn video này."
                    )

                s3 = get_s3_storage_service()
                await s3.ensure_bucket_exists()
                object_key = (
                    f"public/subtitles/{job.course_id}/{job.job_id}_{resolved_lang}.vtt"
                )
                await s3.upload_file(
                    file_bytes=vtt_content.encode("utf-8"),
                    object_key=object_key,
                    content_type="text/vtt; charset=utf-8",
                )
                vtt_url = s3.build_public_url(object_key)

                job.status = SubtitleJobStatus.COMPLETED
                job.progress_percent = 100
                job.status_message = "Đã tạo phụ đề thành công!"
                job.warnings = warnings
                job.preview_cues = final_cues[:SUBTITLE_PREVIEW_CUE_LIMIT]
                job.track = SubtitleTrack(
                    id=f"sub-{uuid7().hex}",
                    language=resolved_lang,
                    label=get_subtitle_language_label(resolved_lang),
                    vtt_url=vtt_url,
                    source=source,
                    verification_status=SubtitleVerificationStatus.UNVERIFIED,
                    is_default=is_default,
                    is_visible=True,
                    cue_count=len(final_cues),
                    content_version=1,
                    source_version=None,
                )
                await self.job_store.save_job(job)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Subtitle generation job %s failed: %s", job.job_id, exc)
                job.status = SubtitleJobStatus.FAILED
                job.progress_percent = 100
                job.status_message = "Tạo phụ đề thất bại."
                job.error_message = str(exc) or "Đã xảy ra lỗi khi tạo phụ đề tự động."
                await self.job_store.save_job(job)

    async def _transcribe_media_file(
        self,
        job: SubtitleJobState,
        media_path: Path,
        work_dir: Path,
        target_language: str,
        prompt_context: str,
    ) -> tuple[list[TranscriptSegment], str]:
        job.status = SubtitleJobStatus.EXTRACTING_AUDIO
        job.progress_percent = 40
        job.status_message = "Đang trích xuất & nén âm thanh (FFmpeg 16kHz)..."
        await self.job_store.save_job(job)

        chunks = await self.audio_extractor.extract_audio_chunks(media_path, work_dir)
        all_segments: list[TranscriptSegment] = []
        detected_lang = target_language or DEFAULT_SUBTITLE_LANGUAGE

        for idx, chunk in enumerate(chunks):
            job.status = SubtitleJobStatus.TRANSCRIBING
            chunk_progress = 50 + int(((idx + 1) / max(len(chunks), 1)) * 35)
            job.progress_percent = min(chunk_progress, 85)
            job.status_message = f"Đang nhận diện giọng nói bằng Groq Whisper AI ({idx + 1}/{len(chunks)})..."
            await self.job_store.save_job(job)

            chunk_segments, chunk_lang = await self.asr_adapter.transcribe(
                audio_path=chunk.file_path,
                language=target_language or None,
                prompt=prompt_context or None,
            )
            if idx == 0 and chunk_lang:
                detected_lang = chunk_lang
            all_segments.extend(
                TranscriptSegment(
                    start_seconds=seg.start_seconds + chunk.offset_seconds,
                    end_seconds=seg.end_seconds + chunk.offset_seconds,
                    text=seg.text,
                )
                for seg in chunk_segments
            )

        return all_segments, detected_lang

    async def start_subtitle_translation(
        self,
        course_id: str,
        source_vtt_url: str,
        source_language: str,
        target_language: str,
        lesson_title: str,
        source_version: int,
        current_user: CurrentUser,
    ) -> SubtitleJobState:
        if not course_id.strip():
            raise ValueError("Thiếu mã khóa học (course_id).")

        src_lang = (
            normalize_subtitle_language(source_language) or DEFAULT_SUBTITLE_LANGUAGE
        )
        tgt_lang = normalize_subtitle_language(target_language)
        if not tgt_lang or not is_supported_subtitle_language(tgt_lang):
            supported = ", ".join(SUPPORTED_SUBTITLE_LANGUAGES.keys())
            raise ValueError(
                f"Ngôn ngữ đích '{target_language}' không được hỗ trợ. Chọn một trong: {supported}."
            )
        if src_lang == tgt_lang:
            raise ValueError("Ngôn ngữ đích phải khác với ngôn ngữ nguồn.")

        # Allow Owner, Co-Instructor, and TA to translate secondary languages (BR-SUB-06)
        course_title = await self._verify_course_permission(
            course_id=course_id,
            current_user=current_user,
            permission=CoursePermission.GRADE_ASSESSMENTS,
        )

        s3 = get_s3_storage_service()
        object_key = s3.extract_object_key_from_url(source_vtt_url)
        if not object_key or not object_key.startswith(
            SUBTITLE_ALLOWED_SOURCE_VTT_PREFIXES
        ):
            raise ValueError(
                "Tệp phụ đề nguồn phải nằm trong thư mục phụ đề hợp lệ của hệ thống để thực hiện dịch AI."
            )

        allowed, retry_after = await check_subtitle_job_rate_limit(
            user_id=current_user.id,
            max_jobs_per_window=SUBTITLE_RATE_LIMIT_PER_HOUR,
            window_seconds=SUBTITLE_RATE_LIMIT_WINDOW_SECONDS,
        )
        if not allowed:
            raise ValueError(
                f"Bạn đã vượt quá giới hạn {SUBTITLE_RATE_LIMIT_PER_HOUR} lượt tạo/dịch phụ đề mỗi giờ. "
                f"Vui lòng thử lại sau khoảng {max(1, retry_after // 60)} phút."
            )

        job_id = f"subtr-{uuid7().hex}"
        job = SubtitleJobState(
            job_id=job_id,
            course_id=course_id,
            owner_user_id=current_user.id,
            status=SubtitleJobStatus.QUEUED,
            progress_percent=5,
            status_message="Đang đưa yêu cầu dịch phụ đề vào hàng đợi...",
        )
        await self.job_store.save_job(job)

        context_title = " - ".join(
            part for part in (course_title.strip(), lesson_title.strip()) if part
        )
        task = asyncio.create_task(
            self._run_translation_pipeline(
                job=job,
                source_object_key=object_key,
                source_language=src_lang,
                target_language=tgt_lang,
                context_title=context_title,
                source_version=max(1, source_version or 1),
            )
        )
        _track_background_task(task)
        return job

    async def _run_translation_pipeline(
        self,
        job: SubtitleJobState,
        source_object_key: str,
        source_language: str,
        target_language: str,
        context_title: str,
        source_version: int,
    ) -> None:
        async with _JOB_SEMAPHORE:
            try:
                s3 = get_s3_storage_service()
                job.status = SubtitleJobStatus.TRANSLATING
                job.progress_percent = 25
                job.status_message = f"Đang đọc phụ đề gốc và dịch sang {get_subtitle_language_label(target_language)}..."
                await self.job_store.save_job(job)

                raw_bytes = await s3.download_file(source_object_key)
                if len(raw_bytes) > SUBTITLE_MAX_VTT_BYTES:
                    raise ValueError(
                        "Tệp phụ đề nguồn vượt quá dung lượng cho phép (5 MB)."
                    )

                source_segments = parse_webvtt(
                    raw_bytes.decode("utf-8", errors="replace")
                )
                if not source_segments:
                    raise ValueError(
                        "Tệp phụ đề gốc không có câu thoại hợp lệ để dịch."
                    )

                target_label = get_subtitle_language_label(target_language)

                async def _on_batch_progress(done: int, total: int) -> None:
                    job.status = SubtitleJobStatus.TRANSLATING
                    job.progress_percent = min(
                        85, 25 + int((done / max(total, 1)) * 60)
                    )
                    job.status_message = (
                        f"Đang dịch sang {target_label} ({done}/{total} đoạn)..."
                    )
                    await self.job_store.save_job(job)

                translated_segments = await self.translator_adapter.translate_segments(
                    segments=source_segments,
                    source_language=source_language,
                    target_language=target_language,
                    context_title=context_title,
                    on_progress=_on_batch_progress,
                )

                job.status = SubtitleJobStatus.FORMATTING
                job.progress_percent = 88
                job.status_message = (
                    "Đang xuất tệp WebVTT bản dịch và lưu lên máy chủ..."
                )
                await self.job_store.save_job(job)

                vtt_content = segments_to_webvtt(translated_segments, rewrap=False)
                await s3.ensure_bucket_exists()
                object_key = f"public/subtitles/{job.course_id}/{job.job_id}_{target_language}.vtt"
                await s3.upload_file(
                    file_bytes=vtt_content.encode("utf-8"),
                    object_key=object_key,
                    content_type="text/vtt; charset=utf-8",
                )
                vtt_url = s3.build_public_url(object_key)

                job.status = SubtitleJobStatus.COMPLETED
                job.progress_percent = 100
                job.status_message = f"Đã dịch sang {get_subtitle_language_label(target_language)} thành công!"
                job.preview_cues = translated_segments[:SUBTITLE_PREVIEW_CUE_LIMIT]
                job.track = SubtitleTrack(
                    id=f"sub-{uuid7().hex}",
                    language=target_language,
                    label=get_subtitle_language_label(target_language),
                    vtt_url=vtt_url,
                    source=SubtitleSource.AUTO_TRANSLATED,
                    verification_status=SubtitleVerificationStatus.UNVERIFIED,
                    is_default=False,
                    is_visible=True,
                    cue_count=len(translated_segments),
                    content_version=1,
                    source_version=source_version,
                )
                await self.job_store.save_job(job)
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "Subtitle translation job %s failed: %s", job.job_id, exc
                )
                job.status = SubtitleJobStatus.FAILED
                job.progress_percent = 100
                job.status_message = "Dịch phụ đề thất bại."
                job.error_message = str(exc) or "Đã xảy ra lỗi khi dịch phụ đề bằng AI."
                await self.job_store.save_job(job)

    async def get_subtitle_job_status(
        self,
        job_id: str,
        current_user: CurrentUser,
    ) -> SubtitleJobState:
        if not job_id.strip():
            raise ValueError("Thiếu mã tác vụ phụ đề (job_id).")
        job = await self.job_store.get_job(job_id.strip())
        if job is None:
            raise LookupError("Không tìm thấy tác vụ phụ đề hoặc tác vụ đã hết hạn.")
        if job.owner_user_id != current_user.id and current_user.role != "SUPER_ADMIN":
            raise PermissionError(
                "Bạn không có quyền xem trạng thái tác vụ phụ đề này."
            )
        return job

    async def save_verified_subtitle_cues(
        self,
        course_id: str,
        language: str,
        label: str,
        source: SubtitleSource,
        is_default: bool,
        is_visible: bool,
        current_content_version: int,
        source_version: int | None,
        cues: Sequence[TranscriptSegment],
        current_user: CurrentUser,
    ) -> SubtitleTrack:
        if not course_id.strip():
            raise ValueError("Thiếu mã khóa học (course_id).")
        norm_lang = normalize_subtitle_language(language) or DEFAULT_SUBTITLE_LANGUAGE
        if not cues:
            raise ValueError("Danh sách câu thoại phụ đề không được để trống.")

        # BR-SUB-06: Owner/Co-Instructor for default track; Owner/Co-Instructor/TA for secondary tracks
        required_perm = (
            CoursePermission.EDIT_DETAILS
            if is_default
            else CoursePermission.GRADE_ASSESSMENTS
        )
        await self._verify_course_permission(
            course_id=course_id,
            current_user=current_user,
            permission=required_perm,
        )

        vtt_content = segments_to_webvtt(cues, rewrap=False)
        parsed_cues = parse_webvtt(vtt_content)
        if not parsed_cues:
            raise ValueError("Không có câu thoại hợp lệ sau khi chuẩn hóa WebVTT.")

        s3 = get_s3_storage_service()
        await s3.ensure_bucket_exists()
        next_version = max(1, current_content_version) + 1
        object_key = f"public/subtitles/{course_id}/{uuid7().hex}_{norm_lang}_v{next_version}.vtt"
        await s3.upload_file(
            file_bytes=vtt_content.encode("utf-8"),
            object_key=object_key,
            content_type="text/vtt; charset=utf-8",
        )
        vtt_url = s3.build_public_url(object_key)
        now_iso = datetime.now(UTC).isoformat()

        return SubtitleTrack(
            id=f"sub-{uuid7().hex}",
            language=norm_lang,
            label=label.strip() or get_subtitle_language_label(norm_lang),
            vtt_url=vtt_url,
            source=source
            if source != SubtitleSource.UNSPECIFIED
            else SubtitleSource.MANUAL,
            verification_status=SubtitleVerificationStatus.VERIFIED,
            is_default=is_default,
            is_visible=True if is_default else is_visible,
            cue_count=len(parsed_cues),
            content_version=next_version,
            source_version=None if is_default else source_version,
            verified_by=current_user.id,
            verified_at=now_iso,
        )
