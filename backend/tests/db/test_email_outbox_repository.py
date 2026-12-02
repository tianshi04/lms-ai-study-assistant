import asyncio
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import update
from uuid6 import uuid7

from src.modules.notification.application.email_outbox_usecase import EmailOutboxUseCase
from src.modules.notification.domain import (
    EmailCategory,
    EmailDeliveryStatus,
    EmailOutbox,
)
from src.modules.notification.infrastructure.email_providers import SmtpEmailProvider
from src.modules.notification.infrastructure.email_templates import render_otp_email
from src.modules.notification.infrastructure.models import EmailOutboxModel
from src.modules.notification.infrastructure.repository import (
    PostgresEmailOutboxRepository,
)
from src.shared.infrastructure.database import async_session_scope
from tests.conftest import check_postgres_available


@pytest.mark.asyncio(loop_scope="function")
async def test_postgres_email_outbox_repository_lifecycle():
    check_postgres_available()
    now = datetime.now(UTC)
    tag = uuid7().hex[:10]
    idem_key = f"test_idem_{tag}"
    mail_id = f"mail_db_{tag}"
    stale_id = f"mail_stale_{tag}"

    item = EmailOutbox(
        id=mail_id,
        recipient_email=f"dbtest_{tag}@example.com",
        recipient_name="DB Tester",
        subject=f"[LMS AI Platform] Outbox DB Test {tag}",
        html_body="<p>Hello Outbox</p>",
        text_body="Hello Outbox",
        category=EmailCategory.TRANSACTIONAL,
        status=EmailDeliveryStatus.PENDING,
        idempotency_key=idem_key,
        next_attempt_at=now - timedelta(seconds=5),
        created_at=now,
        updated_at=now,
    )
    duplicate = EmailOutbox(
        id=f"mail_dup_{tag}",
        recipient_email=f"dbtest_{tag}@example.com",
        subject="Duplicate should skip",
        html_body="<p>Dup</p>",
        idempotency_key=idem_key,
        next_attempt_at=now,
        created_at=now,
        updated_at=now,
    )

    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        saved = await repo.enqueue(item)
        assert saved is not None
        assert saved.id == mail_id

        dup_res = await repo.enqueue(duplicate)
        assert dup_res is None

    # Claim due batch atomically transitions PENDING -> SENDING and increments attempts
    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        claimed = await repo.claim_due_batch(datetime.now(UTC), limit=50)
        claimed_ids = {c.id for c in claimed}
        assert mail_id in claimed_ids

        fetched = await repo.get_by_id(mail_id)
        assert fetched is not None
        assert fetched.status == EmailDeliveryStatus.SENDING
        assert fetched.attempts == 1

    # Simulate stale SENDING recovery & manual retry
    stale_time = datetime.now(UTC) - timedelta(minutes=10)
    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        await repo.enqueue(
            EmailOutbox(
                id=stale_id,
                recipient_email=f"stale_{tag}@example.com",
                subject=f"Stale Test {tag}",
                html_body="<p>Stale</p>",
                status=EmailDeliveryStatus.PENDING,
                next_attempt_at=stale_time,
                created_at=stale_time,
                updated_at=stale_time,
            )
        )
        await session.execute(
            update(EmailOutboxModel)
            .where(EmailOutboxModel.id == stale_id)
            .values(
                status=EmailDeliveryStatus.SENDING.value,
                updated_at=stale_time,
            )
        )
        await session.flush()

    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        recovered = await repo.recover_stale_sending(
            datetime.now(UTC) - timedelta(minutes=5), datetime.now(UTC)
        )
        assert recovered >= 1
        stale_row = await repo.get_by_id(stale_id)
        assert stale_row is not None
        assert stale_row.status == EmailDeliveryStatus.PENDING

    # Pagination & search filter + manual retry reset
    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        items, total = await repo.list_paginated(search_query=tag, page=1, page_size=10)
        assert total == 2
        assert len(items) == 2

        reset_item = await repo.reset_for_manual_retry(mail_id, datetime.now(UTC))
        assert reset_item is not None
        assert reset_item.status == EmailDeliveryStatus.PENDING
        assert reset_item.attempts == 0

        counts = await repo.get_overview_counts()
        assert counts["TOTAL"] >= 2


@pytest.mark.asyncio(loop_scope="function")
async def test_outbox_priority_ordering_otp_jumps_ahead_of_broadcasts():
    """Verify OTP and Transactional emails preempt older Announcement/Community/Academic queues."""
    check_postgres_available()
    now = datetime.now(UTC)
    tag = uuid7().hex[:10]

    ann_id = f"mail_prio_ann_{tag}"
    com_id = f"mail_prio_com_{tag}"
    aca_id = f"mail_prio_aca_{tag}"
    tx_id = f"mail_prio_tx_{tag}"
    otp_id = f"mail_prio_otp_{tag}"

    # Broadcast announcement queued 10 minutes ago, OTP queued 1 second ago
    rows = [
        EmailOutbox(
            id=ann_id,
            recipient_email=f"ann_{tag}@example.com",
            subject=f"[LMS AI Platform] Thông báo bảo trì {tag}",
            html_body="<p>Broadcast</p>",
            category=EmailCategory.ANNOUNCEMENT,
            status=EmailDeliveryStatus.PENDING,
            next_attempt_at=now - timedelta(minutes=10),
            created_at=now - timedelta(minutes=10),
            updated_at=now - timedelta(minutes=10),
        ),
        EmailOutbox(
            id=com_id,
            recipient_email=f"com_{tag}@example.com",
            subject=f"[LMS AI Platform] Phản hồi diễn đàn {tag}",
            html_body="<p>Forum</p>",
            category=EmailCategory.COMMUNITY,
            status=EmailDeliveryStatus.PENDING,
            next_attempt_at=now - timedelta(minutes=8),
            created_at=now - timedelta(minutes=8),
            updated_at=now - timedelta(minutes=8),
        ),
        EmailOutbox(
            id=aca_id,
            recipient_email=f"aca_{tag}@example.com",
            subject=f"[LMS AI Platform] Nhắc lịch học {tag}",
            html_body="<p>Academic</p>",
            category=EmailCategory.ACADEMIC,
            status=EmailDeliveryStatus.PENDING,
            next_attempt_at=now - timedelta(minutes=6),
            created_at=now - timedelta(minutes=6),
            updated_at=now - timedelta(minutes=6),
        ),
        EmailOutbox(
            id=tx_id,
            recipient_email=f"tx_{tag}@example.com",
            subject=f"[LMS AI Platform] Biên lai thanh toán {tag}",
            html_body="<p>Receipt</p>",
            category=EmailCategory.TRANSACTIONAL,
            status=EmailDeliveryStatus.PENDING,
            next_attempt_at=now - timedelta(minutes=4),
            created_at=now - timedelta(minutes=4),
            updated_at=now - timedelta(minutes=4),
        ),
        EmailOutbox(
            id=otp_id,
            recipient_email=f"otp_{tag}@example.com",
            subject="[LMS AI Platform] Mã xác thực OTP của bạn",
            html_body="<p>Xác thực OTP: 839201</p>",
            text_body="OTP: 839201",
            category=EmailCategory.TRANSACTIONAL,
            status=EmailDeliveryStatus.PENDING,
            next_attempt_at=now - timedelta(seconds=1),
            created_at=now - timedelta(seconds=1),
            updated_at=now - timedelta(seconds=1),
        ),
    ]

    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        inserted = await repo.enqueue_batch(rows)
        assert inserted == 5

    expected_order = [otp_id, tx_id, aca_id, com_id, ann_id]
    expected_set = set(expected_order)

    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        claimed = await repo.claim_due_batch(datetime.now(UTC), limit=200)
        matched = [c.id for c in claimed if c.id in expected_set]
        assert matched == expected_order

        # Also verify OTP body scrubbing persists in PostgreSQL via save_delivery_result
        otp_item = next(c for c in claimed if c.id == otp_id)
        otp_item.mark_sent(datetime.now(UTC))
        EmailOutboxUseCase._redact_otp_body_if_needed(otp_item)
        await repo.save_delivery_result(otp_item)

    async with async_session_scope() as session:
        repo = PostgresEmailOutboxRepository(session)
        reloaded_otp = await repo.get_by_id(otp_id)
        assert reloaded_otp is not None
        assert reloaded_otp.status == EmailDeliveryStatus.SENT
        assert "839201" not in reloaded_otp.html_body
        assert "839201" not in reloaded_otp.text_body


@pytest.mark.asyncio(loop_scope="function")
async def test_live_mailpit_smtp_outbox_delivery():
    """Verify real SMTP MIME delivery from Postgres Outbox into running Mailpit container."""
    check_postgres_available()

    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get("http://localhost:8025/api/v1/messages")
            if resp.status_code != 200:
                pytest.skip("Mailpit HTTP API is not reachable on localhost:8025")
    except Exception:  # noqa: BLE001
        pytest.skip("Mailpit container is not running on localhost:8025")

    tag = uuid7().hex[:10]
    recipient = f"live-mailpit-{tag}@lms-ai.edu.vn"
    rendered = render_otp_email(
        otp_code="918273",
        purpose_label="Kiểm thử SMTP thực tế",
        expires_minutes=10,
        brand_name="LMS AI Platform",
    )
    provider = SmtpEmailProvider(
        host="localhost",
        port=1025,
        from_address="no-reply@lms-ai.edu.vn",
        from_name="LMS AI Platform",
    )
    uc = EmailOutboxUseCase(provider_factory=lambda: provider)
    queued = await uc.enqueue_email(
        recipient_email=recipient,
        recipient_name="Học viên Mailpit",
        subject=f"{rendered.subject} [{tag}]",
        html_body=rendered.html_body,
        text_body=rendered.text_body,
        category=EmailCategory.TRANSACTIONAL,
    )
    assert queued is not None

    dispatched = await uc.dispatch_specific(queued.id)
    assert dispatched is not None
    assert dispatched.status == EmailDeliveryStatus.SENT
    assert dispatched.sent_at is not None

    # Allow Mailpit a brief moment to index the received SMTP message
    found = None
    async with httpx.AsyncClient(timeout=3.0) as client:
        for _ in range(5):
            r = await client.get(
                "http://localhost:8025/api/v1/search", params={"query": tag}
            )
            if r.status_code == 200:
                data = r.json()
                msgs = data.get("messages") or []
                if msgs:
                    found = msgs[0]
                    break
            await asyncio.sleep(0.2)

    assert found is not None, f"Mailpit did not receive email for tag {tag}"
    assert found["From"]["Address"] == "no-reply@lms-ai.edu.vn"
    assert found["To"][0]["Address"] == recipient
    assert tag in found["Subject"]
