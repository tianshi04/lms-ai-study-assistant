from abc import ABC, abstractmethod

from src.modules.certificate.domain.entities import (
    AdminCertificatesPage,
    AdminCertificateStats,
    AdminCertificateTrendPoint,
    CertificatePdfRenderInput,
    FinancialAidApplication,
    OrganizationCertificateStats,
    VerifiedCertificate,
)
from src.modules.certificate.domain.open_badges import BadgeIssuer


class ICertificateRepository(ABC):
    """Abstract Domain Repository Interface for Certificate and Financial Aid contexts."""

    @abstractmethod
    async def get_financial_aid(
        self, user_id: str, course_id: str
    ) -> FinancialAidApplication | None:
        pass

    @abstractmethod
    async def list_financial_aids_by_user(
        self, user_id: str, course_id: str = ""
    ) -> list[FinancialAidApplication]:
        pass

    @abstractmethod
    async def list_financial_aids(
        self, course_id: str | None = None, status: str | None = None
    ) -> list[FinancialAidApplication]:
        pass

    @abstractmethod
    async def get_financial_aid_by_id(
        self, application_id: str
    ) -> FinancialAidApplication | None:
        pass

    @abstractmethod
    async def save_financial_aid(
        self, app: FinancialAidApplication
    ) -> FinancialAidApplication:
        pass

    @abstractmethod
    async def get_certificate(
        self, user_id: str, course_id: str
    ) -> VerifiedCertificate | None:
        pass

    @abstractmethod
    async def get_certificate_by_id(
        self, certificate_id: str
    ) -> VerifiedCertificate | None:
        pass

    @abstractmethod
    async def save_certificate(self, cert: VerifiedCertificate) -> VerifiedCertificate:
        pass

    @abstractmethod
    async def get_certificates_by_user(self, user_id: str) -> list[VerifiedCertificate]:
        pass

    @abstractmethod
    async def get_course_details_by_id_or_slug(
        self, course_id_or_slug: str
    ) -> tuple[str, str, str, str]:
        pass

    @abstractmethod
    async def get_user_identity_info(self, user_id: str) -> tuple[str, str]:
        pass

    @abstractmethod
    async def get_learning_progress_percent(
        self, user_id: str, course_id: str
    ) -> float:
        pass

    @abstractmethod
    async def check_graded_items_and_appeals_eligibility(
        self, user_id: str, course_id: str
    ) -> tuple[bool, str]:
        pass

    @abstractmethod
    async def get_specialization_details(
        self, specialization_id: str
    ) -> tuple[str | None, str | None, str | None, list[str]]:
        pass

    async def get_specialization_course_titles(
        self, specialization_id: str, course_ids: list[str]
    ) -> list[str]:
        _ = (specialization_id, course_ids)
        return []

    @abstractmethod
    async def get_course_signer_info(
        self, course_id_or_slug: str
    ) -> tuple[str, str, str]:
        pass

    async def get_specialization_signer_info(
        self, specialization_id: str
    ) -> tuple[str, str, str]:
        _ = specialization_id
        return "", "", ""

    async def get_course_badge_issuer(self, course_id: str) -> BadgeIssuer | None:
        """Partner able to sign the course's badge, falling back to the platform partner."""
        _ = course_id
        return None

    async def get_course_partner_public_keys(self, course_id: str) -> list[str]:
        _ = course_id
        return []

    async def get_specialization_partner_public_keys(
        self, specialization_id: str
    ) -> list[str]:
        _ = specialization_id
        return []

    async def list_specialization_ids_containing_course(
        self, course_id: str
    ) -> list[str]:
        _ = course_id
        return []

    async def get_course_status(self, course_id_or_slug: str) -> str | None:
        _ = course_id_or_slug
        return "PUBLISHED"

    async def get_specialization_badge_issuer(
        self, specialization_id: str
    ) -> BadgeIssuer | None:
        _ = specialization_id
        return None

    @abstractmethod
    async def is_financial_aid_enabled(self, course_id_or_slug: str) -> bool:
        pass

    @abstractmethod
    async def get_admin_certificate_stats(self) -> AdminCertificateStats:
        """Aggregate issued/revoked certificates and financial-aid application counts."""

    @abstractmethod
    async def get_admin_certificate_trend(
        self, window: list[str]
    ) -> list[AdminCertificateTrendPoint]:
        """Daily issued certificates, one zero-filled point per ``window`` date."""

    @abstractmethod
    async def list_admin_certificates(
        self,
        page: int,
        page_size: int,
        search_query: str = "",
        is_revoked: bool | None = None,
    ) -> AdminCertificatesPage:
        """Return a 1-based page of certificates ordered valid-first then by ID."""

    @abstractmethod
    async def get_organization_certificate_stats(
        self, course_ids: list[str]
    ) -> OrganizationCertificateStats:
        """Aggregate issued and revoked certificate counts for an Organization's courses."""

    @abstractmethod
    async def list_organization_certificates(
        self,
        course_ids: list[str],
        page: int,
        page_size: int,
        search_query: str = "",
        is_revoked: bool | None = None,
    ) -> AdminCertificatesPage:
        """Return a 1-based page of certificates issued for an Organization's courses."""


class ICertificateAssetLoader(ABC):
    """Abstract loader for optional raster image assets embedded in certificate PDFs."""

    @abstractmethod
    async def load_image_bytes(self, asset_url: str) -> bytes | None:
        """Fetch and normalize a raster image (PNG/JPEG) or return None on fallback."""


class ICertificatePdfRenderer(ABC):
    """Abstract renderer producing binary PDF bytes for a verified certificate."""

    @abstractmethod
    def render(self, payload: CertificatePdfRenderInput) -> bytes:
        """Render the certificate PDF synchronously in memory."""
