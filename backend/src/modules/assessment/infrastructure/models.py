from datetime import datetime
from typing import Any

from sqlalchemy import (
    ARRAY,
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.modules.assessment.domain import (
    DEFAULT_PASSING_THRESHOLD_PERCENT,
    DEFAULT_QUIZ_EASY_COUNT,
    DEFAULT_QUIZ_HARD_COUNT,
    DEFAULT_QUIZ_MEDIUM_COUNT,
    DEFAULT_QUIZ_TIME_LIMIT_MINUTES,
    MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN,
    QUIZ_COOLDOWN_HOURS,
)
from src.shared.infrastructure.database import Base


class HonorCodeModel(Base):
    __tablename__ = "honor_code_agreements"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)  # user_id:item_id
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    is_agreed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    agreed_at: Mapped[str] = mapped_column(String(64), nullable=False)


class QuizSubmissionModel(Base):
    __tablename__ = "quiz_submissions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    selected_option_indexes: Mapped[list[int]] = mapped_column(
        ARRAY(Integer), nullable=False
    )
    score_percent: Mapped[float] = mapped_column(Float, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    attempt_number: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)

    answers: Mapped[list["QuizSubmissionAnswerModel"]] = relationship(
        "QuizSubmissionAnswerModel",
        back_populates="submission",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class QuizSubmissionAnswerModel(Base):
    __tablename__ = "quiz_submission_answers"
    __table_args__ = (
        UniqueConstraint(
            "submission_id", "order_index", name="uq_submission_answer_order"
        ),
        Index("ix_sub_answers_submission_topic", "submission_id", "topic"),
        Index("ix_sub_answers_submission_correct", "submission_id", "is_correct"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    submission_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("quiz_submissions.id", ondelete="CASCADE"),
        nullable=False,
    )
    question_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    question_text: Mapped[str] = mapped_column(Text, nullable=False)
    question_type: Mapped[str] = mapped_column(
        String(32), nullable=False, default="SINGLE_CHOICE"
    )
    topic: Mapped[str] = mapped_column(
        String(128), nullable=False, default="Tổng quan", server_default="Tổng quan"
    )
    options_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    selected_option_indices: Mapped[list[int]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    submission: Mapped["QuizSubmissionModel"] = relationship(
        "QuizSubmissionModel", back_populates="answers"
    )


class QuizCooldownModel(Base):
    __tablename__ = "quiz_cooldowns"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)  # user_id:item_id
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    failed_attempts_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )
    last_attempt_at: Mapped[str | None] = mapped_column(String(64), nullable=True)
    cooldown_until: Mapped[str | None] = mapped_column(String(64), nullable=True)


class LabSubmissionModel(Base):
    __tablename__ = "lab_submissions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    source_code: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[str] = mapped_column(String(32), nullable=False, default="python")
    score_percent: Mapped[float] = mapped_column(Float, nullable=False)
    passed: Mapped[bool] = mapped_column(Boolean, nullable=False)
    total_test_cases: Mapped[int] = mapped_column(Integer, nullable=False)
    passed_test_cases: Mapped[int] = mapped_column(Integer, nullable=False)
    test_logs: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


class PeerAssignmentSubmissionModel(Base):
    __tablename__ = "peer_assignment_submissions"
    __table_args__ = (
        UniqueConstraint("user_id", "item_id", name="uq_peer_submission_user_item"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    submission_url: Mapped[str] = mapped_column(Text, nullable=False, default="")
    text_content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)
    final_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    graded_by_staff: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    attempt_number: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    staff_feedback: Mapped[str | None] = mapped_column(Text, nullable=True)
    graded_by_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    grader_role: Mapped[str | None] = mapped_column(String(32), nullable=True)
    grade_source: Mapped[str] = mapped_column(
        String(32), nullable=False, default="PEER_REVIEW", server_default="PEER_REVIEW"
    )
    locked_by_user_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )
    locked_at: Mapped[str | None] = mapped_column(String(64), nullable=True)
    lock_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    rubric_scores_json: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
        nullable=False,
        default=dict,
        server_default="{}",
    )
    staff_evaluations_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
        nullable=False,
        default=list,
        server_default="[]",
    )
    published_at: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="SUBMITTED",
        server_default="SUBMITTED",
        index=True,
    )
    review_duty_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="PENDING",
        server_default="PENDING",
        index=True,
    )
    review_duty_waived_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    previous_best_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    previous_best_grade_source: Mapped[str | None] = mapped_column(
        String(32), nullable=True
    )
    previous_best_published_at: Mapped[str | None] = mapped_column(
        String(64), nullable=True
    )


class PeerReviewModel(Base):
    __tablename__ = "peer_reviews"
    __table_args__ = (
        UniqueConstraint(
            "submission_id",
            "reviewer_user_id",
            "submission_attempt_number",
            name="uq_peer_review_sub_reviewer_attempt",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    submission_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    reviewer_user_id: Mapped[str] = mapped_column(
        String(64), nullable=False, index=True
    )
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    submission_attempt_number: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    rubric_criteria_json: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    feedback: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    total_score: Mapped[float] = mapped_column(Float, nullable=False)
    is_outlier: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


class PeerReviewAssignmentModel(Base):
    __tablename__ = "peer_review_assignments"
    __table_args__ = (
        UniqueConstraint(
            "submission_id",
            "reviewer_user_id",
            "submission_attempt_number",
            name="uq_peer_review_assignment_sub_reviewer_attempt",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    submission_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    reviewer_user_id: Mapped[str] = mapped_column(
        String(64), nullable=False, index=True
    )
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    submission_attempt_number: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="ASSIGNED",
        server_default="ASSIGNED",
        index=True,
    )
    assigned_at: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )


class GradeAppealModel(Base):
    __tablename__ = "grade_appeals"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "submission_id",
            "attempt_number",
            name="uq_grade_appeal_user_submission_attempt",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    submission_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    attempt_number: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    appeal_reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PENDING")
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)
    reviewer_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    final_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class PeerReviewReportModel(Base):
    __tablename__ = "peer_review_reports"
    __table_args__ = (
        UniqueConstraint(
            "reporter_user_id",
            "peer_review_id",
            name="uq_peer_review_report_user_review",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    peer_review_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("peer_reviews.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    submission_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("peer_assignment_submissions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    reporter_user_id: Mapped[str] = mapped_column(
        String(64), nullable=False, index=True
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="PENDING_STAFF_REVIEW",
        server_default="PENDING_STAFF_REVIEW",
        index=True,
    )
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)
    reviewer_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resolution_notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class QuestionBankModel(Base):
    __tablename__ = "question_banks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    course_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(
        String(32), nullable=False, default="PRACTICE"
    )
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)

    questions: Mapped[list["QuestionModel"]] = relationship(
        "QuestionModel",
        back_populates="bank",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class QuestionModel(Base):
    __tablename__ = "questions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    bank_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("question_banks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    question_type: Mapped[str] = mapped_column(
        String(32), nullable=False, default="SINGLE_CHOICE"
    )
    difficulty: Mapped[str] = mapped_column(String(16), nullable=False, default="EASY")
    text: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    topic: Mapped[str] = mapped_column(
        String(128), nullable=False, default="Tổng quan", server_default="Tổng quan"
    )
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)

    bank: Mapped["QuestionBankModel"] = relationship(
        "QuestionBankModel", back_populates="questions"
    )
    options: Mapped[list["QuestionOptionModel"]] = relationship(
        "QuestionOptionModel",
        back_populates="question",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class QuestionOptionModel(Base):
    __tablename__ = "question_options"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    question_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("questions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    option_text: Mapped[str] = mapped_column(Text, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    question: Mapped["QuestionModel"] = relationship(
        "QuestionModel", back_populates="options"
    )


class QuizMatrixModel(Base):
    __tablename__ = "quiz_matrices"

    item_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    bank_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("question_banks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    time_limit_minutes: Mapped[int] = mapped_column(
        Integer, nullable=False, default=DEFAULT_QUIZ_TIME_LIMIT_MINUTES
    )
    passing_threshold_percent: Mapped[float] = mapped_column(
        Float, nullable=False, default=DEFAULT_PASSING_THRESHOLD_PERCENT
    )
    easy_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=DEFAULT_QUIZ_EASY_COUNT
    )
    medium_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=DEFAULT_QUIZ_MEDIUM_COUNT
    )
    hard_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=DEFAULT_QUIZ_HARD_COUNT
    )
    shuffle_options: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    max_attempts: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN,
        server_default=str(MAX_QUIZ_ATTEMPTS_BEFORE_COOLDOWN),
    )
    cooldown_hours: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=QUIZ_COOLDOWN_HOURS,
        server_default=str(QUIZ_COOLDOWN_HOURS),
    )


class QuizSessionModel(Base):
    """Stores the immutable question order and answer key for one quiz attempt."""

    __tablename__ = "quiz_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    questions_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    started_at: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[str] = mapped_column(String(64), nullable=False)
    time_limit_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    passing_threshold_percent: Mapped[float] = mapped_column(Float, nullable=False)
    submitted_at: Mapped[str | None] = mapped_column(String(64), nullable=True)


class QuizActiveSessionModel(Base):
    """Stores the active quiz attempt session to prevent race conditions and cheat exploits."""

    __tablename__ = "quiz_active_sessions"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)  # user_id:item_id
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    item_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    session_id: Mapped[str] = mapped_column(
        String(64), nullable=False, default="", server_default=""
    )
    session_seed: Mapped[int] = mapped_column(Integer, nullable=False)
    questions_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    draft_answers_json: Mapped[list[list[int]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
        nullable=False,
        default=list,
        server_default="[]",
    )
    draft_updated_at: Mapped[str] = mapped_column(
        String(64), nullable=False, default="", server_default=""
    )
    draft_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    started_at: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[str] = mapped_column(String(64), nullable=False)
