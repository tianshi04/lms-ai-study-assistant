"""Infrastructure implementation for converting DOCX and Digital PDF documents to Markdown.

Provides strict pre-flight security validation (magic bytes, Zip Bomb protection,
OOXML structural checks, encrypted file rejection, and scanned PDF detection) along
with Unicode NFC normalization and XSS/HTML sanitization.
"""

from __future__ import annotations

import io
import logging
import re
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from typing import Any

import mammoth
import pymupdf
import pymupdf4llm
from bs4 import BeautifulSoup, Tag
from markdownify import markdownify as html_to_markdown

from src.modules.catalog.domain.constants import (
    DOCX_MAGIC_BYTES,
    DOCX_REQUIRED_ENTRIES,
    LEGACY_DOC_MAGIC_BYTES,
    LONG_READING_WARNING_CHARS,
    MAX_DOC_IMPORT_BYTES,
    MAX_DOCX_COMPRESSION_RATIO,
    MAX_DOCX_UNCOMPRESSED_BYTES,
    MAX_DOCX_ZIP_ENTRIES,
    MAX_GARBLED_CHAR_RATIO_WARN,
    MAX_IMPORTED_MARKDOWN_CHARS,
    MAX_PDF_IMPORT_PAGES,
    MAX_SCAN_PAGE_RATIO_REJECT,
    MIN_TEXT_CHARS_PER_PDF_PAGE,
    MIN_TOTAL_DOC_TEXT_CHARS,
    PDF_MAGIC_BYTES,
    RTF_MAGIC_BYTES,
)
from src.modules.catalog.domain.document_converter import (
    DocumentConversionResult,
    DocumentImportStats,
)

logger = logging.getLogger(__name__)

_SAFE_LINK_SCHEMES: tuple[str, ...] = ("http://", "https://", "mailto:", "#")
_DANGEROUS_HTML_TAGS: tuple[str, ...] = (
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "form",
    "input",
    "button",
    "img",
    "svg",
)
_MD_UNSAFE_LINK_RE = re.compile(
    r"\[([^\]]*)\]\(\s*(?:javascript|vbscript|data)\s*:[^)]*\)",
    re.IGNORECASE,
)
_RAW_DANGEROUS_TAG_BLOCK_RE = re.compile(
    r"<\s*(script|style|iframe|object|embed)\b[^>]*>.*?<\s*/\s*\1\s*>",
    re.IGNORECASE | re.DOTALL,
)
_RAW_DANGEROUS_TAG_OPEN_RE = re.compile(
    r"<\s*/?\s*(script|style|iframe|object|embed)\b[^>]*>",
    re.IGNORECASE,
)
_PYMUPDF_PICTURE_PLACEHOLDER_RE = re.compile(
    r"^\s*\*{0,2}==>\s*picture\s*\[[^\]]*\]\s*intentionally\s*omitted\s*<==\*{0,2}\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_FENCED_CODE_SPLIT_RE = re.compile(r"(```[\s\S]*?```)")
_MULTI_BLANK_LINES_RE = re.compile(r"\n{3,}")
_TRAILING_SPACES_RE = re.compile(r"[ \t]+$", re.MULTILINE)
_WORD_TOKEN_RE = re.compile(r"\S+")
_ENCRYPTED_DOCX_MARKERS: frozenset[str] = frozenset(
    {"EncryptedPackage", "EncryptionInfo"}
)
_OMML_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
_WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


class DocumentConverter:
    """Stateless converter from .docx and digital .pdf bytes to sanitized Markdown."""

    def convert(self, filename: str, file_bytes: bytes) -> DocumentConversionResult:
        """Validate, detect format, convert, and sanitize a document into Markdown."""
        if not file_bytes:
            raise ValueError("Tệp tải lên đang trống, không có dữ liệu để chuyển đổi.")

        if len(file_bytes) > MAX_DOC_IMPORT_BYTES:
            max_mb = MAX_DOC_IMPORT_BYTES // (1024 * 1024)
            raise ValueError(
                f"Dung lượng tệp vượt quá giới hạn tối đa {max_mb} MB cho một bài đọc."
            )

        detected = self._detect_format_by_magic_bytes(file_bytes)
        logger.info(
            "Converting document '%s' (detected=%s, size=%d bytes)",
            filename,
            detected,
            len(file_bytes),
        )

        if detected == "docx":
            return self._convert_docx(file_bytes)
        return self._convert_pdf(file_bytes)

    @staticmethod
    def _detect_format_by_magic_bytes(file_bytes: bytes) -> str:
        """Identify real file format using binary signatures rather than file extensions."""
        head = file_bytes[:16]
        if head.startswith(LEGACY_DOC_MAGIC_BYTES):
            raise ValueError(
                "Định dạng Word cũ (.doc) hoặc tệp Office đang mã hóa chưa được hỗ trợ. "
                "Vui lòng mở tệp trong Word/Google Docs và lưu lại dưới dạng .docx (không đặt mật khẩu)."
            )
        if head.startswith(RTF_MAGIC_BYTES):
            raise ValueError(
                "Định dạng văn bản RTF (.rtf) chưa được hỗ trợ. "
                "Vui lòng lưu lại tệp dưới dạng .docx hoặc .pdf văn bản chuẩn."
            )
        if head.startswith(PDF_MAGIC_BYTES):
            return "pdf"
        if head.startswith(DOCX_MAGIC_BYTES):
            return "docx"
        raise ValueError(
            "Định dạng tệp không hợp lệ. Hệ thống chỉ hỗ trợ tệp Word (.docx) "
            "và tệp PDF (.pdf) dạng văn bản chuẩn."
        )

    # -------------------------------------------------------------------------
    # DOCX Conversion Pipeline
    # -------------------------------------------------------------------------

    def _convert_docx(self, file_bytes: bytes) -> DocumentConversionResult:
        warnings: list[str] = []
        omml_count, deleted_revisions_count = self._validate_and_inspect_docx_archive(
            file_bytes
        )

        if deleted_revisions_count > 0:
            warnings.append(
                f"Đã tự động bỏ qua {deleted_revisions_count} đoạn văn bản đã xóa trong lịch sử sửa đổi (Track Changes)."
            )
        if omml_count > 0:
            warnings.append(
                f"Phát hiện {omml_count} công thức toán Word (OMML). "
                "Vui lòng kiểm tra lại và định dạng công thức bằng cú pháp LaTeX ($...$ hoặc $$...$$) nếu cần."
            )

        skipped_images = 0

        def _ignore_embedded_image(_image: Any) -> list[Any]:
            nonlocal skipped_images
            skipped_images += 1
            return []

        try:
            with io.BytesIO(file_bytes) as stream:
                result = mammoth.convert_to_html(
                    stream,
                    convert_image=_ignore_embedded_image,
                )
        except Exception as exc:
            logger.warning("Failed to parse DOCX content: %s", exc)
            raise ValueError(
                "Không thể đọc nội dung tệp Word (.docx). Tệp có thể bị hỏng hoặc không đúng chuẩn OOXML."
            ) from exc

        cleaned_html, stripped_unsafe_links = self._sanitize_and_normalize_html(
            result.value
        )

        raw_markdown = html_to_markdown(
            cleaned_html,
            heading_style="ATX",
            bullets="-",
            strip=list(_DANGEROUS_HTML_TAGS),
        )

        if skipped_images > 0:
            warnings.append(
                f"Đã bỏ qua {skipped_images} hình ảnh nhúng trong tệp Word "
                "(bài đọc chỉ trích xuất nội dung văn bản)."
            )
        if stripped_unsafe_links > 0:
            warnings.append(
                f"Đã vô hiệu hóa {stripped_unsafe_links} liên kết không an toàn trong tài liệu."
            )

        return self._finalize_result(
            raw_markdown=raw_markdown,
            detected_format="docx",
            page_count=0,
            skipped_images=skipped_images,
            skipped_scan_pages=0,
            warnings=warnings,
        )

    @staticmethod
    def _validate_and_inspect_docx_archive(file_bytes: bytes) -> tuple[int, int]:
        """Verify ZIP integrity, block Zip Bombs, validate OOXML structure, and inspect special elements."""
        try:
            zf = zipfile.ZipFile(io.BytesIO(file_bytes))
        except zipfile.BadZipFile as exc:
            raise ValueError(
                "Tệp .docx bị hỏng hoặc không phải cấu trúc gói Word chuẩn."
            ) from exc

        with zf:
            infos = zf.infolist()
            if len(infos) > MAX_DOCX_ZIP_ENTRIES:
                raise ValueError(
                    "Tệp .docx chứa quá nhiều thành phần bên trong và bị từ chối vì lý do an toàn."
                )

            entry_names = {info.filename for info in infos}
            if _ENCRYPTED_DOCX_MARKERS & entry_names:
                raise ValueError(
                    "Tệp Word đang được bảo vệ bằng mật khẩu. Vui lòng gỡ mật khẩu trước khi nhập."
                )

            if not DOCX_REQUIRED_ENTRIES.issubset(entry_names):
                raise ValueError(
                    "Tệp tải lên không phải tài liệu Word (.docx) hợp lệ "
                    "(thiếu cấu trúc văn bản OOXML chuẩn)."
                )

            total_uncompressed = 0
            for info in infos:
                if info.file_size < 0:
                    raise ValueError("Cấu trúc nén của tệp .docx không hợp lệ.")
                total_uncompressed += info.file_size
                if total_uncompressed > MAX_DOCX_UNCOMPRESSED_BYTES:
                    raise ValueError(
                        "Tệp .docx vượt quá giới hạn dung lượng giải nén an toàn (chống Zip Bomb)."
                    )
                if (
                    info.compress_size > 0
                    and (info.file_size / info.compress_size)
                    > MAX_DOCX_COMPRESSION_RATIO
                ):
                    raise ValueError(
                        "Tệp .docx có tỷ lệ nén bất thường và bị từ chối vì lý do bảo mật."
                    )

            omml_count = 0
            deleted_revisions_count = 0
            try:
                doc_xml_bytes = zf.read("word/document.xml")
                root = ET.fromstring(doc_xml_bytes)
                omml_tag = f"{{{_OMML_NS}}}oMath"
                del_tag = f"{{{_WORD_NS}}}del"
                for elem in root.iter():
                    if elem.tag == omml_tag:
                        omml_count += 1
                    elif elem.tag == del_tag:
                        deleted_revisions_count += 1
            except ET.ParseError as exc:
                raise ValueError(
                    "Nội dung XML bên trong tệp .docx bị lỗi cú pháp, không thể đọc."
                ) from exc

            return omml_count, deleted_revisions_count

    @staticmethod
    def _sanitize_and_normalize_html(html_content: str) -> tuple[str, int]:
        """Strip unsafe tags/links and flatten merged HTML tables so GFM Markdown stays clean."""
        soup = BeautifulSoup(html_content, "html.parser")

        for tag_name in _DANGEROUS_HTML_TAGS:
            for tag in soup.find_all(tag_name):
                tag.decompose()

        stripped_unsafe_links = 0
        for anchor in soup.find_all("a"):
            href_attr = anchor.get("href")
            href = str(href_attr).strip() if href_attr is not None else ""
            lower_href = href.lower()
            if href and not lower_href.startswith(_SAFE_LINK_SCHEMES):
                stripped_unsafe_links += 1
                anchor.unwrap()

        for table in soup.find_all("table"):
            DocumentConverter._flatten_html_table(soup, table)

        return str(soup), stripped_unsafe_links

    @staticmethod
    def _flatten_html_table(soup: BeautifulSoup, table: Tag) -> None:
        """Expand colspan/rowspan cells into a uniform rectangular grid for GFM Markdown."""
        rows = table.find_all("tr")
        if not rows:
            return

        grid: list[list[str | None]] = []
        max_cols = 0

        for r_idx, tr in enumerate(rows):
            while len(grid) <= r_idx:
                grid.append([])

            cells = tr.find_all(["th", "td"], recursive=False)
            if not cells:
                continue

            c_idx = 0
            for cell in cells:
                while c_idx < len(grid[r_idx]) and grid[r_idx][c_idx] is not None:
                    c_idx += 1

                colspan = _parse_positive_int(cell.get("colspan"), default=1)
                rowspan = _parse_positive_int(cell.get("rowspan"), default=1)
                cell_text = _extract_clean_table_cell_text(cell)

                for dr in range(rowspan):
                    target_row = r_idx + dr
                    while len(grid) <= target_row:
                        grid.append([])
                    while len(grid[target_row]) < c_idx + colspan:
                        grid[target_row].append(None)

                    for dc in range(colspan):
                        # Repeat rowspan values down rows, keep colspan continuation cells clean
                        grid[target_row][c_idx + dc] = cell_text if dc == 0 else ""

                c_idx += colspan
                max_cols = max(max_cols, c_idx)

        if not grid or max_cols == 0:
            return

        new_table = soup.new_tag("table")
        thead = soup.new_tag("thead")
        tbody = soup.new_tag("tbody")

        for r_idx, row_values in enumerate(grid):
            tr_tag = soup.new_tag("tr")
            cell_tag_name = "th" if r_idx == 0 else "td"
            for c in range(max_cols):
                raw_val = row_values[c] if c < len(row_values) else None
                cell_tag = soup.new_tag(cell_tag_name)
                cell_tag.string = raw_val if raw_val is not None else ""
                tr_tag.append(cell_tag)

            if r_idx == 0:
                thead.append(tr_tag)
            else:
                tbody.append(tr_tag)

        new_table.append(thead)
        if tbody.contents:
            new_table.append(tbody)
        table.replace_with(new_table)

    # -------------------------------------------------------------------------
    # PDF Conversion Pipeline (Digital PDF only; rejects Scanned PDFs)
    # -------------------------------------------------------------------------

    def _convert_pdf(self, file_bytes: bytes) -> DocumentConversionResult:
        warnings: list[str] = []

        try:
            doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        except Exception as exc:
            logger.warning("Failed to open PDF document: %s", exc)
            raise ValueError(
                "Không thể mở tệp PDF. Tệp có thể bị hỏng hoặc không đúng định dạng PDF chuẩn."
            ) from exc

        with doc:
            if doc.is_encrypted or doc.needs_pass:
                raise ValueError(
                    "Tệp PDF đang được bảo vệ bằng mật khẩu. Vui lòng gỡ mật khẩu trước khi nhập."
                )

            page_count = len(doc)
            if page_count == 0:
                raise ValueError("Tệp PDF không có trang nào.")

            if page_count > MAX_PDF_IMPORT_PAGES:
                raise ValueError(
                    f"Tệp PDF có {page_count} trang, vượt quá giới hạn tối đa "
                    f"{MAX_PDF_IMPORT_PAGES} trang cho một bài đọc. Vui lòng tách nhỏ tài liệu."
                )

            valid_pages: list[int] = []
            skipped_scan_pages = 0
            skipped_images = 0
            total_raw_chars = 0

            for page_idx in range(page_count):
                page = doc.load_page(page_idx)
                raw_text = str(page.get_text("text") or "").strip()
                page_images = page.get_images(full=False)
                skipped_images += len(page_images)
                total_raw_chars += len(raw_text)

                if len(raw_text) < MIN_TEXT_CHARS_PER_PDF_PAGE:
                    skipped_scan_pages += 1
                else:
                    valid_pages.append(page_idx)

            scan_ratio = skipped_scan_pages / page_count
            if (
                not valid_pages
                or scan_ratio >= MAX_SCAN_PAGE_RATIO_REJECT
                or total_raw_chars < MIN_TOTAL_DOC_TEXT_CHARS
            ):
                raise ValueError(
                    "Tệp PDF này là bản scan hoặc chỉ chứa hình ảnh (không có lớp văn bản chuẩn). "
                    "Hệ thống chỉ hỗ trợ tệp PDF văn bản chuẩn xuất trực tiếp từ Word, Google Docs hoặc LaTeX."
                )

            raw_markdown = self._extract_pdf_pages_to_markdown(doc, valid_pages)

        if skipped_scan_pages > 0:
            warnings.append(
                f"Đã bỏ qua {skipped_scan_pages}/{page_count} trang PDF dạng ảnh scan "
                "hoặc không có đủ văn bản chuẩn."
            )
        if skipped_images > 0:
            warnings.append(
                f"Đã bỏ qua {skipped_images} hình ảnh nhúng trong tệp PDF "
                "(bài đọc chỉ trích xuất nội dung văn bản)."
            )

        return self._finalize_result(
            raw_markdown=raw_markdown,
            detected_format="pdf",
            page_count=page_count,
            skipped_images=skipped_images,
            skipped_scan_pages=skipped_scan_pages,
            warnings=warnings,
        )

    @staticmethod
    def _extract_pdf_pages_to_markdown(
        doc: pymupdf.Document, valid_pages: list[int]
    ) -> str:
        """Convert selected digital PDF pages to Markdown using pymupdf4llm with safe fallback."""
        try:
            md_output = pymupdf4llm.to_markdown(
                doc,
                pages=valid_pages,
                header=False,
                footer=False,
                embed_images=False,
                write_images=False,
                use_ocr=False,
                force_ocr=False,
                show_progress=False,
                render_html_tables=False,
            )
            if isinstance(md_output, str) and md_output.strip():
                return md_output
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "pymupdf4llm conversion encountered an issue, extracting sorted text blocks: %s",
                exc,
            )

        # Safe text extraction when layout engine yields empty content on unusual PDFs
        page_chunks: list[str] = []
        for page_idx in valid_pages:
            page = doc.load_page(page_idx)
            text = str(page.get_text("text", sort=True) or "").strip()
            if text:
                page_chunks.append(text)
        return "\n\n".join(page_chunks)

    # -------------------------------------------------------------------------
    # Shared Post-Processing & Sanitization
    # -------------------------------------------------------------------------

    @staticmethod
    def _finalize_result(
        *,
        raw_markdown: str,
        detected_format: str,
        page_count: int,
        skipped_images: int,
        skipped_scan_pages: int,
        warnings: list[str],
    ) -> DocumentConversionResult:
        cleaned = _post_process_markdown(raw_markdown)

        if len(cleaned) < MIN_TOTAL_DOC_TEXT_CHARS:
            raise ValueError(
                "Không trích xuất được nội dung văn bản đáng kể nào từ tài liệu này."
            )

        garbled_ratio = _estimate_garbled_char_ratio(cleaned)
        if garbled_ratio > MAX_GARBLED_CHAR_RATIO_WARN:
            warnings.append(
                "Phát hiện dấu hiệu lỗi bảng mã font tiếng Việt cũ trong tài liệu. "
                "Vui lòng rà soát lại dấu và ký tự trong khung xem trước."
            )

        if len(cleaned) > MAX_IMPORTED_MARKDOWN_CHARS:
            cleaned = cleaned[:MAX_IMPORTED_MARKDOWN_CHARS].rstrip()
            warnings.append(
                f"Nội dung đã được cắt gọn ở giới hạn tối đa {MAX_IMPORTED_MARKDOWN_CHARS:,} ký tự."
            )
        elif len(cleaned) > LONG_READING_WARNING_CHARS:
            warnings.append(
                f"Bài đọc khá dài ({len(cleaned):,} ký tự). "
                "Bạn nên cân nhắc chia nhỏ thành nhiều bài đọc để học viên dễ theo dõi và trợ lý AI đọc hiệu quả hơn."
            )

        word_count = len(_WORD_TOKEN_RE.findall(cleaned))
        stats = DocumentImportStats(
            detected_format=detected_format,
            page_count=page_count,
            word_count=word_count,
            char_count=len(cleaned),
            skipped_images=skipped_images,
            skipped_scan_pages=skipped_scan_pages,
        )

        return DocumentConversionResult(
            markdown=cleaned,
            warnings=tuple(warnings),
            stats=stats,
        )


def _parse_positive_int(raw: Any, default: int = 1) -> int:
    if raw is None:
        return default
    try:
        parsed = int(str(raw).strip())
        return parsed if parsed > 0 else default
    except (TypeError, ValueError):
        return default


def _extract_clean_table_cell_text(cell: Tag) -> str:
    """Flatten nested paragraphs inside a table cell and escape Markdown pipe characters."""
    paragraphs = [
        " ".join(p.get_text(" ", strip=True).split())
        for p in cell.find_all(["p", "li"])
        if p.get_text(strip=True)
    ]
    if paragraphs:
        joined = "; ".join(paragraphs)
    else:
        joined = " ".join(cell.get_text(" ", strip=True).split())
    return joined.replace("|", "\\|")


def _post_process_markdown(raw_markdown: str) -> str:
    """Normalize Vietnamese Unicode (NFC), remove parser placeholders, and sanitize dangerous markup."""
    normalized = unicodedata.normalize("NFC", raw_markdown)
    normalized = normalized.replace("\x00", "")
    normalized = normalized.replace("\r\n", "\n").replace("\r", "\n")
    normalized = _PYMUPDF_PICTURE_PLACEHOLDER_RE.sub("", normalized)

    # Sanitize dangerous HTML tags and javascript: links outside fenced code blocks
    segments = _FENCED_CODE_SPLIT_RE.split(normalized)
    sanitized_segments: list[str] = []
    for idx, segment in enumerate(segments):
        if idx % 2 == 1:
            # Inside ```...``` fenced code block: preserve verbatim
            sanitized_segments.append(segment)
        else:
            part = _MD_UNSAFE_LINK_RE.sub(r"\1", segment)
            part = _RAW_DANGEROUS_TAG_BLOCK_RE.sub("", part)
            part = _RAW_DANGEROUS_TAG_OPEN_RE.sub("", part)
            sanitized_segments.append(part)

    cleaned = "".join(sanitized_segments)
    cleaned = _TRAILING_SPACES_RE.sub("", cleaned)
    cleaned = _MULTI_BLANK_LINES_RE.sub("\n\n", cleaned)
    return cleaned.strip()


def _estimate_garbled_char_ratio(text: str) -> float:
    """Detect replacement characters (U+FFFD) or private-use glyphs indicating legacy broken fonts."""
    if not text:
        return 0.0
    non_space = [ch for ch in text if not ch.isspace()]
    if not non_space:
        return 0.0
    garbled = sum(
        1 for ch in non_space if ch == "\ufffd" or ("\ue000" <= ch <= "\uf8ff")
    )
    return garbled / len(non_space)
