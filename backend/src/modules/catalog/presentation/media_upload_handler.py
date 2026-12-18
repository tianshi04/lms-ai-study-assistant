import logging

from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from src.modules.catalog.application import CatalogUseCase
from src.modules.catalog.domain.constants import MAX_MEDIA_UPLOAD_BYTES
from src.shared.auth import CurrentUser, decode_token
from src.shared.infrastructure.auth import (
    BearerTokenResolver,
    CookieTokenResolver,
    TokenResolverChain,
)
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.s3_storage import PayloadTooLargeError
from src.shared.permissions import has_studio_teaching_permission

logger = logging.getLogger(__name__)

_TOKEN_RESOLVER = TokenResolverChain([BearerTokenResolver(), CookieTokenResolver()])


async def _authenticate_instructor(
    request: Request,
) -> tuple[CurrentUser | None, Response | None]:
    """Authenticate JWT from Authorization header or HttpOnly cookie and enforce Studio teaching role."""
    token = _TOKEN_RESOLVER.resolve(dict(request.headers))
    if not token:
        return None, JSONResponse(
            {"detail": "Yêu cầu đăng nhập để tải tệp lên."},
            status_code=401,
        )

    payload = decode_token(token)
    if not payload or payload.get("type") != "access" or not payload.get("sub"):
        return None, JSONResponse(
            {"detail": "Token xác thực không hợp lệ hoặc đã hết hạn."},
            status_code=401,
        )

    user = CurrentUser(
        id=str(payload.get("sub", "")),
        email=str(payload.get("email", "")),
        full_name=str(payload.get("full_name", "")),
        role=str(payload.get("role", "")),
    )
    if not user.is_instructor and not user.is_admin:
        async with async_session_scope() as session:
            can_upload = await has_studio_teaching_permission(session, user)
        if not can_upload:
            return None, JSONResponse(
                {
                    "detail": "Chỉ tài khoản Giảng viên, Trợ giảng hoặc nhân sự Tổ chức đối tác mới có quyền tải lên học liệu."
                },
                status_code=403,
            )
    return user, None


def make_media_upload_endpoint(use_case: CatalogUseCase):
    """Build Starlette streaming HTTP endpoint (POST /api/v1/media/upload) backed by S3 Multipart Upload."""

    async def upload_media_stream_endpoint(request: Request) -> Response:
        _, auth_error = await _authenticate_instructor(request)
        if auth_error is not None:
            return auth_error

        # Fast-reject declared Content-Length before reading a single byte
        raw_content_length = request.headers.get("content-length")
        if raw_content_length:
            try:
                declared_size = int(raw_content_length)
            except ValueError:
                return JSONResponse(
                    {"detail": "Header Content-Length không hợp lệ."},
                    status_code=400,
                )
            if declared_size > MAX_MEDIA_UPLOAD_BYTES:
                max_mb = MAX_MEDIA_UPLOAD_BYTES // (1024 * 1024)
                return JSONResponse(
                    {
                        "detail": f"Dung lượng tệp vượt quá giới hạn cho phép (tối đa {max_mb}MB)."
                    },
                    status_code=413,
                )

        filename = (request.query_params.get("filename") or "upload.bin").strip()
        folder = (request.query_params.get("folder") or "videos").strip()
        content_type = (
            (request.headers.get("content-type") or "application/octet-stream")
            .split(";", 1)[0]
            .strip()
        )

        try:
            file_url, object_key = await use_case.upload_media_stream(
                filename=filename,
                content_type=content_type,
                chunk_iterator=request.stream(),
                folder=folder,
            )
        except PayloadTooLargeError as exc:
            return JSONResponse({"detail": str(exc)}, status_code=413)
        except ValueError as exc:
            return JSONResponse({"detail": str(exc)}, status_code=400)
        except Exception:
            logger.exception("Streaming media upload failed for '%s'", filename)
            return JSONResponse(
                {"detail": "Tải tệp lên hệ thống lưu trữ thất bại."},
                status_code=500,
            )

        return JSONResponse(
            {"file_url": file_url, "object_key": object_key},
            status_code=200,
        )

    return upload_media_stream_endpoint
