import asyncio
import hashlib
import inspect
import logging
import re
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from uuid6 import uuid7

from src.modules.catalog.domain import ICatalogRepository
from src.modules.certificate.domain import (
    CERTIFICATE_PDF_FILENAME_TEMPLATE,
    CERTIFICATE_PDF_ID_REGEX,
    DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS,
    FINANCIAL_AID_MAX_CONCURRENT_PENDING,
    FINANCIAL_AID_MIN_UNIQUE_WORDS,
    MIN_FINANCIAL_AID_ESSAY_WORDS,
    AdminCertificatesPage,
    AdminCertificateStats,
    AdminCertificateTrendPoint,
    CertificateIssuedDomainEvent,
    CertificateNotFoundError,
    CertificatePdfRenderInput,
    CertificateRevokedError,
    FinancialAidApplication,
    FinancialAidReviewedDomainEvent,
    FinancialAidStatus,
    ICertificateAssetLoader,
    ICertificatePdfRenderer,
    ICertificateRepository,
    InvalidCertificateIdError,
    OrganizationCertificateStats,
    VerifiedCertificate,
    count_unique_meaningful_words,
    count_words,
)
from src.modules.certificate.infrastructure.repository import CertificateRepository
from src.modules.identity.domain import IOrganizationRepository
from src.shared.auth import CurrentUser
from src.shared.config import settings
from src.shared.crypto import verify_open_badges_signature
from src.shared.domain import (
    ADMIN_PAGE_SIZE_DEFAULT,
    ADMIN_REQUIRED_MESSAGE,
    build_trend_window,
    normalize_admin_paging,
    normalize_admin_search,
    normalize_trend_days,
)
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.event_bus import EventBus
from src.shared.permissions import (
    OrgPermission,
    enforce_strict_organization_permission,
)

logger = logging.getLogger(__name__)


class CertificateUseCase:
    def __init__(
        self,
        repo: ICertificateRepository | None = None,
        repo_factory: Callable[[Any], ICertificateRepository] | None = None,
        pdf_renderer: ICertificatePdfRenderer | None = None,
        asset_loader: ICertificateAssetLoader | None = None,
        catalog_repo: ICatalogRepository | None = None,
        catalog_repo_factory: Callable[[Any], ICatalogRepository] | None = None,
        org_repo_factory: Callable[[Any], IOrganizationRepository] | None = None,
    ) -> None:
        self._repo = repo
        self._repo_factory = repo_factory
        self._pdf_renderer = pdf_renderer
        self._asset_loader = asset_loader
        self._catalog_repo = catalog_repo
        self._catalog_repo_factory = catalog_repo_factory
        self._org_repo_factory = org_repo_factory

    def _get_catalog_repo(self, session: Any) -> ICatalogRepository:
        if self._catalog_repo is not None:
            return self._catalog_repo
        if self._catalog_repo_factory is not None:
            return self._catalog_repo_factory(session)
        msg = "CertificateUseCase requires catalog_repo_factory to be configured at the composition root."
        raise RuntimeError(msg)

    def _verify_admin(self, current_user: CurrentUser | None) -> None:
        if current_user is not None and not current_user.is_admin:
            raise PermissionError(
                "Yêu cầu quyền Quản trị viên (Admin) để thực hiện thao tác này."
            )

    def _get_repo(self, session: Any) -> ICertificateRepository:
        if self._repo is not None:
            return self._repo
        if self._repo_factory is not None:
            return self._repo_factory(session)
        return CertificateRepository(session)

    async def apply_financial_aid(
        self, user_id: str, course_id: str, essay_150_words: str
    ) -> tuple[FinancialAidApplication | None, str]:
        words = count_words(essay_150_words)
        if words < MIN_FINANCIAL_AID_ESSAY_WORDS:
            logger.warning(
                "User %s attempted to apply financial aid for course %s with short essay",
                user_id,
                course_id,
            )
            return (
                None,
                f"Bài luận hỗ trợ tài chính chưa đủ độ dài tối thiểu (Hiện tại {words}/{MIN_FINANCIAL_AID_ESSAY_WORDS} từ). Vui lòng chia sẻ chi tiết hơn về hoàn cảnh và mục tiêu học tập.",
            )

        unique_words = count_unique_meaningful_words(essay_150_words)
        if unique_words < FINANCIAL_AID_MIN_UNIQUE_WORDS:
            logger.warning(
                "User %s attempted to apply financial aid for course %s with low-diversity essay (%s unique words)",
                user_id,
                course_id,
                unique_words,
            )
            return (
                None,
                f"Bài luận hỗ trợ tài chính có quá nhiều từ lặp lại (Hiện tại {unique_words}/{FINANCIAL_AID_MIN_UNIQUE_WORDS} từ phân biệt). Vui lòng trình bày nội dung chân thực và chi tiết hơn.",
            )

        async with async_session_scope() as session:
            repo = self._get_repo(session)

            # Resolve slug -> canonical course_id so cooldown/uniqueness & access_policy use one canonical key
            canonical_course_id = course_id
            if hasattr(repo, "get_course_details_by_id_or_slug"):
                details_res = repo.get_course_details_by_id_or_slug(course_id)
                details = (
                    await details_res
                    if inspect.isawaitable(details_res)
                    else details_res
                )
                if (
                    isinstance(details, tuple)
                    and len(details) >= 1
                    and isinstance(details[0], str)
                    and details[0].strip()
                ):
                    canonical_course_id = details[0].strip()

            # Verify course exists and is PUBLISHED
            if hasattr(repo, "get_course_status"):
                status_res = repo.get_course_status(canonical_course_id)
                course_status = (
                    await status_res if inspect.isawaitable(status_res) else status_res
                )
                if course_status is None:
                    return None, f"Khóa học '{course_id}' không tồn tại."
                if str(course_status).upper() != "PUBLISHED":
                    return (
                        None,
                        "Chỉ có thể nộp đơn Hỗ trợ Tài chính cho khóa học đã xuất bản (PUBLISHED).",
                    )

            # BR_FAID_003: Check if course has financial_aid_enabled
            if hasattr(repo, "is_financial_aid_enabled"):
                res = repo.is_financial_aid_enabled(canonical_course_id)
                is_enabled = await res if inspect.isawaitable(res) else bool(res)
                if not is_enabled:
                    logger.warning(
                        "User %s attempted to apply financial aid for course %s where aid is disabled",
                        user_id,
                        canonical_course_id,
                    )
                    return (
                        None,
                        "Khóa học này đã bị tắt tính năng Hỗ trợ Tài chính (BR_FAID_003). Vui lòng đăng ký trực tiếp hoặc nâng cấp Paid Mode.",
                    )

            existing = await repo.get_financial_aid(user_id, canonical_course_id)
            if existing and existing.prevents_resubmission:
                return existing, ""

            # Enforce max concurrent PENDING financial aid applications per user
            user_apps = await repo.list_financial_aids_by_user(user_id)
            pending_count = sum(
                1
                for a in user_apps
                if a.status == FinancialAidStatus.PENDING
                and a.course_id != canonical_course_id
            )
            if pending_count >= FINANCIAL_AID_MAX_CONCURRENT_PENDING:
                return (
                    None,
                    f"Bạn chỉ được có tối đa {FINANCIAL_AID_MAX_CONCURRENT_PENDING} đơn Hỗ trợ Tài chính đang chờ duyệt cùng lúc.",
                )

            if existing:
                try:
                    existing.resubmit(essay_150_words)
                except ValueError as exc:
                    return None, str(exc)
                saved = await repo.save_financial_aid(existing)
                logger.info(
                    "User %s resubmitted financial aid for course %s",
                    user_id,
                    canonical_course_id,
                )
                return saved, ""

            app_id = f"faid_{uuid7().hex}"
            application = FinancialAidApplication(
                id=app_id,
                user_id=user_id,
                course_id=canonical_course_id,
                essay_150_words=essay_150_words,
                status=FinancialAidStatus.PENDING,
                review_deadline_days_left=DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS,
                created_at=datetime.now(UTC).isoformat(),
            )

            saved = await repo.save_financial_aid(application)
            logger.info(
                "User %s applied financial aid for course %s",
                user_id,
                canonical_course_id,
            )
            return saved, ""

    async def _check_auto_approve(
        self, app: FinancialAidApplication | None, repo: ICertificateRepository
    ) -> FinancialAidApplication | None:
        if app and app.auto_approve_if_overdue():
            return await repo.save_financial_aid(app)
        return app

    async def get_financial_aid_status(
        self, user_id: str, course_id: str
    ) -> FinancialAidApplication | None:
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            canonical_course_id = course_id
            if course_id and hasattr(repo, "get_course_details_by_id_or_slug"):
                details_res = repo.get_course_details_by_id_or_slug(course_id)
                details = (
                    await details_res
                    if inspect.isawaitable(details_res)
                    else details_res
                )
                if (
                    isinstance(details, tuple)
                    and len(details) >= 1
                    and isinstance(details[0], str)
                    and details[0].strip()
                ):
                    canonical_course_id = details[0].strip()
            app = await repo.get_financial_aid(user_id, canonical_course_id)
            return await self._check_auto_approve(app, repo)

    async def list_my_financial_aids(
        self, user_id: str
    ) -> list[FinancialAidApplication]:
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            apps = await repo.list_financial_aids_by_user(user_id)
            checked_apps = []
            for a in apps:
                checked = await self._check_auto_approve(a, repo)
                if checked:
                    checked_apps.append(checked)
            return checked_apps

    async def list_financial_aid_applications(
        self,
        course_id: str | None = None,
        status: str | None = None,
        current_user: CurrentUser | None = None,
    ) -> list[FinancialAidApplication]:
        if current_user is not None and not (
            current_user.is_admin or current_user.is_instructor
        ):
            raise PermissionError(
                "Yêu cầu quyền Giảng viên hoặc Quản trị viên để xem danh sách hỗ trợ tài chính."
            )
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            owned_course_ids: set[str] | None = None
            if current_user is not None and not current_user.is_admin:
                catalog_repo = self._get_catalog_repo(session)
                owned_courses, _ = await catalog_repo.list_instructor_courses(
                    current_user.id, page_size=200
                )
                owned_course_ids = {c.id for c in owned_courses}
                if course_id and course_id not in owned_course_ids:
                    raise PermissionError(
                        "Bạn không có quyền xem đơn hỗ trợ tài chính của khóa học này."
                    )

            apps = await repo.list_financial_aids(course_id=course_id, status=status)
            if owned_course_ids is not None:
                apps = [a for a in apps if a.course_id in owned_course_ids]
            checked_apps = []
            for a in apps:
                checked = await self._check_auto_approve(a, repo)
                if checked:
                    checked_apps.append(checked)
            return checked_apps

    async def review_financial_aid_application(
        self,
        application_id: str,
        is_approved: bool,
        current_user: CurrentUser | None = None,
    ) -> tuple[FinancialAidApplication | None, str]:
        if current_user is not None and not (
            current_user.is_admin or current_user.is_instructor
        ):
            raise PermissionError(
                "Yêu cầu quyền Giảng viên hoặc Quản trị viên để xét duyệt hỗ trợ tài chính."
            )
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            app = await repo.get_financial_aid_by_id(application_id)
            if not app:
                return None, "Không tìm thấy đơn nộp Hỗ trợ tài chính"

            if current_user is not None and not current_user.is_admin:
                catalog_repo = self._get_catalog_repo(session)
                course = await catalog_repo.get_course_detail(app.course_id)
                is_owner = course is not None and (
                    course.owner_id == current_user.id
                    or current_user.id in (course.co_instructor_ids or [])
                )
                if not is_owner:
                    raise PermissionError(
                        "Bạn không có quyền xét duyệt đơn hỗ trợ tài chính cho khóa học này."
                    )

            app.review(is_approved)
            updated_app = await repo.save_financial_aid(app)
            logger.info(
                "Financial aid %s was reviewed (Approved: %s)",
                application_id,
                is_approved,
            )

        # Trigger domain event AFTER DB commit
        await EventBus.publish(
            FinancialAidReviewedDomainEvent(
                application_id=updated_app.id,
                user_id=updated_app.user_id,
                course_id=updated_app.course_id,
                is_approved=is_approved,
                status="APPROVED" if is_approved else "REJECTED",
                notes="",
            )
        )

        return updated_app, ""

    async def get_verified_certificate(
        self, user_id: str, course_id: str
    ) -> tuple[VerifiedCertificate | None, str]:
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            (
                real_course_id,
                course_title,
                partner_name,
                partner_logo_url,
            ) = await repo.get_course_details_by_id_or_slug(course_id)

            cert = await repo.get_certificate(user_id, real_course_id)
            if cert:
                if cert.is_revoked:
                    return (
                        None,
                        f"Chứng chỉ của bạn cho khóa học này đã bị thu hồi. Lý do: {cert.revoked_reason or 'Vi phạm quy định hệ thống'}.",
                    )
                return cert, ""

            # BR_ACCESS_001 & BR_CERT_001: Audit Mode users must NOT receive Verified Certificates
            if (
                self._repo is None
                and "CertificateRepository" in repo.__class__.__name__
            ):
                from src.shared.access_policy import AccessPolicyService

                is_paid, access_err = await AccessPolicyService.verify_paid_access(
                    session, user_id, real_course_id
                )
                if not is_paid:
                    logger.warning(
                        "Blocked certificate issuance for Audit Mode user %s on course %s",
                        user_id,
                        real_course_id,
                    )
                    return (
                        None,
                        access_err
                        or "Tài khoản đang ở chế độ Audit Mode (Miễn phí). Vui lòng nâng cấp Paid Mode để nhận Chứng chỉ Xác thực.",
                    )

            # BR_CERT_001: Check if user has reached 100% progress in course
            current_percent = await repo.get_learning_progress_percent(
                user_id, real_course_id
            )
            if current_percent < 100.0:
                logger.warning(
                    "User %s failed to get certificate for course %s: Progress %s < 100",
                    user_id,
                    real_course_id,
                    current_percent,
                )
                return (
                    None,
                    f"Chưa đủ điều kiện nhận chứng chỉ: Tiến độ khóa học phải đạt 100% (Hiện tại {current_percent}%).",
                )

            # BR_CERT_001 & BR_PEER_005: Check required graded items and pending appeals
            (
                is_eligible,
                err_msg,
            ) = await repo.check_graded_items_and_appeals_eligibility(
                user_id, real_course_id
            )
            if not is_eligible:
                logger.warning(
                    "User %s failed to get certificate for course %s: %s",
                    user_id,
                    real_course_id,
                    err_msg,
                )
                return None, err_msg

            email, full_name = await repo.get_user_identity_info(user_id)

            learner_name = full_name or "Học viên Coursera"

            # Generate new certificate dynamically with REAL database metadata
            cert_id = f"CERT-{uuid7().hex[-10:].upper()}"
            issue_date = datetime.now(UTC).strftime("%d/%m/%Y")
            verification_url = f"/verify/{cert_id}"
            qr_code_url = f"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='150' height='150' viewBox='0 0 150 150'><rect width='150' height='150' fill='%23ffffff'/><text x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' font-size='12' fill='%230056D2'>QR:{cert_id}</text></svg>"

            open_badges = {
                "@context": "https://w3id.org/openbadges/v2",
                "type": "Assertion",
                "id": f"https://coursera.org/verify/{cert_id}",
                "recipient": {
                    "type": "email",
                    "hashed": True,
                    "identity": f"sha256${hashlib.sha256(email.encode('utf-8')).hexdigest()}",
                },
                "issuedOn": datetime.now(UTC).isoformat(),
                "badge": {
                    "type": "BadgeClass",
                    "id": f"https://coursera.org/courses/{course_id}",
                    "name": f"Verified Certificate: {course_title}",
                    "description": f"Chứng nhận xác thực hoàn thành khóa học {course_title}",
                    "image": qr_code_url,
                    "criteria": f"https://coursera.org/courses/{course_id}",
                    "issuer": {
                        "type": "Issuer",
                        "id": "https://coursera.org",
                        "name": f"{partner_name} & Coursera Partner",
                        "url": "https://coursera.org",
                        "email": "verify@coursera.org",
                    },
                },
                "verification": {"type": "hosted"},
            }

            # Sign OpenBadges assertion with Partner's encrypted ECDSA P-256 private key when available
            try:
                from src.shared.crypto import sign_open_badges_assertion

                enc_priv_pem = await repo.get_course_partner_encrypted_private_key(
                    real_course_id
                )
                if enc_priv_pem:
                    open_badges = sign_open_badges_assertion(open_badges, enc_priv_pem)
            except Exception as sign_exc:  # noqa: BLE001
                logger.error(
                    "Could not ECDSA-sign OpenBadges assertion for cert %s: %s",
                    cert_id,
                    sign_exc,
                )

            (
                signer_name,
                signer_title,
                signature_image_url,
            ) = await repo.get_course_signer_info(real_course_id)

            cert = VerifiedCertificate(
                certificate_id=cert_id,
                user_id=user_id,
                course_id=real_course_id,
                learner_name=learner_name,
                course_title=course_title,
                partner_name=partner_name,
                partner_logo_url=partner_logo_url,
                issue_date=issue_date,
                verification_url=verification_url,
                qr_code_url=qr_code_url,
                open_badges_json_ld=open_badges,
                signer_name=signer_name,
                signer_title=signer_title,
                signature_image_url=signature_image_url,
            )

            saved_cert = await repo.save_certificate(cert)
            was_newly_issued = saved_cert.certificate_id == cert.certificate_id
            if was_newly_issued:
                logger.info(
                    "User %s received verified certificate %s for course %s",
                    user_id,
                    cert_id,
                    real_course_id,
                )

        # Trigger domain event AFTER DB commit (only for the winning insert)
        if was_newly_issued:
            await EventBus.publish(
                CertificateIssuedDomainEvent(
                    certificate_id=cert_id,
                    user_id=user_id,
                    course_id=real_course_id,
                    certificate_code=cert_id,
                    course_title=course_title,
                )
            )

        return saved_cert, ""

    async def revoke_certificate(
        self,
        certificate_id: str,
        reason: str = "",
        current_user: CurrentUser | None = None,
    ) -> tuple[bool, str]:
        self._verify_admin(current_user)
        """Revokes a certificate by setting is_revoked=True (BR_CERT_004).
        Only Super Admin should call this endpoint.
        """
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            cert = await repo.get_certificate_by_id(certificate_id)
            if not cert:
                return False, f"Không tìm thấy chứng chỉ '{certificate_id}'."
            if cert.is_revoked:
                return False, "Chứng chỉ này đã bị thu hồi trước đó."
            cert.is_revoked = True
            cert.revoked_reason = reason or "Vi phạm quy chế liêm chính học thuật"
            await repo.save_certificate(cert)

            # Cascade revocation to any Specialization Certificate that depends on this course
            if cert.course_id and not cert.specialization_id:
                spec_ids = await repo.list_specialization_ids_containing_course(
                    cert.course_id
                )
                if spec_ids:
                    spec_id_set = set(spec_ids)
                    user_certs = await repo.get_certificates_by_user(cert.user_id)
                    for spec_cert in user_certs:
                        if (
                            spec_cert.specialization_id in spec_id_set
                            and not spec_cert.is_revoked
                        ):
                            spec_cert.is_revoked = True
                            spec_cert.revoked_reason = f"Thu hồi liên đới do chứng chỉ khóa học thành phần '{cert.certificate_id}' bị thu hồi."
                            await repo.save_certificate(spec_cert)

            return True, f"Đã thu hồi chứng chỉ '{certificate_id}' thành công."

    async def verify_certificate_public(
        self, certificate_id: str
    ) -> tuple[bool, VerifiedCertificate | None, str]:
        """Public certificate verification endpoint (BR_CERT_002, BR_CERT_004).
        Returns (is_valid, certificate, status_message).
        """
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            cert = await repo.get_certificate_by_id(certificate_id)
            if not cert:
                return False, None, "Không tìm thấy chứng chỉ hợp lệ trên hệ thống."
            if cert.is_revoked:
                return (
                    False,
                    cert,
                    "Chứng chỉ này đã bị thu hồi do vi phạm quy chế liêm chính học thuật của nền tảng (Certificate Revoked).",
                )
            badge = cert.open_badges_json_ld
            verification = (
                badge.get("verification") if isinstance(badge, dict) else None
            )
            if (
                isinstance(verification, dict)
                and verification.get("type") == "SignedBadge"
            ):
                pub_keys: list[str] = []
                if cert.specialization_id:
                    pub_keys = await repo.get_specialization_partner_public_keys(
                        cert.specialization_id
                    )
                elif cert.course_id:
                    pub_keys = await repo.get_course_partner_public_keys(cert.course_id)
                if not pub_keys or not verify_open_badges_signature(badge, pub_keys):
                    return (
                        False,
                        cert,
                        "Chữ ký số của chứng chỉ không hợp lệ hoặc dữ liệu đã bị thay đổi.",
                    )
            return True, cert, "Chứng chỉ hợp lệ và đã được xác minh thành công."

    async def issue_specialization_certificate(
        self, user_id: str, specialization_id: str
    ) -> tuple[VerifiedCertificate | None, str]:
        """Auto-issue a Specialization Verified Certificate when learner completes
        100% of all component courses in the specialization (BR_CERT_005).

        Returns (certificate, error_message). certificate is None on failure.
        """
        async with async_session_scope() as session:
            repo = self._get_repo(session)

            # 1. Load specialization details
            (
                spec_title,
                partner_name,
                partner_logo_url,
                course_ids,
            ) = await repo.get_specialization_details(specialization_id)
            if not spec_title:
                return None, f"Không tìm thấy Specialization '{specialization_id}'."

            if not course_ids:
                return None, "Specialization chưa có khóa học thành phần."

            # 2. Check that learner already has a valid individual cert for every course
            existing_certs = await repo.get_certificates_by_user(user_id)
            completed_course_ids = {c.course_id for c in existing_certs if c.course_id}
            missing = [cid for cid in course_ids if cid not in completed_course_ids]
            if missing:
                return (
                    None,
                    f"Học viên chưa hoàn thành {len(missing)}/{len(course_ids)} khóa học thành phần.",
                )

            # 3. Idempotency: return existing specialization cert if already issued
            existing_spec_cert = await repo.get_certificate(
                user_id, f"spec:{specialization_id}"
            )
            if existing_spec_cert:
                return existing_spec_cert, ""

            # 4. Load user info for cert metadata
            _, full_name = await repo.get_user_identity_info(user_id)
            learner_name = full_name or "Học viên"

            # 5. Build and save specialization certificate
            cert_id = f"CERT-SPEC-{uuid7().hex[-8:].upper()}"
            issue_date = datetime.now(UTC).strftime("%Y-%m-%d")
            verification_url = f"/verify/{cert_id}"
            qr_code_url = f"https://api.qrserver.com/v1/create-qr-code/?size=150x150&data={cert_id}"

            open_badges = {
                "@context": "https://w3id.org/openbadges/v2",
                "type": "BadgeClass",
                "id": cert_id,
                "name": f"Specialization Certificate: {spec_title}",
                "description": f"Hoàn thành toàn bộ {len(course_ids)} khóa học trong chuỗi chuyên ngành.",
                "image": qr_code_url,
                "criteria": {"narrative": f"/specializations/{specialization_id}"},
                "issuer": {
                    "name": partner_name,
                    "url": partner_logo_url,
                },
            }

            (
                signer_name,
                signer_title,
                signature_image_url,
            ) = await repo.get_course_signer_info(specialization_id)

            spec_cert = VerifiedCertificate(
                certificate_id=cert_id,
                user_id=user_id,
                course_id=f"spec:{specialization_id}",
                learner_name=learner_name,
                course_title=spec_title or "Specialization",
                partner_name=partner_name or "Partner",
                partner_logo_url=partner_logo_url or "",
                issue_date=issue_date,
                verification_url=verification_url,
                qr_code_url=qr_code_url,
                open_badges_json_ld=open_badges,
                specialization_id=specialization_id,
                signer_name=signer_name,
                signer_title=signer_title,
                signature_image_url=signature_image_url,
            )
            saved = await repo.save_certificate(spec_cert)
            was_newly_issued = saved.certificate_id == spec_cert.certificate_id
            if was_newly_issued:
                logger.info(
                    "User %s received specialization certificate %s for spec %s",
                    user_id,
                    cert_id,
                    specialization_id,
                )

        if was_newly_issued:
            await EventBus.publish(
                CertificateIssuedDomainEvent(
                    certificate_id=cert_id,
                    user_id=user_id,
                    course_id=specialization_id,
                    certificate_code=cert_id,
                    course_title=spec_title,
                )
            )
        return saved, ""

    async def list_my_certificates(self, user_id: str) -> list[VerifiedCertificate]:
        """Lists all verified certificates for the given user."""
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            return await repo.get_certificates_by_user(user_id)

    async def generate_certificate_pdf(self, certificate_id: str) -> tuple[bytes, str]:
        """Validate and render an official PDF document for a non-revoked certificate."""
        clean_id = (certificate_id or "").strip()
        if not re.fullmatch(CERTIFICATE_PDF_ID_REGEX, clean_id):
            raise InvalidCertificateIdError("Mã chứng chỉ không hợp lệ.")

        if self._pdf_renderer is None:
            raise RuntimeError(
                "CertificateUseCase requires pdf_renderer to be configured at the composition root."
            )

        async with async_session_scope() as session:
            repo = self._get_repo(session)
            cert = await repo.get_certificate_by_id(clean_id)

        if not cert:
            raise CertificateNotFoundError(
                "Không tìm thấy chứng chỉ hợp lệ trên hệ thống."
            )
        if cert.is_revoked:
            raise CertificateRevokedError(
                "Chứng chỉ này đã bị thu hồi và không thể xuất bản PDF."
            )

        logo_bytes: bytes | None = None
        signature_bytes: bytes | None = None
        if self._asset_loader is not None:
            logo_url = cert.partner_logo_url.strip()
            sig_url = cert.signature_image_url.strip()
            load_logo = bool(logo_url)
            load_signature = bool(sig_url and sig_url != logo_url)
            if load_logo and load_signature:
                logo_bytes, signature_bytes = await asyncio.gather(
                    self._asset_loader.load_image_bytes(logo_url),
                    self._asset_loader.load_image_bytes(sig_url),
                )
            elif load_logo:
                logo_bytes = await self._asset_loader.load_image_bytes(logo_url)
            elif load_signature:
                signature_bytes = await self._asset_loader.load_image_bytes(sig_url)

        verification_url = (
            f"{settings.FRONTEND_URL.rstrip('/')}/verify/{cert.certificate_id}"
        )
        payload = CertificatePdfRenderInput(
            certificate=cert,
            verification_url=verification_url,
            partner_logo_bytes=logo_bytes,
            signature_image_bytes=signature_bytes,
        )
        pdf_bytes = await asyncio.to_thread(self._pdf_renderer.render, payload)
        safe_id = re.sub(r"[^A-Za-z0-9_-]", "", cert.certificate_id) or "certificate"
        filename = CERTIFICATE_PDF_FILENAME_TEMPLATE.format(certificate_id=safe_id)
        return pdf_bytes, filename

    async def get_admin_certificate_stats(
        self, current_user: CurrentUser
    ) -> AdminCertificateStats:
        if not current_user.is_admin:
            raise PermissionError(ADMIN_REQUIRED_MESSAGE)
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            return await repo.get_admin_certificate_stats()

    async def get_admin_certificate_trend(
        self, current_user: CurrentUser, days: int = 0
    ) -> list[AdminCertificateTrendPoint]:
        if not current_user.is_admin:
            raise PermissionError(ADMIN_REQUIRED_MESSAGE)
        window = build_trend_window(normalize_trend_days(days))
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            return await repo.get_admin_certificate_trend(window)

    async def list_admin_certificates(
        self,
        current_user: CurrentUser,
        page: int = 1,
        page_size: int = ADMIN_PAGE_SIZE_DEFAULT,
        search_query: str = "",
        is_revoked: bool | None = None,
    ) -> AdminCertificatesPage:
        if not current_user.is_admin:
            raise PermissionError(ADMIN_REQUIRED_MESSAGE)
        effective_page, effective_page_size = normalize_admin_paging(page, page_size)
        normalized_search = normalize_admin_search(search_query)
        async with async_session_scope() as session:
            repo = self._get_repo(session)
            return await repo.list_admin_certificates(
                effective_page,
                effective_page_size,
                normalized_search,
                is_revoked,
            )

    async def _resolve_and_authorize_organization(
        self,
        session: Any,
        current_user: CurrentUser | None,
        organization_id: str,
    ) -> str:
        clean_org_id = (organization_id or "").strip()
        org = None
        if clean_org_id and self._org_repo_factory is not None:
            org = await self._org_repo_factory(session).get_organization_by_id(
                clean_org_id
            )
        target_org_id = org.id if org else clean_org_id
        await enforce_strict_organization_permission(
            session,
            current_user,
            target_org_id,
            required_permission=OrgPermission.VIEW_ANALYTICS,
        )
        if self._org_repo_factory is not None and not org:
            raise KeyError(f"Không tìm thấy tổ chức '{clean_org_id}'")
        return target_org_id

    async def get_organization_certificate_stats(
        self,
        current_user: CurrentUser | None,
        organization_id: str,
    ) -> OrganizationCertificateStats:
        if self._catalog_repo_factory is None:
            raise RuntimeError(
                "CertificateUseCase requires catalog_repo_factory to be configured at the composition root."
            )
        async with async_session_scope() as session:
            target_org_id = await self._resolve_and_authorize_organization(
                session, current_user, organization_id
            )
            course_ids = await self._catalog_repo_factory(
                session
            ).list_organization_course_ids(target_org_id)
            repo = self._get_repo(session)
            return await repo.get_organization_certificate_stats(course_ids)

    async def list_organization_certificates(
        self,
        current_user: CurrentUser | None,
        organization_id: str,
        page: int = 1,
        page_size: int = ADMIN_PAGE_SIZE_DEFAULT,
        search_query: str = "",
        is_revoked: bool | None = None,
    ) -> AdminCertificatesPage:
        if self._catalog_repo_factory is None:
            raise RuntimeError(
                "CertificateUseCase requires catalog_repo_factory to be configured at the composition root."
            )
        effective_page, effective_page_size = normalize_admin_paging(page, page_size)
        normalized_search = normalize_admin_search(search_query)
        async with async_session_scope() as session:
            target_org_id = await self._resolve_and_authorize_organization(
                session, current_user, organization_id
            )
            course_ids = await self._catalog_repo_factory(
                session
            ).list_organization_course_ids(target_org_id)
            repo = self._get_repo(session)
            return await repo.list_organization_certificates(
                course_ids=course_ids,
                page=effective_page,
                page_size=effective_page_size,
                search_query=normalized_search,
                is_revoked=is_revoked,
            )
