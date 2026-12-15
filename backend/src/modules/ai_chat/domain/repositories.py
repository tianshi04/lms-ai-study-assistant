"""Repository interface for AI Chat History."""

from abc import ABC, abstractmethod
from datetime import datetime

from src.modules.ai_chat.domain.entities import ChatMessage, ChatSuggestion, ChatThread


class AiChatRepository(ABC):
    @abstractmethod
    async def list_threads(
        self,
        user_id: str,
        agent_id: str,
        context_key: str = "",
        page_size: int = 20,
        page_token: str = "",
    ) -> tuple[list[ChatThread], str]:
        """Return a page of chat threads ordered by (updated_at DESC, id DESC) plus next_page_token."""

    @abstractmethod
    async def get_thread(self, thread_id: str) -> ChatThread | None:
        """Return a single thread by id or None."""

    @abstractmethod
    async def list_messages(self, thread_id: str) -> list[ChatMessage]:
        """Return all messages for a thread ordered chronologically."""

    @abstractmethod
    async def create_thread_with_turn(
        self,
        thread: ChatThread,
        user_message: ChatMessage,
        assistant_message: ChatMessage,
    ) -> tuple[ChatThread, ChatMessage, ChatMessage]:
        """Create a new thread and persist its initial user + assistant turn atomically."""

    @abstractmethod
    async def append_turn(
        self,
        thread_id: str,
        user_message: ChatMessage,
        assistant_message: ChatMessage,
        last_message_preview: str,
        updated_at: datetime,
    ) -> tuple[ChatThread, ChatMessage, ChatMessage]:
        """Append a user + assistant turn to an existing thread and bump updated_at."""

    @abstractmethod
    async def delete_thread(self, thread_id: str) -> bool:
        """Delete a thread and cascade delete its messages."""

    @abstractmethod
    async def update_thread_title(self, thread_id: str, title: str) -> ChatThread:
        """Update the title of an existing thread without altering message ordering."""

    @abstractmethod
    async def update_thread_suggestions(
        self, thread_id: str, suggestions: list[ChatSuggestion]
    ) -> ChatThread:
        """Persist the latest follow-up suggestions on a thread without altering ordering."""
