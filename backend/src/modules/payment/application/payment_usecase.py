import json
import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

from uuid6 import uuid7

from src.modules.catalog.domain import ICatalogRepository
from src.modules.payment.domain import (
    DEFAULT_CURRENCY,
    DEFAULT_MONTHLY_PLAN_DAYS,
    DEFAULT_SINGLE_COURSE_PRICE_VND,
    DEFAULT_SYSTEM_SUBSCRIPTION_MONTHLY_PRICE_VND,
    DEFAULT_SYSTEM_SUBSCRIPTION_YEARLY_PRICE_VND,
    DEFAULT_YEARLY_PLAN_DAYS,
    PENDING_ORDER_REUSE_TTL_MINUTES,
    AdminPaymentStats,
    AdminPaymentTrendPoint,
    CoursePurchase,
    IPaymentRepository,
    PaymentCompletedDomainEvent,
    PaymentOrder,
    PaymentOrderStatus,
    PaymentTargetType,
    PaymentTransaction,
    PlanType,
    PurchaseStatus,
    SubscriptionStatus,
    UserSubscription,
)
from src.modules.payment.infrastructure.repository import PaymentRepository
from src.modules.payment.infrastructure.vnpay_service import VNPayService
from src.shared.access_policy import AccessPolicyService
from src.shared.auth import CurrentUser
from src.shared.domain import (
    ADMIN_REQUIRED_MESSAGE,
    build_trend_window,
    normalize_trend_days,
)
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.event_bus import EventBus

logger = logging.getLogger(__name__)


class PaymentUseCase:
    def __init__(
        self,
        repo: IPaymentRepository | None = None,
        catalog_repo_factory: Callable[[Any], ICatalogRepository] | None = None,
    ):
        self.repository = repo
        self._catalog_repo_factory = catalog_repo_factory

    def _require_catalog_repo(self, session: Any) -> ICatalogRepository:
        if self._catalog_repo_factory is None:
            raise RuntimeError(
                "PaymentUseCase requires catalog_repo_factory to be configured at the composition root."
            )
        return self._catalog_repo_factory(session)

    async def _resolve_item_title(
        self,
        session: Any,
        target_type: PaymentTargetType,
        target_id: str,
        plan_type: PlanType = PlanType.UNSPECIFIED,
    ) -> str:
        if target_type == PaymentTargetType.SYSTEM_SUBSCRIPTION:
            is_yearly = (
                plan_type == PlanType.YEARLY or "yearly" in (target_id or "").lower()
            )
            return (
                "Gói hội viên LMS AI Plus (Theo năm)"
                if is_yearly
                else "Gói hội viên LMS AI Plus (Theo tháng)"
            )
        if target_type == PaymentTargetType.SPECIALIZATION:
            try:
                repo = self.repository or PaymentRepository(session)
                spec_titles = await repo.get_specialization_titles([target_id])
                if target_id in spec_titles:
                    return spec_titles[target_id]
            except Exception as exc:  # noqa: BLE001
                logger.debug("Fallback specialization title for %s: %s", target_id, exc)
            return f"Chuyên ngành {target_id}"
        if self._catalog_repo_factory is None:
            return f"Khóa học {target_id}"
        try:
            catalog_repo = self._catalog_repo_factory(session)
            course = await catalog_repo.get_course_detail(target_id)
            title = getattr(course, "title", "") if course else ""
            if title:
                return str(title)
        except Exception as exc:  # noqa: BLE001
            logger.debug("Fallback course title for %s: %s", target_id, exc)
        return f"Khóa học {target_id}"

    async def get_user_payment_access(
        self, user_id: str, course_id: str
    ) -> tuple[bool, str]:
        """Verify paid mode access for a user and course."""
        if not user_id:
            return False, "Yêu cầu đăng nhập để kiểm tra quyền truy cập."
        if not course_id:
            return False, "Thiếu thông tin khóa học."

        async with async_session_scope() as session:
            is_paid, err = await AccessPolicyService.verify_paid_access(
                session=session,
                user_id=user_id,
                course_id=course_id,
            )
            return is_paid, err or "Quyền truy cập Paid Mode hợp lệ."

    async def purchase_course(
        self, user_id: str, course_id: str, payment_method: str = "MOCK"
    ) -> tuple[bool, str, CoursePurchase | None]:
        if not user_id:
            return False, "Yêu cầu đăng nhập để mua khóa học.", None
        if not course_id:
            return False, "Thiếu thông tin khóa học.", None

        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)
            already_purchased = await repo.has_active_purchase(user_id, course_id)
            if already_purchased:
                return (
                    True,
                    "Bạn đã mua và sở hữu khóa học này trước đó.",
                    None,
                )

            catalog_repo = self._require_catalog_repo(session)
            course = await catalog_repo.get_course_detail(course_id)

            raw_price = (
                getattr(course, "price", DEFAULT_SINGLE_COURSE_PRICE_VND)
                if course
                else DEFAULT_SINGLE_COURSE_PRICE_VND
            )
            amount: float = (
                float(raw_price)
                if isinstance(raw_price, (int, float)) and raw_price > 0
                else float(DEFAULT_SINGLE_COURSE_PRICE_VND)
            )
            currency: str = (
                str(getattr(course, "currency", DEFAULT_CURRENCY) or DEFAULT_CURRENCY)
                if course
                else DEFAULT_CURRENCY
            )

            purchase = CoursePurchase.create(
                user_id=user_id,
                course_id=course_id,
                amount=amount,
                currency=currency,
                payment_method=payment_method,
            )
            saved = await repo.save_purchase(purchase)
            item_title = str(getattr(course, "title", "") or f"Khóa học {course_id}")
            logger.info(
                "User %s successfully purchased course %s for %s %s",
                user_id,
                course_id,
                amount,
                currency,
            )

        if saved is not None:
            await EventBus.publish(
                PaymentCompletedDomainEvent(
                    order_id=saved.id,
                    user_id=user_id,
                    target_type=PaymentTargetType.COURSE.value,
                    target_id=course_id,
                    item_title=item_title,
                    amount=amount,
                    currency=currency,
                    transaction_ref=saved.id,
                )
            )
        return True, "Thanh toán mua khóa học thành công!", saved

    async def subscribe_coursera_plus(
        self, user_id: str, plan_type: PlanType
    ) -> tuple[bool, str, UserSubscription | None]:
        if not user_id:
            return False, "Yêu cầu đăng nhập để đăng ký gói thuê bao.", None

        days = (
            DEFAULT_YEARLY_PLAN_DAYS
            if plan_type == PlanType.YEARLY
            else DEFAULT_MONTHLY_PLAN_DAYS
        )
        amount = (
            DEFAULT_SYSTEM_SUBSCRIPTION_YEARLY_PRICE_VND
            if plan_type == PlanType.YEARLY
            else DEFAULT_SYSTEM_SUBSCRIPTION_MONTHLY_PRICE_VND
        )
        now_dt = datetime.now(UTC)
        expires_dt = now_dt + timedelta(days=days)

        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)

            existing_sub = await repo.get_active_subscription(user_id)
            if not existing_sub:
                existing_sub = await repo.get_user_subscription(user_id)

            sub_id = existing_sub.id if existing_sub else str(uuid7())

            if existing_sub and existing_sub.is_currently_active():
                try:
                    cur_exp_str = str(existing_sub.expires_at).replace("Z", "+00:00")
                    cur_exp = datetime.fromisoformat(cur_exp_str)
                    if cur_exp.tzinfo is None:
                        cur_exp = cur_exp.replace(tzinfo=UTC)
                    if cur_exp > now_dt:
                        expires_dt = cur_exp + timedelta(days=days)
                except Exception as exc:  # noqa: BLE001
                    logger.warning(
                        "Failed to parse existing subscription expiration date %s: %s",
                        existing_sub.expires_at,
                        exc,
                    )

            sub = UserSubscription(
                id=sub_id,
                user_id=user_id,
                plan_type=plan_type,
                status=SubscriptionStatus.ACTIVE,
                starts_at=now_dt.isoformat(),
                expires_at=expires_dt.isoformat(),
                created_at=existing_sub.created_at
                if existing_sub
                else now_dt.isoformat(),
            )
            saved = await repo.save_subscription(sub)

            # Record completed order for audit & transaction history
            now_str = now_dt.isoformat()
            vnp_txn_ref = f"SUB-{uuid7().hex[-12:].upper()}"
            sub_order = PaymentOrder(
                id=str(uuid7()),
                user_id=user_id,
                target_type=PaymentTargetType.SYSTEM_SUBSCRIPTION,
                target_id="plus_yearly"
                if plan_type == PlanType.YEARLY
                else "plus_monthly",
                plan_type=plan_type,
                amount=amount,
                currency=DEFAULT_CURRENCY,
                status=PaymentOrderStatus.COMPLETED,
                vnp_txn_ref=vnp_txn_ref,
                created_at=now_str,
                updated_at=now_str,
            )
            await repo.save_order(sub_order)
            item_title = await self._resolve_item_title(
                session,
                PaymentTargetType.SYSTEM_SUBSCRIPTION,
                sub_order.target_id,
                plan_type,
            )

            logger.info(
                "User %s successfully subscribed to Coursera Plus (%s) until %s",
                user_id,
                plan_type.value,
                expires_dt.isoformat(),
            )

        await EventBus.publish(
            PaymentCompletedDomainEvent(
                order_id=sub_order.id,
                user_id=user_id,
                target_type=PaymentTargetType.SYSTEM_SUBSCRIPTION.value,
                target_id=sub_order.target_id,
                item_title=item_title,
                amount=amount,
                currency=DEFAULT_CURRENCY,
                transaction_ref=vnp_txn_ref,
            )
        )
        return (
            True,
            f"Kích hoạt thành công gói Coursera Plus ({plan_type.value})!",
            saved,
        )

    async def create_vnpay_payment_url(
        self,
        user_id: str,
        target_type: PaymentTargetType,
        target_id: str,
        plan_type: PlanType = PlanType.UNSPECIFIED,
        return_url: str = "",
        client_ip: str = "127.0.0.1",
    ) -> tuple[bool, str, str, str, str]:

        if not user_id:
            return False, "Yêu cầu đăng nhập để thanh toán.", "", "", ""
        if not target_id:
            return False, "Thiếu thông tin sản phẩm cần thanh toán.", "", "", ""

        try:
            validated_return_url = VNPayService.validate_return_url(return_url)
        except ValueError as exc:
            return False, str(exc), "", "", ""

        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)

            amount = DEFAULT_SINGLE_COURSE_PRICE_VND
            order_info = "Thanh toan don hang LMS"

            if target_type == PaymentTargetType.COURSE:
                already_purchased = await repo.has_active_purchase(user_id, target_id)
                if already_purchased:
                    return False, "Bạn đã mua và sở hữu khóa học này.", "", "", ""
                catalog_repo = self._require_catalog_repo(session)
                course = await catalog_repo.get_course_detail(target_id)
                if not course:
                    return (
                        False,
                        "Không tìm thấy khóa học cần thanh toán.",
                        "",
                        "",
                        "",
                    )
                course_status = getattr(course, "status", None)
                status_str = (
                    course_status.value
                    if hasattr(course_status, "value")
                    else str(course_status or "")
                ).upper()
                if status_str and status_str != "PUBLISHED":
                    return (
                        False,
                        "Khóa học chưa được xuất bản nên không thể thanh toán.",
                        "",
                        "",
                        "",
                    )
                raw_course_price = getattr(
                    course, "price", DEFAULT_SINGLE_COURSE_PRICE_VND
                )
                amount: float = (
                    float(raw_course_price)
                    if isinstance(raw_course_price, (int, float))
                    and raw_course_price > 0
                    else float(DEFAULT_SINGLE_COURSE_PRICE_VND)
                )
                course_title = getattr(course, "title", target_id) or target_id
                order_info = f"Thanh toan khoa hoc {course_title[:30]}"

            elif target_type == PaymentTargetType.SYSTEM_SUBSCRIPTION:
                amount = float(
                    DEFAULT_SYSTEM_SUBSCRIPTION_YEARLY_PRICE_VND
                    if plan_type == PlanType.YEARLY
                    else DEFAULT_SYSTEM_SUBSCRIPTION_MONTHLY_PRICE_VND
                )
                order_info = f"Thanh toan Coursera Plus {plan_type.value}"
            elif target_type == PaymentTargetType.SPECIALIZATION:
                catalog_repo = self._require_catalog_repo(session)
                spec, spec_courses = await catalog_repo.get_specialization(
                    target_id, published_only=True
                )
                if not spec or not spec_courses:
                    return (
                        False,
                        "Không tìm thấy chuyên ngành cần thanh toán.",
                        "",
                        "",
                        "",
                    )
                target_id = spec.id
                unowned_courses = [
                    sc
                    for sc in spec_courses
                    if not await repo.has_active_purchase(user_id, sc.id)
                ]
                if not unowned_courses:
                    return (
                        False,
                        "Bạn đã sở hữu toàn bộ các khóa học trong chuyên ngành này.",
                        "",
                        "",
                        "",
                    )
                if len(unowned_courses) == len(spec_courses) and spec.bundle_price > 0:
                    amount = float(spec.bundle_price)
                else:
                    remaining_raw = sum(
                        float(c.price)
                        if isinstance(c.price, (int, float)) and c.price > 0
                        else float(DEFAULT_SINGLE_COURSE_PRICE_VND)
                        for c in unowned_courses
                    )
                    discount_ratio = max(
                        0.0, min(1.0, float(spec.discount_percent or 0) / 100.0)
                    )
                    discounted = remaining_raw * (1.0 - discount_ratio)
                    amount = (
                        float(round(discounted / 10000.0) * 10000)
                        if discounted >= 10000.0
                        else max(10000.0, round(discounted))
                    )
                order_info = f"Thanh toan chuyen nganh {spec.title[:28]}"
            else:
                return False, "Loại sản phẩm thanh toán không hợp lệ.", "", "", ""

            # Check for existing unexpired PENDING order for reuse
            existing_order = await repo.get_active_pending_order(
                user_id=user_id,
                target_type=target_type,
                target_id=target_id,
                plan_type=plan_type,
                reuse_ttl_minutes=PENDING_ORDER_REUSE_TTL_MINUTES,
            )
            if existing_order:
                payment_url = VNPayService.generate_payment_url(
                    vnp_txn_ref=existing_order.vnp_txn_ref,
                    amount=existing_order.amount,
                    order_info=order_info,
                    ip_addr=client_ip,
                    return_url=validated_return_url,
                    created_at=existing_order.created_at,
                )
                logger.info(
                    "[VNPAY] Reused active pending order %s (TxnRef: %s) for user %s",
                    existing_order.id,
                    existing_order.vnp_txn_ref,
                    user_id,
                )
                return (
                    True,
                    "Tái sử dụng đơn hàng đang chờ thanh toán",
                    payment_url,
                    existing_order.id,
                    existing_order.vnp_txn_ref,
                )

            vnp_txn_ref = f"VNP-{uuid7().hex[-12:].upper()}"
            now_str = datetime.now(UTC).isoformat()
            order_id = str(uuid7())

            order = PaymentOrder(
                id=order_id,
                user_id=user_id,
                target_type=target_type,
                target_id=target_id,
                plan_type=plan_type,
                amount=amount,
                currency=DEFAULT_CURRENCY,
                status=PaymentOrderStatus.PENDING,
                vnp_txn_ref=vnp_txn_ref,
                created_at=now_str,
                updated_at=now_str,
            )
            await repo.save_order(order)

            payment_url = VNPayService.generate_payment_url(
                vnp_txn_ref=vnp_txn_ref,
                amount=amount,
                order_info=order_info,
                ip_addr=client_ip,
                return_url=validated_return_url,
            )

            logger.info(
                "[VNPAY] Created pending order %s (TxnRef: %s) for user %s, amount %s VND",
                order_id,
                vnp_txn_ref,
                user_id,
                amount,
            )
            return (
                True,
                "Tạo URL thanh toán thành công",
                payment_url,
                order_id,
                vnp_txn_ref,
            )

    async def cancel_vnpay_order(
        self, user_id: str, vnp_txn_ref: str = "", order_id: str = ""
    ) -> tuple[bool, str]:
        """Allows user to explicitly cancel a pending payment order."""
        if not user_id:
            return False, "Yêu cầu đăng nhập để hủy đơn hàng."
        if not vnp_txn_ref and not order_id:
            return False, "Thiếu thông tin nhận diện đơn hàng cần hủy."

        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)
            order = None
            if vnp_txn_ref:
                order = await repo.get_order_by_txn_ref_for_update(vnp_txn_ref)
            if not order and order_id:
                order = await repo.get_order_by_id(order_id)

            if not order:
                return False, "Không tìm thấy đơn hàng cần hủy."

            if order.user_id != user_id:
                logger.warning(
                    "[VNPAY CANCEL] User %s attempted to cancel order %s belonging to %s",
                    user_id,
                    order.id,
                    order.user_id,
                )
                return False, "Đơn hàng không thuộc về tài khoản của bạn."

            if order.status == PaymentOrderStatus.COMPLETED:
                return False, "Không thể hủy đơn hàng đã hoàn tất thanh toán."

            if order.status == PaymentOrderStatus.CANCELLED:
                return True, "Đơn hàng đã được hủy trước đó."

            order.mark_cancelled()
            await repo.save_order(order)
            logger.info(
                "[VNPAY CANCEL] User %s explicitly cancelled order %s (TxnRef: %s)",
                user_id,
                order.id,
                order.vnp_txn_ref,
            )
            return True, "Hủy đơn hàng thành công!"

    async def verify_vnpay_payment(
        self, user_id: str, query_params: dict[str, str]
    ) -> tuple[
        bool,
        str,
        str,
        PaymentTargetType,
        str,
        PlanType,
        CoursePurchase | None,
        UserSubscription | None,
    ]:
        valid_sig, sig_err = VNPayService.verify_response_signature(query_params)
        if not valid_sig:
            return (
                False,
                sig_err,
                "",
                PaymentTargetType.UNSPECIFIED,
                "",
                PlanType.UNSPECIFIED,
                None,
                None,
            )

        vnp_txn_ref = query_params.get("vnp_TxnRef", "")
        vnp_response_code = query_params.get("vnp_ResponseCode", "")
        vnp_transaction_no = query_params.get("vnp_TransactionNo", "")
        vnp_bank_code = query_params.get("vnp_BankCode", "")
        vnp_pay_date = query_params.get("vnp_PayDate", "")

        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)
            order = await repo.get_order_by_txn_ref_for_update(vnp_txn_ref)
            if not order:
                return (
                    False,
                    f"Không tìm thấy đơn hàng với mã đối soát {vnp_txn_ref}.",
                    "",
                    PaymentTargetType.UNSPECIFIED,
                    "",
                    PlanType.UNSPECIFIED,
                    None,
                    None,
                )

            # Security: Verify order ownership
            if order.user_id != user_id:
                logger.warning(
                    "[VNPAY] Security violation: User %s attempted to verify order %s belonging to user %s",
                    user_id,
                    order.id,
                    order.user_id,
                )
                return (
                    False,
                    "Đơn hàng không thuộc về tài khoản này.",
                    order.id,
                    order.target_type,
                    order.target_id,
                    order.plan_type,
                    None,
                    None,
                )

            # Idempotency guard: never allow replayed error/cancel callbacks to overwrite a COMPLETED order
            if order.status == PaymentOrderStatus.COMPLETED:
                logger.info(
                    "[VNPAY] Order %s (TxnRef: %s) already COMPLETED; ignoring subsequent callback code %s",
                    order.id,
                    vnp_txn_ref,
                    vnp_response_code,
                )
                return (
                    True,
                    "Đơn hàng đã được thanh toán thành công trước đó.",
                    order.id,
                    order.target_type,
                    order.target_id,
                    order.plan_type,
                    None,
                    None,
                )

            # Check Amount Tampering
            vnp_amount_raw = query_params.get("vnp_Amount", "0")
            try:
                vnp_amount_val = float(vnp_amount_raw) / 100.0
            except ValueError:
                vnp_amount_val = 0.0

            if abs(vnp_amount_val - order.amount) > 0.01:
                logger.warning(
                    "[VNPAY] Amount tampering detected for TxnRef %s: received %s, expected %s",
                    vnp_txn_ref,
                    vnp_amount_val,
                    order.amount,
                )
                order.mark_failed(
                    error_message="Số tiền thanh toán không khớp với giá trị đơn hàng."
                )
                await repo.save_order(order)
                return (
                    False,
                    "Số tiền thanh toán không khớp với giá trị đơn hàng.",
                    order.id,
                    order.target_type,
                    order.target_id,
                    order.plan_type,
                    None,
                    None,
                )

            # Audit log transaction
            tx = PaymentTransaction(
                id=str(uuid7()),
                order_id=order.id,
                vnp_transaction_no=vnp_transaction_no,
                vnp_response_code=vnp_response_code,
                vnp_bank_code=vnp_bank_code,
                vnp_pay_date=vnp_pay_date,
                raw_payload=json.dumps(query_params, ensure_ascii=False),
                created_at=datetime.now(UTC).isoformat(),
            )
            await repo.save_transaction(tx)

            if vnp_response_code == "00" and query_params.get(
                "vnp_TransactionStatus", "00"
            ) in ("", "00"):
                should_emit_completed = order.status != PaymentOrderStatus.COMPLETED
                if should_emit_completed:
                    order.mark_completed(
                        transaction_id=vnp_transaction_no, paid_at=vnp_pay_date
                    )
                    await repo.save_order(order)

                # Fulfill purchase / subscription access
                purchase_res, sub_res = await self.fulfill_access(
                    repo,
                    order.user_id,
                    order.target_type,
                    order.target_id,
                    order.amount,
                    session=session,
                )
                item_title = (
                    await self._resolve_item_title(
                        session, order.target_type, order.target_id, order.plan_type
                    )
                    if should_emit_completed
                    else ""
                )

                logger.info(
                    "[VNPAY] Verified & completed order %s for TxnRef %s",
                    order.id,
                    vnp_txn_ref,
                )
            elif vnp_response_code == "24":
                order.mark_cancelled()
                await repo.save_order(order)
                logger.info(
                    "[VNPAY] Payment cancelled by user on gateway portal for TxnRef %s",
                    vnp_txn_ref,
                )
                return (
                    False,
                    "Giao dịch thanh toán đã bị hủy bởi người dùng.",
                    order.id,
                    order.target_type,
                    order.target_id,
                    order.plan_type,
                    None,
                    None,
                )
            else:
                order.mark_failed(error_message=f"Mã lỗi VNPay: {vnp_response_code}")
                await repo.save_order(order)
                logger.warning(
                    "[VNPAY] Payment failed for TxnRef %s with code %s",
                    vnp_txn_ref,
                    vnp_response_code,
                )
                return (
                    False,
                    f"Thanh toán thất bại hoặc đã bị hủy (Mã lỗi: {vnp_response_code}).",
                    order.id,
                    order.target_type,
                    order.target_id,
                    order.plan_type,
                    None,
                    None,
                )

        if should_emit_completed:
            await EventBus.publish(
                PaymentCompletedDomainEvent(
                    order_id=order.id,
                    user_id=order.user_id,
                    target_type=order.target_type.value,
                    target_id=order.target_id,
                    item_title=item_title,
                    amount=order.amount,
                    currency=order.currency,
                    transaction_ref=vnp_transaction_no or vnp_txn_ref,
                )
            )

        return (
            True,
            "Thanh toán VNPay thành công!",
            order.id,
            order.target_type,
            order.target_id,
            order.plan_type,
            purchase_res,
            sub_res,
        )

    async def process_vnpay_ipn(self, query_params: dict[str, str]) -> dict[str, str]:
        """Server-to-Server IPN Callback handler for VNPay Webhook."""
        valid_sig, _ = VNPayService.verify_response_signature(query_params)
        if not valid_sig:
            return {"RspCode": "97", "Message": "Invalid Checksum"}

        vnp_txn_ref = query_params.get("vnp_TxnRef", "")
        vnp_response_code = query_params.get("vnp_ResponseCode", "")
        vnp_transaction_no = query_params.get("vnp_TransactionNo", "")
        vnp_bank_code = query_params.get("vnp_BankCode", "")
        vnp_pay_date = query_params.get("vnp_PayDate", "")

        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)
            order = await repo.get_order_by_txn_ref_for_update(vnp_txn_ref)
            if not order:
                return {"RspCode": "01", "Message": "Order not found"}

            if order.status == PaymentOrderStatus.COMPLETED:
                return {"RspCode": "02", "Message": "Order already confirmed"}

            # Check Amount Tampering
            vnp_amount_raw = query_params.get("vnp_Amount", "0")
            try:
                vnp_amount_val = float(vnp_amount_raw) / 100.0
            except ValueError:
                vnp_amount_val = 0.0

            if abs(vnp_amount_val - order.amount) > 0.01:
                logger.warning(
                    "[VNPAY IPN] Amount tampering detected for TxnRef %s", vnp_txn_ref
                )
                order.mark_failed(error_message="Invalid Amount")
                await repo.save_order(order)
                return {"RspCode": "04", "Message": "Invalid Amount"}

            tx = PaymentTransaction(
                id=str(uuid7()),
                order_id=order.id,
                vnp_transaction_no=vnp_transaction_no,
                vnp_response_code=vnp_response_code,
                vnp_bank_code=vnp_bank_code,
                vnp_pay_date=vnp_pay_date,
                raw_payload=json.dumps(query_params, ensure_ascii=False),
                created_at=datetime.now(UTC).isoformat(),
            )
            await repo.save_transaction(tx)

            should_emit_ipn = False
            ipn_item_title = ""
            if vnp_response_code == "00" and query_params.get(
                "vnp_TransactionStatus", "00"
            ) in ("", "00"):
                should_emit_ipn = True
                order.mark_completed(
                    transaction_id=vnp_transaction_no, paid_at=vnp_pay_date
                )
                await repo.save_order(order)
                await self.fulfill_access(
                    repo,
                    order.user_id,
                    order.target_type,
                    order.target_id,
                    order.amount,
                    session=session,
                )
                ipn_item_title = await self._resolve_item_title(
                    session, order.target_type, order.target_id, order.plan_type
                )
                logger.info(
                    "[VNPAY IPN] Order %s fulfilled successfully via IPN", order.id
                )
            elif vnp_response_code == "24":
                order.mark_cancelled()
                await repo.save_order(order)
                logger.info("[VNPAY IPN] Order %s marked CANCELLED via IPN", order.id)
            else:
                order.mark_failed(error_message=f"IPN failed code: {vnp_response_code}")
                await repo.save_order(order)
                logger.info("[VNPAY IPN] Order %s marked FAILED via IPN", order.id)

        if should_emit_ipn:
            await EventBus.publish(
                PaymentCompletedDomainEvent(
                    order_id=order.id,
                    user_id=order.user_id,
                    target_type=order.target_type.value,
                    target_id=order.target_id,
                    item_title=ipn_item_title,
                    amount=order.amount,
                    currency=order.currency,
                    transaction_ref=vnp_transaction_no or vnp_txn_ref,
                )
            )

        return {"RspCode": "00", "Message": "Confirm Success"}

    async def fulfill_access(
        self,
        repo: IPaymentRepository,
        user_id: str,
        target_type: PaymentTargetType,
        target_id: str,
        amount: float,
        session: Any = None,
    ) -> tuple[
        CoursePurchase | None,
        UserSubscription | None,
    ]:
        now_dt = datetime.now(UTC)
        now_str = now_dt.isoformat()

        if target_type == PaymentTargetType.COURSE:
            already = await repo.has_active_purchase(user_id, target_id)
            if not already:
                purchase = CoursePurchase(
                    id=str(uuid7()),
                    user_id=user_id,
                    course_id=target_id,
                    amount=amount,
                    currency="VND",
                    status=PurchaseStatus.COMPLETED,
                    payment_method="VNPAY",
                    created_at=now_str,
                )
                saved_p = await repo.save_purchase(purchase)
                return saved_p, None
            return None, None

        if target_type == PaymentTargetType.SPECIALIZATION:
            course_ids = await repo.get_specialization_course_ids(target_id)
            if not course_ids and session is not None and self._catalog_repo_factory:
                spec, _ = await self._catalog_repo_factory(session).get_specialization(
                    target_id, published_only=False
                )
                if spec and spec.course_ids:
                    course_ids = list(spec.course_ids)

            unowned_ids = [
                cid
                for cid in course_ids
                if not await repo.has_active_purchase(user_id, cid)
            ]

            per_course_amount = (
                round(float(amount) / len(unowned_ids), 2) if unowned_ids else 0.0
            )
            first_saved: CoursePurchase | None = None
            for cid in unowned_ids:
                purchase = CoursePurchase(
                    id=str(uuid7()),
                    user_id=user_id,
                    course_id=cid,
                    amount=per_course_amount,
                    currency="VND",
                    status=PurchaseStatus.COMPLETED,
                    payment_method="VNPAY_SPECIALIZATION",
                    created_at=now_str,
                )
                saved_p = await repo.save_purchase(purchase)
                if first_saved is None:
                    first_saved = saved_p
            return first_saved, None

        if target_type == PaymentTargetType.SYSTEM_SUBSCRIPTION:
            synced_sub = await self._sync_user_subscription(repo, user_id)
            return None, synced_sub

        return None, None

    async def _sync_user_subscription(
        self, repo: IPaymentRepository, user_id: str
    ) -> UserSubscription | None:
        """Deterministically calculate and sync active UserSubscription from all COMPLETED SYSTEM_SUBSCRIPTION orders."""
        orders = await repo.list_user_orders(user_id)
        completed_sub_orders = [
            o
            for o in orders
            if o.status == PaymentOrderStatus.COMPLETED
            and o.target_type == PaymentTargetType.SYSTEM_SUBSCRIPTION
        ]
        if not completed_sub_orders:
            return None

        completed_sub_orders.sort(key=lambda x: x.created_at)

        now_dt = datetime.now(UTC)
        current_exp_dt: datetime | None = None
        first_start_str = completed_sub_orders[0].created_at
        latest_plan_type = completed_sub_orders[-1].plan_type

        for o in completed_sub_orders:
            days = (
                DEFAULT_YEARLY_PLAN_DAYS
                if o.plan_type == PlanType.YEARLY
                else DEFAULT_MONTHLY_PLAN_DAYS
            )
            try:
                order_dt = datetime.fromisoformat(o.created_at)
                if order_dt.tzinfo is None:
                    order_dt = order_dt.replace(tzinfo=UTC)
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "Failed to parse order creation timestamp %s: %s", o.created_at, exc
                )
                order_dt = now_dt

            if current_exp_dt is None or current_exp_dt < order_dt:
                current_exp_dt = order_dt + timedelta(days=days)
            else:
                current_exp_dt = current_exp_dt + timedelta(days=days)

        if not current_exp_dt:
            return None

        is_active = current_exp_dt > now_dt
        sub_status = (
            SubscriptionStatus.ACTIVE if is_active else SubscriptionStatus.EXPIRED
        )

        existing_sub = await repo.get_active_subscription(user_id)
        if not existing_sub:
            existing_sub = await repo.get_user_subscription(user_id)
        sub_id = existing_sub.id if existing_sub else str(uuid7())

        sub = UserSubscription(
            id=sub_id,
            user_id=user_id,
            plan_type=latest_plan_type,
            status=sub_status,
            starts_at=first_start_str,
            expires_at=current_exp_dt.isoformat(),
            created_at=completed_sub_orders[0].created_at,
        )

        saved_s = await repo.save_subscription(sub)
        return saved_s if is_active else None

    async def list_user_purchases(
        self, user_id: str
    ) -> tuple[
        list[CoursePurchase],
        list[PaymentOrder],
        dict[str, str],
        UserSubscription | None,
    ]:
        reconciled_events: list[PaymentCompletedDomainEvent] = []
        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)
            orders = await repo.list_user_orders(user_id)

            now_dt = datetime.now(UTC)
            reconciled_any = False

            for o in orders:
                if o.status == PaymentOrderStatus.PENDING:
                    try:
                        c_dt_str = str(o.created_at).replace("Z", "+00:00")
                        c_dt = datetime.fromisoformat(c_dt_str)
                        if c_dt.tzinfo is None:
                            c_dt = c_dt.replace(tzinfo=UTC)
                        age_minutes = (now_dt - c_dt).total_seconds() / 60.0
                    except Exception as exc:  # noqa: BLE001
                        logger.warning(
                            "Failed to parse order created_at timestamp %s for age calculation: %s",
                            o.created_at,
                            exc,
                        )
                        age_minutes = 999.0

                    if age_minutes >= 0:
                        locked_order = await repo.get_order_by_txn_ref_for_update(
                            o.vnp_txn_ref
                        )
                        if (
                            not locked_order
                            or locked_order.status != PaymentOrderStatus.PENDING
                        ):
                            continue

                        reconciled_any = True
                        try:
                            res = await VNPayService.query_dr_transaction(
                                vnp_txn_ref=locked_order.vnp_txn_ref,
                                order_created_at_iso=locked_order.created_at,
                            )
                            resp_code = str(res.get("vnp_ResponseCode", "") or "")
                            txn_status = str(res.get("vnp_TransactionStatus", "") or "")

                            if resp_code == "00" and txn_status == "00":
                                vnp_amount_raw = res.get("vnp_Amount")
                                try:
                                    dr_amount = (
                                        float(vnp_amount_raw) / 100.0
                                        if vnp_amount_raw not in (None, "")
                                        else -1.0
                                    )
                                except (ValueError, TypeError):
                                    dr_amount = -1.0
                                if abs(dr_amount - locked_order.amount) > 0.01:
                                    logger.warning(
                                        "[LAZY RECONCILE] Amount mismatch for order %s: DR=%s, expected=%s",
                                        locked_order.id,
                                        dr_amount,
                                        locked_order.amount,
                                    )
                                    locked_order.mark_failed(
                                        error_message="Số tiền QueryDR không khớp với đơn hàng."
                                    )
                                    await repo.save_order(locked_order)
                                    continue

                                txn_no = str(
                                    res.get("vnp_TransactionNo")
                                    or locked_order.vnp_txn_ref
                                )
                                pay_date = str(res.get("vnp_PayDate", "") or "")
                                locked_order.mark_completed(
                                    transaction_id=txn_no, paid_at=pay_date
                                )
                                await repo.save_order(locked_order)
                                await repo.save_transaction(
                                    PaymentTransaction(
                                        id=str(uuid7()),
                                        order_id=locked_order.id,
                                        vnp_transaction_no=txn_no,
                                        vnp_response_code=resp_code,
                                        vnp_bank_code=str(
                                            res.get("vnp_BankCode", "") or ""
                                        ),
                                        vnp_pay_date=pay_date,
                                        raw_payload=json.dumps(res, ensure_ascii=False),
                                        created_at=datetime.now(UTC).isoformat(),
                                    )
                                )
                                await self.fulfill_access(
                                    repo,
                                    locked_order.user_id,
                                    locked_order.target_type,
                                    locked_order.target_id,
                                    locked_order.amount,
                                    session=session,
                                )
                                item_title = await self._resolve_item_title(
                                    session,
                                    locked_order.target_type,
                                    locked_order.target_id,
                                    locked_order.plan_type,
                                )
                                reconciled_events.append(
                                    PaymentCompletedDomainEvent(
                                        order_id=locked_order.id,
                                        user_id=locked_order.user_id,
                                        target_type=locked_order.target_type.value,
                                        target_id=locked_order.target_id,
                                        item_title=item_title,
                                        amount=locked_order.amount,
                                        currency=locked_order.currency,
                                        transaction_ref=txn_no,
                                    )
                                )
                                logger.info(
                                    "[LAZY RECONCILE] Auto-fulfilled order %s for user %s",
                                    locked_order.id,
                                    user_id,
                                )
                            elif txn_status in ("24", "11", "02") or resp_code in (
                                "24",
                                "11",
                                "02",
                            ):
                                locked_order.mark_cancelled()
                                await repo.save_order(locked_order)
                                logger.info(
                                    "[LAZY RECONCILE] Order %s marked CANCELLED for user %s",
                                    locked_order.id,
                                    user_id,
                                )
                            elif txn_status in (
                                "01",
                                "07",
                                "09",
                                "97",
                                "99",
                            ) or resp_code in (
                                "01",
                                "07",
                                "09",
                                "97",
                                "99",
                            ):
                                if age_minutes >= 15.0:
                                    locked_order.mark_failed(
                                        error_message=f"DR txn_status: {txn_status}, resp_code: {resp_code}"
                                    )
                                    await repo.save_order(locked_order)
                            else:
                                if age_minutes >= 15.0:
                                    locked_order.mark_expired()
                                    await repo.save_order(locked_order)
                        except Exception as ex:  # noqa: BLE001
                            logger.warning(
                                "[LAZY RECONCILE] Error reconciling order %s: %s",
                                locked_order.id,
                                ex,
                            )
                            if age_minutes >= 15.0:
                                locked_order.mark_expired()
                                await repo.save_order(locked_order)

            if reconciled_any:
                orders = await repo.list_user_orders(user_id)

            purchases = await repo.list_user_purchases(user_id)
            course_ids = [
                o.target_id for o in orders if o.target_type == PaymentTargetType.COURSE
            ]
            titles_map = await repo.get_course_titles(course_ids)
            spec_ids = [
                o.target_id
                for o in orders
                if o.target_type == PaymentTargetType.SPECIALIZATION
            ]
            if spec_ids:
                spec_titles = await repo.get_specialization_titles(spec_ids)
                titles_map.update(spec_titles)

            active_sub = await repo.get_active_subscription(user_id)
            if not active_sub or not active_sub.is_currently_active():
                active_sub = await self._sync_user_subscription(repo, user_id)
            if active_sub and not active_sub.is_currently_active():
                active_sub = None

        for ev in reconciled_events:
            await EventBus.publish(ev)

        return purchases, orders, titles_map, active_sub

    async def get_admin_payment_stats(
        self, current_user: CurrentUser
    ) -> AdminPaymentStats:
        if not current_user.is_admin:
            raise PermissionError(ADMIN_REQUIRED_MESSAGE)
        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)
            return await repo.get_admin_payment_stats()

    async def get_admin_payment_trend(
        self, current_user: CurrentUser, days: int = 0
    ) -> list[AdminPaymentTrendPoint]:
        if not current_user.is_admin:
            raise PermissionError(ADMIN_REQUIRED_MESSAGE)
        window = build_trend_window(normalize_trend_days(days))
        async with async_session_scope() as session:
            repo = self.repository or PaymentRepository(session)
            return await repo.get_admin_payment_trend(window)
