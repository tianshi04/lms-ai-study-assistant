"""Unit tests for SubtitleUseCase (generation, translation, verification, SSRF & ownership)."""

from __future__ import annotations

import asyncio
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.application.subtitle_usecase import SubtitleUseCase
from src.modules.catalog.domain import (
    Course,
    CourseStatus,
    SubtitleJobState,
    SubtitleJobStatus,
    SubtitleSource,
    SubtitleVerificationStatus,
    TranscriptSegment,
)
from src.shared.auth import CurrentUser


class _InMemoryJobStore:
    def __init__(self) -> None:
        self.jobs: dict[str, SubtitleJobState] = {}

    async def save_job(self, job: SubtitleJobState) -> None:
        self.jobs[job.job_id] = job

    async def get_job(self, job_id: str) -> SubtitleJobState | None:
        return self.jobs.get(job_id)


def _make_course(owner_id: str = "inst-1") -> Course:
    return Course(
        id="course-1",
        title="Docker Thực Chiến",
        slug="docker-thuc-chien",
        owner_id=owner_id,
        status=CourseStatus.DRAFT,
    )


@pytest.mark.asyncio
async def test_start_subtitle_generation_youtube_completes() -> None:
    store = _InMemoryJobStore()
    yt_adapter = MagicMock()
    yt_adapter.fetch_transcript = AsyncMock(
        return_value=(
            [TranscriptSegment(0.0, 3.5, "Xin chào đến với bài học Docker.")],
            "vi",
            [],
        )
    )

    mock_s3 = MagicMock()
    mock_s3.extract_object_key_from_url.return_value = None
    mock_s3.ensure_bucket_exists = AsyncMock()
    mock_s3.upload_file = AsyncMock()
    mock_s3.build_public_url.return_value = (
        "http://localhost:9000/coursera-assets/public/subtitles/course-1/job_vi.vtt"
    )

    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_course())

    uc = SubtitleUseCase(
        repo_factory=lambda _: mock_repo,
        youtube_adapter=yt_adapter,
        job_store=store,
    )
    user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")

    with (
        patch(
            "src.modules.catalog.application.subtitle_usecase.async_session_scope"
        ) as mock_scope,
        patch(
            "src.modules.catalog.application.subtitle_usecase.get_s3_storage_service",
            return_value=mock_s3,
        ),
        patch(
            "src.modules.catalog.application.subtitle_usecase.check_subtitle_job_rate_limit",
            new=AsyncMock(return_value=(True, 0)),
        ),
    ):
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = AsyncMock()
        mock_scope.return_value = mock_ctx

        job = await uc.start_subtitle_generation(
            course_id="course-1",
            video_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            language="vi",
            lesson_title="Bài 1",
            is_default=True,
            current_user=user,
        )
        # Allow background task to finish
        await asyncio.sleep(0.05)

    final_job = await uc.get_subtitle_job_status(job.job_id, user)
    assert final_job.status == SubtitleJobStatus.COMPLETED
    assert final_job.track is not None
    assert final_job.track.source == SubtitleSource.AUTO_YOUTUBE
    assert final_job.track.verification_status == SubtitleVerificationStatus.UNVERIFIED
    assert final_job.track.language == "vi"
    assert final_job.track.cue_count == 1
    mock_s3.upload_file.assert_awaited_once()


@pytest.mark.asyncio
async def test_start_subtitle_generation_blocks_ssrf_url() -> None:
    mock_s3 = MagicMock()
    mock_s3.extract_object_key_from_url.return_value = None
    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_course())

    uc = SubtitleUseCase(
        repo_factory=lambda _: mock_repo, job_store=_InMemoryJobStore()
    )
    user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")

    with (
        patch(
            "src.modules.catalog.application.subtitle_usecase.async_session_scope"
        ) as mock_scope,
        patch(
            "src.modules.catalog.application.subtitle_usecase.get_s3_storage_service",
            return_value=mock_s3,
        ),
    ):
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = AsyncMock()
        mock_scope.return_value = mock_ctx

        with pytest.raises(ValueError, match="Chỉ hỗ trợ tự động tạo phụ đề"):
            await uc.start_subtitle_generation(
                course_id="course-1",
                video_url="http://169.254.169.254/latest/meta-data/video.mp4",
                language="vi",
                lesson_title="Bài 1",
                is_default=True,
                current_user=user,
            )


@pytest.mark.asyncio
async def test_save_verified_subtitle_cues_marks_verified_and_increments_version() -> (
    None
):
    mock_s3 = MagicMock()
    mock_s3.ensure_bucket_exists = AsyncMock()
    mock_s3.upload_file = AsyncMock()
    mock_s3.build_public_url.return_value = (
        "http://localhost:9000/coursera-assets/public/subtitles/course-1/v2.vtt"
    )
    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_course())

    uc = SubtitleUseCase(
        repo_factory=lambda _: mock_repo, job_store=_InMemoryJobStore()
    )
    user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")

    with (
        patch(
            "src.modules.catalog.application.subtitle_usecase.async_session_scope"
        ) as mock_scope,
        patch(
            "src.modules.catalog.application.subtitle_usecase.get_s3_storage_service",
            return_value=mock_s3,
        ),
    ):
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = AsyncMock()
        mock_scope.return_value = mock_ctx

        track = await uc.save_verified_subtitle_cues(
            course_id="course-1",
            language="vi",
            label="Tiếng Việt",
            source=SubtitleSource.AUTO_ASR,
            is_default=True,
            is_visible=True,
            current_content_version=1,
            source_version=None,
            cues=[
                TranscriptSegment(0.0, 3.0, "Xin chào đến với Docker."),
                TranscriptSegment(3.0, 6.0, "Cùng tìm hiểu container."),
            ],
            current_user=user,
        )

    assert track.verification_status == SubtitleVerificationStatus.VERIFIED
    assert track.content_version == 2
    assert track.verified_by == "inst-1"
    assert track.cue_count == 2
    assert track.is_visible is True
    assert Path(track.vtt_url).suffix == ".vtt"


@pytest.mark.asyncio
async def test_start_subtitle_translation_blocks_private_s3_key() -> None:
    mock_s3 = MagicMock()
    mock_s3.extract_object_key_from_url.return_value = "private/submissions/secret.txt"
    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_course())

    uc = SubtitleUseCase(
        repo_factory=lambda _: mock_repo, job_store=_InMemoryJobStore()
    )
    user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")

    with (
        patch(
            "src.modules.catalog.application.subtitle_usecase.async_session_scope"
        ) as mock_scope,
        patch(
            "src.modules.catalog.application.subtitle_usecase.get_s3_storage_service",
            return_value=mock_s3,
        ),
    ):
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = AsyncMock()
        mock_scope.return_value = mock_ctx

        with pytest.raises(ValueError, match="thư mục phụ đề hợp lệ"):
            await uc.start_subtitle_translation(
                course_id="course-1",
                source_vtt_url="/coursera-assets/private/submissions/secret.txt",
                source_language="vi",
                target_language="en",
                lesson_title="Bài 1",
                source_version=1,
                current_user=user,
            )


@pytest.mark.asyncio
async def test_start_subtitle_generation_blocks_non_video_s3_key() -> None:
    mock_s3 = MagicMock()
    mock_s3.extract_object_key_from_url.return_value = "private/certificates/cert.pdf"
    mock_repo = MagicMock()
    mock_repo.get_course_detail = AsyncMock(return_value=_make_course())

    uc = SubtitleUseCase(
        repo_factory=lambda _: mock_repo, job_store=_InMemoryJobStore()
    )
    user = CurrentUser(id="inst-1", email="inst@test.com", role="INSTRUCTOR")

    with (
        patch(
            "src.modules.catalog.application.subtitle_usecase.async_session_scope"
        ) as mock_scope,
        patch(
            "src.modules.catalog.application.subtitle_usecase.get_s3_storage_service",
            return_value=mock_s3,
        ),
    ):
        mock_ctx = AsyncMock()
        mock_ctx.__aenter__.return_value = AsyncMock()
        mock_scope.return_value = mock_ctx

        with pytest.raises(ValueError, match="thư mục video hợp lệ"):
            await uc.start_subtitle_generation(
                course_id="course-1",
                video_url="/coursera-assets/private/certificates/cert.pdf",
                language="vi",
                lesson_title="Bài 1",
                is_default=True,
                current_user=user,
            )
