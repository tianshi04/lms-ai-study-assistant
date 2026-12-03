"""Pure domain contracts for converting documents (DOCX / Digital PDF) into Markdown."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True, slots=True)
class DocumentImportStats:
    """Quantitative metrics extracted during document-to-Markdown conversion."""

    detected_format: str
    page_count: int
    word_count: int
    char_count: int
    skipped_images: int = 0
    skipped_scan_pages: int = 0


@dataclass(frozen=True, slots=True)
class DocumentConversionResult:
    """Result returned by a DocumentConverterPort implementation."""

    markdown: str
    warnings: tuple[str, ...]
    stats: DocumentImportStats


class DocumentConverterPort(Protocol):
    """Domain interface for converting uploaded DOCX/PDF bytes into sanitized Markdown."""

    def convert(self, filename: str, file_bytes: bytes) -> DocumentConversionResult:
        """Convert raw document bytes into clean Markdown with warnings and stats."""
        ...
