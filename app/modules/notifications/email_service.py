"""Enterprise Email Dispatch & SMTP Gateway Service.

Provides asynchronous, non-blocking SMTP transport via asyncio.to_thread,
action-based operational trigger dispatching, responsive HTML template formatting,
and live diagnostic handshake validation.
"""

import asyncio
from datetime import datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
import html
import smtplib
import socket
import time
from typing import Any, Dict, List, Optional, Tuple
import uuid
import httpx

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import EntityNotFoundException, ValidationException
from app.core.logging import get_logger
from app.modules.authentication.models import User
from app.modules.roles.models import Role
from app.modules.notifications.models import (
    ActionEmailRule,
    EmailConfiguration,
    Notification,
    NotificationChannel,
    NotificationPriority,
    NotificationStatus,
)
from app.modules.notifications.schemas import (
    ActionEmailRuleUpdateRequest,
    EmailConfigUpdateRequest,
    SendTestEmailRequest,
)

logger = get_logger("control_tower.notifications.email_service")


def render_corporate_html_email(
    title: str,
    body_text: str,
    action_event: str,
    context: Dict[str, Any],
) -> str:
    """Renders a responsive corporate HTML email template styled with BRIDGES theme."""
    safe_title = html.escape(title)
    safe_body = html.escape(body_text).replace("\n", "<br>")

    # Severity or urgency accent color
    accent_color = "#0D5CE5"
    pill_bg = "#EFF6FF"
    pill_color = "#1D4ED8"
    event_label = "OPERATIONAL NOTIFICATION"

    if "CRITICAL" in action_event:
        accent_color = "#DC2626"
        pill_bg = "#FEF2F2"
        pill_color = "#B91C1C"
        event_label = "CRITICAL ALERT"
    elif "HIGH" in action_event or "BREACH" in action_event or "CLAIM" in action_event:
        accent_color = "#D97706"
        pill_bg = "#FEF3C7"
        pill_color = "#92400E"
        event_label = "HIGH PRIORITY ADVISORY"
    elif "POD" in action_event or "RESOLVED" in action_event:
        accent_color = "#16A34A"
        pill_bg = "#DCFCE7"
        pill_color = "#15803D"
        event_label = "OPERATIONAL RESOLUTION"

    # Context items grid
    meta_rows = ""
    field_order = [
        ("Shipment ID", context.get("shipmentId") or context.get("shipment_ref")),
        ("Carrier Partner", context.get("carrierName") or context.get("carrier_name")),
        ("Financial Exposure", context.get("financialImpact") or context.get("financial_impact")),
        ("Corridor / Transit", context.get("corridor") or context.get("transit_corridor")),
        ("Exception Category", context.get("exceptionTitle") or context.get("exception_type")),
        ("Reported Timestamp", context.get("timestamp") or datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")),
    ]

    for label, val in field_order:
        if val:
            meta_rows += f"""
            <tr>
              <td style="padding: 7px 12px; font-size: 11.5px; font-weight: 600; color: #64748B; border-bottom: 1px solid #F1F5F9; width: 38%;">{html.escape(label)}</td>
              <td style="padding: 7px 12px; font-size: 12px; font-weight: 700; color: #0F172A; border-bottom: 1px solid #F1F5F9;">{html.escape(str(val))}</td>
            </tr>
            """

    raw_cta_url = str(context.get("actionUrl") or "http://localhost:3000").strip()
    if not (raw_cta_url.lower().startswith("https://") or raw_cta_url.lower().startswith("http://")):
        raw_cta_url = "http://localhost:3000"
    cta_url = html.escape(raw_cta_url, quote=True)
    safe_title = html.escape(title, quote=True)

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{safe_title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #F8FAFC; padding: 28px 12px;">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 580px; background-color: #FFFFFF; border-radius: 12px; border: 1px solid #E2E8F0; box-shadow: 0 4px 18px rgba(15, 23, 42, 0.05); overflow: hidden;">
          
          <!-- Top Brand Header Bar -->
          <tr>
            <td style="background-color: #0F172A; padding: 18px 24px; border-bottom: 3px solid {accent_color};">
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <span style="font-size: 16px; font-weight: 800; color: #FFFFFF; letter-spacing: 0.5px;">BRIDGES</span>
                    <span style="font-size: 11px; color: #94A3B8; margin-left: 8px;">Shipment Exception Control Tower</span>
                  </td>
                  <td align="right">
                    <span style="display: inline-block; padding: 3px 8px; border-radius: 5px; background-color: {pill_bg}; color: {pill_color}; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px;">
                      {event_label}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Notification Title & Content -->
          <tr>
            <td style="padding: 24px 24px 16px 24px;">
              <h2 style="margin: 0 0 12px 0; font-size: 17px; font-weight: 800; color: #0F172A; line-height: 1.3;">
                {safe_title}
              </h2>
              <div style="font-size: 13px; line-height: 1.55; color: #334155; margin-bottom: 20px;">
                {safe_body}
              </div>

              <!-- Context Table if metadata present -->
              {"<div style='background-color: #F8FAFC; border-radius: 8px; border: 1px solid #E2E8F0; overflow: hidden; margin-bottom: 20px;'><table width='100%' cellpadding='0' cellspacing='0'>" + meta_rows + "</table></div>" if meta_rows else ""}

              <!-- Call to Action Button -->
              <div style="margin: 22px 0 10px 0; text-align: center;">
                <a href="{cta_url}" style="display: inline-block; padding: 11px 26px; background-color: {accent_color}; color: #FFFFFF; font-size: 12.5px; font-weight: 700; text-decoration: none; border-radius: 7px; box-shadow: 0 2px 8px rgba(0,0,0,0.15);">
                  Launch Operational Workspace &rarr;
                </a>
              </div>
            </td>
          </tr>

          <!-- Security Footer & SOC 2 Compliance -->
          <tr>
            <td style="background-color: #F8FAFC; padding: 16px 24px; border-top: 1px solid #F1F5F9; font-size: 10.5px; color: #94A3B8; line-height: 1.4;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span>Tamper-evident audit ledger: SOC 2 Type II &amp; HIPAA Cold-Chain Compliant.</span>
                <span style="font-family: monospace;">SHA-256 Merkle Chained</span>
              </div>
              <div style="margin-top: 6px; font-size: 9.5px; color: #CBD5E1;">
                This automated dispatch was generated by BRIDGES Telemetry 2.0. Do not reply directly to this automated address.
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


async def _send_smtp_adapter_async(
    host: str,
    port: int,
    security: str,
    username: Optional[str],
    password: Optional[str],
    from_name: str,
    from_email: str,
    to_emails: List[str],
    subject: str,
    html_content: str,
    text_content: str,
    reply_to: Optional[str] = None,
    timeout_sec: int = 15,
) -> Tuple[bool, str, float]:
    """Delegate SMTP dispatch to the reusable SMTPProviderAdapter."""
    from app.modules.notifications.providers import EmailMessagePayload, SMTPProviderAdapter

    adapter = SMTPProviderAdapter()
    res = await adapter.send(
        EmailMessagePayload(
            from_name=from_name,
            from_email=from_email,
            to_emails=to_emails,
            subject=subject,
            html_content=html_content,
            text_content=text_content,
            reply_to=reply_to,
        ),
        timeout_sec=float(timeout_sec),
        host=host,
        port=port,
        security=security,
        username=username,
        password=password,
    )
    return res.success, res.message, res.latency_ms


async def _send_http_api_async(
    provider: str,
    api_key: Optional[str],
    api_endpoint: Optional[str],
    from_name: str,
    from_email: str,
    to_emails: List[str],
    subject: str,
    html_content: str,
    text_content: str,
    reply_to: Optional[str] = None,
    event_code: str = "OPERATIONAL_ADVISORY",
) -> Tuple[bool, str, float]:
    """Delegate HTTPS email dispatch to reusable provider adapters (Resend, Brevo, SendGrid, Webhook)."""
    from app.modules.notifications.providers import EmailMessagePayload, get_email_adapter

    adapter = get_email_adapter("HTTP_API", provider)
    res = await adapter.send(
        EmailMessagePayload(
            from_name=from_name,
            from_email=from_email,
            to_emails=to_emails,
            subject=subject,
            html_content=html_content,
            text_content=text_content,
            reply_to=reply_to,
            event_code=event_code,
        ),
        api_key=api_key,
        api_endpoint=api_endpoint,
    )
    return res.success, res.message, res.latency_ms


_EMAIL_SECRET_PREFIX = "enc:v1:"
_EMAIL_FERNET_NAMESPACE = "email_gateway_credentials"


def encrypt_email_secret(plaintext: Optional[str]) -> Optional[str]:
    """Encrypt an SMTP password or API key at rest using Fernet."""
    if not plaintext:
        return None
    if plaintext.startswith(_EMAIL_SECRET_PREFIX):
        return plaintext
    from app.core.encrypted_store import derive_fernet
    token = derive_fernet(_EMAIL_FERNET_NAMESPACE).encrypt(plaintext.encode("utf-8")).decode("utf-8")
    return f"{_EMAIL_SECRET_PREFIX}{token}"


def decrypt_email_secret(stored: Optional[str]) -> Optional[str]:
    """Decrypt a stored credential transparently, preserving legacy plaintext compatibility."""
    if not stored:
        return None
    if not stored.startswith(_EMAIL_SECRET_PREFIX):
        return stored
    from app.core.encrypted_store import derive_fernet
    raw_token = stored[len(_EMAIL_SECRET_PREFIX):]
    return derive_fernet(_EMAIL_FERNET_NAMESPACE).decrypt(raw_token.encode("utf-8")).decode("utf-8")


class EmailService:
    """Core domain service for SMTP gateway management and action-based email dispatching."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_or_create_config(self) -> EmailConfiguration:
        """Retrieves active SMTP configuration or seeds default record if empty."""
        res = await self.session.execute(select(EmailConfiguration))
        config = res.scalars().first()
        if not config:
            config = EmailConfiguration(
                id=uuid.uuid4(),
                is_enabled=False,
                smtp_host="smtp.sendgrid.net",
                smtp_port=587,
                security_protocol="STARTTLS",
                smtp_username="apikey",
                smtp_password="",
                sender_name="BRIDGES Control Tower Alert",
                sender_email="alerts@controltower.corp",
                reply_to_email="support@controltower.corp",
            )
            self.session.add(config)
            await self.session.commit()
            await self.session.refresh(config)
        return config

    async def update_config(self, payload: EmailConfigUpdateRequest) -> EmailConfiguration:
        """Updates email delivery configuration (SMTP Gateway or HTTPS Email API) with conditional validation & encryption."""
        from app.core.exceptions import ValidationException

        config = await self.get_or_create_config()
        mode = (payload.delivery_mode or "SMTP_GATEWAY").strip().upper()
        provider = (payload.api_provider or "RESEND").strip().upper() if payload.api_provider else "RESEND"
        endpoint = payload.api_endpoint.strip() if payload.api_endpoint else None

        if mode == "SMTP_GATEWAY":
            if not payload.smtp_host or not payload.smtp_host.strip():
                raise ValidationException("SMTP host is required when delivery_mode is SMTP_GATEWAY.")
            if payload.smtp_port < 1 or payload.smtp_port > 65535:
                raise ValidationException("SMTP port must be between 1 and 65535.")
        elif mode == "HTTP_API":
            if provider == "WEBHOOK":
                from app.config import get_settings
                from app.core.ssrf import validate_outbound_url

                if not endpoint or not endpoint.startswith(("http://", "https://")):
                    raise ValidationException("Webhook endpoint URL must start with http:// or https://.")
                validate_outbound_url(endpoint, allow_private_dev=not get_settings().is_production)
            elif payload.is_enabled and not (payload.api_key and payload.api_key.strip()) and not getattr(config, "api_key", None):
                raise ValidationException(f"API key is required for {provider} when email dispatching is enabled.")

        config.is_enabled = payload.is_enabled
        config.delivery_mode = mode
        config.api_provider = provider
        config.api_endpoint = endpoint
        if payload.api_key is not None and payload.api_key.strip() != "":
            config.api_key = encrypt_email_secret(payload.api_key.strip())
        config.fallback_to_in_app = bool(payload.fallback_to_in_app)

        config.smtp_host = payload.smtp_host.strip()
        config.smtp_port = payload.smtp_port
        config.security_protocol = payload.security_protocol.strip().upper()
        config.sender_name = payload.sender_name.strip()
        config.sender_email = payload.sender_email.strip().lower()
        config.reply_to_email = payload.reply_to_email.strip().lower() if payload.reply_to_email else None

        if payload.smtp_username is not None:
            config.smtp_username = payload.smtp_username.strip()
        # Only overwrite password if user supplied a new non-empty string
        if payload.smtp_password is not None and payload.smtp_password.strip() != "":
            config.smtp_password = encrypt_email_secret(payload.smtp_password.strip())

        if payload.secondary_enabled is not None:
            config.secondary_enabled = bool(payload.secondary_enabled)
        if payload.secondary_delivery_mode is not None:
            config.secondary_delivery_mode = payload.secondary_delivery_mode.strip().upper()
        if payload.secondary_api_provider is not None:
            config.secondary_api_provider = payload.secondary_api_provider.strip().upper()
        if payload.secondary_api_endpoint is not None:
            config.secondary_api_endpoint = payload.secondary_api_endpoint.strip() or None
        if payload.secondary_api_key is not None and payload.secondary_api_key.strip() != "":
            config.secondary_api_key = encrypt_email_secret(payload.secondary_api_key.strip())
        if payload.secondary_smtp_host is not None:
            config.secondary_smtp_host = payload.secondary_smtp_host.strip() or None
        if payload.secondary_smtp_port is not None:
            config.secondary_smtp_port = payload.secondary_smtp_port
        if payload.secondary_security_protocol is not None:
            config.secondary_security_protocol = payload.secondary_security_protocol.strip().upper()
        if payload.secondary_smtp_username is not None:
            config.secondary_smtp_username = payload.secondary_smtp_username.strip() or None
        if payload.secondary_smtp_password is not None and payload.secondary_smtp_password.strip() != "":
            config.secondary_smtp_password = encrypt_email_secret(payload.secondary_smtp_password.strip())
        if payload.rate_limit_per_minute is not None:
            config.rate_limit_per_minute = payload.rate_limit_per_minute

        config.updated_at = datetime.now(timezone.utc)
        await self.session.commit()
        await self.session.refresh(config)
        from app.modules.notifications.observability import record_notification_audit

        await record_notification_audit(
            self.session,
            action="EMAIL_GATEWAY_CONFIG_UPDATED",
            resource_type="EMAIL_CONFIGURATION",
            resource_id=str(config.id),
            summary={
                "delivery_mode": config.delivery_mode,
                "api_provider": config.api_provider,
                "is_enabled": config.is_enabled,
                "secondary_enabled": bool(getattr(config, "secondary_enabled", False)),
            },
        )
        await self.session.commit()
        logger.info(
            "Updated global email configuration: mode=%s, provider=%s, host=%s, enabled=%s",
            config.delivery_mode,
            config.api_provider,
            config.smtp_host,
            config.is_enabled,
        )
        return config

    async def test_connection(self, payload: SendTestEmailRequest) -> Dict[str, Any]:
        """Executes an end-to-end diagnostic test dispatching a live probe email via the selected option."""
        config = await self.get_or_create_config()

        mode = (payload.delivery_mode or getattr(config, "delivery_mode", "SMTP_GATEWAY")).strip().upper()
        provider = (payload.api_provider or getattr(config, "api_provider", "RESEND") or "RESEND").strip().upper()
        endpoint = payload.api_endpoint if payload.api_endpoint is not None else getattr(config, "api_endpoint", None)
        api_key = (
            payload.api_key.strip()
            if (payload.api_key is not None and payload.api_key.strip() != "")
            else decrypt_email_secret(getattr(config, "api_key", None))
        )

        host = payload.smtp_host.strip() if payload.smtp_host else config.smtp_host
        port = payload.smtp_port if payload.smtp_port else config.smtp_port
        sec = payload.security_protocol if payload.security_protocol else config.security_protocol
        user = payload.smtp_username if payload.smtp_username is not None else config.smtp_username
        pwd = (
            payload.smtp_password.strip()
            if (payload.smtp_password is not None and payload.smtp_password.strip() != "")
            else decrypt_email_secret(config.smtp_password)
        )
        sender_name = payload.sender_name if payload.sender_name else config.sender_name
        sender_email = payload.sender_email if payload.sender_email else config.sender_email
        recipient = payload.recipient_email.strip().lower()

        subject = f"🧪 [DIAGNOSTIC TEST] TransitIQ Control Tower ({mode}) Validation"
        test_context = {
            "shipmentId": "TEST-PROBE-001",
            "carrierName": "TransitIQ Gateway Verification Protocol",
            "financialImpact": "$0.00 (Test Handshake)",
            "corridor": "Control Tower Notification Interface",
            "actionUrl": "http://localhost:3000",
        }
        body_text = f"This is an automated diagnostic verification test sent from the TransitIQ Control Tower via {mode} on {datetime.now(timezone.utc).isoformat()}."
        html_content = render_corporate_html_email(subject, body_text, "DIAGNOSTIC_TEST", test_context)

        if mode == "HTTP_API":
            success, msg, latency = await _send_http_api_async(
                provider=provider,
                api_key=api_key,
                api_endpoint=endpoint,
                from_name=sender_name,
                from_email=sender_email,
                to_emails=[recipient],
                subject=subject,
                html_content=html_content,
                text_content=body_text,
                reply_to=config.reply_to_email,
                event_code="DIAGNOSTIC_TEST",
            )
            diagnostics = {
                "delivery_mode": mode,
                "api_provider": provider,
                "api_endpoint": endpoint or f"(Default {provider} Endpoint)",
                "target_recipient": recipient,
            }
        else:
            success, msg, latency = await _send_smtp_adapter_async(
                host=host,
                port=port,
                security=sec,
                username=user,
                password=pwd,
                from_name=sender_name,
                from_email=sender_email,
                to_emails=[recipient],
                subject=subject,
                html_content=html_content,
                text_content=body_text,
                reply_to=config.reply_to_email,
            )
            diagnostics = {
                "delivery_mode": mode,
                "smtp_host": host,
                "smtp_port": port,
                "security_protocol": sec,
                "authenticated_as": user or "(Anonymous)",
                "target_recipient": recipient,
            }

        return {
            "success": success,
            "message": msg,
            "latency_ms": latency if success else None,
            "diagnostics": diagnostics,
        }

    async def _dispatch_via_configured_mode(
        self,
        config: EmailConfiguration,
        to_emails: List[str],
        subject: str,
        html_content: str,
        text_content: str,
        event_code: str,
    ) -> Tuple[bool, str, float, bool]:
        """Dispatch email via Option 1 (SMTP Gateway) or Option 2 (HTTPS Email API) with optional In-App fallback."""
        mode = (getattr(config, "delivery_mode", "SMTP_GATEWAY") or "SMTP_GATEWAY").upper()
        if mode == "HTTP_API":
            success, msg, latency = await _send_http_api_async(
                provider=getattr(config, "api_provider", "RESEND") or "RESEND",
                api_key=decrypt_email_secret(getattr(config, "api_key", None)),
                api_endpoint=getattr(config, "api_endpoint", None),
                from_name=config.sender_name,
                from_email=config.sender_email,
                to_emails=to_emails,
                subject=subject,
                html_content=html_content,
                text_content=text_content,
                reply_to=config.reply_to_email,
                event_code=event_code,
            )
        else:
            success, msg, latency = await _send_smtp_adapter_async(
                host=config.smtp_host,
                port=config.smtp_port,
                security=config.security_protocol,
                username=config.smtp_username,
                password=decrypt_email_secret(config.smtp_password),
                from_name=config.sender_name,
                from_email=config.sender_email,
                to_emails=to_emails,
                subject=subject,
                html_content=html_content,
                text_content=text_content,
                reply_to=config.reply_to_email,
            )

        # Record normalized EMAIL Notification + NotificationDelivery (ACCEPTED, not DELIVERED) + NotificationDeliveryAttempt
        try:
            from app.modules.notifications.models import (
                DeliveryLifecycleStatus,
                NotificationDelivery,
                NotificationDeliveryAttempt,
            )
            now_ts = datetime.now(timezone.utc)
            provider_name = (getattr(config, "api_provider", "RESEND") or "RESEND") if mode == "HTTP_API" else "SMTP_GATEWAY"
            email_notif = Notification(
                id=uuid.uuid4(),
                recipient_id=None,
                recipient_email=", ".join(to_emails[:3]),
                channel=NotificationChannel.EMAIL.value,
                priority=NotificationPriority.HIGH.value,
                title=subject[:255],
                message=text_content,
                status=NotificationStatus.SENT.value if success else NotificationStatus.FAILED.value,
                source_event_ref=event_code,
                category="EMAIL_DISPATCH",
                failed_reason=None if success else msg[:500],
                sent_at=now_ts,
            )
            self.session.add(email_notif)
            await self.session.flush()

            for dest_email in to_emails[:10]:
                deliv = NotificationDelivery(
                    id=uuid.uuid4(),
                    notification_id=email_notif.id,
                    notification_recipient_id=None,
                    external_destination=(dest_email or "").strip().lower(),
                    channel=NotificationChannel.EMAIL.value,
                    provider=provider_name,
                    delivery_status=DeliveryLifecycleStatus.ACCEPTED.value if success else DeliveryLifecycleStatus.FAILED.value,
                    attempt_count=1,
                    accepted_at=now_ts if success else None,
                    delivered_at=None,  # Provider acceptance != confirmed inbox delivery
                    failure_reason=None if success else msg[:500],
                )
                self.session.add(deliv)
                await self.session.flush()

                attempt = NotificationDeliveryAttempt(
                    id=uuid.uuid4(),
                    delivery_id=deliv.id,
                    attempt_number=1,
                    provider=provider_name,
                    response_status="ACCEPTED" if success else "FAILED",
                    error_classification="NONE" if success else "PROVIDER_ERROR",
                    processing_duration_ms=latency,
                    attempted_at=now_ts,
                )
                self.session.add(attempt)
            await self.session.commit()
        except Exception as rec_err:
            logger.debug("Email delivery audit persistence skipped: %s", rec_err)

        in_app_fallback_used = False
        if not success and getattr(config, "fallback_to_in_app", True):
            try:
                from sqlalchemy import func
                from app.modules.authentication.models import User
                from app.modules.notifications.schemas import NotificationCreateRequest
                from app.modules.notifications.service import NotificationService

                notif_svc = NotificationService(self.session)
                for email_addr in to_emails[:10]:
                    clean_addr = (email_addr or "").strip().lower()
                    if not clean_addr:
                        continue
                    target_user = (
                        await self.session.execute(
                            select(User).where(func.lower(func.trim(User.email)) == clean_addr).limit(1)
                        )
                    ).scalar_one_or_none()
                    if target_user is None:
                        continue
                    await notif_svc.send_notification(
                        NotificationCreateRequest(
                            recipient_id=target_user.id,
                            recipient_email=clean_addr,
                            channel=NotificationChannel.IN_APP,
                            priority=NotificationPriority.HIGH,
                            title=subject[:200],
                            message=text_content,
                            metadata_payload={
                                "action_event": event_code,
                                "fallback_reason": msg[:300],
                                "delivery_mode": mode,
                            },
                        )
                    )
                    in_app_fallback_used = True
                if in_app_fallback_used:
                    await self.session.commit()
                    logger.info("Email delivery failed (%s); recorded In-App fallback notification for resolved users.", mode)
            except Exception as fb_err:
                logger.warning("In-App fallback failed: %s", fb_err)

        return success, msg, latency, in_app_fallback_used

    async def send_direct_email(
        self,
        to_email: str,
        subject: str,
        body: str,
        event_code: str = "OPERATIONAL_ADVISORY",
        context: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Send an operational advisory or recovery solution email using the active delivery option."""
        config = await self.get_or_create_config()
        recipient = to_email.strip().lower()
        html_content = render_corporate_html_email(subject, body, event_code, context or {})
        success, msg, latency, fallback_used = await self._dispatch_via_configured_mode(
            config=config,
            to_emails=[recipient],
            subject=subject,
            html_content=html_content,
            text_content=body,
            event_code=event_code,
        )
        return {
            "success": success or fallback_used,
            "email_sent": success,
            "in_app_fallback": fallback_used,
            "message": msg,
            "latency_ms": latency,
            "recipient": recipient,
        }

    async def list_action_rules(self) -> List[ActionEmailRule]:
        """Returns all action-based email dispatch rules."""
        res = await self.session.execute(select(ActionEmailRule).order_by(ActionEmailRule.event_label))
        return list(res.scalars().all())

    async def update_action_rule(self, rule_id: uuid.UUID, payload: ActionEmailRuleUpdateRequest) -> ActionEmailRule:
        """Updates rule activation state, target roles, or message templates."""
        res = await self.session.execute(select(ActionEmailRule).where(ActionEmailRule.id == rule_id))
        rule = res.scalars().first()
        if not rule:
            raise EntityNotFoundException("ActionEmailRule", rule_id)

        if payload.is_active is not None:
            rule.is_active = payload.is_active
        if payload.recipient_roles is not None:
            rule.recipient_roles = payload.recipient_roles
        if payload.custom_emails is not None:
            rule.custom_emails = [e.strip().lower() for e in payload.custom_emails if e.strip()]
        if payload.subject_template is not None:
            rule.subject_template = payload.subject_template.strip()
        if payload.body_template is not None:
            rule.body_template = payload.body_template.strip()
        if payload.recipient_audience is not None:
            rule.recipient_audience = payload.recipient_audience.strip().upper()
        if payload.delivery_channel is not None:
            rule.delivery_channel = payload.delivery_channel.strip().upper()
        if payload.min_priority is not None:
            rule.min_priority = payload.min_priority.strip().upper()
        if payload.is_mandatory is not None:
            rule.is_mandatory = bool(payload.is_mandatory)
        if payload.cooldown_minutes is not None:
            rule.cooldown_minutes = int(payload.cooldown_minutes)

        rule.updated_at = datetime.now(timezone.utc)
        await self.session.commit()
        await self.session.refresh(rule)
        from app.modules.notifications.observability import record_notification_audit

        await record_notification_audit(
            self.session,
            action="NOTIFICATION_RULE_UPDATED",
            resource_type="ACTION_EMAIL_RULE",
            resource_id=str(rule.id),
            summary={"action_event": rule.action_event, "is_active": rule.is_active},
        )
        await self.session.commit()
        logger.info("Updated ActionEmailRule: %s (active=%s)", rule.action_event, rule.is_active)
        return rule

    async def dispatch_action_email(self, action_event: str, context: Dict[str, Any]) -> bool:
        """Main operational hook: evaluates rule and dispatches automated email to target stakeholders."""
        try:
            config = await self.get_or_create_config()
            if not config.is_enabled:
                logger.debug("Email gateway disabled globally; skipping dispatch for %s", action_event)
                return False

            res = await self.session.execute(select(ActionEmailRule).where(ActionEmailRule.action_event == action_event))
            rule = res.scalars().first()
            if not rule or not rule.is_active:
                logger.debug("No active email rule for action_event=%s", action_event)
                return False

            # Collect recipients
            recipients: List[str] = []

            # 1. Custom CC emails from rule
            if rule.custom_emails and isinstance(rule.custom_emails, list):
                recipients.extend([e.lower().strip() for e in rule.custom_emails if "@" in e])

            # 2. Context direct emails
            for direct_key in ["recipient_email", "carrier_email", "contact_email", "dispatcher_email", "email"]:
                val = context.get(direct_key)
                if val and "@" in str(val):
                    recipients.append(str(val).lower().strip())

            # 3. Dynamic role resolution from PostgreSQL
            if rule.recipient_roles and isinstance(rule.recipient_roles, list):
                q = (
                    select(User.email)
                    .join(User.roles)
                    .where(Role.name.in_(rule.recipient_roles), User.is_active == True)
                )
                user_res = await self.session.execute(q)
                for email_tuple in user_res.fetchall():
                    if email_tuple[0]:
                        recipients.append(email_tuple[0].lower().strip())

            # Deduplicate
            unique_recipients = sorted(list(set(recipients)))
            if not unique_recipients:
                logger.debug("No destination recipients resolved for action %s; skipping dispatch", action_event)
                return False

            # Format subject and body by safe string interpolation
            subject = rule.subject_template
            body = rule.body_template
            for k, v in context.items():
                subject = subject.replace(f"{{{k}}}", str(v))
                body = body.replace(f"{{{k}}}", str(v))

            html_content = render_corporate_html_email(subject, body, action_event, context)

            # Asynchronous dispatch via active option (SMTP Gateway or HTTPS Email API)
            success, msg, latency, _fallback = await self._dispatch_via_configured_mode(
                config=config,
                to_emails=unique_recipients,
                subject=subject,
                html_content=html_content,
                text_content=body,
                event_code=action_event,
            )

            # Record outbound notification log in PostgreSQL
            notif = Notification(
                id=uuid.uuid4(),
                channel=NotificationChannel.EMAIL.value,
                priority=NotificationPriority.HIGH.value,
                title=subject,
                message=body,
                status=NotificationStatus.SENT.value if success else NotificationStatus.FAILED.value,
                recipient_email=", ".join(unique_recipients[:3]),
                metadata_payload={
                    "action_event": action_event,
                    "recipients": unique_recipients,
                    "dispatch_status": msg,
                    "latency_ms": latency if success else None,
                },
                sent_at=datetime.now(timezone.utc),
            )
            self.session.add(notif)
            await self.session.commit()

            logger.info("Action email %s dispatched to %d recipient(s) (success=%s): %s", action_event, len(unique_recipients), success, msg)
            return success

        except Exception as err:
            logger.error("Exception during action email dispatch for %s: %s", action_event, err, exc_info=True)
            return False
