from dataclasses import dataclass
from datetime import UTC, datetime
from enum import Enum
from typing import Any

from uuid6 import uuid7


def safe_enum_parse[E: Enum](enum_cls: type[E], value: Any, default: E) -> E:
    """Safely parse arbitrary DB string/int/enum representation into domain Enum without raising ValueError."""
    if value is None:
        return default
    if isinstance(value, enum_cls):
        return value
    str_val = str(value).strip()
    if not str_val or str_val.upper() in ("NONE", "NULL", ""):
        return default

    # Direct match against enum values or names
    for member in enum_cls:
        if member.value == str_val or member.name == str_val:
            return member

    # Normalized match stripping common protobuf/DB prefixes
    upper_val = str_val.upper()
    cleaned = (
        upper_val.replace("PLAN_TYPE_", "")
        .replace("SUBSCRIPTION_STATUS_", "")
        .replace("PAYMENT_ORDER_STATUS_", "")
        .replace("PAYMENT_TARGET_TYPE_", "")
        .replace("PURCHASE_STATUS_", "")
    )

    for member in enum_cls:
        if member.value == cleaned or member.name == cleaned:
            return member

    return default


class PlanType(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    MONTHLY = "MONTHLY"
    YEARLY = "YEARLY"


class PurchaseStatus(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    PENDING = "PENDING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    REFUNDED = "REFUNDED"


class SubscriptionStatus(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    ACTIVE = "ACTIVE"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"


class PaymentTargetType(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    COURSE = "COURSE"
    SYSTEM_SUBSCRIPTION = "SYSTEM_SUBSCRIPTION"
    SPECIALIZATION = "SPECIALIZATION"


class PaymentOrderStatus(str, Enum):
    UNSPECIFIED = "UNSPECIFIED"
    PENDING = "PENDING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    EXPIRED = "EXPIRED"
    CANCELLED = "CANCELLED"


@dataclass
class CoursePurchase:
    id: str
    user_id: str
    course_id: str
    amount: float
    currency: str
    status: PurchaseStatus
    payment_method: str
    created_at: str

    @classmethod
    def create(
        cls,
        user_id: str,
        course_id: str,
        amount: float,
        currency: str = "VND",
        payment_method: str = "MOCK",
    ) -> "CoursePurchase":
        now = datetime.now(UTC).isoformat()
        return cls(
            id=str(uuid7()),
            user_id=user_id,
            course_id=course_id,
            amount=amount,
            currency=currency,
            status=PurchaseStatus.COMPLETED,
            payment_method=payment_method,
            created_at=now,
        )


@dataclass
class UserSubscription:
    id: str
    user_id: str
    plan_type: PlanType
    status: SubscriptionStatus
    starts_at: str
    expires_at: str
    created_at: str
    cancelled_at: str | None = None

    def is_currently_active(self) -> bool:
        if self.status != SubscriptionStatus.ACTIVE:
            return False
        try:
            exp_str = str(self.expires_at).replace("Z", "+00:00")
            exp_time = datetime.fromisoformat(exp_str)
            if exp_time.tzinfo is None:
                exp_time = exp_time.replace(tzinfo=UTC)
            now = datetime.now(UTC)
            return exp_time > now
        except (ValueError, TypeError, AttributeError):
            return False

    def cancel(self, cancelled_at: str = "") -> None:
        self.status = SubscriptionStatus.CANCELLED
        self.cancelled_at = cancelled_at or datetime.now(UTC).isoformat()


Subscription = UserSubscription


@dataclass
class PaymentOrder:
    id: str
    user_id: str
    target_type: PaymentTargetType
    target_id: str
    plan_type: PlanType
    amount: float
    currency: str
    status: PaymentOrderStatus
    vnp_txn_ref: str
    created_at: str
    updated_at: str
    transaction_id: str = ""
    paid_at: str = ""
    error_message: str = ""

    def mark_completed(self, transaction_id: str = "", paid_at: str = "") -> None:
        self.status = PaymentOrderStatus.COMPLETED
        self.transaction_id = transaction_id
        self.paid_at = paid_at
        self.updated_at = paid_at or datetime.now(UTC).isoformat()

    def mark_failed(self, error_message: str = "") -> None:
        self.status = PaymentOrderStatus.FAILED
        self.error_message = error_message
        self.updated_at = datetime.now(UTC).isoformat()

    def mark_cancelled(self) -> None:
        self.status = PaymentOrderStatus.CANCELLED
        self.updated_at = datetime.now(UTC).isoformat()

    def mark_expired(self) -> None:
        self.status = PaymentOrderStatus.EXPIRED
        self.updated_at = datetime.now(UTC).isoformat()


@dataclass
class PaymentTransaction:
    id: str
    order_id: str
    vnp_transaction_no: str
    vnp_response_code: str
    vnp_bank_code: str
    vnp_pay_date: str
    raw_payload: str
    created_at: str


@dataclass(frozen=True)
class AdminPaymentStats:
    """Platform-wide revenue, course purchases, and active subscription counters."""

    total_revenue: float = 0.0
    course_purchase_count: int = 0
    active_subscriptions: int = 0


@dataclass(frozen=True)
class AdminPaymentTrendPoint:
    """Completed revenue and course purchase count for one UTC day."""

    date: str
    revenue: float = 0.0
    purchase_count: int = 0
