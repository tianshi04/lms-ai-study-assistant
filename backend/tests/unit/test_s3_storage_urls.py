"""Unit tests for S3StorageService asset URL building and object key extraction."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.application.curriculum_usecase import CurriculumUseCase
from src.shared.infrastructure.s3_storage import S3StorageService


def _make_s3_service() -> S3StorageService:
    s3 = S3StorageService()
    s3.endpoint_url = "http://minio:9000"
    s3.public_endpoint_url = "http://localhost:9000"
    s3.bucket_name = "coursera-assets"
    return s3


def test_build_asset_url_returns_relative_proxy_path_for_private_objects():
    s3 = _make_s3_service()

    assert (
        s3.build_asset_url("videos/abc123.mp4") == "/coursera-assets/videos/abc123.mp4"
    )
    assert (
        s3.build_asset_url("/thumbnails/cover.png")
        == "/coursera-assets/thumbnails/cover.png"
    )


def test_build_asset_url_returns_public_url_for_public_prefix():
    s3 = _make_s3_service()

    assert (
        s3.build_asset_url("public/subtitles/course-1/track_vi.vtt")
        == "http://localhost:9000/coursera-assets/public/subtitles/course-1/track_vi.vtt"
    )


def test_extract_object_key_from_url_supports_relative_and_absolute_urls():
    s3 = _make_s3_service()

    assert (
        s3.extract_object_key_from_url("/coursera-assets/videos/abc123.mp4")
        == "videos/abc123.mp4"
    )
    assert (
        s3.extract_object_key_from_url("/coursera-assets/videos/abc123.mp4?download=1")
        == "videos/abc123.mp4"
    )
    assert (
        s3.extract_object_key_from_url(
            "http://localhost:9000/coursera-assets/public/subtitles/a.vtt"
        )
        == "public/subtitles/a.vtt"
    )
    assert (
        s3.extract_object_key_from_url(
            "http://minio:9000/coursera-assets/videos/abc123.mp4"
        )
        == "videos/abc123.mp4"
    )


def test_extract_object_key_from_url_rejects_external_and_traversal_urls():
    s3 = _make_s3_service()

    assert (
        s3.extract_object_key_from_url("https://evil.example/coursera-assets/a.mp4")
        is None
    )
    assert s3.extract_object_key_from_url("/coursera-assets/../../etc/passwd") is None
    assert s3.extract_object_key_from_url("/other-bucket/videos/a.mp4") is None
    assert s3.extract_object_key_from_url("") is None


@pytest.mark.asyncio
@patch("src.modules.catalog.application.curriculum_usecase.get_s3_storage_service")
async def test_generate_upload_url_returns_proxy_file_url_for_videos(mock_get_s3):
    s3 = _make_s3_service()
    s3.ensure_bucket_exists = AsyncMock()
    s3.generate_presigned_upload_url = AsyncMock(
        return_value="http://localhost:9000/coursera-assets/videos/test.mp4?X-Amz-Signature=abc"
    )
    mock_get_s3.return_value = s3

    usecase = CurriculumUseCase(repo_factory=MagicMock())
    upload_url, file_url, object_key = await usecase.generate_upload_url(
        filename="lecture.mp4",
        content_type="video/mp4",
        folder="videos",
    )

    assert upload_url.startswith("http://localhost:9000/")
    assert object_key.startswith("videos/")
    assert object_key.endswith(".mp4")
    assert file_url == f"/coursera-assets/{object_key}"


@pytest.mark.asyncio
@patch("src.modules.catalog.application.curriculum_usecase.get_s3_storage_service")
async def test_upload_media_file_returns_proxy_for_video_and_public_for_subtitles(
    mock_get_s3,
):
    s3 = _make_s3_service()
    s3.ensure_bucket_exists = AsyncMock()
    s3.upload_file = AsyncMock()
    mock_get_s3.return_value = s3

    usecase = CurriculumUseCase(repo_factory=MagicMock())

    video_url, video_key = await usecase.upload_media_file(
        filename="demo.mp4",
        content_type="video/mp4",
        file_bytes=b"fake-mp4",
        folder="videos",
    )
    assert video_key.startswith("videos/")
    assert video_url == f"/coursera-assets/{video_key}"

    sub_url, sub_key = await usecase.upload_media_file(
        filename="caption.vtt",
        content_type="text/vtt",
        file_bytes=b"WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi\n",
        folder="subtitles",
    )
    assert sub_key.startswith("public/subtitles/")
    assert sub_url == f"http://localhost:9000/coursera-assets/{sub_key}"
