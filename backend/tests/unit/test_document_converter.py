"""Comprehensive unit tests for DocumentConverter (DOCX & Digital PDF) and CurriculumUseCase import."""

from __future__ import annotations

import asyncio
import io
import struct
import unicodedata
import zipfile
import zlib
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Table, TableStyle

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
from src.shared.auth import CurrentUser

_FONTS_DIR = (
    Path(__file__).resolve().parents[2]
    / "src"
    / "modules"
    / "certificate"
    / "infrastructure"
    / "assets"
    / "fonts"
)


def _create_solid_png(width: int, height: int, rgb: tuple[int, int, int]) -> bytes:
    """Create a valid minimal RGB PNG image using Python stdlib only."""
    r, g, b = rgb
    raw_rows = b"".join(b"\x00" + bytes([r, g, b]) * width for _ in range(height))

    def _chunk(chunk_type: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(raw_rows)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", idat)
        + _chunk(b"IEND", b"")
    )


def _build_challenging_docx_bytes() -> bytes:
    """Build an OOXML .docx fixture with nested lists, merged tables, Track Changes, comments, OMML, image, and XSS."""
    png_bytes = _create_solid_png(120, 60, (37, 99, 235))

    content_types_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
</Types>"""

    root_rels_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""

    doc_rels_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
  <Relationship Id="rIdComments" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
  <Relationship Id="rIdSafeLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://nextjs.org/docs" TargetMode="External"/>
  <Relationship Id="rIdUnsafeLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert('xss')" TargetMode="External"/>
</Relationships>"""

    styles_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
</w:styles>"""

    numbering_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl>
    <w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/><w:lvlText w:val="◦"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>"""

    comments_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:comment w:id="0" w:author="Reviewer">
    <w:p><w:r><w:t>GHI_CHU_NOI_BO_KHONG_DUOC_XUAT_HIEN</w:t></w:r></w:p>
  </w:comment>
</w:comments>"""

    document_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"
  xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Chương 1: Kiến trúc Hệ thống Phân tán &amp; Bảo mật Tiếng Việt</w:t></w:r>
    </w:p>
    <w:p>
      <w:r><w:t xml:space="preserve">Bài đọc kiểm thử dấu tiếng Việt (Ư, Ơ, Đ, ệ, ậ), chữ </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>in đậm</w:t></w:r>
      <w:r><w:t xml:space="preserve">, chữ </w:t></w:r>
      <w:r><w:rPr><w:i/></w:rPr><w:t>in nghiêng</w:t></w:r>
      <w:r><w:t xml:space="preserve">, liên kết </w:t></w:r>
      <w:hyperlink r:id="rIdSafeLink"><w:r><w:t>Tài liệu Next.js</w:t></w:r></w:hyperlink>
      <w:r><w:t xml:space="preserve"> và </w:t></w:r>
      <w:hyperlink r:id="rIdUnsafeLink"><w:r><w:t>Link bị chặn</w:t></w:r></w:hyperlink>
      <w:commentRangeStart w:id="0"/>
      <w:r><w:t>.</w:t></w:r>
      <w:commentRangeEnd w:id="0"/>
      <w:r><w:commentReference w:id="0"/></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>1.1. Danh sách đa cấp</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Tầng giao tiếp API Contract-First</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Xác thực JWT qua HttpOnly Cookie</w:t></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:tcPr><w:gridSpan w:val="3"/></w:tcPr><w:p><w:r><w:t>Bảng so sánh Kiến trúc</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Nhóm</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Công nghệ | Giao thức</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Ghi chú</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Backend</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Python 3.13 | Starlette</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Hỗ trợ Async I/O</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>
        <w:tc><w:p><w:r><w:t>PostgreSQL + pgvector</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Tìm kiếm ngữ nghĩa 384 chiều</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:p>
      <w:r><w:t xml:space="preserve">Duyệt nội dung: </w:t></w:r>
      <w:del w:id="1" w:author="GiangVien"><w:r><w:delText>NOI_DUNG_CU_DA_XOA_TRONG_TRACK_CHANGES</w:delText></w:r></w:del>
      <w:ins w:id="2" w:author="GiangVien"><w:r><w:t>Nội dung mới đã được cập nhật chuẩn xác.</w:t></w:r></w:ins>
    </w:p>
    <w:p>
      <w:r><w:t xml:space="preserve">Công thức toán: </w:t></w:r>
      <m:oMath><m:r><m:t>E = mc^2</m:t></m:r></m:oMath>
    </w:p>
    <w:p>
      <w:r><w:t>Chuỗi XSS: &lt;script&gt;alert('xss')&lt;/script&gt; phải được lọc sạch.</w:t></w:r>
    </w:p>
    <w:p>
      <w:r>
        <w:drawing>
          <wp:inline>
            <wp:extent cx="914400" cy="457200"/>
            <wp:docPr id="1" name="MinhHoa"/>
            <a:graphic>
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:pic>
                  <pic:nvPicPr><pic:cNvPr id="0" name="image1.png"/><pic:cNvPicPr/></pic:nvPicPr>
                  <pic:blipFill><a:blip r:embed="rIdImg1"/></pic:blipFill>
                  <pic:spPr/>
                </pic:pic>
              </a:graphicData>
            </a:graphic>
          </wp:inline>
        </w:drawing>
      </w:r>
    </w:p>
  </w:body>
</w:document>"""

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", root_rels_xml)
        zf.writestr("word/_rels/document.xml.rels", doc_rels_xml)
        zf.writestr("word/styles.xml", styles_xml)
        zf.writestr("word/numbering.xml", numbering_xml)
        zf.writestr("word/comments.xml", comments_xml)
        zf.writestr("word/document.xml", document_xml)
        zf.writestr("word/media/image1.png", png_bytes)
    return buf.getvalue()


def _register_vietnamese_fonts() -> tuple[str, str]:
    regular_path = _FONTS_DIR / "BeVietnamPro-Regular.ttf"
    bold_path = _FONTS_DIR / "BeVietnamPro-Bold.ttf"
    if regular_path.exists() and bold_path.exists():
        if "BeVietnamPro" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("BeVietnamPro", str(regular_path)))
        if "BeVietnamPro-Bold" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("BeVietnamPro-Bold", str(bold_path)))
        return "BeVietnamPro", "BeVietnamPro-Bold"
    return "Helvetica", "Helvetica-Bold"


def _build_challenging_digital_pdf_bytes() -> bytes:
    """Build a 4-page Vietnamese digital PDF with repeated headers, 2-column layout, table, image, and 1 scan page."""
    font_regular, font_bold = _register_vietnamese_fonts()
    sample_png = _create_solid_png(220, 90, (16, 185, 129))
    scan_page_png = _create_solid_png(360, 480, (226, 232, 240))

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4

    def _draw_header_footer(page_num: int) -> None:
        c.setFont(font_regular, 8.5)
        c.setFillColor(colors.grey)
        c.drawString(
            20 * mm, height - 12 * mm, "GIÁO TRÌNH MẪU — LMS AI STUDY ASSISTANT"
        )
        c.drawRightString(width - 20 * mm, 12 * mm, f"Trang {page_num} / 4")
        c.setFillColor(colors.black)

    # Page 1
    _draw_header_footer(1)
    y = height - 30 * mm
    c.setFont(font_bold, 18)
    c.drawString(20 * mm, y, "Tài liệu Đọc: Thiết kế Kiến trúc Modular Monolith")
    y -= 12 * mm
    c.setFont(font_regular, 10.5)
    for line in [
        "Kiến trúc Modular Monolith kết hợp Domain-Driven Design (DDD) giúp tổ chức mã nguồn rõ ràng.",
        "Học viên cần nắm vững 4 tầng: Domain, Application, Infrastructure và Presentation.",
    ]:
        c.drawString(20 * mm, y, line)
        y -= 6 * mm
    c.showPage()

    # Page 2: 2-column text + data table
    _draw_header_footer(2)
    y = height - 30 * mm
    c.setFont(font_bold, 14)
    c.drawString(20 * mm, y, "2. Bố cục hai cột và Bảng tổng hợp thông số")
    y -= 10 * mm

    left_col_lines = [
        "Cột bên trái — Ưu điểm triển khai:",
        "Việc giữ chung một tiến trình triển khai",
        "giúp loại bỏ độ trễ mạng giữa các dịch vụ,",
        "giảm phức tạp khi giao dịch cơ sở dữ liệu",
        "và tiết kiệm chi phí hạ tầng máy chủ.",
    ]
    right_col_lines = [
        "Cột bên phải — Thách thức cần kiểm soát:",
        "Đội ngũ phát triển phải tuân thủ nghiêm",
        "ngặt quy tắc ranh giới import bằng kiểm",
        "thử kiến trúc tự động để tránh tạo thành",
        "khối mã rối (Big Ball of Mud).",
    ]

    col_y = y
    for idx, text in enumerate(left_col_lines):
        c.setFont(font_bold if idx == 0 else font_regular, 10)
        c.drawString(20 * mm, col_y, text)
        col_y -= 6 * mm

    col_y = y
    for idx, text in enumerate(right_col_lines):
        c.setFont(font_bold if idx == 0 else font_regular, 10)
        c.drawString(115 * mm, col_y, text)
        col_y -= 6 * mm

    y = col_y - 12 * mm
    table_data = [
        ["Thông số", "Giá trị giới hạn", "Mục đích bảo vệ"],
        ["Dung lượng tệp", "Tối đa 10 MB", "Chống tràn RAM trên API"],
        ["Tỷ lệ nén DOCX", "Tối đa 100:1", "Phòng chống tấn công Zip Bomb"],
    ]
    tbl = Table(table_data, colWidths=[45 * mm, 45 * mm, 78 * mm])
    tbl.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, 0), font_bold),
                ("FONTNAME", (0, 1), (-1, -1), font_regular),
                ("FONTSIZE", (0, 0), (-1, -1), 9.5),
                ("GRID", (0, 0), (-1, -1), 0.6, colors.grey),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    _, tbl_h = tbl.wrapOn(c, width - 40 * mm, y)
    tbl.drawOn(c, 20 * mm, y - tbl_h)
    c.showPage()

    # Page 3: text + embedded PNG
    _draw_header_footer(3)
    y = height - 30 * mm
    c.setFont(font_regular, 10.5)
    c.drawString(
        20 * mm,
        y,
        "Trang này chứa cả văn bản chuẩn lẫn ảnh PNG nhúng để kiểm thử cảnh báo bỏ qua ảnh.",
    )
    c.drawImage(
        ImageReader(io.BytesIO(sample_png)),
        20 * mm,
        y - 40 * mm,
        width=65 * mm,
        height=28 * mm,
    )
    c.showPage()

    # Page 4: image-only scan page
    c.drawImage(
        ImageReader(io.BytesIO(scan_page_png)),
        25 * mm,
        40 * mm,
        width=160 * mm,
        height=210 * mm,
    )
    c.showPage()
    c.save()
    return buf.getvalue()


def _build_scanned_only_pdf_bytes() -> bytes:
    """Build a 2-page image-only scanned PDF with zero text layer."""
    scan_img = _create_solid_png(300, 400, (241, 245, 249))
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    for _ in range(2):
        c.drawImage(
            ImageReader(io.BytesIO(scan_img)),
            25 * mm,
            40 * mm,
            width=160 * mm,
            height=210 * mm,
        )
        c.showPage()
    c.save()
    return buf.getvalue()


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
    docx_bytes = _build_challenging_docx_bytes()

    result = converter.convert("mau-bai-doc-truong-hop-kho.docx", docx_bytes)

    assert result.stats.detected_format == "docx"
    assert result.stats.page_count == 0
    assert result.stats.word_count > 50
    assert result.stats.skipped_images == 1
    assert result.stats.skipped_scan_pages == 0

    assert "# Chương 1: Kiến trúc Hệ thống Phân tán" in result.markdown
    assert "## 1.1. Danh sách đa cấp" in result.markdown
    assert "**in đậm**" in result.markdown
    assert "*in nghiêng*" in result.markdown
    assert "[Tài liệu Next.js](https://nextjs.org/docs)" in result.markdown
    assert unicodedata.is_normalized("NFC", result.markdown)

    assert "Python 3.13 \\| Starlette" in result.markdown
    assert "| Backend |" in result.markdown
    assert "| --- |" in result.markdown

    assert "javascript:" not in result.markdown.lower()
    assert "<script" not in result.markdown.lower()
    assert "data:image" not in result.markdown.lower()
    assert "NOI_DUNG_CU_DA_XOA_TRONG_TRACK_CHANGES" not in result.markdown
    assert "Nội dung mới đã được cập nhật chuẩn xác." in result.markdown
    assert "GHI_CHU_NOI_BO_KHONG_DUOC_XUAT_HIEN" not in result.markdown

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
    pdf_bytes = _build_challenging_digital_pdf_bytes()

    result = converter.convert("mau-bai-doc-truong-hop-kho.pdf", pdf_bytes)

    assert result.stats.detected_format == "pdf"
    assert result.stats.page_count == 4
    assert result.stats.skipped_scan_pages == 1
    assert result.stats.skipped_images >= 1
    assert result.stats.word_count > 80
    assert unicodedata.is_normalized("NFC", result.markdown)

    assert "Modular Monolith" in result.markdown
    assert "Cột bên trái" in result.markdown
    assert "Cột bên phải" in result.markdown
    assert result.markdown.index(
        "tiết kiệm chi phí hạ tầng máy chủ"
    ) < result.markdown.index("Cột bên phải")
    assert "Zip Bomb" in result.markdown
    assert "GIÁO TRÌNH MẪU — LMS AI STUDY ASSISTANT" not in result.markdown
    assert "intentionally omitted" not in result.markdown.lower()

    joined_warnings = " ".join(result.warnings)
    assert "1/4 trang PDF dạng ảnh scan" in joined_warnings
    assert "hình ảnh nhúng" in joined_warnings


def test_reject_scanned_only_pdf():
    converter = DocumentConverter()
    scan_pdf = _build_scanned_only_pdf_bytes()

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

    await asyncio.sleep(0.25)
