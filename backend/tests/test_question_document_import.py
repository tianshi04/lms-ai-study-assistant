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
from src.modules.assessment.application.quiz_usecase import QuizUseCase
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
        assert result.estimated_item_count >= 1
        assert result.answer_key_text == ""

        joined_text = "\n".join(b.text for b in result.blocks)
        assert "1-A, 2-B" in joined_text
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

    def test_validate_rejects_unsupported_question_type(self) -> None:
        with pytest.raises(ValueError, match="không hợp lệ"):
            _validate_bulk_question_payload(
                0,
                {
                    "text": "Thủ đô của Việt Nam là ___",
                    "question_type": "FILL_IN_BLANK",
                    "difficulty": "EASY",
                    "options": [{"option_text": "Hà Nội", "is_correct": True}],
                },
            )

    @pytest.mark.asyncio
    async def test_single_question_writes_reject_unsupported_type(self) -> None:
        use_case = QuizUseCase()
        with pytest.raises(ValueError, match="không hợp lệ"):
            await use_case.add_question_to_bank(
                bank_id="bank-1",
                text="Thủ đô của Việt Nam là ___",
                question_type="FILL_IN_BLANK",
                difficulty="EASY",
                explanation="",
                options_data=[{"option_text": "Hà Nội", "is_correct": True}],
            )
        with pytest.raises(ValueError, match="không hợp lệ"):
            await use_case.update_question(
                question_id="q-1",
                text="Thủ đô của Việt Nam là ___",
                question_type="FILL_IN_BLANK",
                difficulty="EASY",
                explanation="",
                options_data=[{"option_text": "Hà Nội", "is_correct": True}],
            )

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

    def test_export_rejects_unsupported_question_type(self) -> None:
        with pytest.raises(ValueError, match="FILL_IN_BLANK"):
            export_questions_to_excel(
                title="Bộ câu hỏi cũ",
                questions=[
                    {
                        "text": "Chữ R trong R-C-T-F là ___",
                        "question_type": "FILL_IN_BLANK",
                        "options": [
                            {"option_text": "Role", "is_correct": True},
                            {"option_text": "Vai trò", "is_correct": True},
                        ],
                    }
                ],
            )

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

    def test_pdf_digital_and_scanned_vision_fallback(self) -> None:
        import pymupdf

        # Digital PDF -> Lane 1 text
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

        # Scanned/empty-text PDF -> Lane 2 Vision fallback
        scan_doc = pymupdf.open()
        scan_doc.new_page()
        scan_bytes = scan_doc.tobytes()
        scan_doc.close()

        scan_res = parser.parse("scan.pdf", scan_bytes)
        assert scan_res.detected_format == "pdf_scan"
        assert len(scan_res.blocks) == 1
        assert scan_res.blocks[0].block_kind == "IMAGE_PAGE"
        assert scan_res.blocks[0].image_data_uri.startswith("data:image/jpeg;base64,")
        assert any("Vision AI" in w for w in scan_res.warnings)

    def test_direct_image_upload_returns_vision_block(self) -> None:
        from PIL import Image

        img = Image.new("RGB", (640, 480), color=(255, 255, 255))
        buf = io.BytesIO()
        img.save(buf, format="PNG")

        parser = QuestionDocumentParser()
        res = parser.parse("de_thi_chup.png", buf.getvalue())
        assert res.detected_format == "image"
        assert len(res.blocks) == 1
        assert res.blocks[0].block_kind == "IMAGE_PAGE"
        assert res.blocks[0].image_data_uri.startswith("data:image/jpeg;base64,")

    def test_docx_inline_answers_and_bracket_questions_not_truncated(self) -> None:
        from docx import Document

        doc = Document()
        doc.add_heading("NGÂN HÀNG CÂU HỎI PROMPT ENGINEERING", level=1)
        for idx in range(1, 11):
            doc.add_paragraph(
                f"Câu {idx} [Kỹ thuật Prompt | Mức độ: Dễ | Trắc nghiệm 1 đáp án]"
            )
            doc.add_paragraph(f"Nội dung câu hỏi số {idx} về LLM?")
            doc.add_paragraph("A. Phương án A")
            doc.add_paragraph("B. Phương án B")
            doc.add_paragraph("C. Phương án C")
            doc.add_paragraph("D. Phương án D")
            doc.add_paragraph("Đáp án đúng: A, B.")
            doc.add_paragraph(f"Giải thích câu {idx}: Chi tiết ngắn gọn.")

        buf = io.BytesIO()
        doc.save(buf)

        parser = QuestionDocumentParser()
        res = parser.parse("bo_de_prompt_engineering.docx", buf.getvalue())
        assert res.detected_format == "docx"
        assert res.answer_key_text == ""
        assert len(res.blocks) == 81  # 1 heading + 10 * 8 paragraphs, 100% lossless
        assert any("Nội dung câu hỏi số 10" in b.text for b in res.blocks)

    def test_large_docx_preserves_all_questions_and_trailing_answer_key_losslessly(
        self,
    ) -> None:
        from docx import Document

        doc = Document()
        # Generate a large > 15k char exam with genuine trailing answer key
        for idx in range(1, 46):
            doc.add_paragraph(f"Câu {idx}: " + ("Nội dung đề thi dài " * 14))
            doc.add_paragraph("A. Lựa chọn thứ nhất cho câu hỏi này")
            doc.add_paragraph("B. Lựa chọn thứ hai cho câu hỏi này")
            doc.add_paragraph("C. Lựa chọn thứ ba cho câu hỏi này")
            doc.add_paragraph("D. Lựa chọn thứ tư cho câu hỏi này")
        doc.add_heading("BẢNG ĐÁP ÁN", level=2)
        doc.add_paragraph("1-A, 2-B, 3-C, 4-D, 5-A")
        doc.add_paragraph("6-B, 7-C, 8-D, 9-A, 10-B")

        buf = io.BytesIO()
        doc.save(buf)

        parser = QuestionDocumentParser()
        res = parser.parse("de_thi_lon.docx", buf.getvalue())
        assert res.total_chars > 15_000
        assert res.answer_key_text == ""
        joined = "\n".join(b.text for b in res.blocks)
        assert "Câu 45:" in joined
        assert "1-A, 2-B, 3-C, 4-D, 5-A" in joined

    def test_unnumbered_special_symbol_docx_preserves_all_style_cues(self) -> None:
        from docx import Document
        from docx.shared import RGBColor

        doc = Document()
        doc.add_paragraph("• [Q#01] Cấu trúc dữ liệu nào theo chuẩn LIFO?")
        p_opt = doc.add_paragraph()
        r1 = p_opt.add_run("★ Stack (Ngăn xếp)")
        r1.bold = True
        r1.font.color.rgb = RGBColor(0x00, 0x80, 0x00)
        doc.add_paragraph("○ Queue (Hàng đợi)")

        buf = io.BytesIO()
        doc.save(buf)

        parser = QuestionDocumentParser()
        res = parser.parse("special_format.docx", buf.getvalue())
        assert len(res.blocks) == 3
        assert "[Q#01]" in res.blocks[0].text
        assert "[COLOR:#008000]" in res.blocks[1].text

    def test_multipage_scanned_pdf_renders_all_pages_for_vision(self) -> None:
        import pymupdf

        scan_doc = pymupdf.open()
        for _ in range(5):
            scan_doc.new_page()
        scan_bytes = scan_doc.tobytes()
        scan_doc.close()

        parser = QuestionDocumentParser()
        res = parser.parse("scan_5_pages.pdf", scan_bytes)
        assert res.detected_format == "pdf_scan"
        assert len(res.blocks) == 5
        assert all(b.block_kind == "IMAGE_PAGE" for b in res.blocks)
        assert all(
            b.image_data_uri.startswith("data:image/jpeg;base64,") for b in res.blocks
        )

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


class TestEdgeCasesAndSecurityGuards:
    def test_corrupted_files_with_valid_magic_bytes_raise_value_error(self) -> None:
        parser = QuestionDocumentParser()

        # Corrupted PDF with valid %PDF- magic header
        with pytest.raises(ValueError, match="hỏng"):
            parser.parse("broken.pdf", b"%PDF-1.4\nnot-a-valid-pdf-body")

        # Corrupted PNG with valid PNG magic header
        with pytest.raises(ValueError, match="hỏng"):
            parser.parse("broken.png", b"\x89PNG\r\n\x1a\nnot-a-valid-png")

        # Malformed DOCX XML inside valid ZIP container
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("word/document.xml", "<broken><xml")
        with pytest.raises(ValueError, match="hỏng"):
            parser.parse("broken.docx", buf.getvalue())

    def test_scanned_pdf_above_vision_cap_truncates_to_max_pages(self) -> None:
        import pymupdf

        from src.modules.assessment.domain.constants import MAX_VISION_PDF_IMPORT_PAGES

        doc = pymupdf.open()
        total_pages = MAX_VISION_PDF_IMPORT_PAGES + 2
        for _ in range(total_pages):
            page = doc.new_page(width=200, height=200)
            page.draw_rect(pymupdf.Rect(10, 10, 190, 190))
        pdf_bytes = doc.tobytes()
        doc.close()

        parser = QuestionDocumentParser()
        parsed = parser.parse("large_scan.pdf", pdf_bytes)

        assert parsed.detected_format == "pdf_scan"
        assert len(parsed.blocks) == MAX_VISION_PDF_IMPORT_PAGES
        assert any(str(MAX_VISION_PDF_IMPORT_PAGES) in w for w in parsed.warnings)

    def test_transparent_rgba_png_composites_onto_white_and_webp_resizes(self) -> None:
        import base64

        from PIL import Image

        from src.modules.assessment.domain.constants import (
            VISION_IMAGE_MAX_DIMENSION_PX,
        )

        # Transparent RGBA PNG (fully transparent corner must become white, not black)
        rgba_img = Image.new("RGBA", (200, 100), (0, 0, 0, 0))
        png_buf = io.BytesIO()
        rgba_img.save(png_buf, format="PNG")

        parser = QuestionDocumentParser()
        parsed_png = parser.parse("transparent.png", png_buf.getvalue())
        assert parsed_png.detected_format == "image"
        raw_b64 = parsed_png.blocks[0].image_data_uri.split(",", 1)[1]
        with Image.open(io.BytesIO(base64.b64decode(raw_b64))) as decoded:
            pixel = decoded.getpixel((5, 5))
            assert isinstance(pixel, tuple)
            assert pixel[0] > 240
            assert pixel[1] > 240
            assert pixel[2] > 240

        # Oversized WebP (> 1600px) must resize down to <= VISION_IMAGE_MAX_DIMENSION_PX
        webp_img = Image.new("RGB", (2400, 1200), color="white")
        webp_buf = io.BytesIO()
        webp_img.save(webp_buf, format="WEBP")

        parsed_webp = parser.parse("oversized.webp", webp_buf.getvalue())
        assert parsed_webp.detected_format == "image"
        webp_b64 = parsed_webp.blocks[0].image_data_uri.split(",", 1)[1]
        with Image.open(io.BytesIO(base64.b64decode(webp_b64))) as decoded_webp:
            assert max(decoded_webp.width, decoded_webp.height) <= (
                VISION_IMAGE_MAX_DIMENSION_PX
            )

    def test_csv_header_only_rejected_and_cp1252_warns(self) -> None:
        parser = QuestionDocumentParser()

        with pytest.raises(ValueError, match="dòng dữ liệu"):
            parser.parse("header_only.csv", b"Question,OptionA,OptionB\n")

        cp1252_bytes = "Question,OptionA,OptionB\nCaf\xe9?,Yes,No\n".encode("cp1252")
        parsed = parser.parse("legacy_encoding.csv", cp1252_bytes)
        assert parsed.detected_format == "csv"
        assert len(parsed.blocks) == 1
        assert any("UTF-8" in w for w in parsed.warnings)

    def test_encrypted_pdf_and_oversized_file_rejected(self) -> None:
        import pymupdf

        from src.modules.assessment.domain.constants import (
            MAX_QUESTION_IMPORT_FILE_BYTES,
        )

        doc = pymupdf.open()
        page = doc.new_page()
        page.insert_text((72, 72), "Secret exam")
        encrypted_bytes = doc.tobytes(
            encryption=pymupdf.PDF_ENCRYPT_AES_256,
            user_pw="secret",
            owner_pw="owner",
        )
        doc.close()

        parser = QuestionDocumentParser()
        with pytest.raises(ValueError, match="mật khẩu"):
            parser.parse("locked.pdf", encrypted_bytes)

        oversized = b"a" * (MAX_QUESTION_IMPORT_FILE_BYTES + 1)
        with pytest.raises(ValueError, match="vượt quá"):
            parser.parse("huge.csv", oversized)
