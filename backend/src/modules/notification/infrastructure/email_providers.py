import asyncio
import logging
from collections.abc import Sequence
from email.message import EmailMessage
from email.utils import formataddr

import aiosmtplib
import httpx

from src.modules.notification.domain import (
    RESEND_MAX_BATCH_SIZE,
    EmailMessagePayload,
    IEmailProvider,
)
from src.shared.config import settings

logger = logging.getLogger(__name__)


def _clean_header(val: str) -> str:
    return val.replace("\r", " ").replace("\n", " ").replace("\x00", "").strip()


class DisabledEmailProvider(IEmailProvider):
    """No-op provider used when EMAIL_PROVIDER=disabled (e.g. offline unit tests)."""

    @property
    def provider_name(self) -> str:
        return "disabled"

    @property
    def is_configured(self) -> bool:
        return False

    @property
    def from_address(self) -> str:
        return settings.EMAIL_FROM_ADDRESS

    @property
    def from_name(self) -> str:
        return settings.EMAIL_FROM_NAME

    @property
    def smtp_host(self) -> str:
        return settings.SMTP_HOST

    @property
    def smtp_port(self) -> int:
        return settings.SMTP_PORT

    async def send_email(self, message: EmailMessagePayload) -> None:
        _ = message
        raise RuntimeError(
            "Hệ thống Email đang ở chế độ tạm tắt (EMAIL_PROVIDER=disabled)."
        )


class SmtpEmailProvider(IEmailProvider):
    """Async SMTP provider compatible with Mailpit, Gmail App Password, Brevo, SES, and Resend SMTP."""

    def __init__(
        self,
        host: str,
        port: int,
        from_address: str,
        from_name: str,
        username: str = "",
        password: str = "",
        reply_to: str = "",
        use_tls: bool = False,
        start_tls: bool = False,
        timeout_seconds: float = 15.0,
    ) -> None:
        self._host = host.strip()
        self._port = port
        self._from_address = from_address.strip()
        self._from_name = from_name.strip()
        self._username = username.strip()
        self._password = password
        self._reply_to = reply_to.strip()
        self._use_tls = use_tls
        self._start_tls = start_tls
        self._timeout_seconds = timeout_seconds

    @property
    def provider_name(self) -> str:
        return "smtp"

    @property
    def is_configured(self) -> bool:
        return bool(self._host and self._port > 0 and self._from_address)

    @property
    def from_address(self) -> str:
        return self._from_address

    @property
    def from_name(self) -> str:
        return self._from_name

    @property
    def smtp_host(self) -> str:
        return self._host

    @property
    def smtp_port(self) -> int:
        return self._port

    def _build_mime_message(self, payload: EmailMessagePayload) -> EmailMessage:
        msg = EmailMessage()
        msg["From"] = formataddr(
            (_clean_header(self._from_name), _clean_header(self._from_address))
        )
        clean_rcpt = _clean_header(payload.recipient_email)
        clean_rcpt_name = _clean_header(payload.recipient_name)
        msg["To"] = (
            formataddr((clean_rcpt_name, clean_rcpt)) if clean_rcpt_name else clean_rcpt
        )
        msg["Subject"] = _clean_header(payload.subject)
        if self._reply_to:
            msg["Reply-To"] = _clean_header(self._reply_to)
        if payload.unsubscribe_url:
            msg["List-Unsubscribe"] = f"<{_clean_header(payload.unsubscribe_url)}>"

        plain_text = (
            payload.text_body
            or "Vui lòng mở email bằng trình duyệt hỗ trợ HTML để xem đầy đủ nội dung."
        )
        msg.set_content(plain_text, subtype="plain", charset="utf-8")
        msg.add_alternative(payload.html_body, subtype="html", charset="utf-8")
        return msg

    async def send_email(self, message: EmailMessagePayload) -> None:
        if not self.is_configured:
            raise RuntimeError(
                "Cấu hình SMTP chưa đầy đủ (thiếu SMTP_HOST hoặc EMAIL_FROM_ADDRESS)."
            )
        mime_msg = self._build_mime_message(message)
        await aiosmtplib.send(
            mime_msg,
            hostname=self._host,
            port=self._port,
            username=self._username or None,
            password=self._password or None,
            use_tls=self._use_tls,
            start_tls=self._start_tls,
            timeout=self._timeout_seconds,
        )


class ResendEmailProvider(IEmailProvider):
    """Optional HTTPS API adapter for Resend.com when port 587 is restricted."""

    def __init__(
        self,
        api_key: str,
        api_url: str,
        from_address: str,
        from_name: str,
        reply_to: str = "",
        timeout_seconds: float = 15.0,
    ) -> None:
        self._api_key = api_key.strip()
        self._api_url = api_url.strip()
        self._from_address = from_address.strip()
        self._from_name = from_name.strip()
        self._reply_to = reply_to.strip()
        self._timeout_seconds = timeout_seconds

    @property
    def provider_name(self) -> str:
        return "resend"

    @property
    def is_configured(self) -> bool:
        return bool(self._api_key and self._from_address and self._api_url)

    @property
    def from_address(self) -> str:
        return self._from_address

    @property
    def from_name(self) -> str:
        return self._from_name

    @property
    def smtp_host(self) -> str:
        return "api.resend.com"

    @property
    def smtp_port(self) -> int:
        return 443

    @property
    def _batch_api_url(self) -> str:
        trimmed = self._api_url.rstrip("/")
        if trimmed.endswith("/batch"):
            return trimmed
        return f"{trimmed}/batch"

    def _build_payload_dict(self, message: EmailMessagePayload) -> dict[str, object]:
        body: dict[str, object] = {
            "from": formataddr(
                (_clean_header(self._from_name), _clean_header(self._from_address))
            ),
            "to": [_clean_header(message.recipient_email)],
            "subject": _clean_header(message.subject),
            "html": message.html_body,
        }
        if message.text_body:
            body["text"] = message.text_body
        if self._reply_to:
            body["reply_to"] = _clean_header(self._reply_to)
        if message.unsubscribe_url:
            body["headers"] = {
                "List-Unsubscribe": f"<{_clean_header(message.unsubscribe_url)}>"
            }
        return body

    async def send_email(self, message: EmailMessagePayload) -> None:
        if not self.is_configured:
            raise RuntimeError(
                "Thiếu RESEND_API_KEY hoặc EMAIL_FROM_ADDRESS cho Resend."
            )
        body = self._build_payload_dict(message)

        async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
            resp = await client.post(
                self._api_url,
                headers={
                    "Authorization": f"Bearer {self._api_key}",
                    "Content-Type": "application/json",
                },
                json=body,
            )
        if resp.status_code >= 400:
            raise RuntimeError(
                f"Resend API error ({resp.status_code}): {resp.text[:400]}"
            )

    async def send_email_batch(
        self, messages: Sequence[EmailMessagePayload]
    ) -> list[str | None]:
        """Deliver up to 100 personalized emails per HTTP request via Resend /emails/batch."""
        if not messages:
            return []
        if not self.is_configured:
            err = "Thiếu RESEND_API_KEY hoặc EMAIL_FROM_ADDRESS cho Resend."
            return [err] * len(messages)
        if len(messages) == 1:
            return await super().send_email_batch(messages)

        results: list[str | None] = []
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        total = len(messages)
        async with httpx.AsyncClient(timeout=self._timeout_seconds) as client:
            for start in range(0, total, RESEND_MAX_BATCH_SIZE):
                chunk = messages[start : start + RESEND_MAX_BATCH_SIZE]
                payload_list = [self._build_payload_dict(m) for m in chunk]
                chunk_err: str | None = None
                try:
                    resp = await client.post(
                        self._batch_api_url,
                        headers=headers,
                        json=payload_list,
                    )
                    if resp.status_code >= 400:
                        chunk_err = (
                            f"Resend Batch API error ({resp.status_code}): "
                            f"{resp.text[:400]}"
                        )
                except Exception as exc:  # noqa: BLE001
                    chunk_err = str(exc)

                results.extend([chunk_err] * len(chunk))
                if start + RESEND_MAX_BATCH_SIZE < total:
                    # Pace multi-chunk broadcasts to stay safely under Resend's 2 req/s limit
                    await asyncio.sleep(0.55)
        return results


def get_email_provider() -> IEmailProvider:
    """Build configured IEmailProvider from environment settings."""
    provider = settings.EMAIL_PROVIDER.strip().lower()
    if provider == "smtp":
        return SmtpEmailProvider(
            host=settings.SMTP_HOST,
            port=settings.SMTP_PORT,
            from_address=settings.EMAIL_FROM_ADDRESS,
            from_name=settings.EMAIL_FROM_NAME,
            username=settings.SMTP_USERNAME,
            password=settings.SMTP_PASSWORD,
            reply_to=settings.EMAIL_REPLY_TO,
            use_tls=settings.SMTP_USE_TLS,
            start_tls=settings.SMTP_STARTTLS,
            timeout_seconds=settings.SMTP_TIMEOUT_SECONDS,
        )
    if provider == "resend":
        return ResendEmailProvider(
            api_key=settings.RESEND_API_KEY,
            api_url=settings.RESEND_API_URL,
            from_address=settings.EMAIL_FROM_ADDRESS,
            from_name=settings.EMAIL_FROM_NAME,
            reply_to=settings.EMAIL_REPLY_TO,
            timeout_seconds=settings.SMTP_TIMEOUT_SECONDS,
        )
    if provider not in {"disabled", ""}:
        logger.warning(
            "Unknown EMAIL_PROVIDER '%s', falling back to DisabledEmailProvider",
            settings.EMAIL_PROVIDER,
        )
    return DisabledEmailProvider()
