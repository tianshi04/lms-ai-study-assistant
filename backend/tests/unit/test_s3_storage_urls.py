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


@pytest.mark.asyncio
async def test_upload_media_file_rejects_oversized_payload(monkeypatch):
    from src.modules.catalog.application import curriculum_usecase as uc_module

    monkeypatch.setattr(uc_module, "MAX_MEDIA_UPLOAD_BYTES", 1024)
    usecase = CurriculumUseCase(repo_factory=MagicMock())

    with pytest.raises(ValueError, match="vượt quá giới hạn"):
        await usecase.upload_media_file(
            filename="huge.mp4",
            content_type="video/mp4",
            file_bytes=b"x" * 1025,
            folder="videos",
        )


def test_catalog_app_read_max_bytes_is_safe_bounded_ceiling():
    from src.main import catalog_app
    from src.modules.catalog.domain.constants import (
        CATALOG_RPC_READ_MAX_BYTES,
        MAX_DOC_IMPORT_BYTES,
    )

    assert CATALOG_RPC_READ_MAX_BYTES >= MAX_DOC_IMPORT_BYTES
    assert CATALOG_RPC_READ_MAX_BYTES == 20 * 1024 * 1024
    assert catalog_app._read_max_bytes == CATALOG_RPC_READ_MAX_BYTES


@pytest.mark.asyncio
async def test_upload_stream_uses_single_put_for_small_payload():
    s3 = _make_s3_service()
    mock_client = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_client
    s3.get_client = MagicMock(return_value=mock_ctx)

    async def chunks():
        yield b"hello "
        yield b"world"

    key, size = await s3.upload_stream(
        chunk_iterator=chunks(),
        object_key="videos/small.mp4",
        content_type="video/mp4",
        max_bytes=1024,
    )

    assert key == "videos/small.mp4"
    assert size == 11
    mock_client.put_object.assert_awaited_once()
    mock_client.create_multipart_upload.assert_not_called()


@pytest.mark.asyncio
async def test_upload_stream_uses_multipart_and_aborts_on_size_limit():
    from src.shared.infrastructure.s3_storage import PayloadTooLargeError

    s3 = _make_s3_service()
    mock_client = AsyncMock()
    mock_client.create_multipart_upload.return_value = {"UploadId": "up-123"}
    mock_client.upload_part.return_value = {"ETag": '"etag-1"'}
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_client
    s3.get_client = MagicMock(return_value=mock_ctx)

    five_mb = 5 * 1024 * 1024

    async def oversized_chunks():
        yield b"a" * five_mb
        yield b"b" * 1024

    with pytest.raises(PayloadTooLargeError):
        await s3.upload_stream(
            chunk_iterator=oversized_chunks(),
            object_key="videos/too-big.mp4",
            content_type="video/mp4",
            max_bytes=five_mb,
            part_size=five_mb,
        )

    mock_client.create_multipart_upload.assert_awaited_once()
    mock_client.upload_part.assert_awaited_once()
    mock_client.abort_multipart_upload.assert_awaited_once_with(
        Bucket="coursera-assets",
        Key="videos/too-big.mp4",
        UploadId="up-123",
    )
    mock_client.complete_multipart_upload.assert_not_called()


@pytest.mark.asyncio
async def test_media_upload_endpoint_auth_and_streaming_flow():
    from contextlib import asynccontextmanager
    from unittest.mock import patch

    from starlette.applications import Starlette
    from starlette.routing import Route
    from starlette.testclient import TestClient

    from src.modules.catalog.presentation.media_upload_handler import (
        make_media_upload_endpoint,
    )
    from src.shared.auth import create_access_token

    @asynccontextmanager
    async def fake_session_scope():
        yield AsyncMock()

    mock_usecase = MagicMock()
    mock_usecase.upload_media_stream = AsyncMock(
        return_value=("/coursera-assets/videos/abc.mp4", "videos/abc.mp4")
    )
    app = Starlette(
        routes=[
            Route(
                "/api/v1/media/upload",
                endpoint=make_media_upload_endpoint(mock_usecase),
                methods=["POST"],
            )
        ]
    )
    client = TestClient(app)

    # 1. Unauthenticated -> 401
    resp = client.post("/api/v1/media/upload?filename=test.mp4", content=b"abc")
    assert resp.status_code == 401

    # 2. Plain Learner (no studio teaching permission) -> 403 without hitting real DB
    learner_token = create_access_token(
        user_id="u1", email="l@x.com", full_name="L", role="USER_ROLE_LEARNER"
    )
    with (
        patch(
            "src.modules.catalog.presentation.media_upload_handler.async_session_scope",
            fake_session_scope,
        ),
        patch(
            "src.modules.catalog.presentation.media_upload_handler.has_studio_teaching_permission",
            new=AsyncMock(return_value=False),
        ) as mock_has_perm,
    ):
        resp = client.post(
            "/api/v1/media/upload?filename=test.mp4",
            headers={"Authorization": f"Bearer {learner_token}"},
            content=b"abc",
        )
        assert resp.status_code == 403
        mock_has_perm.assert_awaited_once()

    # 3. Partner Org Instructor (global LEARNER with studio teaching permission) -> 200
    partner_inst_token = create_access_token(
        user_id="u_partner_inst",
        email="partner@uit.edu.vn",
        full_name="Partner Instructor",
        role="USER_ROLE_LEARNER",
    )
    with (
        patch(
            "src.modules.catalog.presentation.media_upload_handler.async_session_scope",
            fake_session_scope,
        ),
        patch(
            "src.modules.catalog.presentation.media_upload_handler.has_studio_teaching_permission",
            new=AsyncMock(return_value=True),
        ) as mock_has_perm_ok,
    ):
        resp = client.post(
            "/api/v1/media/upload?filename=partner_lecture.mp4&folder=videos",
            headers={
                "Authorization": f"Bearer {partner_inst_token}",
                "Content-Type": "video/mp4",
            },
            content=b"partner-video-stream",
        )
        assert resp.status_code == 200
        assert resp.json() == {
            "file_url": "/coursera-assets/videos/abc.mp4",
            "object_key": "videos/abc.mp4",
        }
        mock_has_perm_ok.assert_awaited_once()

    # 4. Global Instructor -> 200 (fast path without DB check)
    inst_token = create_access_token(
        user_id="u2", email="i@x.com", full_name="I", role="USER_ROLE_INSTRUCTOR"
    )
    with patch(
        "src.modules.catalog.presentation.media_upload_handler.has_studio_teaching_permission",
        new=AsyncMock(return_value=False),
    ) as mock_has_perm_unused:
        resp = client.post(
            "/api/v1/media/upload?filename=lecture.mp4&folder=videos",
            headers={
                "Authorization": f"Bearer {inst_token}",
                "Content-Type": "video/mp4",
            },
            content=b"fake-video-stream",
        )
        assert resp.status_code == 200
        assert resp.json() == {
            "file_url": "/coursera-assets/videos/abc.mp4",
            "object_key": "videos/abc.mp4",
        }
        mock_has_perm_unused.assert_not_awaited()
    assert mock_usecase.upload_media_stream.await_count == 2
