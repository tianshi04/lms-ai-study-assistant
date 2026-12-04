from dataclasses import dataclass

from src.shared.domain.events import DomainEvent


@dataclass
class PaymentCompletedDomainEvent(DomainEvent):
    order_id: str = ""
    user_id: str = ""
    target_type: str = ""
    target_id: str = ""
    item_title: str = ""
    amount: float = 0.0
    currency: str = "VND"
    transaction_ref: str = ""
