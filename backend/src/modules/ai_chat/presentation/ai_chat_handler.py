"""ConnectRPC presentation handler for AiChatService."""

from connectrpc.code import Code
from connectrpc.errors import ConnectError
from connectrpc.request import RequestContext

from src.gen.ai_chat.v1 import ai_chat_pb as pb
from src.gen.ai_chat.v1.ai_chat_connect import AiChatService
from src.modules.ai_chat.application import AiChatUseCase
from src.modules.ai_chat.domain import (
    ChatAttachmentMeta,
    ChatMessage,
    ChatMessageRole,
    ChatSuggestion,
    ChatThread,
)
from src.shared.auth import require_current_user


def _to_pb_role(role: ChatMessageRole) -> pb.ChatMessageRole:
    if role == ChatMessageRole.USER:
        return pb.ChatMessageRole.USER
    if role == ChatMessageRole.ASSISTANT:
        return pb.ChatMessageRole.ASSISTANT
    return pb.ChatMessageRole.UNSPECIFIED


def _to_pb_thread(thread: ChatThread) -> pb.ChatThreadItem:
    return pb.ChatThreadItem(
        id=thread.id,
        agent_id=thread.agent_id,
        context_key=thread.context_key,
        title=thread.title,
        last_message_preview=thread.last_message_preview,
        message_count=thread.message_count,
        created_at=thread.created_at.isoformat() if thread.created_at else "",
        updated_at=thread.updated_at.isoformat() if thread.updated_at else "",
        last_suggestions=[
            pb.ChatSuggestionItem(title=s.title, message=s.message)
            for s in thread.last_suggestions
        ],
    )


def _to_pb_message(message: ChatMessage) -> pb.ChatMessageItem:
    return pb.ChatMessageItem(
        id=message.id,
        thread_id=message.thread_id,
        role=_to_pb_role(message.role),
        content=message.content,
        attachments=[
            pb.ChatAttachmentMeta(
                filename=att.filename,
                media_type=att.media_type,
                kind=att.kind,
            )
            for att in message.attachments
        ],
        created_at=message.created_at.isoformat() if message.created_at else "",
    )


class AiChatHandler(AiChatService):
    def __init__(self, use_case: AiChatUseCase) -> None:
        self._use_case = use_case

    async def list_chat_threads(
        self,
        request: pb.ListChatThreadsRequest,
        ctx: RequestContext,
    ) -> pb.ListChatThreadsResponse:
        del ctx
        user = require_current_user()
        try:
            threads, next_token = await self._use_case.list_threads(
                user_id=user.id,
                agent_id=request.agent_id,
                context_key=request.context_key,
                page_size=request.page_size,
                page_token=request.page_token,
            )
            return pb.ListChatThreadsResponse(
                threads=[_to_pb_thread(t) for t in threads],
                next_page_token=next_token,
            )
        except ValueError as exc:
            raise ConnectError(Code.INVALID_ARGUMENT, str(exc)) from exc
        except PermissionError as exc:
            raise ConnectError(Code.PERMISSION_DENIED, str(exc)) from exc

    async def get_chat_thread_messages(
        self,
        request: pb.GetChatThreadMessagesRequest,
        ctx: RequestContext,
    ) -> pb.GetChatThreadMessagesResponse:
        del ctx
        user = require_current_user()
        try:
            thread, messages = await self._use_case.get_thread_messages(
                user_id=user.id,
                thread_id=request.thread_id,
            )
            return pb.GetChatThreadMessagesResponse(
                thread=_to_pb_thread(thread),
                messages=[_to_pb_message(m) for m in messages],
            )
        except ValueError as exc:
            raise ConnectError(Code.INVALID_ARGUMENT, str(exc)) from exc
        except PermissionError as exc:
            raise ConnectError(Code.PERMISSION_DENIED, str(exc)) from exc
        except LookupError as exc:
            raise ConnectError(Code.NOT_FOUND, str(exc)) from exc

    async def save_chat_turn(
        self,
        request: pb.SaveChatTurnRequest,
        ctx: RequestContext,
    ) -> pb.SaveChatTurnResponse:
        del ctx
        user = require_current_user()
        attachments = [
            ChatAttachmentMeta(
                filename=att.filename,
                media_type=att.media_type,
                kind=att.kind,
            )
            for att in request.user_attachments
        ]
        try:
            thread, user_msg, assistant_msg = await self._use_case.save_turn(
                user_id=user.id,
                agent_id=request.agent_id,
                context_key=request.context_key,
                thread_id=request.thread_id,
                user_message=request.user_message,
                assistant_message=request.assistant_message,
                user_attachments=attachments,
            )
            return pb.SaveChatTurnResponse(
                thread=_to_pb_thread(thread),
                user_message=_to_pb_message(user_msg),
                assistant_message=_to_pb_message(assistant_msg),
            )
        except ValueError as exc:
            raise ConnectError(Code.INVALID_ARGUMENT, str(exc)) from exc
        except PermissionError as exc:
            raise ConnectError(Code.PERMISSION_DENIED, str(exc)) from exc
        except LookupError as exc:
            raise ConnectError(Code.NOT_FOUND, str(exc)) from exc

    async def delete_chat_thread(
        self,
        request: pb.DeleteChatThreadRequest,
        ctx: RequestContext,
    ) -> pb.DeleteChatThreadResponse:
        del ctx
        user = require_current_user()
        try:
            deleted = await self._use_case.delete_thread(
                user_id=user.id,
                thread_id=request.thread_id,
            )
            return pb.DeleteChatThreadResponse(success=deleted)
        except ValueError as exc:
            raise ConnectError(Code.INVALID_ARGUMENT, str(exc)) from exc
        except PermissionError as exc:
            raise ConnectError(Code.PERMISSION_DENIED, str(exc)) from exc
        except LookupError as exc:
            raise ConnectError(Code.NOT_FOUND, str(exc)) from exc

    async def rename_chat_thread(
        self,
        request: pb.RenameChatThreadRequest,
        ctx: RequestContext,
    ) -> pb.RenameChatThreadResponse:
        del ctx
        user = require_current_user()
        try:
            thread = await self._use_case.rename_thread(
                user_id=user.id,
                thread_id=request.thread_id,
                title=request.title,
            )
            return pb.RenameChatThreadResponse(thread=_to_pb_thread(thread))
        except ValueError as exc:
            raise ConnectError(Code.INVALID_ARGUMENT, str(exc)) from exc
        except PermissionError as exc:
            raise ConnectError(Code.PERMISSION_DENIED, str(exc)) from exc
        except LookupError as exc:
            raise ConnectError(Code.NOT_FOUND, str(exc)) from exc

    async def update_chat_thread_suggestions(
        self,
        request: pb.UpdateChatThreadSuggestionsRequest,
        ctx: RequestContext,
    ) -> pb.UpdateChatThreadSuggestionsResponse:
        del ctx
        user = require_current_user()
        suggestions = [
            ChatSuggestion(title=s.title, message=s.message)
            for s in request.suggestions
        ]
        try:
            thread = await self._use_case.update_thread_suggestions(
                user_id=user.id,
                thread_id=request.thread_id,
                suggestions=suggestions,
            )
            return pb.UpdateChatThreadSuggestionsResponse(thread=_to_pb_thread(thread))
        except ValueError as exc:
            raise ConnectError(Code.INVALID_ARGUMENT, str(exc)) from exc
        except PermissionError as exc:
            raise ConnectError(Code.PERMISSION_DENIED, str(exc)) from exc
        except LookupError as exc:
            raise ConnectError(Code.NOT_FOUND, str(exc)) from exc
