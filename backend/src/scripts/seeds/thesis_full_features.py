"""Populate 100% of remaining PostgreSQL domain tables (61/61) & working Python labs."""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.assessment.infrastructure.models import (
    GradeAppealModel,
    HonorCodeModel,
    LabSubmissionModel,
    PeerAssignmentSubmissionModel,
    PeerReviewAssignmentModel,
    PeerReviewModel,
    PeerReviewReportModel,
    QuestionModel,
    QuizCooldownModel,
    QuizMatrixModel,
    QuizSessionModel,
    QuizSubmissionModel,
)
from src.modules.catalog.domain import LearningItemRevisionStatus
from src.modules.catalog.infrastructure.models import (
    CourseAuditLogModel,
    CourseModel,
    CourseReviewModel,
    CourseReviewReactionModel,
    LearningItemModel,
    LearningItemRevisionModel,
    LessonModel,
    LowReviewAcknowledgementModel,
    WeekModuleModel,
)
from src.modules.certificate.infrastructure.models import CertificateModel
from src.modules.forum.infrastructure.models import ForumThreadORM, ForumVoteORM
from src.modules.identity.infrastructure.models import (
    InvitationModel,
    OrganizationAuditLogModel,
    UserModel,
)
from src.modules.learning.infrastructure.models import (
    DailyCourseItemRecordModel,
    DailyLearningRecordModel,
    LearningItemProgressModel,
    LearningProgressModel,
    UserLearningStreakModel,
)
from src.modules.notification.infrastructure.models import (
    SystemAnnouncementModel,
    UserNotificationPreferenceModel,
)
from src.modules.payment.infrastructure.models import UserSubscriptionModel
from src.scripts.seeds.s3_assets import partner_logo_url, signature_url

logger = logging.getLogger(__name__)

ANCHOR_DT = datetime(2026, 12, 9, 2, 0, 0, tzinfo=UTC)
ANCHOR_DATE = date(2026, 12, 9)


def _iso(days_ago: int = 0, hour: int = 10, minute: int = 0) -> str:
    dt = (ANCHOR_DT - timedelta(days=days_ago)).replace(
        hour=hour % 24, minute=minute % 60, second=0, microsecond=0
    )
    return dt.isoformat().replace("+00:00", "Z")


# Working AST-safe Python implementations for ALL 41 AUTO_GRADED_LAB functions across 151 courses
LAB_SOLUTIONS_BY_FN_NAME: dict[str, str] = {
    "solution": """def solution(arr, target):
    l, r = 0, len(arr) - 1
    while l <= r:
        mid = (l + r) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            l = mid + 1
        else:
            r = mid - 1
    return -1
""",
    "allow_requests": """def allow_requests(timestamps: list[int], window_sec: int, max_req: int) -> list[bool]:
    accepted = []
    result = []
    for t in timestamps:
        cutoff = t - window_sec + 1
        accepted = [ts for ts in accepted if ts >= cutoff]
        if len(accepted) < max_req:
            accepted.append(t)
            result.append(True)
        else:
            result.append(False)
    return result
""",
    "build_catalog_slug": """def build_catalog_slug(raw: str) -> str:
    return "-".join(raw.strip().lower().split())
""",
    "can_schedule_pods": """def can_schedule_pods(node_capacities: list[int], pod_requests: list[int]) -> bool:
    rem = list(node_capacities)
    for req in pod_requests:
        placed = False
        for i in range(len(rem)):
            if rem[i] >= req:
                rem[i] -= req
                placed = True
                break
        if not placed:
            return False
    return True
""",
    "compute_closure": """def compute_closure(initial: str, fds: list[tuple[str, str]]) -> str:
    attrs = set(initial)
    changed = True
    while changed:
        changed = False
        for lhs, rhs in fds:
            if set(lhs).issubset(attrs):
                for ch in rhs:
                    if ch not in attrs:
                        attrs.add(ch)
                        changed = True
    return "".join(sorted(attrs))
""",
    "compute_npv": """def compute_npv(cash_flows: list[float], discount_rate: float) -> float:
    total = sum(cf / ((1.0 + discount_rate) ** t) for t, cf in enumerate(cash_flows))
    return round(total, 2)
""",
    "compute_rrf": """def compute_rrf(dense_rank: int, bm25_rank: int, k: int = 60) -> float:
    return round(1.0 / (k + dense_rank) + 1.0 / (k + bm25_rank), 6)
""",
    "cosine_similarity": """import math


def cosine_similarity(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return round(dot / (norm_a * norm_b), 4)
""",
    "count_fifo_page_faults": """from collections import deque


def count_fifo_page_faults(pages: list[int], capacity: int) -> int:
    frames: deque[int] = deque()
    resident: set[int] = set()
    faults = 0
    for p in pages:
        if p not in resident:
            faults += 1
            if capacity > 0:
                if len(frames) >= capacity:
                    evicted = frames.popleft()
                    resident.remove(evicted)
                frames.append(p)
                resident.add(p)
    return faults
""",
    "count_odd_degree": """def count_odd_degree(degrees: list[int]) -> int:
    return sum(1 for d in degrees if d % 2 != 0)
""",
    "count_set_bits": """def count_set_bits(n: int) -> int:
    cnt = 0
    while n > 0:
        n &= n - 1
        cnt += 1
    return cnt
""",
    "det_2x2": """def det_2x2(mat: list[list[int]]) -> int:
    return mat[0][0] * mat[1][1] - mat[0][1] * mat[1][0]
""",
    "digit_sum": """def digit_sum(n: int) -> int:
    total = 0
    val = abs(n)
    while val > 0:
        total += val % 10
        val //= 10
    return total
""",
    "dropped_frames": """def dropped_frames(frame_times_ms: list[float], budget_ms: float = 16.67) -> int:
    return sum(1 for ft in frame_times_ms if ft > budget_ms)
""",
    "euler_step": """def euler_step(y0: float, slope: float, h: float, steps: int) -> float:
    y = y0
    for _ in range(steps):
        y = y + h * slope
    return y
""",
    "even_squares": """def even_squares(nums: list[int]) -> list[int]:
    return [x * x for x in nums if x % 2 == 0]
""",
    "f1_score": """def f1_score(tp: int, fp: int, fn: int) -> float:
    denom = 2 * tp + fp + fn
    if denom == 0:
        return 0.0
    return round((2 * tp) / denom, 4)
""",
    "fcfs_avg_wait": """def fcfs_avg_wait(bursts: list[int]) -> float:
    if not bursts:
        return 0.0
    waits = 0
    elapsed = 0
    for b in bursts:
        waits += elapsed
        elapsed += b
    return waits / len(bursts)
""",
    "half_adder": """def half_adder(bits: list[int]) -> int:
    return bits[0] ^ bits[1]
""",
    "is_domain_allowed": """def is_domain_allowed(email: str, allowed_domains: list[str]) -> bool:
    if "@" not in email:
        return False
    domain = email.rsplit("@", 1)[1].strip().lower()
    for allowed in allowed_domains:
        clean = allowed.strip().lower()
        if domain == clean or domain.endswith("." + clean):
            return True
    return False
""",
    "is_valid_brackets": """def is_valid_brackets(expr: str) -> bool:
    pairs = {")": "(", "]": "[", "}": "{"}
    stack = []
    for ch in expr:
        if ch in "([{":
            stack.append(ch)
        elif ch in pairs:
            if not stack or stack.pop() != pairs[ch]:
                return False
    return len(stack) == 0
""",
    "kinetic_energy": """def kinetic_energy(mass: float, velocity: float) -> float:
    return 0.5 * mass * (velocity ** 2)
""",
    "lerner_index": """def lerner_index(price: float, marginal_cost: float) -> float:
    return (price - marginal_cost) / price if price else 0.0
""",
    "lower_bound_idx": """def lower_bound_idx(nums: list[int], target: int) -> int:
    lo, hi = 0, len(nums)
    while lo < hi:
        mid = (lo + hi) // 2
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid
    return lo
""",
    "matrix_trace": """def matrix_trace(mat: list[list[int]]) -> int:
    return sum(mat[i][i] for i in range(len(mat)))
""",
    "midpoint_elasticity": """def midpoint_elasticity(p1: float, q1: float, p2: float, q2: float) -> float:
    dp = p2 - p1
    dq = q2 - q1
    if dp == 0.0:
        return 0.0
    pct_q = dq / ((q1 + q2) / 2.0)
    pct_p = dp / ((p1 + p2) / 2.0)
    return pct_q / pct_p
""",
    "most_frequent": """def most_frequent(nums: list[int]) -> int:
    counts: dict[int, int] = {}
    for x in nums:
        counts[x] = counts.get(x, 0) + 1
    return min(counts.keys(), key=lambda x: (-counts[x], x))
""",
    "nCr": """import math


def nCr(n: int, k: int) -> int:
    return math.comb(n, k)
""",
    "normalize_name": """def normalize_name(raw: str) -> str:
    return " ".join(w.capitalize() for w in raw.split())
""",
    "paginate_slice": """def paginate_slice(total_items: int, page: int, page_size: int) -> list[int]:
    start = max(0, (page - 1) * page_size)
    end = min(total_items, start + page_size)
    return [start, end]
""",
    "percentile_p95": """import math


def percentile_p95(latencies_ms: list[int]) -> int:
    ordered = sorted(latencies_ms)
    idx = max(0, math.ceil(0.95 * len(ordered)) - 1)
    return ordered[idx]
""",
    "rank_scores": """def rank_scores(scores: list[float]) -> list[float]:
    return sorted(scores, reverse=True)
""",
    "rank_top_student": """def rank_top_student(records: list[tuple[str, float]]) -> str:
    return min(records, key=lambda rec: (-rec[1], rec[0]))[0]
""",
    "relu_vector": """def relu_vector(values: list[float]) -> list[float]:
    return [max(0.0, x) for x in values]
""",
    "ring_buffer_tail": """def ring_buffer_tail(events: list[int], capacity: int) -> list[int]:
    if capacity <= 0:
        return []
    return events[-capacity:]
""",
    "rrf_score": """def rrf_score(ranks: list[int], k: int = 60) -> float:
    return sum(1.0 / (k + r) for r in ranks)
""",
    "sample_mean": """def sample_mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0
""",
    "solve_linear_loss": """def solve_linear_loss(y_true: list[float], y_pred: list[float]) -> float:
    if not y_true:
        return 0.0
    return sum((a - b) ** 2 for a, b in zip(y_true, y_pred, strict=False)) / len(y_true)
""",
    "trapezoid_sum": """def trapezoid_sum(values: list[float], h: float) -> float:
    if len(values) < 2:
        return 0.0
    total = values[0] + values[-1] + 2.0 * sum(values[1:-1])
    return (h / 2.0) * total
""",
    "usable_hosts": """def usable_hosts(prefix: int) -> int:
    return (2 ** (32 - prefix)) - 2
""",
    "estimate_ols_elasticity": """import math


def estimate_ols_elasticity(prices: list[float], quantities: list[float]) -> float:
    ln_p = [math.log(p) for p in prices]
    ln_q = [math.log(q) for q in quantities]
    mean_p = sum(ln_p) / len(ln_p)
    mean_q = sum(ln_q) / len(ln_q)
    num = sum((p - mean_p) * (q - mean_q) for p, q in zip(ln_p, ln_q, strict=False))
    den = sum((p - mean_p) ** 2 for p in ln_p)
    if den == 0.0:
        return 0.0
    return round(num / den, 3)
""",
}


def _extract_fn_name(starter_code: str) -> str:
    for line in (starter_code or "").splitlines():
        stripped = line.strip()
        if stripped.startswith("def ") and "(" in stripped:
            return stripped[4 : stripped.index("(")].strip()
    return "solution"


async def _normalize_logos_and_legacy_partner(
    session: AsyncSession, *, use_s3: bool = False
) -> None:
    """Clean up 18th legacy partner (VNU-UET) & normalize all partner logos/signatures."""
    logo_prefix = "/coursera-assets/public/logos/" if use_s3 else "/images/partners/"
    sig_prefix = (
        "/coursera-assets/public/signatures/" if use_s3 else "/images/signatures/"
    )
    vnu_logo = partner_logo_url("vnu-uet", use_s3=use_s3)
    vnu_sig = signature_url("vnu-uet", use_s3=use_s3)
    default_sig = signature_url("default", use_s3=use_s3)
    ptit_inst_sig = signature_url("instructor-ptit", use_s3=use_s3)

    await session.execute(
        text(
            """
            UPDATE partners SET
                name = 'Trường Đại học Công nghệ - ĐHQGHN (VNU-UET)',
                description = 'Chương trình đào tạo Công nghệ Thông tin, Trí tuệ Nhân tạo, Kỹ thuật Máy tính và Điện tử Viễn thông chuẩn nghiên cứu thuộc Đại học Quốc gia Hà Nội.',
                website_url = 'https://uet.vnu.edu.vn',
                logo_url = :vnu_logo,
                signature_image_url = :vnu_sig,
                signer_name = 'GS. TS. Chử Đức Trình',
                signer_title = 'Hiệu trưởng Trường Đại học Công nghệ - ĐHQGHN',
                allowed_domains = ARRAY['uet.vnu.edu.vn', 'vnu.edu.vn']
            WHERE id = 'partner-01a238bb56f971cf9413680724a1b618' OR slug LIKE 'tech-uni-%'
            """
        ),
        {"vnu_logo": vnu_logo, "vnu_sig": vnu_sig},
    )
    await session.execute(
        text(
            """
            UPDATE organizations SET
                name = 'Trường Đại học Công nghệ - ĐHQGHN (VNU-UET)',
                avatar_url = :vnu_logo
            WHERE slug LIKE 'tech-uni-%'
            """
        ),
        {"vnu_logo": vnu_logo},
    )
    await session.execute(
        text(
            """
            UPDATE partners SET
                logo_url = :logo_prefix || CASE
                    WHEN slug = 'neu-business-school' THEN 'neu'
                    ELSE slug
                END || '.png',
                signature_image_url = :sig_prefix || CASE
                    WHEN slug = 'neu-business-school' THEN 'neu'
                    ELSE slug
                END || '-signature.png'
            WHERE slug NOT LIKE 'tech-uni-%' AND id != 'partner_community'
            """
        ),
        {"logo_prefix": logo_prefix, "sig_prefix": sig_prefix},
    )
    await session.execute(
        text(
            """
            UPDATE partners SET
                name = CASE
                    WHEN name = 'Coursera Project Network' OR name = '' THEN 'LMS AI Platform'
                    ELSE name
                END,
                slug = CASE
                    WHEN slug = 'coursera-project-network' OR slug = '' THEN 'lms-ai-platform'
                    ELSE slug
                END,
                logo_url = CASE
                    WHEN logo_url LIKE '%coursera-project-network%' OR logo_url = '' OR logo_url IS NULL
                        THEN :logo_prefix || 'lms-ai-platform.png'
                    ELSE logo_url
                END,
                signature_image_url = CASE
                    WHEN signature_image_url LIKE '%coursera-project-network%'
                        OR signature_image_url = '' OR signature_image_url IS NULL
                        THEN :default_sig
                    ELSE signature_image_url
                END
            WHERE id = 'partner_community'
            """
        ),
        {"logo_prefix": logo_prefix, "default_sig": default_sig},
    )
    await session.execute(
        text(
            """
            UPDATE organizations SET
                name = CASE
                    WHEN id = 'partner_community' AND name = 'Coursera Project Network'
                        THEN 'LMS AI Platform'
                    ELSE name
                END,
                slug = CASE
                    WHEN id = 'partner_community' AND slug = 'coursera-project-network'
                        THEN 'lms-ai-platform'
                    ELSE slug
                END,
                avatar_url = :logo_prefix || CASE
                    WHEN slug = 'neu-business-school' THEN 'neu'
                    WHEN slug LIKE 'tech-uni-%' THEN 'vnu-uet'
                    WHEN slug IN ('coursera-project-network', 'lms-ai-platform')
                        THEN 'lms-ai-platform'
                    ELSE slug
                END || '.png'
            WHERE slug != 'system-internal'
            """
        ),
        {"logo_prefix": logo_prefix},
    )
    await session.execute(
        text(
            """
            UPDATE courses c SET
                partner_name = CASE
                    WHEN c.partner_name = 'Coursera Project Network' THEN p.name
                    ELSE c.partner_name
                END,
                partner_logo_url = p.logo_url
            FROM partners p
            WHERE c.issuer_partner_id = p.id
            """
        )
    )
    await session.execute(
        text(
            """
            UPDATE courses SET
                partner_name = CASE
                    WHEN partner_name = 'Coursera Project Network' THEN 'LMS AI Platform'
                    ELSE partner_name
                END,
                partner_logo_url = CASE
                    WHEN partner_logo_url LIKE '%Meta%' THEN :logo_prefix || 'meta.png'
                    WHEN partner_logo_url LIKE '%Stanford%' THEN :logo_prefix || 'stanford-online.png'
                    WHEN partner_logo_url LIKE '%Kinh_te_Quoc_dan%' OR partner_logo_url LIKE '%/neu.%'
                        THEN :logo_prefix || 'neu.png'
                    WHEN partner_logo_url LIKE '%Google_Cloud%' THEN :logo_prefix || 'google-cloud.png'
                    WHEN partner_logo_url LIKE '%deeplearning-ai%' THEN :logo_prefix || 'deeplearning-ai.png'
                    WHEN partner_logo_url LIKE '%coursera-project-network%'
                        THEN :logo_prefix || 'lms-ai-platform.png'
                    ELSE COALESCE(NULLIF(partner_logo_url, ''), :logo_prefix || 'lms-ai-platform.png')
                END
            WHERE issuer_partner_id IS NULL
            """
        ),
        {"logo_prefix": logo_prefix},
    )
    await session.execute(
        text(
            """
            UPDATE specializations s SET
                partner_name = CASE
                    WHEN s.partner_name = 'Coursera Project Network' THEN p.name
                    ELSE s.partner_name
                END,
                partner_logo_url = COALESCE(
                    p.logo_url,
                    :logo_prefix || 'lms-ai-platform.png'
                )
            FROM partners p
            WHERE s.issuer_partner_id = p.id
            """
        ),
        {"logo_prefix": logo_prefix},
    )
    await session.execute(
        text(
            """
            UPDATE specializations SET
                partner_name = CASE
                    WHEN partner_name = 'Coursera Project Network' THEN 'LMS AI Platform'
                    ELSE partner_name
                END,
                partner_logo_url = CASE
                    WHEN partner_logo_url LIKE '%coursera-project-network%'
                        OR partner_logo_url = '' OR partner_logo_url IS NULL
                        THEN :logo_prefix || 'lms-ai-platform.png'
                    ELSE partner_logo_url
                END
            WHERE issuer_partner_id IS NULL
               OR partner_name = 'Coursera Project Network'
               OR partner_logo_url LIKE '%coursera-project-network%'
            """
        ),
        {"logo_prefix": logo_prefix},
    )
    await session.execute(
        text(
            """
            UPDATE verified_certificates vc SET
                partner_name = CASE
                    WHEN vc.partner_name = 'Coursera Project Network'
                        THEN COALESCE(p.name, 'LMS AI Platform')
                    ELSE vc.partner_name
                END,
                partner_logo_url = CASE
                    WHEN vc.partner_logo_url LIKE '%coursera-project-network%'
                        THEN COALESCE(p.logo_url, :logo_prefix || 'lms-ai-platform.png')
                    ELSE COALESCE(p.logo_url, vc.partner_logo_url)
                END,
                signature_image_url = COALESCE(p.signature_image_url, :default_sig)
            FROM courses c
            LEFT JOIN partners p ON p.id = c.issuer_partner_id
            WHERE vc.course_id = c.id
            """
        ),
        {"logo_prefix": logo_prefix, "default_sig": default_sig},
    )
    await session.execute(
        text(
            """
            UPDATE verified_certificates SET
                partner_name = CASE
                    WHEN partner_name = 'Coursera Project Network' THEN 'LMS AI Platform'
                    ELSE partner_name
                END,
                partner_logo_url = CASE
                    WHEN partner_logo_url LIKE '%coursera-project-network%'
                        THEN :logo_prefix || 'lms-ai-platform.png'
                    ELSE partner_logo_url
                END,
                signature_image_url = CASE
                    WHEN signature_image_url LIKE '%coursera-project-network%'
                        THEN :default_sig
                    ELSE signature_image_url
                END
            WHERE partner_name = 'Coursera Project Network'
               OR partner_logo_url LIKE '%coursera-project-network%'
               OR signature_image_url LIKE '%coursera-project-network%'
            """
        ),
        {"logo_prefix": logo_prefix, "default_sig": default_sig},
    )
    await session.execute(
        text(
            """
            UPDATE notifications SET
                title = CASE
                    WHEN title = 'Chào mừng bạn đến với Nền tảng Học tập Coursera AI!'
                        THEN 'Chào mừng bạn đến với Nền tảng Học tập LMS AI Platform!'
                    ELSE title
                END,
                actor_avatar_url = CASE
                    WHEN actor_avatar_url LIKE '%DeepLearning%' OR actor_avatar_url LIKE '%deeplearning-ai%'
                        THEN :logo_prefix || 'deeplearning-ai.png'
                    WHEN actor_avatar_url LIKE '%ptit%'
                        THEN :logo_prefix || 'ptit.png'
                    ELSE actor_avatar_url
                END
            """
        ),
        {"logo_prefix": logo_prefix},
    )
    await session.execute(
        text(
            """
            UPDATE users SET
                signature_image_url = CASE
                    WHEN email LIKE '%ptit%' THEN :ptit_inst_sig
                    WHEN role IN ('USER_ROLE_INSTRUCTOR', 'USER_ROLE_ADMIN') THEN :default_sig
                    ELSE signature_image_url
                END
            """
        ),
        {"ptit_inst_sig": ptit_inst_sig, "default_sig": default_sig},
    )


async def _upgrade_lab_submission_solutions(session: AsyncSession) -> None:
    """Replace # TODO stubs in seeded lab_submissions with working Python solutions."""
    lab_items = (
        await session.execute(
            select(LearningItemModel.id, LearningItemModel.starter_code).where(
                LearningItemModel.type == "AUTO_GRADED_LAB"
            )
        )
    ).all()
    solution_by_item_id: dict[str, str] = {}
    for item_id, starter in lab_items:
        fn_name = _extract_fn_name(starter or "")
        sol = LAB_SOLUTIONS_BY_FN_NAME.get(fn_name)
        if sol:
            solution_by_item_id[item_id] = sol

    subs = (await session.execute(select(LabSubmissionModel))).scalars().all()
    updated = 0
    for sub in subs:
        sol = solution_by_item_id.get(sub.item_id)
        if sol and (
            "# TODO" in (sub.source_code or "")
            or "# Viết lời giải" in (sub.source_code or "")
            or "\n    pass" in (sub.source_code or "")
            or "def solve_metrics(" in (sub.source_code or "")
        ):
            sub.source_code = sol
            sub.score_percent = 100.0
            sub.passed = True
            sub.passed_test_cases = sub.total_test_cases
            sub.test_logs = f"[PASS] {sub.total_test_cases}/{sub.total_test_cases} test cases passed"
            updated += 1
    logger.info(
        "[FULL SEED] Updated %d seeded lab_submissions with working solutions", updated
    )


async def _seed_all_remaining_tables(session: AsyncSession) -> None:
    """Ensure all 60/60 domain tables have rich, realistic relational data."""
    learner_rows = (
        await session.execute(
            select(UserModel.id, UserModel.full_name, UserModel.email)
            .where(UserModel.id.like("user_learner_ext_%"))
            .order_by(UserModel.id)
        )
    ).all()
    learner_ids = [r[0] for r in learner_rows]
    ta_rows = (
        await session.execute(
            select(UserModel.id)
            .where(UserModel.id.like("user_ta_%"))
            .order_by(UserModel.id)
        )
    ).all()
    ta_ids = [r[0] for r in ta_rows] or ["user_ta_01"]

    # 1. Course Review Reactions + sync helpful_count (180 rows)
    review_rows = (
        (
            await session.execute(
                select(CourseReviewModel.id).order_by(CourseReviewModel.id).limit(180)
            )
        )
        .scalars()
        .all()
    )
    for idx, rev_id in enumerate(review_rows):
        uid = learner_ids[(idx * 3) % len(learner_ids)]
        await session.merge(
            CourseReviewReactionModel(
                id=f"crr_thesis_{idx + 1:04d}",
                user_id=uid,
                review_id=rev_id,
                created_at=_iso(idx % 20, hour=12),
            )
        )

    # 2. Peer Review Assignments (60 rows, excl. INT13162 target user_ptit_quick_01)
    peer_sub_rows = (
        await session.execute(
            select(
                PeerAssignmentSubmissionModel.id,
                PeerAssignmentSubmissionModel.item_id,
                PeerAssignmentSubmissionModel.user_id,
                PeerAssignmentSubmissionModel.attempt_number,
            )
            .where(PeerAssignmentSubmissionModel.user_id.like("user_learner_ext_%"))
            .order_by(PeerAssignmentSubmissionModel.id)
            .limit(60)
        )
    ).all()
    for idx, (sub_id, item_id, author_uid, att) in enumerate(peer_sub_rows):
        rev_uid = learner_ids[(idx + 17) % len(learner_ids)]
        if rev_uid == author_uid:
            rev_uid = learner_ids[(idx + 19) % len(learner_ids)]
        await session.merge(
            PeerReviewAssignmentModel(
                id=f"pra_thesis_{idx + 1:04d}",
                submission_id=sub_id,
                reviewer_user_id=rev_uid,
                item_id=item_id,
                submission_attempt_number=att or 1,
                status="COMPLETED" if idx % 3 != 0 else "ASSIGNED",
                assigned_at=_iso(idx % 12, hour=9),
                expires_at=ANCHOR_DT + timedelta(days=3),
            )
        )

    # 3. Peer Review Reports (12 rows on seeded peer_reviews, excl. PTIT demo accounts)
    prev_rows = (
        await session.execute(
            select(PeerReviewModel.id, PeerReviewModel.submission_id)
            .where(~PeerReviewModel.item_id.like("course-ptit-int13162-python-ptit%"))
            .order_by(PeerReviewModel.id)
            .limit(12)
        )
    ).all()
    for idx, (prev_id, sub_id) in enumerate(prev_rows):
        reporter_uid = learner_ids[(idx + 90) % len(learner_ids)]
        is_resolved = idx % 2 == 0
        await session.merge(
            PeerReviewReportModel(
                id=f"prr_thesis_{idx + 1:03d}",
                peer_review_id=prev_id,
                submission_id=sub_id,
                reporter_user_id=reporter_uid,
                reason="Nhận xét chấm chéo chưa đối chiếu đúng tiêu chí kiểm thử biên trong Rubric.",
                status="RESOLVED" if is_resolved else "PENDING_STAFF_REVIEW",
                created_at=_iso(idx % 10 + 1, hour=14),
                reviewer_id=ta_ids[idx % len(ta_ids)] if is_resolved else None,
                resolution_notes=(
                    "Trợ giảng đã thẩm định lại minh chứng bài làm và điều chỉnh điểm hợp lệ."
                    if is_resolved
                    else None
                ),
            )
        )

    # 4. Grade Appeals (14 rows total on user_learner_ext_* non-INT13162 submissions)
    appeal_subs = (
        await session.execute(
            select(
                PeerAssignmentSubmissionModel.id, PeerAssignmentSubmissionModel.user_id
            )
            .where(PeerAssignmentSubmissionModel.user_id.like("user_learner_ext_%"))
            .where(
                ~PeerAssignmentSubmissionModel.item_id.like(
                    "course-ptit-int13162-python-ptit%"
                )
            )
            .order_by(PeerAssignmentSubmissionModel.id.desc())
            .limit(14)
        )
    ).all()
    for idx, (sub_id, uid) in enumerate(appeal_subs):
        status = ("APPROVED", "REJECTED", "PENDING")[idx % 3]
        await session.merge(
            GradeAppealModel(
                id=f"appeal_thesis_{idx + 1:03d}",
                user_id=uid,
                submission_id=sub_id,
                appeal_reason="Em đã bổ sung đầy đủ ảnh chụp test case biên và mã nguồn trên GitHub, kính nhờ thầy/cô xem xét chấm phúc khảo.",
                status=status,
                created_at=_iso(idx % 8 + 1, hour=16),
                reviewer_id=ta_ids[idx % len(ta_ids)] if status != "PENDING" else None,
                final_score=95.0 if status == "APPROVED" else None,
                rejection_reason=(
                    "Bài làm thiếu phần giải thích độ phức tạp theo mục 3 Rubric."
                    if status == "REJECTED"
                    else None
                ),
            )
        )

    # 5. Quiz Sessions (24 realistic snapshot sessions)
    matrices = (
        await session.execute(
            select(QuizMatrixModel.item_id, QuizMatrixModel.bank_id)
            .order_by(QuizMatrixModel.item_id)
            .limit(24)
        )
    ).all()
    for idx, (item_id, bank_id) in enumerate(matrices):
        qrows = (
            (
                await session.execute(
                    select(QuestionModel)
                    .where(QuestionModel.bank_id == bank_id)
                    .limit(5)
                )
            )
            .scalars()
            .all()
        )
        snapshot = [
            {
                "question_id": q.id,
                "text": q.text,
                "question_type": q.question_type,
                "topic": q.topic,
                "options": [
                    {
                        "id": o.id,
                        "option_text": o.option_text,
                        "is_correct": o.is_correct,
                        "order_index": o.order_index,
                    }
                    for o in sorted(q.options, key=lambda x: x.order_index)
                ],
            }
            for q in qrows
        ]
        uid = learner_ids[(idx + 40) % len(learner_ids)]
        await session.merge(
            QuizSessionModel(
                id=f"qsess_thesis_{idx + 1:03d}",
                user_id=uid,
                item_id=item_id,
                questions_json=snapshot,
                started_at=_iso(idx % 7, hour=10, minute=0),
                expires_at=_iso(idx % 7, hour=10, minute=15),
                time_limit_minutes=15,
                passing_threshold_percent=80.0,
                submitted_at=_iso(idx % 7, hour=10, minute=11) if idx < 18 else None,
            )
        )

    # 6. User Notification Preferences (95 rows)
    pref_uids = (
        (await session.execute(select(UserModel.id).order_by(UserModel.id).limit(95)))
        .scalars()
        .all()
    )
    for idx, uid in enumerate(pref_uids):
        await session.merge(
            UserNotificationPreferenceModel(
                user_id=uid,
                enable_in_app=True,
                enable_email=(idx % 5 != 0),
                enable_academic_reminders=True,
                enable_community_replies=True,
                enable_announcements=True,
                updated_at=ANCHOR_DT - timedelta(days=idx % 10),
            )
        )

    # 7. User Learning Streaks + Consecutive Daily Records for Quick Demo Learners
    demo_streak_uids = ["user_ptit_quick_01", "user_learner_demo", "user_learner_02"]
    for uid in demo_streak_uids:
        for d_off in range(14):
            await session.merge(
                DailyLearningRecordModel(
                    user_id=uid,
                    study_date=ANCHOR_DATE - timedelta(days=d_off),
                    total_seconds=2400 + (d_off % 4) * 300,
                    is_streak_qualified=True,
                )
            )
        await session.merge(
            UserLearningStreakModel(
                user_id=uid,
                current_streak=14,
                longest_streak=21,
                last_active_date=ANCHOR_DATE,
                total_study_seconds=54000,
                updated_at=_iso(0, hour=2, minute=0),
            )
        )
    for idx, uid in enumerate(learner_ids[:120]):
        streak_len = 3 + (idx % 17)
        await session.merge(
            UserLearningStreakModel(
                user_id=uid,
                current_streak=streak_len,
                longest_streak=streak_len + 4,
                last_active_date=ANCHOR_DATE - timedelta(days=idx % 2),
                total_study_seconds=streak_len * 2100,
                updated_at=_iso(idx % 2, hour=20),
            )
        )

    # 8. LearningItemProgressModel & DailyCourseItemRecordModel (rich per-item telemetry)
    progress_rows = (
        await session.execute(
            select(
                LearningProgressModel.user_id,
                LearningProgressModel.course_id,
                LearningProgressModel.completed_item_ids,
            )
            .where(
                LearningProgressModel.course_id != "course-ptit-int13162-python-ptit"
            )
            .order_by(LearningProgressModel.course_id, LearningProgressModel.user_id)
            .limit(180)
        )
    ).all()
    for idx, (uid, cid, c_items) in enumerate(progress_rows):
        if not c_items:
            continue
        item_id = c_items[0]
        secs = 720 + (idx % 10) * 90
        ts = _iso(idx % 14, hour=19)
        await session.merge(
            LearningItemProgressModel(
                user_id=uid,
                item_id=item_id,
                course_id=cid,
                time_spent_seconds=secs,
                last_studied_at=ts,
                last_position_seconds=640,
                max_watched_seconds=640,
                video_duration_seconds=900,
                position_updated_at=ts,
            )
        )
        await session.merge(
            DailyCourseItemRecordModel(
                user_id=uid,
                course_id=cid,
                study_date=ANCHOR_DATE - timedelta(days=idx % 14),
                item_id=item_id,
                seconds_spent=secs,
                last_studied_at=ts,
            )
        )

    # 9. Low Review Acknowledgements (4 rows on 2-star reviews)
    low_revs = (
        (
            await session.execute(
                select(CourseReviewModel.id)
                .where(CourseReviewModel.rating_stars <= 2)
                .order_by(CourseReviewModel.id)
                .limit(4)
            )
        )
        .scalars()
        .all()
    )
    for idx, rev_id in enumerate(low_revs):
        await session.merge(
            LowReviewAcknowledgementModel(
                review_id=rev_id,
                acknowledged_by="user_admin_01",
                acknowledged_at=_iso(idx + 1, hour=11),
            )
        )

    # 10. Course & Organization Audit Logs (40 + 32 rows)
    course_ids = (
        (
            await session.execute(
                select(LearningProgressModel.course_id).distinct().limit(40)
            )
        )
        .scalars()
        .all()
    )
    for idx, cid in enumerate(course_ids):
        await session.merge(
            CourseAuditLogModel(
                id=f"calog_thesis_{idx + 1:03d}",
                course_id=cid,
                actor_id="user_admin_01" if idx % 2 == 0 else "user_faculty_01",
                target_user_id=ta_ids[idx % len(ta_ids)],
                action="COLLABORATOR_ADDED" if idx % 2 == 0 else "COURSE_PUBLISHED",
                details="Cập nhật phân quyền Trợ giảng và kiểm duyệt học liệu Chuẩn 3 Tuần.",
                created_at=_iso(idx % 20 + 2, hour=9),
            )
        )

    org_ids = (
        (
            await session.execute(
                text(
                    "SELECT id FROM organizations WHERE slug != 'system-internal' ORDER BY id LIMIT 16"
                )
            )
        )
        .scalars()
        .all()
    )
    for idx, oid in enumerate(org_ids):
        for step in (1, 2):
            await session.merge(
                OrganizationAuditLogModel(
                    id=f"oalog_thesis_{idx + 1:02d}_{step}",
                    organization_id=oid,
                    actor_id="user_admin_01",
                    target_user_id=f"user_org_owner_{(idx % 17) + 1:02d}",
                    action="SEAT_ASSIGNED" if step == 1 else "LICENSE_ACTIVATED",
                    details="Kích hoạt Enterprise Seat & đồng bộ logo đối tác chính thức.",
                    created_at=_iso(idx + step, hour=10),
                )
            )

    # 11. Forum Votes (200 rows)
    thread_ids = (
        (
            await session.execute(
                select(ForumThreadORM.id).order_by(ForumThreadORM.id).limit(100)
            )
        )
        .scalars()
        .all()
    )
    for idx, tid in enumerate(thread_ids):
        for vote_slot in (1, 2):
            uid = learner_ids[(idx * 2 + vote_slot * 11) % len(learner_ids)]
            await session.merge(
                ForumVoteORM(
                    id=f"fvote_thesis_{idx + 1:03d}_{vote_slot}",
                    user_id=uid,
                    post_id=tid,
                    created_at=_iso(idx % 15, hour=13),
                )
            )

    # 12. Invitations (16 rows) & Quiz Cooldowns (6 rows)
    for idx in range(16):
        inv_id = f"inv_thesis_{idx + 1:03d}"
        st = ("INVITATION_STATUS_ACCEPTED", "INVITATION_STATUS_PENDING")[idx % 2]
        await session.merge(
            InvitationModel(
                id=inv_id,
                type="ENTERPRISE_SEAT" if idx % 2 == 0 else "COURSE_COLLABORATOR",
                status=st,
                inviter_id="user_admin_01",
                inviter_name="Platform Admin",
                inviter_email="admin@coursera.ai",
                invitee_email=f"b25dccn{300 + idx}@stu.ptit.edu.vn",
                invitee_id=learner_ids[(idx + 120) % len(learner_ids)]
                if st == "INVITATION_STATUS_ACCEPTED"
                else None,
                target_id=org_ids[idx % len(org_ids)] if org_ids else "partner-ptit",
                target_name="Học viện Công nghệ Bưu chính Viễn thông (PTIT)",
                role_id="LEARNER" if idx % 2 == 0 else "TA",
                token_hash=f"hash_inv_thesis_{idx + 1:03d}",
                message="Kính mời tham gia chương trình học tập & trợ giảng chuyên môn năm học 2026.",
                expires_at=_iso(-14, hour=23),
                created_at=_iso(idx + 1, hour=8),
                responded_at=_iso(idx, hour=10)
                if st == "INVITATION_STATUS_ACCEPTED"
                else "",
            )
        )

    for idx, (item_id, _) in enumerate(matrices[:6]):
        uid = learner_ids[(175 + idx) % len(learner_ids)]
        await session.merge(
            QuizCooldownModel(
                id=f"{uid}:{item_id}",
                user_id=uid,
                item_id=item_id,
                failed_attempts_count=1,
                last_attempt_at=_iso(1, hour=20),
                cooldown_until=None,
            )
        )

    # 13. Extra System Announcements (ensure >= 5 rich rows)
    extra_anns = [
        (
            "ann_ptit_python_lab_2026",
            "Cập nhật Hệ thống Python Sandbox Chấm điểm Tự động",
            "Toàn bộ bài thực hành lập trình Python across 151 khóa học đã hỗ trợ kiểm thử AST an toàn và test case biên tức thì.",
            "/courses",
        ),
        (
            "ann_partner_logos_2026",
            "Chuẩn hóa Bộ Nhận diện Chính thức 18 Đối tác & Chữ ký Xác thực",
            "Chứng chỉ Verified Certificate nay hiển thị đầy đủ logo tổ chức giáo dục/công nghệ và chữ ký lãnh đạo học thuật trên cả Web Verify và PDF.",
            "/partners",
        ),
    ]
    for idx, (aid, title, content, action_url) in enumerate(extra_anns):
        await session.merge(
            SystemAnnouncementModel(
                id=aid,
                title=title,
                content=content,
                action_url=action_url,
                status="SENT",
                starts_at=ANCHOR_DT - timedelta(days=idx + 1),
                created_by="user_admin_01",
                sent_at=ANCHOR_DT - timedelta(days=idx + 1),
                recipient_count=260,
            )
        )

    # 14. LearningItemRevisionModel (12 rows across workflow states for PR #143 table)
    rev_items = (
        await session.execute(
            select(
                CourseModel.id,
                LessonModel.id,
                LearningItemModel.id,
                LearningItemModel.title,
                LearningItemModel.estimated_minutes,
                CourseModel.organization_id,
                CourseModel.owner_id,
            )
            .join(WeekModuleModel, WeekModuleModel.course_id == CourseModel.id)
            .join(LessonModel, LessonModel.week_module_id == WeekModuleModel.id)
            .join(LearningItemModel, LearningItemModel.lesson_id == LessonModel.id)
            .where(LearningItemModel.type == "READING")
            .order_by(LearningItemModel.id)
            .limit(12)
        )
    ).all()
    rev_statuses = (
        LearningItemRevisionStatus.PENDING_REVIEW,
        LearningItemRevisionStatus.APPROVED,
        LearningItemRevisionStatus.REJECTED,
    )
    for idx, (cid, lid, iid, title, est_mins, org_id, owner_id) in enumerate(rev_items):
        st = rev_statuses[idx % len(rev_statuses)]
        await session.merge(
            LearningItemRevisionModel(
                id=f"lirev_thesis_{idx + 1:03d}",
                course_id=cid,
                lesson_id=lid,
                item_id=iid,
                organization_id=org_id or "partner_community",
                status=st,
                proposed_payload_json={
                    "title": title,
                    "estimated_minutes": est_mins + 5,
                    "summary": "Cập nhật bổ sung ví dụ thực nghiệm và kiểm thử điều kiện biên.",
                },
                previous_snapshot_json={
                    "title": title,
                    "estimated_minutes": est_mins,
                },
                submitted_by=owner_id or "user_faculty_01",
                submitted_at=_iso(idx + 2, hour=10),
                reviewed_by=(
                    "user_admin_01"
                    if st != LearningItemRevisionStatus.PENDING_REVIEW
                    else None
                ),
                reviewed_at=(
                    _iso(idx + 1, hour=15)
                    if st != LearningItemRevisionStatus.PENDING_REVIEW
                    else ""
                ),
                rejection_reason=(
                    "Cần bổ sung trích dẫn nguồn tài liệu chuẩn trước khi phát hành bản cập nhật."
                    if st == LearningItemRevisionStatus.REJECTED
                    else ""
                ),
            )
        )


async def _prepare_demo_courses_and_int13162_verified_completion(
    session: AsyncSession, *, use_s3: bool = False
) -> None:
    """Ensure quick-login accounts have paid access, showcase unlocks, & INT13162 completion + CERT-126706CB68."""
    ptit_user = await session.get(UserModel, "user_ptit_quick_01")
    if ptit_user is not None:
        ptit_user.enterprise_seat_key = "ENT-PTIT-FRESHMAN-2026"
        ptit_user.seat_assigned_at = "2026-10-15T08:00:00Z"

    for sub_id, uid in (
        ("sub_ptit_quick_01", "user_ptit_quick_01"),
        ("sub_learner_demo_01", "user_learner_demo"),
    ):
        await session.merge(
            UserSubscriptionModel(
                id=sub_id,
                user_id=uid,
                plan_type="YEARLY",
                status="ACTIVE",
                starts_at="2026-09-01T00:00:00Z",
                expires_at="2027-12-31T23:59:59Z",
                created_at="2026-09-01T00:00:00Z",
            )
        )

    # Pre-unlock Week 1 on 3 showcase courses so Week 2 Python Labs open immediately
    showcase_cids = (
        "course-ptit-int1306-ctdl-giai-thuat",
        "course-anthropic-mcp-servers-ts-py",
        "course-gcp-vertex-ai-mlops",
    )
    for uid in ("user_ptit_quick_01", "user_learner_demo"):
        for cid in showcase_cids:
            w1_items = [
                f"{cid}-v1",
                f"{cid}-r1",
                f"{cid}-pq1",
                f"{cid}-r2",
                f"{cid}-gq1",
            ]
            pid = f"{uid}:{cid}"
            existing_prog = await session.get(LearningProgressModel, pid)
            if existing_prog is None or existing_prog.overall_progress_percent < 50.0:
                await session.merge(
                    LearningProgressModel(
                        id=pid,
                        user_id=uid,
                        course_id=cid,
                        overall_progress_percent=50.0,
                        completed_item_ids=w1_items,
                        enrolled_at=_iso(7, hour=9),
                        last_accessed_at=_iso(0, hour=1),
                        last_accessed_item_id=w1_items[-1],
                    )
                )
            await session.merge(
                HonorCodeModel(
                    id=f"{uid}:{cid}-gq1",
                    user_id=uid,
                    item_id=f"{cid}-gq1",
                    is_agreed=True,
                    agreed_at=_iso(6, hour=10),
                )
            )
            await session.merge(
                QuizSubmissionModel(
                    id=f"qsub_unlock_{uid}_{cid}"[:64],
                    user_id=uid,
                    item_id=f"{cid}-gq1",
                    selected_option_indexes=[0] * 10,
                    score_percent=90.0,
                    passed=True,
                    attempt_number=1,
                    created_at=_iso(6, hour=11),
                )
            )

    # Classmate SUBMITTED peer submissions on INT13162
    target_cid = "course-ptit-int13162-python-ptit"
    pool_authors = (
        (
            "psub_int13162_pool_01",
            "user_learner_ext_011",
            "https://github.com/ptit-lms/int13162-b25-student-11",
            "Báo cáo Đồ án INT13162 (Phần 1): Xây dựng bộ xử lý dữ liệu CSV & List/Dict Comprehension xử lý 10.000 bản ghi điểm sinh viên PTIT kèm unit test pytest đạt chuẩn.",
        ),
        (
            "psub_int13162_pool_02",
            "user_learner_ext_012",
            "https://github.com/ptit-lms/int13162-b25-student-12",
            "Báo cáo Đồ án INT13162 (Phần 2): Đóng gói lớp đối tượng StudentRecord dùng @dataclass, __str__, Lambda sorting và kiểm tra đầy đủ các trường hợp biên đầu vào rỗng.",
        ),
        (
            "psub_int13162_pool_03",
            "user_learner_ext_013",
            "https://github.com/ptit-lms/int13162-b25-student-13",
            "Báo cáo Đồ án INT13162 (Phần 3): Triển khai pipeline thống kê điểm thi theo học phần bằng Python chuẩn PEP8, đánh giá độ phức tạp O(N log N) và kiểm thử biên tự động.",
        ),
    )
    resolved_pool_ids: list[str] = []
    for sub_id, uid, url, txt in pool_authors:
        existing_pool_id = (
            await session.execute(
                select(PeerAssignmentSubmissionModel.id).where(
                    PeerAssignmentSubmissionModel.user_id == uid,
                    PeerAssignmentSubmissionModel.item_id == f"{target_cid}-peer1",
                )
            )
        ).scalar_one_or_none()
        target_pool_id = existing_pool_id or sub_id
        resolved_pool_ids.append(target_pool_id)
        await session.merge(
            PeerAssignmentSubmissionModel(
                id=target_pool_id,
                user_id=uid,
                item_id=f"{target_cid}-peer1",
                submission_url=url,
                text_content=txt,
                created_at=_iso(2, hour=14),
                attempt_number=1,
                status="SUBMITTED",
                review_duty_status="PENDING",
            )
        )

    # Idempotently preserve 100% completion + CERT-126706CB68 for n22dccn158 on INT13162
    ptit_uid = "user_ptit_quick_01"
    all_int13162_items = [
        f"{target_cid}-v1",
        f"{target_cid}-r1",
        f"{target_cid}-pq1",
        f"{target_cid}-r2",
        f"{target_cid}-gq1",
        f"{target_cid}-v2",
        f"{target_cid}-lab1",
        f"{target_cid}-gq2",
        f"{target_cid}-r3",
        f"{target_cid}-peer1",
    ]
    await session.merge(
        LearningProgressModel(
            id=f"{ptit_uid}:{target_cid}",
            user_id=ptit_uid,
            course_id=target_cid,
            overall_progress_percent=100.0,
            completed_item_ids=all_int13162_items,
            enrolled_at="2026-12-09T07:00:00Z",
            last_accessed_at="2026-12-09T07:37:31Z",
            last_accessed_item_id=all_int13162_items[-1],
            completed_at="2026-12-09T07:37:31.135964+00:00",
        )
    )
    for q_suffix, score in (("pq1", 90.0), ("gq1", 90.0), ("gq2", 100.0)):
        item_q = f"{target_cid}-{q_suffix}"
        await session.merge(
            HonorCodeModel(
                id=f"{ptit_uid}:{item_q}",
                user_id=ptit_uid,
                item_id=item_q,
                is_agreed=True,
                agreed_at="2026-12-09T07:10:00Z",
            )
        )
        await session.merge(
            QuizSubmissionModel(
                id=f"qsub_ptit_{q_suffix}",
                user_id=ptit_uid,
                item_id=item_q,
                selected_option_indexes=[0] * 10,
                score_percent=score,
                passed=True,
                attempt_number=1,
                created_at="2026-12-09T07:25:00Z",
            )
        )
    await session.merge(
        LabSubmissionModel(
            id="lsub_ptit_int13162_lab1",
            user_id=ptit_uid,
            item_id=f"{target_cid}-lab1",
            source_code=LAB_SOLUTIONS_BY_FN_NAME["even_squares"],
            language="python",
            score_percent=100.0,
            passed=True,
            total_test_cases=3,
            passed_test_cases=3,
            test_logs="[PASS] 3/3 test cases passed",
            created_at="2026-12-09T07:33:00Z",
        )
    )
    existing_ptit_peer_id = (
        await session.execute(
            select(PeerAssignmentSubmissionModel.id).where(
                PeerAssignmentSubmissionModel.user_id == ptit_uid,
                PeerAssignmentSubmissionModel.item_id == f"{target_cid}-peer1",
            )
        )
    ).scalar_one_or_none()
    await session.merge(
        PeerAssignmentSubmissionModel(
            id=existing_ptit_peer_id or "psub_ptit_int13162_01",
            user_id=ptit_uid,
            item_id=f"{target_cid}-peer1",
            submission_url="https://github.com/ptit-lms/int13162-python-data-pipeline",
            text_content="Báo cáo Đồ án Cuối khóa INT13162: Thiết kế pipeline xử lý dữ liệu Python với List/Dict Comprehension, xử lý ngoại lệ JSON/CSV và kiểm thử tự động 3/3 test cases.",
            created_at="2026-12-09T07:34:00Z",
            final_score=96.0,
            graded_by_staff=True,
            graded_by_user_id="user_faculty_01",
            grader_role="INSTRUCTOR",
            grade_source="INSTRUCTOR",
            staff_feedback="Hoàn thiện tốt đầy đủ 3 tiêu chí Rubric: nền tảng lý thuyết chính xác, mã nguồn sạch và kiểm thử biên đầy đủ.",
            rubric_scores_json={
                "items": [
                    {"criteria_id": "c1", "score_given": 38, "max_score": 40},
                    {"criteria_id": "c2", "score_given": 29, "max_score": 30},
                    {"criteria_id": "c3", "score_given": 29, "max_score": 30},
                ]
            },
            published_at="2026-12-09T07:36:30Z",
            status="PUBLISHED",
            review_duty_status="COMPLETED",
        )
    )
    for r_idx, pool_sub_id in enumerate(resolved_pool_ids, start=1):
        existing_review_id = (
            await session.execute(
                select(PeerReviewModel.id).where(
                    PeerReviewModel.submission_id == pool_sub_id,
                    PeerReviewModel.reviewer_user_id == ptit_uid,
                    PeerReviewModel.submission_attempt_number == 1,
                )
            )
        ).scalar_one_or_none()
        await session.merge(
            PeerReviewModel(
                id=existing_review_id or f"prev_ptit_int13162_{r_idx:02d}",
                submission_id=pool_sub_id,
                reviewer_user_id=ptit_uid,
                item_id=f"{target_cid}-peer1",
                rubric_criteria_json={"items": []},
                total_score=94.0,
                is_outlier=False,
                created_at="2026-12-09T07:35:30Z",
                submission_attempt_number=1,
            )
        )
    existing_ptit_cert = (
        await session.execute(
            select(CertificateModel).where(
                CertificateModel.user_id == ptit_uid,
                CertificateModel.course_id == target_cid,
            )
        )
    ).scalar_one_or_none()
    cert_code = (
        existing_ptit_cert.certificate_id
        if existing_ptit_cert is not None
        else "CERT-126706CB68"
    )
    await session.merge(
        CertificateModel(
            certificate_id=cert_code,
            user_id=ptit_uid,
            course_id=target_cid,
            learner_name="NGUYEN THANH PHONG",
            course_title="[INT13162] Ngôn ngữ Lập trình Python & Xử lý Dữ liệu",
            partner_name="Học viện Công nghệ Bưu chính Viễn thông (PTIT)",
            partner_logo_url=partner_logo_url("ptit", use_s3=use_s3),
            issue_date="09/12/2026",
            verification_url=f"/verify/{cert_code}",
            qr_code_url=f"https://api.qrserver.com/v1/create-qr-code/?size=150x150&data={cert_code}",
            open_badges_json_ld={
                "@context": "https://w3id.org/openbadges/v2",
                "type": "BadgeClass",
                "name": "[INT13162] Ngôn ngữ Lập trình Python & Xử lý Dữ liệu Verified Certificate",
                "issuer": "Học viện Công nghệ Bưu chính Viễn thông (PTIT)",
            },
            signer_name="PGS. TS. Đặng Hoài Bắc",
            signer_title="Giám đốc Học viện Công nghệ Bưu chính Viễn thông",
            signature_image_url=signature_url("ptit", use_s3=use_s3),
        )
    )


async def seed_full_platform_features(
    session: AsyncSession, *, use_s3: bool = False
) -> None:
    """Populate 100% of platform tables (61/61), normalize logos/signatures, and preserve INT13162."""
    logger.info(
        "[FULL SEED] Normalizing official PNG logos/signatures & 61/61 tables..."
    )
    await _normalize_logos_and_legacy_partner(session, use_s3=use_s3)
    await session.flush()
    await _upgrade_lab_submission_solutions(session)
    await session.flush()
    await _seed_all_remaining_tables(session)
    await session.flush()
    await _prepare_demo_courses_and_int13162_verified_completion(session, use_s3=use_s3)
    await session.flush()

    # Keep helpful_count accurate
    await session.execute(
        text(
            """
            UPDATE course_reviews cr SET helpful_count = GREATEST(
                cr.helpful_count,
                (SELECT COUNT(*) FROM course_review_reactions crr WHERE crr.review_id = cr.id)
            )
            """
        )
    )
    zero_check = (
        await session.execute(
            text(
                """
                SELECT COUNT(*) FROM (
                    SELECT table_name,
                           (xpath('/row/cnt/text()', xml_table))[1]::text::int AS row_count
                    FROM (
                        SELECT table_name,
                               query_to_xml('SELECT count(*) AS cnt FROM ' || quote_ident(table_name), false, true, '') AS xml_table
                        FROM information_schema.tables
                        WHERE table_schema = 'public' AND table_name != 'alembic_version'
                    ) t
                ) counts WHERE row_count = 0
                """
            )
        )
    ).scalar()
    logger.info(
        "[FULL SEED] Completed 61-table coverage check (zero-row tables remaining: %s).",
        zero_check,
    )
