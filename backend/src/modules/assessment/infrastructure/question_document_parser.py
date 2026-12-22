"""Style-aware document parser and Excel template exporter for Question Bank import.

Supports .docx, .xlsx, .csv, and digital .pdf files with strict pre-flight security
checks (magic bytes, Zip Bomb protection, encrypted Office rejection, scanned PDF
detection, Unicode NFC normalization) while preserving instructor answer-key cues
(bold, underline, colored text, highlight, Excel cell colors, merged cells, and
trailing answer-key sections).
"""

from __future__ import annotations

import base64
import csv
import io
import logging
import re
import unicodedata
import zipfile
from dataclasses import dataclass, field
from typing import Any

import openpyxl
import pymupdf
import pymupdf4llm
from docx import Document as DocxDocument
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table as DocxTable
from docx.text.paragraph import Paragraph as DocxParagraph
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation
from PIL import Image, ImageOps

from src.modules.assessment.domain.constants import (
    ALLOWED_QUESTION_DIFFICULTIES,
    ALLOWED_QUESTION_TYPES,
    DEFAULT_QUESTION_TOPIC,
    MAX_EXCEL_IMPORT_ROWS,
    MAX_OOXML_COMPRESSION_RATIO,
    MAX_OOXML_UNCOMPRESSED_BYTES,
    MAX_OOXML_ZIP_ENTRIES,
    MAX_PDF_QUESTION_IMPORT_PAGES,
    MAX_QUESTION_IMPORT_FILE_BYTES,
    MAX_VISION_PDF_IMPORT_PAGES,
    VISION_IMAGE_JPEG_QUALITY,
    VISION_IMAGE_MAX_DIMENSION_PX,
    VISION_PDF_RENDER_DPI,
)
from src.modules.assessment.domain.entities import UnsupportedQuestionTypeError

logger = logging.getLogger(__name__)

_ZIP_MAGIC = b"PK\x03\x04"
_PDF_MAGIC = b"%PDF-"
_OLE2_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_JPEG_MAGIC = b"\xff\xd8\xff"
_WEBP_RIFF = b"RIFF"
_WEBP_TAG = b"WEBP"
_ENCRYPTED_OFFICE_ENTRIES: frozenset[str] = frozenset(
    {"EncryptedPackage", "EncryptionInfo"}
)
_OMML_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
_MIN_PDF_PAGE_CHARS = 25
_MAX_SCAN_PAGE_RATIO = 0.65

_SECTION_HEADING_RE = re.compile(
    r"^\s*(?:#{1,4}\s+|(?:chương|chuong|phần|phan|chủ đề|chu de|module|unit|chapter|part)\s+[\dIVXLCDM]+)",
    re.IGNORECASE,
)
_ANSWER_SHEET_NAME_RE = re.compile(
    r"^(?:đáp\s*án|dap\s*an|answer\s*key|answers|key)$",
    re.IGNORECASE,
)
_OPTION_LETTERS = ("A", "B", "C", "D", "E", "F")


@dataclass
class ParsedDocumentBlock:
    block_id: int
    source_ref: str
    section_heading: str
    text: str
    block_kind: str = (
        "PARAGRAPH"  # 'PARAGRAPH' | 'TABLE_ROW' | 'HEADING' | 'IMAGE_PAGE'
    )
    image_data_uri: str = ""


@dataclass
class ParsedQuestionDocument:
    detected_format: str
    sheet_names: list[str] = field(default_factory=list)
    active_sheets: list[str] = field(default_factory=list)
    header_row: str = ""
    blocks: list[ParsedDocumentBlock] = field(default_factory=list)
    answer_key_text: str = ""
    warnings: list[str] = field(default_factory=list)
    total_chars: int = 0
    estimated_item_count: int = 0
    omml_formula_count: int = 0


def _normalize_text(text: str) -> str:
    cleaned = unicodedata.normalize("NFC", text or "")
    cleaned = cleaned.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = re.sub(r"[ \t]+", " ", cleaned)
    return cleaned.strip()


def _is_notable_hex_color(hex_rgb: str | None) -> str | None:
    """Return normalized #RRGGBB if color is visually distinct from default black/white."""
    if not hex_rgb:
        return None
    raw = str(hex_rgb).strip().upper().lstrip("#")
    if len(raw) == 8:
        # ARGB format from openpyxl (e.g. FFFF0000 or 0000FF00); ignore unset 00000000
        if raw == "00000000":
            return None
        raw = raw[2:]
    if len(raw) != 6 or not re.fullmatch(r"[0-9A-F]{6}", raw):
        return None
    r, g, b = int(raw[0:2], 16), int(raw[2:4], 16), int(raw[4:6], 16)
    # Ignore pure/near black (default text) and pure/near white (default background)
    if max(r, g, b) < 45:
        return None
    if min(r, g, b) > 235:
        return None
    return f"#{raw}"


class QuestionDocumentParser:
    """Stateless, security-hardened parser for .docx, .xlsx, .csv, and digital .pdf."""

    def parse(
        self,
        filename: str,
        file_bytes: bytes,
        selected_sheets: list[str] | None = None,
    ) -> ParsedQuestionDocument:
        if not file_bytes:
            raise ValueError("Tệp tải lên đang trống, không có dữ liệu để xử lý.")

        if len(file_bytes) > MAX_QUESTION_IMPORT_FILE_BYTES:
            max_mb = MAX_QUESTION_IMPORT_FILE_BYTES // (1024 * 1024)
            raise ValueError(
                f"Dung lượng tệp vượt quá giới hạn tối đa {max_mb} MB cho một lần nhập."
            )

        detected = self._detect_format(filename, file_bytes)
        logger.info(
            "Parsing question document '%s' (format=%s, size=%d bytes)",
            filename,
            detected,
            len(file_bytes),
        )

        if detected == "docx":
            return self._parse_docx(file_bytes)
        if detected == "xlsx":
            return self._parse_xlsx(file_bytes, selected_sheets=selected_sheets or [])
        if detected == "csv":
            return self._parse_csv(file_bytes)
        if detected == "image":
            return self._parse_image(file_bytes)
        return self._parse_pdf(file_bytes)

    def _detect_format(self, filename: str, file_bytes: bytes) -> str:
        head = file_bytes[:16]
        if head.startswith(_OLE2_MAGIC):
            raise ValueError(
                "Định dạng Office cũ (.doc / .xls) hoặc tệp đang đặt mật khẩu chưa được hỗ trợ. "
                "Vui lòng lưu lại dưới dạng .docx hoặc .xlsx (không mã hóa)."
            )
        if head.startswith(_PDF_MAGIC):
            return "pdf"
        if head.startswith((_PNG_MAGIC, _JPEG_MAGIC)) or (
            head.startswith(_WEBP_RIFF) and head[8:12] == _WEBP_TAG
        ):
            return "image"
        if head.startswith(_ZIP_MAGIC):
            entries = self._validate_ooxml_zip(file_bytes)
            if "word/document.xml" in entries:
                return "docx"
            if "xl/workbook.xml" in entries:
                return "xlsx"
            raise ValueError(
                "Tệp nén không phải là tài liệu Word (.docx) hoặc Excel (.xlsx) hợp lệ."
            )

        lower_name = (filename or "").lower().strip()
        if lower_name.endswith((".csv", ".txt")):
            return "csv"

        raise ValueError(
            "Định dạng tệp không được hỗ trợ. Vui lòng chọn tệp Word (.docx), Excel (.xlsx), CSV (.csv), PDF (.pdf) hoặc Ảnh (.png, .jpg, .webp)."
        )

    @staticmethod
    def _validate_ooxml_zip(file_bytes: bytes) -> set[str]:
        try:
            with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
                infos = zf.infolist()
                if len(infos) > MAX_OOXML_ZIP_ENTRIES:
                    raise ValueError("Tệp Office chứa quá nhiều thành phần bất thường.")
                names = {info.filename for info in infos}
                if names & _ENCRYPTED_OFFICE_ENTRIES:
                    raise ValueError(
                        "Tệp Office đang được bảo vệ bằng mật khẩu. Vui lòng gỡ mật khẩu rồi tải lên lại."
                    )
                total_uncompressed = sum(info.file_size for info in infos)
                if total_uncompressed > MAX_OOXML_UNCOMPRESSED_BYTES:
                    raise ValueError(
                        "Dung lượng giải nén của tệp Office vượt ngưỡng an toàn cho phép."
                    )
                compressed_size = max(len(file_bytes), 1)
                if total_uncompressed / compressed_size > MAX_OOXML_COMPRESSION_RATIO:
                    raise ValueError(
                        "Tệp Office có tỷ lệ nén bất thường (nghi ngờ Zip Bomb)."
                    )
                return names
        except zipfile.BadZipFile as exc:
            raise ValueError(
                "Tệp Office bị hỏng hoặc không đúng chuẩn .docx/.xlsx."
            ) from exc

    # -------------------------------------------------------------------------
    # DOCX Parser (Style-aware: bold, underline, color, highlight, tables)
    # -------------------------------------------------------------------------

    def _parse_docx(self, file_bytes: bytes) -> ParsedQuestionDocument:
        warnings: list[str] = []
        omml_count = 0
        with zipfile.ZipFile(io.BytesIO(file_bytes)) as zf:
            if "word/document.xml" in zf.namelist():
                with zf.open("word/document.xml") as xml_stream:
                    raw_bytes = xml_stream.read(MAX_OOXML_UNCOMPRESSED_BYTES + 1)
                if len(raw_bytes) > MAX_OOXML_UNCOMPRESSED_BYTES:
                    raise ValueError(
                        "Nội dung giải nén của tệp Word vượt ngưỡng an toàn cho phép."
                    )
                raw_xml = raw_bytes.decode("utf-8", errors="ignore")
                omml_count = raw_xml.count(f"{{{_OMML_NS}}}") + raw_xml.count(
                    "<m:oMath"
                )

        if omml_count > 0:
            warnings.append(
                f"Phát hiện {omml_count} công thức toán Word (OMML). Vui lòng kiểm tra kỹ công thức ở bước xem trước."
            )

        try:
            doc = DocxDocument(io.BytesIO(file_bytes))
        except Exception as exc:
            raise ValueError(
                "Tệp Word (.docx) bị hỏng hoặc không đúng cấu trúc chuẩn."
            ) from exc
        raw_items: list[tuple[str, str, str]] = []  # (kind, source_ref, text)
        para_idx = 0
        table_idx = 0

        for child in doc.element.body.iterchildren():
            if isinstance(child, CT_P):
                para_idx += 1
                para = DocxParagraph(child, doc)
                styled_text = self._format_docx_paragraph(para)
                if not styled_text:
                    continue
                style_name = (para.style.name if para.style else "") or ""
                is_heading = style_name.lower().startswith("heading") or bool(
                    _SECTION_HEADING_RE.match(styled_text)
                )
                kind = "HEADING" if is_heading else "PARAGRAPH"
                raw_items.append((kind, f"Đoạn {para_idx}", styled_text))
            elif isinstance(child, CT_Tbl):
                table_idx += 1
                tbl = DocxTable(child, doc)
                for row_idx, row in enumerate(tbl.rows, start=1):
                    cells_text: list[str] = []
                    seen_tc_ids: set[int] = set()
                    for cell in row.cells:
                        tc = getattr(cell, "_tc", None)
                        tc_id = id(tc) if tc is not None else None
                        if tc_id is not None:
                            if tc_id in seen_tc_ids:
                                continue
                            seen_tc_ids.add(tc_id)
                        cell_parts = [
                            self._format_docx_paragraph(p) for p in cell.paragraphs
                        ]
                        joined = " ".join(p for p in cell_parts if p)
                        cells_text.append(joined)
                    if any(cells_text):
                        row_str = " | ".join(cells_text)
                        raw_items.append(
                            ("TABLE_ROW", f"Bảng {table_idx} - Dòng {row_idx}", row_str)
                        )

        return self._assemble_linear_document(
            detected_format="docx",
            raw_items=raw_items,
            warnings=warnings,
            omml_formula_count=omml_count,
        )

    @staticmethod
    def _format_docx_paragraph(para: DocxParagraph) -> str:
        runs = [r for r in para.runs if r.text]
        if not runs:
            return _normalize_text(para.text)

        non_ws_runs = [r for r in runs if r.text.strip()]
        all_bold = bool(non_ws_runs) and all(bool(r.bold) for r in non_ws_runs)

        parts: list[str] = []
        for run in runs:
            text = unicodedata.normalize("NFC", run.text)
            if not text.strip():
                parts.append(text)
                continue

            prefix_ws = text[: len(text) - len(text.lstrip())]
            suffix_ws = text[len(text.rstrip()) :]
            core = text.strip()

            if run.bold and not all_bold:
                core = f"**{core}**"
            if run.underline:
                core = f"<u>{core}</u>"

            color_rgb = (
                str(run.font.color.rgb)
                if run.font.color and run.font.color.rgb
                else None
            )
            notable_color = _is_notable_hex_color(color_rgb)
            if notable_color:
                core = f"[COLOR:{notable_color}]{core}[/COLOR]"

            if run.font.highlight_color is not None:
                hl_raw = getattr(
                    run.font.highlight_color, "name", str(run.font.highlight_color)
                )
                hl_name = hl_raw.split(".")[-1].split("(")[0].strip().lower()
                core = f"[HIGHLIGHT:{hl_name}]{core}[/HIGHLIGHT]"

            parts.append(f"{prefix_ws}{core}{suffix_ws}")

        return _normalize_text("".join(parts))

    # -------------------------------------------------------------------------
    # XLSX Parser (Merged cells, style cues, multi-sheet + answer key sheet)
    # -------------------------------------------------------------------------

    def _parse_xlsx(
        self, file_bytes: bytes, selected_sheets: list[str]
    ) -> ParsedQuestionDocument:
        warnings: list[str] = []
        try:
            wb = openpyxl.load_workbook(
                io.BytesIO(file_bytes),
                data_only=True,
                read_only=False,
            )
        except Exception as exc:
            raise ValueError(
                "Tệp Excel (.xlsx) bị hỏng hoặc không đúng cấu trúc chuẩn."
            ) from exc
        try:
            sheet_names = list(wb.sheetnames)
            if not sheet_names:
                raise ValueError("Tệp Excel không có trang tính (sheet) nào.")

            # Detect optional dedicated answer-key sheet
            answer_sheet_name = next(
                (s for s in sheet_names if _ANSWER_SHEET_NAME_RE.match(s.strip())),
                "",
            )
            requested = [s for s in selected_sheets if s in sheet_names]
            if requested:
                active_sheets = requested
            else:
                non_answer_sheets = [s for s in sheet_names if s != answer_sheet_name]
                active_sheets = non_answer_sheets or [sheet_names[0]]

            blocks: list[ParsedDocumentBlock] = []
            header_rows: list[str] = []
            remaining_row_budget = MAX_EXCEL_IMPORT_ROWS

            for sheet_name in active_sheets:
                if remaining_row_budget <= 0:
                    warnings.append(
                        f"Đã đạt giới hạn tối đa {MAX_EXCEL_IMPORT_ROWS} dòng dữ liệu; bỏ qua các trang tính còn lại."
                    )
                    break

                ws = wb[sheet_name]
                max_row = min(ws.max_row or 0, remaining_row_budget + 50)
                max_col = min(ws.max_column or 0, 30)
                if (ws.max_row or 0) > remaining_row_budget:
                    warnings.append(
                        f"Trang tính '{sheet_name}' có {ws.max_row} dòng; hệ thống chỉ đọc tối đa {remaining_row_budget} dòng."
                    )

                # Clamp merged cell expansion strictly to [1..max_row, 1..max_col] to prevent OOM DoS
                merged_values: dict[tuple[int, int], Any] = {}
                for merged_range in ws.merged_cells.ranges:
                    if merged_range.min_row > max_row or merged_range.min_col > max_col:
                        continue
                    master_val = ws.cell(
                        merged_range.min_row, merged_range.min_col
                    ).value
                    r_end = min(merged_range.max_row, max_row)
                    c_end = min(merged_range.max_col, max_col)
                    for r in range(merged_range.min_row, r_end + 1):
                        for c in range(merged_range.min_col, c_end + 1):
                            merged_values[(r, c)] = master_val

                rows_parsed: list[tuple[int, list[str]]] = []
                for r_idx in range(1, max_row + 1):
                    row_vals: list[str] = []
                    for c_idx in range(1, max_col + 1):
                        cell = ws.cell(r_idx, c_idx)
                        val = merged_values.get((r_idx, c_idx), cell.value)
                        row_vals.append(
                            self._format_excel_cell(val, cell, include_bold=r_idx > 1)
                        )
                    while row_vals and not row_vals[-1]:
                        row_vals.pop()
                    if any(row_vals):
                        rows_parsed.append((r_idx, row_vals))
                    if len(rows_parsed) >= remaining_row_budget + 1:
                        break

                if not rows_parsed:
                    continue

                header_idx = 0
                for idx, (_, cols) in enumerate(rows_parsed[:10]):
                    distinct_non_empty = {c for c in cols if c}
                    if len(distinct_non_empty) >= 2:
                        header_idx = idx
                        break

                sheet_header = " | ".join(rows_parsed[header_idx][1])
                if sheet_header and sheet_header not in header_rows:
                    header_rows.append(sheet_header)

                data_rows = rows_parsed[header_idx + 1 :]
                current_section = sheet_name

                if len(active_sheets) > 1:
                    blocks.append(
                        ParsedDocumentBlock(
                            block_id=len(blocks) + 1,
                            source_ref=f"Trang tính: {sheet_name}",
                            section_heading=sheet_name,
                            text=f"Trang tính: {sheet_name}",
                            block_kind="HEADING",
                        )
                    )

                for r_idx, cols in data_rows:
                    non_empty = [c for c in cols if c]
                    if len(non_empty) == 1 and _SECTION_HEADING_RE.match(non_empty[0]):
                        current_section = non_empty[0]
                        blocks.append(
                            ParsedDocumentBlock(
                                block_id=len(blocks) + 1,
                                source_ref=f"Dòng {r_idx} ({sheet_name})",
                                section_heading=current_section,
                                text=non_empty[0],
                                block_kind="HEADING",
                            )
                        )
                        continue

                    blocks.append(
                        ParsedDocumentBlock(
                            block_id=len(blocks) + 1,
                            source_ref=f"Dòng {r_idx} ({sheet_name})",
                            section_heading=current_section,
                            text=" | ".join(cols),
                            block_kind="TABLE_ROW",
                        )
                    )
                    remaining_row_budget -= 1
                    if remaining_row_budget <= 0:
                        break

            answer_key_text = ""
            if answer_sheet_name and answer_sheet_name not in active_sheets:
                ans_ws = wb[answer_sheet_name]
                ans_lines: list[str] = []
                for r_idx in range(1, min(ans_ws.max_row or 0, 500) + 1):
                    vals = [
                        _normalize_text(str(ans_ws.cell(r_idx, c_idx).value or ""))
                        for c_idx in range(1, min(ans_ws.max_column or 0, 15) + 1)
                    ]
                    while vals and not vals[-1]:
                        vals.pop()
                    if any(vals):
                        ans_lines.append(" | ".join(vals))
                answer_key_text = "\n".join(ans_lines)
        finally:
            wb.close()

        data_block_count = sum(1 for b in blocks if b.block_kind == "TABLE_ROW")
        if data_block_count == 0:
            raise ValueError("Các trang tính được chọn không chứa dữ liệu câu hỏi nào.")

        header_row = header_rows[0] if header_rows else ""
        if not blocks:
            raise ValueError(
                "Tệp CSV chỉ có dòng tiêu đề và không có dòng dữ liệu câu hỏi nào."
            )

        total_chars = sum(len(b.text) for b in blocks) + len(header_row)
        return ParsedQuestionDocument(
            detected_format="xlsx",
            sheet_names=sheet_names,
            active_sheets=active_sheets,
            header_row=header_row,
            blocks=blocks,
            answer_key_text=answer_key_text,
            warnings=warnings,
            total_chars=total_chars,
            estimated_item_count=data_block_count,
        )

    @staticmethod
    def _format_excel_cell(val: Any, cell: Any, *, include_bold: bool = True) -> str:
        if val is None:
            return ""
        text = _normalize_text(str(val))
        if not text:
            return ""

        # Preserve bold/underline/color/fill cues for cells that mark correct answers visually
        font = getattr(cell, "font", None)
        if font is not None:
            if include_bold and getattr(font, "bold", None):
                text = f"**{text}**"
            if getattr(font, "underline", None):
                text = f"<u>{text}</u>"
            font_color = getattr(font, "color", None)
            if font_color is not None and getattr(font_color, "type", None) == "rgb":
                notable = _is_notable_hex_color(getattr(font_color, "rgb", None))
                if notable:
                    text = f"[COLOR:{notable}]{text}[/COLOR]"

        fill = getattr(cell, "fill", None)
        if fill is not None and getattr(fill, "fill_type", None) == "solid":
            fg = getattr(fill, "fgColor", None)
            if fg is not None and getattr(fg, "type", None) == "rgb":
                notable_bg = _is_notable_hex_color(getattr(fg, "rgb", None))
                if notable_bg:
                    text = f"[BG:{notable_bg}]{text}[/BG]"

        return text

    # -------------------------------------------------------------------------
    # CSV Parser
    # -------------------------------------------------------------------------

    def _parse_csv(self, file_bytes: bytes) -> ParsedQuestionDocument:
        warnings: list[str] = []
        try:
            decoded = file_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            decoded = file_bytes.decode("cp1252", errors="replace")
            warnings.append(
                "Tệp CSV không dùng mã hóa UTF-8; một số ký tự tiếng Việt có thể cần kiểm tra lại."
            )

        sample = decoded[:4096]
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel

        reader = csv.reader(io.StringIO(decoded), dialect)
        rows_parsed: list[tuple[int, list[str]]] = []
        for r_idx, row in enumerate(reader, start=1):
            cleaned = [_normalize_text(c) for c in row]
            while cleaned and not cleaned[-1]:
                cleaned.pop()
            if any(cleaned):
                rows_parsed.append((r_idx, cleaned))
            if len(rows_parsed) >= MAX_EXCEL_IMPORT_ROWS + 1:
                warnings.append(
                    f"Tệp CSV vượt quá {MAX_EXCEL_IMPORT_ROWS} dòng; hệ thống chỉ đọc {MAX_EXCEL_IMPORT_ROWS} dòng đầu."
                )
                break

        if not rows_parsed:
            raise ValueError("Tệp CSV không có dữ liệu.")

        header_row = " | ".join(rows_parsed[0][1])
        blocks: list[ParsedDocumentBlock] = []
        for r_idx, cols in rows_parsed[1:]:
            blocks.append(
                ParsedDocumentBlock(
                    block_id=len(blocks) + 1,
                    source_ref=f"Dòng {r_idx}",
                    section_heading="",
                    text=" | ".join(cols),
                    block_kind="TABLE_ROW",
                )
            )

        if not blocks:
            raise ValueError(
                "Tệp CSV chỉ có dòng tiêu đề và không có dòng dữ liệu câu hỏi nào."
            )

        total_chars = sum(len(b.text) for b in blocks) + len(header_row)
        return ParsedQuestionDocument(
            detected_format="csv",
            header_row=header_row,
            blocks=blocks,
            warnings=warnings,
            total_chars=total_chars,
            estimated_item_count=len(blocks),
        )

    # -------------------------------------------------------------------------
    # Vision Lane: Direct Image & Scanned PDF Renderer (PyMuPDF + Pillow)
    # -------------------------------------------------------------------------

    @staticmethod
    def _encode_pil_image_to_jpeg_data_uri(img: Image.Image) -> str:
        transposed = ImageOps.exif_transpose(img)
        if transposed.mode in ("RGBA", "LA") or (
            transposed.mode == "P" and "transparency" in transposed.info
        ):
            rgba = transposed.convert("RGBA")
            background = Image.new("RGB", rgba.size, (255, 255, 255))
            background.paste(rgba, mask=rgba.getchannel("A"))
            rgb = background
        else:
            rgb = transposed.convert("RGB")
        if max(rgb.width, rgb.height) > VISION_IMAGE_MAX_DIMENSION_PX:
            rgb.thumbnail(
                (VISION_IMAGE_MAX_DIMENSION_PX, VISION_IMAGE_MAX_DIMENSION_PX),
                Image.Resampling.LANCZOS,
            )
        buf = io.BytesIO()
        rgb.save(buf, format="JPEG", quality=VISION_IMAGE_JPEG_QUALITY, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/jpeg;base64,{b64}"

    def _parse_image(self, file_bytes: bytes) -> ParsedQuestionDocument:
        try:
            with Image.open(io.BytesIO(file_bytes)) as img:
                img.verify()
            with Image.open(io.BytesIO(file_bytes)) as img:
                data_uri = self._encode_pil_image_to_jpeg_data_uri(img)
        except Exception as exc:
            raise ValueError(
                "Tệp hình ảnh bị hỏng hoặc không thể đọc được. Vui lòng tải lên ảnh PNG, JPG hoặc WEBP hợp lệ."
            ) from exc

        block = ParsedDocumentBlock(
            block_id=1,
            source_ref="Trang 1 (Ảnh)",
            section_heading="",
            text="Trang ảnh đề thi (đọc bằng Vision AI)",
            block_kind="IMAGE_PAGE",
            image_data_uri=data_uri,
        )
        return ParsedQuestionDocument(
            detected_format="image",
            blocks=[block],
            warnings=[
                "Đang sử dụng chế độ đọc thị giác (Vision AI) trực tiếp từ hình ảnh đề thi."
            ],
            total_chars=len(block.text),
            estimated_item_count=1,
        )

    # -------------------------------------------------------------------------
    # PDF Parser (Lane 1 Digital Text -> Automatic Lane 2 Vision Fallback for Scans)
    # -------------------------------------------------------------------------

    def _parse_pdf(self, file_bytes: bytes) -> ParsedQuestionDocument:
        warnings: list[str] = []
        try:
            doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        except Exception as exc:
            raise ValueError("Tệp PDF bị hỏng hoặc không thể đọc được.") from exc
        try:
            if doc.is_encrypted:
                raise ValueError(
                    "Tệp PDF đang đặt mật khẩu bảo vệ. Vui lòng gỡ mật khẩu rồi tải lên lại."
                )
            page_count = doc.page_count
            if page_count == 0:
                raise ValueError("Tệp PDF không có trang nào.")
            if page_count > MAX_PDF_QUESTION_IMPORT_PAGES:
                raise ValueError(
                    f"Tệp PDF có {page_count} trang, vượt quá giới hạn tối đa {MAX_PDF_QUESTION_IMPORT_PAGES} trang."
                )

            low_text_pages = 0
            for page_idx in range(page_count):
                txt = doc[page_idx].get_text("text") or ""
                if len(txt.strip()) < _MIN_PDF_PAGE_CHARS:
                    low_text_pages += 1

            if page_count > 0 and (low_text_pages / page_count) >= _MAX_SCAN_PAGE_RATIO:
                render_pages = min(page_count, MAX_VISION_PDF_IMPORT_PAGES)
                if page_count > MAX_VISION_PDF_IMPORT_PAGES:
                    warnings.append(
                        f"PDF scan có {page_count} trang; hệ thống tự động đọc thị giác {MAX_VISION_PDF_IMPORT_PAGES} trang đầu."
                    )
                warnings.append(
                    "Phát hiện PDF dạng ảnh scan — tự động chuyển sang chế độ đọc thị giác (Vision AI)."
                )
                image_blocks: list[ParsedDocumentBlock] = []
                for page_idx in range(render_pages):
                    pix = doc[page_idx].get_pixmap(dpi=VISION_PDF_RENDER_DPI)
                    with Image.open(io.BytesIO(pix.tobytes("png"))) as pil_img:
                        data_uri = self._encode_pil_image_to_jpeg_data_uri(pil_img)
                    image_blocks.append(
                        ParsedDocumentBlock(
                            block_id=page_idx + 1,
                            source_ref=f"Trang {page_idx + 1}",
                            section_heading="",
                            text=f"Trang {page_idx + 1} (PDF scan — đọc bằng Vision AI)",
                            block_kind="IMAGE_PAGE",
                            image_data_uri=data_uri,
                        )
                    )
                return ParsedQuestionDocument(
                    detected_format="pdf_scan",
                    blocks=image_blocks,
                    warnings=warnings,
                    total_chars=sum(len(b.text) for b in image_blocks),
                    estimated_item_count=len(image_blocks),
                )

            md_text = str(pymupdf4llm.to_markdown(doc))
        finally:
            doc.close()

        raw_items: list[tuple[str, str, str]] = []
        for idx, para in enumerate(re.split(r"\n{2,}", md_text), start=1):
            cleaned = _normalize_text(para)
            if not cleaned:
                continue
            is_heading = cleaned.startswith("#") or bool(
                _SECTION_HEADING_RE.match(cleaned)
            )
            raw_items.append(
                ("HEADING" if is_heading else "PARAGRAPH", f"Đoạn {idx}", cleaned)
            )

        return self._assemble_linear_document(
            detected_format="pdf",
            raw_items=raw_items,
            warnings=warnings,
            omml_formula_count=0,
        )

    # -------------------------------------------------------------------------
    # Shared Linear Assembly (100% Lossless, Format-Agnostic — Zero Regex Truncation)
    # -------------------------------------------------------------------------

    @staticmethod
    def _assemble_linear_document(
        detected_format: str,
        raw_items: list[tuple[str, str, str]],
        warnings: list[str],
        omml_formula_count: int,
    ) -> ParsedQuestionDocument:
        if not raw_items:
            raise ValueError("Không trích xuất được nội dung văn bản nào từ tệp.")

        # Preserve 100% of document blocks intact without regex truncation.
        # Trailing answer keys (in any format/language) are resolved directly by the LLM.
        blocks: list[ParsedDocumentBlock] = []
        current_section = ""

        for kind, source_ref, text in raw_items:
            if kind == "HEADING":
                current_section = re.sub(r"^#+\s*", "", text).strip()[:160]

            blocks.append(
                ParsedDocumentBlock(
                    block_id=len(blocks) + 1,
                    source_ref=source_ref,
                    section_heading=current_section,
                    text=text,
                    block_kind=kind,
                )
            )

        estimated_questions = max(1, len(blocks) // 6)
        total_chars = sum(len(b.text) for b in blocks)
        return ParsedQuestionDocument(
            detected_format=detected_format,
            blocks=blocks,
            answer_key_text="",
            warnings=warnings,
            total_chars=total_chars,
            estimated_item_count=estimated_questions,
            omml_formula_count=omml_formula_count,
        )


_EXCEL_FORMULA_PREFIXES: tuple[str, ...] = ("=", "+", "-", "@", "\t", "\r")


def _sanitize_excel_cell(value: str) -> str:
    """Neutralize Excel formula / DDE injection by prefixing dangerous leading characters."""
    if not value:
        return ""
    stripped = value.lstrip(" ")
    if value.startswith(_EXCEL_FORMULA_PREFIXES) or (
        stripped and stripped.startswith(_EXCEL_FORMULA_PREFIXES)
    ):
        return f"'{value}"
    return value


def export_questions_to_excel(
    title: str,
    questions: list[dict[str, Any]],
) -> tuple[str, bytes]:
    """Generate a standardized .xlsx template workbook for Question Bank items."""
    wb = openpyxl.Workbook()
    ws = wb.active
    if ws is None:
        ws = wb.create_sheet("NganHangCauHoi")
    else:
        ws.title = "NganHangCauHoi"

    headers = [
        "STT",
        "Nội dung câu hỏi",
        "Loại câu hỏi",
        "Độ khó",
        "Chủ đề",
        "Đáp án A",
        "Đáp án B",
        "Đáp án C",
        "Đáp án D",
        "Đáp án E",
        "Đáp án F",
        "Đáp án đúng",
        "Giải thích",
    ]
    ws.append(headers)

    header_fill = PatternFill(
        start_color="1D4ED8", end_color="1D4ED8", fill_type="solid"
    )
    header_font = Font(bold=True, color="FFFFFF", size=11)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(
            horizontal="center", vertical="center", wrap_text=True
        )

    ws.freeze_panes = "A2"

    for idx, q in enumerate(questions, start=1):
        q_type = str(q.get("question_type") or "SINGLE_CHOICE").upper()
        if q_type not in ALLOWED_QUESTION_TYPES:
            raise UnsupportedQuestionTypeError(q_type)
        difficulty = str(q.get("difficulty") or "MEDIUM").upper()
        if difficulty not in ALLOWED_QUESTION_DIFFICULTIES:
            difficulty = "MEDIUM"
        topic = _sanitize_excel_cell(
            str(q.get("topic") or DEFAULT_QUESTION_TOPIC).strip()
            or DEFAULT_QUESTION_TOPIC
        )
        text = _sanitize_excel_cell(str(q.get("text") or "").strip())
        explanation = _sanitize_excel_cell(str(q.get("explanation") or "").strip())
        options = list(q.get("options") or [])[: len(_OPTION_LETTERS)]

        option_texts = [""] * len(_OPTION_LETTERS)
        correct_letters: list[str] = []
        for opt_idx, opt in enumerate(options):
            option_texts[opt_idx] = _sanitize_excel_cell(
                str(opt.get("option_text") or "").strip()
            )
            if opt.get("is_correct"):
                correct_letters.append(_OPTION_LETTERS[opt_idx])

        row = [
            idx,
            text,
            q_type,
            difficulty,
            topic,
            *option_texts,
            ", ".join(correct_letters),
            explanation,
        ]
        ws.append(row)
        for col_idx in range(1, len(headers) + 1):
            ws.cell(row=idx + 1, column=col_idx).alignment = Alignment(
                vertical="top", wrap_text=True
            )

    # Add dropdown validations for Question Type (col C) & Difficulty (col D)
    last_row = max(len(questions) + 20, 50)
    dv_type = DataValidation(
        type="list",
        formula1='"SINGLE_CHOICE,MULTIPLE_CHOICE,TRUE_FALSE"',
        allow_blank=False,
    )
    dv_diff = DataValidation(
        type="list",
        formula1='"EASY,MEDIUM,HARD"',
        allow_blank=False,
    )
    ws.add_data_validation(dv_type)
    ws.add_data_validation(dv_diff)
    dv_type.add(f"C2:C{last_row}")
    dv_diff.add(f"D2:D{last_row}")

    col_widths = [6, 48, 18, 12, 20, 26, 26, 26, 26, 20, 20, 14, 38]
    for col_idx, width in enumerate(col_widths, start=1):
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", (title or "question_bank").strip())
    safe_slug = safe_slug.strip("_")[:60] or "question_bank"
    filename = f"{safe_slug}_questions.xlsx"

    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return filename, buf.getvalue()
