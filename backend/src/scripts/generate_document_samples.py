"""Generate realistic challenging DOCX and PDF sample documents under docs/samples/ for manual QA.

Creates three test fixtures:
1. mau-bai-doc-truong-hop-kho.docx — OOXML Word document covering nested lists, Vietnamese
   diacritics, merged tables (colspan + rowspan + pipe chars), Track Changes (<w:del>/<w:ins>),
   comments, embedded PNG image, OMML math equation, unsafe javascript: link, and raw XSS text.
2. mau-bai-doc-truong-hop-kho.pdf — Multi-page Vietnamese digital PDF (BeVietnamPro font) with
   repeated headers/footers, 2-column layout, data table, embedded PNG image, and 1 scanned
   image-only page (hybrid PDF) to verify partial scan skipping & warnings.
3. mau-pdf-scan-bi-tu-choi.pdf — Pure image-only scanned PDF to verify automatic rejection.
"""

from __future__ import annotations

import io
import logging
import struct
import zipfile
import zlib
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Table, TableStyle

from src.shared.infrastructure.logging import setup_logging

logger = logging.getLogger(__name__)

REPO_ROOT = Path(__file__).resolve().parents[3]
SAMPLES_DIR = REPO_ROOT / "docs" / "samples"
FONTS_DIR = (
    REPO_ROOT
    / "backend"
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


def build_challenging_docx_bytes() -> bytes:
    """Build a valid OOXML .docx containing complex formatting and security edge cases."""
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
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/></w:style>
</w:styles>"""

    numbering_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl>
    <w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/><w:lvlText w:val="◦"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="2">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num>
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
      <w:r><w:t xml:space="preserve">Bài đọc này kiểm thử đầy đủ dấu tiếng Việt (Ư, Ơ, Đ, ệ, ậ, ữ, ỹ), chữ </w:t></w:r>
      <w:r><w:rPr><w:b/></w:rPr><w:t>in đậm</w:t></w:r>
      <w:r><w:t xml:space="preserve">, chữ </w:t></w:r>
      <w:r><w:rPr><w:i/></w:rPr><w:t>in nghiêng</w:t></w:r>
      <w:r><w:t xml:space="preserve">, liên kết hợp lệ </w:t></w:r>
      <w:hyperlink r:id="rIdSafeLink"><w:r><w:t>Tài liệu Next.js</w:t></w:r></w:hyperlink>
      <w:r><w:t xml:space="preserve"> và liên kết độc hại cần vô hiệu hóa: </w:t></w:r>
      <w:hyperlink r:id="rIdUnsafeLink"><w:r><w:t>Nhấn vào đây (link bị chặn)</w:t></w:r></w:hyperlink>
      <w:commentRangeStart w:id="0"/>
      <w:r><w:t>.</w:t></w:r>
      <w:commentRangeEnd w:id="0"/>
      <w:r><w:commentReference w:id="0"/></w:r>
    </w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>1.1. Danh sách đa cấp và Quy trình thực hiện</w:t></w:r>
    </w:p>

    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Tầng giao tiếp API Contract-First (ConnectRPC + Protobuf v3)</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Xác thực JWT qua HttpOnly Cookie (Layer 1)</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr>
      <w:r><w:t>Đẩy phạm vi truy vấn tổ chức xuống SQL (Layer 2)</w:t></w:r>
    </w:p>

    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>
      <w:r><w:t>Bước 1: Kiểm tra chữ ký nhị phân (Magic Bytes) và chống Zip Bomb.</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>
      <w:r><w:t>Bước 2: Chuyển đổi sang Markdown sạch và chuẩn hóa Unicode NFC.</w:t></w:r>
    </w:p>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>1.2. Bảng phức tạp có gộp ô ngang (colspan) và gộp ô dọc (rowspan)</w:t></w:r>
    </w:p>

    <w:tbl>
      <w:tr>
        <w:tc><w:tcPr><w:gridSpan w:val="3"/></w:tcPr><w:p><w:r><w:t>Bảng so sánh Kiến trúc Hệ thống (Gộp 3 cột)</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Nhóm</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Công nghệ | Giao thức</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Ghi chú triển khai</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Backend</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Python 3.13 | Starlette</w:t></w:r></w:p></w:tc>
        <w:tc>
          <w:p><w:r><w:t>Hỗ trợ Async I/O</w:t></w:r></w:p>
          <w:p><w:r><w:t>Đạt 95% độ phủ tầng Domain</w:t></w:r></w:p>
        </w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>
        <w:tc><w:p><w:r><w:t>PostgreSQL + pgvector</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Tìm kiếm ngữ nghĩa 384 chiều</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>

    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:t>1.3. Kiểm thử Track Changes, Công thức OMML, Ảnh nhúng và XSS</w:t></w:r>
    </w:p>

    <w:p>
      <w:r><w:t xml:space="preserve">Trạng thái duyệt nội dung: </w:t></w:r>
      <w:del w:id="1" w:author="GiangVien"><w:r><w:delText>NOI_DUNG_CU_DA_XOA_TRONG_TRACK_CHANGES</w:delText></w:r></w:del>
      <w:ins w:id="2" w:author="GiangVien"><w:r><w:t>Nội dung mới đã được cập nhật chuẩn xác.</w:t></w:r></w:ins>
    </w:p>

    <w:p>
      <w:r><w:t xml:space="preserve">Công thức toán Word (OMML): </w:t></w:r>
      <m:oMath><m:r><m:t>E = mc^2</m:t></m:r></m:oMath>
    </w:p>

    <w:p>
      <w:r><w:t>Kiểm thử chuỗi thẻ nguy hiểm: &lt;script&gt;alert('xss')&lt;/script&gt; phải được xử lý an toàn.</w:t></w:r>
    </w:p>

    <w:p>
      <w:r><w:t>Dưới đây là một hình ảnh PNG nhúng trong Word (hệ thống sẽ bỏ qua và hiển thị cảnh báo):</w:t></w:r>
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
    regular_path = FONTS_DIR / "BeVietnamPro-Regular.ttf"
    bold_path = FONTS_DIR / "BeVietnamPro-Bold.ttf"
    if regular_path.exists() and bold_path.exists():
        if "BeVietnamPro" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("BeVietnamPro", str(regular_path)))
        if "BeVietnamPro-Bold" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("BeVietnamPro-Bold", str(bold_path)))
        return "BeVietnamPro", "BeVietnamPro-Bold"
    return "Helvetica", "Helvetica-Bold"


def build_challenging_digital_pdf_bytes() -> bytes:
    """Build a multi-page Vietnamese digital PDF covering headers/footers, 2-column text, table, image, and 1 scan page."""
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

    # --- Trang 1: Tiêu đề, đoạn văn tiếng Việt, danh sách ---
    _draw_header_footer(1)
    y = height - 30 * mm
    c.setFont(font_bold, 18)
    c.drawString(20 * mm, y, "Tài liệu Đọc: Thiết kế Kiến trúc Modular Monolith")
    y -= 12 * mm

    c.setFont(font_bold, 13)
    c.drawString(20 * mm, y, "1. Tổng quan và Mục tiêu học tập")
    y -= 8 * mm

    c.setFont(font_regular, 10.5)
    p1_lines = [
        "Kiến trúc Modular Monolith kết hợp Domain-Driven Design (DDD) giúp hệ thống vừa dễ triển",
        "khai như một ứng dụng hợp nhất, vừa giữ được ranh giới rõ ràng giữa các miền nghiệp vụ.",
        "Học viên cần nắm vững cách tổ chức 4 tầng: Domain, Application, Infrastructure và Presentation.",
    ]
    for line in p1_lines:
        c.drawString(20 * mm, y, line)
        y -= 6 * mm

    y -= 4 * mm
    c.setFont(font_bold, 12)
    c.drawString(20 * mm, y, "Các nguyên tắc cốt lõi:")
    y -= 7 * mm

    c.setFont(font_regular, 10.5)
    bullets = [
        "- Tầng Domain hoàn toàn thuần khiết, không phụ thuộc ORM hay giao thức mạng.",
        "- Tầng Application điều phối Use Case và kiểm tra quyền sở hữu tài nguyên (ReBAC).",
        "- Giao tiếp giữa các phân hệ sử dụng Domain Event bất đồng bộ qua EventBus.",
        "- Bảo vệ dữ liệu đa tổ chức bằng kỹ thuật đẩy điều kiện SQL Scope Pushdown.",
    ]
    for item in bullets:
        c.drawString(24 * mm, y, item)
        y -= 6.5 * mm

    c.showPage()

    # --- Trang 2: Bố cục 2 cột (Multi-column) + Bảng dữ liệu ---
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
        c.drawString(110 * mm, col_y, text)
        col_y -= 6 * mm

    y = col_y - 12 * mm
    c.setFont(font_bold, 12)
    c.drawString(20 * mm, y, "Bảng đối chiếu các giới hạn nhập tài liệu:")
    y -= 6 * mm

    table_data = [
        ["Thông số", "Giá trị giới hạn", "Mục đích bảo vệ"],
        ["Dung lượng tệp", "Tối đa 10 MB", "Chống tràn RAM trên API"],
        ["Số trang PDF", "Tối đa 40 trang", "Chống timeout khi parse"],
        ["Tỷ lệ nén DOCX", "Tối đa 100:1", "Phòng chống tấn công Zip Bomb"],
    ]
    tbl = Table(table_data, colWidths=[45 * mm, 45 * mm, 78 * mm])
    tbl.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, 0), font_bold),
                ("FONTNAME", (0, 1), (-1, -1), font_regular),
                ("FONTSIZE", (0, 0), (-1, -1), 9.5),
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
                ("GRID", (0, 0), (-1, -1), 0.6, colors.grey),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    _, tbl_h = tbl.wrapOn(c, width - 40 * mm, y)
    tbl.drawOn(c, 20 * mm, y - tbl_h)

    c.showPage()

    # --- Trang 3: Văn bản kèm hình ảnh nhúng ---
    _draw_header_footer(3)
    y = height - 30 * mm
    c.setFont(font_bold, 14)
    c.drawString(20 * mm, y, "3. Xử lý tài liệu có hình ảnh minh họa xen kẽ")
    y -= 10 * mm

    c.setFont(font_regular, 10.5)
    c.drawString(
        20 * mm,
        y,
        "Trang này chứa cả văn bản chuẩn lẫn một ảnh PNG nhúng. Hệ thống sẽ trích xuất trọn vẹn",
    )
    y -= 6 * mm
    c.drawString(
        20 * mm,
        y,
        "phần chữ bên trên/dưới và bỏ qua ảnh nhúng kèm cảnh báo rõ ràng cho giảng viên.",
    )
    y -= 40 * mm

    c.drawImage(
        ImageReader(io.BytesIO(sample_png)), 20 * mm, y, width=65 * mm, height=28 * mm
    )
    y -= 10 * mm
    c.drawString(
        20 * mm,
        y,
        "Kết luận: Bài đọc sau khi chuyển đổi sẽ hiển thị trong khung xem trước để biên tập lại.",
    )
    c.showPage()

    # --- Trang 4: Trang scan chỉ có ảnh (không có text layer) ---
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


def build_scanned_only_pdf_bytes() -> bytes:
    """Build a 2-page image-only scanned PDF with zero text layer to test automatic rejection."""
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


def main() -> None:
    setup_logging()
    SAMPLES_DIR.mkdir(parents=True, exist_ok=True)

    docx_path = SAMPLES_DIR / "mau-bai-doc-truong-hop-kho.docx"
    pdf_path = SAMPLES_DIR / "mau-bai-doc-truong-hop-kho.pdf"
    scan_pdf_path = SAMPLES_DIR / "mau-pdf-scan-bi-tu-choi.pdf"

    docx_path.write_bytes(build_challenging_docx_bytes())
    pdf_path.write_bytes(build_challenging_digital_pdf_bytes())
    scan_pdf_path.write_bytes(build_scanned_only_pdf_bytes())

    logger.info(
        "Generated DOCX sample: %s (%d bytes)", docx_path, docx_path.stat().st_size
    )
    logger.info(
        "Generated Digital PDF sample: %s (%d bytes)", pdf_path, pdf_path.stat().st_size
    )
    logger.info(
        "Generated Scanned PDF rejection sample: %s (%d bytes)",
        scan_pdf_path,
        scan_pdf_path.stat().st_size,
    )


if __name__ == "__main__":
    main()
