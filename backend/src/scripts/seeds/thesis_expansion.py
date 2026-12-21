"""Full-scale thesis-defense database expansion seeder (144+ courses, 265+ users, ~760M VND).

Run via: `uv run python -m src.seed --full`
"""

import json
import logging
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.assessment.infrastructure.models import (
    HonorCodeModel,
    LabSubmissionModel,
    PeerAssignmentSubmissionModel,
    PeerReviewModel,
    QuizSubmissionModel,
)
from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.infrastructure.models import (
    CategoryModel,
    CourseAnnouncementModel,
    CourseCollaboratorModel,
    CourseModel,
    CourseReviewModel,
    SpecializationModel,
)
from src.modules.certificate.infrastructure.models import (
    CertificateModel,
    FinancialAidModel,
)
from src.modules.forum.infrastructure.models import ForumReplyORM, ForumThreadORM
from src.modules.identity.application import hash_password
from src.modules.identity.domain import (
    INTERNAL_SYSTEM_ORG_ID,
    INTERNAL_SYSTEM_ORG_NAME,
    INTERNAL_SYSTEM_ORG_SLUG,
    UserRole,
)
from src.modules.identity.infrastructure.models import (
    EnterpriseLicenseModel,
    InstructorApplicationModel,
    OrganizationMemberModel,
    OrganizationModel,
    UserModel,
)
from src.modules.learning.infrastructure.models import (
    DailyLearningRecordModel,
    LearningProgressModel,
    PersonalNoteModel,
    WeeklyDeadlineModel,
)
from src.modules.notification.infrastructure.models import (
    EmailOutboxModel,
    NotificationModel,
    SystemAnnouncementModel,
)
from src.modules.partner.infrastructure.models import PartnerModel
from src.modules.payment.infrastructure.models import (
    CoursePurchaseModel,
    PaymentOrderModel,
    PaymentTransactionModel,
    UserSubscriptionModel,
)
from src.scripts.seeds.s3_assets import partner_logo_url, signature_url
from src.scripts.seeds.thesis_catalog_specs import (
    CATEGORIES_SPEC,
    COURSES_SPEC,
    PARTNERS_SPEC,
    SPECIALIZATIONS_SPEC,
    CourseSpec,
)
from src.scripts.seeds.thesis_content_builder import build_or_upgrade_course_content
from src.scripts.seeds.thesis_full_features import seed_full_platform_features

logger = logging.getLogger(__name__)

# Reference anchor matching local timeline (2026-12-09)
ANCHOR_DT = datetime(2026, 12, 9, 2, 0, 0, tzinfo=UTC)
ANCHOR_DATE = date(2026, 12, 9)


def _iso_days_ago(days: int, hour: int = 10, minute: int = 15) -> str:
    dt = (ANCHOR_DT - timedelta(days=days)).replace(
        hour=hour % 24, minute=minute % 60, second=0, microsecond=0
    )
    return dt.isoformat().replace("+00:00", "Z")


async def _upsert_categories(
    session: AsyncSession,
) -> tuple[dict[str, str], dict[str, str]]:
    existing_rows = (await session.execute(select(CategoryModel))).scalars().all()
    by_slug = {row.slug: row for row in existing_rows}

    subject_ids: dict[str, str] = {}
    level_ids: dict[str, str] = {}
    for spec in CATEGORIES_SPEC:
        existing = by_slug.get(spec.slug)
        cat_id = existing.id if existing else spec.id
        await session.merge(
            CategoryModel(
                id=cat_id,
                name=spec.name,
                slug=spec.slug,
                type=spec.type,
                created_at=existing.created_at if existing else "2026-09-01T00:00:00Z",
            )
        )
        if spec.type == "SUBJECT":
            subject_ids[spec.slug] = cat_id
        else:
            level_ids[spec.slug] = cat_id

    await session.flush()
    return subject_ids, level_ids


async def _upsert_partners_and_orgs(
    session: AsyncSession,
    *,
    use_s3: bool = False,
) -> tuple[dict[str, str], dict[str, str], dict[str, str]]:
    existing_partners = (await session.execute(select(PartnerModel))).scalars().all()
    partner_by_slug = {p.slug: p for p in existing_partners}

    existing_orgs = (await session.execute(select(OrganizationModel))).scalars().all()
    org_by_slug = {o.slug: o for o in existing_orgs}

    community_logo = partner_logo_url(INTERNAL_SYSTEM_ORG_SLUG, use_s3=use_s3)
    partner_id_by_slug: dict[str, str] = {
        INTERNAL_SYSTEM_ORG_SLUG: INTERNAL_SYSTEM_ORG_ID,
        "coursera-project-network": INTERNAL_SYSTEM_ORG_ID,
    }
    org_id_by_slug: dict[str, str] = {
        "coursera-project-network": INTERNAL_SYSTEM_ORG_ID,
        INTERNAL_SYSTEM_ORG_SLUG: INTERNAL_SYSTEM_ORG_ID,
    }
    partner_logo_by_slug: dict[str, str] = {
        "coursera-project-network": community_logo,
        INTERNAL_SYSTEM_ORG_SLUG: community_logo,
    }

    await session.merge(
        OrganizationModel(
            id=INTERNAL_SYSTEM_ORG_ID,
            name=INTERNAL_SYSTEM_ORG_NAME,
            slug=INTERNAL_SYSTEM_ORG_SLUG,
            avatar_url=community_logo,
            created_at="2026-07-20T00:00:00Z",
        )
    )

    for pspec in PARTNERS_SPEC:
        ep = partner_by_slug.get(pspec.slug)
        pid = ep.id if ep else pspec.id
        resolved_logo = partner_logo_url(pspec.slug, use_s3=use_s3)
        resolved_sig = signature_url(pspec.slug, use_s3=use_s3)
        await session.merge(
            PartnerModel(
                id=pid,
                name=pspec.name,
                slug=pspec.slug,
                description=pspec.description,
                logo_url=resolved_logo,
                banner_url=pspec.banner_url,
                website_url=pspec.website_url,
                allowed_domains=list(pspec.allowed_domains),
                signature_image_url=resolved_sig,
                signer_name=pspec.signer_name,
                signer_title=pspec.signer_title,
                public_key_pem=(
                    ep.public_key_pem
                    if ep and ep.public_key_pem
                    else f"-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA{pspec.slug}2026\n-----END PUBLIC KEY-----"
                ),
                created_at=ep.created_at if ep else "2026-09-01T00:00:00Z",
                updated_at="2026-12-08T00:00:00Z",
                historical_public_keys=ep.historical_public_keys if ep else [],
            )
        )
        eo = org_by_slug.get(pspec.slug)
        oid = eo.id if eo else pid
        await session.merge(
            OrganizationModel(
                id=oid,
                name=pspec.name,
                slug=pspec.slug,
                avatar_url=resolved_logo,
                created_at=eo.created_at if eo else "2026-09-01T00:00:00Z",
            )
        )
        partner_id_by_slug[pspec.slug] = pid
        org_id_by_slug[pspec.slug] = oid
        partner_logo_by_slug[pspec.slug] = resolved_logo

    await session.flush()
    return partner_id_by_slug, org_id_by_slug, partner_logo_by_slug


async def _upsert_licenses(
    session: AsyncSession, org_id_by_slug: dict[str, str]
) -> list[str]:
    licenses = [
        (
            "ENT-PTIT-FRESHMAN-2026",
            "Học viện Công nghệ Bưu chính Viễn thông (PTIT) - Khóa Chính quy",
            "ptit",
            2000,
        ),
        ("ENT-PTIT-ICPC-2026", "PTIT CLB Lập trình ITPTIT & ProPTIT", "ptit", 500),
        ("ENT-HUST-STEM-2026", "Đại học Bách Khoa Hà Nội (HUST)", "hust", 1000),
        (
            "ENT-UNI-HCMUT-2026",
            "Trường Đại học Bách Khoa TP.HCM (HCMUT)",
            "hcmut",
            1000,
        ),
        (
            "ENT-TECH-FPT-2026",
            "FPT Software Enterprise Academy",
            "fpt-software-academy",
            400,
        ),
        ("ENT-VIETTEL-AI-2026", "Viettel AI Research & Engineering", "viettel-ai", 300),
        ("ENT-AWS-CLOUD-2026", "AWS Cloud Builders Vietnam", "aws-training", 400),
        ("ENT-STANFORD-2026", "Stanford Online Enterprise", "stanford-online", 300),
        (
            "ENT-DEMO-2026-X99",
            "DeepLearning.AI Partner Program",
            "deeplearning-ai",
            500,
        ),
        (
            "ENT-ANTHROPIC-MCP-2026",
            "Anthropic MCP Builders Program",
            "anthropic-academy",
            350,
        ),
        ("ENT-CNCF-K8S-2026", "CNCF Cloud Native Vietnam", "cncf", 450),
        ("ENT-NEU-FINTECH-2026", "NEU FinTech & Quant Lab", "neu-business-school", 350),
    ]
    for key, pname, pslug, total in licenses:
        bound_org_id = org_id_by_slug.get(pslug)
        await session.merge(
            EnterpriseLicenseModel(
                key=key,
                partner_name=pname,
                organization_id=bound_org_id,
                total_seats=total,
                used_seats=0,
                is_active=True,
                scope_type="ORG_COURSES" if bound_org_id else "ALL_COURSES",
                allowed_course_ids=[],
            )
        )
    await session.flush()
    return [x[0] for x in licenses]


async def _upsert_users_and_members(
    session: AsyncSession,
    org_id_by_slug: dict[str, str],
    *,
    use_s3: bool = False,
) -> tuple[
    list[tuple[str, str, str]],
    dict[str, str],
    list[str],
]:
    """Create 265+ realistic users (9 quick-login + 17 owners + 36 instructors + 12 TAs + 200 learners).

    Returns (learners_info, instructor_by_partner_slug, ta_ids).
    """
    existing_org_members = {
        (r[0], r[1])
        for r in (
            await session.execute(
                select(
                    OrganizationMemberModel.organization_id,
                    OrganizationMemberModel.user_id,
                )
            )
        ).all()
    }
    pw_hash = hash_password("123456")
    existing_users = (await session.execute(select(UserModel))).scalars().all()
    existing_by_email = {u.email.lower(): u for u in existing_users}

    async def upsert_user(
        uid: str,
        email: str,
        full_name: str,
        role: UserRole,
        title: str = "",
        seat_key: str = "",
    ) -> str:
        ex = existing_by_email.get(email.lower())
        final_id = ex.id if ex else uid
        final_role = role
        if ex and ex.role == UserRole.ADMIN:
            final_role = UserRole.ADMIN
        preserved_avatar = (
            ex.avatar_url
            if (ex and ex.avatar_url and "api.dicebear.com" not in ex.avatar_url)
            else f"https://api.dicebear.com/7.x/avataaars/svg?seed={email}"
        )
        await session.merge(
            UserModel(
                id=final_id,
                email=email,
                full_name=full_name,
                role=final_role,
                avatar_url=preserved_avatar,
                enterprise_seat_key=(
                    ex.enterprise_seat_key
                    if ex and ex.enterprise_seat_key
                    else seat_key
                ),
                seat_assigned_at=(
                    "2026-10-15T08:00:00Z"
                    if seat_key
                    else (ex.seat_assigned_at if ex else None)
                ),
                password_hash=pw_hash,
                signature_image_url=(
                    signature_url("instructor-ptit", use_s3=use_s3)
                    if "ptit" in email
                    else (
                        signature_url("default", use_s3=use_s3)
                        if final_role in (UserRole.INSTRUCTOR, UserRole.ADMIN)
                        else ""
                    )
                ),
                title=title or (ex.title if ex else ""),
                google_id=ex.google_id if ex else None,
            )
        )
        return final_id

    # 1. All 9 Quick-Login accounts from /auth/login
    ptit_quick_id = await upsert_user(
        "user_ptit_quick_01",
        "n22dccn158@student.ptithcm.edu.vn",
        "NGUYEN THANH PHONG",
        UserRole.LEARNER,
        seat_key="",
    )
    gv_quick_id = await upsert_user(
        "user_instructor_quick_01",
        "phongnguyen.30604@gmail.com",
        "Nguyễn Phong",
        UserRole.INSTRUCTOR,
        title="Giảng viên Thực hành Lập trình & Kiến trúc Phần mềm PTIT",
    )
    await upsert_user(
        "user_admin_quick_01",
        "ttxmath1110@gmail.com",
        "Nguyễn Thanh Phong",
        UserRole.ADMIN,
        title="System Super Administrator",
    )
    await upsert_user(
        "user_admin_01",
        "admin@coursera.ai",
        "Platform Admin",
        UserRole.ADMIN,
        title="Platform Super Admin",
    )
    inst_main_id = await upsert_user(
        "user_instructor_01",
        "instructor@coursera.ai",
        "Prof. Andrew Ng",
        UserRole.INSTRUCTOR,
        title="Founder, DeepLearning.AI & Adjunct Professor, Stanford University",
    )
    inst_neu_id = await upsert_user(
        "user_instructor_econ",
        "tuan.tran@neu.edu.vn",
        "PGS. TS. Trần Minh Tuấn",
        UserRole.INSTRUCTOR,
        title="Trưởng Bộ môn Kinh tế lượng, ĐH Kinh tế Quốc dân",
    )
    ta_main_id = await upsert_user(
        "user_ta_01",
        "ta@coursera.ai",
        "ThS. Nguyễn Hoàng Nam",
        UserRole.LEARNER,
        title="Trợ giảng Hệ thống & Giải thuật",
    )
    await upsert_user(
        "user_partner_01",
        "partner@coursera.ai",
        "Stanford Organization Admin",
        UserRole.LEARNER,
        title="Organization Administrator",
    )
    learner_demo_id = await upsert_user(
        "user_learner_demo",
        "learner@coursera.ai",
        "Nguyễn Văn A",
        UserRole.LEARNER,
        seat_key="ENT-DEMO-2026-X99",
    )
    learner2_id = await upsert_user(
        "user_learner_02",
        "learner2@coursera.ai",
        "Trần Thu Hà",
        UserRole.LEARNER,
        seat_key="ENT-UNI-HCMUT-2026",
    )

    # 2. 17 Partner Org Owners + Dedicated Instructors per Partner (22 university/enterprise + 14 freelance)
    faculty_specs = [
        (
            "ptit",
            "TS. Nguyễn Trọng Phúc",
            "gv.phuc.cntt1@ptit.edu.vn",
            "Giảng viên Khoa CNTT 1 - Học viện Công nghệ Bưu chính Viễn thông",
        ),
        (
            "ptit",
            "PGS. TS. Trần Văn Dũng",
            "gv.dung.coban1@ptit.edu.vn",
            "Trưởng Bộ môn Toán - Khoa Cơ bản 1 PTIT",
        ),
        (
            "ptit",
            "TS. Lê Minh Hạnh",
            "gv.hanh.attt@ptit.edu.vn",
            "Giảng viên Khoa An toàn Thông tin PTIT",
        ),
        (
            "mit-ocw",
            "Prof. Erik Demaine",
            "edemaine@mit.edu",
            "Professor of Computer Science, MIT CSAIL",
        ),
        (
            "mit-ocw",
            "Prof. Gilbert Strang",
            "gstrang@mit.edu",
            "Professor of Mathematics, MIT",
        ),
        (
            "harvard-cs50",
            "Prof. David J. Malan",
            "dmalan@harvard.edu",
            "Gordon McKay Professor of the Practice of CS, Harvard",
        ),
        (
            "stanford-online",
            "Prof. Christopher Manning",
            "manning@stanford.edu",
            "Director of Stanford AI Lab (SAIL)",
        ),
        (
            "stanford-online",
            "Andrej Karpathy",
            "akarpathy@stanford.edu",
            "AI Researcher & Founding Member",
        ),
        (
            "deeplearning-ai",
            "Harrison Chase",
            "harrison@deeplearning.ai",
            "Co-Founder & CEO, LangChain",
        ),
        (
            "anthropic-academy",
            "Alex Albert",
            "alex@anthropic.com",
            "Head of Developer Relations, Anthropic",
        ),
        (
            "google-cloud",
            "Dr. Dale Markowitz",
            "dale@cloud.google.com",
            "Staff Applied AI Engineer, Google Cloud",
        ),
        (
            "aws-training",
            "Marc Brooker",
            "mbrooker@amazon.com",
            "VP & Distinguished Engineer, AWS",
        ),
        (
            "cncf",
            "Thomas Graf",
            "tgraf@cncf.io",
            "Co-Creator of Cilium & eBPF Maintainer",
        ),
        (
            "cncf",
            "Kelsey Hightower",
            "kelsey@cncf.io",
            "Distinguished Cloud Native Engineer",
        ),
        (
            "vercel",
            "Lee Robinson",
            "lee@vercel.com",
            "VP of Developer Experience, Vercel",
        ),
        (
            "rust-foundation",
            "Jon Gjengset",
            "jon@rust-lang.org",
            "Author of Rust for Rustaceans & Systems Engineer",
        ),
        (
            "hust",
            "PGS. TS. Nguyễn Linh Giang",
            "giang.nl@hust.edu.vn",
            "Trường CNTT & Truyền thông, ĐH Bách Khoa Hà Nội",
        ),
        (
            "hcmut",
            "TS. Phạm Hoàng Anh",
            "anh.ph@hcmut.edu.vn",
            "Khoa Khoa học & Kỹ thuật Máy tính, ĐH Bách Khoa TP.HCM",
        ),
        (
            "fpt-software-academy",
            "Nguyễn Hữu Long",
            "longnh@fpt.com",
            "Principal Solutions Architect, FPT Software",
        ),
        (
            "viettel-ai",
            "TS. Đỗ Mạnh Cường",
            "cuongdm@viettel.com.vn",
            "Principal AI Scientist, Viettel AI",
        ),
        (
            "meta",
            "Dan Abramov",
            "dabramov@meta.com",
            "React Core Architect, Meta Engineering",
        ),
        (
            "neu-business-school",
            "TS. Vũ Hoàng Lan",
            "lanvh@neu.edu.vn",
            "Giảng viên Tài chính Định lượng, NEU",
        ),
    ]
    instructor_by_partner: dict[str, str] = {
        "deeplearning-ai": inst_main_id,
        "stanford-online": inst_main_id,
        "neu-business-school": inst_neu_id,
    }
    all_instructors: list[str] = [inst_main_id, inst_neu_id, gv_quick_id]

    for idx, (pslug, fname, email, title) in enumerate(faculty_specs, start=1):
        uid = await upsert_user(
            f"user_faculty_{idx:02d}",
            email,
            fname,
            UserRole.INSTRUCTOR,
            title=title,
        )
        all_instructors.append(uid)
        if pslug not in instructor_by_partner or pslug == "ptit":
            instructor_by_partner.setdefault(pslug, uid)
        oid = org_id_by_slug.get(pslug, "partner_community")
        if (oid, uid) not in existing_org_members:
            existing_org_members.add((oid, uid))
            await session.merge(
                OrganizationMemberModel(
                    id=f"mem_fac_{idx:02d}",
                    user_id=uid,
                    organization_id=oid,
                    role_id="INSTRUCTOR",
                    status="ACTIVE",
                    joined_at="2026-09-05T08:00:00Z",
                )
            )

    # Set PTIT primary course owner to TS. Nguyen Trong Phuc & gv_quick_id
    instructor_by_partner["ptit"] = instructor_by_partner["ptit"]

    # Org Owners for each Partner
    for idx, pspec in enumerate(PARTNERS_SPEC, start=1):
        oid = org_id_by_slug[pspec.slug]
        owner_uid = await upsert_user(
            f"user_org_owner_{idx:02d}",
            f"owner.{pspec.slug}@lmsaiplatform.click",
            f"Quản trị viên {pspec.name[:32]}",
            UserRole.LEARNER,
            title=f"Organization Owner - {pspec.name}",
        )
        if (oid, owner_uid) not in existing_org_members:
            existing_org_members.add((oid, owner_uid))
            await session.merge(
                OrganizationMemberModel(
                    id=f"mem_owner_{idx:02d}",
                    user_id=owner_uid,
                    organization_id=oid,
                    role_id="OWNER",
                    status="ACTIVE",
                    joined_at="2026-09-01T08:00:00Z",
                )
            )

    # 14 Freelance Community Instructors with approved InstructorApplications
    freelance_specs = [
        (
            "Đặng Anh Khoa",
            "khoa.dang.rust@gmail.com",
            "Senior Systems & Rust Engineer | Cộng đồng",
        ),
        (
            "Nguyễn Phương Thảo",
            "thao.nguyen.nextjs@gmail.com",
            "Frontend Lead & Design Systems Architect",
        ),
        (
            "Bùi Quang Huy",
            "huy.bui.k8s@gmail.com",
            "Kubernetes & eBPF Platform Engineer",
        ),
        (
            "Lê Bảo Ngọc",
            "ngoc.le.sec@gmail.com",
            "Application Security Researcher (OWASP)",
        ),
        ("Trần Gia Hưng", "hung.tran.mcp@gmail.com", "Staff AI Agent Engineer"),
        (
            "Phạm Thanh Tùng",
            "tung.pham.aws@gmail.com",
            "AWS Certified Solutions Architect Pro",
        ),
        (
            "Vũ Thị Mai Anh",
            "maianh.vu.data@gmail.com",
            "Lead Data Scientist & Time-Series Specialist",
        ),
        (
            "Hoàng Minh Đức",
            "duc.hoang.mobile@gmail.com",
            "Principal Android/Flutter Engineer",
        ),
        (
            "Đỗ Xuân Bách",
            "bach.do.qa@gmail.com",
            "Staff SDET & Playwright Automation Lead",
        ),
        (
            "Ngô Thùy Linh",
            "linh.ngo.pm@gmail.com",
            "AI Product Manager & Discovery Coach",
        ),
        (
            "Trịnh Quốc Khánh",
            "khanh.trinh.cpp@gmail.com",
            "ICPC World Finalist & C++ Mentor",
        ),
        (
            "Phan Hải Đăng",
            "dang.phan.go@gmail.com",
            "Principal Go & ConnectRPC Engineer",
        ),
        (
            "Lý Hoàng Sơn",
            "son.ly.db@gmail.com",
            "Database Performance & PostgreSQL Consultant",
        ),
        (
            "Tạ Ngọc Diệp",
            "diep.ta.fin@gmail.com",
            "Quantitative Analyst & Risk Modeler",
        ),
    ]
    for idx, (fname, email, title) in enumerate(freelance_specs, start=1):
        uid = await upsert_user(
            f"user_freelance_{idx:02d}",
            email,
            fname,
            UserRole.INSTRUCTOR,
            title=title,
        )
        all_instructors.append(uid)
        await session.merge(
            InstructorApplicationModel(
                id=f"inst_app_seed_{idx:02d}",
                user_id=uid,
                title=title,
                bio=f"{fname} — {title} với hơn 6 năm kinh nghiệm thực chiến và đào tạo hàng nghìn học viên.",
                linkedin_url=f"https://www.linkedin.com/in/{email.split('@')[0]}",
                cv_url=f"https://lmsaiplatform.click/cv/{uid}.pdf",
                demo_video_url="https://www.youtube.com/watch?v=rfscVS0vtbw",
                status="APPROVED",
                created_at="2026-09-10T08:00:00Z",
                reviewed_at="2026-09-11T09:00:00Z",
            )
        )
    instructor_by_partner[INTERNAL_SYSTEM_ORG_SLUG] = gv_quick_id
    instructor_by_partner["coursera-project-network"] = gv_quick_id

    # 11 additional Teaching Assistants (total 12 with ta@coursera.ai)
    ta_ids: list[str] = [ta_main_id]
    ta_names = [
        ("Nguyễn Minh Đức (ITPTIT)", "ta.duc.itptit@stu.ptit.edu.vn", "ptit"),
        ("Lê Thu Trang (ProPTIT)", "ta.trang.proptit@stu.ptit.edu.vn", "ptit"),
        ("Phạm Văn Khánh (PTIT D23)", "ta.khanh.d23@stu.ptit.edu.vn", "ptit"),
        ("Trần Hải Yến (PTIT ATTT)", "ta.yen.attt@stu.ptit.edu.vn", "ptit"),
        ("Nguyễn Quốc Việt", "ta.viet.hust@hust.edu.vn", "hust"),
        ("Đỗ Minh Quân", "ta.quan.hcmut@hcmut.edu.vn", "hcmut"),
        ("Lê Bảo Châu", "ta.chau.neu@neu.edu.vn", "neu-business-school"),
        ("Vũ Anh Tuấn", "ta.tuan.fpt@fpt.com", "fpt-software-academy"),
        ("Hoàng Gia Bảo", "ta.bao.cncf@cncf.io", "cncf"),
        ("Trương Ngọc Lan", "ta.lan.dl@deeplearning.ai", "deeplearning-ai"),
        ("Bùi Tiến Dũng", "ta.dung.viettel@viettel.com.vn", "viettel-ai"),
    ]
    for idx, (tname, temail, pslug) in enumerate(ta_names, start=1):
        tid = await upsert_user(
            f"user_ta_extra_{idx:02d}",
            temail,
            tname,
            UserRole.LEARNER,
            title="Trợ giảng (Teaching Assistant)",
        )
        ta_ids.append(tid)
        ta_oid = org_id_by_slug.get(pslug, "partner_community")
        if (ta_oid, tid) not in existing_org_members:
            existing_org_members.add((ta_oid, tid))
            await session.merge(
                OrganizationMemberModel(
                    id=f"mem_ta_extra_{idx:02d}",
                    user_id=tid,
                    organization_id=ta_oid,
                    role_id="TA",
                    status="ACTIVE",
                    joined_at="2026-09-08T08:00:00Z",
                )
            )

    # 200 Learners (65 PTIT freshmen/sophomores + 25 HUST/HCMUT/NEU + 110 industry learners)
    first_names = [
        "Nguyễn",
        "Trần",
        "Lê",
        "Phạm",
        "Hoàng",
        "Huỳnh",
        "Phan",
        "Vũ",
        "Võ",
        "Đặng",
        "Bùi",
        "Đỗ",
        "Hồ",
        "Ngô",
        "Dương",
        "Lý",
        "Đinh",
        "Trương",
        "Tạ",
        "Mai",
    ]
    mid_last = [
        "Minh Quân",
        "Thu Hà",
        "Tuấn Kiệt",
        "Ngọc Ánh",
        "Đức Mạnh",
        "Hải Yến",
        "Quốc Anh",
        "Phương Linh",
        "Gia Huy",
        "Bảo Trâm",
        "Thanh Sơn",
        "Khánh Vy",
        "Hoàng Long",
        "Thảo Nhi",
        "Văn Nam",
        "Tuyết Mai",
        "Trung Hiếu",
        "Ngọc Diệp",
        "Xuân Trường",
        "Bích Ngọc",
    ]
    ptit_majors = ["dccn", "dcat", "dckh", "dcvt", "dcdt"]
    learners: list[tuple[str, str, str]] = [
        (learner_demo_id, "learner@coursera.ai", "Nguyễn Văn A"),
        (learner2_id, "learner2@coursera.ai", "Trần Thu Hà"),
        (ptit_quick_id, "n22dccn158@student.ptithcm.edu.vn", "NGUYEN THANH PHONG"),
    ]
    for i in range(1, 199):
        full_name = (
            f"{first_names[i % len(first_names)]} {mid_last[(i * 7) % len(mid_last)]}"
        )
        if i <= 65:
            cohort = "b25" if i <= 48 else "b24"
            major = ptit_majors[i % len(ptit_majors)]
            email = f"{cohort}{major}{100 + i:03d}@stu.ptit.edu.vn"
            seat = (
                "ENT-PTIT-FRESHMAN-2026"
                if i <= 35
                else ("ENT-PTIT-ICPC-2026" if i <= 45 else "")
            )
        elif i <= 78:
            email = f"sv.hust.{20250000 + i}@sis.hust.edu.vn"
            seat = "ENT-HUST-STEM-2026" if i <= 73 else ""
        elif i <= 90:
            email = f"sv.hcmut.{2510000 + i}@hcmut.edu.vn"
            seat = "ENT-UNI-HCMUT-2026" if i <= 86 else ""
        elif i <= 105:
            email = f"sv.neu.{1125000 + i}@neu.edu.vn"
            seat = "ENT-NEU-FINTECH-2026" if i <= 100 else ""
        elif i <= 125:
            email = f"dev.fpt.{i:03d}@fpt.com"
            seat = "ENT-TECH-FPT-2026" if i <= 120 else ""
        elif i <= 138:
            email = f"ai.viettel.{i:03d}@viettel.com.vn"
            seat = "ENT-VIETTEL-AI-2026" if i <= 134 else ""
        else:
            email = f"hocvien.{i:03d}@lmsaiplatform.click"
            seat = "ENT-AWS-CLOUD-2026" if i <= 145 else ""

        uid = await upsert_user(
            f"user_learner_ext_{i:03d}",
            email,
            full_name,
            UserRole.LEARNER,
            seat_key=seat,
        )
        learners.append((uid, email, full_name))

    await session.flush()
    return learners, instructor_by_partner, ta_ids


async def _upsert_courses_and_specs(
    session: AsyncSession,
    subject_ids: dict[str, str],
    level_ids: dict[str, str],
    partner_id_by_slug: dict[str, str],
    org_id_by_slug: dict[str, str],
    partner_logo_by_slug: dict[str, str],
    instructor_by_partner: dict[str, str],
    ta_ids: list[str],
    *,
    use_s3: bool = False,
) -> tuple[list[tuple[CourseSpec, str, list[str]]], dict[str, str]]:
    """Upsert all 151 courses + full 3-week curricula + 20 specializations."""
    valid_user_ids = {r[0] for r in (await session.execute(select(UserModel.id))).all()}
    existing_courses = (await session.execute(select(CourseModel))).scalars().all()
    by_slug = {c.slug: c for c in existing_courses}
    by_id = {c.id: c for c in existing_courses}
    existing_collabs = {
        (r[0], r[1])
        for r in (
            await session.execute(
                select(
                    CourseCollaboratorModel.course_id,
                    CourseCollaboratorModel.user_id,
                )
            )
        ).all()
    }

    partner_name_by_slug = {p.slug: p.name for p in PARTNERS_SPEC}
    partner_name_by_slug[INTERNAL_SYSTEM_ORG_SLUG] = INTERNAL_SYSTEM_ORG_NAME
    partner_name_by_slug["coursera-project-network"] = INTERNAL_SYSTEM_ORG_NAME

    course_records: list[tuple[CourseSpec, str, list[str]]] = []
    slug_to_course_id: dict[str, str] = {}

    for idx, spec in enumerate(COURSES_SPEC):
        existing = by_id.get(spec.id) or by_slug.get(spec.slug)
        cid = existing.id if existing else spec.id
        oid = org_id_by_slug.get(spec.partner_slug, INTERNAL_SYSTEM_ORG_ID)
        pid = partner_id_by_slug.get(spec.partner_slug)
        pname = partner_name_by_slug.get(spec.partner_slug, INTERNAL_SYSTEM_ORG_NAME)
        plogo = partner_logo_by_slug.get(
            spec.partner_slug,
            partner_logo_url(INTERNAL_SYSTEM_ORG_SLUG, use_s3=use_s3),
        )
        owner_id = instructor_by_partner.get(
            spec.partner_slug, instructor_by_partner[INTERNAL_SYSTEM_ORG_SLUG]
        )
        if spec.partner_slug == "ptit" and "user_faculty_01" in valid_user_ids:
            resolved_owner = "user_faculty_01"
        else:
            resolved_owner = (
                existing.owner_id
                if (existing and existing.owner_id in valid_user_ids)
                else owner_id
            )
        subj_id = subject_ids[spec.subject_slug]
        lvl_id = level_ids[spec.level_slug]

        final_status = spec.status
        course_org_id = INTERNAL_SYSTEM_ORG_ID if final_status == "PUBLISHED" else oid
        created_dt = ANCHOR_DT - timedelta(days=65 - (idx % 55))
        updated_dt = ANCHOR_DT - timedelta(days=idx % 15)
        published_dt = (
            (ANCHOR_DT - timedelta(days=60 - (idx % 55)))
            if final_status == "PUBLISHED"
            else None
        )
        model = CourseModel(
            id=cid,
            organization_id=course_org_id,
            issuer_partner_id=pid,
            title=spec.title,
            slug=spec.slug,
            description=spec.description,
            partner_name=pname,
            partner_logo_url=plogo,
            subject=subj_id,
            level=lvl_id,
            owner_id=resolved_owner,
            average_rating=existing.average_rating if existing else 4.8,
            review_count=existing.review_count if existing else 0,
            financial_aid_enabled=True,
            price=spec.price_vnd,
            currency="VND",
            is_plus_eligible=True,
            status=CourseStatus(final_status),
            rejection_reason=spec.rejection_reason,
            created_at=created_dt,
            updated_at=updated_dt,
            published_at=published_dt,
        )
        await session.merge(model)
        await session.flush()

        # Ensure owner + 1 TA collaborator exist
        if (cid, model.owner_id) not in existing_collabs:
            existing_collabs.add((cid, model.owner_id))
            await session.merge(
                CourseCollaboratorModel(
                    id=f"collab_owner_{cid[:48]}",
                    course_id=cid,
                    user_id=model.owner_id,
                    role="CO_INSTRUCTOR",
                    created_at="2026-09-15T08:00:00Z",
                )
            )
        ta_uid = ta_ids[idx % len(ta_ids)]
        if ta_uid != model.owner_id and (cid, ta_uid) not in existing_collabs:
            existing_collabs.add((cid, ta_uid))
            await session.merge(
                CourseCollaboratorModel(
                    id=f"collab_ta_{cid[:48]}",
                    course_id=cid,
                    user_id=ta_uid,
                    role="TA",
                    created_at="2026-09-15T08:00:00Z",
                )
            )

        item_ids = await build_or_upgrade_course_content(session, spec, existing)
        course_records.append((spec, cid, item_ids))
        slug_to_course_id[spec.slug] = cid

        if (idx + 1) % 20 == 0:
            await session.flush()
            logger.info(
                "[THESIS SEED] Built %d / %d courses...", idx + 1, len(COURSES_SPEC)
            )

    # Fix demo RAG course subject/level if present
    rag_demo = await session.get(
        CourseModel, "course-ung-dung-generative-ai-va-rag-thuc-chien-demo"
    )
    if rag_demo is not None:
        rag_demo.subject = subject_ids["agentic-ai-model-context-protocol-mcp"]
        rag_demo.level = level_ids["intermediate"]
        rag_demo.partner_logo_url = partner_logo_url("deeplearning-ai", use_s3=use_s3)

    # Upsert all 20 Specializations
    for sspec in SPECIALIZATIONS_SPEC:
        pid = partner_id_by_slug.get(sspec.partner_slug)
        pname = partner_name_by_slug.get(sspec.partner_slug, INTERNAL_SYSTEM_ORG_NAME)
        plogo = partner_logo_by_slug.get(
            sspec.partner_slug,
            partner_logo_url(INTERNAL_SYSTEM_ORG_SLUG, use_s3=use_s3),
        )
        await session.merge(
            SpecializationModel(
                id=sspec.id,
                title=sspec.title,
                description=sspec.description,
                partner_name=pname,
                partner_logo_url=plogo,
                course_ids=list(sspec.course_ids),
                owner_id=instructor_by_partner.get(
                    sspec.partner_slug,
                    instructor_by_partner[INTERNAL_SYSTEM_ORG_SLUG],
                ),
                organization_id=INTERNAL_SYSTEM_ORG_ID,
                issuer_partner_id=pid,
            )
        )

    await session.flush()
    return course_records, slug_to_course_id


async def _seed_revenue_and_orders(
    session: AsyncSession,
    learners: list[tuple[str, str, str]],
    published_courses: list[tuple[CourseSpec, str, list[str]]],
) -> None:
    """Seed ~760M VND completed revenue across 90 days + multi-state orders."""
    existing_purchases = (
        await session.execute(
            select(CoursePurchaseModel.user_id, CoursePurchaseModel.course_id)
        )
    ).all()
    existing_purchase_pairs = {(r[0], r[1]) for r in existing_purchases}
    banks = ("NCB", "VCB", "BIDV", "TCB", "MB", "ACB")

    # 1. 55 Yearly Plus (5,900,000 VND = 324,500,000 VND)
    for i in range(55):
        uid = learners[(i + 5) % len(learners)][0]
        day_offset = (i * 2) % 85
        ts = _iso_days_ago(day_offset, hour=9 + (i % 12), minute=(i * 7) % 60)
        oid = f"order-plus-y-{i + 1:03d}"
        txn_ref = f"VNP-YPLUS-{i + 1:04d}"
        await session.merge(
            PaymentOrderModel(
                id=oid,
                user_id=uid,
                target_type="SYSTEM_SUBSCRIPTION",
                target_id="plus_yearly",
                plan_type="YEARLY",
                amount=5900000.0,
                currency="VND",
                status="COMPLETED",
                vnp_txn_ref=txn_ref,
                created_at=ts,
                updated_at=ts,
            )
        )
        await session.merge(
            PaymentTransactionModel(
                id=f"tx-plus-y-{i + 1:03d}",
                order_id=oid,
                vnp_transaction_no=f"1485{i + 1:04d}",
                vnp_response_code="00",
                vnp_bank_code=banks[i % len(banks)],
                vnp_pay_date=(ANCHOR_DT - timedelta(days=day_offset)).strftime(
                    "%Y%m%d%H%M%S"
                ),
                raw_payload=json.dumps(
                    {"vnp_ResponseCode": "00", "vnp_TxnRef": txn_ref}
                ),
                created_at=ts,
            )
        )
        start_dt = ANCHOR_DT - timedelta(days=day_offset)
        exp_dt = start_dt + timedelta(days=365)
        await session.merge(
            UserSubscriptionModel(
                id=f"sub-y-{i + 1:03d}",
                user_id=uid,
                plan_type="YEARLY",
                status="ACTIVE",
                starts_at=start_dt.isoformat().replace("+00:00", "Z"),
                expires_at=exp_dt.isoformat().replace("+00:00", "Z"),
                created_at=ts,
            )
        )

    # 2. 85 Monthly Plus (790,000 VND = 67,150,000 VND)
    for i in range(85):
        uid = learners[(i + 65) % len(learners)][0]
        day_offset = i % 28
        ts = _iso_days_ago(day_offset, hour=10 + (i % 10), minute=(i * 11) % 60)
        oid = f"order-plus-m-{i + 1:03d}"
        txn_ref = f"VNP-MPLUS-{i + 1:04d}"
        await session.merge(
            PaymentOrderModel(
                id=oid,
                user_id=uid,
                target_type="SYSTEM_SUBSCRIPTION",
                target_id="plus_monthly",
                plan_type="MONTHLY",
                amount=790000.0,
                currency="VND",
                status="COMPLETED",
                vnp_txn_ref=txn_ref,
                created_at=ts,
                updated_at=ts,
            )
        )
        await session.merge(
            PaymentTransactionModel(
                id=f"tx-plus-m-{i + 1:03d}",
                order_id=oid,
                vnp_transaction_no=f"1495{i + 1:04d}",
                vnp_response_code="00",
                vnp_bank_code=banks[i % len(banks)],
                vnp_pay_date=(ANCHOR_DT - timedelta(days=day_offset)).strftime(
                    "%Y%m%d%H%M%S"
                ),
                raw_payload=json.dumps(
                    {"vnp_ResponseCode": "00", "vnp_TxnRef": txn_ref}
                ),
                created_at=ts,
            )
        )
        start_dt = ANCHOR_DT - timedelta(days=day_offset)
        exp_dt = start_dt + timedelta(days=30)
        await session.merge(
            UserSubscriptionModel(
                id=f"sub-m-{i + 1:03d}",
                user_id=uid,
                plan_type="MONTHLY",
                status="ACTIVE",
                starts_at=start_dt.isoformat().replace("+00:00", "Z"),
                expires_at=exp_dt.isoformat().replace("+00:00", "Z"),
                created_at=ts,
            )
        )

    # 3. 320 Single-Course Purchases (~368M+ VND -> total ~760M+ VND)
    pur_count = 0
    for idx in range(360):
        if pur_count >= 320:
            break
        uid = learners[(idx * 3 + 12) % len(learners)][0]
        spec, cid, _ = published_courses[(idx * 5) % len(published_courses)]
        if (uid, cid) in existing_purchase_pairs:
            continue
        existing_purchase_pairs.add((uid, cid))
        pur_count += 1
        # Weight toward last 30 days for rich dashboard curves
        day_offset = (pur_count % 30) if pur_count % 3 != 0 else (pur_count % 88)
        ts = _iso_days_ago(
            day_offset, hour=8 + (pur_count % 14), minute=(pur_count * 5) % 60
        )
        oid = f"order-crs-{pur_count:03d}"
        txn_ref = f"VNP-CRS-{pur_count:04d}"
        await session.merge(
            CoursePurchaseModel(
                id=f"pur-seed-{pur_count:03d}",
                user_id=uid,
                course_id=cid,
                amount=spec.price_vnd,
                currency="VND",
                status="COMPLETED",
                payment_method="VNPAY",
                created_at=ts,
            )
        )
        await session.merge(
            PaymentOrderModel(
                id=oid,
                user_id=uid,
                target_type="COURSE",
                target_id=cid,
                plan_type="NONE",
                amount=spec.price_vnd,
                currency="VND",
                status="COMPLETED",
                vnp_txn_ref=txn_ref,
                created_at=ts,
                updated_at=ts,
            )
        )
        await session.merge(
            PaymentTransactionModel(
                id=f"tx-crs-{pur_count:03d}",
                order_id=oid,
                vnp_transaction_no=f"1505{pur_count:04d}",
                vnp_response_code="00",
                vnp_bank_code=banks[pur_count % len(banks)],
                vnp_pay_date=(ANCHOR_DT - timedelta(days=day_offset)).strftime(
                    "%Y%m%d%H%M%S"
                ),
                raw_payload=json.dumps(
                    {"vnp_ResponseCode": "00", "vnp_TxnRef": txn_ref}
                ),
                created_at=ts,
            )
        )

    # 4. 65 Non-Completed Multi-State Orders (PENDING, CANCELLED 24, FAILED 51, EXPIRED)
    states = [
        ("CANCELLED", "24"),
        ("FAILED", "51"),
        ("PENDING", ""),
        ("EXPIRED", "11"),
    ]
    for i in range(65):
        uid = learners[(i * 4 + 2) % len(learners)][0]
        spec, cid, _ = published_courses[(i * 3) % len(published_courses)]
        st, resp_code = states[i % len(states)]
        day_offset = i % 25
        ts = _iso_days_ago(day_offset, hour=14, minute=i % 50)
        oid = f"order-multi-{i + 1:03d}"
        txn_ref = f"VNP-ERR-{i + 1:04d}"
        await session.merge(
            PaymentOrderModel(
                id=oid,
                user_id=uid,
                target_type="COURSE",
                target_id=cid,
                plan_type="NONE",
                amount=spec.price_vnd,
                currency="VND",
                status=st,
                vnp_txn_ref=txn_ref,
                created_at=ts,
                updated_at=ts,
            )
        )
        if resp_code:
            await session.merge(
                PaymentTransactionModel(
                    id=f"tx-err-{i + 1:03d}",
                    order_id=oid,
                    vnp_transaction_no=f"1599{i + 1:04d}",
                    vnp_response_code=resp_code,
                    vnp_bank_code="NCB",
                    vnp_pay_date=(ANCHOR_DT - timedelta(days=day_offset)).strftime(
                        "%Y%m%d%H%M%S"
                    ),
                    raw_payload=json.dumps(
                        {"vnp_ResponseCode": resp_code, "vnp_TxnRef": txn_ref}
                    ),
                    created_at=ts,
                )
            )

    # Give quick-login PTIT learner n22dccn158 active Plus access to inspect Weeks 1-3 freely
    await session.merge(
        PaymentOrderModel(
            id="order-plus-ptit-quick",
            user_id=learners[2][0],
            target_type="SYSTEM_SUBSCRIPTION",
            target_id="plus_yearly",
            plan_type="YEARLY",
            amount=5900000.0,
            currency="VND",
            status="COMPLETED",
            vnp_txn_ref="VNP-PTIT-QUICK-001",
            created_at=_iso_days_ago(3, hour=9),
            updated_at=_iso_days_ago(3, hour=9),
        )
    )
    await session.merge(
        UserSubscriptionModel(
            id="sub-ptit-quick",
            user_id=learners[2][0],
            plan_type="YEARLY",
            status="ACTIVE",
            starts_at=_iso_days_ago(3, hour=9),
            expires_at=(ANCHOR_DT + timedelta(days=362))
            .isoformat()
            .replace("+00:00", "Z"),
            created_at=_iso_days_ago(3, hour=9),
        )
    )
    await session.flush()


async def _seed_learning_assessments_certs_community(
    session: AsyncSession,
    learners: list[tuple[str, str, str]],
    published_courses: list[tuple[CourseSpec, str, list[str]]],
    ta_ids: list[str],
    instructor_by_partner: dict[str, str],
    *,
    use_s3: bool = False,
) -> None:
    """Seed 620+ enrollments, streaks, 450+ assessments, 80 fin-aid, 95+ certs, 160+ forum, 550+ reviews."""
    existing_progress = {
        r[0] for r in (await session.execute(select(LearningProgressModel.id))).all()
    }
    existing_cert_pairs = {
        (r[0], r[1])
        for r in (
            await session.execute(
                select(CertificateModel.user_id, CertificateModel.course_id)
            )
        ).all()
    }
    existing_faid_pairs = {
        (r[0], r[1])
        for r in (
            await session.execute(
                select(FinancialAidModel.user_id, FinancialAidModel.course_id)
            )
        ).all()
    }
    existing_review_pairs = {
        (r[0], r[1])
        for r in (
            await session.execute(
                select(CourseReviewModel.user_id, CourseReviewModel.course_id)
            )
        ).all()
    }

    partner_map = {p.slug: p for p in PARTNERS_SPEC}

    # 1. 640 Enrollments + Daily Streaks + 96 Verified Certificates + Assessments
    enroll_idx = 0
    cert_count = 0
    daily_totals: dict[tuple[str, date], int] = {}

    for c_idx, (spec, cid, item_ids) in enumerate(published_courses):
        # 5 enrollments per published course -> ~680 enrollments
        for slot in range(5):
            l_idx = (c_idx * 3 + slot * 17) % len(learners)
            uid, _, uname = learners[l_idx]
            pid = f"{uid}:{cid}"
            enroll_idx += 1
            is_complete = (
                slot == 0 and c_idx < 102 and (uid, cid) not in existing_cert_pairs
            )
            day_offset = (c_idx + slot * 4) % 45
            enrolled_ts = _iso_days_ago(day_offset + 5, hour=8, minute=10)
            completed_ts = (
                _iso_days_ago(day_offset, hour=19, minute=30) if is_complete else None
            )

            if pid not in existing_progress:
                completed_subset = (
                    item_ids
                    if is_complete
                    else item_ids[: max(1, (slot + 2) % max(2, len(item_ids)))]
                )
                pct = (
                    100.0
                    if is_complete
                    else round(
                        (len(completed_subset) / max(1, len(item_ids))) * 100.0, 1
                    )
                )
                await session.merge(
                    LearningProgressModel(
                        id=pid,
                        user_id=uid,
                        course_id=cid,
                        overall_progress_percent=pct,
                        completed_item_ids=completed_subset,
                        enrolled_at=enrolled_ts,
                        last_accessed_at=completed_ts
                        or _iso_days_ago(day_offset, hour=20),
                        last_accessed_item_id=completed_subset[-1]
                        if completed_subset
                        else "",
                        completed_at=completed_ts,
                    )
                )
                existing_progress.add(pid)
                if slot == 1:
                    await session.merge(
                        WeeklyDeadlineModel(
                            progress_id=pid,
                            week_number=1,
                            due_date=_iso_days_ago(
                                max(0, day_offset - 7), hour=23, minute=59
                            ),
                            status="ON_TRACK",
                        )
                    )

            # Daily learning streak record
            study_d = ANCHOR_DATE - timedelta(days=day_offset)
            daily_totals[(uid, study_d)] = daily_totals.get((uid, study_d), 0) + 1200

            # Sample Quiz, Lab, Peer submissions on slot 0 & 1
            if slot <= 1 and len(item_ids) >= 7:
                quiz_item = next(
                    (x for x in item_ids if "-gq1" in x or "quiz" in x), item_ids[0]
                )
                lab_item = next((x for x in item_ids if "-lab" in x), "")
                peer_item = next((x for x in item_ids if "-peer" in x), "")
                if slot == 0:
                    await session.merge(
                        HonorCodeModel(
                            id=f"{uid}:{quiz_item}",
                            user_id=uid,
                            item_id=quiz_item,
                            is_agreed=True,
                            agreed_at=enrolled_ts,
                        )
                    )
                    await session.merge(
                        QuizSubmissionModel(
                            id=f"qsub_seed_{enroll_idx:04d}",
                            user_id=uid,
                            item_id=quiz_item,
                            selected_option_indexes=[0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                            score_percent=90.0 if c_idx % 2 == 0 else 100.0,
                            passed=True,
                            attempt_number=1,
                            created_at=_iso_days_ago(day_offset, hour=15),
                        )
                    )
                    if lab_item:
                        await session.merge(
                            LabSubmissionModel(
                                id=f"lsub_seed_{enroll_idx:04d}",
                                user_id=uid,
                                item_id=lab_item,
                                source_code=spec.lab_starter,
                                language="python",
                                score_percent=100.0,
                                passed=True,
                                total_test_cases=3,
                                passed_test_cases=3,
                                test_logs="[PASS] 3/3 test cases passed",
                                created_at=_iso_days_ago(day_offset, hour=16),
                            )
                        )
                    if peer_item:
                        sub_id = f"psub_seed_{enroll_idx:04d}"
                        await session.merge(
                            PeerAssignmentSubmissionModel(
                                id=sub_id,
                                user_id=uid,
                                item_id=peer_item,
                                submission_url=f"https://github.com/ptit-lms/{spec.slug}-project",
                                text_content=f"Báo cáo đồ án thực hành {spec.title}: phân tích đầy đủ 4 trụ cột kiến thức và kết quả chạy kiểm thử.",
                                created_at=_iso_days_ago(day_offset + 1, hour=17),
                                final_score=92.0,
                                graded_by_staff=True,
                                graded_by_user_id=ta_ids[c_idx % len(ta_ids)],
                                grader_role="TA",
                                grade_source="STAFF",
                                status="PUBLISHED",
                                published_at=_iso_days_ago(day_offset, hour=18),
                            )
                        )
                        await session.merge(
                            PeerReviewModel(
                                id=f"prev_seed_{enroll_idx:04d}",
                                submission_id=sub_id,
                                reviewer_user_id=learners[(l_idx + 1) % len(learners)][
                                    0
                                ],
                                item_id=peer_item,
                                rubric_criteria_json={"items": []},
                                total_score=90.0,
                                is_outlier=False,
                                created_at=_iso_days_ago(day_offset, hour=18),
                            )
                        )
                elif slot == 1 and item_ids:
                    await session.merge(
                        PersonalNoteModel(
                            id=f"note_seed_{enroll_idx:04d}",
                            user_id=uid,
                            course_id=cid,
                            item_id=item_ids[0],
                            highlighted_text=spec.concepts[0][:100],
                            note_comment=f"Ghi chú ôn thi: cần kiểm tra kỹ điều kiện biên của {spec.concepts[0]}.",
                            created_at=_iso_days_ago(day_offset, hour=21),
                        )
                    )

            # Issue Verified Certificate for completed slot 0
            if is_complete and cert_count < 98:
                cert_count += 1
                existing_cert_pairs.add((uid, cid))
                cert_code = f"CERT-LMS{cert_count:04d}X"
                p_obj = partner_map.get(spec.partner_slug)
                p_name = p_obj.name if p_obj else INTERNAL_SYSTEM_ORG_NAME
                p_logo = (
                    partner_logo_url(p_obj.slug, use_s3=use_s3)
                    if p_obj
                    else partner_logo_url(INTERNAL_SYSTEM_ORG_SLUG, use_s3=use_s3)
                )
                s_name = p_obj.signer_name if p_obj else "Nguyễn Phong"
                s_title = (
                    p_obj.signer_title
                    if p_obj
                    else "Giảng viên Cộng đồng LMS AI Platform"
                )
                s_sig = (
                    signature_url(p_obj.slug, use_s3=use_s3)
                    if p_obj
                    else signature_url(spec.partner_slug, use_s3=use_s3)
                )
                issue_str = (ANCHOR_DATE - timedelta(days=day_offset)).strftime(
                    "%d/%m/%Y"
                )
                await session.merge(
                    CertificateModel(
                        certificate_id=cert_code,
                        user_id=uid,
                        course_id=cid,
                        learner_name=uname,
                        course_title=spec.title,
                        partner_name=p_name,
                        partner_logo_url=p_logo,
                        issue_date=issue_str,
                        verification_url=f"/verify/{cert_code}",
                        qr_code_url=f"https://api.qrserver.com/v1/create-qr-code/?size=150x150&data={cert_code}",
                        open_badges_json_ld={
                            "@context": "https://w3id.org/openbadges/v2",
                            "type": "BadgeClass",
                            "name": f"{spec.title} Verified Certificate",
                            "issuer": p_name,
                        },
                        signer_name=s_name,
                        signer_title=s_title,
                        signature_image_url=s_sig,
                    )
                )

    for (uid, study_d), secs in daily_totals.items():
        await session.merge(
            DailyLearningRecordModel(
                user_id=uid,
                study_date=study_d,
                total_seconds=secs,
                is_streak_qualified=secs >= 900,
            )
        )

    # 2. 80 Financial Aid applications (APPROVED, PENDING, REJECTED)
    faid_count = 0
    essay_base = "Kính gửi Ban Giảng viên và Hội đồng Xét duyệt Học bổng, em hiện là sinh viên chuyên ngành Công nghệ thông tin đang rất cần khóa học này để củng cố kiến thức nền tảng và chuẩn bị cho kỳ thi kết thúc học phần cũng như đồ án tốt nghiệp. Vì điều kiện tài chính gia đình còn nhiều khó khăn, em chưa thể tự chi trả toàn bộ học phí chứng chỉ. Em xin cam kết học tập nghiêm túc 100% thời lượng video, đọc đủ tài liệu, hoàn thành đúng hạn các bài kiểm tra trắc nghiệm và bài tập thực hành lập trình. Em chân thành cảm ơn!"
    for i in range(140):
        if faid_count >= 80:
            break
        uid = learners[(i * 5 + 9) % len(learners)][0]
        spec, cid, _ = published_courses[(i * 7 + 1) % len(published_courses)]
        if (uid, cid) in existing_faid_pairs:
            continue
        existing_faid_pairs.add((uid, cid))
        faid_count += 1
        st = ("APPROVED", "PENDING", "REJECTED")[faid_count % 3]
        await session.merge(
            FinancialAidModel(
                id=f"faid_thesis_{faid_count:03d}",
                user_id=uid,
                course_id=cid,
                essay_150_words=essay_base,
                status=st,
                review_deadline_days_left=12 if st == "PENDING" else 0,
            )
        )

    # 3. 160 Forum Threads + 320 Replies (with Staff Answers)
    for idx, (spec, cid, item_ids) in enumerate(published_courses[:80]):
        for q_no in (1, 2):
            tid = f"thread_thesis_{idx:03d}_{q_no}"
            uid, _, uname = learners[(idx + q_no * 11) % len(learners)]
            ta_uid = ta_ids[idx % len(ta_ids)]
            concept = spec.concepts[(q_no - 1) % len(spec.concepts)]
            ts_q = _iso_days_ago((idx + q_no) % 35, hour=11)
            ts_a = _iso_days_ago((idx + q_no) % 35, hour=14)
            await session.merge(
                ForumThreadORM(
                    id=tid,
                    course_id=cid,
                    item_id=item_ids[0] if item_ids else "",
                    title=f"[{spec.slug}] Thắc mắc về {concept} & cách tránh lỗi phổ biến",
                    content=f"Chào thầy cô và các bạn, khi tự học phần {concept} trong khóa {spec.title}, em gặp trường hợp biên chưa rõ. Nhờ thầy cô giải thích thêm ví dụ minh họa ạ!",
                    author_name=uname,
                    author_role="USER_ROLE_LEARNER",
                    author_user_id=uid,
                    created_at=ts_q,
                    upvote_count=3 + (idx % 18),
                    is_staff_pinned=(q_no == 1 and idx % 3 == 0),
                    is_solved=True,
                )
            )
            await session.merge(
                ForumReplyORM(
                    id=f"reply_thesis_{idx:03d}_{q_no}_ta",
                    thread_id=tid,
                    author_name="Đội ngũ Trợ giảng Chuyên môn",
                    author_role="USER_ROLE_INSTRUCTOR",
                    author_user_id=ta_uid,
                    content=f"Chào {uname}! Với phần {concept}, bạn cần kiểm tra lại điều kiện biên (input rỗng / tràn kiểu số / thứ tự ưu tiên) và đối chiếu thêm bảng tóm tắt trong Tài liệu Đọc Tuần 1 theo {spec.source_label}.",
                    is_staff_answer=True,
                    upvote_count=7 + (idx % 12),
                    created_at=ts_a,
                )
            )
            await session.merge(
                ForumReplyORM(
                    id=f"reply_thesis_{idx:03d}_{q_no}_peer",
                    thread_id=tid,
                    author_name=learners[(idx + 23) % len(learners)][2],
                    author_role="USER_ROLE_LEARNER",
                    author_user_id=learners[(idx + 23) % len(learners)][0],
                    content="Cảm ơn Trợ giảng, mình làm theo hướng dẫn này đã pass toàn bộ test case!",
                    is_staff_answer=False,
                    upvote_count=2 + (idx % 5),
                    created_at=ts_a,
                )
            )

    # 4. 560 Course Reviews across all published courses & recompute exact ratings
    positive_comments = (
        "Giáo trình chia 3 tuần rất logic, đặc biệt phần ví dụ code và bộ đề 13 câu giúp mình tự tin hẳn trước kỳ thi.",
        "Nội dung bám sát thực tế triển khai và tài liệu chính thống, giải thích cực kỳ dễ hiểu cho người mới bắt đầu.",
        "Bài tập Lab chấm tự động rất sát trường hợp biên, nhờ đó mình khắc phục được lỗi TLE và sai định dạng.",
        "Lộ trình từ lý thuyết đến đồ án Rubric rõ ràng, Trợ giảng giải đáp câu hỏi trên diễn đàn rất nhanh.",
    )
    for c_idx, (spec, cid, _) in enumerate(published_courses):
        for r_slot in range(4):
            uid, _, uname = learners[(c_idx * 5 + r_slot * 13) % len(learners)]
            if (uid, cid) in existing_review_pairs:
                continue
            existing_review_pairs.add((uid, cid))
            # Include 4 constructive 2-star reviews on non-PTIT courses for Admin Quality Alerts
            is_low = r_slot == 3 and c_idx in (15, 32, 54, 78)
            stars = 2 if is_low else (5 if r_slot < 3 else 4)
            txt = (
                "Nội dung chuyên môn tốt nhưng mình mong muốn bổ sung thêm ví dụ video minh họa chi tiết hơn ở Tuần 2."
                if is_low
                else positive_comments[(c_idx + r_slot) % len(positive_comments)]
            )
            await session.merge(
                CourseReviewModel(
                    id=f"rev_thesis_{c_idx:03d}_{r_slot}",
                    user_id=uid,
                    user_name=uname,
                    course_id=cid,
                    rating_stars=stars,
                    comment_text=txt,
                    created_at=_iso_days_ago((c_idx + r_slot) % 30, hour=18),
                    is_verified_completer=(r_slot == 0),
                    helpful_count=(c_idx + r_slot) % 9,
                )
            )

    await session.flush()

    # Recompute exact average_rating & review_count on CourseModel from DB
    agg_rows = (
        await session.execute(
            select(
                CourseReviewModel.course_id,
                func.avg(CourseReviewModel.rating_stars),
                func.count(CourseReviewModel.id),
            ).group_by(CourseReviewModel.course_id)
        )
    ).all()
    for cid, avg_stars, rev_cnt in agg_rows:
        await session.execute(
            text(
                "UPDATE courses SET average_rating = :avg, review_count = :cnt WHERE id = :cid"
            ),
            {
                "avg": round(float(avg_stars or 0.0), 2),
                "cnt": int(rev_cnt or 0),
                "cid": cid,
            },
        )

    # Sync EnterpriseLicenseModel.used_seats accurately and keep certificate titles synced
    await session.execute(
        text(
            "UPDATE verified_certificates vc SET course_title = c.title "
            "FROM courses c WHERE vc.course_id = c.id AND vc.course_title <> c.title"
        )
    )
    seat_rows = (
        await session.execute(
            select(UserModel.enterprise_seat_key, func.count(UserModel.id))
            .where(UserModel.enterprise_seat_key.is_not(None))
            .where(UserModel.enterprise_seat_key != "")
            .group_by(UserModel.enterprise_seat_key)
        )
    ).all()
    for skey, scnt in seat_rows:
        await session.execute(
            text("UPDATE enterprise_licenses SET used_seats = :cnt WHERE key = :k"),
            {"cnt": int(scnt or 0), "k": skey},
        )

    # 5. Announcements & Email Outbox Samples (normalize any legacy PTIT wording)
    await session.execute(
        text(
            "UPDATE specializations SET description = 'Hệ thống học phần Toán cao cấp và Cơ sở ngành Công nghệ Thông tin PTIT.' "
            "WHERE id = 'spec-01a2571a-bb67-7389-a42b-6824ac692131'"
        )
    )
    await session.execute(
        text(
            "UPDATE system_announcements SET "
            "title = 'Chương trình Học phần Nền tảng CNTT & Toán Cao cấp PTIT', "
            "content = 'Sinh viên PTIT kích hoạt mã ENT-PTIT-FRESHMAN-2026 tại /billing?tab=redeem để truy cập hệ thống học phần Toán học và Cơ sở ngành.' "
            "WHERE id = 'ann_01a256fbe1a47cab9eca205610a83948'"
        )
    )
    await session.merge(
        SystemAnnouncementModel(
            id="ann_ptit_d25_d26",
            title="Khai giảng Chuỗi Học phần Đại cương & Cơ sở Ngành CNTT PTIT",
            content="Sinh viên PTIT có thể sử dụng mã ENT-PTIT-FRESHMAN-2026 tại /billing?tab=redeem để kích hoạt quyền truy cập toàn bộ các học phần Toán học và Cơ sở ngành.",
            action_url="/partners/ptit",
            status="SENT",
            starts_at=ANCHOR_DT - timedelta(days=5),
            created_by="user_admin_01",
            sent_at=ANCHOR_DT - timedelta(days=5),
            recipient_count=len(learners),
        )
    )
    for c_idx, (spec, cid, _) in enumerate(published_courses[:24]):
        owner_uid = instructor_by_partner.get(
            spec.partner_slug, instructor_by_partner[INTERNAL_SYSTEM_ORG_SLUG]
        )
        await session.merge(
            CourseAnnouncementModel(
                id=f"cann_thesis_{c_idx:03d}",
                course_id=cid,
                author_id=owner_uid,
                author_name="Ban Giảng huấn Khóa học",
                title=f"Hướng dẫn tự học hiệu quả {spec.title[:120]}",
                content="Chào mừng các bạn! Hãy hoàn thành đủ 3 tuần học liệu và đạt tối thiểu 80% các bài Graded Quiz để nhận chứng chỉ xác thực.",
                created_at=_iso_days_ago(c_idx % 20, hour=9),
            )
        )

    for e_idx in range(30):
        uid, email, uname = learners[e_idx % len(learners)]
        await session.merge(
            EmailOutboxModel(
                id=f"mail_thesis_{e_idx + 1:03d}",
                recipient_email=email,
                recipient_name=uname,
                subject="[LMS AI Platform] Xác nhận thanh toán & mở khóa lộ trình học tập",
                html_body=f"<p>Xin chào {uname}, tài khoản học tập của bạn đã được kích hoạt thành công.</p>",
                text_body=f"Xin chào {uname}, tài khoản học tập của bạn đã được kích hoạt thành công.",
                category="TRANSACTIONAL",
                status="SENT",
                idempotency_key=f"thesis-mail-{e_idx + 1:03d}",
                attempts=1,
                sent_at=ANCHOR_DT - timedelta(days=e_idx % 20),
            )
        )

    # Rich notifications for quick-login PTIT student & learner demo
    for n_idx, target_uid in enumerate((learners[0][0], learners[2][0])):
        await session.merge(
            NotificationModel(
                id=f"noti_thesis_{n_idx + 1}",
                recipient_id=target_uid,
                category="ACADEMIC",
                title="Chuỗi 16 Học phần Cơ sở Ngành PTIT đã sẵn sàng",
                content="Khám phá hệ thống học phần Toán cao cấp, Tin học cơ sở C/C++, Toán rời rạc và Cấu trúc dữ liệu & Giải thuật PTIT với giáo trình 3 tuần đầy đủ.",
                action_url="/partners/ptit",
                actor_avatar_url=partner_logo_url("ptit", use_s3=use_s3),
                is_read=False,
                created_at=ANCHOR_DT,
            )
        )

    await session.flush()


async def seed_thesis_defense_dataset(
    session: AsyncSession, *, use_s3: bool = False
) -> None:
    """Seed the complete thesis-defense dataset cleanly & idempotently."""
    logger.info("[THESIS SEED] Starting full 144+ course thesis-defense seed...")
    subject_ids, level_ids = await _upsert_categories(session)
    (
        partner_id_by_slug,
        org_id_by_slug,
        partner_logo_by_slug,
    ) = await _upsert_partners_and_orgs(session, use_s3=use_s3)
    await _upsert_licenses(session, org_id_by_slug)
    learners, instructor_by_partner, ta_ids = await _upsert_users_and_members(
        session, org_id_by_slug, use_s3=use_s3
    )
    course_records, _ = await _upsert_courses_and_specs(
        session,
        subject_ids,
        level_ids,
        partner_id_by_slug,
        org_id_by_slug,
        partner_logo_by_slug,
        instructor_by_partner,
        ta_ids,
        use_s3=use_s3,
    )
    published_courses = [rec for rec in course_records if rec[0].status == "PUBLISHED"]
    await _seed_revenue_and_orders(session, learners, published_courses)
    await _seed_learning_assessments_certs_community(
        session,
        learners,
        published_courses,
        ta_ids,
        instructor_by_partner,
        use_s3=use_s3,
    )
    await seed_full_platform_features(session, use_s3=use_s3)
    logger.info(
        "[THESIS SEED] Completed: %d courses from spec, %d published, %d learners!",
        len(course_records),
        len(published_courses),
        len(learners),
    )
