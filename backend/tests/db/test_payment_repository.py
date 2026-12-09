"""PostgreSQL integration tests for PaymentRepository audit field persistence."""

from datetime import UTC, datetime

import pytest
from uuid6 import uuid7

from src.modules.payment.domain import (
    PaymentOrder,
    PaymentOrderStatus,
    PaymentTargetType,
    PlanType,
)
from src.modules.payment.infrastructure.repository import PaymentRepository
from src.shared.infrastructure.database import async_session_scope


@pytest.mark.asyncio
async def test_payment_order_audit_fields_round_trip():
    now_iso = datetime.now(UTC).isoformat()
    user_id = f"u-audit-{uuid7().hex[:8]}"
    done_id = str(uuid7())
    fail_id = str(uuid7())
    done_ref = f"VNP-DONE-{uuid7().hex[:8]}"
    fail_ref = f"VNP-FAIL-{uuid7().hex[:8]}"

    async with async_session_scope() as session:
        repo = PaymentRepository(session)

        done_order = PaymentOrder(
            id=done_id,
            user_id=user_id,
            target_type=PaymentTargetType.COURSE,
            target_id="course_audit_1",
            plan_type=PlanType.UNSPECIFIED,
            amount=500000.0,
            currency="VND",
            status=PaymentOrderStatus.PENDING,
            vnp_txn_ref=done_ref,
            created_at=now_iso,
            updated_at=now_iso,
        )
        await repo.save_order(done_order)
        done_order.mark_completed(transaction_id="14235678", paid_at="20261209143000")
        await repo.save_order(done_order)

        fail_order = PaymentOrder(
            id=fail_id,
            user_id=user_id,
            target_type=PaymentTargetType.COURSE,
            target_id="course_audit_2",
            plan_type=PlanType.UNSPECIFIED,
            amount=500000.0,
            currency="VND",
            status=PaymentOrderStatus.PENDING,
            vnp_txn_ref=fail_ref,
            created_at=now_iso,
            updated_at=now_iso,
        )
        await repo.save_order(fail_order)
        fail_order.mark_failed(
            error_message="Số tiền thanh toán không khớp với giá trị đơn hàng."
        )
        await repo.save_order(fail_order)

    async with async_session_scope() as session:
        repo = PaymentRepository(session)

        by_id = await repo.get_order_by_id(done_id)
        assert by_id is not None
        assert by_id.status == PaymentOrderStatus.COMPLETED
        assert by_id.transaction_id == "14235678"
        assert by_id.paid_at == "20261209143000"
        assert by_id.error_message == ""

        by_ref = await repo.get_order_by_txn_ref(fail_ref)
        assert by_ref is not None
        assert by_ref.status == PaymentOrderStatus.FAILED
        assert (
            by_ref.error_message
            == "Số tiền thanh toán không khớp với giá trị đơn hàng."
        )

        by_ref_lock = await repo.get_order_by_txn_ref_for_update(done_ref)
        assert by_ref_lock is not None
        assert by_ref_lock.transaction_id == "14235678"
        assert by_ref_lock.paid_at == "20261209143000"

        listed = await repo.list_user_orders(user_id)
        by_id_map = {o.id: o for o in listed}
        assert by_id_map[done_id].transaction_id == "14235678"
        assert by_id_map[done_id].paid_at == "20261209143000"
        assert (
            by_id_map[fail_id].error_message
            == "Số tiền thanh toán không khớp với giá trị đơn hàng."
        )
