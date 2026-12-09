"""Application Use Case for Question Bank document parsing, bulk import, and Excel export."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from src.modules.assessment.domain import (
    ALLOWED_QUESTION_DIFFICULTIES,
    ALLOWED_QUESTION_TYPES,
    DEFAULT_QUESTION_TOPIC,
    MAX_BULK_IMPORT_QUESTIONS,
    MAX_EXCEL_EXPORT_QUESTIONS,
    MAX_OPTIONS_PER_QUESTION,
    MIN_OPTIONS_PER_CHOICE_QUESTION,
    Question,
)
from src.modules.assessment.infrastructure.question_document_parser import (
    ParsedQuestionDocument,
    QuestionDocumentParser,
    export_questions_to_excel,
)
from src.shared.auth import CurrentUser
from src.shared.infrastructure.database import async_session_scope
from src.shared.permissions import CoursePermission

from .base_usecase import BaseAssessmentUseCase

logger = logging.getLogger(__name__)


def _validate_bulk_question_payload(index: int, raw: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalize a single question payload before persisting."""
    text = str(raw.get("text") or "").strip()
    if not text:
        raise ValueError(f"Câu hỏi #{index + 1}: Nội dung câu hỏi không được để trống.")

    question_type = str(raw.get("question_type") or "SINGLE_CHOICE").strip().upper()
    if question_type not in ALLOWED_QUESTION_TYPES:
        raise ValueError(
            f"Câu hỏi #{index + 1}: Loại câu hỏi '{question_type}' không hợp lệ."
        )

    difficulty = str(raw.get("difficulty") or "MEDIUM").strip().upper()
    if difficulty not in ALLOWED_QUESTION_DIFFICULTIES:
        raise ValueError(f"Câu hỏi #{index + 1}: Độ khó '{difficulty}' không hợp lệ.")

    topic = (
        str(raw.get("topic") or DEFAULT_QUESTION_TOPIC).strip()
        or DEFAULT_QUESTION_TOPIC
    )
    explanation = str(raw.get("explanation") or "").strip()

    raw_options = list(raw.get("options") or [])
    options_clean: list[dict[str, Any]] = []
    for opt in raw_options:
        opt_text = str(opt.get("option_text") or "").strip()
        if not opt_text:
            continue
        options_clean.append(
            {
                "option_text": opt_text,
                "is_correct": bool(opt.get("is_correct", False)),
            }
        )

    if len(options_clean) > MAX_OPTIONS_PER_QUESTION:
        raise ValueError(
            f"Câu hỏi #{index + 1}: Số lựa chọn vượt quá tối đa {MAX_OPTIONS_PER_QUESTION}."
        )

    correct_count = sum(1 for o in options_clean if o["is_correct"])
    if question_type in ("SINGLE_CHOICE", "TRUE_FALSE"):
        if len(options_clean) < MIN_OPTIONS_PER_CHOICE_QUESTION:
            raise ValueError(
                f"Câu hỏi #{index + 1}: Cần ít nhất {MIN_OPTIONS_PER_CHOICE_QUESTION} lựa chọn."
            )
        if correct_count != 1:
            raise ValueError(
                f"Câu hỏi #{index + 1}: Loại {question_type} phải có đúng 1 đáp án đúng (hiện có {correct_count})."
            )
    elif question_type == "MULTIPLE_CHOICE":
        if len(options_clean) < MIN_OPTIONS_PER_CHOICE_QUESTION:
            raise ValueError(
                f"Câu hỏi #{index + 1}: Cần ít nhất {MIN_OPTIONS_PER_CHOICE_QUESTION} lựa chọn."
            )
        if correct_count < 1:
            raise ValueError(
                f"Câu hỏi #{index + 1}: Loại MULTIPLE_CHOICE phải có ít nhất 1 đáp án đúng."
            )
    elif question_type == "FILL_IN_BLANK":
        if not options_clean:
            raise ValueError(
                f"Câu hỏi #{index + 1}: Loại FILL_IN_BLANK phải có ít nhất 1 đáp án mẫu."
            )
        # Ensure all provided sample answers are marked correct for fill-in-blank
        for opt in options_clean:
            opt["is_correct"] = True

    return {
        "text": text,
        "question_type": question_type,
        "difficulty": difficulty,
        "topic": topic,
        "explanation": explanation,
        "options_data": options_clean,
    }


class QuestionImportUseCase(BaseAssessmentUseCase):
    """Application Use Case for parsing question documents, bulk import, and template export."""

    async def _require_course_exists(self, session: Any, course_id: str) -> None:
        catalog_repo = self.catalog_repo_factory(session)
        course = await catalog_repo.get_course_detail(course_id)
        if course is None:
            raise ValueError("Không tìm thấy khóa học tương ứng.")

    async def parse_question_document(
        self,
        course_id: str,
        filename: str,
        file_bytes: bytes,
        selected_sheets: list[str] | None = None,
        current_user: CurrentUser | None = None,
    ) -> ParsedQuestionDocument:
        if not course_id or not course_id.strip():
            raise ValueError("Mã khóa học không được để trống.")

        clean_course_id = course_id.strip()
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._require_course_exists(session, clean_course_id)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=clean_course_id,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="phân tích tệp câu hỏi",
            )

        parser = QuestionDocumentParser()
        return await asyncio.to_thread(
            parser.parse,
            filename=filename,
            file_bytes=file_bytes,
            selected_sheets=selected_sheets or [],
        )

    async def bulk_add_questions_to_bank(
        self,
        bank_id: str,
        questions_payload: list[dict[str, Any]],
        current_user: CurrentUser | None = None,
    ) -> list[Question]:
        if not bank_id or not bank_id.strip():
            raise ValueError("Mã ngân hàng câu hỏi không được để trống.")
        if not questions_payload:
            raise ValueError("Danh sách câu hỏi cần nhập đang trống.")
        if len(questions_payload) > MAX_BULK_IMPORT_QUESTIONS:
            raise ValueError(
                f"Mỗi lần lưu tối đa {MAX_BULK_IMPORT_QUESTIONS} câu hỏi (hiện có {len(questions_payload)})."
            )

        validated = [
            _validate_bulk_question_payload(idx, raw)
            for idx, raw in enumerate(questions_payload)
        ]

        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            bank_course_id = await repo.get_course_id_by_bank_id(bank_id.strip())
            if not bank_course_id:
                raise ValueError("Không tìm thấy ngân hàng câu hỏi tương ứng.")

            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=bank_course_id,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="nhập hàng loạt câu hỏi vào ngân hàng",
            )

            created = await repo.bulk_add_questions_to_bank(
                bank_id=bank_id.strip(),
                questions_data=validated,
            )

        logger.info(
            "Bulk imported %d questions into bank %s by user %s",
            len(created),
            bank_id,
            current_user.id if current_user else "system",
        )
        return created

    async def export_questions_to_excel(
        self,
        course_id: str,
        title: str,
        questions_payload: list[dict[str, Any]],
        current_user: CurrentUser | None = None,
    ) -> tuple[str, bytes]:
        if not course_id or not course_id.strip():
            raise ValueError("Mã khóa học không được để trống.")
        if not questions_payload:
            raise ValueError("Không có câu hỏi nào để xuất tệp Excel.")
        if len(questions_payload) > MAX_EXCEL_EXPORT_QUESTIONS:
            raise ValueError(
                f"Số lượng câu hỏi xuất vượt giới hạn cho phép ({MAX_EXCEL_EXPORT_QUESTIONS})."
            )

        clean_course_id = course_id.strip()
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._require_course_exists(session, clean_course_id)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=clean_course_id,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="xuất tệp Excel câu hỏi chuẩn",
            )

        return await asyncio.to_thread(
            export_questions_to_excel, title=title, questions=questions_payload
        )
