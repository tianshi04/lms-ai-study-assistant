from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Any

from src.modules.certificate.domain.constants import (
    DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS,
    FINANCIAL_AID_REAPPLY_COOLDOWN_DAYS,
    FINANCIAL_AID_VALIDITY_DAYS,
)


class CertificateType(StrEnum):
    COURSE = "COURSE"
    SPECIALIZATION = "SPECIALIZATION"


class FinancialAidStatus(StrEnum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    AUTO_APPROVED = "AUTO_APPROVED"


def count_words(text: str) -> int:
    return len(text.strip().split())


def count_unique_meaningful_words(text: str) -> int:
    """Count distinct normalized tokens of length >= 2 to prevent repetition spam."""
    punct = ".,!?;:\"'()[]{}<>-_/\\|@#$%^&*+=~`"
    tokens = {
        cleaned.lower()
        for raw in text.strip().split()
        if len(cleaned := raw.strip(punct)) >= 2
    }
    return len(tokens)


def _parse_iso_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value)
    except ValueError:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


@dataclass
class FinancialAidApplication:
    id: str
    user_id: str
    course_id: str
    essay_150_words: str
    status: FinancialAidStatus
    review_deadline_days_left: int = DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS
    created_at: str = ""
    approved_at: str | None = None
    expires_at: str | None = None
    rejected_at: str | None = None

    def __post_init__(self) -> None:
        self.status = FinancialAidStatus(self.status)

    def is_currently_valid(self, now: datetime | None = None) -> bool:
        """Return True if this application grants active paid access right now."""
        if self.status not in {
            FinancialAidStatus.APPROVED,
            FinancialAidStatus.AUTO_APPROVED,
        }:
            return False
        expires_dt = _parse_iso_datetime(self.expires_at)
        if expires_dt is None:
            return True
        current_now = now or datetime.now(UTC)
        return current_now <= expires_dt

    @property
    def prevents_resubmission(self) -> bool:
        if self.status == FinancialAidStatus.PENDING:
            return True
        if self.status in {
            FinancialAidStatus.APPROVED,
            FinancialAidStatus.AUTO_APPROVED,
        }:
            return self.is_currently_valid()
        return False

    def resubmit(self, essay_150_words: str, now: datetime | None = None) -> None:
        """Restarts a rejected or expired application with the learner's revised essay."""
        current_now = now or datetime.now(UTC)
        if self.status == FinancialAidStatus.REJECTED:
            rejected_dt = _parse_iso_datetime(self.rejected_at)
            if rejected_dt is not None:
                elapsed_days = (current_now - rejected_dt).total_seconds() / 86400.0
                if elapsed_days < FINANCIAL_AID_REAPPLY_COOLDOWN_DAYS:
                    remaining_days = max(
                        1,
                        int(FINANCIAL_AID_REAPPLY_COOLDOWN_DAYS - elapsed_days) + 1,
                    )
                    raise ValueError(
                        f"Bạn cần chờ thêm {remaining_days} ngày sau khi bị từ chối mới có thể nộp lại đơn Hỗ trợ Tài chính."
                    )

        self.essay_150_words = essay_150_words
        self.status = FinancialAidStatus.PENDING
        self.review_deadline_days_left = DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS
        self.created_at = current_now.isoformat()
        self.approved_at = None
        self.expires_at = None
        self.rejected_at = None

    def auto_approve_if_overdue(self, now: datetime | None = None) -> bool:
        if self.status != FinancialAidStatus.PENDING:
            return False

        current_now = now or datetime.now(UTC)
        created_dt = _parse_iso_datetime(self.created_at)
        if created_dt is not None:
            elapsed_days = (current_now - created_dt).total_seconds() / 86400.0
            self.review_deadline_days_left = max(
                0,
                DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS - int(elapsed_days),
            )
            is_overdue = elapsed_days >= DEFAULT_FINANCIAL_AID_REVIEW_DEADLINE_DAYS
        else:
            is_overdue = self.review_deadline_days_left <= 0

        if is_overdue:
            self.status = FinancialAidStatus.AUTO_APPROVED
            self.review_deadline_days_left = 0
            self.approved_at = current_now.isoformat()
            self.expires_at = (
                current_now + timedelta(days=FINANCIAL_AID_VALIDITY_DAYS)
            ).isoformat()
            return True
        return False

    def review(self, is_approved: bool, now: datetime | None = None) -> None:
        current_now = now or datetime.now(UTC)
        if is_approved:
            self.status = FinancialAidStatus.APPROVED
            self.approved_at = current_now.isoformat()
            self.expires_at = (
                current_now + timedelta(days=FINANCIAL_AID_VALIDITY_DAYS)
            ).isoformat()
            self.rejected_at = None
        else:
            self.status = FinancialAidStatus.REJECTED
            self.rejected_at = current_now.isoformat()
        self.review_deadline_days_left = 0


@dataclass
class VerifiedCertificate:
    certificate_id: str
    user_id: str
    learner_name: str
    course_title: str
    partner_name: str
    partner_logo_url: str
    issue_date: str
    verification_url: str
    qr_code_url: str
    open_badges_json_ld: dict[str, Any]
    course_id: str | None = None
    is_revoked: bool = False
    revoked_reason: str = ""
    specialization_id: str | None = None
    certificate_type: CertificateType = CertificateType.COURSE
    completed_course_titles: list[str] = field(default_factory=list)
    signer_name: str = ""
    signer_title: str = ""
    signature_image_url: str = ""

    def __post_init__(self) -> None:
        if not isinstance(self.certificate_type, CertificateType):
            self.certificate_type = CertificateType(self.certificate_type)
        if self.specialization_id:
            self.certificate_type = CertificateType.SPECIALIZATION


@dataclass(frozen=True)
class AdminCertificateStats:
    """Platform-wide certificate & financial-aid counters for the Admin Dashboard."""

    certificates_issued: int = 0
    certificates_revoked: int = 0
    approved_financial_aids: int = 0
    pending_financial_aids: int = 0


@dataclass(frozen=True)
class AdminCertificateTrendPoint:
    """Certificates issued on one UTC day."""

    date: str
    issued: int = 0


@dataclass(frozen=True)
class AdminCertificateSummary:
    """Row in the paginated Admin Dashboard certificate audit table."""

    certificate_id: str
    learner_name: str
    course_title: str
    partner_name: str
    issue_date: str
    is_revoked: bool
    revoked_reason: str = ""
    certificate_type: CertificateType = CertificateType.COURSE


@dataclass(frozen=True)
class AdminCertificatesPage:
    """One page of issued certificates ordered valid-first then revoked."""

    certificates: tuple[AdminCertificateSummary, ...] = ()
    total_count: int = 0
    page: int = 1
    page_size: int = 10


class InvalidCertificateIdError(ValueError):
    """Raised when a certificate identifier fails format validation."""


class CertificateNotFoundError(LookupError):
    """Raised when a requested certificate does not exist."""


class CertificateRevokedError(PermissionError):
    """Raised when an operation is forbidden because the certificate was revoked."""


@dataclass(frozen=True)
class CertificatePdfRenderInput:
    """Immutable payload passed to the certificate PDF renderer."""

    certificate: VerifiedCertificate
    verification_url: str
    partner_logo_bytes: bytes | None = None
    signature_image_bytes: bytes | None = None


@dataclass(frozen=True)
class OrganizationCertificateStats:
    """Organization/Partner-scoped issued & revoked certificate counters."""

    certificates_issued: int = 0
    certificates_revoked: int = 0
