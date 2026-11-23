"""Webhook Processing Service.

Coordinates payload conversion, database persistence, cryptographic audit recording,
and real-time WebSocket event dissemination.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.modules.audit.service import AuditService
from app.modules.realtime.broadcaster import broadcaster
from app.modules.realtime.schemas import (
    CHANNEL_ALERTS_ALL,
    CHANNEL_TELEMETRY_ALL,
    EVENT_EXCEPTION_DETECTED,
    EVENT_SHIPMENT_UPDATED,
    EVENT_SYSTEM_ALERT,
    EVENT_TELEMETRY_RECORDED,
)
from app.modules.webhooks.converter import WebhookConverter
from app.modules.webhooks.schemas import WebhookConversionResult, WebhookLogItem

logger = get_logger("control_tower.webhooks.service")

# In-memory circular webhook event buffer for quick UI inspection
_WEBHOOK_HISTORY: List[WebhookLogItem] = []


class WebhookService:
    """Service executing universal webhook ingestion, conversion, and dissemination."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.audit_service = AuditService(session)

    async def process_webhook(
        self,
        payload: Dict[str, Any],
        explicit_source: Optional[str] = None,
        event_type_hint: Optional[str] = None,
    ) -> WebhookConversionResult:
        """Parses, converts, persists, and broadcasts any incoming webhook."""
        webhook_id = f"WHK-{uuid.uuid4().hex[:10].upper()}"
        source = WebhookConverter.detect_source(payload, explicit_source)
        channels_notified: List[str] = []

        shipment_id_str = None
        tracking_num = None
        event_id_str = None
        exception_id_str = None
        action_summary = "Processed"

        logger.info(
            "Ingesting webhook %s (detected source: %s, hint: %s)",
            webhook_id,
            source,
            event_type_hint,
        )

        try:
            if source in ("iot_telemetry", "carrier_status"):
                event, exc = await WebhookConverter.convert_and_record_telemetry(
                    self.session, payload, source
                )
                event_id_str = str(event.id)
                shipment_id_str = str(event.shipment_id)
                action_summary = f"Recorded Telemetry Ping ({event.event_code})"

                # Broadcast live telemetry ping
                await broadcaster.broadcast_event(
                    channel=f"telemetry:{event.shipment_id}",
                    event_type=EVENT_TELEMETRY_RECORDED,
                    payload={
                        "event_id": str(event.id),
                        "shipment_id": str(event.shipment_id),
                        "event_code": event.event_code,
                        "latitude": event.latitude,
                        "longitude": event.longitude,
                        "location": event.location_name,
                        "notes": event.notes,
                        "timestamp": event.event_timestamp.isoformat(),
                    },
                )
                await broadcaster.broadcast_event(
                    channel=CHANNEL_TELEMETRY_ALL,
                    event_type=EVENT_TELEMETRY_RECORDED,
                    payload={
                        "event_id": str(event.id),
                        "shipment_id": str(event.shipment_id),
                        "event_code": event.event_code,
                        "latitude": event.latitude,
                        "longitude": event.longitude,
                        "location": event.location_name,
                        "notes": event.notes,
                    },
                )
                channels_notified.extend([f"telemetry:{event.shipment_id}", CHANNEL_TELEMETRY_ALL])

                if exc:
                    exception_id_str = str(exc.id)
                    action_summary += f" | Auto-Created Exception ({exc.title})"
                    # Broadcast critical alert
                    await broadcaster.broadcast_event(
                        channel=CHANNEL_ALERTS_ALL,
                        event_type=EVENT_SYSTEM_ALERT,
                        payload={
                            "severity": "CRITICAL",
                            "title": exc.title,
                            "message": exc.description,
                            "shipment_id": str(exc.shipment_id),
                            "exception_id": str(exc.id),
                        },
                    )
                    channels_notified.append(CHANNEL_ALERTS_ALL)

            else:
                # Normal or Mendix shipment conversion
                shipment, action = await WebhookConverter.convert_and_upsert_shipment(
                    self.session, payload, source
                )
                shipment_id_str = str(shipment.id)
                tracking_num = shipment.tracking_number
                action_summary = f"Shipment {action.capitalize()}: {shipment.tracking_number} ({shipment.status})"

                # Broadcast shipment update to all connected subscribers
                await broadcaster.broadcast_event(
                    channel=CHANNEL_ALERTS_ALL,
                    event_type=EVENT_SHIPMENT_UPDATED,
                    payload={
                        "shipment_id": str(shipment.id),
                        "order_number": shipment.order_number,
                        "tracking_number": shipment.tracking_number,
                        "status": shipment.status,
                        "origin": shipment.origin_city,
                        "destination": shipment.destination_city,
                        "carrier": shipment.carrier_name,
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    },
                )
                channels_notified.append(CHANNEL_ALERTS_ALL)

            await self.session.commit()

            # Record in cryptographic audit trail
            try:
                await self.audit_service.record_event(
                    actor_email="system@webhook.gateway",
                    action=f"WEBHOOK_CONVERTED_{source.upper()}",
                    resource_type="webhook",
                    resource_id=webhook_id,
                    details={
                        "source": source,
                        "action": action_summary,
                        "shipment_id": shipment_id_str,
                        "exception_id": exception_id_str,
                        "tracking_event_id": event_id_str,
                    },
                )
            except Exception as audit_err:
                logger.debug("System audit recording skipped for webhook: %s", audit_err)

            # Store in in-memory history log
            log_entry = WebhookLogItem(
                id=webhook_id,
                source=source,
                event_type=event_type_hint or f"{source}.update",
                status="SUCCESS",
                shipment_reference=tracking_num or shipment_id_str,
                action_taken=action_summary,
                received_at=datetime.now(timezone.utc),
            )
            _WEBHOOK_HISTORY.insert(0, log_entry)
            if len(_WEBHOOK_HISTORY) > 100:
                _WEBHOOK_HISTORY.pop()

            return WebhookConversionResult(
                webhook_id=webhook_id,
                source_detected=source,
                action_taken=action_summary,
                shipment_id=shipment_id_str,
                tracking_number=tracking_num,
                tracking_event_id=event_id_str,
                exception_id=exception_id_str,
                broadcast_channels=channels_notified,
                message=f"Webhook successfully ingested, converted, and persisted to database. {action_summary}",
                timestamp=datetime.now(timezone.utc),
            )

        except Exception as exc:
            await self.session.rollback()
            logger.error("Webhook processing failed: %s", exc, exc_info=True)
            raise exc

    def get_history(self, limit: int = 20) -> List[WebhookLogItem]:
        """Returns recent webhook ingestion activities."""
        return _WEBHOOK_HISTORY[:limit]
