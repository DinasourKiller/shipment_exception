"""Provider Delivery Status Callback Processor.

Verifies callback authenticity, enforces idempotent replay protection via
`delivery_callback_events.callback_event_id`, and updates `NotificationDelivery`
lifecycle statuses (DELIVERED, BOUNCED, FAILED, RETRY_SCHEDULED, SUPPRESSED).
"""

from datetime import datetime, timezone
import hashlib
import hmac
import os
from typing import Any, Dict, Optional
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import UnauthorizedException
from app.core.logging import get_logger
from app.modules.notifications.models import (
    DeliveryCallbackEvent,
    DeliveryLifecycleStatus,
    NotificationDelivery,
)

logger = get_logger("control_tower.notifications.callbacks")

CALLBACK_EVENT_MAP: Dict[str, str] = {
    "delivered": DeliveryLifecycleStatus.DELIVERED.value,
    "bounced": DeliveryLifecycleStatus.BOUNCED.value,
    "bounce": DeliveryLifecycleStatus.BOUNCED.value,
    "hard_bounce": DeliveryLifecycleStatus.BOUNCED.value,
    "soft_bounce": DeliveryLifecycleStatus.RETRY_SCHEDULED.value,
    "rejected": DeliveryLifecycleStatus.FAILED.value,
    "dropped": DeliveryLifecycleStatus.FAILED.value,
    "blocked": DeliveryLifecycleStatus.FAILED.value,
    "deferred": DeliveryLifecycleStatus.RETRY_SCHEDULED.value,
    "complained": DeliveryLifecycleStatus.SUPPRESSED.value,
    "spam": DeliveryLifecycleStatus.SUPPRESSED.value,
    "unsubscribed": DeliveryLifecycleStatus.SUPPRESSED.value,
}


def verify_callback_signature(raw_body: bytes, signature_header: Optional[str]) -> bool:
    """Verify HMAC-SHA256 webhook signature if NOTIFICATION_CALLBACK_SECRET is configured."""
    secret = os.getenv("NOTIFICATION_CALLBACK_SECRET", "").strip()
    if not secret:
        return True
    if not signature_header:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    provided = signature_header.strip().replace("sha256=", "")
    return hmac.compare_digest(expected, provided)


class DeliveryCallbackService:
    """Idempotent callback processor updating authoritative NotificationDelivery records."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def process_callback(
        self,
        provider: str,
        payload: Dict[str, Any],
        raw_body: bytes,
        signature_header: Optional[str] = None,
    ) -> Dict[str, Any]:
        if not verify_callback_signature(raw_body, signature_header):
            raise UnauthorizedException("Invalid delivery callback signature.")

        prov = (provider or "GENERIC").strip().upper()
        msg_id = str(
            payload.get("message_id")
            or payload.get("messageId")
            or payload.get("sg_message_id")
            or (payload.get("data") or {}).get("email_id")
            or ""
        ).strip()
        raw_event = str(
            payload.get("event")
            or payload.get("type")
            or payload.get("event_type")
            or ""
        ).strip().lower()
        # Normalize prefixes like email.delivered
        if "." in raw_event:
            raw_event = raw_event.split(".")[-1]

        cb_event_id = str(
            payload.get("callback_event_id")
            or payload.get("event_id")
            or payload.get("sg_event_id")
            or hashlib.sha256(f"{prov}:{msg_id}:{raw_event}".encode("utf-8")).hexdigest()
        )[:255]

        # Idempotent replay protection
        existing = (
            await self.session.execute(
                select(DeliveryCallbackEvent.id).where(
                    DeliveryCallbackEvent.callback_event_id == cb_event_id
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return {"processed": False, "duplicate": True, "callback_event_id": cb_event_id}

        mapped_status = CALLBACK_EVENT_MAP.get(raw_event, DeliveryLifecycleStatus.ACCEPTED.value)
        now = datetime.now(timezone.utc)

        self.session.add(
            DeliveryCallbackEvent(
                id=uuid.uuid4(),
                provider=prov,
                provider_message_id=msg_id or "UNKNOWN",
                callback_event_id=cb_event_id,
                event_type=raw_event.upper() or "UNKNOWN",
                payload=payload,
                received_at=now,
            )
        )

        updated_deliveries = 0
        if msg_id:
            deliveries = list(
                (
                    await self.session.execute(
                        select(NotificationDelivery).where(
                            NotificationDelivery.provider_message_id == msg_id
                        )
                    )
                )
                .scalars()
                .all()
            )
            for d in deliveries:
                d.delivery_status = mapped_status
                if mapped_status == DeliveryLifecycleStatus.DELIVERED.value:
                    d.delivered_at = now
                    d.failure_reason = None
                elif mapped_status in {
                    DeliveryLifecycleStatus.BOUNCED.value,
                    DeliveryLifecycleStatus.FAILED.value,
                    DeliveryLifecycleStatus.SUPPRESSED.value,
                }:
                    d.failure_reason = str(payload.get("reason") or f"Provider callback: {raw_event}")[:500]
                updated_deliveries += 1

        await self.session.flush()
        return {
            "processed": True,
            "duplicate": False,
            "callback_event_id": cb_event_id,
            "mapped_status": mapped_status,
            "updated_deliveries": updated_deliveries,
        }
