"""Security regression tests for Section 2.2 (Payment, Mock RPC Lock & VNPay Hardening)."""

import urllib.parse
from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from connectrpc.code import Code
from connectrpc.errors import ConnectError

from src.gen.payment.v1 import payment_pb as pb
from src.modules.catalog.domain import CourseStatus
from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.modules.payment.application import PaymentUseCase
from src.modules.payment.domain import (
    PaymentOrder,
    PaymentOrderStatus,
    PaymentTargetType,
    PlanType,
)
from src.modules.payment.infrastructure.vnpay_service import VNPayService
from src.modules.payment.presentation.payment_handler import PaymentHandler
from src.shared.auth import CurrentUser
from src.shared.config import settings
from tests.unit.test_payment_usecase import InMemoryPaymentRepository


@pytest.fixture(autouse=True)
def mock_vnpay_settings():
    with (
        patch.object(settings, "VNPAY_TMN_CODE", "TEST_TMN"),
        patch.object(settings, "VNPAY_HASH_SECRET", "TEST_SECRET"),
        patch.object(
            settings,
            "VNPAY_RETURN_URL",
            "http://localhost:3000/payment/vnpay-return",
        ),
        patch.object(settings, "FRONTEND_URL", "http://localhost:3000"),
    ):
        yield


def _sign_vnpay_params(params: dict[str, str]) -> dict[str, str]:
    signed = dict(params)
    sorted_items = sorted(signed.items())
    hash_data = "&".join(
        f"{urllib.parse.quote_plus(str(k))}={urllib.parse.quote_plus(str(v))}"
        for k, v in sorted_items
    )
    signed["vnp_SecureHash"] = VNPayService.calculate_hmac_sha512(
        settings.VNPAY_HASH_SECRET, hash_data
    )
    return signed


@pytest.mark.asyncio
async def test_mock_payment_rpcs_blocked_for_non_admin():
    usecase_mock = AsyncMock()
    handler = PaymentHandler(usecase_mock)
    learner = CurrentUser(
        id="learner_1", email="l@example.com", role="USER_ROLE_LEARNER"
    )

    with (
        patch(
            "src.modules.payment.presentation.payment_handler.require_current_user",
            return_value=learner,
        ),
        pytest.raises(ConnectError) as exc_course,
    ):
        await handler.purchase_course(
            pb.PurchaseCourseRequest(course_id="c1", payment_method="MOCK"),
            MagicMock(),
        )
    assert exc_course.value.code == Code.PERMISSION_DENIED

    with (
        patch(
            "src.modules.payment.presentation.payment_handler.require_current_user",
            return_value=learner,
        ),
        pytest.raises(ConnectError) as exc_sub,
    ):
        await handler.subscribe_coursera_plus(
            pb.SubscribeCourseraPlusRequest(plan_type=pb.PlanType.YEARLY),
            MagicMock(),
        )
    assert exc_sub.value.code == Code.PERMISSION_DENIED
    usecase_mock.purchase_course.assert_not_awaited()
    usecase_mock.subscribe_coursera_plus.assert_not_awaited()


@pytest.mark.asyncio
@patch("src.modules.payment.application.payment_usecase.async_session_scope")
async def test_create_vnpay_url_blocks_missing_and_draft_course_and_open_redirect(
    mock_scope,
):
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    repo = InMemoryPaymentRepository()

    class _MissingCatalogRepo(SQLAlchemyCatalogRepository):
        def __init__(self, _s: object):
            pass

        async def get_course_detail(self, course_id: str):
            _ = course_id

    uc_missing = PaymentUseCase(repo=repo, catalog_repo_factory=_MissingCatalogRepo)
    ok, msg, *_ = await uc_missing.create_vnpay_payment_url(
        user_id="u1",
        target_type=PaymentTargetType.COURSE,
        target_id="nonexistent_course",
    )
    assert ok is False
    assert "Không tìm thấy khóa học" in msg

    class _DraftCatalogRepo(SQLAlchemyCatalogRepository):
        def __init__(self, _s: object):
            pass

        async def get_course_detail(self, course_id: str):
            c = MagicMock()
            c.id = course_id
            c.title = "Draft Course"
            c.price = 1190000.0
            c.status = CourseStatus.DRAFT
            return c

    uc_draft = PaymentUseCase(repo=repo, catalog_repo_factory=_DraftCatalogRepo)
    ok, msg, *_ = await uc_draft.create_vnpay_payment_url(
        user_id="u1",
        target_type=PaymentTargetType.COURSE,
        target_id="draft_course",
    )
    assert ok is False
    assert "chưa được xuất bản" in msg

    # Open Redirect check
    ok_redir, msg_redir, *_ = await uc_draft.create_vnpay_payment_url(
        user_id="u1",
        target_type=PaymentTargetType.SYSTEM_SUBSCRIPTION,
        target_id="plus_monthly",
        plan_type=PlanType.MONTHLY,
        return_url="https://evil.example.com/steal",
    )
    assert ok_redir is False
    assert "tên miền được phép" in msg_redir


@pytest.mark.asyncio
@patch("src.modules.payment.application.payment_usecase.async_session_scope")
async def test_verify_vnpay_payment_never_overwrites_completed_order(mock_scope):
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx

    repo = InMemoryPaymentRepository()
    completed_order = PaymentOrder(
        id="ord_done_1",
        user_id="u_paid",
        target_type=PaymentTargetType.COURSE,
        target_id="course_1",
        plan_type=PlanType.UNSPECIFIED,
        amount=1190000.0,
        currency="VND",
        status=PaymentOrderStatus.COMPLETED,
        vnp_txn_ref="VNP-DONE-001",
        created_at=datetime.now(UTC).isoformat(),
        updated_at=datetime.now(UTC).isoformat(),
    )
    await repo.save_order(completed_order)

    use_case = PaymentUseCase(repo=repo)
    replay_cancel = _sign_vnpay_params(
        {
            "vnp_Amount": "119000000",
            "vnp_Command": "pay",
            "vnp_OrderInfo": "Thanh toan khoa hoc",
            "vnp_PayDate": "20260804160000",
            "vnp_ResponseCode": "24",
            "vnp_TmnCode": "TEST_TMN",
            "vnp_TransactionNo": "0",
            "vnp_TransactionStatus": "02",
            "vnp_TxnRef": "VNP-DONE-001",
            "vnp_Version": "2.1.0",
        }
    )

    ok, msg, *_ = await use_case.verify_vnpay_payment(
        user_id="u_paid", query_params=replay_cancel
    )
    assert ok is True
    assert "trước đó" in msg
    stored = await repo.get_order_by_txn_ref("VNP-DONE-001")
    assert stored is not None
    assert stored.status == PaymentOrderStatus.COMPLETED


def test_query_dr_response_signature_verification():
    bad_payload = {
        "vnp_ResponseId": "123",
        "vnp_Command": "querydr",
        "vnp_ResponseCode": "00",
        "vnp_TxnRef": "VNP-1",
        "vnp_TransactionStatus": "00",
        "vnp_SecureHash": "0" * 128,
    }
    assert VNPayService.verify_query_dr_response_signature(bad_payload) is False

    # Fail-closed when successful response omits vnp_SecureHash
    unsigned_success = {
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
        "vnp_TxnRef": "VNP-1",
    }
    assert VNPayService.verify_query_dr_response_signature(unsigned_success) is False

    # Allowed origin with valid path passes, wrong path fails
    assert (
        VNPayService.validate_return_url("http://127.0.0.1:3000/payment/vnpay-return")
        == "http://127.0.0.1:3000/payment/vnpay-return"
    )
    with pytest.raises(ValueError, match="Đường dẫn Return URL"):
        VNPayService.validate_return_url("http://localhost:3000/evil-redirect")


@pytest.mark.asyncio
@patch("src.modules.payment.application.payment_usecase.EventBus.publish")
@patch(
    "src.modules.payment.application.payment_usecase.VNPayService.query_dr_transaction"
)
@patch("src.modules.payment.application.payment_usecase.async_session_scope")
async def test_lazy_reconcile_validates_amount_and_emits_event(
    mock_scope, mock_query_dr, mock_publish
):
    mock_session = AsyncMock()
    mock_ctx = AsyncMock()
    mock_ctx.__aenter__.return_value = mock_session
    mock_scope.return_value = mock_ctx
    mock_publish.return_value = None

    repo = InMemoryPaymentRepository()
    pending = PaymentOrder(
        id="ord_pend_1",
        user_id="u_rec",
        target_type=PaymentTargetType.COURSE,
        target_id="course_rec",
        plan_type=PlanType.UNSPECIFIED,
        amount=1190000.0,
        currency="VND",
        status=PaymentOrderStatus.PENDING,
        vnp_txn_ref="VNP-PEND-001",
        created_at=datetime.now(UTC).isoformat(),
        updated_at=datetime.now(UTC).isoformat(),
    )
    await repo.save_order(pending)

    mock_query_dr.return_value = {
        "vnp_ResponseCode": "00",
        "vnp_TransactionStatus": "00",
        "vnp_Amount": "119000000",
        "vnp_TransactionNo": "998877",
        "vnp_BankCode": "NCB",
        "vnp_PayDate": "20261208120000",
    }

    use_case = PaymentUseCase(repo=repo)
    purchases, orders, _titles, _sub = await use_case.list_user_purchases("u_rec")

    assert len(purchases) == 1
    assert orders[0].status == PaymentOrderStatus.COMPLETED
    assert len(repo.transactions) == 1
    mock_publish.assert_awaited_once()
