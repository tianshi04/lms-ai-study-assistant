import logging
import random
import re
from datetime import UTC, datetime, timedelta
from typing import Any

from uuid6 import uuid7

from src.modules.assessment.domain import (
    ALLOWED_QUESTION_TYPES,
    DEFAULT_PASSING_THRESHOLD_PERCENT,
    DEFAULT_PREVIEW_SESSION_SEED,
    DEFAULT_QUIZ_EASY_COUNT,
    DEFAULT_QUIZ_HARD_COUNT,
    DEFAULT_QUIZ_MEDIUM_COUNT,
    DEFAULT_QUIZ_TIME_LIMIT_MINUTES,
    DIFFICULTY_LABELS_VI,
    EASY_DIFFICULTY_ALIASES,
    HARD_DIFFICULTY_ALIASES,
    MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN,
    MEDIUM_DIFFICULTY_ALIASES,
    QUIZ_COOLDOWN_HOURS,
    QUIZ_DRAFT_KEEPALIVE_GRACE_SECONDS,
    UNLIMITED_ATTEMPTS_SENTINEL,
    AssessmentRepositoryInterface,
    HonorCodeAgreement,
    Question,
    QuestionBank,
    QuizActiveSession,
    QuizCooldown,
    QuizMatrix,
    QuizSubmission,
    QuizSubmissionAnswer,
    QuizSubmittedDomainEvent,
    UnsupportedQuestionTypeError,
    calculate_topic_mastery,
    is_graded_quiz_item,
    normalize_question_difficulty,
)
from src.shared.access_policy import AccessPolicyService
from src.shared.auth import CurrentUser
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.event_bus import EventBus
from src.shared.permissions import CoursePermission

from .base_usecase import BaseAssessmentUseCase

logger = logging.getLogger(__name__)


def _clean_explanation(raw_exp: str | None) -> str:
    if not raw_exp:
        return ""
    cleaned = raw_exp.strip()
    cleaned = re.sub(r"Đã đạt|Chưa đạt", "", cleaned)
    cleaned = re.sub(r"\s*\(\d+(\.\d+)?%\)\.?,?", "", cleaned).strip()
    if len(cleaned) <= 3 or cleaned.lower() in (
        "a",
        "b",
        "c",
        "d",
        "e",
        "t",
        "f",
        "true",
        "false",
        "correct",
        "incorrect",
        "option_1",
        "option_2",
        "option_3",
        "option_4",
    ):
        return ""
    return cleaned


def _ensure_supported_question_type(question_type: str) -> None:
    if question_type not in ALLOWED_QUESTION_TYPES:
        raise UnsupportedQuestionTypeError(question_type)


class QuizUseCase(BaseAssessmentUseCase):
    """Application Use Case for Quiz sessions, grading, question banks, and matrix configurations."""

    async def submit_honor_code(
        self,
        user_id: str,
        item_id: str,
        is_agreed: bool,
        current_user: CurrentUser | None = None,
    ) -> tuple[bool, str]:
        now_iso = datetime.now(UTC).isoformat()
        agreement = HonorCodeAgreement(
            user_id=user_id, item_id=item_id, is_agreed=is_agreed, agreed_at=now_iso
        )
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._ensure_not_course_staff_for_item(
                session, repo, user_id, item_id, current_user, preview=False
            )
            await repo.save_honor_code(agreement)
        msg = (
            "Academic Honor Code agreed successfully."
            if is_agreed
            else "Academic Honor Code rejected."
        )
        logger.info(
            "User %s %s for item %s",
            user_id,
            "agreed to honor code" if is_agreed else "rejected honor code",
            item_id,
        )
        return is_agreed, msg

    async def _get_quiz_matrix(
        self, repo: AssessmentRepositoryInterface, item_id: str
    ) -> QuizMatrix | None:
        return await repo.get_quiz_matrix(item_id)

    async def generate_quiz_session_questions(
        self,
        repo: AssessmentRepositoryInterface,
        item_id: str,
        seed: int,
    ) -> list[dict[str, Any]]:
        """Enforces BR_QUIZ_002: Samples N questions from a Pool of M and shuffles options reproducibly."""
        # 1. Fetch Quiz Matrix
        matrix = await self._get_quiz_matrix(repo, item_id)

        bank_questions = (
            await repo.get_questions_by_bank(matrix.bank_id) if matrix else []
        )

        if not bank_questions:
            return []

        shuffle_options = matrix.shuffle_options if matrix else True
        easy_count = matrix.easy_count if matrix else DEFAULT_QUIZ_EASY_COUNT
        medium_count = matrix.medium_count if matrix else DEFAULT_QUIZ_MEDIUM_COUNT
        hard_count = matrix.hard_count if matrix else DEFAULT_QUIZ_HARD_COUNT

        # 3. Categorize by difficulty (case-insensitive)
        easy_qs = [
            q
            for q in bank_questions
            if str(q.difficulty).upper() in EASY_DIFFICULTY_ALIASES
        ]
        medium_qs = [
            q
            for q in bank_questions
            if str(q.difficulty).upper() in MEDIUM_DIFFICULTY_ALIASES
        ]
        hard_qs = [
            q
            for q in bank_questions
            if str(q.difficulty).upper() in HARD_DIFFICULTY_ALIASES
        ]

        # 4. Sample according to matrix configuration
        rng = random.Random(seed)
        sampled_easy = rng.sample(easy_qs, min(easy_count, len(easy_qs)))
        sampled_medium = rng.sample(medium_qs, min(medium_count, len(medium_qs)))
        sampled_hard = rng.sample(hard_qs, min(hard_count, len(hard_qs)))

        sampled = sampled_easy + sampled_medium + sampled_hard
        if not sampled:
            total_needed = max(1, easy_count + medium_count + hard_count)
            sampled = rng.sample(bank_questions, min(total_needed, len(bank_questions)))

        if shuffle_options:
            rng.shuffle(sampled)

        # 5. Format and optionally shuffle options
        result: list[dict[str, Any]] = []
        for q in sampled:
            # Gather options
            opts_data = [
                {
                    "option_text": opt.option_text,
                    "is_correct": opt.is_correct,
                }
                for opt in q.options
            ]

            if shuffle_options:
                rng.shuffle(opts_data)

            # Build final options list and correct index
            options_text = [opt["option_text"] for opt in opts_data]

            correct_indices = [
                idx for idx, opt in enumerate(opts_data) if opt["is_correct"]
            ]

            result.append(
                {
                    "question_id": q.id,
                    "text": q.text,
                    "options": options_text,
                    "shuffled_correct_indices": correct_indices,
                    "explanation": q.explanation or "",
                    "question_type": q.question_type,
                    "difficulty": q.difficulty,
                    "topic": getattr(q, "topic", "Tổng quan") or "Tổng quan",
                }
            )

        return result

    async def _verify_preview_permission(
        self,
        repo: AssessmentRepositoryInterface,
        item_id: str,
        preview: bool,
        current_user: CurrentUser | None,
    ) -> None:
        if not preview or current_user is None:
            return
        if current_user.is_admin:
            return
        is_course_staff = await repo.is_course_staff_for_item(item_id, current_user.id)
        if not is_course_staff:
            raise PermissionError(
                "Chỉ Giảng viên, Trợ giảng phụ trách khóa học hoặc Quản trị viên mới có quyền sử dụng Chế độ Xem trước (Preview)."
            )

    async def _verify_paid_quiz_access(
        self,
        session: Any,
        repo: AssessmentRepositoryInterface,
        user_id: str,
        item_id: str,
        is_graded: bool,
        preview: bool,
    ) -> None:
        if (
            is_graded
            and not preview
            and (repo is None or "SQLAlchemy" in repo.__class__.__name__)
        ):
            target_course_id = await repo.get_course_id_by_item_id(item_id) or ""
            is_paid, err = await AccessPolicyService.verify_paid_access(
                session, user_id, target_course_id
            )
            if not is_paid:
                raise PermissionError(err)

    @staticmethod
    def _resolve_matrix_params(
        matrix: QuizMatrix | None, duration_override: int = 0
    ) -> tuple[int, float, int, int]:
        duration_minutes = (
            duration_override
            if duration_override > 0
            else (
                matrix.time_limit_minutes
                if (matrix and matrix.time_limit_minutes > 0)
                else DEFAULT_QUIZ_TIME_LIMIT_MINUTES
            )
        )
        passing_threshold = (
            matrix.passing_threshold_percent
            if (matrix and matrix.passing_threshold_percent > 0)
            else DEFAULT_PASSING_THRESHOLD_PERCENT
        )
        max_attempts = (
            matrix.max_attempts
            if (matrix and matrix.max_attempts > 0)
            else MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN
        )
        cooldown_hours = (
            matrix.cooldown_hours
            if (matrix is not None and matrix.cooldown_hours >= 0)
            else QUIZ_COOLDOWN_HOURS
        )
        return duration_minutes, passing_threshold, max_attempts, cooldown_hours

    @staticmethod
    async def _compute_cooldown_and_attempts(
        repo: AssessmentRepositoryInterface,
        user_id: str,
        item_id: str,
        is_graded: bool,
        has_passed: bool,
        max_attempts: int,
        now: datetime,
    ) -> tuple[QuizCooldown | None, int, int]:
        if not is_graded:
            return None, UNLIMITED_ATTEMPTS_SENTINEL, 0

        cooldown = await repo.get_quiz_cooldown(user_id, item_id)
        failed_count = cooldown.effective_failed_attempts(now) if cooldown else 0
        attempts_left = (
            max(0, max_attempts - failed_count) if not has_passed else max_attempts
        )
        cooldown_sec = 0
        if cooldown and cooldown.is_in_cooldown(now) and cooldown.cooldown_until:
            try:
                until_dt = datetime.fromisoformat(cooldown.cooldown_until)
                if until_dt.tzinfo is None:
                    until_dt = until_dt.replace(tzinfo=UTC)
                cooldown_sec = max(0, int((until_dt - now).total_seconds()))
            except (ValueError, TypeError):
                cooldown_sec = 0
        return cooldown, attempts_left, cooldown_sec

    async def _build_previous_result(
        self,
        repo: AssessmentRepositoryInterface,
        prev_submissions: list[QuizSubmission],
        is_graded: bool,
        attempts_left: int,
        cooldown_sec: int,
        max_attempts: int,
        cooldown_hours: int,
    ) -> dict[str, Any] | None:
        if not prev_submissions:
            return None

        has_passed = any(s.passed for s in prev_submissions)
        # Highest score wins; the newest attempt breaks a tie
        target_sub = max(
            prev_submissions, key=lambda s: (s.score_percent, s.created_at)
        )
        sub_answers = await repo.get_quiz_submission_answers(target_sub.id)
        explanations: list[str] = []
        for idx, ans in enumerate(sub_answers):
            if is_graded and not has_passed:
                clean_exp = ""
            else:
                clean_exp = _clean_explanation(ans.explanation)
            exp_suffix = f" — {clean_exp}" if clean_exp else ""
            if ans.is_correct:
                explanations.append(f"Câu {idx + 1}: Đúng{exp_suffix}")
            else:
                explanations.append(f"Câu {idx + 1}: Sai{exp_suffix}")

        return {
            "score_percent": target_sub.score_percent,
            "passed": has_passed,
            "attempts_left": attempts_left,
            "cooldown_seconds_left": cooldown_sec,
            "answer_explanations": explanations,
            "max_attempts": max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL,
            "cooldown_hours": cooldown_hours if is_graded else 0,
        }

    async def _grade_and_persist_submission(
        self,
        repo: AssessmentRepositoryInterface,
        user_id: str,
        item_id: str,
        generated_qs: list[dict[str, Any]],
        answers: list[list[int]],
        passing_threshold: float,
        duration_minutes: int,
        max_attempts: int,
        cooldown_hours: int,
        is_graded: bool,
        preview: bool,
        is_timeout: bool,
        now: datetime,
        active_session_id: str | None = None,
    ) -> dict[str, Any]:
        total_questions = len(generated_qs)
        correct_count = 0

        for idx, q in enumerate(generated_qs):
            corr_indices = set(q.get("shuffled_correct_indices", []))
            user_ans_set = set(answers[idx]) if idx < len(answers) else set()
            if user_ans_set and user_ans_set == corr_indices:
                correct_count += 1

        if total_questions == 0:
            score_percent = 0.0
        else:
            score_percent = round((correct_count / total_questions) * 100.0, 2)

        prev_submissions = await repo.get_quiz_submissions(user_id, item_id)
        all_scores = [sub.score_percent for sub in prev_submissions] + [score_percent]
        highest_score = max(all_scores)
        attempt_passed = score_percent >= passing_threshold
        ever_passed = highest_score >= passing_threshold

        explanations: list[str] = []
        if total_questions == 0:
            explanations.append(
                "Kho câu hỏi rỗng hoặc chưa được cấu hình câu hỏi cho bài thi này."
            )
        else:
            for idx, q in enumerate(generated_qs):
                corr_indices = set(q.get("shuffled_correct_indices", []))
                user_ans_set = set(answers[idx]) if idx < len(answers) else set()
                is_corr = bool(user_ans_set and user_ans_set == corr_indices)
                if is_graded and not ever_passed and not preview:
                    clean_exp = ""
                else:
                    clean_exp = _clean_explanation(q.get("explanation"))
                exp_suffix = f" — {clean_exp}" if clean_exp else ""
                if not user_ans_set:
                    explanations.append(f"Câu {idx + 1}: Không chọn{exp_suffix}")
                elif is_corr:
                    explanations.append(f"Câu {idx + 1}: Đúng{exp_suffix}")
                else:
                    explanations.append(f"Câu {idx + 1}: Sai{exp_suffix}")

        if is_timeout:
            explanations.insert(
                0,
                f"Hết thời gian làm bài ({duration_minutes} phút). Hệ thống tự động nộp bài và chấm điểm.",
            )

        cooldown_sec = 0
        attempts_left = UNLIMITED_ATTEMPTS_SENTINEL

        if not preview:
            submission_id = f"sub-{uuid7().hex}"
            attempt_number = len(prev_submissions) + 1

            first_selected = [ans[0] if ans else -1 for ans in answers]
            submission = QuizSubmission(
                id=submission_id,
                user_id=user_id,
                item_id=item_id,
                selected_option_indexes=first_selected,
                score_percent=score_percent,
                passed=score_percent >= passing_threshold,
                attempt_number=attempt_number,
                created_at=now.isoformat(),
            )
            await repo.save_quiz_submission(submission)

            submission_answers: list[QuizSubmissionAnswer] = []
            for idx, q in enumerate(generated_qs):
                corr_indices = list(q.get("shuffled_correct_indices", []))
                corr_indices_set = set(corr_indices)
                user_ans_list = answers[idx] if idx < len(answers) else []
                user_ans_set = set(user_ans_list)
                is_corr = bool(user_ans_set and user_ans_set == corr_indices_set)

                raw_options = q.get("options", [])
                opts_payload = [
                    {
                        "index": opt_i,
                        "text": opt_t,
                        "is_correct": opt_i in corr_indices_set,
                    }
                    for opt_i, opt_t in enumerate(raw_options)
                ]

                clean_exp = _clean_explanation(q.get("explanation"))
                submission_answers.append(
                    QuizSubmissionAnswer(
                        id=f"qsa-{uuid7().hex}",
                        submission_id=submission_id,
                        question_id=q.get("question_id", f"q-{idx}"),
                        question_text=q.get("text", ""),
                        question_type=q.get("question_type", "SINGLE_CHOICE"),
                        options_json=opts_payload,
                        selected_option_indices=user_ans_list,
                        is_correct=is_corr,
                        topic=q.get("topic", "Tổng quan") or "Tổng quan",
                        explanation=clean_exp,
                        order_index=idx,
                    )
                )
            await repo.save_quiz_submission_answers(submission_answers)
            await repo.delete_quiz_active_session(user_id, item_id, active_session_id)

            target_course_id = ""
            try:
                found_cid = await repo.get_course_id_by_item_id(item_id)
                if found_cid:
                    target_course_id = found_cid
            except Exception:  # noqa: BLE001, S110
                pass

            await EventBus.publish(
                QuizSubmittedDomainEvent(
                    user_id=user_id,
                    course_id=target_course_id,
                    item_id=item_id,
                    score_percent=score_percent,
                    passed=score_percent >= passing_threshold,
                    attempt_number=attempt_number,
                )
            )

            if is_graded:
                cooldown = await repo.get_quiz_cooldown(user_id, item_id)
                if not cooldown:
                    cooldown = QuizCooldown(user_id=user_id, item_id=item_id)

                if ever_passed:
                    cooldown.record_success()
                else:
                    cooldown.record_failure(
                        now,
                        cooldown_hours=cooldown_hours,
                        max_attempts=max_attempts,
                    )

                await repo.save_quiz_cooldown(cooldown)

                failed_count = cooldown.failed_attempts_count
                attempts_left = (
                    max(0, max_attempts - failed_count)
                    if not ever_passed
                    else max_attempts
                )
                if cooldown.is_in_cooldown(now) and cooldown.cooldown_until:
                    try:
                        until_dt = datetime.fromisoformat(cooldown.cooldown_until)
                        if until_dt.tzinfo is None:
                            until_dt = until_dt.replace(tzinfo=UTC)
                        cooldown_sec = max(0, int((until_dt - now).total_seconds()))
                    except (ValueError, TypeError):
                        cooldown_sec = 0
        elif is_graded:
            cooldown = await repo.get_quiz_cooldown(user_id, item_id)
            failed_count = cooldown.effective_failed_attempts(now) if cooldown else 0
            attempts_left = (
                max(0, max_attempts - failed_count) if not ever_passed else max_attempts
            )

        logger.info(
            "User %s submitted quiz %s with score %s (Attempt passed: %s, Ever passed: %s) [Preview: %s]",
            user_id,
            item_id,
            score_percent,
            attempt_passed,
            ever_passed,
            preview,
        )
        return {
            "score_percent": score_percent,
            "passed": attempt_passed,
            "attempts_left": attempts_left,
            "cooldown_seconds_left": cooldown_sec,
            "answer_explanations": explanations,
            "max_attempts": max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL,
            "cooldown_hours": cooldown_hours if is_graded else 0,
        }

    async def _finalize_expired_active_session(
        self,
        repo: AssessmentRepositoryInterface,
        active_session: QuizActiveSession,
        passing_threshold: float,
        duration_minutes: int,
        max_attempts: int,
        cooldown_hours: int,
        is_graded: bool,
        now: datetime,
    ) -> bool:
        if active_session.answered_count() == 0:
            await repo.delete_quiz_active_session(
                active_session.user_id,
                active_session.item_id,
                active_session.session_id,
            )
            return False

        await self._grade_and_persist_submission(
            repo=repo,
            user_id=active_session.user_id,
            item_id=active_session.item_id,
            generated_qs=active_session.questions_json,
            answers=active_session.draft_answers,
            passing_threshold=passing_threshold,
            duration_minutes=duration_minutes,
            max_attempts=max_attempts,
            cooldown_hours=cooldown_hours,
            is_graded=is_graded,
            preview=False,
            is_timeout=True,
            now=now,
            active_session_id=active_session.session_id,
        )
        return True

    async def get_quiz_overview(
        self,
        user_id: str,
        item_id: str,
        preview: bool = False,
        current_user: CurrentUser | None = None,
    ) -> dict[str, Any]:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._verify_preview_permission(repo, item_id, preview, current_user)
            await self._ensure_not_course_staff_for_item(
                session, repo, user_id, item_id, current_user, preview=preview
            )
            item_type_str = await repo.get_item_type(item_id)
            is_graded = is_graded_quiz_item(item_type_str)

            await self._verify_paid_quiz_access(
                session, repo, user_id, item_id, is_graded, preview
            )

            matrix = await self._get_quiz_matrix(repo, item_id)
            (
                duration_minutes,
                passing_threshold,
                max_attempts,
                cooldown_hours,
            ) = self._resolve_matrix_params(matrix)

            now = datetime.now(UTC)
            auto_submitted_expired = False
            active_session = None

            if not preview:
                active_session = await repo.get_quiz_active_session(user_id, item_id)
                if active_session and active_session.is_expired(now):
                    auto_submitted_expired = (
                        await self._finalize_expired_active_session(
                            repo=repo,
                            active_session=active_session,
                            passing_threshold=passing_threshold,
                            duration_minutes=duration_minutes,
                            max_attempts=max_attempts,
                            cooldown_hours=cooldown_hours,
                            is_graded=is_graded,
                            now=now,
                        )
                    )
                    active_session = None

            prev_submissions = await repo.get_quiz_submissions(user_id, item_id)
            has_passed = (
                any(s.passed for s in prev_submissions) if prev_submissions else False
            )

            _, attempts_left, cooldown_sec = await self._compute_cooldown_and_attempts(
                repo, user_id, item_id, is_graded, has_passed, max_attempts, now
            )

            prev_result = None
            if not preview:
                prev_result = await self._build_previous_result(
                    repo=repo,
                    prev_submissions=prev_submissions,
                    is_graded=is_graded,
                    attempts_left=attempts_left,
                    cooldown_sec=cooldown_sec,
                    max_attempts=max_attempts,
                    cooldown_hours=cooldown_hours,
                )

            if active_session and active_session.questions_json:
                question_count = len(active_session.questions_json)
            else:
                sample_qs = await self.generate_quiz_session_questions(
                    repo, item_id, seed=DEFAULT_PREVIEW_SESSION_SEED
                )
                question_count = len(sample_qs)

            active_draft = None
            if active_session and active_session.session_id:
                active_draft = {
                    "session_id": active_session.session_id,
                    "started_at_iso": active_session.started_at,
                    "expires_at_iso": active_session.expires_at,
                    "answered_count": active_session.answered_count(),
                    "total_questions": len(active_session.questions_json),
                    "draft_updated_at": active_session.draft_updated_at,
                    "draft_version": active_session.draft_version,
                }

            return {
                "question_count": question_count,
                "time_limit_minutes": duration_minutes,
                "passing_threshold_percent": passing_threshold,
                "attempts_left": attempts_left,
                "max_attempts": (
                    max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL
                ),
                "cooldown_hours": cooldown_hours if is_graded else 0,
                "cooldown_seconds_left": cooldown_sec,
                "has_previous_result": prev_result is not None,
                "previous_result": prev_result,
                "has_active_draft": active_draft is not None,
                "active_draft": active_draft,
                "auto_submitted_expired_draft": auto_submitted_expired,
            }

    async def _draw_session_questions(
        self,
        repo: AssessmentRepositoryInterface,
        user_id: str,
        item_id: str,
        now: datetime,
    ) -> tuple[int, list[dict[str, Any]]]:
        """BR_QUIZ_002: N-sampled, option-shuffled questions with a per-attempt seed."""
        seed_val = (
            abs(hash(f"{user_id}:{item_id}:{now.isoformat()}:{uuid7().hex}"))
            % (2**31 - 1)
            + 1
        )
        questions = await self.generate_quiz_session_questions(
            repo, item_id, seed=seed_val
        )
        if not questions:
            raise ValueError(
                "Bài kiểm tra chưa được cấu hình ngân hàng câu hỏi. Vui lòng liên hệ Giảng viên."
            )
        return seed_val, questions

    async def start_graded_quiz_session(
        self,
        user_id: str,
        item_id: str,
        duration_minutes: int = 0,
        preview: bool = False,
        force_new: bool = False,
        current_user: CurrentUser | None = None,
    ) -> dict[str, Any]:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._verify_preview_permission(repo, item_id, preview, current_user)
            await self._ensure_not_course_staff_for_item(
                session, repo, user_id, item_id, current_user, preview=preview
            )
            item_type_str = await repo.get_item_type(item_id)
            is_graded = is_graded_quiz_item(item_type_str)

            await self._verify_paid_quiz_access(
                session, repo, user_id, item_id, is_graded, preview
            )

            matrix = await self._get_quiz_matrix(repo, item_id)
            (
                duration_minutes,
                passing_threshold,
                max_attempts,
                cooldown_hours,
            ) = self._resolve_matrix_params(matrix, duration_override=duration_minutes)

            now = datetime.now(UTC)
            expires_at = now + timedelta(minutes=duration_minutes)

            if preview:
                seed_val = (
                    abs(hash(f"{user_id}:{item_id}:{now.isoformat()}:{uuid7().hex}"))
                    % (2**31 - 1)
                    + 1
                )
                questions = await self.generate_quiz_session_questions(
                    repo, item_id, seed=seed_val
                )
                return {
                    "session_id": f"qsess-preview-{uuid7().hex}",
                    "start_time_iso": now.isoformat(),
                    "expires_at_iso": expires_at.isoformat(),
                    "duration_minutes": duration_minutes,
                    "passing_threshold_percent": passing_threshold,
                    "session_seed": seed_val,
                    "questions": questions,
                    "draft_answers": [[] for _ in questions],
                    "draft_updated_at": "",
                    "draft_version": 0,
                    "is_resumed": False,
                    "cooldown_seconds_left": 0,
                    "attempts_left": (
                        max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL
                    ),
                    "max_attempts": (
                        max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL
                    ),
                    "cooldown_hours": cooldown_hours if is_graded else 0,
                    "has_previous_result": False,
                    "previous_result": None,
                }

            existing = await repo.get_quiz_active_session(user_id, item_id)
            if existing and existing.is_expired(now):
                await self._finalize_expired_active_session(
                    repo=repo,
                    active_session=existing,
                    passing_threshold=passing_threshold,
                    duration_minutes=duration_minutes,
                    max_attempts=max_attempts,
                    cooldown_hours=cooldown_hours,
                    is_graded=is_graded,
                    now=now,
                )
                existing = None

            prev_submissions = await repo.get_quiz_submissions(user_id, item_id)
            has_passed = (
                any(s.passed for s in prev_submissions) if prev_submissions else False
            )

            (
                cooldown,
                attempts_left,
                cooldown_sec,
            ) = await self._compute_cooldown_and_attempts(
                repo, user_id, item_id, is_graded, has_passed, max_attempts, now
            )
            drawn: tuple[int, list[dict[str, Any]]] | None = None
            # BR_QUIZ_001: restarting an open graded session costs one failed attempt
            if existing and is_graded and force_new:
                if not has_passed and attempts_left <= 1:
                    raise ValueError(
                        "Đây là lượt làm bài cuối cùng nên không thể làm lại từ đầu. "
                        "Vui lòng tiếp tục bài đang làm."
                    )
                # Draw first: an attempt is only charged when a new paper exists
                drawn = await self._draw_session_questions(repo, user_id, item_id, now)
                # Deleting the session claims it: a concurrent restart must not charge twice
                claimed = await repo.delete_quiz_active_session(
                    user_id, item_id, existing.session_id
                )
                if not claimed:
                    raise ValueError(
                        "Phiên làm bài này đã được đóng ở một cửa sổ khác. "
                        "Vui lòng thử lại để xem phiên hiện tại."
                    )
                # A learner who has passed is not penalised, so no record is kept
                if not has_passed:
                    await self._grade_and_persist_submission(
                        repo=repo,
                        user_id=user_id,
                        item_id=item_id,
                        generated_qs=existing.questions_json,
                        answers=[],
                        passing_threshold=passing_threshold,
                        duration_minutes=duration_minutes,
                        max_attempts=max_attempts,
                        cooldown_hours=cooldown_hours,
                        is_graded=is_graded,
                        preview=False,
                        is_timeout=False,
                        now=now,
                        active_session_id=existing.session_id,
                    )
                existing = None
                prev_submissions = await repo.get_quiz_submissions(user_id, item_id)
                (
                    cooldown,
                    attempts_left,
                    cooldown_sec,
                ) = await self._compute_cooldown_and_attempts(
                    repo, user_id, item_id, is_graded, has_passed, max_attempts, now
                )

            prev_result = await self._build_previous_result(
                repo=repo,
                prev_submissions=prev_submissions,
                is_graded=is_graded,
                attempts_left=attempts_left,
                cooldown_sec=cooldown_sec,
                max_attempts=max_attempts,
                cooldown_hours=cooldown_hours,
            )

            # Resume the open session unless a practice quiz asks for a new one
            if existing and (is_graded or not force_new) and existing.session_id:
                return {
                    "session_id": existing.session_id,
                    "start_time_iso": existing.started_at,
                    "expires_at_iso": existing.expires_at,
                    "duration_minutes": duration_minutes,
                    "passing_threshold_percent": passing_threshold,
                    "session_seed": existing.session_seed,
                    "questions": existing.questions_json,
                    "draft_answers": existing.draft_answers,
                    "draft_updated_at": existing.draft_updated_at,
                    "draft_version": existing.draft_version,
                    "is_resumed": True,
                    "cooldown_seconds_left": cooldown_sec,
                    "attempts_left": attempts_left,
                    "max_attempts": (
                        max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL
                    ),
                    "cooldown_hours": cooldown_hours if is_graded else 0,
                    "has_previous_result": prev_result is not None,
                    "previous_result": prev_result,
                }

            # BR_QUIZ_001: Enforce Cooldown for Graded Quiz when starting a new session
            if is_graded and not has_passed and cooldown:
                can_att, reason, _ = cooldown.can_attempt(now)
                if not can_att:
                    raise ValueError(reason)

            seed_val, questions = drawn or await self._draw_session_questions(
                repo, user_id, item_id, now
            )
            session_id = f"qsess-{uuid7().hex}"
            empty_draft = [[] for _ in questions]

            active_session = QuizActiveSession(
                user_id=user_id,
                item_id=item_id,
                session_id=session_id,
                session_seed=seed_val,
                questions_json=questions,
                started_at=now.isoformat(),
                expires_at=expires_at.isoformat(),
                draft_answers=empty_draft,
                draft_updated_at="",
                draft_version=0,
            )
            await repo.save_quiz_active_session(active_session)

            return {
                "session_id": session_id,
                "start_time_iso": now.isoformat(),
                "expires_at_iso": expires_at.isoformat(),
                "duration_minutes": duration_minutes,
                "passing_threshold_percent": passing_threshold,
                "session_seed": seed_val,
                "questions": questions,
                "draft_answers": empty_draft,
                "draft_updated_at": "",
                "draft_version": 0,
                "is_resumed": False,
                "cooldown_seconds_left": cooldown_sec,
                "attempts_left": attempts_left,
                "max_attempts": (
                    max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL
                ),
                "cooldown_hours": cooldown_hours if is_graded else 0,
                "has_previous_result": prev_result is not None,
                "previous_result": prev_result,
            }

    async def save_quiz_draft(
        self,
        user_id: str,
        item_id: str,
        session_id: str,
        question_answers: list[list[int]] | None = None,
        draft_version: int = 0,
    ) -> dict[str, Any]:
        if not item_id or not session_id:
            raise ValueError("Thiếu thông tin phiên làm bài để lưu nháp.")

        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            item_type_str = await repo.get_item_type(item_id)
            is_graded = is_graded_quiz_item(item_type_str)

            await self._verify_paid_quiz_access(
                session, repo, user_id, item_id, is_graded, preview=False
            )

            active_session = await repo.get_quiz_active_session(user_id, item_id)
            if not active_session or active_session.session_id != session_id:
                raise ValueError("Phiên làm bài không tồn tại hoặc đã kết thúc.")

            now = datetime.now(UTC)
            if active_session.is_expired(
                now, grace_seconds=QUIZ_DRAFT_KEEPALIVE_GRACE_SECONDS
            ):
                return {
                    "saved": False,
                    "draft_updated_at": active_session.draft_updated_at,
                    "draft_version": active_session.draft_version,
                    "session_expired": True,
                }

            updated_ok = active_session.apply_draft_update(
                raw_answers=question_answers or [],
                version=draft_version,
                now=now,
                grace_seconds=QUIZ_DRAFT_KEEPALIVE_GRACE_SECONDS,
            )
            if not updated_ok:
                return {
                    "saved": False,
                    "draft_updated_at": active_session.draft_updated_at,
                    "draft_version": active_session.draft_version,
                    "session_expired": False,
                }

            saved, curr_ver, curr_updated_at = await repo.update_quiz_draft_answers(
                user_id=user_id,
                item_id=item_id,
                session_id=session_id,
                draft_answers=active_session.draft_answers,
                updated_at=active_session.draft_updated_at,
                draft_version=active_session.draft_version,
            )
            return {
                "saved": saved,
                "draft_updated_at": curr_updated_at,
                "draft_version": curr_ver,
                "session_expired": False,
            }

    async def submit_graded_quiz(
        self,
        user_id: str,
        item_id: str,
        duration_minutes: int = 0,
        session_seed: int | None = None,
        preview: bool = False,
        question_answers: list[list[int]] | None = None,
        session_id: str | None = None,
        current_user: CurrentUser | None = None,
    ) -> dict[str, Any]:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._verify_preview_permission(repo, item_id, preview, current_user)
            await self._ensure_not_course_staff_for_item(
                session, repo, user_id, item_id, current_user, preview=preview
            )

            # BR_ACCESS_001: Practice Quizzes are open in Audit Mode.
            # Only Graded Quizzes require Paid Mode authorization.
            item_type_str = await repo.get_item_type(item_id)
            is_graded = is_graded_quiz_item(item_type_str)

            await self._verify_paid_quiz_access(
                session, repo, user_id, item_id, is_graded, preview
            )

            matrix = await self._get_quiz_matrix(repo, item_id)
            (
                duration_minutes,
                passing_threshold,
                max_attempts,
                cooldown_hours,
            ) = self._resolve_matrix_params(matrix, duration_override=duration_minutes)

            # 1. Verify Honor Code
            honor = await repo.get_honor_code(user_id, item_id)
            if (not honor or not honor.is_agreed) and not preview:
                logger.warning(
                    "User %s attempted to submit quiz %s without agreeing to honor code",
                    user_id,
                    item_id,
                )
                return {
                    "score_percent": 0.0,
                    "passed": False,
                    "attempts_left": 0,
                    "cooldown_seconds_left": 0,
                    "answer_explanations": [
                        "Bạn phải xác nhận Cam kết Trung thực trước khi thực hiện bài thi."
                    ],
                    "max_attempts": max_attempts,
                    "cooldown_hours": cooldown_hours,
                }

            now = datetime.now(UTC)

            if preview:
                effective_seed = (
                    session_seed
                    if session_seed is not None
                    else DEFAULT_PREVIEW_SESSION_SEED
                )
                generated_qs = await self.generate_quiz_session_questions(
                    repo, item_id, seed=effective_seed
                )
                effective_answers = QuizActiveSession.normalize_draft_answers(
                    question_answers or [], generated_qs
                )
                return await self._grade_and_persist_submission(
                    repo=repo,
                    user_id=user_id,
                    item_id=item_id,
                    generated_qs=generated_qs,
                    answers=effective_answers,
                    passing_threshold=passing_threshold,
                    duration_minutes=duration_minutes,
                    max_attempts=max_attempts,
                    cooldown_hours=cooldown_hours,
                    is_graded=is_graded,
                    preview=True,
                    is_timeout=False,
                    now=now,
                )

            active_session = await repo.get_quiz_active_session(user_id, item_id)
            if not active_session:
                raise ValueError(
                    "Không tìm thấy phiên làm bài đang diễn ra. Vui lòng bắt đầu phiên làm bài mới."
                )
            if (
                session_id
                and active_session.session_id
                and session_id != active_session.session_id
            ):
                raise ValueError(
                    "Phiên làm bài này đã được thay thế hoặc đã nộp ở cửa sổ khác."
                )

            generated_qs = active_session.questions_json
            is_timeout = active_session.is_expired(now)

            if active_session.is_expired(
                now, grace_seconds=QUIZ_DRAFT_KEEPALIVE_GRACE_SECONDS
            ):
                effective_answers = active_session.draft_answers
            elif question_answers is not None:
                effective_answers = QuizActiveSession.normalize_draft_answers(
                    question_answers, generated_qs
                )
            else:
                effective_answers = active_session.draft_answers

            return await self._grade_and_persist_submission(
                repo=repo,
                user_id=user_id,
                item_id=item_id,
                generated_qs=generated_qs,
                answers=effective_answers,
                passing_threshold=passing_threshold,
                duration_minutes=duration_minutes,
                max_attempts=max_attempts,
                cooldown_hours=cooldown_hours,
                is_graded=is_graded,
                preview=False,
                is_timeout=is_timeout,
                now=now,
                active_session_id=active_session.session_id,
            )

    async def create_question_bank(
        self,
        course_id: str,
        title: str,
        category: str,
        description: str,
        current_user: CurrentUser | None = None,
    ) -> QuestionBank:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=course_id,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="tạo ngân hàng câu hỏi",
            )
            return await repo.create_question_bank(
                course_id=course_id,
                title=title,
                category=category,
                description=description,
            )

    async def list_question_banks(
        self, course_id: str, current_user: CurrentUser | None = None
    ) -> list[QuestionBank]:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            if current_user is not None:
                await self._verify_course_staff(
                    session,
                    repo,
                    current_user,
                    course_id=course_id,
                    required_permission=CoursePermission.MANAGE_CURRICULUM,
                    action_name="xem ngân hàng câu hỏi",
                )
            return await repo.list_question_banks(course_id=course_id)

    async def delete_question_bank(
        self, bank_id: str, current_user: CurrentUser | None = None
    ) -> bool:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            bank_course_id = await repo.get_course_id_by_bank_id(bank_id)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=bank_course_id or None,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="xóa bộ câu hỏi",
            )
            linked_quiz_count = await repo.count_quiz_matrices_by_bank_id(bank_id)
            if linked_quiz_count > 0:
                raise ValueError(
                    f"Không thể xóa bộ câu hỏi đang được sử dụng bởi {linked_quiz_count} bài kiểm tra. "
                    "Vui lòng gỡ liên kết hoặc đổi bộ câu hỏi trong bài kiểm tra trước khi xóa."
                )
            return await repo.delete_question_bank(bank_id=bank_id)

    async def add_question_to_bank(
        self,
        bank_id: str,
        text: str,
        question_type: str,
        difficulty: str,
        explanation: str,
        options_data: list[dict],
        topic: str = "Tổng quan",
        current_user: CurrentUser | None = None,
    ) -> Question:
        _ensure_supported_question_type(question_type)
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            bank_course_id = await repo.get_course_id_by_bank_id(bank_id)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=bank_course_id or None,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="thêm câu hỏi vào ngân hàng",
            )
            return await repo.add_question_to_bank(
                bank_id=bank_id,
                text=text,
                question_type=question_type,
                difficulty=difficulty,
                explanation=explanation,
                options_data=options_data,
                topic=topic or "Tổng quan",
            )

    async def configure_quiz_matrix(
        self,
        item_id: str,
        bank_id: str,
        time_limit_minutes: int,
        passing_threshold_percent: float,
        easy_count: int,
        medium_count: int,
        hard_count: int,
        shuffle_options: bool,
        max_attempts: int,
        cooldown_hours: int,
        current_user: CurrentUser | None = None,
    ) -> QuizMatrix:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                item_id=item_id,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="cấu hình ma trận đề thi",
            )
            _, course = await self._resolve_course_for_item(session, repo, item_id)
            if course is not None and (
                str(getattr(course, "status", "")).upper().endswith("PUBLISHED")
            ):
                raise PermissionError(
                    "Không thể thay đổi ma trận đề thi khi khóa học đã được xuất bản (PUBLISHED)."
                )
            if easy_count < 0 or medium_count < 0 or hard_count < 0:
                raise ValueError("Số lượng câu hỏi theo độ khó không được âm.")
            if (easy_count + medium_count + hard_count) <= 0:
                raise ValueError(
                    "Ma trận đề thi phải yêu cầu ít nhất 1 câu hỏi (Dễ, Trung bình hoặc Khó)."
                )
            available_counts = await repo.get_question_bank_difficulty_counts(bank_id)
            if available_counts is not None:
                shortages: list[str] = []
                for diff_key, requested in (
                    ("EASY", easy_count),
                    ("MEDIUM", medium_count),
                    ("HARD", hard_count),
                ):
                    available = available_counts.get(diff_key, 0)
                    if requested > available:
                        label = DIFFICULTY_LABELS_VI.get(diff_key, diff_key)
                        shortages.append(
                            f"mức {label} (cần {requested}, hiện có {available})"
                        )
                if shortages:
                    raise ValueError(
                        "Bộ câu hỏi không đủ câu cho cấu hình ma trận đề thi: "
                        + ", ".join(shortages)
                        + ". Vui lòng bổ sung câu hỏi vào bộ hoặc giảm số câu cấu hình."
                    )
            return await repo.configure_quiz_matrix(
                item_id=item_id,
                bank_id=bank_id,
                time_limit_minutes=time_limit_minutes,
                passing_threshold_percent=passing_threshold_percent,
                easy_count=easy_count,
                medium_count=medium_count,
                hard_count=hard_count,
                shuffle_options=shuffle_options,
                max_attempts=max_attempts,
                cooldown_hours=cooldown_hours,
            )

    async def get_quiz_matrix(
        self, item_id: str, current_user: CurrentUser | None = None
    ) -> QuizMatrix | None:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            if current_user is not None:
                await self._verify_course_staff(
                    session,
                    repo,
                    current_user,
                    item_id=item_id,
                    required_permission=CoursePermission.MANAGE_CURRICULUM,
                    action_name="xem ma trận đề thi",
                )
            return await repo.get_quiz_matrix(item_id=item_id)

    async def _ensure_bank_matrices_satisfied_after_removal(
        self,
        repo: AssessmentRepositoryInterface,
        bank_id: str,
        removed_difficulty: str,
        action_verb: str,
    ) -> None:
        matrices = await repo.get_quiz_matrices_by_bank_id(bank_id)
        if not matrices:
            return
        counts = await repo.get_question_bank_difficulty_counts(bank_id)
        if counts is None:
            return
        norm_diff = normalize_question_difficulty(removed_difficulty)
        attr_map = {
            "EASY": "easy_count",
            "MEDIUM": "medium_count",
            "HARD": "hard_count",
        }
        attr_name = attr_map.get(norm_diff)
        if not attr_name:
            return
        required_count = max(int(getattr(m, attr_name, 0)) for m in matrices)
        current_count = counts.get(norm_diff, 0)
        if required_count > 0 and (current_count - 1) < required_count:
            label = DIFFICULTY_LABELS_VI.get(norm_diff, norm_diff)
            affected_count = sum(
                1
                for m in matrices
                if int(getattr(m, attr_name, 0)) > (current_count - 1)
            )
            raise ValueError(
                f"Không thể {action_verb} câu hỏi mức {label} này vì đang có {affected_count} bài kiểm tra "
                f"yêu cầu tối thiểu {required_count} câu mức {label} (hiện bộ câu hỏi chỉ có {current_count} câu). "
                "Vui lòng bổ sung câu hỏi thay thế hoặc giảm cấu hình đề thi trước."
            )

    async def delete_question(
        self, question_id: str, current_user: CurrentUser | None = None
    ) -> bool:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            q_course_id = await repo.get_course_id_by_question_id(question_id)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=q_course_id or None,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="xóa câu hỏi",
            )
            existing = await repo.get_question_by_id(question_id)
            if existing is not None:
                await self._ensure_bank_matrices_satisfied_after_removal(
                    repo=repo,
                    bank_id=existing.bank_id,
                    removed_difficulty=existing.difficulty,
                    action_verb="xóa",
                )
            return await repo.delete_question(question_id=question_id)

    async def update_question(
        self,
        question_id: str,
        text: str,
        question_type: str,
        difficulty: str,
        explanation: str,
        options_data: list[dict],
        topic: str = "Tổng quan",
        current_user: CurrentUser | None = None,
    ) -> Question:
        _ensure_supported_question_type(question_type)
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            q_course_id = await repo.get_course_id_by_question_id(question_id)
            await self._verify_course_staff(
                session,
                repo,
                current_user,
                course_id=q_course_id or None,
                required_permission=CoursePermission.MANAGE_CURRICULUM,
                action_name="cập nhật câu hỏi",
            )
            existing = await repo.get_question_by_id(question_id)
            if existing is not None:
                old_diff = normalize_question_difficulty(existing.difficulty)
                new_diff = normalize_question_difficulty(difficulty)
                if old_diff != new_diff:
                    await self._ensure_bank_matrices_satisfied_after_removal(
                        repo=repo,
                        bank_id=existing.bank_id,
                        removed_difficulty=old_diff,
                        action_verb="đổi độ khó của",
                    )
            return await repo.update_question(
                question_id=question_id,
                text=text,
                question_type=question_type,
                difficulty=difficulty,
                explanation=explanation,
                options_data=options_data,
                topic=topic or "Tổng quan",
            )

    async def get_quiz_attempt_history(
        self, user_id: str, item_id: str
    ) -> dict[str, Any]:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            submissions = await repo.get_quiz_submissions(user_id, item_id)
            matrix = await self._get_quiz_matrix(repo, item_id)

            max_attempts = (
                matrix.max_attempts
                if (matrix and matrix.max_attempts > 0)
                else MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN
            )
            passing_threshold = (
                matrix.passing_threshold_percent
                if (matrix and matrix.passing_threshold_percent > 0)
                else DEFAULT_PASSING_THRESHOLD_PERCENT
            )
            time_limit = (
                matrix.time_limit_minutes
                if (matrix and matrix.time_limit_minutes > 0)
                else DEFAULT_QUIZ_TIME_LIMIT_MINUTES
            )

            now = datetime.now(UTC)
            item_type_str = await repo.get_item_type(item_id)
            is_graded = is_graded_quiz_item(item_type_str)

            cooldown_sec = 0
            has_passed = any(s.passed for s in submissions) if submissions else False
            highest_score = max((s.score_percent for s in submissions), default=0.0)

            if is_graded:
                cooldown = await repo.get_quiz_cooldown(user_id, item_id)
                failed_count = (
                    cooldown.effective_failed_attempts(now) if cooldown else 0
                )
                attempts_left = (
                    max(0, max_attempts - failed_count)
                    if not has_passed
                    else max_attempts
                )
                if (
                    cooldown
                    and cooldown.is_in_cooldown(now)
                    and cooldown.cooldown_until
                ):
                    try:
                        until_dt = datetime.fromisoformat(cooldown.cooldown_until)
                        if until_dt.tzinfo is None:
                            until_dt = until_dt.replace(tzinfo=UTC)
                        cooldown_sec = max(0, int((until_dt - now).total_seconds()))
                    except (ValueError, TypeError):
                        cooldown_sec = 0
            else:
                attempts_left = UNLIMITED_ATTEMPTS_SENTINEL

            # Fetch all answers for aggregate topic mastery
            all_user_answers = await repo.get_quiz_submission_answers_for_user_item(
                user_id, item_id
            )
            # Group answers by submission_id to avoid N+1 queries
            answers_by_sub: dict[str, list[QuizSubmissionAnswer]] = {}
            for ans in all_user_answers:
                answers_by_sub.setdefault(ans.submission_id, []).append(ans)

            # An attempt with no answer at all (e.g. an abandoned session) says
            # nothing about what the learner knows
            aggregate_mastery = calculate_topic_mastery(
                [
                    ans
                    for sub_answers in answers_by_sub.values()
                    if any(a.selected_option_indices for a in sub_answers)
                    for ans in sub_answers
                ]
            )

            # Build summaries
            attempts_summary: list[dict[str, Any]] = []
            for sub in sorted(
                submissions, key=lambda s: s.attempt_number, reverse=True
            ):
                sub_answers = answers_by_sub.get(sub.id, [])
                total_q = len(sub_answers)
                correct_q = sum(1 for a in sub_answers if a.is_correct)

                attempts_summary.append(
                    {
                        "submission_id": sub.id,
                        "attempt_number": sub.attempt_number,
                        "score_percent": sub.score_percent,
                        "passed": sub.passed,
                        "total_questions": total_q,
                        "correct_count": correct_q,
                        "submitted_at": sub.created_at,
                    }
                )

            return {
                "attempts": attempts_summary,
                "aggregate_topic_mastery": [
                    {
                        "topic": m.topic,
                        "total_questions": m.total_questions,
                        "correct_questions": m.correct_questions,
                        "mastery_percent": m.mastery_percent,
                        "mastery_level": m.mastery_level,
                        "recommendation": m.recommendation,
                    }
                    for m in aggregate_mastery
                ],
                "highest_score_percent": highest_score,
                "has_passed": has_passed,
                "attempts_left": attempts_left,
                "max_attempts": (
                    max_attempts if is_graded else UNLIMITED_ATTEMPTS_SENTINEL
                ),
                "cooldown_seconds_left": cooldown_sec,
                "passing_threshold_percent": passing_threshold,
                "time_limit_minutes": time_limit,
            }

    async def get_quiz_attempt_detail(
        self,
        user_id: str,
        submission_id: str,
        is_staff: bool = False,
        current_user: CurrentUser | None = None,
    ) -> dict[str, Any]:
        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            submission = await repo.get_quiz_submission_by_id(submission_id)
            if not submission:
                raise ValueError("Không tìm thấy bài nộp.")

            is_course_staff = is_staff
            if current_user is not None:
                is_course_staff = (
                    current_user.is_admin
                    or await repo.is_course_staff_for_item(
                        submission.item_id, current_user.id
                    )
                )

            # Layer 3: ReBAC IDOR protection (scoped strictly to course staff / admin)
            if submission.user_id != user_id and not is_course_staff:
                raise PermissionError(
                    "Bạn không có quyền xem chi tiết bài làm của học viên khác."
                )

            answers = await repo.get_quiz_submission_answers(submission_id)
            topic_mastery = calculate_topic_mastery(answers)

            item_type_str = await repo.get_item_type(submission.item_id)
            is_graded = is_graded_quiz_item(item_type_str)

            # Adaptive Answer Masking (Academic Integrity)
            # If user has not passed, correct answers and explanations MUST REMAIN MASKED
            # even when in cooldown or out of attempts for current batch, preventing sacrifice exploits.
            is_answer_masked = False
            if is_graded and not is_course_staff:
                all_subs = await repo.get_quiz_submissions(user_id, submission.item_id)
                has_passed = any(s.passed for s in all_subs)
                if not has_passed:
                    is_answer_masked = True

            answers_detail: list[dict[str, Any]] = []
            for a in answers:
                opts = [o["text"] for o in a.options_json] if a.options_json else []
                correct_indices = (
                    [o["index"] for o in a.options_json if o.get("is_correct")]
                    if (a.options_json and not is_answer_masked)
                    else []
                )
                explanation_text = a.explanation if not is_answer_masked else ""

                answers_detail.append(
                    {
                        "question_id": a.question_id,
                        "question_text": a.question_text,
                        "question_type": a.question_type,
                        "topic": a.topic,
                        "options": opts,
                        "selected_option_indices": a.selected_option_indices,
                        "correct_option_indices": correct_indices,
                        "is_correct": a.is_correct,
                        "explanation": explanation_text,
                        "order_index": a.order_index,
                        "is_answer_masked": is_answer_masked,
                    }
                )

            return {
                "submission_id": submission.id,
                "item_id": submission.item_id,
                "attempt_number": submission.attempt_number,
                "score_percent": submission.score_percent,
                "passed": submission.passed,
                "submitted_at": submission.created_at,
                "answers": answers_detail,
                "topic_mastery": [
                    {
                        "topic": m.topic,
                        "total_questions": m.total_questions,
                        "correct_questions": m.correct_questions,
                        "mastery_percent": m.mastery_percent,
                        "mastery_level": m.mastery_level,
                        "recommendation": m.recommendation,
                    }
                    for m in topic_mastery
                ],
                "is_answer_masked": is_answer_masked,
            }
