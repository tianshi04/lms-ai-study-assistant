from unittest.mock import AsyncMock, MagicMock

import pytest

from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.infrastructure.embedding_service import (
    DEFAULT_EMBEDDING_MODEL,
    build_course_payload,
)
from src.modules.catalog.infrastructure.models import (
    CourseEmbeddingModel,
    CourseModel,
    LessonModel,
    WeekModuleModel,
)
from src.modules.catalog.infrastructure.recommendation_service import (
    cosine_similarity,
    get_foundational_courses,
    get_recommended_courses,
    raw_cosine_similarity,
)


def test_raw_cosine_similarity_edge_cases():
    assert raw_cosine_similarity([], []) == 0.0
    assert raw_cosine_similarity([1.0], [1.0, 2.0]) == 0.0
    assert raw_cosine_similarity([0.0, 0.0], [0.0, 0.0]) == 0.0

    v1 = [1.0, 0.0]
    v2 = [1.0, 0.0]
    assert raw_cosine_similarity(v1, v2) == pytest.approx(1.0)

    v_opposite = [-1.0, 0.0]
    assert raw_cosine_similarity(v1, v_opposite) == pytest.approx(-1.0)


def test_cosine_similarity_clamped():
    v1 = [1.0, 0.0]
    v2 = [1.0, 0.0]
    assert cosine_similarity(v1, v2) == pytest.approx(1.0)

    # Orthogonal vectors must map to 0.0 (not inflated to 0.5)
    v_ortho = [0.0, 1.0]
    assert cosine_similarity(v1, v_ortho) == pytest.approx(0.0)

    # Opposite vectors clamp cleanly to 0.0
    v_opposite = [-1.0, 0.0]
    assert cosine_similarity(v1, v_opposite) == pytest.approx(0.0)


@pytest.mark.asyncio
async def test_get_foundational_courses_empty_when_unset():
    session = AsyncMock()
    course = CourseModel(
        id="c-main",
        title="Main Course",
        status=CourseStatus.PUBLISHED,
        foundational_course_ids=[],
    )
    assert await get_foundational_courses(session, course) == []


@pytest.mark.asyncio
async def test_get_foundational_courses_published_returns_ordered_list():
    session = AsyncMock()
    p1 = CourseModel(
        id="c-p1",
        title="Foundational Math",
        status=CourseStatus.PUBLISHED,
    )
    p2 = CourseModel(
        id="c-p2",
        title="Basic Python",
        status=CourseStatus.PUBLISHED,
    )
    mock_res = MagicMock()
    mock_res.scalars.return_value.all.return_value = [p2, p1]
    session.execute.return_value = mock_res

    course = CourseModel(
        id="c-adv",
        title="Advanced AI",
        status=CourseStatus.PUBLISHED,
        foundational_course_ids=["c-p1", "c-p2"],
    )
    result = await get_foundational_courses(session, course)
    assert len(result) == 2
    # Preserves requested order: c-p1 then c-p2
    assert result[0].id == "c-p1"
    assert result[1].id == "c-p2"


@pytest.mark.asyncio
async def test_get_foundational_courses_filters_unpublished():
    session = AsyncMock()
    p1 = CourseModel(
        id="c-p1",
        title="Foundational Math",
        status=CourseStatus.PUBLISHED,
    )
    mock_res = MagicMock()
    # Database query filters by CourseStatus.PUBLISHED, so only p1 is returned by DB
    mock_res.scalars.return_value.all.return_value = [p1]
    session.execute.return_value = mock_res

    course = CourseModel(
        id="c-adv",
        title="Advanced AI",
        status=CourseStatus.PUBLISHED,
        foundational_course_ids=["c-p1", "c-draft"],
    )
    result = await get_foundational_courses(session, course)
    assert len(result) == 1
    assert result[0].id == "c-p1"


@pytest.mark.asyncio
async def test_get_recommended_courses_fallback_subject_and_affiliation_ranking():
    session = AsyncMock()
    current_course = CourseModel(
        id="c-target",
        title="Deep Learning Specialization",
        subject="cat-subj-ai",
        partner_name="DeepLearning.AI",
        owner_id="instructor-1",
        status=CourseStatus.PUBLISHED,
    )

    # Mock no embeddings (fallback requires same subject)
    session.get.return_value = None

    c_same_owner = CourseModel(
        id="c-same-owner",
        title="Neural Networks",
        subject="cat-subj-ai",
        partner_name="DeepLearning.AI",
        owner_id="instructor-1",
        status=CourseStatus.PUBLISHED,
        review_count=10,
        average_rating=4.9,
    )
    c_same_partner = CourseModel(
        id="c-same-partner",
        title="Intro to Statistics",
        subject="cat-subj-ai",
        partner_name="DeepLearning.AI",
        owner_id="instructor-2",
        status=CourseStatus.PUBLISHED,
        review_count=50,
        average_rating=4.5,
    )
    # Different subject, even with SAME partner/owner, must be filtered out when fallback
    c_irrelevant_same_partner = CourseModel(
        id="c-irrelevant",
        title="Marketing Fundamentals",
        subject="cat-subj-biz",
        partner_name="DeepLearning.AI",
        owner_id="instructor-1",
        status=CourseStatus.PUBLISHED,
        review_count=100,
        average_rating=5.0,
    )

    mock_res = MagicMock()
    mock_res.scalars.return_value.all.return_value = [
        c_same_owner,
        c_same_partner,
        c_irrelevant_same_partner,
    ]
    session.execute.return_value = mock_res

    results = await get_recommended_courses(session, current_course, target_count=3)

    returned_ids = [r.course.id for r in results]
    assert returned_ids == ["c-same-owner", "c-same-partner"]
    assert "c-irrelevant" not in returned_ids
    # Same owner (affiliation=1.0) ranks above same partner only (affiliation=0.5)
    assert results[0].score > results[1].score


@pytest.mark.asyncio
async def test_get_recommended_courses_vector_semantic_floor_blocks_same_partner_noise():
    session = AsyncMock()
    current_course = CourseModel(
        id="c-target",
        title="Học sâu với PyTorch",
        subject="cat-subj-ai",
        partner_name="Partner A",
        owner_id="inst-1",
        status=CourseStatus.PUBLISHED,
    )
    session.get.return_value = CourseEmbeddingModel(
        course_id="c-target",
        embedding=[1.0, 0.0, 0.0],
        payload_text="",
        updated_at="2026-01-01T00:00:00Z",
    )

    # Low semantic similarity (sim = 0.20 < 0.40) even with same owner + same partner + 5 stars -> MUST be rejected
    c_same_owner_unrelated = CourseModel(
        id="c-unrelated-same-owner",
        title="Quản trị Marketing",
        subject="cat-subj-biz",
        partner_name="Partner A",
        owner_id="inst-1",
        status=CourseStatus.PUBLISHED,
        review_count=100,
        average_rating=5.0,
    )
    # High semantic similarity (sim = 0.90) from different partner -> MUST be accepted
    c_relevant_other = CourseModel(
        id="c-relevant-other",
        title="Mạng nơ-ron tích chập",
        subject="cat-subj-ai",
        partner_name="Partner B",
        owner_id="inst-2",
        status=CourseStatus.PUBLISHED,
        review_count=5,
        average_rating=4.5,
    )

    courses_res = MagicMock()
    courses_res.scalars.return_value.all.return_value = [
        c_same_owner_unrelated,
        c_relevant_other,
    ]
    embs_res = MagicMock()
    embs_res.scalars.return_value.all.return_value = [
        CourseEmbeddingModel(
            course_id="c-unrelated-same-owner",
            embedding=[0.2, 0.9797959, 0.0],
            payload_text="",
            updated_at="2026-01-01T00:00:00Z",
        ),
        CourseEmbeddingModel(
            course_id="c-relevant-other",
            embedding=[0.9, 0.4358899, 0.0],
            payload_text="",
            updated_at="2026-01-01T00:00:00Z",
        ),
    ]
    session.execute.side_effect = [courses_res, embs_res]

    results = await get_recommended_courses(session, current_course, target_count=6)

    assert [r.course.id for r in results] == ["c-relevant-other"]


def test_build_course_payload_clean_and_multilingual_model():
    assert (
        DEFAULT_EMBEDDING_MODEL
        == "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    )
    course = CourseModel(
        id="c-ml",
        title="Machine Learning Foundations",
        description="Comprehensive introduction to ML",
        partner_name="DeepLearning.AI",
        subject="cat-subj-ai",
        level="cat-lvl-beg",
        week_modules=[
            WeekModuleModel(
                id="wm-1",
                course_id="c-ml",
                week_number=1,
                title="Linear Regression",
                lessons=[
                    LessonModel(
                        id="l-1",
                        week_module_id="wm-1",
                        title="Model representation",
                        order_index=1,
                    )
                ],
            ),
            WeekModuleModel(
                id="wm-2",
                course_id="c-ml",
                week_number=2,
                title="Empty Week",
                lessons=[],
            ),
        ],
    )
    payload = build_course_payload(course)
    assert "Machine Learning Foundations" in payload
    assert "Trí tuệ Nhân tạo & Machine Learning" in payload
    assert "Comprehensive introduction to ML" in payload
    assert "Linear Regression" in payload
    assert "Model representation" in payload
    # Excluded noisy metadata / placeholders
    assert "DeepLearning.AI" not in payload
    assert "Cơ bản / Sơ cấp" not in payload
    assert "Nội dung đang cập nhật" not in payload


@pytest.mark.asyncio
async def test_compute_and_refresh_auto_foundational_courses():
    from src.modules.catalog.infrastructure.recommendation_service import (
        compute_auto_foundational_ids,
        refresh_auto_foundational_courses,
    )
    from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID

    c_adv = CourseModel(
        id="c-adv",
        title="Deep Learning Nâng cao",
        subject="cat-subj-ai",
        level="cat-lvl-adv",
        owner_id="inst-1",
        partner_name="AI Lab",
        organization_id=INTERNAL_SYSTEM_ORG_ID,
        status=CourseStatus.PUBLISHED,
        review_count=10,
        average_rating=4.8,
        foundational_course_ids=[],
    )
    c_beg = CourseModel(
        id="c-beg",
        title="Toán cho AI Cơ bản",
        subject="cat-subj-ai",
        level="cat-lvl-beg",
        owner_id="inst-2",
        partner_name="Math Lab",
        organization_id=INTERNAL_SYSTEM_ORG_ID,
        status=CourseStatus.PUBLISHED,
        review_count=5,
        average_rating=4.5,
        foundational_course_ids=[],
    )
    c_biz = CourseModel(
        id="c-biz",
        title="Marketing Cơ bản",
        subject="cat-subj-biz",
        level="cat-lvl-beg",
        owner_id="inst-1",
        partner_name="AI Lab",
        organization_id=INTERNAL_SYSTEM_ORG_ID,
        status=CourseStatus.PUBLISHED,
        review_count=20,
        average_rating=5.0,
        foundational_course_ids=["c-old-biz"],
    )
    c_other_org = CourseModel(
        id="c-b2b-private",
        title="Deep Learning Nội bộ B2B",
        subject="cat-subj-ai",
        level="cat-lvl-beg",
        owner_id="inst-3",
        partner_name="Private Corp",
        organization_id="org-private-b2b",
        status=CourseStatus.PUBLISHED,
        review_count=10,
        average_rating=5.0,
        foundational_course_ids=[],
    )

    vectors = {
        "c-adv": [1.0, 0.0, 0.0],
        "c-beg": [0.85, 0.5268, 0.0],  # sim with c-adv = 0.85 >= 0.40
        "c-biz": [
            0.20,
            0.0,
            0.9798,
        ],  # sim with c-adv = 0.20, with c-beg = 0.17 -> blocked
        "c-b2b-private": [0.99, 0.1411, 0.0],  # private B2B org -> isolated from public
    }

    # 1. Pure compute for ADVANCED course: includes c-beg (beg <= adv),
    # excludes c-biz (low sim) & c-b2b-private (tenant isolation)
    ids = compute_auto_foundational_ids(
        c_adv,
        vectors["c-adv"],
        [c_adv, c_beg, c_biz, c_other_org],
        vectors,
    )
    assert ids == ["c-beg"]

    # 1b. Hard pedagogical level guard: BEGINNER course MUST NOT get ADVANCED course as foundational
    beg_ids = compute_auto_foundational_ids(
        c_beg,
        vectors["c-beg"],
        [c_adv, c_beg, c_biz, c_other_org],
        vectors,
    )
    assert beg_ids == []

    # 2. Full refresh_auto_foundational_courses when BEGINNER course c-beg is approved:
    # c-beg itself gets [] (no easier/equal AI course), while nearby HIGHER-level c-adv
    # is locally refreshed to include c-beg, and distant unrelated c-biz is untouched
    session = AsyncMock()
    session.get.return_value = CourseEmbeddingModel(
        course_id="c-beg",
        embedding=vectors["c-beg"],
        payload_text="",
        updated_at="2026-01-01T00:00:00Z",
    )
    courses_res = MagicMock()
    courses_res.scalars.return_value.all.return_value = [
        c_adv,
        c_beg,
        c_biz,
        c_other_org,
    ]
    embs_res = MagicMock()
    embs_res.scalars.return_value.all.return_value = [
        CourseEmbeddingModel(
            course_id=cid,
            embedding=vec,
            payload_text="",
            updated_at="2026-01-01T00:00:00Z",
        )
        for cid, vec in vectors.items()
    ]
    session.execute.side_effect = [courses_res, embs_res]

    attached = await refresh_auto_foundational_courses(session, c_beg)
    assert attached == []
    assert c_beg.foundational_course_ids == []
    # Nearby higher-level AI course c-adv was locally refreshed to see c-beg
    assert c_adv.foundational_course_ids == ["c-beg"]
    # Distant unrelated Business course was NOT touched
    assert c_biz.foundational_course_ids == ["c-old-biz"]
    session.flush.assert_awaited_once()


@pytest.mark.asyncio
async def test_get_recommended_courses_stage2_reject_unspecified_and_no_exclude_mutation():
    session = AsyncMock()
    current_course = CourseModel(
        id="c-target",
        title="Target Course",
        subject="UNSPECIFIED",
        partner_name="Partner A",
        owner_id="owner-1",
        status=CourseStatus.PUBLISHED,
    )
    session.get.return_value = CourseEmbeddingModel(
        course_id="c-target",
        embedding=[1.0, 0.0],
        payload_text="",
        updated_at="2026-01-01T00:00:00Z",
    )

    # sim = 0.45 (>= 0.40 Stage 1), subject=UNSPECIFIED (0), diff owner/partner (0), rating=2.0/5=0.40
    # total_score = 0.60*0.45 + 0 + 0 + 0.10*0.40 = 0.27 + 0.04 = 0.31 < 0.45 (rejected at Stage 2)
    c_borderline = CourseModel(
        id="c-borderline",
        title="Borderline Course",
        subject="UNSPECIFIED",
        partner_name="Partner B",
        owner_id="owner-2",
        status=CourseStatus.PUBLISHED,
        review_count=5,
        average_rating=2.0,
    )
    courses_res = MagicMock()
    courses_res.scalars.return_value.all.return_value = [c_borderline]
    embs_res = MagicMock()
    embs_res.scalars.return_value.all.return_value = [
        CourseEmbeddingModel(
            course_id="c-borderline",
            embedding=[0.45, 0.89302855],
            payload_text="",
            updated_at="2026-01-01T00:00:00Z",
        )
    ]
    session.execute.side_effect = [courses_res, embs_res]

    caller_excludes = {"c-already-excluded"}
    results = await get_recommended_courses(
        session, current_course, target_count=6, exclude_ids=caller_excludes
    )
    assert results == []
    # Caller's exclude_ids set must not be mutated
    assert caller_excludes == {"c-already-excluded"}


def test_get_embedding_model_thread_safe_singleton():
    import threading
    from unittest.mock import patch

    import src.modules.catalog.infrastructure.embedding_service as emb_mod

    orig_model = emb_mod._embedding_model
    emb_mod._embedding_model = None
    init_calls = 0

    def fake_text_embedding(**kwargs):
        nonlocal init_calls
        init_calls += 1
        return MagicMock(name="fake-model")

    try:
        with patch.object(emb_mod, "TextEmbedding", side_effect=fake_text_embedding):
            results = []

            def worker():
                results.append(emb_mod.get_embedding_model())

            threads = [threading.Thread(target=worker) for _ in range(6)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()

            assert init_calls == 1
            assert len({id(r) for r in results}) == 1
    finally:
        emb_mod._embedding_model = orig_model


@pytest.mark.asyncio
async def test_sync_course_embedding_skips_inference_when_payload_unchanged():
    from unittest.mock import patch

    from src.modules.catalog.infrastructure.embedding_service import (
        sync_course_embedding,
    )

    course = CourseModel(
        id="c-unchanged",
        title="Python cho AI",
        description="Học lập trình Python",
        subject="cat-subj-ai",
        week_modules=[
            WeekModuleModel(
                id="wm-1",
                course_id="c-unchanged",
                week_number=1,
                title="Tuần 1",
                lessons=[],
            )
        ],
    )
    expected_payload = build_course_payload(course)
    existing_record = CourseEmbeddingModel(
        course_id="c-unchanged",
        embedding=[0.1, 0.2, 0.3],
        payload_text=expected_payload,
        updated_at="2026-01-01T00:00:00Z",
    )

    session = AsyncMock()
    session.get.return_value = existing_record

    with patch(
        "src.modules.catalog.infrastructure.embedding_service.generate_embedding"
    ) as mock_gen:
        result = await sync_course_embedding(session, course)
        assert result is existing_record
        mock_gen.assert_not_called()
        session.merge.assert_not_called()
