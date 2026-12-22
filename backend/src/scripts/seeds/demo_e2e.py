"""Isolated, curated E2E Demo Dataset Seeder (Zero-Data-Loss for VPS/Production).

Seeds a minimal, human-curated 2-course E2E demo suite using deterministic
`demo-e2e-*` IDs and idempotent `session.merge()` upserts — never truncates
tables and never mutates existing non-demo records.

Courses seeded (both 1-week, containing ALL 6 learning item types):
1. `demo-e2e-course-draft` (DRAFT):
   - Video item intentionally has NO subtitle track yet so the presenter can
     live-demo Auto-Subtitle Generation -> Verification -> AI Translation ->
     Submit Course for Review -> Admin/Partner Approval.
   - Includes Video, Reading, Practice Quiz, Auto-Graded Python Lab,
     Essay/Peer Review (with Rubric), and Graded Quiz (with Bank + Matrix).
2. `demo-e2e-course-published` (PUBLISHED):
   - Complete 1-week course with verified subtitle track + all 7 item modes (incl. Peer Review).
   - Demo learner (`hv@demo.vn` / `123456`) has a genuine VNPay direct purchase
     and 6/7 items already completed (including passed Lab, graded Essay & published Peer Review),
     leaving ONLY the final Graded Quiz so the presenter can immediately take the quiz
     -> earn RSA-signed Verified Certificate -> submit a Course Review.

Usage:
  - Push/upsert demo data safely (no data loss):
      uv run python -m src.seed --demo
  - Custom YouTube URL for the live subtitle demo:
      uv run python -m src.seed --demo --demo-video-url "https://www.youtube.com/watch?v=..."
  - Reset ONLY demo state between presentations (preserves all other DB data):
      uv run python -m src.seed --demo --demo-reset
"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.assessment.infrastructure.models import (
    HonorCodeModel,
    LabSubmissionModel,
    PeerAssignmentSubmissionModel,
    QuestionBankModel,
    QuestionModel,
    QuestionOptionModel,
    QuizCooldownModel,
    QuizMatrixModel,
    QuizSessionModel,
    QuizSubmissionModel,
)
from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.infrastructure.models import (
    CategoryModel,
    CourseModel,
    CourseReviewModel,
    ItemType,
    LearningItemModel,
    LearningItemSubtitleModel,
    LessonModel,
    WeekModuleModel,
)
from src.modules.certificate.domain import BadgeIssuer
from src.modules.certificate.infrastructure.models import CertificateModel
from src.modules.identity.application import hash_password
from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID, UserRole
from src.modules.identity.infrastructure.models import (
    EnterpriseLicenseModel,
    OrganizationMemberModel,
    OrganizationModel,
    UserModel,
)
from src.modules.learning.infrastructure.models import (
    LearningItemProgressModel,
    LearningProgressModel,
)
from src.modules.partner.infrastructure.models import PartnerModel
from src.modules.payment.domain.constants import DEFAULT_SINGLE_COURSE_PRICE_VND
from src.modules.payment.infrastructure.models import (
    CoursePurchaseModel,
    PaymentOrderModel,
    PaymentTransactionModel,
)
from src.scripts.seeds.demo_e2e_cohort import seed_demo_e2e_cohort
from src.scripts.seeds.s3_assets import partner_logo_url, signature_url
from src.shared.crypto import generate_partner_key_pair, is_partner_signing_key
from src.shared.infrastructure.s3_storage import get_s3_storage_service

logger = logging.getLogger(__name__)

# Deterministic namespace prefix for strict isolation from production data
DEMO_PREFIX = "demo-e2e-"

DEMO_PARTNER_ID = "demo-e2e-partner"
DEMO_PARTNER_SLUG = "demo-e2e-academy"
DEMO_PARTNER_NAME = "Học viện Công nghệ & AI"

DEMO_SEAT_KEY = "DEMO-E2E-SEAT-2026"
DEMO_PASSWORD_PLAIN = "123456"

DEMO_PARTNER_OWNER_ID = "demo-e2e-user-partner"
DEMO_INSTRUCTOR_ID = "demo-e2e-user-instructor"
DEMO_LEARNER_ID = "demo-e2e-user-learner"

DEMO_COURSE_DRAFT_ID = "demo-e2e-course-draft"
DEMO_COURSE_DRAFT_SLUG = "demo-e2e-xay-dung-tro-ly-ai-python"

DEMO_COURSE_PUBLISHED_ID = "demo-e2e-course-published"
DEMO_COURSE_PUBLISHED_SLUG = "demo-e2e-prompt-engineering-thuc-chien"

# Default short educational video with reliable captions (overridable via --demo-video-url)
DEFAULT_DEMO_VIDEO_URL = "https://www.youtube.com/watch?v=zjkBMFhNj_g"
PUBLISHED_DEMO_VIDEO_URL = "https://www.youtube.com/watch?v=aircAruvnKk"

PUBLISHED_DEMO_VTT_KEY = "public/subtitles/demo-e2e-published-vi.vtt"
PUBLISHED_DEMO_VTT_CONTENT = """WEBVTT

00:00:00.000 --> 00:00:06.500
Chào mừng bạn đến với khóa học Ứng dụng AI và Prompt Engineering Thực chiến.

00:00:06.500 --> 00:00:14.000
Trong bài học này, chúng ta sẽ tìm hiểu cách cấu trúc câu lệnh rõ ngữ cảnh, vai trò và định dạng đầu ra.

00:00:14.000 --> 00:00:22.000
Kỹ thuật Few-shot Prompting giúp mô hình ngôn ngữ lớn bám sát tiêu chuẩn chuyên môn và giảm ảo giác thông tin.
"""


def _now_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


async def _ensure_published_demo_vtt(use_s3: bool) -> str:
    """Upload the clean Vietnamese VTT subtitle for the published demo course if S3 is available."""
    if use_s3:
        try:
            s3 = get_s3_storage_service()
            await s3.ensure_bucket_exists()
            await s3.upload_file(
                file_bytes=PUBLISHED_DEMO_VTT_CONTENT.encode("utf-8"),
                object_key=PUBLISHED_DEMO_VTT_KEY,
                content_type="text/vtt; charset=utf-8",
            )
        except Exception as exc:  # noqa: BLE001
            logger.warning(
                "[SEED-DEMO] Could not upload demo VTT to MinIO (%s); using proxy path.",
                exc,
            )
    return f"/coursera-assets/{PUBLISHED_DEMO_VTT_KEY}"


async def _upsert_question(
    session: AsyncSession,
    *,
    question_id: str,
    bank_id: str,
    difficulty: str,
    topic: str,
    text_prompt: str,
    explanation: str,
    options: list[tuple[str, str, bool]],
    created_at: str,
) -> None:
    await session.merge(
        QuestionModel(
            id=question_id,
            bank_id=bank_id,
            question_type="SINGLE_CHOICE",
            difficulty=difficulty,
            text=text_prompt,
            explanation=explanation,
            topic=topic,
            created_at=created_at,
        )
    )
    for idx, (opt_id, opt_text, is_correct) in enumerate(options):
        await session.merge(
            QuestionOptionModel(
                id=opt_id,
                question_id=question_id,
                option_text=opt_text,
                is_correct=is_correct,
                order_index=idx,
            )
        )


async def _reset_demo_runtime_state(session: AsyncSession) -> None:
    """Reset ONLY transient demo progress/submissions/certs/reviews/subtitles for demo-e2e-* records."""
    logger.info(
        "[SEED-DEMO] Resetting ONLY demo-e2e-* runtime state (non-demo data untouched)..."
    )

    demo_course_ids = [DEMO_COURSE_DRAFT_ID, DEMO_COURSE_PUBLISHED_ID]
    draft_video_item_id = "demo-e2e-draft-item-video"
    pub_graded_quiz_id = "demo-e2e-pub-item-graded-quiz"

    # Remove subtitles generated on the DRAFT video so the presenter can demo auto-subtitle again
    await session.execute(
        delete(LearningItemSubtitleModel).where(
            LearningItemSubtitleModel.item_id == draft_video_item_id
        )
    )

    # Reset learner's final graded quiz attempts, active sessions, cooldowns, honor code, cert & review
    await session.execute(
        delete(QuizSessionModel).where(
            QuizSessionModel.user_id == DEMO_LEARNER_ID,
            QuizSessionModel.item_id == pub_graded_quiz_id,
        )
    )
    await session.execute(
        delete(QuizCooldownModel).where(
            QuizCooldownModel.user_id == DEMO_LEARNER_ID,
            QuizCooldownModel.item_id == pub_graded_quiz_id,
        )
    )
    await session.execute(
        delete(QuizSubmissionModel).where(
            QuizSubmissionModel.user_id == DEMO_LEARNER_ID,
            QuizSubmissionModel.item_id == pub_graded_quiz_id,
        )
    )
    await session.execute(
        delete(HonorCodeModel).where(
            HonorCodeModel.user_id == DEMO_LEARNER_ID,
            HonorCodeModel.item_id == pub_graded_quiz_id,
        )
    )
    await session.execute(
        delete(CertificateModel).where(
            CertificateModel.user_id == DEMO_LEARNER_ID,
            CertificateModel.course_id.in_(demo_course_ids),
        )
    )
    await session.execute(
        delete(CourseReviewModel).where(
            CourseReviewModel.user_id == DEMO_LEARNER_ID,
            CourseReviewModel.course_id.in_(demo_course_ids),
        )
    )
    await session.flush()


async def seed_demo_e2e_dataset(
    session: AsyncSession,
    *,
    use_s3: bool = False,
    reset_demo: bool = False,
    video_url: str | None = None,
) -> list[str]:
    """Idempotently upsert the curated 2-course E2E demo dataset without touching other data.

    Returns the list of demo course IDs seeded.
    """
    now = _now_iso()
    draft_video_url = (video_url or "").strip() or DEFAULT_DEMO_VIDEO_URL
    logo_url = partner_logo_url(DEMO_PARTNER_SLUG, use_s3=use_s3)
    sig_url = signature_url(DEMO_PARTNER_SLUG, use_s3=use_s3)
    pw_hash = hash_password(DEMO_PASSWORD_PLAIN)

    if reset_demo:
        await _reset_demo_runtime_state(session)

    # 1. Ensure required categories exist (idempotent merge, preserves existing rows)
    for cat_id, cat_name, cat_slug, cat_type in (
        ("cat-subj-ds", "Data Science", "data-science", "SUBJECT"),
        ("cat-subj-ai", "Artificial Intelligence", "ai", "SUBJECT"),
        ("cat-lvl-beg", "Beginner", "beginner", "LEVEL"),
    ):
        existing_cat = (
            await session.execute(
                select(CategoryModel).where(
                    (CategoryModel.id == cat_id) | (CategoryModel.slug == cat_slug)
                )
            )
        ).scalar_one_or_none()
        if existing_cat is None:
            await session.merge(
                CategoryModel(
                    id=cat_id,
                    name=cat_name,
                    slug=cat_slug,
                    type=cat_type,
                    created_at=now,
                )
            )

    # 2. Demo Partner & Organization (preserve existing RSA key pair if already created)
    existing_partner = await session.get(PartnerModel, DEMO_PARTNER_ID)
    if (
        existing_partner
        and is_partner_signing_key(existing_partner.public_key_pem)
        and existing_partner.encrypted_private_key_pem
    ):
        pub_pem = existing_partner.public_key_pem
        enc_priv_pem = existing_partner.encrypted_private_key_pem
    else:
        pub_pem, enc_priv_pem = generate_partner_key_pair()

    await session.merge(
        PartnerModel(
            id=DEMO_PARTNER_ID,
            name=DEMO_PARTNER_NAME,
            slug=DEMO_PARTNER_SLUG,
            description=(
                "Đơn vị đối tác chuẩn hóa dành riêng cho kịch bản trình diễn E2E "
                "quy trình xuất bản khóa học, phụ đề AI và cấp chứng chỉ số RSA."
            ),
            logo_url=logo_url,
            banner_url="https://images.unsplash.com/photo-1620712943543-bcc4688e7485?auto=format&fit=crop&w=1600&q=80",
            website_url="https://ai-academy.edu.vn",
            allowed_domains=["ai-academy.edu.vn", "lms-ai.edu.vn"],
            signature_image_url=sig_url,
            signer_name="TS. Nguyễn Minh Khoa",
            signer_title="Giám đốc Học thuật — Học viện Công nghệ & AI",
            public_key_pem=pub_pem,
            encrypted_private_key_pem=enc_priv_pem,
            created_at=existing_partner.created_at if existing_partner else now,
            updated_at=now,
            status="ACTIVE",
        )
    )

    await session.merge(
        OrganizationModel(
            id=DEMO_PARTNER_ID,
            name=DEMO_PARTNER_NAME,
            slug=DEMO_PARTNER_SLUG,
            avatar_url=logo_url,
            created_at=now,
        )
    )
    await session.flush()

    # 3. Demo Enterprise License (available for B2B seat demos; learner uses direct VNPay purchase)
    await session.merge(
        EnterpriseLicenseModel(
            key=DEMO_SEAT_KEY,
            organization_id=DEMO_PARTNER_ID,
            partner_name=DEMO_PARTNER_NAME,
            total_seats=50,
            used_seats=0,
            is_active=True,
            scope_type="ORG_COURSES",
            allowed_course_ids=[],
        )
    )

    # 4. Three Clean Role-Specific Demo Users (password: 123456; never creates a weak Super Admin)
    # Remove any legacy demo-e2e-user-admin if previously seeded locally
    await session.execute(
        delete(UserModel).where(UserModel.id == "demo-e2e-user-admin")
    )
    demo_users = [
        UserModel(
            id=DEMO_PARTNER_OWNER_ID,
            email="partner@demo.vn",
            full_name="TS. Nguyễn Minh Khoa",
            role=UserRole.INSTRUCTOR,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=partner.demo",
            password_hash=pw_hash,
            signature_image_url=sig_url,
        ),
        UserModel(
            id=DEMO_INSTRUCTOR_ID,
            email="gv@demo.vn",
            full_name="ThS. Trần Hoàng Nam",
            role=UserRole.INSTRUCTOR,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=gv.demo",
            password_hash=pw_hash,
            signature_image_url=sig_url,
        ),
        UserModel(
            id=DEMO_LEARNER_ID,
            email="hv@demo.vn",
            full_name="Lê Minh Anh",
            role=UserRole.LEARNER,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=hv.demo",
            enterprise_seat_key=None,
            seat_assigned_at=None,
            password_hash=pw_hash,
        ),
    ]
    for u in demo_users:
        await session.merge(u)
    await session.flush()

    # Organization memberships
    for mem_id, uid, role_id in (
        ("demo-e2e-mem-owner", DEMO_PARTNER_OWNER_ID, "ORG_OWNER"),
        ("demo-e2e-mem-instructor", DEMO_INSTRUCTOR_ID, "INSTRUCTOR"),
        ("demo-e2e-mem-learner", DEMO_LEARNER_ID, "MEMBER"),
    ):
        await session.merge(
            OrganizationMemberModel(
                id=mem_id,
                user_id=uid,
                organization_id=DEMO_PARTNER_ID,
                role_id=role_id,
                status="ACTIVE",
                joined_at=now,
            )
        )
    await session.flush()

    # =========================================================================
    # COURSE 1: DRAFT (1 Week, ALL 7 Learning Item Modes incl. Peer Review)
    # Presenter flow: Studio -> Auto-generate Subtitle -> Verify -> AI Translate
    #                 -> Submit Course for Review -> Admin/Partner Approves
    # =========================================================================
    draft_rubric = [
        {
            "title": "Phân tích kiến trúc trợ lý AI",
            "max_score": 10,
            "description": "Trình bày rõ luồng dữ liệu từ câu hỏi người dùng đến câu trả lời có trích dẫn.",
        },
        {
            "title": "Thiết kế kịch bản kiểm thử thực tế",
            "max_score": 10,
            "description": "Đưa ra tối thiểu 2 tình huống kiểm thử độ chính xác và chống ảo giác.",
        },
        {
            "title": "Bố cục và trình bày",
            "max_score": 10,
            "description": "Mạch lạc, có ví dụ minh họa cụ thể và dẫn chứng rõ ràng.",
        },
    ]
    draft_lab_tests = [
        {
            "input": "count_tokens('Xin chao LMS AI')",
            "expected": "4",
            "is_hidden": False,
        },
        {
            "input": "count_tokens('  Python   RAG  ')",
            "expected": "2",
            "is_hidden": False,
        },
        {"input": "count_tokens('')", "expected": "0", "is_hidden": True},
    ]
    draft_lab_starter = (
        "def count_tokens(text: str) -> int:\n"
        '    """Đếm số từ (token cơ bản) trong chuỗi văn bản đầu vào."""\n'
        "    # Gợi ý: dùng text.split()\n"
        "    return 0\n"
    )

    draft_bank_id = "demo-e2e-draft-bank-1"
    draft_practice_bank_id = "demo-e2e-draft-bank-practice"
    draft_practice_item_id = "demo-e2e-draft-item-practice"
    draft_graded_item_id = "demo-e2e-draft-item-graded-quiz"

    await session.merge(
        CourseModel(
            id=DEMO_COURSE_DRAFT_ID,
            organization_id=INTERNAL_SYSTEM_ORG_ID,
            issuer_partner_id=DEMO_PARTNER_ID,
            title="Xây dựng Trợ lý AI Thực chiến với Python & RAG",
            slug=DEMO_COURSE_DRAFT_SLUG,
            description=(
                "Khóa học thực hành xây dựng trợ lý học tập thông minh bằng Python và kiến trúc RAG: "
                "từ xử lý ngữ cảnh tài liệu, thiết kế hàm đếm token, viết bài tập phân tích kiến trúc "
                "đến kiểm tra đánh giá năng lực triển khai ứng dụng AI thực tế."
            ),
            partner_name=DEMO_PARTNER_NAME,
            partner_logo_url=logo_url,
            subject="cat-subj-ds",
            level="cat-lvl-beg",
            owner_id=DEMO_INSTRUCTOR_ID,
            average_rating=0.0,
            review_count=0,
            financial_aid_enabled=True,
            is_plus_eligible=True,
            price=DEFAULT_SINGLE_COURSE_PRICE_VND,
            currency="VND",
            status=CourseStatus.DRAFT,
            rejection_reason="",
        )
    )
    await session.merge(
        WeekModuleModel(
            id="demo-e2e-draft-week-1",
            course_id=DEMO_COURSE_DRAFT_ID,
            week_number=1,
            title="Tuần 1: Kiến trúc & Triển khai Trợ lý AI",
        )
    )
    await session.merge(
        LessonModel(
            id="demo-e2e-draft-lesson-1",
            week_module_id="demo-e2e-draft-week-1",
            title="Bài 1: Nền tảng, Luyện tập & Thực hành Code",
            order_index=0,
        )
    )
    await session.merge(
        LessonModel(
            id="demo-e2e-draft-lesson-2",
            week_module_id="demo-e2e-draft-week-1",
            title="Bài 2: Đánh giá Tổng hợp Cuối tuần",
            order_index=1,
        )
    )
    await session.flush()

    draft_items = [
        LearningItemModel(
            id="demo-e2e-draft-item-video",
            lesson_id="demo-e2e-draft-lesson-1",
            title="Video 1.1: Tổng quan Kiến trúc Mô hình Ngôn ngữ Lớn & RAG",
            type=ItemType.VIDEO,
            estimated_minutes=5,
            video_url=draft_video_url,
            order_index=0,
        ),
        LearningItemModel(
            id="demo-e2e-draft-item-reading",
            lesson_id="demo-e2e-draft-lesson-1",
            title="Bài đọc 1.2: Kiến trúc RAG & Nguyên tắc Giảm Ảo giác Thông tin",
            type=ItemType.READING,
            estimated_minutes=5,
            reading_markdown=(
                "# Kiến trúc RAG (Retrieval-Augmented Generation)\n\n"
                "Khi triển khai Trợ lý AI trong môi trường đại học hoặc doanh nghiệp, thách thức lớn nhất "
                "của các Mô hình Ngôn ngữ Lớn (LLM) là **kiến thức bị đóng băng theo mốc huấn luyện** và "
                "nguy cơ **ảo giác thông tin (hallucination)** khi gặp câu hỏi ngoài phạm vi.\n\n"
                "## 1. Quy trình 3 giai đoạn của RAG\n\n"
                "| Giai đoạn | Nhiệm vụ chính | Công cụ tiêu biểu |\n"
                "| :--- | :--- | :--- |\n"
                "| **1. Indexing** | Phân đoạn tài liệu (chunking 300–500 từ), sinh vector embedding và lưu chỉ mục | FastEmbed, pgvector |\n"
                "| **2. Retrieval** | Biến câu hỏi thành vector, truy xuất Top-K đoạn liên quan nhất (Hybrid Search) | Cosine Similarity + BM25 |\n"
                "| **3. Generation** | Nhồi ngữ cảnh truy xuất vào System Prompt kèm ràng buộc trích dẫn nguồn | Gemini, Claude, GPT |\n\n"
                "## 2. Nguyên tắc Vàng chống Ảo giác\n"
                "- **Grounding bắt buộc**: Chỉ cho phép mô hình kết luận dựa trên các đoạn tài liệu đã truy xuất.\n"
                '- **Thừa nhận khi thiếu dữ liệu**: Nếu độ tương đồng dưới ngưỡng, trả lời rõ *"Tài liệu hiện tại chưa đề cập nội dung này"* thay vì suy đoán.\n'
                "- **Kiểm soát ngân sách ngữ cảnh**: Đếm và giới hạn số từ/token trước khi ghép prompt để tránh tràn cửa sổ ngữ cảnh:\n\n"
                "```python\n"
                "def count_tokens(text: str) -> int:\n"
                "    return len(text.split())\n"
                "```\n"
            ),
            order_index=1,
        ),
        LearningItemModel(
            id=draft_practice_item_id,
            lesson_id="demo-e2e-draft-lesson-1",
            title="Luyện tập 1.3: Trắc nghiệm Nhanh về LLM & RAG",
            type=ItemType.PRACTICE_QUIZ,
            estimated_minutes=3,
            quiz_matrix_id=draft_practice_item_id,
            order_index=2,
        ),
        LearningItemModel(
            id="demo-e2e-draft-item-lab",
            lesson_id="demo-e2e-draft-lesson-1",
            title="Thực hành 1.4: Xây dựng Hàm Ước lượng Ngân sách Token bằng Python",
            type=ItemType.AUTO_GRADED_LAB,
            estimated_minutes=8,
            language="python",
            starter_code=draft_lab_starter,
            test_cases_json=json.dumps(draft_lab_tests, ensure_ascii=False),
            reading_markdown=(
                "## Bối cảnh Bài toán\n\n"
                "Trước khi gửi đoạn trích tài liệu vào API của mô hình ngôn ngữ lớn trong hệ thống RAG, "
                "bạn cần một hàm tiện ích giúp **ước lượng nhanh số lượng từ (token cơ bản)** của văn bản "
                "nhằm kiểm soát ngân sách ngữ cảnh (context window).\n\n"
                "## Yêu cầu Kỹ thuật\n"
                "- Hoàn thiện hàm `count_tokens(text: str) -> int`.\n"
                "- Trả về đúng số từ tách biệt trong chuỗi `text`, **tự động loại bỏ** khoảng trắng thừa ở đầu, cuối và giữa các từ.\n"
                "- Nếu chuỗi rỗng hoặc chỉ gồm khoảng trắng, trả về `0`.\n\n"
                "## Ví dụ Minh họa\n"
                "```python\n"
                "count_tokens('Xin chao LMS AI')   # -> 4\n"
                "count_tokens('  Python   RAG  ')  # -> 2\n"
                "count_tokens('')                  # -> 0\n"
                "```\n\n"
                "> **Gợi ý:** Trong Python, `text.split()` (không truyền đối số) sẽ tự động xử lý mọi khoảng trắng liên tiếp và trả về danh sách rỗng khi chuỗi trống."
            ),
            order_index=3,
        ),
        LearningItemModel(
            id="demo-e2e-draft-item-essay",
            lesson_id="demo-e2e-draft-lesson-2",
            title="Bài tập Tự luận 2.1: Thiết kế Kiến trúc Trợ lý Học tập RAG (GV chấm)",
            type=ItemType.PEER_REVIEW,
            estimated_minutes=15,
            essay_grading_mode="INSTRUCTOR_ONLY",
            required_peer_reviews=0,
            rubric_criteria_json=json.dumps(draft_rubric, ensure_ascii=False),
            reading_markdown=(
                "## Bối cảnh Dự án\n\n"
                "Khoa Công nghệ Thông tin đang muốn triển khai một **Trợ lý Giải đáp Giáo trình 24/7** "
                "dựa trên kho slide bài giảng PDF và phụ đề video bài học. Giảng viên yêu cầu hệ thống "
                "phải trả lời chính xác, có trích dẫn bài học cụ thể và **không bịa đặt kiến thức ngoài giáo trình**.\n\n"
                "## Yêu cầu Bài nộp (150–300 từ)\n"
                "Trình bày bản thiết kế ngắn gọn gồm **3 phần**:\n"
                "1. **Luồng xử lý RAG**: Mô tả cách phân đoạn tài liệu, lưu vector và ghép ngữ cảnh khi sinh viên đặt câu hỏi.\n"
                "2. **Cơ chế chống ảo giác**: Nêu rõ ít nhất 2 ràng buộc trong System Prompt và cách hiển thị trích dẫn nguồn.\n"
                "3. **Kịch bản kiểm thử (Test Cases)**: Đề xuất 2 câu hỏi kiểm thử thực tế (1 câu có trong giáo trình, 1 câu ngoài phạm vi) kèm kỳ vọng đầu ra.\n\n"
                "## Tiêu chí Đánh giá (30 điểm — Giảng viên chấm trực tiếp)\n"
                "- **Phân tích kiến trúc trợ lý AI (10đ)**: Luồng dữ liệu từ câu hỏi đến câu trả lời có trích dẫn mạch lạc.\n"
                "- **Thiết kế kịch bản kiểm thử thực tế (10đ)**: Bao phủ cả tình huống hợp lệ và tình huống ngoài phạm vi.\n"
                "- **Bố cục và trình bày (10đ)**: Rõ ràng, có ví dụ minh họa cụ thể."
            ),
            order_index=0,
        ),
        LearningItemModel(
            id="demo-e2e-draft-item-peer-review",
            lesson_id="demo-e2e-draft-lesson-2",
            title="Chấm chéo Đồng cấp 2.2: Đánh giá Giải pháp Trợ lý AI Học thuật",
            type=ItemType.PEER_REVIEW,
            estimated_minutes=15,
            essay_grading_mode="PEER_REVIEW",
            required_peer_reviews=2,
            cold_start_hours=48,
            rubric_criteria_json=json.dumps(draft_rubric, ensure_ascii=False),
            reading_markdown=(
                "## Nhiệm vụ Dự án Mini (Chấm chéo Đồng cấp)\n\n"
                "Hãy chọn **01 môn học cụ thể** (ví dụ: Cấu trúc dữ liệu, Cơ sở dữ liệu, Kinh tế lượng hoặc Tiếng Anh học thuật) "
                "và đề xuất phương án tích hợp Trợ lý AI hỗ trợ sinh viên tự ôn tập.\n\n"
                "## Nội dung cần nộp\n"
                "1. **Bài toán & Nguồn tri thức**: Xác định loại tài liệu đầu vào (slide, đề cương, bài lab) và nhóm lỗi sinh viên thường gặp.\n"
                "2. **Quy trình hoạt động & Kiểm soát chất lượng**: Mô tả cách AI gợi ý tư duy thay vì đưa thẳng đáp án bài tập.\n"
                "3. **Tiêu chí đo hiệu quả**: Cách đánh giá mức độ hài lòng và độ chính xác sau 2 tuần thử nghiệm.\n\n"
                "## Nghĩa vụ Chấm chéo Bạn học\n"
                "Sau khi nộp bài, bạn cần đọc và chấm điểm tối thiểu **2 bài làm của bạn học** dựa trên bộ tiêu chí Rubric 30 điểm, "
                "kèm nhận xét mang tính xây dựng (tối thiểu 20 ký tự, nêu rõ 1 điểm tốt và 1 gợi ý cải thiện)."
            ),
            order_index=1,
        ),
        LearningItemModel(
            id=draft_graded_item_id,
            lesson_id="demo-e2e-draft-lesson-2",
            title="Kiểm tra Cuối khóa 2.3: Đánh giá Năng lực Trợ lý AI",
            type=ItemType.GRADED_QUIZ,
            estimated_minutes=10,
            quiz_matrix_id=draft_graded_item_id,
            order_index=2,
        ),
    ]
    for item in draft_items:
        await session.merge(item)
    await session.flush()

    # Question Banks & Quiz Matrices for Course 1 (DRAFT)
    await session.merge(
        QuestionBankModel(
            id=draft_practice_bank_id,
            course_id=DEMO_COURSE_DRAFT_ID,
            title="Ngân hàng Luyện tập Tuần 1 — Nền tảng RAG",
            category="PRACTICE",
            description="Câu hỏi ôn tập nhanh về kiến trúc RAG và xử lý văn bản Python.",
            created_at=now,
        )
    )
    await session.merge(
        QuestionBankModel(
            id=draft_bank_id,
            course_id=DEMO_COURSE_DRAFT_ID,
            title="Ngân hàng Đề thi Cuối khóa — Trợ lý AI & RAG",
            category="GRADED",
            description="Ngân hàng câu hỏi tính điểm đánh giá năng lực triển khai Trợ lý AI.",
            created_at=now,
        )
    )
    await session.flush()

    await _upsert_question(
        session,
        question_id="demo-e2e-draft-pq-1",
        bank_id=draft_practice_bank_id,
        difficulty="EASY",
        topic="Kiến trúc RAG",
        text_prompt="Vai trò chính của bước Retrieval trong kiến trúc RAG là gì?",
        explanation="Retrieval tìm kiếm và truy xuất các đoạn tài liệu liên quan nhất để cung cấp ngữ cảnh cho LLM.",
        options=[
            (
                "demo-e2e-draft-pq-1-a",
                "Truy xuất các đoạn tài liệu liên quan làm ngữ cảnh cho LLM",
                True,
            ),
            (
                "demo-e2e-draft-pq-1-b",
                "Huấn luyện lại toàn bộ trọng số của mô hình từ đầu",
                False,
            ),
            (
                "demo-e2e-draft-pq-1-c",
                "Xóa dữ liệu lịch sử hội thoại của người dùng",
                False,
            ),
        ],
        created_at=now,
    )
    await _upsert_question(
        session,
        question_id="demo-e2e-draft-pq-2",
        bank_id=draft_practice_bank_id,
        difficulty="EASY",
        topic="Xử lý Văn bản",
        text_prompt="Trong Python, phương thức nào tách chuỗi theo khoảng trắng và tự bỏ khoảng trắng thừa?",
        explanation="`text.split()` không truyền tham số sẽ tự động loại bỏ khoảng trắng thừa ở đầu, cuối và giữa các từ.",
        options=[
            ("demo-e2e-draft-pq-2-a", "text.split()", True),
            ("demo-e2e-draft-pq-2-b", "text.lower()", False),
            ("demo-e2e-draft-pq-2-c", "text.replace(' ', '')", False),
        ],
        created_at=now,
    )

    await _upsert_question(
        session,
        question_id="demo-e2e-draft-gq-1",
        bank_id=draft_bank_id,
        difficulty="EASY",
        topic="Kiến trúc RAG",
        text_prompt="Lợi ích lớn nhất của RAG so với chỉ hỏi LLM thuần túy là gì?",
        explanation="RAG giúp câu trả lời bám sát dữ liệu thực tế mới nhất và giảm thiểu hiện tượng ảo giác (hallucination).",
        options=[
            (
                "demo-e2e-draft-gq-1-a",
                "Bám sát nguồn dữ liệu tin cậy và giảm ảo giác thông tin",
                True,
            ),
            (
                "demo-e2e-draft-gq-1-b",
                "Không cần dùng bất kỳ mô hình ngôn ngữ nào",
                False,
            ),
            (
                "demo-e2e-draft-gq-1-c",
                "Tự động tăng kích thước file video bài giảng",
                False,
            ),
        ],
        created_at=now,
    )
    await _upsert_question(
        session,
        question_id="demo-e2e-draft-gq-2",
        bank_id=draft_bank_id,
        difficulty="MEDIUM",
        topic="Đánh giá & An toàn AI",
        text_prompt="Vì sao cần đính kèm trích dẫn nguồn (citation) trong câu trả lời của trợ lý học tập?",
        explanation="Trích dẫn nguồn giúp học viên đối chiếu trực tiếp với giáo trình gốc và kiểm chứng độ chính xác.",
        options=[
            (
                "demo-e2e-draft-gq-2-a",
                "Giúp học viên kiểm chứng thông tin và đối chiếu bài giảng gốc",
                True,
            ),
            (
                "demo-e2e-draft-gq-2-b",
                "Để làm câu trả lời dài hơn mà không tăng giá trị",
                False,
            ),
            ("demo-e2e-draft-gq-2-c", "Để vô hiệu hóa bộ đếm thời gian bài thi", False),
        ],
        created_at=now,
    )
    await _upsert_question(
        session,
        question_id="demo-e2e-draft-gq-3",
        bank_id=draft_bank_id,
        difficulty="EASY",
        topic="Kiểm duyệt Nội dung",
        text_prompt="Trước khi gửi duyệt xuất bản khóa học có Video, phụ đề gốc phải đạt trạng thái nào?",
        explanation="Theo quy tắc nghiệp vụ BR-SUB-02, track phụ đề gốc phải được kiểm duyệt xác nhận (VERIFIED).",
        options=[
            ("demo-e2e-draft-gq-3-a", "Đã xác nhận kiểm duyệt (VERIFIED)", True),
            ("demo-e2e-draft-gq-3-b", "Chưa kiểm duyệt (UNVERIFIED)", False),
            ("demo-e2e-draft-gq-3-c", "Bị xóa hoàn toàn khỏi hệ thống", False),
        ],
        created_at=now,
    )
    await session.flush()

    await session.merge(
        QuizMatrixModel(
            item_id=draft_practice_item_id,
            bank_id=draft_practice_bank_id,
            time_limit_minutes=10,
            passing_threshold_percent=70.0,
            easy_count=2,
            medium_count=0,
            hard_count=0,
            shuffle_options=False,
            max_attempts=99,
            cooldown_hours=0,
        )
    )
    await session.merge(
        QuizMatrixModel(
            item_id=draft_graded_item_id,
            bank_id=draft_bank_id,
            time_limit_minutes=15,
            passing_threshold_percent=80.0,
            easy_count=2,
            medium_count=1,
            hard_count=0,
            shuffle_options=False,
            max_attempts=3,
            cooldown_hours=8,
        )
    )

    # =========================================================================
    # COURSE 2: PUBLISHED (1 Week, ALL 7 Learning Item Modes incl. Peer Review)
    # Presenter flow (hv@demo.vn):
    #   Already completed 6/7 items + Lab passed + Essay & Peer Review published
    #   -> Take final Graded Quiz (3 clear questions) -> 100% -> Verified Cert -> Review!
    # =========================================================================
    pub_video_id = "demo-e2e-pub-item-video"
    pub_reading_id = "demo-e2e-pub-item-reading"
    pub_practice_id = "demo-e2e-pub-item-practice"
    pub_lab_id = "demo-e2e-pub-item-lab"
    pub_essay_id = "demo-e2e-pub-item-essay"
    pub_peer_review_id = "demo-e2e-pub-item-peer-review"
    pub_graded_id = "demo-e2e-pub-item-graded-quiz"

    pub_practice_bank_id = "demo-e2e-pub-bank-practice"
    pub_graded_bank_id = "demo-e2e-pub-bank-graded"

    pub_rubric = [
        {
            "title": "Cấu trúc Prompt rõ vai trò & ngữ cảnh",
            "max_score": 10,
            "description": "Xác định rõ vai trò chuyên gia, bối cảnh bài toán và ràng buộc đầu ra.",
        },
        {
            "title": "Kỹ thuật Few-shot & Chain-of-Thought",
            "max_score": 10,
            "description": "Áp dụng ví dụ mẫu chuẩn xác để định hướng định dạng phản hồi.",
        },
        {
            "title": "Tính ứng dụng thực tiễn",
            "max_score": 10,
            "description": "Giải quyết được tình huống học tập hoặc công việc cụ thể.",
        },
    ]
    pub_lab_tests = [
        {
            "input": "format_prompt('Gia su', 'Giai thich RAG')",
            "expected": "[Gia su] Giai thich RAG",
            "is_hidden": False,
        },
        {
            "input": "format_prompt('Lap trinh vien', 'Review code')",
            "expected": "[Lap trinh vien] Review code",
            "is_hidden": False,
        },
        {
            "input": "format_prompt('  AI  ', '  Tom tat  ')",
            "expected": "[AI] Tom tat",
            "is_hidden": True,
        },
    ]
    pub_lab_starter = (
        "def format_prompt(role: str, task: str) -> str:\n"
        '    """Chuẩn hóa câu lệnh theo mẫu \'[<role>] <task>\'."""\n'
        '    return f"[{role.strip()}] {task.strip()}"\n'
    )
    pub_lab_solution = (
        "def format_prompt(role: str, task: str) -> str:\n"
        '    return f"[{role.strip()}] {task.strip()}"\n'
    )

    await session.merge(
        CourseModel(
            id=DEMO_COURSE_PUBLISHED_ID,
            organization_id=INTERNAL_SYSTEM_ORG_ID,
            issuer_partner_id=DEMO_PARTNER_ID,
            title="Ứng dụng AI & Prompt Engineering Thực chiến",
            slug=DEMO_COURSE_PUBLISHED_SLUG,
            description=(
                "Làm chủ phương pháp thiết kế câu lệnh chuẩn hóa R-C-T-F, kỹ thuật Few-shot Prompting, "
                "thực hành xử lý prompt bằng Python và đánh giá độ tin cậy của mô hình ngôn ngữ lớn "
                "trong học tập và phát triển phần mềm."
            ),
            partner_name=DEMO_PARTNER_NAME,
            partner_logo_url=logo_url,
            subject="cat-subj-ds",
            level="cat-lvl-beg",
            owner_id=DEMO_INSTRUCTOR_ID,
            average_rating=0.0,
            review_count=0,
            financial_aid_enabled=True,
            is_plus_eligible=True,
            price=DEFAULT_SINGLE_COURSE_PRICE_VND,
            currency="VND",
            status=CourseStatus.PUBLISHED,
            rejection_reason="",
        )
    )
    await session.merge(
        WeekModuleModel(
            id="demo-e2e-pub-week-1",
            course_id=DEMO_COURSE_PUBLISHED_ID,
            week_number=1,
            title="Tuần 1: Kỹ thuật Prompt Engineering Chuẩn hóa",
        )
    )
    await session.merge(
        LessonModel(
            id="demo-e2e-pub-lesson-1",
            week_module_id="demo-e2e-pub-week-1",
            title="Bài 1: Học liệu Nền tảng & Thực hành",
            order_index=0,
        )
    )
    await session.merge(
        LessonModel(
            id="demo-e2e-pub-lesson-2",
            week_module_id="demo-e2e-pub-week-1",
            title="Bài 2: Tự luận & Kiểm tra Cấp Chứng chỉ",
            order_index=1,
        )
    )
    await session.flush()

    pub_items = [
        LearningItemModel(
            id=pub_video_id,
            lesson_id="demo-e2e-pub-lesson-1",
            title="Video 1.1: Tư duy Thiết kế Prompt Hiệu quả",
            type=ItemType.VIDEO,
            estimated_minutes=5,
            video_url=PUBLISHED_DEMO_VIDEO_URL,
            order_index=0,
        ),
        LearningItemModel(
            id=pub_reading_id,
            lesson_id="demo-e2e-pub-lesson-1",
            title="Bài đọc 1.2: Công thức Prompt 4 Thành phần (R-C-T-F) & Few-shot",
            type=ItemType.READING,
            estimated_minutes=5,
            reading_markdown=(
                "# Công thức Thiết kế Prompt 4 Thành phần (R-C-T-F)\n\n"
                "Sự khác biệt giữa một câu hỏi mơ hồ và một câu lệnh chuyên nghiệp nằm ở việc **kiểm soát ngữ cảnh và cấu trúc đầu ra**. "
                "Khung **R-C-T-F** giúp bạn chuẩn hóa mọi yêu cầu gửi tới mô hình ngôn ngữ lớn:\n\n"
                "| Thành phần | Ý nghĩa | Ví dụ áp dụng thực tế |\n"
                "| :--- | :--- | :--- |\n"
                '| **R — Role** | Thiết lập vai trò chuyên môn & giọng điệu | *"Bạn là giảng viên Khoa học Dữ liệu đại học…"* |\n'
                '| **C — Context** | Cung cấp nền tảng, đối tượng và ràng buộc | *"Sinh viên năm 2 đang ôn thi giữa kỳ môn Python…"* |\n'
                '| **T — Task** | Xác định hành động cụ thể cần thực hiện | *"Hãy tạo 3 câu hỏi trắc nghiệm kèm lời giải ngắn gọn…"* |\n'
                '| **F — Format** | Khóa chặt cấu trúc đầu ra để dễ kiểm định | *"Trả về bảng Markdown gồm: Câu hỏi, Đáp án, Giải thích."* |\n\n'
                "## Kết hợp Few-shot Prompting\n"
                "Khi bài toán đòi hỏi định dạng chuẩn xác (ví dụ chấm bài theo Rubric hoặc sinh JSON), hãy bổ sung **1–2 ví dụ mẫu (input → output)** "
                "ngay trong prompt. Kỹ thuật này giúp giảm đáng kể sai lệch định dạng và nâng cao tính nhất quán giữa các lần gọi API."
            ),
            order_index=1,
        ),
        LearningItemModel(
            id=pub_practice_id,
            lesson_id="demo-e2e-pub-lesson-1",
            title="Luyện tập 1.3: Nhận diện Kỹ thuật Prompting",
            type=ItemType.PRACTICE_QUIZ,
            estimated_minutes=3,
            quiz_matrix_id=pub_practice_id,
            order_index=2,
        ),
        LearningItemModel(
            id=pub_lab_id,
            lesson_id="demo-e2e-pub-lesson-1",
            title="Thực hành 1.4: Chuẩn hóa Mẫu Prompt System bằng Python",
            type=ItemType.AUTO_GRADED_LAB,
            estimated_minutes=8,
            language="python",
            starter_code=pub_lab_starter,
            test_cases_json=json.dumps(pub_lab_tests, ensure_ascii=False),
            reading_markdown=(
                "## Bối cảnh Bài toán\n\n"
                "Trong các ứng dụng AI thực tế, dữ liệu nhập từ người dùng thường chứa khoảng trắng thừa ở đầu hoặc cuối chuỗi. "
                "Bạn cần xây dựng hàm chuẩn hóa prompt trước khi gửi sang LLM Gateway để giữ định dạng đồng nhất.\n\n"
                "## Yêu cầu Kỹ thuật\n"
                "- Hoàn thiện hàm `format_prompt(role: str, task: str) -> str`.\n"
                "- Loại bỏ toàn bộ khoảng trắng thừa ở đầu và cuối của `role` và `task`.\n"
                "- Trả về chuỗi đúng định dạng: `[<role>] <task>`.\n\n"
                "## Ví dụ Kiểm thử\n"
                "```python\n"
                "format_prompt('Gia su', 'Giai thich RAG')       # -> '[Gia su] Giai thich RAG'\n"
                "format_prompt('Lap trinh vien', 'Review code')  # -> '[Lap trinh vien] Review code'\n"
                "format_prompt('  AI  ', '  Tom tat  ')          # -> '[AI] Tom tat'\n"
                "```\n\n"
                "> **Lưu ý:** Bộ chấm tự động có chứa test case ẩn kiểm tra trường hợp chuỗi có nhiều khoảng trắng thừa ở hai đầu."
            ),
            order_index=3,
        ),
        LearningItemModel(
            id=pub_essay_id,
            lesson_id="demo-e2e-pub-lesson-2",
            title="Bài tập Tự luận 2.1: Thiết kế Bộ Prompt Hỗ trợ Ôn thi (GV chấm)",
            type=ItemType.PEER_REVIEW,
            estimated_minutes=15,
            essay_grading_mode="INSTRUCTOR_ONLY",
            required_peer_reviews=0,
            rubric_criteria_json=json.dumps(pub_rubric, ensure_ascii=False),
            reading_markdown=(
                "## Bối cảnh Thực tế\n\n"
                "Bạn được giao xây dựng một **Bộ câu lệnh (Prompt Template)** giúp sinh viên đại học tự ôn tập "
                "trước kỳ thi cuối kỳ: vừa giải thích khái niệm dễ hiểu, vừa tự động đặt câu hỏi kiểm tra lỗ hổng kiến thức.\n\n"
                "## Yêu cầu Bài nộp\n"
                "Hãy trình bày bài làm gồm **3 phần rõ ràng** (có thể đính kèm link Google Docs / Notion / GitHub nếu cần):\n"
                "1. **Prompt đầy đủ theo khung R-C-T-F**: Ghi rõ từng khối `Role`, `Context`, `Task`, `Format`.\n"
                "2. **Tối thiểu 01 ví dụ Few-shot**: Minh họa cặp `Input mẫu -> Output kỳ vọng` để khóa chuẩn trình bày.\n"
                "3. **Ràng buộc chống ảo giác**: Nêu rõ quy tắc yêu cầu AI thừa nhận khi kiến thức nằm ngoài giáo trình.\n\n"
                "## Thang điểm Rubric (30 điểm — Giảng viên chấm trực tiếp)\n"
                "- **Cấu trúc Prompt rõ vai trò & ngữ cảnh (10đ)**\n"
                "- **Kỹ thuật Few-shot & Chain-of-Thought (10đ)**\n"
                "- **Tính ứng dụng thực tiễn (10đ)**"
            ),
            order_index=0,
        ),
        LearningItemModel(
            id=pub_peer_review_id,
            lesson_id="demo-e2e-pub-lesson-2",
            title="Chấm chéo Đồng cấp 2.2: Ứng dụng Prompt vào Dự án Thực tế",
            type=ItemType.PEER_REVIEW,
            estimated_minutes=15,
            essay_grading_mode="PEER_REVIEW",
            required_peer_reviews=2,
            cold_start_hours=48,
            rubric_criteria_json=json.dumps(
                [
                    {
                        "title": "Tính thực tiễn của tình huống ứng dụng",
                        "max_score": 10,
                        "description": "Bài toán cụ thể, có dữ liệu đầu vào và mục tiêu đo lường rõ ràng.",
                    },
                    {
                        "title": "Áp dụng cấu trúc Prompt & Few-shot",
                        "max_score": 10,
                        "description": "Áp dụng chuẩn xác R-C-T-F và kèm ví dụ mẫu minh họa.",
                    },
                    {
                        "title": "Đánh giá kết quả & đề xuất cải tiến",
                        "max_score": 10,
                        "description": "Phân tích điểm mạnh/hạn chế của phản hồi AI và hướng tối ưu.",
                    },
                ],
                ensure_ascii=False,
            ),
            reading_markdown=(
                "## Dự án Mini: Tự động hóa Tác vụ bằng Prompt Engineering\n\n"
                "Chọn **01 tác vụ lặp lại** trong học tập hoặc công việc thực tế của bạn "
                "(ví dụ: tóm tắt biên bản họp, rà soát Pull Request, phân loại phản hồi khách hàng, hoặc tạo bộ flashcard ôn thi) "
                "và thiết kế giải pháp Prompt Engineering hoàn chỉnh.\n\n"
                "## Cấu trúc Bài nộp Khuyến nghị\n"
                "1. **Mô tả bài toán thực tế**: Dữ liệu đầu vào là gì, kết quả mong muốn là gì và tiêu chí đánh giá thành công.\n"
                "2. **Thiết kế Prompt + Few-shot**: Trình bày bản Prompt hoàn chỉnh đã thử nghiệm và lý do chọn cấu trúc đó.\n"
                "3. **Phân tích kết quả & Cải tiến**: Chỉ ra ít nhất 1 lỗi thường gặp của AI trên bài toán này và cách bạn tinh chỉnh Prompt để khắc phục.\n\n"
                "## Quy trình Chấm chéo Đồng cấp (Peer Review)\n"
                "- Sau khi nộp bài, bạn cần hoàn thành chấm điểm cho **02 bài làm của bạn học** theo đúng 3 tiêu chí Rubric (tổng 30 điểm).\n"
                "- Viết nhận xét cụ thể, khách quan (tối thiểu 20 ký tự), chỉ ra 1 điểm nổi bật và 1 đề xuất giúp bạn học nâng cấp Prompt tốt hơn."
            ),
            order_index=1,
        ),
        LearningItemModel(
            id=pub_graded_id,
            lesson_id="demo-e2e-pub-lesson-2",
            title="Kiểm tra Cuối khóa 2.3: Thi Đạt Chứng chỉ Xác thực",
            type=ItemType.GRADED_QUIZ,
            estimated_minutes=10,
            quiz_matrix_id=pub_graded_id,
            order_index=2,
        ),
    ]
    for item in pub_items:
        await session.merge(item)
    await session.flush()

    # Verified Vietnamese subtitle track on Published course video (preserve existing if user edited/regenerated in Studio)
    existing_pub_sub = (
        await session.execute(
            select(LearningItemSubtitleModel).where(
                LearningItemSubtitleModel.item_id == pub_video_id,
                LearningItemSubtitleModel.language == "vi",
            )
        )
    ).scalar_one_or_none()
    if existing_pub_sub is None:
        pub_vtt_url = await _ensure_published_demo_vtt(use_s3=use_s3)
        now_dt = datetime.now(UTC)
        await session.merge(
            LearningItemSubtitleModel(
                id="demo-e2e-pub-sub-vi",
                item_id=pub_video_id,
                language="vi",
                label="Tiếng Việt",
                vtt_url=pub_vtt_url,
                source="MANUAL",
                verification_status="VERIFIED",
                is_default=True,
                is_visible=True,
                cue_count=3,
                content_version=1,
                verified_by=DEMO_INSTRUCTOR_ID,
                verified_at=now_dt,
                created_at=now_dt,
                updated_at=now_dt,
            )
        )

    # Question Banks & Matrices for Course 2 (PUBLISHED)
    await session.merge(
        QuestionBankModel(
            id=pub_practice_bank_id,
            course_id=DEMO_COURSE_PUBLISHED_ID,
            title="Ngân hàng Luyện tập — Công thức R-C-T-F & Few-shot",
            category="PRACTICE",
            description="Câu hỏi luyện tập nền tảng thiết kế câu lệnh AI.",
            created_at=now,
        )
    )
    await session.merge(
        QuestionBankModel(
            id=pub_graded_bank_id,
            course_id=DEMO_COURSE_PUBLISHED_ID,
            title="Ngân hàng Đề thi Cuối khóa — Prompt Engineering Thực chiến",
            category="GRADED",
            description="Bộ câu hỏi chuẩn đánh giá năng lực Prompt Engineering (ngưỡng đạt 80%).",
            created_at=now,
        )
    )
    await session.flush()

    await _upsert_question(
        session,
        question_id="demo-e2e-pub-pq-1",
        bank_id=pub_practice_bank_id,
        difficulty="EASY",
        topic="Công thức R-C-T-F",
        text_prompt="Chữ 'C' trong công thức thiết kế prompt R-C-T-F đại diện cho yếu tố nào?",
        explanation="R-C-T-F gồm: Role (Vai trò), Context (Ngữ cảnh), Task (Nhiệm vụ), Format (Định dạng).",
        options=[
            ("demo-e2e-pub-pq-1-a", "Context (Ngữ cảnh)", True),
            ("demo-e2e-pub-pq-1-b", "Compiler (Trình biên dịch)", False),
            ("demo-e2e-pub-pq-1-c", "Color (Màu sắc)", False),
        ],
        created_at=now,
    )
    await _upsert_question(
        session,
        question_id="demo-e2e-pub-pq-2",
        bank_id=pub_practice_bank_id,
        difficulty="EASY",
        topic="Few-shot Prompting",
        text_prompt="Few-shot Prompting là kỹ thuật làm gì?",
        explanation="Few-shot Prompting cung cấp một vài ví dụ mẫu (input -> output) để định hướng mô hình.",
        options=[
            (
                "demo-e2e-pub-pq-2-a",
                "Cung cấp một vài ví dụ mẫu ngay trong prompt để định hướng đầu ra",
                True,
            ),
            ("demo-e2e-pub-pq-2-b", "Chỉ gửi một ký tự duy nhất cho AI", False),
            ("demo-e2e-pub-pq-2-c", "Tắt hoàn toàn kết nối mạng khi gọi API", False),
        ],
        created_at=now,
    )

    # Final Graded Quiz — 3 realistic, well-crafted questions (Option A is always the clear best answer, shuffle_options=False for smooth live demo)
    await _upsert_question(
        session,
        question_id="demo-e2e-pub-gq-1",
        bank_id=pub_graded_bank_id,
        difficulty="EASY",
        topic="Công thức R-C-T-F",
        text_prompt=(
            "Khi bạn muốn mô hình AI trả về kết quả đúng cấu trúc bảng Markdown hoặc JSON "
            "để hệ thống backend tự động phân tích, thành phần nào trong khung R-C-T-F quyết định điều này?"
        ),
        explanation="Format (Định dạng đầu ra) quy định cấu trúc trình bày (JSON, bảng Markdown, danh sách) giúp hệ thống hoặc người đọc tiêu thụ kết quả nhất quán.",
        options=[
            ("demo-e2e-pub-gq-1-a", "Format (Định dạng đầu ra)", True),
            ("demo-e2e-pub-gq-1-b", "Role (Vai trò chuyên gia)", False),
            ("demo-e2e-pub-gq-1-c", "Context (Bối cảnh bài toán)", False),
            ("demo-e2e-pub-gq-1-d", "Temperature (Độ ngẫu nhiên lấy mẫu)", False),
        ],
        created_at=now,
    )
    await _upsert_question(
        session,
        question_id="demo-e2e-pub-gq-2",
        bank_id=pub_graded_bank_id,
        difficulty="EASY",
        topic="Few-shot Prompting",
        text_prompt=(
            "Trong một bài toán phân loại phản hồi sinh viên theo 3 nhãn cố định, "
            "vì sao bổ sung 2–3 ví dụ mẫu (Few-shot Prompting) lại hiệu quả hơn Zero-shot?"
        ),
        explanation="Ví dụ mẫu trực tiếp định hình ranh giới giữa các nhãn, giọng điệu và cấu trúc đầu ra, giảm rõ rệt sai lệch định dạng.",
        options=[
            (
                "demo-e2e-pub-gq-2-a",
                "Định hình trực quan tiêu chuẩn phân loại, giọng điệu và cấu trúc đầu ra mong muốn",
                True,
            ),
            (
                "demo-e2e-pub-gq-2-b",
                "Cập nhật vĩnh viễn trọng số mạng nơ-ron của mô hình sau mỗi yêu cầu",
                False,
            ),
            (
                "demo-e2e-pub-gq-2-c",
                "Loại bỏ hoàn toàn nhu cầu giới hạn cửa sổ ngữ cảnh (context window)",
                False,
            ),
            (
                "demo-e2e-pub-gq-2-d",
                "Tự động thay thế hoàn toàn bước truy xuất tài liệu trong kiến trúc RAG",
                False,
            ),
        ],
        created_at=now,
    )
    await _upsert_question(
        session,
        question_id="demo-e2e-pub-gq-3",
        bank_id=pub_graded_bank_id,
        difficulty="MEDIUM",
        topic="An toàn & Đánh giá",
        text_prompt=(
            "Để hạn chế tối đa tình trạng AI bịa đặt thông tin (hallucination) khi xây dựng "
            "Trợ lý Giải đáp Giáo trình cho sinh viên, biện pháp nào sau đây hiệu quả nhất?"
        ),
        explanation="Kết hợp cung cấp đoạn giáo trình gốc qua RAG và ràng buộc mô hình chỉ trả lời dựa trên ngữ cảnh được cấp, thừa nhận rõ khi thiếu thông tin.",
        options=[
            (
                "demo-e2e-pub-gq-3-a",
                "Cung cấp ngữ cảnh giáo trình gốc qua RAG và ràng buộc chỉ trả lời theo tài liệu kèm trích dẫn",
                True,
            ),
            (
                "demo-e2e-pub-gq-3-b",
                "Tăng tham số temperature lên mức tối đa (1.5–2.0) để mô hình linh hoạt hơn",
                False,
            ),
            (
                "demo-e2e-pub-gq-3-c",
                "Yêu cầu mô hình luôn đưa ra câu trả lời phỏng đoán ngay cả khi không chắc chắn",
                False,
            ),
            (
                "demo-e2e-pub-gq-3-d",
                "Chỉ dùng câu lệnh ngắn 1 dòng và bỏ qua toàn bộ bối cảnh môn học",
                False,
            ),
        ],
        created_at=now,
    )
    await session.flush()

    await session.merge(
        QuizMatrixModel(
            item_id=pub_practice_id,
            bank_id=pub_practice_bank_id,
            time_limit_minutes=10,
            passing_threshold_percent=70.0,
            easy_count=2,
            medium_count=0,
            hard_count=0,
            shuffle_options=False,
            max_attempts=99,
            cooldown_hours=0,
        )
    )
    await session.merge(
        QuizMatrixModel(
            item_id=pub_graded_id,
            bank_id=pub_graded_bank_id,
            time_limit_minutes=15,
            passing_threshold_percent=80.0,
            easy_count=2,
            medium_count=1,
            hard_count=0,
            shuffle_options=False,
            max_attempts=3,
            cooldown_hours=8,
        )
    )

    # =========================================================================
    # GENUINE DIRECT PURCHASE FOR DEMO LEARNER ON COURSE 2 (VNPay Order + Tx + Purchase)
    # =========================================================================
    demo_order_id = "demo-e2e-order-pub-1"
    await session.merge(
        PaymentOrderModel(
            id=demo_order_id,
            user_id=DEMO_LEARNER_ID,
            target_type="COURSE",
            target_id=DEMO_COURSE_PUBLISHED_ID,
            plan_type="NONE",
            amount=DEFAULT_SINGLE_COURSE_PRICE_VND,
            currency="VND",
            status="COMPLETED",
            vnp_txn_ref="DEMOE2E20260001",
            created_at=now,
            updated_at=now,
            transaction_id="14892026",
            paid_at=now,
            error_message="",
        )
    )
    await session.flush()
    await session.merge(
        PaymentTransactionModel(
            id="demo-e2e-tx-pub-1",
            order_id=demo_order_id,
            vnp_transaction_no="14892026",
            vnp_response_code="00",
            vnp_bank_code="NCB",
            vnp_pay_date="20261220100000",
            raw_payload=json.dumps(
                {
                    "vnp_TxnRef": "DEMOE2E20260001",
                    "vnp_TransactionNo": "14892026",
                    "vnp_ResponseCode": "00",
                    "vnp_Amount": str(int(DEFAULT_SINGLE_COURSE_PRICE_VND) * 100),
                    "vnp_BankCode": "NCB",
                }
            ),
            created_at=now,
        )
    )
    await session.merge(
        CoursePurchaseModel(
            id="demo-e2e-purchase-pub-1",
            user_id=DEMO_LEARNER_ID,
            course_id=DEMO_COURSE_PUBLISHED_ID,
            amount=DEFAULT_SINGLE_COURSE_PRICE_VND,
            currency="VND",
            status="COMPLETED",
            payment_method="VNPAY",
            created_at=now,
        )
    )

    # =========================================================================
    # PRE-SEEDED PROGRESS FOR DEMO LEARNER ON COURSE 2 (6/7 items completed!)
    # Only `demo-e2e-pub-item-graded-quiz` remains -> Pass -> Certificate -> Review
    # =========================================================================
    completed_six_items = [
        pub_video_id,
        pub_reading_id,
        pub_practice_id,
        pub_lab_id,
        pub_essay_id,
        pub_peer_review_id,
    ]
    await session.merge(
        LearningProgressModel(
            id=f"{DEMO_LEARNER_ID}:{DEMO_COURSE_PUBLISHED_ID}",
            user_id=DEMO_LEARNER_ID,
            course_id=DEMO_COURSE_PUBLISHED_ID,
            overall_progress_percent=85.7,
            completed_item_ids=completed_six_items,
            enrolled_at=now,
            last_accessed_at=now,
            last_accessed_item_id=pub_graded_id,
            completed_at=None,
        )
    )
    for item_id, secs in (
        (pub_video_id, 300),
        (pub_reading_id, 180),
        (pub_practice_id, 180),
        (pub_lab_id, 300),
        (pub_essay_id, 600),
        (pub_peer_review_id, 720),
    ):
        await session.merge(
            LearningItemProgressModel(
                user_id=DEMO_LEARNER_ID,
                item_id=item_id,
                course_id=DEMO_COURSE_PUBLISHED_ID,
                time_spent_seconds=secs,
                last_studied_at=now,
            )
        )

    # Passed Practice Quiz submission
    await session.merge(
        QuizSubmissionModel(
            id="demo-e2e-sub-practice-1",
            user_id=DEMO_LEARNER_ID,
            item_id=pub_practice_id,
            selected_option_indexes=[0, 0],
            score_percent=100.0,
            passed=True,
            attempt_number=1,
            created_at=now,
        )
    )

    # Passed Auto-Graded Lab submission (required by certificate eligibility check)
    await session.merge(
        LabSubmissionModel(
            id="demo-e2e-sub-lab-1",
            user_id=DEMO_LEARNER_ID,
            item_id=pub_lab_id,
            source_code=pub_lab_solution,
            language="python",
            score_percent=100.0,
            passed=True,
            total_test_cases=3,
            passed_test_cases=3,
            test_logs="[PASS] Test Case #1\n[PASS] Test Case #2\n[PASS] Test Case #3: [Hidden]",
            created_at=now,
        )
    )

    # Graded & Published Essay submission (required by certificate eligibility check)
    await session.merge(
        PeerAssignmentSubmissionModel(
            id="demo-e2e-sub-essay-1",
            user_id=DEMO_LEARNER_ID,
            item_id=pub_essay_id,
            submission_url="https://lmsaiplatform.click/demo-prompt-portfolio",
            text_content=(
                "Bộ Prompt ôn thi áp dụng đầy đủ 4 thành phần R-C-T-F: "
                "Role (Gia sư đại học), Context (Tóm tắt bài giảng Tuần 1), "
                "Task (Sinh 5 câu hỏi trắc nghiệm kèm giải thích), Format (Bảng Markdown)."
            ),
            created_at=now,
            final_score=95.0,
            graded_by_staff=True,
            attempt_number=1,
            staff_feedback="Bài làm cấu trúc mạch lạc, áp dụng chuẩn xác công thức R-C-T-F và có ví dụ thực tế.",
            graded_by_user_id=DEMO_INSTRUCTOR_ID,
            grader_role="INSTRUCTOR",
            grade_source="INSTRUCTOR",
            rubric_scores_json={
                "Cấu trúc Prompt rõ vai trò & ngữ cảnh": 10,
                "Kỹ thuật Few-shot & Chain-of-Thought": 9,
                "Tính ứng dụng thực tiễn": 9.5,
            },
            published_at=now,
            status="PUBLISHED",
            review_duty_status="NOT_APPLICABLE",
        )
    )

    # Seed realistic 20-learner cohort (daily study logs, VNPay/Enterprise, peer reviews,
    # instructor grading queue, RSA certificates, course reviews, and forum Q&A)
    await seed_demo_e2e_cohort(
        session,
        partner_name=DEMO_PARTNER_NAME,
        partner_logo_url=logo_url,
        signer_name="TS. Nguyễn Minh Khoa",
        signer_title="Giám đốc Học thuật — Học viện Công nghệ & AI",
        signature_image_url=sig_url,
        badge_issuer=BadgeIssuer(
            name=DEMO_PARTNER_NAME,
            slug=DEMO_PARTNER_SLUG,
            encrypted_private_key_pem=enc_priv_pem,
        ),
    )

    await session.flush()
    logger.info(
        "[SEED-DEMO] Upserted curated 2-course + 20-learner E2E demo dataset (video_url=%s, reset_demo=%s).",
        draft_video_url,
        reset_demo,
    )
    return [DEMO_COURSE_DRAFT_ID, DEMO_COURSE_PUBLISHED_ID]
