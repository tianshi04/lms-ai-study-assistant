import json

from connectrpc.code import Code
from connectrpc.errors import ConnectError
from connectrpc.request import RequestContext

from src.gen.certificate.v1 import certificate_pb as pb
from src.gen.certificate.v1.certificate_connect import CertificateService
from src.modules.certificate.application import CertificateUseCase
from src.modules.certificate.domain import (
    CertificateType,
    FinancialAidApplication,
    VerifiedCertificate,
)
from src.shared.auth import require_current_user


def _to_pb_certificate_type(cert_type: CertificateType) -> pb.CertificateType:
    if cert_type == CertificateType.SPECIALIZATION:
        return pb.CertificateType.SPECIALIZATION
    return pb.CertificateType.COURSE


def _to_pb_financial_aid(
    app: FinancialAidApplication,
) -> pb.FinancialAidApplication:
    return pb.FinancialAidApplication(
        id=app.id,
        user_id=app.user_id,
        course_id=app.course_id,
        essay_150_words=app.essay_150_words,
        status=app.status,
        review_deadline_days_left=app.review_deadline_days_left,
        created_at=app.created_at or "",
        approved_at=app.approved_at or "",
        expires_at=app.expires_at or "",
        rejected_at=app.rejected_at or "",
    )


def _to_pb_certificate(
    cert: VerifiedCertificate,
) -> pb.VerifiedCertificate:
    return pb.VerifiedCertificate(
        certificate_id=cert.certificate_id,
        user_id=cert.user_id,
        learner_name=cert.learner_name,
        course_title=cert.course_title,
        partner_name=cert.partner_name,
        partner_logo_url=cert.partner_logo_url,
        issue_date=cert.issue_date,
        verification_url=cert.verification_url,
        qr_code_url=cert.qr_code_url,
        open_badges_json_ld=json.dumps(cert.open_badges_json_ld, ensure_ascii=False),
        signer_name=cert.signer_name,
        signer_title=cert.signer_title,
        signature_image_url=cert.signature_image_url,
        certificate_type=_to_pb_certificate_type(cert.certificate_type),
        course_id=cert.course_id or "",
        specialization_id=cert.specialization_id or "",
        completed_course_titles=list(cert.completed_course_titles or []),
        is_revoked=cert.is_revoked,
        revoked_reason=cert.revoked_reason or "",
    )


class CertificateHandler(CertificateService):
    def __init__(self, use_case: CertificateUseCase) -> None:
        self._use_case = use_case

    async def apply_financial_aid(
        self,
        request: pb.ApplyFinancialAidRequest,
        ctx: RequestContext[pb.ApplyFinancialAidRequest, pb.ApplyFinancialAidResponse],
    ) -> pb.ApplyFinancialAidResponse:
        current_user = require_current_user()
        app, err = await self._use_case.apply_financial_aid(
            user_id=current_user.id,
            course_id=request.course_id,
            essay_150_words=request.essay_150_words,
        )
        if err or not app:
            raise ConnectError(Code.INVALID_ARGUMENT, err or "Nộp đơn thất bại")
        return pb.ApplyFinancialAidResponse(application=_to_pb_financial_aid(app))

    async def get_financial_aid_status(
        self,
        request: pb.GetFinancialAidStatusRequest,
        ctx: RequestContext[
            pb.GetFinancialAidStatusRequest, pb.GetFinancialAidStatusResponse
        ],
    ) -> pb.GetFinancialAidStatusResponse:
        current_user = require_current_user()
        app = await self._use_case.get_financial_aid_status(
            current_user.id, request.course_id
        )
        if not app:
            return pb.GetFinancialAidStatusResponse(application=None)
        return pb.GetFinancialAidStatusResponse(application=_to_pb_financial_aid(app))

    async def list_my_financial_aids(
        self,
        request: pb.ListMyFinancialAidsRequest,
        ctx: RequestContext[
            pb.ListMyFinancialAidsRequest, pb.ListMyFinancialAidsResponse
        ],
    ) -> pb.ListMyFinancialAidsResponse:
        current_user = require_current_user()
        apps = await self._use_case.list_my_financial_aids(current_user.id)
        return pb.ListMyFinancialAidsResponse(
            applications=[_to_pb_financial_aid(a) for a in apps]
        )

    async def list_financial_aid_applications(
        self,
        request: pb.ListFinancialAidApplicationsRequest,
        ctx: RequestContext[
            pb.ListFinancialAidApplicationsRequest,
            pb.ListFinancialAidApplicationsResponse,
        ],
    ) -> pb.ListFinancialAidApplicationsResponse:
        current_user = require_current_user()
        if not (current_user.is_admin or current_user.is_instructor):
            raise ConnectError(
                Code.PERMISSION_DENIED,
                "Yêu cầu quyền Giảng viên hoặc Quản trị viên để xem danh sách hỗ trợ tài chính.",
            )

        try:
            apps = await self._use_case.list_financial_aid_applications(
                course_id=request.course_id or None,
                status=request.status or None,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        return pb.ListFinancialAidApplicationsResponse(
            applications=[_to_pb_financial_aid(a) for a in apps]
        )

    async def review_financial_aid_application(
        self,
        request: pb.ReviewFinancialAidApplicationRequest,
        ctx: RequestContext[
            pb.ReviewFinancialAidApplicationRequest,
            pb.ReviewFinancialAidApplicationResponse,
        ],
    ) -> pb.ReviewFinancialAidApplicationResponse:
        current_user = require_current_user()
        if not (current_user.is_admin or current_user.is_instructor):
            raise ConnectError(
                Code.PERMISSION_DENIED,
                "Yêu cầu quyền Giảng viên hoặc Quản trị viên để xét duyệt hỗ trợ tài chính.",
            )

        try:
            app, err = await self._use_case.review_financial_aid_application(
                application_id=request.application_id,
                is_approved=request.is_approved,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        if err or not app:
            raise ConnectError(Code.INVALID_ARGUMENT, err or "Xét duyệt thất bại")
        return pb.ReviewFinancialAidApplicationResponse(
            application=_to_pb_financial_aid(app)
        )

    async def get_verified_certificate(
        self,
        request: pb.GetVerifiedCertificateRequest,
        ctx: RequestContext[
            pb.GetVerifiedCertificateRequest, pb.GetVerifiedCertificateResponse
        ],
    ) -> pb.GetVerifiedCertificateResponse:
        current_user = require_current_user()
        cert, err = await self._use_case.get_verified_certificate(
            current_user.id, request.course_id
        )
        if err or not cert:
            raise ConnectError(
                Code.FAILED_PRECONDITION, err or "Không tìm thấy chứng chỉ"
            )
        return pb.GetVerifiedCertificateResponse(certificate=_to_pb_certificate(cert))

    async def verify_certificate_public(
        self,
        request: pb.VerifyCertificatePublicRequest,
        ctx: RequestContext[
            pb.VerifyCertificatePublicRequest, pb.VerifyCertificatePublicResponse
        ],
    ) -> pb.VerifyCertificatePublicResponse:
        is_valid, cert, msg = await self._use_case.verify_certificate_public(
            request.certificate_id
        )
        if not is_valid or not cert:
            return pb.VerifyCertificatePublicResponse(
                is_valid=False,
                certificate=_to_pb_certificate(cert) if cert else None,
                status_message=msg,
            )
        return pb.VerifyCertificatePublicResponse(
            is_valid=True, certificate=_to_pb_certificate(cert), status_message=msg
        )

    async def revoke_certificate(
        self,
        request: pb.RevokeCertificateRequest,
        ctx: RequestContext[pb.RevokeCertificateRequest, pb.RevokeCertificateResponse],
    ) -> pb.RevokeCertificateResponse:
        current_user = require_current_user()
        if not current_user.is_admin:
            raise ConnectError(
                Code.PERMISSION_DENIED, "Yêu cầu quyền Quản trị viên hệ thống"
            )
        success, msg = await self._use_case.revoke_certificate(
            request.certificate_id, request.reason, current_user=current_user
        )
        return pb.RevokeCertificateResponse(success=success, message=msg)

    async def issue_specialization_certificate(
        self,
        request: pb.IssueSpecializationCertificateRequest,
        ctx: RequestContext[
            pb.IssueSpecializationCertificateRequest,
            pb.IssueSpecializationCertificateResponse,
        ],
    ) -> pb.IssueSpecializationCertificateResponse:
        current_user = require_current_user()
        cert, msg = await self._use_case.issue_specialization_certificate(
            current_user.id, request.specialization_id
        )
        if not cert:
            raise ConnectError(Code.FAILED_PRECONDITION, msg)
        return pb.IssueSpecializationCertificateResponse(
            certificate=_to_pb_certificate(cert), message=msg
        )

    async def list_my_certificates(
        self,
        request: pb.ListMyCertificatesRequest,
        ctx: RequestContext[
            pb.ListMyCertificatesRequest,
            pb.ListMyCertificatesResponse,
        ],
    ) -> pb.ListMyCertificatesResponse:
        current_user = require_current_user()
        certs = await self._use_case.list_my_certificates(current_user.id)
        return pb.ListMyCertificatesResponse(
            certificates=[_to_pb_certificate(c) for c in certs]
        )

    async def get_admin_certificate_stats(
        self,
        request: pb.GetAdminCertificateStatsRequest,
        ctx: RequestContext[
            pb.GetAdminCertificateStatsRequest,
            pb.GetAdminCertificateStatsResponse,
        ],
    ) -> pb.GetAdminCertificateStatsResponse:
        current_user = require_current_user()
        try:
            stats = await self._use_case.get_admin_certificate_stats(current_user)
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        return pb.GetAdminCertificateStatsResponse(
            certificates_issued=stats.certificates_issued,
            certificates_revoked=stats.certificates_revoked,
            approved_financial_aids=stats.approved_financial_aids,
            pending_financial_aids=stats.pending_financial_aids,
        )

    async def get_admin_certificate_trend(
        self,
        request: pb.GetAdminCertificateTrendRequest,
        ctx: RequestContext[
            pb.GetAdminCertificateTrendRequest,
            pb.GetAdminCertificateTrendResponse,
        ],
    ) -> pb.GetAdminCertificateTrendResponse:
        current_user = require_current_user()
        try:
            points = await self._use_case.get_admin_certificate_trend(
                current_user, request.days
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        return pb.GetAdminCertificateTrendResponse(
            points=[
                pb.AdminCertificateTrendPoint(date=p.date, issued=p.issued)
                for p in points
            ]
        )

    async def list_admin_certificates(
        self,
        request: pb.ListAdminCertificatesRequest,
        ctx: RequestContext[
            pb.ListAdminCertificatesRequest,
            pb.ListAdminCertificatesResponse,
        ],
    ) -> pb.ListAdminCertificatesResponse:
        current_user = require_current_user()
        status_map: dict[pb.AdminCertificateStatusFilter, bool | None] = {
            pb.AdminCertificateStatusFilter.UNSPECIFIED: None,
            pb.AdminCertificateStatusFilter.VALID: False,
            pb.AdminCertificateStatusFilter.REVOKED: True,
        }
        if request.status not in status_map:
            raise ConnectError(
                Code.INVALID_ARGUMENT,
                "Bộ lọc trạng thái chứng chỉ không hợp lệ.",
            )
        try:
            result = await self._use_case.list_admin_certificates(
                current_user=current_user,
                page=request.page,
                page_size=request.page_size,
                search_query=request.search_query,
                is_revoked=status_map[request.status],
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.ListAdminCertificatesResponse(
            certificates=[
                pb.AdminCertificateSummary(
                    certificate_id=c.certificate_id,
                    learner_name=c.learner_name,
                    course_title=c.course_title,
                    partner_name=c.partner_name,
                    issue_date=c.issue_date,
                    is_revoked=c.is_revoked,
                    revoked_reason=c.revoked_reason,
                    certificate_type=_to_pb_certificate_type(c.certificate_type),
                )
                for c in result.certificates
            ],
            total_count=result.total_count,
            page=result.page,
            page_size=result.page_size,
        )

    async def get_organization_certificate_stats(
        self,
        request: pb.GetOrganizationCertificateStatsRequest,
        ctx: RequestContext[
            pb.GetOrganizationCertificateStatsRequest,
            pb.GetOrganizationCertificateStatsResponse,
        ],
    ) -> pb.GetOrganizationCertificateStatsResponse:
        current_user = require_current_user()
        try:
            stats = await self._use_case.get_organization_certificate_stats(
                current_user=current_user,
                organization_id=request.organization_id,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except KeyError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.GetOrganizationCertificateStatsResponse(
            certificates_issued=stats.certificates_issued,
            certificates_revoked=stats.certificates_revoked,
        )

    async def list_organization_certificates(
        self,
        request: pb.ListOrganizationCertificatesRequest,
        ctx: RequestContext[
            pb.ListOrganizationCertificatesRequest,
            pb.ListOrganizationCertificatesResponse,
        ],
    ) -> pb.ListOrganizationCertificatesResponse:
        current_user = require_current_user()
        status_map: dict[pb.AdminCertificateStatusFilter, bool | None] = {
            pb.AdminCertificateStatusFilter.UNSPECIFIED: None,
            pb.AdminCertificateStatusFilter.VALID: False,
            pb.AdminCertificateStatusFilter.REVOKED: True,
        }
        if request.status not in status_map:
            raise ConnectError(
                Code.INVALID_ARGUMENT,
                "Bộ lọc trạng thái chứng chỉ không hợp lệ.",
            )
        try:
            result = await self._use_case.list_organization_certificates(
                current_user=current_user,
                organization_id=request.organization_id,
                page=request.page,
                page_size=request.page_size,
                search_query=request.search_query,
                is_revoked=status_map[request.status],
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except KeyError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.ListOrganizationCertificatesResponse(
            certificates=[
                pb.AdminCertificateSummary(
                    certificate_id=c.certificate_id,
                    learner_name=c.learner_name,
                    course_title=c.course_title,
                    partner_name=c.partner_name,
                    issue_date=c.issue_date,
                    is_revoked=c.is_revoked,
                    revoked_reason=c.revoked_reason,
                    certificate_type=_to_pb_certificate_type(c.certificate_type),
                )
                for c in result.certificates
            ],
            total_count=result.total_count,
            page=result.page,
            page_size=result.page_size,
        )
