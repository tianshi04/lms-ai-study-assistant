"""Regression & security tests for Section 3.2 business invariants."""

import base64
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.catalog.domain import (
    Course,
    CourseStatus,
    ItemType,
    LearningItem,
    Lesson,
    SubtitleSource,
    SubtitleTrack,
    SubtitleVerificationStatus,
    WeekModule,
)
from src.modules.certificate.application.certificate_usecase import CertificateUseCase
from src.modules.certificate.domain import (
    DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS,
    FINANCIAL_AID_MAX_CONCURRENT_PENDING,
    FINANCIAL_AID_REAPPLY_COOLDOWN_DAYS,
    FINANCIAL_AID_VALIDITY_DAYS,
    FinancialAidApplication,
    FinancialAidStatus,
    VerifiedCertificate,
    count_unique_meaningful_words,
)
from src.modules.identity.application.enterprise_usecase import EnterpriseLicenseUseCase
from src.modules.identity.application.invitation_usecase import InvitationUseCase
from src.modules.identity.domain import (
    EnterpriseLicense,
    Invitation,
    InvitationStatus,
    InvitationType,
    User,
    UserRole,
)
from src.modules.learning.application.learning_usecase import LearningUseCase
from src.modules.learning.domain import UserLearningStreak
from src.modules.partner.application.partner_usecase import PartnerUseCase
from src.modules.partner.domain import Partner, PartnerStatus
from src.shared.auth import CurrentUser
from src.shared.crypto import generate_partner_key_pair, sign_open_badge_credential


def _make_rich_essay(word_count: int = 160) -> str:
    vocab = [
        "hoc",
        "vien",
        "mong",
        "muon",
        "tham",
        "gia",
        "khoa",
        "lap",
        "trinh",
        "du",
        "lieu",
        "tri",
        "tue",
        "nhan",
        "tao",
        "phat",
        "trien",
        "su",
        "nghiep",
        "cong",
        "nghe",
        "thong",
        "tin",
        "hoan",
        "canh",
        "gia",
        "dinh",
        "kho",
        "khan",
        "nhung",
        "luon",
        "no",
        "luc",
        "ren",
        "luyen",
        "ky",
        "nang",
        "chuyen",
        "mon",
        "thuc",
        "tien",
        "duoc",
        "ung",
        "dung",
        "vao",
        "du",
        "an",
        "cong",
        "dong",
        "va",
        "chia",
        "se",
        "kien",
        "thuc",
    ]
    return " ".join(
        vocab[i % len(vocab)] + str(i // len(vocab) + 1) for i in range(word_count)
    )


def _make_valid_course(status: CourseStatus = CourseStatus.DRAFT) -> Course:
    return Course(
        id="course-1",
        slug="course-1",
        title="Python Mastery",
        description="Complete course",
        partner_name="Partner A",
        partner_logo_url="",
        level="Beginner",
        owner_id="inst-1",
        status=status,
        week_modules=[
            WeekModule(
                id="wm-1",
                week_number=1,
                title="Week 1",
                lessons=[
                    Lesson(
                        id="les-1",
                        title="Lesson 1",
                        items=[
                            LearningItem(
                                id="item-1",
                                title="Intro Video",
                                type=ItemType.VIDEO,
                                estimated_minutes=10,
                                video_url="https://example.com/intro.mp4",
                                subtitle_tracks=[
                                    SubtitleTrack(
                                        id="sub-intro-vi",
                                        language="vi",
                                        label="Tiếng Việt",
                                        vtt_url="https://example.com/intro.vtt",
                                        source=SubtitleSource.MANUAL,
                                        verification_status=SubtitleVerificationStatus.VERIFIED,
                                        is_default=True,
                                    )
                                ],
                            )
                        ],
                    )
                ],
            )
        ],
    )


# ---------------------------------------------------------------------------
# 1. Learning: Phantom enrollment guard & Streak / Velocity anti-cheat
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_get_progress_rejects_nonexistent_course_when_catalog_checked():
    mock_learning_repo = AsyncMock()
    mock_catalog_repo = AsyncMock()
    mock_catalog_repo.get_course_detail.return_value = None

    uc = LearningUseCase(
        repo_factory=lambda _s: mock_learning_repo,
        catalog_repo_factory=lambda _s: mock_catalog_repo,
    )
    learner = CurrentUser(id="user-1", role=UserRole.LEARNER)

    with pytest.raises(ValueError, match="không tồn tại"):
        await uc.get_progress("user-1", "ghost-course", current_user=learner)

    mock_learning_repo.get_progress.assert_not_called()


def test_streak_blocks_backward_timezone_regression():
    streak = UserLearningStreak(
        user_id="user-1",
        current_streak=5,
        longest_streak=5,
        last_active_date=date(2026, 12, 10),
    )
    # Trying to advance with an earlier date (e.g. switching to UTC-11) must be ignored
    advanced = streak.advance_streak(date(2026, 12, 9), "2026-12-10T01:00:00+00:00")
    assert advanced is False
    assert streak.current_streak == 5
    assert streak.last_active_date == date(2026, 12, 10)
    # Travelling westward should not visually wipe out active streak
    assert streak.get_effective_streak(date(2026, 12, 9)) == 5


@pytest.mark.asyncio
async def test_cap_learning_heartbeat_delta_clamps_to_elapsed_time():
    from src.shared.infrastructure.rate_limiter import cap_learning_heartbeat_delta

    fake_redis = AsyncMock()
    now_ts = 1_700_000_010.0
    fake_redis.get.return_value = str(now_ts - 5.0)  # 5s elapsed since last ping
    fake_redis.set.return_value = True

    with (
        patch(
            "src.shared.infrastructure.rate_limiter.get_redis_client",
            return_value=fake_redis,
        ),
        patch("src.shared.infrastructure.rate_limiter.time.time", return_value=now_ts),
    ):
        capped = await cap_learning_heartbeat_delta("user-1", 120)

    # 5s elapsed + 3s clock skew = 8s max, NOT 120s
    assert capped == 8


# ---------------------------------------------------------------------------
# 2. Catalog: Course State Machine Guards
# ---------------------------------------------------------------------------


def test_course_state_machine_blocks_invalid_transitions():
    published = _make_valid_course(status=CourseStatus.PUBLISHED)
    with pytest.raises(ValueError, match="Nháp"):
        published.submit_for_launch()
    with pytest.raises(ValueError, match="đã được xuất bản"):
        published.approve()
    with pytest.raises(ValueError, match="đã xuất bản"):
        published.reject("Bad content")

    draft = _make_valid_course(status=CourseStatus.DRAFT)
    with pytest.raises(ValueError, match="chờ duyệt"):
        draft.reject("Cannot reject draft directly")

    draft.submit_for_launch()
    assert draft.status == CourseStatus.PENDING_REVIEW
    with pytest.raises(ValueError, match="Nháp"):
        draft.submit_for_launch()

    draft.reject("Needs more detail")
    assert draft.status == CourseStatus.REJECTED
    # Rejected course cannot be directly approved without resubmitting
    with pytest.raises(ValueError, match="chờ duyệt"):
        draft.approve()

    draft.submit_for_launch()
    draft.approve()
    assert draft.status == CourseStatus.PUBLISHED


# ---------------------------------------------------------------------------
# 3. Certificate & Financial Aid Lifecycle + Signature + Cascade Revocation
# ---------------------------------------------------------------------------


def test_financial_aid_lifecycle_auto_approve_expiry_and_cooldown():
    base_now = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
    app = FinancialAidApplication(
        id="fa-1",
        user_id="user-1",
        course_id="course-1",
        essay_150_words=_make_rich_essay(),
        status=FinancialAidStatus.PENDING,
        created_at=base_now.isoformat(),
    )

    # Day 10: still pending, deadline countdown updated dynamically
    day_10 = base_now + timedelta(days=10)
    assert app.auto_approve_if_overdue(now=day_10) is False
    assert (
        app.review_deadline_days_left == DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS - 10
    )

    # Day 15: auto-approved with 180-day validity
    day_15 = base_now + timedelta(days=15)
    assert app.auto_approve_if_overdue(now=day_15) is True
    assert app.status == FinancialAidStatus.AUTO_APPROVED
    assert app.is_currently_valid(now=day_15 + timedelta(days=100)) is True
    assert (
        app.is_currently_valid(
            now=day_15 + timedelta(days=FINANCIAL_AID_VALIDITY_DAYS + 1)
        )
        is False
    )

    # Rejection cooldown (14 days)
    rej_app = FinancialAidApplication(
        id="fa-2",
        user_id="user-1",
        course_id="course-2",
        essay_150_words=_make_rich_essay(),
        status=FinancialAidStatus.PENDING,
        created_at=base_now.isoformat(),
    )
    rej_app.review(is_approved=False, now=base_now)
    with pytest.raises(ValueError, match="chờ thêm"):
        rej_app.resubmit(_make_rich_essay(), now=base_now + timedelta(days=5))

    # After 14 days, resubmission succeeds
    rej_app.resubmit(
        _make_rich_essay(),
        now=base_now + timedelta(days=FINANCIAL_AID_REAPPLY_COOLDOWN_DAYS + 1),
    )
    assert rej_app.status == FinancialAidStatus.PENDING
    assert rej_app.rejected_at is None


@pytest.mark.asyncio
async def test_apply_financial_aid_blocks_spam_draft_and_concurrent_cap():
    mock_repo = AsyncMock()
    mock_repo.get_course_status.return_value = "PUBLISHED"
    mock_repo.is_financial_aid_enabled.return_value = True
    mock_repo.get_financial_aid.return_value = None
    mock_repo.list_financial_aids_by_user.return_value = []

    uc = CertificateUseCase(repo=mock_repo)

    # 1. Repetition spam ("hoc " * 160 has 1 unique word < 40)
    spam_essay = "hoc " * 160
    assert count_unique_meaningful_words(spam_essay) == 1
    app, err = await uc.apply_financial_aid("u1", "c1", spam_essay)
    assert app is None
    assert "lặp lại" in err

    # 2. DRAFT course rejected
    mock_repo.get_course_status.return_value = "DRAFT"
    app, err = await uc.apply_financial_aid("u1", "c1", _make_rich_essay())
    assert app is None
    assert "PUBLISHED" in err

    # 3. Max concurrent pending cap (3)
    mock_repo.get_course_status.return_value = "PUBLISHED"
    mock_repo.list_financial_aids_by_user.return_value = [
        FinancialAidApplication(
            id=f"fa-{i}",
            user_id="u1",
            course_id=f"other-course-{i}",
            essay_150_words=_make_rich_essay(),
            status=FinancialAidStatus.PENDING,
        )
        for i in range(FINANCIAL_AID_MAX_CONCURRENT_PENDING)
    ]
    app, err = await uc.apply_financial_aid("u1", "c-new", _make_rich_essay())
    assert app is None
    assert str(FINANCIAL_AID_MAX_CONCURRENT_PENDING) in err


@pytest.mark.asyncio
async def test_revoke_course_certificate_cascades_to_specialization():
    course_cert = VerifiedCertificate(
        certificate_id="CERT-AAA11111",
        user_id="u1",
        course_id="c1",
        learner_name="Learner",
        course_title="Course 1",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="01/01/2026",
        verification_url="/verify/CERT-AAA11111",
        qr_code_url="",
        open_badge_jws="",
    )
    spec_cert = VerifiedCertificate(
        certificate_id="CERT-SPEC-11111111",
        user_id="u1",
        course_id="spec:spec-1",
        specialization_id="spec-1",
        learner_name="Learner",
        course_title="Spec 1",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="2026-01-01",
        verification_url="/verify/CERT-SPEC-11111111",
        qr_code_url="",
        open_badge_jws="",
    )

    mock_repo = AsyncMock()
    mock_repo.get_certificate_by_id.return_value = course_cert
    mock_repo.list_specialization_ids_containing_course.return_value = ["spec-1"]
    mock_repo.get_certificates_by_user.return_value = [course_cert, spec_cert]
    mock_repo.save_certificate.side_effect = lambda c: c

    uc = CertificateUseCase(repo=mock_repo)
    admin = CurrentUser(id="admin-1", role=UserRole.ADMIN)

    ok, _msg = await uc.revoke_certificate(
        "CERT-AAA11111", "Plagiarism", current_user=admin
    )
    assert ok is True
    assert course_cert.is_revoked is True
    assert spec_cert.is_revoked is True
    assert "CERT-AAA11111" in spec_cert.revoked_reason


@pytest.mark.asyncio
async def test_verify_certificate_public_detects_tampered_rsa_signature():
    pub_pem, enc_priv_pem = generate_partner_key_pair()
    badge_jws = sign_open_badge_credential(
        {
            "id": "https://lms.local/verify/CERT-SIGN1234",
            "issuer": {"id": "https://lms.local/partners/p"},
            "validFrom": "2026-01-01T00:00:00+00:00",
            "credentialSubject": {"id": "urn:uuid:learner-a"},
        },
        enc_priv_pem,
    )
    valid_cert = VerifiedCertificate(
        certificate_id="CERT-SIGN1234",
        user_id="u1",
        course_id="c1",
        learner_name="Learner A",
        course_title="Course 1",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="01/01/2026",
        verification_url="/verify/CERT-SIGN1234",
        qr_code_url="",
        open_badge_jws=badge_jws,
    )

    mock_repo = AsyncMock()
    mock_repo.get_certificate_by_id.return_value = valid_cert
    mock_repo.get_course_partner_public_keys.return_value = [pub_pem]

    uc = CertificateUseCase(repo=mock_repo)
    ok, _cert, _msg = await uc.verify_certificate_public("CERT-SIGN1234")
    assert ok is True

    # Replace the signed payload while keeping the original signature
    header, _payload, signature = badge_jws.split(".")
    forged = base64.urlsafe_b64encode(b'{"sub":"attacker"}').decode().rstrip("=")
    valid_cert.open_badge_jws = f"{header}.{forged}.{signature}"
    ok_tampered, _cert2, msg_tampered = await uc.verify_certificate_public(
        "CERT-SIGN1234"
    )
    assert ok_tampered is False
    assert "Chữ ký số" in msg_tampered


# ---------------------------------------------------------------------------
# 4. Identity & Partner: Seat Normalization, Revocation Bypass, Seat Switch Leak, Partner Status
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_revoke_enterprise_seat_ignores_caller_course_id_bypass():
    learner = User(
        id="u1",
        email="u1@corp.com",
        password_hash="x",
        full_name="User 1",
        role=UserRole.LEARNER,
        enterprise_seat_key="CORP-KEY",
        seat_assigned_at=datetime.now(UTC).isoformat(),
    )
    lic = EnterpriseLicense(
        key="CORP-KEY",
        partner_name="Corp",
        total_seats=10,
        used_seats=1,
        is_active=True,
        organization_id="org-1",
    )

    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id.return_value = learner
    mock_lic_repo = AsyncMock()
    mock_lic_repo.get_by_key.return_value = lic
    mock_learning_repo = AsyncMock()
    # User has 50% progress in another course (>= 20% blocks revocation within 30 days)
    mock_learning_repo.get_user_progress_summaries.return_value = {"u1": (1, 50.0)}

    uc = EnterpriseLicenseUseCase(learning_repo_factory=lambda _s: mock_learning_repo)
    admin = CurrentUser(id="admin-1", role=UserRole.ADMIN)

    with (
        patch(
            "src.modules.identity.application.enterprise_usecase.repo_module.IdentityRepository",
            return_value=mock_user_repo,
        ),
        patch(
            "src.modules.identity.application.enterprise_usecase.repo_module.EnterpriseLicenseRepository",
            return_value=mock_lic_repo,
        ),
    ):
        ok, _msg = await uc.revoke_enterprise_seat(
            "u1", course_id="unenrolled-course-0-percent", current_user=admin
        )

    assert ok is False
    mock_learning_repo.get_progress.assert_not_called()
    mock_learning_repo.get_user_progress_summaries.assert_awaited_once_with(["u1"])


@pytest.mark.asyncio
async def test_accept_enterprise_invitation_decrements_old_seat_on_switch():
    inv = Invitation(
        id="inv-1",
        type=InvitationType.ENTERPRISE_SEAT,
        status=InvitationStatus.PENDING,
        inviter_id="admin-1",
        inviter_name="Admin",
        inviter_email="admin@corp.com",
        invitee_email="u1@corp.com",
        target_id="NEW-KEY",
        target_name="New Corp",
        role_id="",
        token_hash="hash-1",
        expires_at=(datetime.now(UTC) + timedelta(days=7)).isoformat(),
    )
    user = User(
        id="u1",
        email="u1@corp.com",
        password_hash="x",
        full_name="User 1",
        role=UserRole.LEARNER,
        enterprise_seat_key="OLD-KEY",
    )
    new_lic = EnterpriseLicense(
        key="NEW-KEY",
        partner_name="New Corp",
        total_seats=10,
        used_seats=2,
        is_active=True,
    )

    mock_inv_repo = AsyncMock()
    mock_inv_repo.get_by_id.return_value = inv
    mock_inv_repo.save.side_effect = lambda x: x
    mock_lic_repo = AsyncMock()
    mock_lic_repo.get_by_key.return_value = new_lic
    mock_lic_repo.increment_enterprise_seat.return_value = True
    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id.return_value = user

    uc = InvitationUseCase()
    current = CurrentUser(id="u1", email="u1@corp.com", role=UserRole.LEARNER)

    with (
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.InvitationRepository",
            return_value=mock_inv_repo,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.EnterpriseLicenseRepository",
            return_value=mock_lic_repo,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.IdentityRepository",
            return_value=mock_user_repo,
        ),
    ):
        _inv_dict, ok, _msg = await uc.respond_to_invitation(
            "inv-1", action="INVITATION_ACTION_ACCEPT", current_user=current
        )

    assert ok is True
    mock_lic_repo.increment_enterprise_seat.assert_awaited_once_with("NEW-KEY")
    mock_lic_repo.decrement_enterprise_seat.assert_awaited_once_with("OLD-KEY")
    assert user.enterprise_seat_key == "NEW-KEY"


@pytest.mark.asyncio
async def test_partner_suspend_and_activate_status():
    partner = Partner(id="p-1", name="Acme", slug="acme")
    assert partner.status == PartnerStatus.ACTIVE.value

    mock_repo = AsyncMock()
    mock_repo.get_by_id.return_value = partner
    mock_repo.update.side_effect = lambda p: p

    uc = PartnerUseCase(repo=mock_repo)
    admin = CurrentUser(id="admin-1", role=UserRole.ADMIN)

    suspended = await uc.set_partner_status("p-1", "SUSPENDED", current_user=admin)
    assert suspended.status == PartnerStatus.SUSPENDED.value

    activated = await uc.set_partner_status("p-1", "ACTIVE", current_user=admin)
    assert activated.status == PartnerStatus.ACTIVE.value

    with pytest.raises(ValueError, match="không hợp lệ"):
        await uc.set_partner_status("p-1", "INVALID", current_user=admin)


@pytest.mark.asyncio
async def test_verify_specialization_certificate_uses_specialization_keys():
    pub_pem, enc_priv_pem = generate_partner_key_pair()
    badge_jws = sign_open_badge_credential(
        {
            "id": "https://lms.local/verify/CERT-SPEC-99999999",
            "issuer": {"id": "https://lms.local/partners/p"},
            "validFrom": "2026-01-01T00:00:00+00:00",
            "credentialSubject": {"id": "urn:uuid:learner-a"},
        },
        enc_priv_pem,
    )
    spec_cert = VerifiedCertificate(
        certificate_id="CERT-SPEC-99999999",
        user_id="u1",
        course_id="spec:spec-1",
        specialization_id="spec-1",
        learner_name="Learner A",
        course_title="Spec 1",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="2026-01-01",
        verification_url="/verify/CERT-SPEC-99999999",
        qr_code_url="",
        open_badge_jws=badge_jws,
    )

    mock_repo = AsyncMock()
    mock_repo.get_certificate_by_id.return_value = spec_cert
    mock_repo.get_specialization_partner_public_keys.return_value = [pub_pem]

    uc = CertificateUseCase(repo=mock_repo)
    ok, _cert, _msg = await uc.verify_certificate_public("CERT-SPEC-99999999")
    assert ok is True
    mock_repo.get_specialization_partner_public_keys.assert_awaited_once_with("spec-1")
    mock_repo.get_course_partner_public_keys.assert_not_called()


@pytest.mark.asyncio
async def test_apply_financial_aid_canonicalizes_slug_to_course_id():
    mock_repo = AsyncMock()
    mock_repo.get_course_details_by_id_or_slug.return_value = (
        "canonical-course-id",
        "Python 101",
        "Partner",
        "",
    )
    mock_repo.get_course_status.return_value = "PUBLISHED"
    mock_repo.is_financial_aid_enabled.return_value = True
    mock_repo.get_financial_aid.return_value = None
    mock_repo.list_financial_aids_by_user.return_value = []
    mock_repo.save_financial_aid.side_effect = lambda a: a

    uc = CertificateUseCase(repo=mock_repo)
    saved, err = await uc.apply_financial_aid(
        "u1", "python-101-slug", _make_rich_essay()
    )
    assert err == ""
    assert saved is not None
    assert saved.course_id == "canonical-course-id"
    mock_repo.get_financial_aid.assert_awaited_once_with("u1", "canonical-course-id")


@pytest.mark.asyncio
async def test_suspended_partner_blocked_on_seat_redemption_and_invitation():
    user = User(
        id="u1",
        email="u1@corp.com",
        password_hash="x",
        full_name="User 1",
        role=UserRole.LEARNER,
    )
    lic = EnterpriseLicense(
        key="CORP-SUSP",
        partner_name="Suspended Corp",
        total_seats=10,
        used_seats=0,
        is_active=True,
        organization_id="p-susp",
    )

    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id.return_value = user
    mock_lic_repo = AsyncMock()
    mock_lic_repo.get_by_key.return_value = lic
    mock_lic_repo.is_partner_suspended.return_value = True

    ent_uc = EnterpriseLicenseUseCase()
    with (
        patch(
            "src.modules.identity.application.enterprise_usecase.repo_module.IdentityRepository",
            return_value=mock_user_repo,
        ),
        patch(
            "src.modules.identity.application.enterprise_usecase.repo_module.EnterpriseLicenseRepository",
            return_value=mock_lic_repo,
        ),
    ):
        ok, msg = await ent_uc.assign_enterprise_seat("u1", "corp-susp")
    assert ok is False
    assert "tạm khóa" in msg
    mock_lic_repo.increment_enterprise_seat.assert_not_called()

    inv = Invitation(
        id="inv-susp",
        type=InvitationType.ENTERPRISE_SEAT,
        status=InvitationStatus.PENDING,
        inviter_id="admin-1",
        inviter_name="Admin",
        inviter_email="admin@corp.com",
        invitee_email="u1@corp.com",
        target_id="corp-susp",
        target_name="Suspended Corp",
        role_id="",
        token_hash="hash-susp",
        expires_at=(datetime.now(UTC) + timedelta(days=7)).isoformat(),
    )
    mock_inv_repo = AsyncMock()
    mock_inv_repo.get_by_id.return_value = inv

    inv_uc = InvitationUseCase()
    current = CurrentUser(id="u1", email="u1@corp.com", role=UserRole.LEARNER)
    with (
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.InvitationRepository",
            return_value=mock_inv_repo,
        ),
        patch(
            "src.modules.identity.application.invitation_usecase.repo_module.EnterpriseLicenseRepository",
            return_value=mock_lic_repo,
        ),
    ):
        _inv_dict, ok_inv, msg_inv = await inv_uc.respond_to_invitation(
            "inv-susp", action="INVITATION_ACTION_ACCEPT", current_user=current
        )
    assert ok_inv is False
    assert "tạm khóa" in msg_inv
    mock_lic_repo.increment_enterprise_seat.assert_not_called()


@pytest.mark.asyncio
async def test_access_policy_blocks_suspended_partner_and_expired_financial_aid():
    from src.shared.access_policy import AccessPolicyService

    learner = User(
        id="u1",
        email="u1@corp.com",
        password_hash="x",
        full_name="User 1",
        role=UserRole.LEARNER,
        enterprise_seat_key="CORP-KEY",
    )
    lic_model = SimpleNamespace(
        key="CORP-KEY",
        partner_name="Suspended Corp",
        organization_id="p-susp",
        total_seats=10,
        used_seats=1,
        is_active=True,
        scope_type="ALL_COURSES",
        allowed_course_ids=[],
    )
    expired_fa = FinancialAidApplication(
        id="fa-exp",
        user_id="u1",
        course_id="c1",
        essay_150_words=_make_rich_essay(),
        status=FinancialAidStatus.APPROVED,
        approved_at=(datetime.now(UTC) - timedelta(days=200)).isoformat(),
        expires_at=(datetime.now(UTC) - timedelta(days=20)).isoformat(),
    )

    # Mock session execute calls:
    # 1. course metadata + staff check -> course owned by p-susp, not staff
    # 2. org membership check -> none
    # 3. license lookup -> lic_model
    # 4. partner status lookup -> "SUSPENDED"
    res_course = MagicMock()
    res_course.first.return_value = ("c1", "p-susp", "p-susp", False)
    res_org_mem = MagicMock()
    res_org_mem.all.return_value = []
    res_lic = MagicMock()
    res_lic.scalar_one_or_none.return_value = lic_model
    res_susp = MagicMock()
    res_susp.scalar_one_or_none.return_value = "SUSPENDED"

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(
        side_effect=[res_course, res_org_mem, res_lic, res_susp]
    )

    mock_id_repo = AsyncMock()
    mock_id_repo.get_by_id.return_value = learner
    mock_pay_repo = AsyncMock()
    mock_pay_repo.get_active_subscription.return_value = None
    mock_pay_repo.has_active_purchase.return_value = False
    mock_cert_repo = AsyncMock()
    mock_cert_repo.list_financial_aids_by_user.return_value = [expired_fa]

    with (
        patch(
            "src.modules.identity.infrastructure.repository.IdentityRepository",
            return_value=mock_id_repo,
        ),
        patch(
            "src.modules.payment.infrastructure.repository.PaymentRepository",
            return_value=mock_pay_repo,
        ),
        patch(
            "src.modules.certificate.infrastructure.repository.CertificateRepository",
            return_value=mock_cert_repo,
        ),
    ):
        allowed, err = await AccessPolicyService.verify_paid_access(
            mock_session, "u1", "c1"
        )

    assert allowed is False
    assert "Audit Mode" in err


@pytest.mark.asyncio
async def test_delete_course_blocks_when_enrollments_exist():
    from src.modules.catalog.infrastructure.repository import (
        SQLAlchemyCatalogRepository,
    )

    draft_course = SimpleNamespace(id="c1", status=CourseStatus.DRAFT)
    res_course = MagicMock()
    res_course.scalar_one_or_none.return_value = draft_course
    res_enrollment = MagicMock()
    res_enrollment.scalar_one_or_none.return_value = "lp-1"

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(side_effect=[res_course, res_enrollment])

    repo = SQLAlchemyCatalogRepository(mock_session)
    repo.get_course_id_by_slug_or_id = AsyncMock(return_value="c1")  # type: ignore[method-assign]

    with pytest.raises(ValueError, match="ghi danh"):
        await repo.delete_course("c1")
    mock_session.delete.assert_not_called()


@pytest.mark.asyncio
async def test_delete_partner_deactivates_linked_licenses():
    from src.modules.partner.infrastructure.repository import (
        SQLAlchemyPartnerRepository,
    )

    partner_model = SimpleNamespace(id="p-1", name="Acme")
    res_partner = MagicMock()
    res_partner.scalar_one_or_none.return_value = partner_model
    res_update = MagicMock()

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(side_effect=[res_partner, res_update])

    repo = SQLAlchemyPartnerRepository(mock_session)
    deleted = await repo.delete("p-1")

    assert deleted is True
    assert mock_session.execute.await_count == 2  # SELECT partner + UPDATE licenses
    mock_session.delete.assert_awaited_once_with(partner_model)


@pytest.mark.asyncio
async def test_save_certificate_recovers_from_integrity_error_race():
    from sqlalchemy.exc import IntegrityError

    from src.modules.certificate.infrastructure.repository import CertificateRepository

    existing_cert = VerifiedCertificate(
        certificate_id="CERT-WIN11111",
        user_id="u1",
        course_id="c1",
        learner_name="Learner",
        course_title="Course",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="01/01/2026",
        verification_url="/verify/CERT-WIN11111",
        qr_code_url="",
        open_badge_jws="",
    )
    racing_cert = VerifiedCertificate(
        certificate_id="CERT-LOSE2222",
        user_id="u1",
        course_id="c1",
        learner_name="Learner",
        course_title="Course",
        partner_name="Partner",
        partner_logo_url="",
        issue_date="01/01/2026",
        verification_url="/verify/CERT-LOSE2222",
        qr_code_url="",
        open_badge_jws="",
    )

    res_none = MagicMock()
    res_none.scalar_one_or_none.return_value = None

    nested_cm = AsyncMock()
    nested_cm.__aenter__.return_value = None
    nested_cm.__aexit__.return_value = False

    mock_session = AsyncMock()
    mock_session.execute = AsyncMock(return_value=res_none)
    mock_session.begin_nested = MagicMock(return_value=nested_cm)
    mock_session.add = MagicMock()
    mock_session.flush = AsyncMock(
        side_effect=IntegrityError("INSERT", {}, Exception("duplicate key"))
    )

    repo = CertificateRepository(mock_session)
    repo.get_certificate = AsyncMock(return_value=existing_cert)  # type: ignore[method-assign]

    saved = await repo.save_certificate(racing_cert)
    assert saved.certificate_id == "CERT-WIN11111"
