"""Application use cases for AI Chat History."""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from uuid6 import uuid7

from src.modules.ai_chat.domain import (
    ALLOWED_AGENT_IDS,
    ATTACHMENT_FILENAME_MAX_LENGTH,
    ATTACHMENT_KIND_MAX_LENGTH,
    ATTACHMENT_MEDIA_TYPE_MAX_LENGTH,
    CONTEXT_KEY_MAX_LENGTH,
    DEFAULT_PAGE_SIZE,
    MAX_ATTACHMENTS_PER_MESSAGE,
    MAX_MESSAGE_CONTENT_LENGTH,
    MAX_PAGE_SIZE,
    MAX_SUGGESTIONS_PER_THREAD,
    SUGGESTION_MESSAGE_MAX_LENGTH,
    SUGGESTION_TITLE_MAX_LENGTH,
    THREAD_TITLE_MAX_LENGTH,
    AiChatRepository,
    ChatAttachmentMeta,
    ChatMessage,
    ChatMessageRole,
    ChatSuggestion,
    ChatThread,
    clamp_text,
    derive_message_preview,
    derive_thread_title,
)
from src.modules.ai_chat.infrastructure.repository import PostgresAiChatRepository
from src.shared.infrastructure.database import async_session_scope


def _validate_agent_id(agent_id: str) -> str:
    cleaned = (agent_id or "").strip()
    if cleaned not in ALLOWED_AGENT_IDS:
        raise ValueError("Mã trợ lý AI không hợp lệ")
    return cleaned


def _normalize_context_key(context_key: str) -> str:
    cleaned = (context_key or "").strip()
    if len(cleaned) > CONTEXT_KEY_MAX_LENGTH:
        raise ValueError("Mã ngữ cảnh vượt quá độ dài cho phép")
    return cleaned


def _sanitize_attachments(
    attachments: Sequence[ChatAttachmentMeta],
) -> list[ChatAttachmentMeta]:
    result: list[ChatAttachmentMeta] = []
    for item in attachments[:MAX_ATTACHMENTS_PER_MESSAGE]:
        filename = clamp_text(item.filename, ATTACHMENT_FILENAME_MAX_LENGTH)
        if not filename:
            continue
        media_type = clamp_text(item.media_type, ATTACHMENT_MEDIA_TYPE_MAX_LENGTH)
        kind_raw = (item.kind or "file").strip().lower()
        kind = kind_raw if kind_raw in {"image", "file"} else "file"
        result.append(
            ChatAttachmentMeta(
                filename=filename,
                media_type=media_type,
                kind=kind[:ATTACHMENT_KIND_MAX_LENGTH],
            )
        )
    return result


class AiChatUseCase:
    def __init__(self, repo: AiChatRepository | None = None) -> None:
        self._repo = repo

    async def list_threads(
        self,
        user_id: str,
        agent_id: str,
        context_key: str = "",
        page_size: int = DEFAULT_PAGE_SIZE,
        page_token: str = "",
    ) -> tuple[list[ChatThread], str]:
        if not user_id:
            raise PermissionError("Vui lòng đăng nhập để xem lịch sử trò chuyện")
        safe_agent_id = _validate_agent_id(agent_id)
        safe_context = _normalize_context_key(context_key)
        safe_size = max(1, min(page_size or DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE))

        if self._repo is not None:
            return await self._repo.list_threads(
                user_id=user_id,
                agent_id=safe_agent_id,
                context_key=safe_context,
                page_size=safe_size,
                page_token=(page_token or "").strip(),
            )

        async with async_session_scope() as session:
            repo = PostgresAiChatRepository(session)
            return await repo.list_threads(
                user_id=user_id,
                agent_id=safe_agent_id,
                context_key=safe_context,
                page_size=safe_size,
                page_token=(page_token or "").strip(),
            )

    async def get_thread_messages(
        self,
        user_id: str,
        thread_id: str,
    ) -> tuple[ChatThread, list[ChatMessage]]:
        if not user_id:
            raise PermissionError("Vui lòng đăng nhập để xem lịch sử trò chuyện")
        cleaned_id = (thread_id or "").strip()
        if not cleaned_id:
            raise ValueError("Mã cuộc trò chuyện không được để trống")

        if self._repo is not None:
            return await self._get_thread_messages_impl(self._repo, user_id, cleaned_id)

        async with async_session_scope() as session:
            repo = PostgresAiChatRepository(session)
            return await self._get_thread_messages_impl(repo, user_id, cleaned_id)

    async def _get_thread_messages_impl(
        self,
        repo: AiChatRepository,
        user_id: str,
        thread_id: str,
    ) -> tuple[ChatThread, list[ChatMessage]]:
        thread = await repo.get_thread(thread_id)
        if thread is None:
            raise LookupError("Không tìm thấy cuộc trò chuyện")
        if thread.user_id != user_id:
            raise PermissionError("Bạn không có quyền truy cập cuộc trò chuyện này")
        messages = await repo.list_messages(thread_id)
        return thread, messages

    async def save_turn(
        self,
        user_id: str,
        agent_id: str,
        user_message: str,
        assistant_message: str,
        thread_id: str = "",
        context_key: str = "",
        user_attachments: Sequence[ChatAttachmentMeta] = (),
    ) -> tuple[ChatThread, ChatMessage, ChatMessage]:
        if not user_id:
            raise PermissionError("Vui lòng đăng nhập để lưu lịch sử trò chuyện")

        safe_agent_id = _validate_agent_id(agent_id)
        safe_context = _normalize_context_key(context_key)
        clean_attachments = _sanitize_attachments(user_attachments)

        clean_user = (user_message or "").strip()
        clean_assistant = (assistant_message or "").strip()

        if not clean_user and not clean_attachments:
            raise ValueError("Tin nhắn người dùng không được để trống")
        if not clean_assistant:
            raise ValueError("Phản hồi của trợ lý không được để trống")

        if len(clean_user) > MAX_MESSAGE_CONTENT_LENGTH:
            clean_user = clean_user[:MAX_MESSAGE_CONTENT_LENGTH]
        if len(clean_assistant) > MAX_MESSAGE_CONTENT_LENGTH:
            clean_assistant = clean_assistant[:MAX_MESSAGE_CONTENT_LENGTH]

        cleaned_thread_id = (thread_id or "").strip()

        if self._repo is not None:
            return await self._save_turn_impl(
                self._repo,
                user_id=user_id,
                agent_id=safe_agent_id,
                context_key=safe_context,
                thread_id=cleaned_thread_id,
                user_message=clean_user,
                assistant_message=clean_assistant,
                attachments=clean_attachments,
            )

        async with async_session_scope() as session:
            repo = PostgresAiChatRepository(session)
            return await self._save_turn_impl(
                repo,
                user_id=user_id,
                agent_id=safe_agent_id,
                context_key=safe_context,
                thread_id=cleaned_thread_id,
                user_message=clean_user,
                assistant_message=clean_assistant,
                attachments=clean_attachments,
            )

    async def _save_turn_impl(
        self,
        repo: AiChatRepository,
        user_id: str,
        agent_id: str,
        context_key: str,
        thread_id: str,
        user_message: str,
        assistant_message: str,
        attachments: list[ChatAttachmentMeta],
    ) -> tuple[ChatThread, ChatMessage, ChatMessage]:
        now = datetime.now(UTC)
        # Ensure assistant timestamp sorts strictly after user message
        assistant_ts = now + timedelta(milliseconds=1)
        preview = derive_message_preview(assistant_message, user_message)

        if thread_id:
            existing = await repo.get_thread(thread_id)
            if existing is None:
                raise LookupError("Không tìm thấy cuộc trò chuyện")
            if existing.user_id != user_id:
                raise PermissionError("Bạn không có quyền cập nhật cuộc trò chuyện này")
            if existing.agent_id != agent_id:
                raise ValueError("Cuộc trò chuyện không thuộc trợ lý hiện tại")

            user_msg = ChatMessage(
                id=str(uuid7()),
                thread_id=existing.id,
                role=ChatMessageRole.USER,
                content=user_message,
                attachments=attachments,
                created_at=now,
            )
            assistant_msg = ChatMessage(
                id=str(uuid7()),
                thread_id=existing.id,
                role=ChatMessageRole.ASSISTANT,
                content=assistant_message,
                attachments=[],
                created_at=assistant_ts,
            )
            return await repo.append_turn(
                thread_id=existing.id,
                user_message=user_msg,
                assistant_message=assistant_msg,
                last_message_preview=preview,
                updated_at=assistant_ts,
            )

        new_thread_id = str(uuid7())
        new_thread = ChatThread(
            id=new_thread_id,
            user_id=user_id,
            agent_id=agent_id,
            context_key=context_key,
            title=derive_thread_title(user_message, attachments),
            last_message_preview=preview,
            message_count=2,
            created_at=now,
            updated_at=assistant_ts,
        )
        user_msg = ChatMessage(
            id=str(uuid7()),
            thread_id=new_thread_id,
            role=ChatMessageRole.USER,
            content=user_message,
            attachments=attachments,
            created_at=now,
        )
        assistant_msg = ChatMessage(
            id=str(uuid7()),
            thread_id=new_thread_id,
            role=ChatMessageRole.ASSISTANT,
            content=assistant_message,
            attachments=[],
            created_at=assistant_ts,
        )
        return await repo.create_thread_with_turn(new_thread, user_msg, assistant_msg)

    async def delete_thread(self, user_id: str, thread_id: str) -> bool:
        if not user_id:
            raise PermissionError("Vui lòng đăng nhập để xóa lịch sử trò chuyện")
        cleaned_id = (thread_id or "").strip()
        if not cleaned_id:
            raise ValueError("Mã cuộc trò chuyện không được để trống")

        if self._repo is not None:
            return await self._delete_thread_impl(self._repo, user_id, cleaned_id)

        async with async_session_scope() as session:
            repo = PostgresAiChatRepository(session)
            return await self._delete_thread_impl(repo, user_id, cleaned_id)

    async def _delete_thread_impl(
        self,
        repo: AiChatRepository,
        user_id: str,
        thread_id: str,
    ) -> bool:
        thread = await repo.get_thread(thread_id)
        if thread is None:
            raise LookupError("Không tìm thấy cuộc trò chuyện")
        if thread.user_id != user_id:
            raise PermissionError("Bạn không có quyền xóa cuộc trò chuyện này")
        return await repo.delete_thread(thread_id)

    async def rename_thread(
        self,
        user_id: str,
        thread_id: str,
        title: str,
    ) -> ChatThread:
        if not user_id:
            raise PermissionError("Vui lòng đăng nhập để đổi tên cuộc trò chuyện")
        cleaned_id = (thread_id or "").strip()
        if not cleaned_id:
            raise ValueError("Mã cuộc trò chuyện không được để trống")
        cleaned_title = clamp_text(title, THREAD_TITLE_MAX_LENGTH)
        if not cleaned_title:
            raise ValueError("Tiêu đề cuộc trò chuyện không được để trống")

        if self._repo is not None:
            return await self._rename_thread_impl(
                self._repo, user_id, cleaned_id, cleaned_title
            )

        async with async_session_scope() as session:
            repo = PostgresAiChatRepository(session)
            return await self._rename_thread_impl(
                repo, user_id, cleaned_id, cleaned_title
            )

    async def _rename_thread_impl(
        self,
        repo: AiChatRepository,
        user_id: str,
        thread_id: str,
        title: str,
    ) -> ChatThread:
        thread = await repo.get_thread(thread_id)
        if thread is None:
            raise LookupError("Không tìm thấy cuộc trò chuyện")
        if thread.user_id != user_id:
            raise PermissionError("Bạn không có quyền đổi tên cuộc trò chuyện này")
        return await repo.update_thread_title(thread_id, title)

    async def update_thread_suggestions(
        self,
        user_id: str,
        thread_id: str,
        suggestions: Sequence[ChatSuggestion],
    ) -> ChatThread:
        if not user_id:
            raise PermissionError(
                "Vui lòng đăng nhập để cập nhật gợi ý cuộc trò chuyện"
            )
        cleaned_id = (thread_id or "").strip()
        if not cleaned_id:
            raise ValueError("Mã cuộc trò chuyện không được để trống")

        sanitized: list[ChatSuggestion] = []
        for item in suggestions[:MAX_SUGGESTIONS_PER_THREAD]:
            title = clamp_text(item.title, SUGGESTION_TITLE_MAX_LENGTH)
            message = clamp_text(item.message, SUGGESTION_MESSAGE_MAX_LENGTH)
            if title and message:
                sanitized.append(ChatSuggestion(title=title, message=message))

        if self._repo is not None:
            return await self._update_thread_suggestions_impl(
                self._repo, user_id, cleaned_id, sanitized
            )

        async with async_session_scope() as session:
            repo = PostgresAiChatRepository(session)
            return await self._update_thread_suggestions_impl(
                repo, user_id, cleaned_id, sanitized
            )

    async def _update_thread_suggestions_impl(
        self,
        repo: AiChatRepository,
        user_id: str,
        thread_id: str,
        suggestions: list[ChatSuggestion],
    ) -> ChatThread:
        thread = await repo.get_thread(thread_id)
        if thread is None:
            raise LookupError("Không tìm thấy cuộc trò chuyện")
        if thread.user_id != user_id:
            raise PermissionError("Bạn không có quyền cập nhật cuộc trò chuyện này")
        return await repo.update_thread_suggestions(thread_id, suggestions)
