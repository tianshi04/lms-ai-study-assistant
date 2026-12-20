"""Tests for the isolated zero-data-loss E2E demo seeder (`python -m src.seed --demo`)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.catalog.domain import CourseStatus, ItemType
from src.modules.catalog.infrastructure.models import (
    CourseModel,
    LearningItemModel,
    LearningItemSubtitleModel,
    LessonModel,
    WeekModuleModel,
)
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.modules.identity.domain import UserRole
from src.modules.identity.infrastructure.models import UserModel
from src.modules.learning.infrastructure.models import LearningProgressModel
from src.modules.payment.infrastructure.models import CoursePurchaseModel
from src.scripts.seeds.demo_e2e import (
    DEMO_COURSE_DRAFT_ID,
    DEMO_COURSE_PUBLISHED_ID,
    DEMO_INSTRUCTOR_ID,
    DEMO_LEARNER_ID,
    DEMO_PARTNER_ID,
    DEMO_PREFIX,
    seed_demo_e2e_dataset,
)
from src.seed import parse_args
from src.shared.access_policy import AccessPolicyService
from src.shared.infrastructure.database import get_engine
from tests.conftest import check_postgres_available


def test_seed_cli_parses_demo_flags(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verify --demo, --demo-reset, and --demo-video-url CLI arguments parse cleanly."""
    monkeypatch.setattr(
        "sys.argv",
        [
            "seed.py",
            "--demo",
            "--demo-reset",
            "--demo-video-url",
            "https://www.youtube.com/watch?v=test1234567",
        ],
    )
    args = parse_args()
    assert args.demo is True
    assert args.demo_reset is True
    assert args.demo_video_url == "https://www.youtube.com/watch?v=test1234567"
    assert args.reset is False
    assert args.full is False


def test_demo_ids_use_strict_namespace_prefix() -> None:
    """Ensure core demo entity IDs stay isolated under the demo-e2e-* prefix."""
    for entity_id in (
        DEMO_PARTNER_ID,
        DEMO_INSTRUCTOR_ID,
        DEMO_LEARNER_ID,
        DEMO_COURSE_DRAFT_ID,
        DEMO_COURSE_PUBLISHED_ID,
    ):
        assert entity_id.startswith(DEMO_PREFIX)


@pytest.mark.asyncio
async def test_seed_demo_e2e_zero_data_loss_and_full_item_types() -> None:
    """Verify --demo preserves existing rows, seeds all 6 item types, and supports --demo-reset."""
    check_postgres_available()

    custom_video_url = "https://www.youtube.com/watch?v=demoCustom1"
    sentinel_user_id = "test-sentinel-existing-user"
    sentinel_course_id = "test-sentinel-existing-course"

    async with get_engine().connect() as conn:
        trans = await conn.begin()
        try:
            async with AsyncSession(bind=conn, expire_on_commit=False) as session:
                # Create unrelated "existing production" rows that must NEVER be touched
                session.add(
                    UserModel(
                        id=sentinel_user_id,
                        email="sentinel.existing@example.com",
                        full_name="Existing Prod User",
                        role=UserRole.LEARNER,
                        password_hash="sentinel_hash",
                    )
                )
                session.add(
                    CourseModel(
                        id=sentinel_course_id,
                        title="Existing Prod Course",
                        slug="test-sentinel-existing-course",
                        description="Must remain untouched",
                        status=CourseStatus.PUBLISHED,
                    )
                )
                await session.flush()

                # Run isolated demo seeder
                seeded_ids = await seed_demo_e2e_dataset(
                    session,
                    use_s3=False,
                    reset_demo=False,
                    video_url=custom_video_url,
                )
                assert seeded_ids == [DEMO_COURSE_DRAFT_ID, DEMO_COURSE_PUBLISHED_ID]

                # 1. Existing non-demo rows are 100% preserved
                assert await session.get(UserModel, sentinel_user_id) is not None
                assert await session.get(CourseModel, sentinel_course_id) is not None

                # 2. Both demo courses have 1 week and ALL 6 learning item types
                expected_types = {
                    ItemType.VIDEO,
                    ItemType.READING,
                    ItemType.PRACTICE_QUIZ,
                    ItemType.AUTO_GRADED_LAB,
                    ItemType.PEER_REVIEW,
                    ItemType.GRADED_QUIZ,
                }
                for cid in (DEMO_COURSE_DRAFT_ID, DEMO_COURSE_PUBLISHED_ID):
                    items = (
                        (
                            await session.execute(
                                select(LearningItemModel)
                                .join(
                                    LessonModel,
                                    LearningItemModel.lesson_id == LessonModel.id,
                                )
                                .join(
                                    WeekModuleModel,
                                    LessonModel.week_module_id == WeekModuleModel.id,
                                )
                                .where(WeekModuleModel.course_id == cid)
                            )
                        )
                        .scalars()
                        .all()
                    )
                    assert {item.type for item in items} == expected_types

                # 3. DRAFT course uses custom video URL and fails pre-submit ONLY on missing subtitle
                catalog_repo = SQLAlchemyCatalogRepository(session)
                draft_course = await catalog_repo.get_course_detail(
                    DEMO_COURSE_DRAFT_ID
                )
                assert draft_course is not None
                assert draft_course.status == CourseStatus.DRAFT
                draft_video = next(
                    item
                    for w in draft_course.week_modules
                    for lesson in w.lessons
                    for item in lesson.items
                    if item.type == ItemType.VIDEO
                )
                assert draft_video.video_url == custom_video_url
                checklist_errors = draft_course.check_pre_submit_checklist()
                assert len(checklist_errors) == 1
                assert "phụ đề" in checklist_errors[0].lower()

                # Once a verified subtitle is added, DRAFT course passes submit_for_launch()
                now_dt = datetime.now(UTC)
                session.add(
                    LearningItemSubtitleModel(
                        id="demo-e2e-draft-sub-test",
                        item_id=draft_video.id,
                        language="vi",
                        label="Tiếng Việt",
                        vtt_url="/coursera-assets/public/subtitles/demo-test.vtt",
                        source="AUTO_YOUTUBE",
                        verification_status="VERIFIED",
                        is_default=True,
                        is_visible=True,
                        cue_count=2,
                        content_version=1,
                        created_at=now_dt,
                        updated_at=now_dt,
                    )
                )
                await session.flush()
                draft_reloaded = await catalog_repo.get_course_detail(
                    DEMO_COURSE_DRAFT_ID
                )
                assert draft_reloaded is not None
                assert draft_reloaded.check_pre_submit_checklist() == []
                draft_reloaded.submit_for_launch()
                assert draft_reloaded.status == CourseStatus.PENDING_REVIEW

                # 4. PUBLISHED course learner has genuine direct purchase + 6/7 items done (only final quiz left)
                # Also verify ZERO demo-e2e-* users have ADMIN role (production security)
                demo_admins = (
                    (
                        await session.execute(
                            select(UserModel).where(
                                UserModel.id.like(f"{DEMO_PREFIX}%"),
                                UserModel.role == UserRole.ADMIN,
                            )
                        )
                    )
                    .scalars()
                    .all()
                )
                assert demo_admins == []

                learner = await session.get(UserModel, DEMO_LEARNER_ID)
                assert learner is not None
                assert learner.enterprise_seat_key is None
                is_paid, _ = await AccessPolicyService.verify_paid_access(
                    session, DEMO_LEARNER_ID, DEMO_COURSE_PUBLISHED_ID
                )
                assert is_paid is True

                purchase = await session.get(
                    CoursePurchaseModel, "demo-e2e-purchase-pub-1"
                )
                assert purchase is not None
                assert purchase.user_id == DEMO_LEARNER_ID
                assert purchase.course_id == DEMO_COURSE_PUBLISHED_ID
                assert purchase.status == "COMPLETED"

                pub_course = await session.get(CourseModel, DEMO_COURSE_PUBLISHED_ID)
                assert pub_course is not None
                assert "[Demo" not in pub_course.title
                assert pub_course.subject == "cat-subj-ds"
                assert pub_course.level == "cat-lvl-beg"

                progress = await session.get(
                    LearningProgressModel,
                    f"{DEMO_LEARNER_ID}:{DEMO_COURSE_PUBLISHED_ID}",
                )
                assert progress is not None
                assert len(progress.completed_item_ids) == 6
                assert (
                    "demo-e2e-pub-item-graded-quiz" not in progress.completed_item_ids
                )

                # Verify 20-learner cohort & course aggregate rating
                cohort_student_01 = await session.get(UserModel, "demo-e2e-student-01")
                cohort_student_20 = await session.get(UserModel, "demo-e2e-student-20")
                assert cohort_student_01 is not None
                assert cohort_student_20 is not None
                await session.refresh(pub_course)
                assert pub_course.review_count >= 8
                assert pub_course.average_rating >= 4.0

                # 5. Re-running with reset_demo=True wipes ONLY demo-e2e-* runtime state (incl. completed_at)
                progress.completed_at = "2026-12-20T12:00:00Z"
                await session.flush()
                await seed_demo_e2e_dataset(
                    session,
                    use_s3=False,
                    reset_demo=True,
                    video_url=custom_video_url,
                )
                await session.refresh(progress)
                assert progress.completed_at is None
                draft_after_reset = await catalog_repo.get_course_detail(
                    DEMO_COURSE_DRAFT_ID
                )
                assert draft_after_reset is not None
                assert draft_after_reset.status == CourseStatus.DRAFT
                assert len(draft_after_reset.check_pre_submit_checklist()) == 1
                assert await session.get(UserModel, sentinel_user_id) is not None
                assert await session.get(CourseModel, sentinel_course_id) is not None
        finally:
            await trans.rollback()
