"""Domain entities and pure helpers for AI Chat History."""

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum

from src.modules.ai_chat.domain.constants import (
    DEFAULT_ATTACHMENT_FALLBACK_TITLE,
    PREVIEW_MAX_LENGTH,
    THREAD_TITLE_MAX_LENGTH,
)


class ChatMessageRole(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"


@dataclass(frozen=True)
class ChatAttachmentMeta:
    filename: str
    media_type: str
    kind: str  # "image" | "file"


@dataclass(frozen=True)
class ChatSuggestion:
    title: str
    message: str


@dataclass
class ChatThread:
    id: str
    user_id: str
    agent_id: str
    title: str
    context_key: str = ""
    last_message_preview: str = ""
    message_count: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None
    last_suggestions: list[ChatSuggestion] = field(default_factory=list)


@dataclass
class ChatMessage:
    id: str
    thread_id: str
    role: ChatMessageRole
    content: str
    attachments: list[ChatAttachmentMeta] = field(default_factory=list)
    created_at: datetime | None = None


def collapse_whitespace(value: str) -> str:
    return " ".join((value or "").split()).strip()


def clamp_text(value: str, max_length: int) -> str:
    cleaned = collapse_whitespace(value)
    if len(cleaned) <= max_length:
        return cleaned
    return f"{cleaned[: max_length - 1].rstrip()}…"


def derive_thread_title(
    user_message: str, attachments: Sequence[ChatAttachmentMeta] = ()
) -> str:
    cleaned = collapse_whitespace(user_message)
    if cleaned:
        return clamp_text(cleaned, THREAD_TITLE_MAX_LENGTH)
    if attachments:
        first_name = collapse_whitespace(attachments[0].filename)
        if first_name:
            return clamp_text(first_name, THREAD_TITLE_MAX_LENGTH)
    return DEFAULT_ATTACHMENT_FALLBACK_TITLE


def derive_message_preview(assistant_message: str, user_message: str) -> str:
    source = collapse_whitespace(assistant_message) or collapse_whitespace(user_message)
    return clamp_text(source, PREVIEW_MAX_LENGTH)
