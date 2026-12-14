from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.modules.assessment.application import quiz_usecase as quiz_usecase_module
from src.modules.assessment.application.quiz_usecase import QuizUseCase
from src.modules.assessment.domain import Question, QuizMatrix
from src.modules.assessment.infrastructure.models import QuestionBankModel
from src.modules.assessment.infrastructure.repository import (
    SQLAlchemyAssessmentRepository,
)
from src.shared.auth import CurrentUser


@asynccontextmanager
async def _dummy_session_scope():
    yield MagicMock()


@pytest.mark.asyncio
async def test_repository_delete_question_bank_found_and_not_found():
    session = AsyncMock()
    bank_model = QuestionBankModel(
        id="bank-1",
        course_id="course-1",
        title="Bộ đề chương 1",
        category="PRACTICE",
        description="",
        created_at="2026-01-01T00:00:00Z",
    )
    found_result = MagicMock()
    found_result.scalar_one_or_none.return_value = bank_model
    session.execute = AsyncMock(return_value=found_result)

    repo = SQLAlchemyAssessmentRepository(session)
    deleted = await repo.delete_question_bank("bank-1")

    assert deleted is True
    session.delete.assert_awaited_once_with(bank_model)
    session.commit.assert_awaited_once()

    session.reset_mock()
    missing_result = MagicMock()
    missing_result.scalar_one_or_none.return_value = None
    session.execute = AsyncMock(return_value=missing_result)

    deleted_missing = await repo.delete_question_bank("non-existent-bank")
    assert deleted_missing is False
    session.delete.assert_not_awaited()
    session.commit.assert_not_awaited()


@pytest.mark.asyncio
async def test_repository_count_quiz_matrices_by_bank_id():
    session = AsyncMock()
    count_result = MagicMock()
    count_result.scalar.return_value = 3
    session.execute = AsyncMock(return_value=count_result)

    repo = SQLAlchemyAssessmentRepository(session)
    assert await repo.count_quiz_matrices_by_bank_id("bank-1") == 3

    count_result.scalar.return_value = None
    assert await repo.count_quiz_matrices_by_bank_id("bank-2") == 0


@pytest.mark.asyncio
async def test_usecase_delete_question_bank_blocks_when_linked_to_quiz(
    monkeypatch: pytest.MonkeyPatch,
):
    mock_repo = MagicMock()
    mock_repo.get_course_id_by_bank_id = AsyncMock(return_value="course-1")
    mock_repo.count_quiz_matrices_by_bank_id = AsyncMock(return_value=2)
    mock_repo.delete_question_bank = AsyncMock(return_value=True)

    use_case = QuizUseCase(repo=mock_repo)
    monkeypatch.setattr(
        quiz_usecase_module, "async_session_scope", _dummy_session_scope
    )
    monkeypatch.setattr(use_case, "_get_repo", AsyncMock(return_value=mock_repo))
    monkeypatch.setattr(use_case, "_verify_course_staff", AsyncMock(return_value=None))

    user = CurrentUser(
        id="inst-1", role="instructor", email="inst@example.com", full_name="Inst"
    )
    with pytest.raises(ValueError, match="2 bài kiểm tra"):
        await use_case.delete_question_bank(bank_id="bank-1", current_user=user)

    mock_repo.delete_question_bank.assert_not_awaited()


@pytest.mark.asyncio
async def test_usecase_delete_question_bank_succeeds_when_unlinked(
    monkeypatch: pytest.MonkeyPatch,
):
    mock_repo = MagicMock()
    mock_repo.get_course_id_by_bank_id = AsyncMock(return_value="course-1")
    mock_repo.count_quiz_matrices_by_bank_id = AsyncMock(return_value=0)
    mock_repo.delete_question_bank = AsyncMock(return_value=True)

    use_case = QuizUseCase(repo=mock_repo)
    monkeypatch.setattr(
        quiz_usecase_module, "async_session_scope", _dummy_session_scope
    )
    monkeypatch.setattr(use_case, "_get_repo", AsyncMock(return_value=mock_repo))
    monkeypatch.setattr(use_case, "_verify_course_staff", AsyncMock(return_value=None))

    user = CurrentUser(
        id="inst-1", role="instructor", email="inst@example.com", full_name="Inst"
    )
    result = await use_case.delete_question_bank(bank_id="bank-1", current_user=user)
    assert result is True
    mock_repo.delete_question_bank.assert_awaited_once_with(bank_id="bank-1")


@pytest.mark.asyncio
async def test_usecase_delete_question_bank_denies_unauthorized_user(
    monkeypatch: pytest.MonkeyPatch,
):
    mock_repo = MagicMock()
    mock_repo.get_course_id_by_bank_id = AsyncMock(return_value="course-1")
    mock_repo.count_quiz_matrices_by_bank_id = AsyncMock(return_value=0)
    mock_repo.delete_question_bank = AsyncMock(return_value=True)

    use_case = QuizUseCase(repo=mock_repo)
    monkeypatch.setattr(
        quiz_usecase_module, "async_session_scope", _dummy_session_scope
    )
    monkeypatch.setattr(use_case, "_get_repo", AsyncMock(return_value=mock_repo))
    monkeypatch.setattr(
        use_case,
        "_verify_course_staff",
        AsyncMock(side_effect=PermissionError("Không có quyền")),
    )

    learner = CurrentUser(
        id="learner-1", role="learner", email="l@example.com", full_name="Learner"
    )
    with pytest.raises(PermissionError, match="Không có quyền"):
        await use_case.delete_question_bank(bank_id="bank-1", current_user=learner)

    mock_repo.delete_question_bank.assert_not_awaited()


@pytest.mark.asyncio
async def test_configure_quiz_matrix_rejects_shortage_and_accepts_valid(
    monkeypatch: pytest.MonkeyPatch,
):
    mock_repo = MagicMock()
    mock_repo.get_question_bank_difficulty_counts = AsyncMock(
        return_value={"EASY": 2, "MEDIUM": 1, "HARD": 0}
    )
    expected_matrix = QuizMatrix(
        item_id="item-1",
        bank_id="bank-1",
        easy_count=2,
        medium_count=1,
        hard_count=0,
    )
    mock_repo.configure_quiz_matrix = AsyncMock(return_value=expected_matrix)

    use_case = QuizUseCase(repo=mock_repo)
    monkeypatch.setattr(
        quiz_usecase_module, "async_session_scope", _dummy_session_scope
    )
    monkeypatch.setattr(use_case, "_get_repo", AsyncMock(return_value=mock_repo))
    monkeypatch.setattr(use_case, "_verify_course_staff", AsyncMock(return_value=None))
    monkeypatch.setattr(
        use_case, "_resolve_course_for_item", AsyncMock(return_value=(None, None))
    )

    user = CurrentUser(
        id="inst-1", role="instructor", email="inst@example.com", full_name="Inst"
    )

    # Shortage on EASY and HARD
    with pytest.raises(ValueError, match="mức Dễ.*mức Khó"):
        await use_case.configure_quiz_matrix(
            item_id="item-1",
            bank_id="bank-1",
            time_limit_minutes=15,
            passing_threshold_percent=80.0,
            easy_count=3,
            medium_count=1,
            hard_count=1,
            shuffle_options=True,
            max_attempts=3,
            cooldown_hours=8,
            current_user=user,
        )
    mock_repo.configure_quiz_matrix.assert_not_awaited()

    # Zero total questions
    with pytest.raises(ValueError, match="ít nhất 1 câu hỏi"):
        await use_case.configure_quiz_matrix(
            item_id="item-1",
            bank_id="bank-1",
            time_limit_minutes=15,
            passing_threshold_percent=80.0,
            easy_count=0,
            medium_count=0,
            hard_count=0,
            shuffle_options=True,
            max_attempts=3,
            cooldown_hours=8,
            current_user=user,
        )

    # Valid counts succeed
    res = await use_case.configure_quiz_matrix(
        item_id="item-1",
        bank_id="bank-1",
        time_limit_minutes=15,
        passing_threshold_percent=80.0,
        easy_count=2,
        medium_count=1,
        hard_count=0,
        shuffle_options=True,
        max_attempts=3,
        cooldown_hours=8,
        current_user=user,
    )
    assert res == expected_matrix
    mock_repo.configure_quiz_matrix.assert_awaited_once()


@pytest.mark.asyncio
async def test_delete_question_blocks_when_below_linked_quiz_matrix(
    monkeypatch: pytest.MonkeyPatch,
):
    mock_repo = MagicMock()
    mock_repo.get_course_id_by_question_id = AsyncMock(return_value="course-1")
    mock_repo.get_question_by_id = AsyncMock(
        return_value=Question(id="q-1", bank_id="bank-1", text="Q1", difficulty="EASY")
    )
    mock_repo.get_quiz_matrices_by_bank_id = AsyncMock(
        return_value=[
            QuizMatrix(
                item_id="item-1",
                bank_id="bank-1",
                easy_count=3,
                medium_count=1,
                hard_count=0,
            )
        ]
    )
    mock_repo.get_question_bank_difficulty_counts = AsyncMock(
        return_value={"EASY": 3, "MEDIUM": 2, "HARD": 0}
    )
    mock_repo.delete_question = AsyncMock(return_value=True)

    use_case = QuizUseCase(repo=mock_repo)
    monkeypatch.setattr(
        quiz_usecase_module, "async_session_scope", _dummy_session_scope
    )
    monkeypatch.setattr(use_case, "_get_repo", AsyncMock(return_value=mock_repo))
    monkeypatch.setattr(use_case, "_verify_course_staff", AsyncMock(return_value=None))

    user = CurrentUser(
        id="inst-1", role="instructor", email="inst@example.com", full_name="Inst"
    )

    with pytest.raises(ValueError, match="mức Dễ.*tối thiểu 3"):
        await use_case.delete_question(question_id="q-1", current_user=user)
    mock_repo.delete_question.assert_not_awaited()

    # Now with 4 EASY questions, deleting 1 leaves 3 >= 3 -> allowed
    mock_repo.get_question_bank_difficulty_counts = AsyncMock(
        return_value={"EASY": 4, "MEDIUM": 2, "HARD": 0}
    )
    assert await use_case.delete_question(question_id="q-1", current_user=user) is True
    mock_repo.delete_question.assert_awaited_once_with(question_id="q-1")


@pytest.mark.asyncio
async def test_update_question_blocks_difficulty_change_when_below_matrix(
    monkeypatch: pytest.MonkeyPatch,
):
    existing_q = Question(id="q-1", bank_id="bank-1", text="Q1", difficulty="HARD")
    mock_repo = MagicMock()
    mock_repo.get_course_id_by_question_id = AsyncMock(return_value="course-1")
    mock_repo.get_question_by_id = AsyncMock(return_value=existing_q)
    mock_repo.get_quiz_matrices_by_bank_id = AsyncMock(
        return_value=[
            QuizMatrix(
                item_id="item-1",
                bank_id="bank-1",
                easy_count=1,
                medium_count=1,
                hard_count=2,
            )
        ]
    )
    mock_repo.get_question_bank_difficulty_counts = AsyncMock(
        return_value={"EASY": 5, "MEDIUM": 5, "HARD": 2}
    )
    mock_repo.update_question = AsyncMock(return_value=existing_q)

    use_case = QuizUseCase(repo=mock_repo)
    monkeypatch.setattr(
        quiz_usecase_module, "async_session_scope", _dummy_session_scope
    )
    monkeypatch.setattr(use_case, "_get_repo", AsyncMock(return_value=mock_repo))
    monkeypatch.setattr(use_case, "_verify_course_staff", AsyncMock(return_value=None))

    user = CurrentUser(
        id="inst-1", role="instructor", email="inst@example.com", full_name="Inst"
    )

    # Changing HARD -> EASY drops HARD from 2 to 1 (< 2 required) -> blocked
    with pytest.raises(ValueError, match="đổi độ khó.*mức Khó"):
        await use_case.update_question(
            question_id="q-1",
            text="Q1 updated",
            question_type="SINGLE_CHOICE",
            difficulty="EASY",
            explanation="",
            options_data=[],
            current_user=user,
        )
    mock_repo.update_question.assert_not_awaited()

    # Editing text while keeping difficulty HARD -> allowed
    await use_case.update_question(
        question_id="q-1",
        text="Q1 updated",
        question_type="SINGLE_CHOICE",
        difficulty="HARD",
        explanation="",
        options_data=[],
        current_user=user,
    )
    mock_repo.update_question.assert_awaited_once()
