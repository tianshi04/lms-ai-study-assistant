"""PostgreSQL / SQLAlchemy repository implementation for AI Chat History."""

import base64
from datetime import UTC, datetime

from sqlalchemy import and_, delete, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.ai_chat.domain import (
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
    AiChatRepository,
    ChatAttachmentMeta,
    ChatMessage,
    ChatMessageRole,
    ChatSuggestion,
    ChatThread,
)
from src.modules.ai_chat.infrastructure.models import (
    AiChatMessageModel,
    AiChatThreadModel,
)


def _encode_cursor(updated_at: datetime, thread_id: str) -> str:
    raw = f"{updated_at.astimezone(UTC).isoformat()}|{thread_id}".encode()
    return base64.urlsafe_b64encode(raw).decode("ascii")


def _decode_cursor(token: str) -> tuple[datetime, str] | None:
    if not token:
        return None
    try:
        raw = base64.urlsafe_b64decode(token.encode("ascii")).decode("utf-8")
        iso_str, thread_id = raw.split("|", 1)
        dt = datetime.fromisoformat(iso_str)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        if not thread_id:
            return None
        return dt.astimezone(UTC), thread_id
    except (ValueError, UnicodeDecodeError):
        return None


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


class PostgresAiChatRepository(AiChatRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _to_thread_domain(self, model: AiChatThreadModel) -> ChatThread:
        suggestions = [
            ChatSuggestion(
                title=str(item.get("title", "")),
                message=str(item.get("message", "")),
            )
            for item in (model.last_suggestions or [])
            if isinstance(item, dict) and item.get("title") and item.get("message")
        ]
        return ChatThread(
            id=model.id,
            user_id=model.user_id,
            agent_id=model.agent_id,
            context_key=model.context_key,
            title=model.title,
            last_message_preview=model.last_message_preview,
            message_count=model.message_count,
            created_at=_ensure_utc(model.created_at),
            updated_at=_ensure_utc(model.updated_at),
            last_suggestions=suggestions,
        )

    def _to_message_domain(self, model: AiChatMessageModel) -> ChatMessage:
        role = (
            ChatMessageRole.USER
            if model.role == ChatMessageRole.USER.value
            else ChatMessageRole.ASSISTANT
        )
        attachments = [
            ChatAttachmentMeta(
                filename=str(item.get("filename", "")),
                media_type=str(item.get("media_type", "")),
                kind=str(item.get("kind", "file")),
            )
            for item in (model.attachments_meta or [])
            if isinstance(item, dict)
        ]
        return ChatMessage(
            id=model.id,
            thread_id=model.thread_id,
            role=role,
            content=model.content,
            attachments=attachments,
            created_at=_ensure_utc(model.created_at),
        )

    def _serialize_attachments(
        self, attachments: list[ChatAttachmentMeta]
    ) -> list[dict[str, str]]:
        return [
            {
                "filename": att.filename,
                "media_type": att.media_type,
                "kind": att.kind,
            }
            for att in attachments
        ]

    async def list_threads(
        self,
        user_id: str,
        agent_id: str,
        context_key: str = "",
        page_size: int = DEFAULT_PAGE_SIZE,
        page_token: str = "",
    ) -> tuple[list[ChatThread], str]:
        safe_size = max(1, min(page_size or DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE))
        stmt = select(AiChatThreadModel).where(
            AiChatThreadModel.user_id == user_id,
            AiChatThreadModel.agent_id == agent_id,
        )
        if context_key:
            stmt = stmt.where(AiChatThreadModel.context_key == context_key)

        cursor = _decode_cursor(page_token)
        if cursor is not None:
            cursor_updated_at, cursor_id = cursor
            stmt = stmt.where(
                or_(
                    AiChatThreadModel.updated_at < cursor_updated_at,
                    and_(
                        AiChatThreadModel.updated_at == cursor_updated_at,
                        AiChatThreadModel.id < cursor_id,
                    ),
                )
            )

        stmt = stmt.order_by(
            AiChatThreadModel.updated_at.desc(),
            AiChatThreadModel.id.desc(),
        ).limit(safe_size + 1)

        result = await self._session.execute(stmt)
        rows = list(result.scalars().all())
        has_more = len(rows) > safe_size
        page_rows = rows[:safe_size]

        next_token = ""
        if has_more and page_rows:
            last = page_rows[-1]
            last_updated = _ensure_utc(last.updated_at) or datetime.now(UTC)
            next_token = _encode_cursor(last_updated, last.id)

        return [self._to_thread_domain(r) for r in page_rows], next_token

    async def get_thread(self, thread_id: str) -> ChatThread | None:
        stmt = select(AiChatThreadModel).where(AiChatThreadModel.id == thread_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_thread_domain(model) if model else None

    async def list_messages(self, thread_id: str) -> list[ChatMessage]:
        stmt = (
            select(AiChatMessageModel)
            .where(AiChatMessageModel.thread_id == thread_id)
            .order_by(
                AiChatMessageModel.created_at.asc(),
                AiChatMessageModel.id.asc(),
            )
        )
        result = await self._session.execute(stmt)
        return [self._to_message_domain(row) for row in result.scalars().all()]

    async def create_thread_with_turn(
        self,
        thread: ChatThread,
        user_message: ChatMessage,
        assistant_message: ChatMessage,
    ) -> tuple[ChatThread, ChatMessage, ChatMessage]:
        now = thread.created_at or datetime.now(UTC)
        thread_model = AiChatThreadModel(
            id=thread.id,
            user_id=thread.user_id,
            agent_id=thread.agent_id,
            context_key=thread.context_key,
            title=thread.title,
            last_message_preview=thread.last_message_preview,
            message_count=2,
            created_at=now,
            updated_at=thread.updated_at or now,
        )
        user_model = AiChatMessageModel(
            id=user_message.id,
            thread_id=thread.id,
            role=ChatMessageRole.USER.value,
            content=user_message.content,
            attachments_meta=self._serialize_attachments(user_message.attachments),
            created_at=user_message.created_at or now,
        )
        assistant_model = AiChatMessageModel(
            id=assistant_message.id,
            thread_id=thread.id,
            role=ChatMessageRole.ASSISTANT.value,
            content=assistant_message.content,
            attachments_meta=[],
            created_at=assistant_message.created_at or now,
        )
        self._session.add(thread_model)
        await self._session.flush()
        self._session.add_all([user_model, assistant_model])
        await self._session.flush()
        return (
            self._to_thread_domain(thread_model),
            self._to_message_domain(user_model),
            self._to_message_domain(assistant_model),
        )

    async def append_turn(
        self,
        thread_id: str,
        user_message: ChatMessage,
        assistant_message: ChatMessage,
        last_message_preview: str,
        updated_at: datetime,
    ) -> tuple[ChatThread, ChatMessage, ChatMessage]:
        stmt = select(AiChatThreadModel).where(AiChatThreadModel.id == thread_id)
        result = await self._session.execute(stmt)
        thread_model = result.scalar_one_or_none()
        if thread_model is None:
            raise LookupError("Không tìm thấy cuộc trò chuyện")

        user_model = AiChatMessageModel(
            id=user_message.id,
            thread_id=thread_id,
            role=ChatMessageRole.USER.value,
            content=user_message.content,
            attachments_meta=self._serialize_attachments(user_message.attachments),
            created_at=user_message.created_at or updated_at,
        )
        assistant_model = AiChatMessageModel(
            id=assistant_message.id,
            thread_id=thread_id,
            role=ChatMessageRole.ASSISTANT.value,
            content=assistant_message.content,
            attachments_meta=[],
            created_at=assistant_message.created_at or updated_at,
        )
        thread_model.last_message_preview = last_message_preview
        thread_model.message_count = int(thread_model.message_count or 0) + 2
        thread_model.last_suggestions = []
        thread_model.updated_at = updated_at

        self._session.add_all([user_model, assistant_model])
        await self._session.flush()
        return (
            self._to_thread_domain(thread_model),
            self._to_message_domain(user_model),
            self._to_message_domain(assistant_model),
        )

    async def delete_thread(self, thread_id: str) -> bool:
        # Explicitly remove messages first for SQLite unit-test compatibility where FK cascades may be off.
        await self._session.execute(
            delete(AiChatMessageModel).where(AiChatMessageModel.thread_id == thread_id)
        )
        res = await self._session.execute(
            delete(AiChatThreadModel).where(AiChatThreadModel.id == thread_id)
        )
        await self._session.flush()
        return (getattr(res, "rowcount", 0) or 0) > 0

    async def update_thread_title(self, thread_id: str, title: str) -> ChatThread:
        stmt = select(AiChatThreadModel).where(AiChatThreadModel.id == thread_id)
        result = await self._session.execute(stmt)
        thread_model = result.scalar_one_or_none()
        if thread_model is None:
            raise LookupError("Không tìm thấy cuộc trò chuyện")
        preserved_updated_at = thread_model.updated_at
        await self._session.execute(
            update(AiChatThreadModel)
            .where(AiChatThreadModel.id == thread_id)
            .values(title=title, updated_at=preserved_updated_at)
        )
        await self._session.flush()
        domain = self._to_thread_domain(thread_model)
        domain.title = title
        domain.updated_at = _ensure_utc(preserved_updated_at)
        return domain

    async def update_thread_suggestions(
        self, thread_id: str, suggestions: list[ChatSuggestion]
    ) -> ChatThread:
        stmt = select(AiChatThreadModel).where(AiChatThreadModel.id == thread_id)
        result = await self._session.execute(stmt)
        thread_model = result.scalar_one_or_none()
        if thread_model is None:
            raise LookupError("Không tìm thấy cuộc trò chuyện")
        preserved_updated_at = thread_model.updated_at
        serialized = [{"title": s.title, "message": s.message} for s in suggestions]
        await self._session.execute(
            update(AiChatThreadModel)
            .where(AiChatThreadModel.id == thread_id)
            .values(last_suggestions=serialized, updated_at=preserved_updated_at)
        )
        await self._session.flush()
        domain = self._to_thread_domain(thread_model)
        domain.last_suggestions = list(suggestions)
        domain.updated_at = _ensure_utc(preserved_updated_at)
        return domain
