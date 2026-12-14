import asyncio
import json
import logging
from collections.abc import AsyncIterator, Callable
from typing import Any

from uuid6 import uuid7

from src.modules.catalog.application.helpers import verify_catalog_course_ownership
from src.modules.catalog.domain import (
    CourseStatus,
    DocumentConversionResult,
    DocumentConverterPort,
    ICatalogRepository,
    ItemType,
    LearningItem,
    LearningItemRevision,
    Lesson,
    SubtitleTrack,
    SubtitleVerificationStatus,
)
from src.modules.catalog.domain.constants import (
    ALLOWED_MEDIA_UPLOAD_FOLDERS,
    DOC_CONVERSION_TIMEOUT_SECONDS,
    MAX_MEDIA_UPLOAD_BYTES,
    MEDIA_MULTIPART_CHUNK_BYTES,
)
from src.modules.catalog.domain.subtitle_generator import convert_srt_to_webvtt
from src.modules.catalog.infrastructure.document_converter import DocumentConverter
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.shared.auth import CurrentUser
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.s3_storage import get_s3_storage_service
from src.shared.permissions import (
    CoursePermission,
)

logger = logging.getLogger(__name__)

_ITEM_TYPE_INT_MAP: dict[int, ItemType] = {
    0: ItemType.UNSPECIFIED,
    1: ItemType.VIDEO,
    2: ItemType.READING,
    3: ItemType.PRACTICE_QUIZ,
    4: ItemType.GRADED_QUIZ,
    5: ItemType.AUTO_GRADED_LAB,
    6: ItemType.PEER_REVIEW,
}


def _normalize_item_type(raw: int | ItemType | str) -> ItemType:
    if isinstance(raw, ItemType):
        return raw
    if isinstance(raw, int):
        return _ITEM_TYPE_INT_MAP.get(raw, ItemType.UNSPECIFIED)
    try:
        return ItemType(str(raw).upper())
    except ValueError:
        return ItemType.UNSPECIFIED


def _normalize_json_field(raw: Any) -> Any:
    if raw is None or raw == "":
        return ""
    if isinstance(raw, str):
        stripped = raw.strip()
        if not stripped:
            return ""
        try:
            return json.loads(stripped)
        except json.JSONDecodeError:
            return stripped
    return raw


def _serialize_in_video_quizzes(quizzes: list | None) -> list[dict[str, Any]]:
    if not quizzes:
        return []
    result: list[dict[str, Any]] = []
    for q in quizzes:
        if isinstance(q, dict):
            result.append(
                {
                    "timestamp_seconds": int(q.get("timestamp_seconds", 0)),
                    "question": str(q.get("question", "")),
                    "options": list(q.get("options", [])),
                    "correct_option_index": int(q.get("correct_option_index", 0)),
                    "explanation": str(q.get("explanation", "")),
                }
            )
        else:
            result.append(
                {
                    "timestamp_seconds": int(getattr(q, "timestamp_seconds", 0)),
                    "question": str(getattr(q, "question", "")),
                    "options": list(getattr(q, "options", [])),
                    "correct_option_index": int(getattr(q, "correct_option_index", 0)),
                    "explanation": str(getattr(q, "explanation", "")),
                }
            )
    return result


class CurriculumUseCase:
    """Application Use Case for WeekModule, Lesson, LearningItem management, and Media storage."""

    def __init__(
        self,
        repo_factory: Callable[[Any], ICatalogRepository] | None = None,
        document_converter: DocumentConverterPort | None = None,
    ) -> None:
        self.repo_factory = repo_factory or (
            lambda session: SQLAlchemyCatalogRepository(session)
        )
        self.document_converter: DocumentConverterPort = (
            document_converter or DocumentConverter()
        )

    async def _verify_ownership(
        self,
        repo: ICatalogRepository,
        course_id: str,
        user: CurrentUser | None,
        action_name: str = "quản lý khóa học",
        allow_read_only_pending: bool = False,
        required_permission: CoursePermission
        | None = CoursePermission.MANAGE_CURRICULUM,
        disallow_published_mutation: bool = False,
    ):
        return await verify_catalog_course_ownership(
            repo=repo,
            course_id=course_id,
            user=user,
            action_name=action_name,
            allow_read_only_pending=allow_read_only_pending,
            required_permission=required_permission,
            disallow_published_mutation=disallow_published_mutation,
        )

    # -------------------------------------------------------------------------
    # Week Modules
    # -------------------------------------------------------------------------

    async def create_week_module(
        self,
        course_id: str,
        title: str,
        summary: str,
        current_user: CurrentUser | None = None,
    ):
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "tạo tuần học",
                disallow_published_mutation=True,
            )
            return await repo.create_week_module(
                course_id=course_id,
                title=title,
                summary=summary,
            )

    async def update_week_module(
        self,
        module_id: str,
        course_id: str,
        title: str,
        summary: str,
        current_user: CurrentUser | None = None,
    ):
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "chỉnh sửa tuần học",
                disallow_published_mutation=True,
            )
            return await repo.update_week_module(
                module_id=module_id,
                course_id=course_id,
                title=title,
                summary=summary,
            )

    async def delete_week_module(
        self, module_id: str, course_id: str, current_user: CurrentUser | None = None
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "xóa tuần học",
                disallow_published_mutation=True,
            )
            return await repo.delete_week_module(
                module_id=module_id, course_id=course_id
            )

    async def reorder_week_modules(
        self,
        course_id: str,
        ordered_week_module_ids: list[str],
        current_user: CurrentUser | None = None,
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "sắp xếp tuần học",
                disallow_published_mutation=True,
            )
            return await repo.reorder_week_modules(
                course_id=course_id, ordered_week_module_ids=ordered_week_module_ids
            )

    # -------------------------------------------------------------------------
    # Lessons
    # -------------------------------------------------------------------------

    async def create_lesson(
        self,
        course_id: str,
        week_module_id: str,
        title: str,
        estimated_minutes: int,
        current_user: CurrentUser | None = None,
    ):
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "tạo bài học",
                disallow_published_mutation=True,
            )
            return await repo.create_lesson(
                course_id=course_id,
                week_module_id=week_module_id,
                title=title,
                estimated_minutes=estimated_minutes,
            )

    async def get_lesson_detail(self, course_id: str, lesson_id: str) -> Lesson | None:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            return await repo.get_lesson_detail(course_id, lesson_id)

    async def update_lesson(
        self,
        lesson_id: str,
        course_id: str,
        week_module_id: str,
        title: str,
        estimated_minutes: int,
        current_user: CurrentUser | None = None,
    ):
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "chỉnh sửa bài học",
                disallow_published_mutation=True,
            )
            return await repo.update_lesson(
                lesson_id=lesson_id,
                course_id=course_id,
                week_module_id=week_module_id,
                title=title,
                estimated_minutes=estimated_minutes,
            )

    async def delete_lesson(
        self, lesson_id: str, course_id: str, current_user: CurrentUser | None = None
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "xóa bài học",
                disallow_published_mutation=True,
            )
            return await repo.delete_lesson(lesson_id=lesson_id, course_id=course_id)

    async def reorder_lessons(
        self,
        course_id: str,
        week_module_id: str,
        ordered_lesson_ids: list[str],
        current_user: CurrentUser | None = None,
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "sắp xếp bài học",
                disallow_published_mutation=True,
            )
            return await repo.reorder_lessons(
                course_id=course_id,
                week_module_id=week_module_id,
                ordered_lesson_ids=ordered_lesson_ids,
            )

    # -------------------------------------------------------------------------
    # Learning Items
    # -------------------------------------------------------------------------

    async def create_learning_item(
        self,
        course_id: str,
        lesson_id: str,
        title: str,
        item_type: int | ItemType | str = ItemType.UNSPECIFIED,
        estimated_minutes: int = 10,
        video_url: str = "",
        reading_markdown: str = "",
        subtitle_tracks: list[SubtitleTrack] | None = None,
        in_video_quizzes: list | None = None,
        starter_code: str = "",
        test_cases_json: str = "",
        language: str = "",
        rubric_criteria_json: str = "",
        quiz_matrix_id: str = "",
        essay_grading_mode: str = "PEER_REVIEW",
        required_peer_reviews: int = 3,
        cold_start_hours: int = 48,
        essay_max_attempts: int = 3,
        current_user: CurrentUser | None = None,
    ):
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "tạo học liệu",
                disallow_published_mutation=True,
            )
            item = await repo.create_learning_item(
                course_id=course_id,
                lesson_id=lesson_id,
                title=title,
                item_type=item_type,
                estimated_minutes=estimated_minutes,
                video_url=video_url,
                reading_markdown=reading_markdown,
                subtitle_tracks=subtitle_tracks,
                in_video_quizzes=in_video_quizzes,
                starter_code=starter_code,
                test_cases_json=test_cases_json,
                language=language,
                rubric_criteria_json=rubric_criteria_json,
                quiz_matrix_id=quiz_matrix_id,
                essay_grading_mode=essay_grading_mode,
                required_peer_reviews=required_peer_reviews,
                cold_start_hours=cold_start_hours,
                essay_max_attempts=essay_max_attempts,
            )
            logger.info(
                "Created learning item %s in course %s",
                item.id if hasattr(item, "id") else title,
                course_id,
            )
            return item

    async def update_learning_item(
        self,
        item_id: str,
        course_id: str,
        lesson_id: str,
        title: str,
        item_type: int,
        estimated_minutes: int,
        video_url: str,
        reading_markdown: str,
        subtitle_tracks: list[SubtitleTrack] | None = None,
        in_video_quizzes: list | None = None,
        starter_code: str = "",
        test_cases_json: str = "",
        language: str = "",
        rubric_criteria_json: str = "",
        quiz_matrix_id: str = "",
        essay_grading_mode: str | None = None,
        required_peer_reviews: int | None = None,
        cold_start_hours: int | None = None,
        essay_max_attempts: int | None = None,
        current_user: CurrentUser | None = None,
    ) -> tuple[LearningItem | None, LearningItemRevision | None]:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            course = await self._verify_ownership(
                repo, course_id, current_user, "chỉnh sửa học liệu"
            )

            if course.status == CourseStatus.PUBLISHED:
                existing_item = await repo.get_learning_item_by_id(item_id, course.id)
                if not existing_item:
                    raise ValueError("Không tìm thấy học liệu trong khóa học.")

                incoming_type = _normalize_item_type(item_type)
                grading_locked_changed = (
                    incoming_type != ItemType.UNSPECIFIED
                    and incoming_type != existing_item.type
                )
                if not grading_locked_changed:
                    if existing_item.type in (
                        ItemType.PRACTICE_QUIZ,
                        ItemType.GRADED_QUIZ,
                    ):
                        grading_locked_changed = (quiz_matrix_id or "").strip() != (
                            existing_item.quiz_matrix_id or ""
                        ).strip()
                    elif existing_item.type == ItemType.AUTO_GRADED_LAB:
                        grading_locked_changed = (
                            (language or "").strip()
                            != (existing_item.language or "").strip()
                        ) or (
                            _normalize_json_field(test_cases_json)
                            != _normalize_json_field(existing_item.test_cases_json)
                        )
                    elif existing_item.type == ItemType.PEER_REVIEW:
                        grading_locked_changed = (
                            (
                                _normalize_json_field(rubric_criteria_json)
                                != _normalize_json_field(
                                    existing_item.rubric_criteria_json
                                )
                            )
                            or (
                                essay_grading_mode is not None
                                and essay_grading_mode
                                != existing_item.essay_grading_mode
                            )
                            or (
                                required_peer_reviews is not None
                                and required_peer_reviews
                                != existing_item.required_peer_reviews
                            )
                            or (
                                cold_start_hours is not None
                                and cold_start_hours != existing_item.cold_start_hours
                            )
                            or (
                                essay_max_attempts is not None
                                and essay_max_attempts
                                != existing_item.essay_max_attempts
                            )
                        )
                if grading_locked_changed:
                    raise PermissionError(
                        "Không thể thay đổi loại học liệu hoặc cấu hình chấm điểm khi khóa học đã được xuất bản (PUBLISHED)."
                    )

                final_tracks = (
                    subtitle_tracks
                    if subtitle_tracks is not None
                    else existing_item.subtitle_tracks
                )
                if existing_item.type == ItemType.VIDEO:
                    default_track = next(
                        (t for t in final_tracks if t.is_default),
                        final_tracks[0] if final_tracks else None,
                    )
                    if not default_track or not (default_track.vtt_url or "").strip():
                        raise ValueError(
                            "Bài video đã xuất bản phải có tệp phụ đề VTT hợp lệ."
                        )
                    if (
                        default_track.verification_status
                        != SubtitleVerificationStatus.VERIFIED
                    ):
                        raise ValueError(
                            f"Phụ đề gốc ({default_track.label}) của bài video đã xuất bản phải được xác nhận kiểm duyệt."
                        )

                def _serialize_tracks(
                    tracks: list[SubtitleTrack],
                ) -> list[dict[str, Any]]:
                    return [
                        {
                            "id": t.id,
                            "language": t.language,
                            "label": t.label,
                            "vtt_url": t.vtt_url,
                            "source": t.source.value,
                            "verification_status": t.verification_status.value,
                            "is_default": t.is_default,
                            "is_visible": t.is_visible,
                            "cue_count": t.cue_count,
                            "content_version": t.content_version,
                            "source_version": t.source_version,
                            "verified_by": t.verified_by,
                            "verified_at": t.verified_at,
                        }
                        for t in tracks
                    ]

                proposed_quizzes = (
                    _serialize_in_video_quizzes(in_video_quizzes)
                    if in_video_quizzes is not None
                    else _serialize_in_video_quizzes(existing_item.in_video_quizzes)
                )
                proposed_payload = {
                    "title": title,
                    "estimated_minutes": estimated_minutes,
                    "video_url": video_url,
                    "subtitle_tracks": _serialize_tracks(final_tracks),
                    "reading_markdown": reading_markdown,
                    "starter_code": starter_code,
                    "in_video_quizzes": proposed_quizzes,
                }
                previous_snapshot = {
                    "title": existing_item.title,
                    "estimated_minutes": existing_item.estimated_minutes,
                    "video_url": existing_item.video_url,
                    "subtitle_tracks": _serialize_tracks(existing_item.subtitle_tracks),
                    "reading_markdown": existing_item.reading_markdown,
                    "starter_code": existing_item.starter_code,
                    "in_video_quizzes": _serialize_in_video_quizzes(
                        existing_item.in_video_quizzes
                    ),
                }
                revision = await repo.upsert_pending_item_revision(
                    course_id=course.id,
                    lesson_id=lesson_id,
                    item_id=existing_item.id,
                    organization_id=course.organization_id,
                    proposed_payload=proposed_payload,
                    previous_snapshot=previous_snapshot,
                    submitted_by=current_user.id if current_user else "",
                )
                return existing_item, revision

            updated_item = await repo.update_learning_item(
                item_id=item_id,
                course_id=course_id,
                lesson_id=lesson_id,
                title=title,
                item_type=item_type,
                estimated_minutes=estimated_minutes,
                video_url=video_url,
                reading_markdown=reading_markdown,
                subtitle_tracks=subtitle_tracks,
                in_video_quizzes=in_video_quizzes,
                starter_code=starter_code,
                test_cases_json=test_cases_json,
                language=language,
                rubric_criteria_json=rubric_criteria_json,
                quiz_matrix_id=quiz_matrix_id,
                essay_grading_mode=essay_grading_mode,
                required_peer_reviews=required_peer_reviews,
                cold_start_hours=cold_start_hours,
                essay_max_attempts=essay_max_attempts,
            )
            return updated_item, None

    async def delete_learning_item(
        self, item_id: str, course_id: str, current_user: CurrentUser | None = None
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "xóa học liệu",
                disallow_published_mutation=True,
            )
            return await repo.delete_learning_item(item_id=item_id, course_id=course_id)

    async def reorder_learning_items(
        self,
        course_id: str,
        lesson_id: str,
        ordered_item_ids: list[str],
        current_user: CurrentUser | None = None,
    ) -> bool:
        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "sắp xếp học liệu",
                disallow_published_mutation=True,
            )
            return await repo.reorder_learning_items(
                course_id=course_id,
                lesson_id=lesson_id,
                ordered_item_ids=ordered_item_ids,
            )

    # -------------------------------------------------------------------------
    # Media & Storage
    # -------------------------------------------------------------------------

    async def generate_upload_url(
        self, filename: str, content_type: str, folder: str = "videos"
    ) -> tuple[str, str, str]:
        """Generate presigned upload URL and public file access URL for MinIO/S3."""

        s3 = get_s3_storage_service()
        await s3.ensure_bucket_exists()
        ext = filename.split(".")[-1] if "." in filename else "bin"
        safe_folder = folder.strip("/") if folder else "videos"
        object_key = f"{safe_folder}/{uuid7().hex}.{ext}"

        upload_url = await s3.generate_presigned_upload_url(
            object_key, content_type=content_type or "application/octet-stream"
        )
        file_url = s3.build_asset_url(object_key)
        return upload_url, file_url, object_key

    async def upload_media_file(
        self,
        filename: str,
        content_type: str,
        file_bytes: bytes,
        folder: str = "videos",
    ) -> tuple[str, str]:
        """Upload raw file bytes directly to MinIO/S3 storage."""
        if len(file_bytes) > MAX_MEDIA_UPLOAD_BYTES:
            max_mb = MAX_MEDIA_UPLOAD_BYTES // (1024 * 1024)
            raise ValueError(
                f"Dung lượng tệp vượt quá giới hạn cho phép (tối đa {max_mb}MB)."
            )

        s3 = get_s3_storage_service()
        await s3.ensure_bucket_exists()
        ext = filename.split(".")[-1].lower() if "." in filename else "bin"
        safe_folder = folder.strip("/") if folder else "videos"

        # Auto-convert uploaded .srt subtitles to canonical WebVTT (.vtt)
        upload_bytes = file_bytes
        upload_content_type = content_type or "application/octet-stream"
        if safe_folder == "subtitles":
            safe_folder = "public/subtitles"
            if ext == "srt":
                vtt_text = convert_srt_to_webvtt(
                    file_bytes.decode("utf-8", errors="replace")
                )
                upload_bytes = vtt_text.encode("utf-8")
                ext = "vtt"
                upload_content_type = "text/vtt; charset=utf-8"
            elif ext == "vtt":
                upload_content_type = "text/vtt; charset=utf-8"

        object_key = f"{safe_folder}/{uuid7().hex}.{ext}"

        await s3.upload_file(
            file_bytes=upload_bytes,
            object_key=object_key,
            content_type=upload_content_type,
        )
        file_url = s3.build_asset_url(object_key)
        return file_url, object_key

    async def upload_media_stream(
        self,
        filename: str,
        content_type: str,
        chunk_iterator: AsyncIterator[bytes],
        folder: str = "videos",
    ) -> tuple[str, str]:
        """Stream media bytes directly to MinIO/S3 via S3 Multipart Upload (bounded RAM)."""
        safe_folder = (folder or "videos").strip("/")
        if safe_folder not in ALLOWED_MEDIA_UPLOAD_FOLDERS:
            raise ValueError(f"Thư mục lưu trữ không hợp lệ: '{safe_folder}'.")

        s3 = get_s3_storage_service()
        await s3.ensure_bucket_exists()
        ext = filename.split(".")[-1].lower() if "." in filename else "bin"
        if not ext.isalnum() or len(ext) > 16:
            ext = "bin"

        target_folder = (
            "public/subtitles" if safe_folder == "subtitles" else safe_folder
        )
        object_key = f"{target_folder}/{uuid7().hex}.{ext}"
        upload_content_type = content_type or "application/octet-stream"

        await s3.upload_stream(
            chunk_iterator=chunk_iterator,
            object_key=object_key,
            content_type=upload_content_type,
            max_bytes=MAX_MEDIA_UPLOAD_BYTES,
            part_size=MEDIA_MULTIPART_CHUNK_BYTES,
        )
        file_url = s3.build_asset_url(object_key)
        return file_url, object_key

    async def import_document_to_markdown(
        self,
        course_id: str,
        filename: str,
        file_bytes: bytes,
        current_user: CurrentUser | None = None,
    ) -> DocumentConversionResult:
        """Authorize course ownership and convert a DOCX or digital PDF into Markdown."""
        if not course_id or not course_id.strip():
            raise ValueError(
                "Thiếu mã khóa học (course_id) để kiểm tra quyền truy cập."
            )

        async with async_session_scope() as session:
            repo = self.repo_factory(session)
            await self._verify_ownership(
                repo,
                course_id,
                current_user,
                "nhập tài liệu văn bản vào bài học",
            )

        converter: DocumentConverterPort = (
            getattr(self, "document_converter", None) or DocumentConverter()
        )
        try:
            return await asyncio.wait_for(
                asyncio.to_thread(converter.convert, filename, file_bytes),
                timeout=DOC_CONVERSION_TIMEOUT_SECONDS,
            )
        except TimeoutError as exc:
            logger.warning(
                "Document conversion timed out after %.1fs for '%s'",
                DOC_CONVERSION_TIMEOUT_SECONDS,
                filename,
            )
            raise TimeoutError(
                "Quá thời gian xử lý tài liệu. Vui lòng thử lại với tệp gọn hơn."
            ) from exc
