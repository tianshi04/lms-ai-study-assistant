from datetime import UTC, datetime

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy import (
    Enum as SQLEnum,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.modules.catalog.domain import (
    CourseStatus,
    ItemType,
    LearningItemRevisionStatus,
)
from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
from src.shared.infrastructure.database import Base


class SpecializationModel(Base):
    __tablename__ = "specializations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    partner_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    partner_logo_url: Mapped[str] = mapped_column(
        String(512), nullable=False, default=""
    )
    course_ids: Mapped[list[str]] = mapped_column(
        ARRAY(String(64)), nullable=False, default=list
    )
    owner_id: Mapped[str] = mapped_column(
        String(64), nullable=False, default="", server_default=""
    )
    organization_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default=INTERNAL_SYSTEM_ORG_ID,
        server_default=INTERNAL_SYSTEM_ORG_ID,
        index=True,
    )
    issuer_partner_id: Mapped[str | None] = mapped_column(
        String(64),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )


class CategoryModel(Base):
    __tablename__ = "categories"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    slug: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    type: Mapped[str] = mapped_column(String(32), nullable=False)  # SUBJECT or LEVEL
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


class CourseModel(Base):
    __tablename__ = "courses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default=INTERNAL_SYSTEM_ORG_ID,
        server_default=INTERNAL_SYSTEM_ORG_ID,
        index=True,
    )
    issuer_partner_id: Mapped[str | None] = mapped_column(
        String(64),
        ForeignKey("partners.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    partner_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    partner_logo_url: Mapped[str] = mapped_column(
        String(512), nullable=False, default=""
    )

    subject: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default="UNSPECIFIED"
    )
    level: Mapped[str] = mapped_column(
        String(32), nullable=False, server_default="UNSPECIFIED"
    )
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    average_rating: Mapped[float] = mapped_column(
        Float, nullable=False, server_default="0.0"
    )
    review_count: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default="0"
    )
    financial_aid_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    price: Mapped[float] = mapped_column(
        Numeric(12, 2, asdecimal=False), nullable=False, server_default="1190000.0"
    )
    currency: Mapped[str] = mapped_column(
        String(8), nullable=False, server_default="VND"
    )
    is_plus_eligible: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    status: Mapped[CourseStatus] = mapped_column(
        SQLEnum(CourseStatus),
        nullable=False,
        default=CourseStatus.DRAFT,
        server_default="DRAFT",
    )
    rejection_reason: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    foundational_course_ids: Mapped[list[str]] = mapped_column(
        ARRAY(String(64)),
        nullable=False,
        default=list,
        server_default="{}",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        server_default=func.now(),
    )
    published_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        index=True,
    )

    week_modules: Mapped[list["WeekModuleModel"]] = relationship(
        "WeekModuleModel",
        back_populates="course",
        cascade="all, delete-orphan",
        order_by="WeekModuleModel.week_number",
        lazy="selectin",
    )
    collaborators: Mapped[list["CourseCollaboratorModel"]] = relationship(
        "CourseCollaboratorModel",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class WeekModuleModel(Base):
    __tablename__ = "week_modules"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    week_number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")

    course: Mapped["CourseModel"] = relationship(
        "CourseModel", back_populates="week_modules"
    )
    lessons: Mapped[list["LessonModel"]] = relationship(
        "LessonModel",
        back_populates="week_module",
        cascade="all, delete-orphan",
        order_by="LessonModel.order_index",
        lazy="selectin",
    )


class LessonModel(Base):
    __tablename__ = "lessons"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    week_module_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("week_modules.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    estimated_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    order_index: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )

    week_module: Mapped["WeekModuleModel"] = relationship(
        "WeekModuleModel", back_populates="lessons"
    )
    items: Mapped[list["LearningItemModel"]] = relationship(
        "LearningItemModel",
        back_populates="lesson",
        cascade="all, delete-orphan",
        order_by="LearningItemModel.order_index",
        lazy="selectin",
    )


class LearningItemModel(Base):
    __tablename__ = "learning_items"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    lesson_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("lessons.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    type: Mapped[ItemType] = mapped_column(
        SQLEnum(ItemType), nullable=False, default=ItemType.UNSPECIFIED
    )
    estimated_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    video_url: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    reading_markdown: Mapped[str] = mapped_column(Text, nullable=False, default="")
    order_index: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    starter_code: Mapped[str] = mapped_column(Text, nullable=False, default="")
    test_cases_json: Mapped[str] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False, default=""
    )
    language: Mapped[str] = mapped_column(String(32), nullable=False, default="")
    rubric_criteria_json: Mapped[str] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False, default=""
    )
    quiz_matrix_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    essay_grading_mode: Mapped[str] = mapped_column(
        String(32), nullable=False, default="PEER_REVIEW", server_default="PEER_REVIEW"
    )
    required_peer_reviews: Mapped[int] = mapped_column(
        Integer, nullable=False, default=3, server_default="3"
    )
    cold_start_hours: Mapped[int] = mapped_column(
        Integer, nullable=False, default=48, server_default="48"
    )
    essay_max_attempts: Mapped[int] = mapped_column(
        Integer, nullable=False, default=3, server_default="3"
    )

    lesson: Mapped["LessonModel"] = relationship("LessonModel", back_populates="items")
    interactive_transcripts: Mapped[list["InteractiveTranscriptModel"]] = relationship(
        "InteractiveTranscriptModel",
        back_populates="item",
        cascade="all, delete-orphan",
        order_by="InteractiveTranscriptModel.timestamp_seconds",
        lazy="selectin",
    )
    in_video_quizzes: Mapped[list["InVideoQuizModel"]] = relationship(
        "InVideoQuizModel",
        back_populates="item",
        cascade="all, delete-orphan",
        order_by="InVideoQuizModel.timestamp_seconds",
        lazy="selectin",
    )
    subtitle_tracks: Mapped[list["LearningItemSubtitleModel"]] = relationship(
        "LearningItemSubtitleModel",
        back_populates="item",
        cascade="all, delete-orphan",
        order_by="LearningItemSubtitleModel.is_default.desc(), LearningItemSubtitleModel.language",
        lazy="selectin",
    )


class LearningItemSubtitleModel(Base):
    __tablename__ = "learning_item_subtitles"
    __table_args__ = (
        UniqueConstraint(
            "item_id", "language", name="uq_learning_item_subtitles_item_lang"
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    item_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("learning_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    language: Mapped[str] = mapped_column(String(16), nullable=False)
    label: Mapped[str] = mapped_column(String(64), nullable=False)
    vtt_url: Mapped[str] = mapped_column(String(512), nullable=False)
    source: Mapped[str] = mapped_column(
        String(32), nullable=False, default="MANUAL", server_default="MANUAL"
    )
    verification_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="UNVERIFIED",
        server_default="UNVERIFIED",
    )
    is_default: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    is_visible: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    cue_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    content_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    source_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    verified_by: Mapped[str | None] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        onupdate=lambda: datetime.now(UTC),
        server_default=func.now(),
    )

    item: Mapped["LearningItemModel"] = relationship(
        "LearningItemModel", back_populates="subtitle_tracks"
    )


class InteractiveTranscriptModel(Base):
    __tablename__ = "interactive_transcripts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("learning_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    timestamp_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)

    item: Mapped["LearningItemModel"] = relationship(
        "LearningItemModel", back_populates="interactive_transcripts"
    )


class InVideoQuizModel(Base):
    __tablename__ = "in_video_quizzes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    item_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("learning_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    timestamp_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    options: Mapped[list[str]] = mapped_column(
        JSON().with_variant(ARRAY(Text), "postgresql"), nullable=False
    )
    correct_option_index: Mapped[int] = mapped_column(Integer, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False, default="")

    item: Mapped["LearningItemModel"] = relationship(
        "LearningItemModel", back_populates="in_video_quizzes"
    )


class CourseReviewModel(Base):
    __tablename__ = "course_reviews"
    __table_args__ = (
        UniqueConstraint("user_id", "course_id", name="uq_course_reviews_user_course"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    user_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    rating_stars: Mapped[int] = mapped_column(Integer, nullable=False)
    comment_text: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)
    is_verified_completer: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    helpful_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )


class CourseReviewReactionModel(Base):
    __tablename__ = "course_review_reactions"
    __table_args__ = (
        UniqueConstraint(
            "user_id", "review_id", name="uq_course_review_reactions_user_review"
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False)
    review_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("course_reviews.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


class LowReviewAcknowledgementModel(Base):
    """Marks a low-rating course review as looked at by a Super Admin.

    The dashboard hides an acknowledged review until the reviewer edits it again
    (an edit refreshes ``course_reviews.created_at``, which then postdates
    ``acknowledged_at``), so settled alerts do not stay on the list forever.
    """

    __tablename__ = "low_review_acknowledgements"

    review_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("course_reviews.id", ondelete="CASCADE"),
        primary_key=True,
    )
    acknowledged_by: Mapped[str | None] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    acknowledged_at: Mapped[str] = mapped_column(String(64), nullable=False)


class CourseAnnouncementModel(Base):
    __tablename__ = "course_announcements"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    author_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    author_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


class CourseStudentReminderModel(Base):
    __tablename__ = "course_student_reminders"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sender_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    sender_name: Mapped[str] = mapped_column(String(128), nullable=False, default="")
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    recipient_ids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    recipient_names_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="[]"
    )
    recipient_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False, index=True)


class CourseCollaboratorModel(Base):
    __tablename__ = "course_collaborators"
    __table_args__ = (
        UniqueConstraint(
            "course_id", "user_id", name="uq_course_collaborators_course_user"
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


class CourseAuditLogModel(Base):
    __tablename__ = "course_audit_logs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    actor_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    target_user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(64), nullable=False)
    details: Mapped[str] = mapped_column(Text, nullable=True, default="")
    created_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class CourseEmbeddingModel(Base):
    __tablename__ = "course_embeddings"
    __table_args__ = (
        Index(
            "idx_course_embeddings_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        primary_key=True,
    )
    embedding: Mapped[list[float]] = mapped_column(Vector(384), nullable=False)
    payload_text: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False)


class UserSearchHistoryModel(Base):
    __tablename__ = "user_search_history"
    __table_args__ = (
        Index("ix_user_search_history_user_created", "user_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    search_query: Mapped[str] = mapped_column(String(255), nullable=False)
    filters_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    result_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


class LearningItemRevisionModel(Base):
    __tablename__ = "learning_item_revisions"
    __table_args__ = (
        Index("ix_learning_item_revisions_item_status", "item_id", "status"),
        Index(
            "uq_learning_item_revisions_pending_item",
            "item_id",
            unique=True,
            postgresql_where=text("status = 'PENDING_REVIEW'"),
        ),
        Index("ix_learning_item_revisions_course_status", "course_id", "status"),
        Index("ix_learning_item_revisions_org_status", "organization_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    course_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    lesson_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("lessons.id", ondelete="CASCADE"),
        nullable=False,
    )
    item_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("learning_items.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    organization_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default=INTERNAL_SYSTEM_ORG_ID,
        server_default=INTERNAL_SYSTEM_ORG_ID,
        index=True,
    )
    status: Mapped[LearningItemRevisionStatus] = mapped_column(
        SQLEnum(LearningItemRevisionStatus),
        nullable=False,
        default=LearningItemRevisionStatus.PENDING_REVIEW,
        server_default="PENDING_REVIEW",
        index=True,
    )
    proposed_payload_json: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
        nullable=False,
        default=dict,
    )
    previous_snapshot_json: Mapped[dict] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"),
        nullable=False,
        default=dict,
    )
    submitted_by: Mapped[str | None] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    submitted_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    reviewed_by: Mapped[str | None] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewed_at: Mapped[str] = mapped_column(
        String(64), nullable=False, default="", server_default=""
    )
    rejection_reason: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
