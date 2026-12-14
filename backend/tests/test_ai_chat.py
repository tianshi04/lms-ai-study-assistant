"""Unit and PostgreSQL integration tests for the AI Chat History module."""

from collections.abc import AsyncGenerator
from typing import Any, cast

import pytest
import pytest_asyncio
from connectrpc.code import Code
from connectrpc.errors import ConnectError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool
from uuid6 import uuid7

from src.gen.ai_chat.v1 import ai_chat_pb as pb
from src.modules.ai_chat.application import AiChatUseCase
from src.modules.ai_chat.domain import (
    DEFAULT_ATTACHMENT_FALLBACK_TITLE,
    PREVIEW_MAX_LENGTH,
    THREAD_TITLE_MAX_LENGTH,
    ChatAttachmentMeta,
    ChatMessageRole,
    derive_message_preview,
    derive_thread_title,
)
from src.modules.ai_chat.infrastructure.repository import PostgresAiChatRepository
from src.modules.ai_chat.presentation import AiChatHandler
from src.shared.auth import CurrentUser, clear_current_user, set_current_user
from src.shared.config import settings
from tests.conftest import check_postgres_available


@pytest_asyncio.fixture
async def db_session() -> AsyncGenerator[AsyncSession]:
    check_postgres_available()
    engine = create_async_engine(settings.async_database_url, poolclass=NullPool)
    async with engine.connect() as conn:
        trans = await conn.begin()
        session = AsyncSession(bind=conn, expire_on_commit=False)
        try:
            yield session
        finally:
            await session.close()
            await trans.rollback()
    await engine.dispose()


def test_domain_title_and_preview_helpers() -> None:
    assert derive_thread_title("   Xin   chào   AI  ") == "Xin chào AI"
    long_text = "A" * (THREAD_TITLE_MAX_LENGTH + 20)
    derived = derive_thread_title(long_text)
    assert len(derived) <= THREAD_TITLE_MAX_LENGTH
    assert derived.endswith("…")

    att_title = derive_thread_title(
        "",
        [
            ChatAttachmentMeta(
                filename="bai_tap.pdf", media_type="application/pdf", kind="file"
            )
        ],
    )
    assert att_title == "bai_tap.pdf"
    assert derive_thread_title("", []) == DEFAULT_ATTACHMENT_FALLBACK_TITLE

    long_preview = derive_message_preview("B" * (PREVIEW_MAX_LENGTH + 30), "fallback")
    assert len(long_preview) <= PREVIEW_MAX_LENGTH
    assert long_preview.endswith("…")
    assert derive_message_preview("", "Câu hỏi gốc") == "Câu hỏi gốc"


@pytest.mark.asyncio
async def test_save_turn_list_pagination_and_delete(db_session: AsyncSession) -> None:
    repo = PostgresAiChatRepository(db_session)
    use_case = AiChatUseCase(repo=repo)
    uid = f"test-user-{uuid7()}"

    # Create 5 threads for uid on default agent
    created_ids: list[str] = []
    for idx in range(5):
        thread, user_msg, assistant_msg = await use_case.save_turn(
            user_id=uid,
            agent_id="default",
            user_message=f"Câu hỏi số {idx + 1}",
            assistant_message=f"Trả lời số {idx + 1}",
            user_attachments=[
                ChatAttachmentMeta(
                    filename="screen.png",
                    media_type="image/png",
                    kind="image",
                )
            ]
            if idx == 0
            else (),
        )
        created_ids.append(thread.id)
        assert user_msg.role == ChatMessageRole.USER
        assert assistant_msg.role == ChatMessageRole.ASSISTANT
        assert thread.message_count == 2

    # Append a second turn to the oldest thread -> bumps it to the top
    updated_thread, _, _ = await use_case.save_turn(
        user_id=uid,
        agent_id="default",
        thread_id=created_ids[0],
        user_message="Hỏi thêm lượt 2",
        assistant_message="Trả lời lượt 2",
    )
    assert updated_thread.message_count == 4
    assert updated_thread.last_message_preview == "Trả lời lượt 2"

    # Paginate 2 items per page (infinite scroll cursor)
    page1, token1 = await use_case.list_threads(
        user_id=uid, agent_id="default", page_size=2
    )
    assert len(page1) == 2
    assert page1[0].id == created_ids[0]
    assert token1 != ""

    page2, token2 = await use_case.list_threads(
        user_id=uid, agent_id="default", page_size=2, page_token=token1
    )
    assert len(page2) == 2
    assert token2 != ""

    page3, token3 = await use_case.list_threads(
        user_id=uid, agent_id="default", page_size=2, page_token=token2
    )
    assert len(page3) == 1
    assert token3 == ""

    all_listed = [t.id for t in (*page1, *page2, *page3)]
    assert len(set(all_listed)) == 5

    # Read messages in chronological order
    fetched_thread, messages = await use_case.get_thread_messages(
        user_id=uid, thread_id=created_ids[0]
    )
    assert fetched_thread.id == created_ids[0]
    assert [m.content for m in messages] == [
        "Câu hỏi số 1",
        "Trả lời số 1",
        "Hỏi thêm lượt 2",
        "Trả lời lượt 2",
    ]
    assert len(messages[0].attachments) == 1
    assert messages[0].attachments[0].filename == "screen.png"

    # Delete thread removes messages too
    deleted = await use_case.delete_thread(user_id=uid, thread_id=created_ids[0])
    assert deleted is True
    with pytest.raises(LookupError):
        await use_case.get_thread_messages(user_id=uid, thread_id=created_ids[0])


@pytest.mark.asyncio
async def test_context_key_and_ownership_isolation(db_session: AsyncSession) -> None:
    repo = PostgresAiChatRepository(db_session)
    use_case = AiChatUseCase(repo=repo)
    uid_1 = f"test-user-{uuid7()}"
    uid_2 = f"test-user-{uuid7()}"

    t_course_a, _, _ = await use_case.save_turn(
        user_id=uid_1,
        agent_id="learnAgent",
        context_key="course-a",
        user_message="Giải thích khái niệm A",
        assistant_message="Khái niệm A là...",
    )
    await use_case.save_turn(
        user_id=uid_1,
        agent_id="learnAgent",
        context_key="course-b",
        user_message="Giải thích khái niệm B",
        assistant_message="Khái niệm B là...",
    )

    course_a_threads, _ = await use_case.list_threads(
        user_id=uid_1, agent_id="learnAgent", context_key="course-a"
    )
    assert [t.id for t in course_a_threads] == [t_course_a.id]

    # Another user cannot read, append, or delete uid_1's thread
    with pytest.raises(PermissionError):
        await use_case.get_thread_messages(user_id=uid_2, thread_id=t_course_a.id)
    with pytest.raises(PermissionError):
        await use_case.save_turn(
            user_id=uid_2,
            agent_id="learnAgent",
            thread_id=t_course_a.id,
            user_message="Hack",
            assistant_message="Nope",
        )
    with pytest.raises(PermissionError):
        await use_case.delete_thread(user_id=uid_2, thread_id=t_course_a.id)

    # Validation checks
    with pytest.raises(ValueError, match="không hợp lệ"):
        await use_case.list_threads(user_id=uid_1, agent_id="unknownAgent")
    with pytest.raises(ValueError, match="không thuộc trợ lý"):
        await use_case.save_turn(
            user_id=uid_1,
            agent_id="studioAgent",
            thread_id=t_course_a.id,
            user_message="Wrong agent",
            assistant_message="Nope",
        )
    with pytest.raises(ValueError, match="để trống"):
        await use_case.save_turn(
            user_id=uid_1,
            agent_id="default",
            user_message="   ",
            assistant_message="Reply",
        )


@pytest.mark.asyncio
async def test_handler_connectrpc_mapping(db_session: AsyncSession) -> None:
    repo = PostgresAiChatRepository(db_session)
    handler = AiChatHandler(use_case=AiChatUseCase(repo=repo))
    dummy_ctx = cast(Any, None)
    uid = f"test-handler-{uuid7()}"

    set_current_user(CurrentUser(id=uid, email="u@test.com", role="LEARNER"))
    try:
        save_res = await handler.save_chat_turn(
            pb.SaveChatTurnRequest(
                agent_id="default",
                user_message="Xin chào",
                assistant_message="Chào bạn!",
            ),
            dummy_ctx,
        )
        assert save_res.thread is not None
        assert save_res.thread.title == "Xin chào"

        list_res = await handler.list_chat_threads(
            pb.ListChatThreadsRequest(agent_id="default", page_size=10),
            dummy_ctx,
        )
        assert len(list_res.threads) == 1

        msg_res = await handler.get_chat_thread_messages(
            pb.GetChatThreadMessagesRequest(thread_id=save_res.thread.id),
            dummy_ctx,
        )
        assert len(msg_res.messages) == 2

        rename_res = await handler.rename_chat_thread(
            pb.RenameChatThreadRequest(
                thread_id=save_res.thread.id,
                title="Chào hỏi mở đầu",
            ),
            dummy_ctx,
        )
        assert rename_res.thread is not None
        assert rename_res.thread.title == "Chào hỏi mở đầu"

        sug_res = await handler.update_chat_thread_suggestions(
            pb.UpdateChatThreadSuggestionsRequest(
                thread_id=save_res.thread.id,
                suggestions=[
                    pb.ChatSuggestionItem(
                        title="Tìm khóa học mới",
                        message="Gợi ý cho tôi khóa học phù hợp",
                    )
                ],
            ),
            dummy_ctx,
        )
        assert sug_res.thread is not None
        assert len(sug_res.thread.last_suggestions) == 1
        assert sug_res.thread.last_suggestions[0].title == "Tìm khóa học mới"

        with pytest.raises(ConnectError) as exc_info:
            await handler.list_chat_threads(
                pb.ListChatThreadsRequest(agent_id="bad_agent"),
                dummy_ctx,
            )
        assert exc_info.value.code == Code.INVALID_ARGUMENT

        del_res = await handler.delete_chat_thread(
            pb.DeleteChatThreadRequest(thread_id=save_res.thread.id),
            dummy_ctx,
        )
        assert del_res.success is True
    finally:
        clear_current_user()
