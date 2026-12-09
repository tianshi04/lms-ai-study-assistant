from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from src.modules.certificate.application.certificate_event_handler import (
    handle_course_certificate_issued_specialization,
)
from src.modules.certificate.domain import (
    CertificateIssuedDomainEvent,
    CertificatePdfRenderInput,
    CertificateType,
    VerifiedCertificate,
)
from src.modules.certificate.infrastructure.pdf_renderer import (
    ReportLabCertificatePdfRenderer,
)
from src.modules.payment.application.payment_usecase import PaymentUseCase
from src.modules.payment.domain import PaymentTargetType, PlanType


@pytest.mark.asyncio
async def test_fulfill_specialization_grants_only_unowned_courses() -> None:
    repo = MagicMock()
    repo.get_specialization_course_ids = AsyncMock(return_value=["c1", "c2", "c3"])
    repo.has_active_purchase = AsyncMock(side_effect=[True, False, False])
    saved_purchases = []

    async def _save(purchase):
        saved_purchases.append(purchase)
        return purchase

    repo.save_purchase = AsyncMock(side_effect=_save)
    use_case = PaymentUseCase(repo=repo)

    first_purchase, sub = await use_case.fulfill_access(
        repo=repo,
        user_id="user_1",
        target_type=PaymentTargetType.SPECIALIZATION,
        target_id="spec_1",
        amount=600000.0,
    )

    assert sub is None
    assert first_purchase is not None
    assert [p.course_id for p in saved_purchases] == ["c2", "c3"]
    assert all(p.amount == 300000.0 for p in saved_purchases)
    assert all(p.payment_method == "VNPAY_SPECIALIZATION" for p in saved_purchases)


@pytest.mark.asyncio
@patch("src.modules.payment.application.payment_usecase.async_session_scope")
@patch("src.modules.payment.application.payment_usecase.VNPayService")
async def test_create_vnpay_url_for_specialization_prorates_owned_courses(
    mock_vnpay, mock_session_scope
) -> None:
    mock_session = AsyncMock()
    mock_session_scope.return_value.__aenter__.return_value = mock_session

    repo = MagicMock()
    repo.has_active_purchase = AsyncMock(side_effect=[True, False])
    repo.get_active_pending_order = AsyncMock(return_value=None)
    repo.save_order = AsyncMock(side_effect=lambda o: o)

    c1 = SimpleNamespace(id="c1", price=400000.0)
    c2 = SimpleNamespace(id="c2", price=400000.0)
    spec = SimpleNamespace(
        id="spec-ai",
        title="AI Mastery",
        bundle_price=600000.0,
        discount_percent=25,
    )
    catalog_repo = MagicMock()
    catalog_repo.get_specialization = AsyncMock(return_value=(spec, [c1, c2]))
    mock_vnpay.generate_payment_url.return_value = "https://sandbox.vnpayment.vn/pay"

    use_case = PaymentUseCase(repo=repo, catalog_repo_factory=lambda _s: catalog_repo)
    success, _msg, url, _order_id, _txn_ref = await use_case.create_vnpay_payment_url(
        user_id="u1",
        target_type=PaymentTargetType.SPECIALIZATION,
        target_id="spec-ai",
        plan_type=PlanType.UNSPECIFIED,
        return_url="http://localhost:3000/billing?vnpay_return=1",
        client_ip="127.0.0.1",
    )

    assert success is True
    assert url == "https://sandbox.vnpayment.vn/pay"
    saved_order = repo.save_order.call_args.args[0]
    assert saved_order.target_type == PaymentTargetType.SPECIALIZATION
    assert saved_order.target_id == "spec-ai"
    assert saved_order.amount == 300000.0


@pytest.mark.asyncio
@patch(
    "src.modules.certificate.application.certificate_event_handler.async_session_scope"
)
@patch(
    "src.modules.certificate.application.certificate_event_handler.SQLAlchemyCatalogRepository"
)
@patch(
    "src.modules.certificate.application.certificate_event_handler.CertificateUseCase"
)
async def test_course_cert_event_auto_issues_multiple_specializations(
    mock_cert_uc_cls, mock_catalog_repo_cls, mock_session_scope
) -> None:
    mock_session = AsyncMock()
    mock_session_scope.return_value.__aenter__.return_value = mock_session

    mock_catalog_repo = mock_catalog_repo_cls.return_value
    mock_catalog_repo.list_specializations_for_course = AsyncMock(
        return_value=[SimpleNamespace(id="spec-1"), SimpleNamespace(id="spec-2")]
    )
    mock_cert_uc = mock_cert_uc_cls.return_value
    mock_cert_uc.issue_specialization_certificate = AsyncMock(
        return_value=(None, "not yet")
    )

    await handle_course_certificate_issued_specialization(
        CertificateIssuedDomainEvent(
            certificate_id="CERT-1234567890",
            user_id="u1",
            course_id="c1",
            certificate_type=CertificateType.COURSE.value,
        )
    )

    assert mock_cert_uc.issue_specialization_certificate.await_count == 2


def test_specialization_pdf_renders_with_component_courses_overflow() -> None:
    renderer = ReportLabCertificatePdfRenderer()
    cert = VerifiedCertificate(
        certificate_id="CERT-SPEC-ABCD1234",
        user_id="u1",
        course_id="",
        specialization_id="spec-ai",
        certificate_type=CertificateType.SPECIALIZATION,
        learner_name="Nguyễn Minh Hoàng",
        course_title="Chuyên ngành Trí tuệ Nhân tạo & Học sâu Thực chiến",
        partner_name="DeepLearning.AI",
        partner_logo_url="",
        issue_date="09/12/2026",
        verification_url="/verify/CERT-SPEC-ABCD1234",
        qr_code_url="",
        open_badges_json_ld={},
        completed_course_titles=[
            "Khóa 1: Python cho AI",
            "Khóa 2: Mạng nơ-ron sâu",
            "Khóa 3: Xử lý ngôn ngữ tự nhiên",
            "Khóa 4: Thị giác máy tính",
            "Khóa 5: Triển khai MLOps",
            "Khóa 6: Agentic AI nâng cao",
            "Khóa 7: Dự án tốt nghiệp",
        ],
        signer_name="Prof. Andrew Ng",
        signer_title="Founder, DeepLearning.AI",
    )
    pdf_bytes = renderer.render(
        CertificatePdfRenderInput(
            certificate=cert,
            verification_url="http://localhost:3000/verify/CERT-SPEC-ABCD1234",
        )
    )
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 10_000
