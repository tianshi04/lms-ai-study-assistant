"""Comprehensive unit tests for DocumentConverter (DOCX & Digital PDF) and CurriculumUseCase import."""

from __future__ import annotations

import asyncio
import io
import unicodedata
import zipfile
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.application.curriculum_usecase import CurriculumUseCase
from src.modules.catalog.domain.constants import (
    LEGACY_DOC_MAGIC_BYTES,
    MAX_DOC_IMPORT_BYTES,
    MAX_PDF_IMPORT_PAGES,
    RTF_MAGIC_BYTES,
)
from src.modules.catalog.domain.document_converter import (
    DocumentConversionResult,
    DocumentImportStats,
)
from src.modules.catalog.infrastructure.document_converter import (
    DocumentConverter,
    _estimate_garbled_char_ratio,
    _post_process_markdown,
)
from src.scripts.generate_document_samples import (
    build_challenging_digital_pdf_bytes,
    build_challenging_docx_bytes,
    build_scanned_only_pdf_bytes,
)
from src.shared.auth import CurrentUser


def _build_minimal_docx(
    body_xml: str, extra_files: dict[str, bytes] | None = None
) -> bytes:
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
        "</Relationships>"
    )
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body_xml}</w:body></w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("word/document.xml", document_xml)
        if extra_files:
            for name, data in extra_files.items():
                zf.writestr(name, data)
    return buf.getvalue()


def _build_many_page_pdf(page_count: int) -> bytes:
    import pymupdf

    doc = pymupdf.open()
    for i in range(page_count):
        page = doc.new_page()
        page.insert_text(
            (72, 72),
            f"Trang thu {i + 1}: Noi dung bai doc mau kiem thu gioi han so trang PDF.",
        )
    data = doc.tobytes()
    doc.close()
    return data


def _build_encrypted_pdf() -> bytes:
    import pymupdf

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Tai lieu bi khoa mat khau.")
    data = doc.tobytes(
        encryption=pymupdf.PDF_ENCRYPT_AES_256,
        user_pw="secret123",
        owner_pw="owner123",
    )
    doc.close()
    return data


# =============================================================================
# 1. Pre-flight Security & Magic Byte Detection Tests
# =============================================================================


def test_reject_empty_bytes():
    converter = DocumentConverter()
    with pytest.raises(ValueError, match="trống"):
        converter.convert("empty.docx", b"")


def test_reject_oversized_file():
    converter = DocumentConverter()
    oversized = b"%PDF-" + b"A" * MAX_DOC_IMPORT_BYTES
    with pytest.raises(ValueError, match="giới hạn tối đa"):
        converter.convert("huge.pdf", oversized)


def test_reject_legacy_doc_binary():
    converter = DocumentConverter()
    with pytest.raises(ValueError, match=r"\.doc"):
        converter.convert("old.doc", LEGACY_DOC_MAGIC_BYTES + b"legacy content")


def test_reject_rtf_format():
    converter = DocumentConverter()
    with pytest.raises(ValueError, match="RTF"):
        converter.convert("note.rtf", RTF_MAGIC_BYTES + b"\\ansi hello}")


def test_reject_fake_extension_magic_bytes():
    converter = DocumentConverter()
    with pytest.raises(ValueError, match="Định dạng tệp không hợp lệ"):
        converter.convert("spoofed.pdf", b"<html><body>Not a PDF</body></html>")


# =============================================================================
# 2. DOCX Conversion & Security Tests
# =============================================================================


def test_convert_challenging_docx_all_edge_cases():
    converter = DocumentConverter()
    docx_bytes = build_challenging_docx_bytes()

    result = converter.convert("mau-bai-doc-truong-hop-kho.docx", docx_bytes)

    assert result.stats.detected_format == "docx"
    assert result.stats.page_count == 0
    assert result.stats.word_count > 50
    assert result.stats.skipped_images == 1
    assert result.stats.skipped_scan_pages == 0

    # Headings, Vietnamese NFC diacritics, formatting, safe link
    assert "# Chương 1: Kiến trúc Hệ thống Phân tán" in result.markdown
    assert "## 1.1. Danh sách đa cấp" in result.markdown
    assert "**in đậm**" in result.markdown
    assert "*in nghiêng*" in result.markdown
    assert "[Tài liệu Next.js](https://nextjs.org/docs)" in result.markdown
    assert unicodedata.is_normalized("NFC", result.markdown)

    # Flattened merged table with escaped pipe
    assert "Python 3.13 \\| Starlette" in result.markdown
    assert "| Backend |" in result.markdown
    assert "| --- |" in result.markdown

    # Security & Track Changes & Comments & Embedded Image isolation
    assert "javascript:" not in result.markdown.lower()
    assert "<script" not in result.markdown.lower()
    assert "data:image" not in result.markdown.lower()
    assert "NOI_DUNG_CU_DA_XOA_TRONG_TRACK_CHANGES" not in result.markdown
    assert "Nội dung mới đã được cập nhật chuẩn xác." in result.markdown
    assert "GHI_CHU_NOI_BO_KHONG_DUOC_XUAT_HIEN" not in result.markdown

    # Expected warnings emitted
    joined_warnings = " ".join(result.warnings)
    assert "Track Changes" in joined_warnings
    assert "OMML" in joined_warnings
    assert "hình ảnh nhúng" in joined_warnings
    assert "liên kết không an toàn" in joined_warnings


def test_docx_rejects_plain_zip_without_ooxml_entries():
    converter = DocumentConverter()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("random.txt", "just a normal zip file")

    with pytest.raises(ValueError, match="OOXML"):
        converter.convert("fake.docx", buf.getvalue())


def test_docx_rejects_encrypted_ooxml_archive():
    converter = DocumentConverter()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("EncryptedPackage", b"encrypted")
        zf.writestr("EncryptionInfo", b"info")

    with pytest.raises(ValueError, match="mật khẩu"):
        converter.convert("locked.docx", buf.getvalue())


def test_docx_rejects_zip_bomb_high_compression_ratio():
    converter = DocumentConverter()
    # Highly compressible repeated XML text triggers compression ratio > 100:1
    huge_payload = "A" * 2_000_000
    bomb_bytes = _build_minimal_docx(f"<w:p><w:r><w:t>{huge_payload}</w:t></w:r></w:p>")

    with pytest.raises(ValueError, match="tỷ lệ nén bất thường|Zip Bomb"):
        converter.convert("bomb.docx", bomb_bytes)


def test_docx_rejects_corrupted_xml():
    converter = DocumentConverter()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", "<w:document><unclosed>")

    with pytest.raises(ValueError, match="lỗi cú pháp"):
        converter.convert("broken.docx", buf.getvalue())


# =============================================================================
# 3. Digital PDF vs Scanned PDF Conversion Tests
# =============================================================================


def test_convert_challenging_digital_pdf_with_2col_table_and_hybrid_scan_page():
    converter = DocumentConverter()
    pdf_bytes = build_challenging_digital_pdf_bytes()

    result = converter.convert("mau-bai-doc-truong-hop-kho.pdf", pdf_bytes)

    assert result.stats.detected_format == "pdf"
    assert result.stats.page_count == 4
    assert result.stats.skipped_scan_pages == 1
    assert result.stats.skipped_images >= 1
    assert result.stats.word_count > 100
    assert unicodedata.is_normalized("NFC", result.markdown)

    # Verify content across digital pages & 2-column reading order
    assert "Modular Monolith" in result.markdown
    assert "Cột bên trái" in result.markdown
    assert "Cột bên phải" in result.markdown
    assert result.markdown.index(
        "tiết kiệm chi phí hạ tầng máy chủ"
    ) < result.markdown.index("Cột bên phải")
    # Table preserved
    assert "Zip Bomb" in result.markdown
    # Repeated headers/footers stripped & no picture placeholders left
    assert "GIÁO TRÌNH MẪU — LMS AI STUDY ASSISTANT" not in result.markdown
    assert "intentionally omitted" not in result.markdown.lower()

    joined_warnings = " ".join(result.warnings)
    assert "1/4 trang PDF dạng ảnh scan" in joined_warnings
    assert "hình ảnh nhúng" in joined_warnings


def test_reject_scanned_only_pdf():
    converter = DocumentConverter()
    scan_pdf = build_scanned_only_pdf_bytes()

    with pytest.raises(ValueError, match="bản scan"):
        converter.convert("scanned.pdf", scan_pdf)


def test_reject_encrypted_pdf():
    converter = DocumentConverter()
    enc_pdf = _build_encrypted_pdf()

    with pytest.raises(ValueError, match="mật khẩu"):
        converter.convert("encrypted.pdf", enc_pdf)


def test_reject_pdf_exceeding_max_pages():
    converter = DocumentConverter()
    too_many_pages_pdf = _build_many_page_pdf(MAX_PDF_IMPORT_PAGES + 1)

    with pytest.raises(ValueError, match="vượt quá giới hạn tối đa"):
        converter.convert("long-book.pdf", too_many_pages_pdf)


# =============================================================================
# 4. Post-Processing, Sanitization & Helpers
# =============================================================================


def test_post_process_preserves_fenced_code_and_strips_raw_html_outside():
    raw = (
        "Đoạn văn NFD: "
        + unicodedata.normalize("NFD", "Tiếng Việt chuẩn")
        + "\n<script>alert(1)</script>\n"
        + "[click](javascript:evil())\n\n"
        + "```html\n<script>console.log('kept inside code block')</script>\n```\n"
        + "**==> picture [100 x 50] intentionally omitted <==**\n\n\n\nCuối bài."
    )
    cleaned = _post_process_markdown(raw)

    assert unicodedata.is_normalized("NFC", cleaned)
    assert "alert(1)" not in cleaned
    assert "javascript:" not in cleaned
    assert "click" in cleaned
    assert "console.log('kept inside code block')" in cleaned
    assert "intentionally omitted" not in cleaned
    assert "\n\n\n" not in cleaned


def test_estimate_garbled_char_ratio_detects_replacement_glyphs():
    clean = "Nội dung tiếng Việt hoàn toàn rõ ràng."
    garbled = "N\ufffd\ufffd dung b\ufffd l\ufffdi font c\ufffd"
    assert _estimate_garbled_char_ratio(clean) == 0.0
    assert _estimate_garbled_char_ratio(garbled) > 0.1


# =============================================================================
# 5. Application UseCase Authorization & Timeout Tests
# =============================================================================


@pytest.mark.asyncio
async def test_usecase_import_document_checks_ownership_and_returns_result():
    mock_converter = MagicMock()
    expected = DocumentConversionResult(
        markdown="# Bài đọc đã chuyển đổi",
        warnings=("Cảnh báo mẫu",),
        stats=DocumentImportStats(
            detected_format="docx",
            page_count=0,
            word_count=5,
            char_count=23,
            skipped_images=0,
            skipped_scan_pages=0,
        ),
    )
    mock_converter.convert.return_value = expected

    fake_course = SimpleNamespace(
        id="course-1",
        owner_id="instructor-1",
        co_instructor_ids=[],
        organization_id="org-1",
        status="DRAFT",
    )
    mock_repo = AsyncMock()
    mock_repo.get_course_detail.return_value = fake_course

    @asynccontextmanager
    async def fake_session_scope():
        yield MagicMock()

    uc = CurriculumUseCase(
        repo_factory=lambda _session: mock_repo,
        document_converter=mock_converter,
    )
    instructor = CurrentUser(
        id="instructor-1",
        email="inst@example.com",
        role="INSTRUCTOR",
    )

    with patch(
        "src.modules.catalog.application.curriculum_usecase.async_session_scope",
        fake_session_scope,
    ):
        result = await uc.import_document_to_markdown(
            course_id="course-1",
            filename="sample.docx",
            file_bytes=b"PK\x03\x04dummy",
            current_user=instructor,
        )

    assert result == expected
    mock_converter.convert.assert_called_once_with("sample.docx", b"PK\x03\x04dummy")


@pytest.mark.asyncio
async def test_usecase_import_document_denies_unauthorized_user():
    mock_converter = MagicMock()
    fake_course = SimpleNamespace(
        id="course-1",
        owner_id="other-instructor",
        co_instructor_ids=[],
        organization_id="org-1",
        status="DRAFT",
    )
    mock_repo = AsyncMock()
    mock_repo.get_course_detail.return_value = fake_course

    @asynccontextmanager
    async def fake_session_scope():
        yield MagicMock()

    uc = CurriculumUseCase(
        repo_factory=lambda _session: mock_repo,
        document_converter=mock_converter,
    )
    outsider = CurrentUser(
        id="attacker-user",
        email="attacker@example.com",
        role="INSTRUCTOR",
    )

    with (
        patch(
            "src.modules.catalog.application.curriculum_usecase.async_session_scope",
            fake_session_scope,
        ),
        pytest.raises(PermissionError),
    ):
        await uc.import_document_to_markdown(
            course_id="course-1",
            filename="sample.docx",
            file_bytes=b"PK\x03\x04dummy",
            current_user=outsider,
        )

    mock_converter.convert.assert_not_called()


@pytest.mark.asyncio
async def test_usecase_import_document_handles_conversion_timeout():
    def slow_convert(_filename: str, _file_bytes: bytes) -> DocumentConversionResult:
        import time

        time.sleep(0.2)
        raise AssertionError("Should have timed out before returning")

    mock_converter = MagicMock()
    mock_converter.convert.side_effect = slow_convert

    fake_course = SimpleNamespace(
        id="course-1",
        owner_id="instructor-1",
        co_instructor_ids=[],
        organization_id="org-1",
        status="DRAFT",
    )
    mock_repo = AsyncMock()
    mock_repo.get_course_detail.return_value = fake_course

    @asynccontextmanager
    async def fake_session_scope():
        yield MagicMock()

    uc = CurriculumUseCase(
        repo_factory=lambda _session: mock_repo,
        document_converter=mock_converter,
    )
    instructor = CurrentUser(
        id="instructor-1",
        email="inst@example.com",
        role="INSTRUCTOR",
    )

    with (
        patch(
            "src.modules.catalog.application.curriculum_usecase.async_session_scope",
            fake_session_scope,
        ),
        patch(
            "src.modules.catalog.application.curriculum_usecase.DOC_CONVERSION_TIMEOUT_SECONDS",
            0.02,
        ),
        pytest.raises(TimeoutError, match="Quá thời gian"),
    ):
        await uc.import_document_to_markdown(
            course_id="course-1",
            filename="slow.pdf",
            file_bytes=b"%PDF-1.7",
            current_user=instructor,
        )

    # Let the background thread finish cleanly before teardown
    await asyncio.sleep(0.25)
