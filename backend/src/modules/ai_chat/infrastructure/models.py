from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from src.modules.ai_chat.domain.constants import (
    AGENT_ID_MAX_LENGTH,
    CONTEXT_KEY_MAX_LENGTH,
    PREVIEW_MAX_LENGTH,
    THREAD_TITLE_MAX_LENGTH,
)
from src.shared.infrastructure.database import Base


class AiChatThreadModel(Base):
    __tablename__ = "ai_chat_threads"
    __table_args__ = (
        Index(
            "ix_ai_chat_threads_user_agent_updated",
            "user_id",
            "agent_id",
            "context_key",
            "updated_at",
            "id",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    agent_id: Mapped[str] = mapped_column(
        String(AGENT_ID_MAX_LENGTH), nullable=False, index=True
    )
    context_key: Mapped[str] = mapped_column(
        String(CONTEXT_KEY_MAX_LENGTH), nullable=False, default="", server_default=""
    )
    title: Mapped[str] = mapped_column(String(THREAD_TITLE_MAX_LENGTH), nullable=False)
    last_message_preview: Mapped[str] = mapped_column(
        String(PREVIEW_MAX_LENGTH), nullable=False, default="", server_default=""
    )
    message_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    last_suggestions: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False, default=list, server_default="[]"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
        index=True,
    )


class AiChatMessageModel(Base):
    __tablename__ = "ai_chat_messages"
    __table_args__ = (
        Index(
            "ix_ai_chat_messages_thread_created",
            "thread_id",
            "created_at",
            "id",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    thread_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("ai_chat_threads.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    attachments_meta: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False, default=list
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
