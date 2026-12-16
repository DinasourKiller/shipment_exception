"""Reusable Email Provider Adapters for SMTP and HTTPS REST Gateways.

Supports:
- SMTP Relay (Gmail, Microsoft 365, AWS SES, Custom SMTP)
- Brevo REST API
- Resend REST API
- SendGrid REST API
- Custom HTTPS Webhook

Normalizes responses, extracts provider message IDs, parses Retry-After headers,
and classifies temporary vs. permanent delivery failures.
"""

import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import parsedate_to_datetime
import smtplib
import socket
import time
from typing import Any, Dict, List, Optional

import httpx


class ErrorClassification:
    """Standardized delivery error classifications for retry and dead-letter decisions."""

    NONE = "NONE"
    PERMANENT_AUTH = "PERMANENT_AUTH"
    PERMANENT_RECIPIENT = "PERMANENT_RECIPIENT"
    PERMANENT_REQUEST = "PERMANENT_REQUEST"
    TEMPORARY_RATE_LIMIT = "TEMPORARY_RATE_LIMIT"
    TEMPORARY_NETWORK = "TEMPORARY_NETWORK"
    TEMPORARY_PROVIDER = "TEMPORARY_PROVIDER"
    AMBIGUOUS_TIMEOUT = "AMBIGUOUS_TIMEOUT"


PERMANENT_ERROR_CLASSES = frozenset(
    {
        ErrorClassification.PERMANENT_AUTH,
        ErrorClassification.PERMANENT_RECIPIENT,
        ErrorClassification.PERMANENT_REQUEST,
    }
)


@dataclass
class EmailMessagePayload:
    """Normalized outbound email message payload."""

    from_name: str
    from_email: str
    to_emails: List[str]
    subject: str
    html_content: str
    text_content: str
    reply_to: Optional[str] = None
    event_code: str = "OPERATIONAL_ADVISORY"
    idempotency_key: Optional[str] = None


@dataclass
class ProviderSendResult:
    """Normalized provider response across SMTP and HTTPS adapters."""

    success: bool
    provider: str
    status: str  # ACCEPTED, FAILED
    message: str
    latency_ms: float = 0.0
    provider_message_id: Optional[str] = None
    error_classification: str = ErrorClassification.NONE
    is_permanent_failure: bool = False
    retry_after_seconds: Optional[int] = None
    http_status: Optional[int] = None


def parse_retry_after_seconds(header_val: Optional[str]) -> Optional[int]:
    """Parse HTTP Retry-After header (integer seconds or HTTP-date) into positive seconds."""
    if not header_val:
        return None
    raw = header_val.strip()
    if raw.isdigit():
        return max(1, int(raw))
    try:
        target_dt = parsedate_to_datetime(raw)
        if target_dt.tzinfo is None:
            target_dt = target_dt.replace(tzinfo=timezone.utc)
        delta = (target_dt - datetime.now(timezone.utc)).total_seconds()
        return max(1, int(delta))
    except Exception:
        return None


def classify_http_failure(status_code: int, body_text: str) -> tuple[str, bool]:
    """Classify an HTTP error status code into (classification, is_permanent)."""
    if status_code in (401, 403):
        return ErrorClassification.PERMANENT_AUTH, True
    if status_code in (400, 404, 422):
        lowered = (body_text or "").lower()
        if "recipient" in lowered or "email" in lowered and "invalid" in lowered:
            return ErrorClassification.PERMANENT_RECIPIENT, True
        return ErrorClassification.PERMANENT_REQUEST, True
    if status_code == 429:
        return ErrorClassification.TEMPORARY_RATE_LIMIT, False
    if status_code >= 500 or status_code == 408:
        return ErrorClassification.TEMPORARY_PROVIDER, False
    return ErrorClassification.TEMPORARY_PROVIDER, False


class BaseEmailProviderAdapter:
    """Abstract interface for email provider adapters."""

    provider_name: str = "UNKNOWN"

    async def send(
        self,
        message: EmailMessagePayload,
        *,
        timeout_sec: float = 15.0,
        **credentials: Any,
    ) -> ProviderSendResult:
        raise NotImplementedError


class SMTPProviderAdapter(BaseEmailProviderAdapter):
    """Reusable SMTP adapter supporting Gmail, Microsoft 365, AWS SES, and Custom SMTP."""

    provider_name = "SMTP_GATEWAY"

    @staticmethod
    def _detect_smtp_vendor(host: str) -> str:
        h = (host or "").strip().lower()
        if "gmail.com" in h:
            return "SMTP_GMAIL"
        if "office365.com" in h or "outlook.com" in h:
            return "SMTP_MICROSOFT365"
        if "amazonaws.com" in h:
            return "SMTP_AWS_SES"
        return "SMTP_CUSTOM"

    @staticmethod
    def _send_sync(
        *,
        host: str,
        port: int,
        security: str,
        username: Optional[str],
        password: Optional[str],
        message: EmailMessagePayload,
        timeout_sec: int = 15,
    ) -> ProviderSendResult:
        vendor = SMTPProviderAdapter._detect_smtp_vendor(host)
        start_time = time.perf_counter()

        mime = MIMEMultipart("alternative")
        mime["Subject"] = message.subject
        mime["From"] = (
            f"{message.from_name} <{message.from_email}>" if message.from_name else message.from_email
        )
        mime["To"] = ", ".join(message.to_emails)
        if message.reply_to:
            mime["Reply-To"] = message.reply_to
        mime["Date"] = datetime.now(timezone.utc).strftime("%a, %d %b %Y %H:%M:%S +0000")

        mime.attach(MIMEText(message.text_content, "plain", "utf-8"))
        mime.attach(MIMEText(message.html_content, "html", "utf-8"))

        server: Optional[smtplib.SMTP] = None
        sent_data_phase = False
        try:
            clean_security = (security or "STARTTLS").upper()
            if clean_security == "SSL_TLS":
                server = smtplib.SMTP_SSL(host, port, timeout=timeout_sec)
                server.ehlo()
            else:
                server = smtplib.SMTP(host, port, timeout=timeout_sec)
                server.ehlo()
                if clean_security == "STARTTLS":
                    server.starttls()
                    server.ehlo()

            if username and password:
                server.login(username, password)

            sent_data_phase = True
            server.sendmail(message.from_email, message.to_emails, mime.as_string())
            try:
                server.quit()
            except Exception:
                pass

            latency_ms = round((time.perf_counter() - start_time) * 1000, 2)
            return ProviderSendResult(
                success=True,
                provider=vendor,
                status="ACCEPTED",
                message=f"Successfully delivered email via {vendor} to {len(message.to_emails)} recipient(s).",
                latency_ms=latency_ms,
                error_classification=ErrorClassification.NONE,
            )
        except smtplib.SMTPAuthenticationError as exc:
            err_msg = (
                exc.smtp_error.decode(errors="ignore")
                if isinstance(exc.smtp_error, bytes)
                else str(exc.smtp_error)
            )
            return ProviderSendResult(
                success=False,
                provider=vendor,
                status="FAILED",
                message=f"SMTP Authentication failed (Code {exc.smtp_code}): {err_msg}",
                error_classification=ErrorClassification.PERMANENT_AUTH,
                is_permanent_failure=True,
            )
        except smtplib.SMTPRecipientsRefused as exc:
            return ProviderSendResult(
                success=False,
                provider=vendor,
                status="FAILED",
                message=f"SMTP recipient refused: {str(exc)}",
                error_classification=ErrorClassification.PERMANENT_RECIPIENT,
                is_permanent_failure=True,
            )
        except smtplib.SMTPDataError as exc:
            code = getattr(exc, "smtp_code", 0) or 0
            err_text = (
                exc.smtp_error.decode(errors="ignore")
                if isinstance(exc.smtp_error, bytes)
                else str(exc.smtp_error)
            )
            # Gmail 550 5.4.5 daily sending limit or 421/450/451 throttling
            if "5.4.5" in err_text or "limit" in err_text.lower() or code in (421, 450, 451, 452):
                return ProviderSendResult(
                    success=False,
                    provider=vendor,
                    status="FAILED",
                    message=f"SMTP rate/quota limit (Code {code}): {err_text}",
                    error_classification=ErrorClassification.TEMPORARY_RATE_LIMIT,
                    is_permanent_failure=False,
                    retry_after_seconds=300,
                )
            is_perm = 500 <= code < 600
            return ProviderSendResult(
                success=False,
                provider=vendor,
                status="FAILED",
                message=f"SMTP data error (Code {code}): {err_text}",
                error_classification=(
                    ErrorClassification.PERMANENT_REQUEST if is_perm else ErrorClassification.TEMPORARY_PROVIDER
                ),
                is_permanent_failure=is_perm,
            )
        except smtplib.SMTPConnectError as exc:
            return ProviderSendResult(
                success=False,
                provider=vendor,
                status="FAILED",
                message=f"Could not establish connection to {host}:{port}: {str(exc)}",
                error_classification=ErrorClassification.TEMPORARY_NETWORK,
                is_permanent_failure=False,
            )
        except (socket.timeout, TimeoutError):
            return ProviderSendResult(
                success=False,
                provider=vendor,
                status="FAILED",
                message=f"Connection to SMTP server {host}:{port} timed out after {timeout_sec}s.",
                error_classification=(
                    ErrorClassification.AMBIGUOUS_TIMEOUT
                    if sent_data_phase
                    else ErrorClassification.TEMPORARY_NETWORK
                ),
                is_permanent_failure=False,
            )
        except Exception as exc:
            return ProviderSendResult(
                success=False,
                provider=vendor,
                status="FAILED",
                message=f"SMTP delivery failure: {str(exc)}",
                error_classification=ErrorClassification.TEMPORARY_PROVIDER,
                is_permanent_failure=False,
            )

    async def send(
        self,
        message: EmailMessagePayload,
        *,
        timeout_sec: float = 15.0,
        **credentials: Any,
    ) -> ProviderSendResult:
        return await asyncio.to_thread(
            self._send_sync,
            host=credentials.get("host") or "",
            port=int(credentials.get("port") or 587),
            security=credentials.get("security") or "STARTTLS",
            username=credentials.get("username"),
            password=credentials.get("password"),
            message=message,
            timeout_sec=int(timeout_sec),
        )


class BaseHTTPProviderAdapter(BaseEmailProviderAdapter):
    """Shared HTTP client execution, timeout handling, Retry-After parsing, and error classification."""

    default_endpoint: str = ""
    requires_api_key: bool = True

    def _build_request(
        self,
        message: EmailMessagePayload,
        *,
        api_key: Optional[str],
        api_endpoint: Optional[str],
    ) -> tuple[str, Dict[str, str], Dict[str, Any]]:
        raise NotImplementedError

    def _extract_message_id(self, resp: httpx.Response) -> Optional[str]:
        return None

    async def send(
        self,
        message: EmailMessagePayload,
        *,
        timeout_sec: float = 15.0,
        **credentials: Any,
    ) -> ProviderSendResult:
        api_key = credentials.get("api_key")
        api_endpoint = credentials.get("api_endpoint")

        if self.requires_api_key and not api_key:
            return ProviderSendResult(
                success=False,
                provider=self.provider_name,
                status="FAILED",
                message=f"{self.provider_name} API key is required for HTTPS Email API mode.",
                error_classification=ErrorClassification.PERMANENT_AUTH,
                is_permanent_failure=True,
            )

        try:
            url, headers, payload = self._build_request(
                message, api_key=api_key, api_endpoint=api_endpoint
            )
        except ValueError as exc:
            return ProviderSendResult(
                success=False,
                provider=self.provider_name,
                status="FAILED",
                message=str(exc),
                error_classification=ErrorClassification.PERMANENT_REQUEST,
                is_permanent_failure=True,
            )

        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=timeout_sec, verify=True) as client:
                resp = await client.post(url, json=payload, headers=headers)
            latency = round((time.perf_counter() - t0) * 1000, 2)

            if 200 <= resp.status_code < 300:
                msg_id = self._extract_message_id(resp)
                return ProviderSendResult(
                    success=True,
                    provider=self.provider_name,
                    status="ACCEPTED",
                    message=f"HTTPS Email API ({self.provider_name}) accepted payload in {latency}ms.",
                    latency_ms=latency,
                    provider_message_id=msg_id,
                    error_classification=ErrorClassification.NONE,
                    http_status=resp.status_code,
                )

            classification, is_perm = classify_http_failure(resp.status_code, resp.text)
            retry_after = parse_retry_after_seconds(resp.headers.get("Retry-After"))
            return ProviderSendResult(
                success=False,
                provider=self.provider_name,
                status="FAILED",
                message=f"HTTPS Email API ({self.provider_name}) returned HTTP {resp.status_code}: {resp.text[:300]}",
                latency_ms=latency,
                error_classification=classification,
                is_permanent_failure=is_perm,
                retry_after_seconds=retry_after,
                http_status=resp.status_code,
            )
        except httpx.TimeoutException as exc:
            return ProviderSendResult(
                success=False,
                provider=self.provider_name,
                status="FAILED",
                message=f"HTTPS Email API ({self.provider_name}) timed out after {timeout_sec}s: {exc}",
                error_classification=ErrorClassification.AMBIGUOUS_TIMEOUT,
                is_permanent_failure=False,
            )
        except httpx.RequestError as exc:
            return ProviderSendResult(
                success=False,
                provider=self.provider_name,
                status="FAILED",
                message=f"HTTPS Email API ({self.provider_name}) network error: {exc}",
                error_classification=ErrorClassification.TEMPORARY_NETWORK,
                is_permanent_failure=False,
            )


class BrevoProviderAdapter(BaseHTTPProviderAdapter):
    provider_name = "BREVO"
    default_endpoint = "https://api.brevo.com/v3/smtp/email"

    def _build_request(
        self, message: EmailMessagePayload, *, api_key: Optional[str], api_endpoint: Optional[str]
    ) -> tuple[str, Dict[str, str], Dict[str, Any]]:
        url = (api_endpoint or "").strip() or self.default_endpoint
        headers = {
            "api-key": str(api_key).strip(),
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        payload: Dict[str, Any] = {
            "sender": {"name": message.from_name, "email": message.from_email},
            "to": [{"email": e} for e in message.to_emails],
            "subject": message.subject,
            "htmlContent": message.html_content,
            "textContent": message.text_content,
        }
        if message.reply_to:
            payload["replyTo"] = {"email": message.reply_to}
        return url, headers, payload

    def _extract_message_id(self, resp: httpx.Response) -> Optional[str]:
        try:
            data = resp.json()
            return data.get("messageId")
        except Exception:
            return None


class ResendProviderAdapter(BaseHTTPProviderAdapter):
    provider_name = "RESEND"
    default_endpoint = "https://api.resend.com/emails"

    def _build_request(
        self, message: EmailMessagePayload, *, api_key: Optional[str], api_endpoint: Optional[str]
    ) -> tuple[str, Dict[str, str], Dict[str, Any]]:
        url = (api_endpoint or "").strip() or self.default_endpoint
        headers = {
            "Authorization": f"Bearer {str(api_key).strip()}",
            "Content-Type": "application/json",
        }
        if message.idempotency_key:
            headers["Idempotency-Key"] = message.idempotency_key
        payload: Dict[str, Any] = {
            "from": f"{message.from_name} <{message.from_email}>",
            "to": message.to_emails,
            "subject": message.subject,
            "html": message.html_content,
            "text": message.text_content,
        }
        if message.reply_to:
            payload["reply_to"] = message.reply_to
        return url, headers, payload

    def _extract_message_id(self, resp: httpx.Response) -> Optional[str]:
        try:
            data = resp.json()
            return data.get("id")
        except Exception:
            return None


class SendGridProviderAdapter(BaseHTTPProviderAdapter):
    provider_name = "SENDGRID"
    default_endpoint = "https://api.sendgrid.com/v3/mail/send"

    def _build_request(
        self, message: EmailMessagePayload, *, api_key: Optional[str], api_endpoint: Optional[str]
    ) -> tuple[str, Dict[str, str], Dict[str, Any]]:
        url = (api_endpoint or "").strip() or self.default_endpoint
        headers = {
            "Authorization": f"Bearer {str(api_key).strip()}",
            "Content-Type": "application/json",
        }
        payload: Dict[str, Any] = {
            "personalizations": [{"to": [{"email": e} for e in message.to_emails]}],
            "from": {"email": message.from_email, "name": message.from_name},
            "subject": message.subject,
            "content": [
                {"type": "text/plain", "value": message.text_content},
                {"type": "text/html", "value": message.html_content},
            ],
        }
        if message.reply_to:
            payload["reply_to"] = {"email": message.reply_to}
        return url, headers, payload

    def _extract_message_id(self, resp: httpx.Response) -> Optional[str]:
        return resp.headers.get("X-Message-Id") or resp.headers.get("x-message-id")


class CustomWebhookProviderAdapter(BaseHTTPProviderAdapter):
    provider_name = "WEBHOOK"
    requires_api_key = False

    def _build_request(
        self, message: EmailMessagePayload, *, api_key: Optional[str], api_endpoint: Optional[str]
    ) -> tuple[str, Dict[str, str], Dict[str, Any]]:
        from app.config import get_settings
        from app.core.ssrf import validate_outbound_url

        url = (api_endpoint or "").strip()
        if not url or not url.startswith(("http://", "https://")):
            raise ValueError("Custom Webhook endpoint URL must start with http:// or https://.")
        try:
            url = validate_outbound_url(url, allow_private_dev=not get_settings().is_production)
        except Exception as exc:
            raise ValueError(f"Webhook URL blocked by SSRF policy: {exc}") from exc
        headers: Dict[str, str] = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {str(api_key).strip()}"
        payload: Dict[str, Any] = {
            "event_code": message.event_code,
            "from_name": message.from_name,
            "from_email": message.from_email,
            "to": message.to_emails,
            "subject": message.subject,
            "text": message.text_content,
            "html": message.html_content,
            "reply_to": message.reply_to,
        }
        return url, headers, payload


def get_email_adapter(delivery_mode: Optional[str], api_provider: Optional[str]) -> BaseEmailProviderAdapter:
    """Resolve the appropriate reusable email provider adapter."""
    mode = (delivery_mode or "SMTP_GATEWAY").strip().upper()
    if mode != "HTTP_API":
        return SMTPProviderAdapter()
    prov = (api_provider or "RESEND").strip().upper()
    if prov == "BREVO":
        return BrevoProviderAdapter()
    if prov == "SENDGRID":
        return SendGridProviderAdapter()
    if prov == "WEBHOOK":
        return CustomWebhookProviderAdapter()
    return ResendProviderAdapter()
