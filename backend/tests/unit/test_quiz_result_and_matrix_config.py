import pytest

from src.modules.assessment.application.quiz_usecase import QuizUseCase
from src.modules.assessment.domain import (
    Question,
    QuestionOption,
    QuizMatrix,
)
from tests.unit.test_assessment import InMemoryAssessmentRepository


class QuizResultTestRepo(InMemoryAssessmentRepository):
    def __init__(self, questions: list[Question] | None = None):
        super().__init__()
        self.sample_questions = questions or []

    async def get_questions_by_bank(self, bank_id: str) -> list[Question]:
        return self.sample_questions

    async def get_any_questions(self, limit: int = 20) -> list[Question]:
        return self.sample_questions


@pytest.mark.asyncio
async def test_submit_graded_quiz_retake_lower_score_not_passed_and_unanswered_label():
    questions = [
        Question(
            id=f"q{i}",
            bank_id="bank_1",
            text=f"Câu hỏi {i}",
            explanation=f"Giải thích {i}",
            options=[
                QuestionOption(
                    id=f"o{i}_1",
                    question_id=f"q{i}",
                    option_text="Đúng",
                    is_correct=True,
                    order_index=0,
                ),
                QuestionOption(
                    id=f"o{i}_2",
                    question_id=f"q{i}",
                    option_text="Sai",
                    is_correct=False,
                    order_index=1,
                ),
            ],
        )
        for i in range(1, 6)
    ]
    repo = QuizResultTestRepo(questions=questions)
    repo.item_types["item_retake"] = "GRADED_QUIZ"
    repo.matrices["item_retake"] = QuizMatrix(
        item_id="item_retake",
        bank_id="bank_1",
        time_limit_minutes=15,
        passing_threshold_percent=80.0,
        easy_count=5,
        medium_count=0,
        hard_count=0,
        shuffle_options=False,
    )
    uc = QuizUseCase(repository=repo)
    await uc.submit_honor_code("u1", "item_retake", True)

    # Attempt 1: Pass with 100%
    s1 = await uc.start_graded_quiz_session("u1", "item_retake")
    res1 = await uc.submit_graded_quiz(
        user_id="u1",
        item_id="item_retake",
        question_answers=[[0], [0], [0], [0], [0]],
        session_seed=s1["session_seed"],
        session_id=s1["session_id"],
    )
    assert res1["score_percent"] == 100.0
    assert res1["passed"] is True

    # Attempt 2: Retake and score 40% (2 right, 1 wrong, 2 unanswered)
    s2 = await uc.start_graded_quiz_session("u1", "item_retake", force_new=True)
    res2 = await uc.submit_graded_quiz(
        user_id="u1",
        item_id="item_retake",
        question_answers=[[0], [1], [], [], [0]],
        session_seed=s2["session_seed"],
        session_id=s2["session_id"],
    )
    assert res2["score_percent"] == 40.0
    assert res2["passed"] is False
    assert res2["answer_explanations"][0].startswith("Câu 1: Đúng")
    assert res2["answer_explanations"][1].startswith("Câu 2: Sai")
    assert res2["answer_explanations"][2].startswith("Câu 3: Không chọn")
    assert res2["answer_explanations"][3].startswith("Câu 4: Không chọn")
    assert res2["answer_explanations"][4].startswith("Câu 5: Đúng")


def test_resolve_matrix_params_preserves_zero_cooldown_and_configured_duration():
    matrix = QuizMatrix(
        item_id="item_cfg",
        bank_id="bank_1",
        time_limit_minutes=30,
        passing_threshold_percent=75.0,
        easy_count=2,
        medium_count=2,
        hard_count=1,
        max_attempts=4,
        cooldown_hours=0,
    )
    duration, threshold, max_att, cooldown = QuizUseCase._resolve_matrix_params(
        matrix, duration_override=0
    )
    assert duration == 30
    assert threshold == 75.0
    assert max_att == 4
    assert cooldown == 0
