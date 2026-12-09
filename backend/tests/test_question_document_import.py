"""Unit tests for QuestionDocumentParser, bulk question validation, and Excel export."""

from __future__ import annotations

import io
import zipfile

import openpyxl
import pytest
from docx import Document as DocxDocument
from docx.enum.text import WD_COLOR_INDEX
from docx.shared import RGBColor
from openpyxl.styles import PatternFill

from src.modules.assessment.application.question_import_usecase import (
    _validate_bulk_question_payload,
)
from src.modules.assessment.infrastructure.question_document_parser import (
    QuestionDocumentParser,
    export_questions_to_excel,
)


def _build_sample_docx() -> bytes:
    doc = DocxDocument()
    doc.add_heading("Chương 1: Kiến trúc Web", level=1)

    p1 = doc.add_paragraph()
    p1.add_run("Câu 1: Giao thức nào dùng để truyền tải siêu văn bản?")

    p_opt_a = doc.add_paragraph()
    r_a = p_opt_a.add_run("A. HTTP")
    r_a.bold = True
    r_a.underline = True
    r_a.font.color.rgb = RGBColor(0xFF, 0x00, 0x00)
    r_a.font.highlight_color = WD_COLOR_INDEX.YELLOW
    p_opt_a.add_run(" (chuẩn)")

    doc.add_paragraph("B. FTP")
    doc.add_paragraph("C. SMTP")
    doc.add_paragraph("D. SSH")

    doc.add_paragraph("Câu 2: SQL là viết tắt của từ gì?")
    doc.add_paragraph("A. Simple Query Language")
    doc.add_paragraph("B. Structured Query Language")

    doc.add_paragraph("Bảng đáp án")
    doc.add_paragraph("1-A, 2-B")

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _build_sample_xlsx() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = "CauHoi"
    ws.append(["Đề kiểm tra Python"])
    ws.merge_cells("A1:E1")
    ws.append(["Câu hỏi", "A", "B", "C", "Đáp án đúng"])
    ws.append(["Python là ngôn ngữ gì?", "Biên dịch", "Thông dịch", "Assembly", "B"])
    # Mark cell C3 with green fill
    ws["C3"].fill = PatternFill(
        start_color="00FF00", end_color="00FF00", fill_type="solid"
    )

    ans_ws = wb.create_sheet("Đáp án")
    ans_ws.append(["Câu", "Đáp án"])
    ans_ws.append(["1", "B"])

    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


class TestQuestionDocumentParser:
    def test_parse_docx_preserves_styles_section_and_answer_key(self) -> None:
        parser = QuestionDocumentParser()
        result = parser.parse("de_thi.docx", _build_sample_docx())

        assert result.detected_format == "docx"
        assert result.estimated_item_count == 2
        assert "1-A, 2-B" in result.answer_key_text

        joined_text = "\n".join(b.text for b in result.blocks)
        assert "**A. HTTP**" in joined_text
        assert "<u>" in joined_text
        assert "[COLOR:#FF0000]" in joined_text
        assert "[HIGHLIGHT:yellow]" in joined_text
        assert any(
            b.section_heading == "Chương 1: Kiến trúc Web" for b in result.blocks
        )

    def test_parse_xlsx_unmerges_detects_answer_sheet_and_cell_bg(self) -> None:
        parser = QuestionDocumentParser()
        result = parser.parse("bank.xlsx", _build_sample_xlsx())

        assert result.detected_format == "xlsx"
        assert result.active_sheets == ["CauHoi"]
        assert set(result.sheet_names) == {"CauHoi", "Đáp án"}
        assert "Câu hỏi" in result.header_row
        assert "1 | B" in result.answer_key_text
        assert len(result.blocks) == 1
        assert "[BG:#00FF00]" in result.blocks[0].text

    def test_parse_xlsx_multi_sheet_combines_and_tags_sections(self) -> None:
        wb = openpyxl.Workbook()
        ws1 = wb.active
        assert ws1 is not None
        ws1.title = "Tuần 1"
        ws1.append(["Câu hỏi", "A", "B", "Đáp án"])
        ws1.append(["Câu tuần 1?", "Đ1", "Đ2", "A"])

        ws2 = wb.create_sheet("Cuối khóa")
        ws2.append(["Câu hỏi", "A", "B", "Đáp án"])
        ws2.append(["Câu cuối khóa?", "X", "Y", "B"])

        buf = io.BytesIO()
        wb.save(buf)
        wb.close()

        parser = QuestionDocumentParser()
        result = parser.parse("multi.xlsx", buf.getvalue())
        assert result.active_sheets == ["Tuần 1", "Cuối khóa"]
        assert result.estimated_item_count == 2
        row_blocks = [b for b in result.blocks if b.block_kind == "TABLE_ROW"]
        assert [b.section_heading for b in row_blocks] == ["Tuần 1", "Cuối khóa"]

    def test_parse_csv_utf8_bom_semicolon(self) -> None:
        csv_bytes = (
            "\ufeffCâu hỏi;A;B;Đáp án\n2+2 bằng mấy?;3;4;B\n3+3 bằng mấy?;6;7;A\n"
        ).encode("utf-8")
        parser = QuestionDocumentParser()
        result = parser.parse("quiz.csv", csv_bytes)

        assert result.detected_format == "csv"
        assert result.header_row == "Câu hỏi | A | B | Đáp án"
        assert len(result.blocks) == 2
        assert result.estimated_item_count == 2

    def test_rejects_empty_and_legacy_doc_and_bad_zip(self) -> None:
        parser = QuestionDocumentParser()
        with pytest.raises(ValueError, match="trống"):
            parser.parse("empty.docx", b"")

        with pytest.raises(ValueError, match="Office cũ"):
            parser.parse("old.doc", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 32)

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("random.txt", "hello")
        with pytest.raises(ValueError, match="không phải là tài liệu Word"):
            parser.parse("fake.docx", buf.getvalue())


class TestBulkQuestionValidationAndExport:
    def test_validate_single_choice_valid_and_invalid(self) -> None:
        valid = _validate_bulk_question_payload(
            0,
            {
                "text": "HTTP status 200 nghĩa là gì?",
                "question_type": "SINGLE_CHOICE",
                "difficulty": "EASY",
                "topic": "HTTP",
                "explanation": "200 OK báo thành công.",
                "options": [
                    {"option_text": "Thành công", "is_correct": True},
                    {"option_text": "Không tìm thấy", "is_correct": False},
                ],
            },
        )
        assert valid["question_type"] == "SINGLE_CHOICE"
        assert len(valid["options_data"]) == 2

        with pytest.raises(ValueError, match="đúng 1 đáp án đúng"):
            _validate_bulk_question_payload(
                0,
                {
                    "text": "Câu lỗi",
                    "question_type": "SINGLE_CHOICE",
                    "difficulty": "EASY",
                    "options": [
                        {"option_text": "A", "is_correct": False},
                        {"option_text": "B", "is_correct": False},
                    ],
                },
            )

    def test_validate_fill_in_blank_marks_sample_answers_correct(self) -> None:
        res = _validate_bulk_question_payload(
            0,
            {
                "text": "Thủ đô của Việt Nam là ___",
                "question_type": "FILL_IN_BLANK",
                "difficulty": "EASY",
                "options": [{"option_text": "Hà Nội", "is_correct": False}],
            },
        )
        assert res["options_data"][0]["is_correct"] is True

    def test_export_questions_to_excel_roundtrip(self) -> None:
        filename, xlsx_bytes = export_questions_to_excel(
            title="Python Cơ Bản",
            questions=[
                {
                    "text": "Kiểu dữ liệu nào là bất biến trong Python?",
                    "question_type": "SINGLE_CHOICE",
                    "difficulty": "MEDIUM",
                    "topic": "Kiểu dữ liệu",
                    "explanation": "tuple là bất biến.",
                    "options": [
                        {"option_text": "list", "is_correct": False},
                        {"option_text": "tuple", "is_correct": True},
                        {"option_text": "dict", "is_correct": False},
                    ],
                }
            ],
        )
        assert filename.endswith(".xlsx")
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
        ws = wb.active
        assert ws is not None
        assert ws.cell(1, 2).value == "Nội dung câu hỏi"
        assert ws.cell(2, 2).value == "Kiểu dữ liệu nào là bất biến trong Python?"
        assert ws.cell(2, 12).value == "B"
        wb.close()

    def test_export_sanitizes_excel_formula_injection(self) -> None:
        _, xlsx_bytes = export_questions_to_excel(
            title="Security Test",
            questions=[
                {
                    "text": "=CMD|' /C calc'!A0",
                    "question_type": "SINGLE_CHOICE",
                    "difficulty": "EASY",
                    "topic": "+SUM(A1:A2)",
                    "explanation": "@HYPERLINK('http://evil')",
                    "options": [
                        {"option_text": "-2+3", "is_correct": True},
                        {"option_text": "An toàn", "is_correct": False},
                    ],
                }
            ],
        )
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
        ws = wb.active
        assert ws is not None
        assert str(ws.cell(2, 2).value).startswith("'")
        assert str(ws.cell(2, 5).value).startswith("'")
        assert str(ws.cell(2, 6).value).startswith("'")
        assert str(ws.cell(2, 13).value).startswith("'")
        assert ws.cell(2, 7).value == "An toàn"
        wb.close()

    def test_xlsx_bold_cue_and_huge_merged_range_clamped(self) -> None:
        from openpyxl.styles import Font

        wb = openpyxl.Workbook()
        ws = wb.active
        assert ws is not None
        ws.title = "Quiz"
        ws.append(["Câu hỏi", "A", "B"])
        ws.append(["Thủ đô của Pháp?", "Paris", "Berlin"])
        ws["B2"].font = Font(bold=True)
        # Adversarial huge merged cell range that would OOM if unclamped
        ws.merge_cells("D1:Z50000")
        buf = io.BytesIO()
        wb.save(buf)
        wb.close()

        parser = QuestionDocumentParser()
        result = parser.parse("clamped.xlsx", buf.getvalue())
        assert len(result.blocks) == 1
        assert "**Paris**" in result.blocks[0].text

    def test_pdf_digital_and_scanned_rejection(self) -> None:
        import pymupdf

        # Digital PDF
        doc = pymupdf.open()
        page = doc.new_page()
        page.insert_text(
            (72, 72),
            "Cau 1: HTTP la gi?\nA. Giao thuc web\nB. He dieu hanh\nC. Trinh duyet",
        )
        digital_bytes = doc.tobytes()
        doc.close()

        parser = QuestionDocumentParser()
        res = parser.parse("digital.pdf", digital_bytes)
        assert res.detected_format == "pdf"
        assert len(res.blocks) >= 1

        # Scanned/empty-text PDF
        scan_doc = pymupdf.open()
        scan_doc.new_page()
        scan_bytes = scan_doc.tobytes()
        scan_doc.close()

        with pytest.raises(ValueError, match="ảnh scan"):
            parser.parse("scan.pdf", scan_bytes)

    def test_validate_multiple_choice_and_true_false(self) -> None:
        mc = _validate_bulk_question_payload(
            0,
            {
                "text": "Chọn các ngôn ngữ lập trình",
                "question_type": "MULTIPLE_CHOICE",
                "difficulty": "MEDIUM",
                "options": [
                    {"option_text": "Python", "is_correct": True},
                    {"option_text": "Rust", "is_correct": True},
                    {"option_text": "HTML", "is_correct": False},
                ],
            },
        )
        assert mc["question_type"] == "MULTIPLE_CHOICE"

        with pytest.raises(ValueError, match="ít nhất 1 đáp án đúng"):
            _validate_bulk_question_payload(
                0,
                {
                    "text": "Không có đáp án",
                    "question_type": "MULTIPLE_CHOICE",
                    "difficulty": "EASY",
                    "options": [
                        {"option_text": "A", "is_correct": False},
                        {"option_text": "B", "is_correct": False},
                    ],
                },
            )


class TestQuestionImportUseCaseAuthAndAtomicity:
    @pytest.mark.asyncio
    async def test_parse_rejects_missing_course_fail_closed(self) -> None:
        from types import SimpleNamespace
        from unittest.mock import AsyncMock

        from src.modules.assessment.application.question_import_usecase import (
            QuestionImportUseCase,
        )
        from src.shared.auth import CurrentUser

        mock_repo = AsyncMock()
        mock_catalog_repo = AsyncMock()
        mock_catalog_repo.get_course_detail.return_value = None

        uc = QuestionImportUseCase(
            repository=mock_repo,
            catalog_repo_factory=lambda _session: mock_catalog_repo,
        )
        instructor = CurrentUser(
            id="inst-1", role="INSTRUCTOR", email="inst@test.local"
        )

        with pytest.raises(ValueError, match="Không tìm thấy khóa học"):
            await uc.parse_question_document(
                course_id="non-existent-course",
                filename="quiz.csv",
                file_bytes=b"Q,A,B\n1+1?,2,3\n",
                current_user=instructor,
            )

        # Learner rejected even when course exists
        mock_catalog_repo.get_course_detail.return_value = SimpleNamespace(
            id="c-1", owner_id="inst-1", co_instructor_ids=[], ta_ids=[]
        )
        learner = CurrentUser(id="stu-1", role="LEARNER", email="stu@test.local")
        with pytest.raises(PermissionError):
            await uc.parse_question_document(
                course_id="c-1",
                filename="quiz.csv",
                file_bytes=b"Q,A,B\n1+1?,2,3\n",
                current_user=learner,
            )

    @pytest.mark.asyncio
    async def test_bulk_add_uses_single_atomic_repo_call_and_enforces_cap(self) -> None:
        from types import SimpleNamespace
        from unittest.mock import AsyncMock

        from src.modules.assessment.application.question_import_usecase import (
            QuestionImportUseCase,
        )
        from src.modules.assessment.domain import MAX_BULK_IMPORT_QUESTIONS, Question
        from src.shared.auth import CurrentUser

        mock_repo = AsyncMock()
        mock_repo.get_course_id_by_bank_id.return_value = "c-1"
        mock_repo.bulk_add_questions_to_bank.return_value = [
            Question(
                id="q-1",
                bank_id="b-1",
                text="Q1",
                question_type="SINGLE_CHOICE",
                difficulty="EASY",
                explanation="",
                topic="Chương 1",
                options=[],
            )
        ]
        mock_catalog_repo = AsyncMock()
        mock_catalog_repo.get_course_detail.return_value = SimpleNamespace(
            id="c-1", owner_id="inst-1", co_instructor_ids=[], ta_ids=[]
        )

        uc = QuestionImportUseCase(
            repository=mock_repo,
            catalog_repo_factory=lambda _session: mock_catalog_repo,
        )
        instructor = CurrentUser(
            id="inst-1", role="INSTRUCTOR", email="inst@test.local"
        )

        valid_item = {
            "text": "Q1",
            "question_type": "SINGLE_CHOICE",
            "difficulty": "EASY",
            "topic": "Chương 1",
            "explanation": "",
            "options": [
                {"option_text": "A", "is_correct": True},
                {"option_text": "B", "is_correct": False},
            ],
        }
        created = await uc.bulk_add_questions_to_bank(
            bank_id="b-1",
            questions_payload=[valid_item],
            current_user=instructor,
        )
        assert len(created) == 1
        mock_repo.bulk_add_questions_to_bank.assert_awaited_once()

        with pytest.raises(ValueError, match="tối đa"):
            await uc.bulk_add_questions_to_bank(
                bank_id="b-1",
                questions_payload=[valid_item] * (MAX_BULK_IMPORT_QUESTIONS + 1),
                current_user=instructor,
            )
