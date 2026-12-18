"""Dead Letter Management & Controlled Replay Service.

Provides authorized listing and controlled replay of exhausted or permanently failed
notification outbox and delivery jobs, revalidating recipient authorization and
business relevance before re-queueing.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import EntityNotFoundException, ValidationException
from app.core.logging import get_logger
from app.modules.authentication.models import User
from app.modules.notifications.models import (
    DeadLetterStatus,
    DeliveryLifecycleStatus,
    Notification,
    NotificationDeadLetter,
    NotificationDelivery,
    NotificationOutbox,
    OutboxStatus,
)

logger = get_logger("control_tower.notifications.dead_letter")


class DeadLetterService:
    """Service for reviewing and safely replaying dead-lettered notification jobs."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_dead_letters(
        self, replay_status: Optional[str] = None, limit: int = 50
    ) -> List[NotificationDeadLetter]:
        stmt = select(NotificationDeadLetter).order_by(NotificationDeadLetter.failed_at.desc()).limit(limit)
        if replay_status:
            stmt = stmt.where(NotificationDeadLetter.replay_status == replay_status)
        return list((await self.session.execute(stmt)).scalars().all())

    async def _validate_business_relevance(self, dl: NotificationDeadLetter) -> Optional[str]:
        """Return rejection reason if the underlying shipment/exception is no longer relevant."""
        snap = dl.payload_snapshot or {}
        shipment_id_str = snap.get("shipment_id")
        exception_id_str = snap.get("exception_id")

        if shipment_id_str:
            try:
                from app.modules.shipments.models import Shipment

                shp = (
                    await self.session.execute(
                        select(Shipment).where(Shipment.id == uuid.UUID(str(shipment_id_str)))
                    )
                ).scalar_one_or_none()
                if shp is None:
                    return "Referenced shipment no longer exists."
                if (shp.status or "").upper() in {"CANCELLED", "CLOSED"}:
                    return f"Referenced shipment is already in terminal status '{shp.status}'."
            except Exception:
                pass

        if exception_id_str:
            try:
                from app.modules.exceptions.models import ShipmentException

                exc = (
                    await self.session.execute(
                        select(ShipmentException).where(
                            ShipmentException.id == uuid.UUID(str(exception_id_str))
                        )
                    )
                ).scalar_one_or_none()
                if exc is None:
                    return "Referenced exception no longer exists."
                if (exc.status or "").upper() in {"CLOSED", "RESOLVED"}:
                    return f"Referenced exception is already '{exc.status}'."
            except Exception:
                pass

        return None

    async def _validate_recipient_authorization(self, dl: NotificationDeadLetter) -> Optional[str]:
        """Revalidate that the target recipient is still active/valid before replay."""
        if dl.delivery_id is not None:
            delivery = (
                await self.session.execute(
                    select(NotificationDelivery).where(NotificationDelivery.id == dl.delivery_id)
                )
            ).scalar_one_or_none()
            if delivery is None:
                return "Referenced delivery record no longer exists."
            notif = (
                await self.session.execute(
                    select(Notification).where(Notification.id == delivery.notification_id)
                )
            ).scalar_one_or_none()
            if notif is not None and notif.recipient_id is not None:
                user = (
                    await self.session.execute(
                        select(User).where(User.id == notif.recipient_id)
                    )
                ).scalar_one_or_none()
                if user is None or not user.is_active:
                    return "Target recipient user is inactive or no longer exists."
            elif delivery.external_destination:
                clean_email = delivery.external_destination.strip().lower()
                user = (
                    await self.session.execute(
                        select(User).where(func.lower(func.trim(User.email)) == clean_email)
                    )
                ).scalar_one_or_none()
                if user is not None and not user.is_active:
                    return "Target recipient account has been deactivated."
        return None

    async def replay_dead_letter(
        self,
        dead_letter_id: uuid.UUID,
        actor_id: uuid.UUID,
        notes: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Revalidate business relevance & recipient authorization, then re-queue for processing."""
        dl = (
            await self.session.execute(
                select(NotificationDeadLetter).where(NotificationDeadLetter.id == dead_letter_id)
            )
        ).scalar_one_or_none()
        if dl is None:
            raise EntityNotFoundException("NotificationDeadLetter", dead_letter_id)

        if dl.replay_status == DeadLetterStatus.REPLAYED.value:
            raise ValidationException("Dead letter record has already been replayed.")

        now = datetime.now(timezone.utc)

        # Revalidate relevance & authorization
        stale_reason = await self._validate_business_relevance(dl)
        auth_reason = await self._validate_recipient_authorization(dl)
        rejection = stale_reason or auth_reason
        if rejection:
            dl.replay_status = DeadLetterStatus.REJECTED_STALE.value
            dl.replayed_at = now
            dl.replayed_by_id = actor_id
            dl.replay_notes = rejection[:500]
            await self.session.commit()
            return {
                "replayed": False,
                "replay_status": dl.replay_status,
                "reason": rejection,
                "dead_letter_id": str(dl.id),
            }

        requeued_target = None
        if dl.source_type == "OUTBOX" and dl.outbox_id is not None:
            outbox = (
                await self.session.execute(
                    select(NotificationOutbox).where(NotificationOutbox.id == dl.outbox_id)
                )
            ).scalar_one_or_none()
            if outbox is None:
                raise ValidationException("Source outbox record no longer exists.")
            outbox.processing_status = OutboxStatus.PENDING.value
            outbox.attempt_count = 0
            outbox.available_at = now
            outbox.lease_expires_at = None
            outbox.last_error = None
            requeued_target = ("OUTBOX", outbox.id, outbox.event_type, (outbox.event_payload or {}).get("severity"))

        elif dl.source_type == "DELIVERY" and dl.delivery_id is not None:
            delivery = (
                await self.session.execute(
                    select(NotificationDelivery).where(NotificationDelivery.id == dl.delivery_id)
                )
            ).scalar_one_or_none()
            if delivery is None:
                raise ValidationException("Source delivery record no longer exists.")
            if delivery.delivery_status in {
                DeliveryLifecycleStatus.ACCEPTED.value,
                DeliveryLifecycleStatus.DELIVERED.value,
            }:
                raise ValidationException(
                    f"Replay blocked to prevent duplicate delivery: delivery is already '{delivery.delivery_status}'."
                )
            delivery.delivery_status = DeliveryLifecycleStatus.QUEUED.value
            delivery.next_retry_at = now
            delivery.failure_reason = None
            requeued_target = ("DELIVERY", delivery.id, dl.event_type or "OPERATIONAL_ADVISORY", None)
        else:
            raise ValidationException(f"Unsupported dead-letter source_type '{dl.source_type}'.")

        dl.replay_status = DeadLetterStatus.REPLAYED.value
        dl.replayed_at = now
        dl.replayed_by_id = actor_id
        dl.replay_notes = (notes or "Authorized admin replay")[:500]
        from app.modules.notifications.observability import record_notification_audit

        await record_notification_audit(
            self.session,
            action="DEAD_LETTER_REPLAYED",
            resource_type="NOTIFICATION_DEAD_LETTER",
            resource_id=str(dl.id),
            actor_id=actor_id,
            summary={"source_type": dl.source_type, "event_type": dl.event_type},
        )
        await self.session.commit()

        # Best-effort Celery enqueue after DB commit
        if requeued_target is not None:
            kind, target_id, ev_type, sev = requeued_target
            try:
                if kind == "OUTBOX":
                    from app.workers.notification_tasks import dispatch_outbox_event_async

                    dispatch_outbox_event_async(target_id, ev_type, sev)
                else:
                    from app.workers.notification_tasks import deliver_email_task

                    deliver_email_task.apply_async(
                        args=[str(target_id), ev_type],
                        queue="notifications.retry",
                        retry=False,
                    )
            except Exception as exc:
                logger.debug("Post-replay Celery nudge skipped (DB sweep will pick up): %s", exc)

        return {
            "replayed": True,
            "replay_status": dl.replay_status,
            "dead_letter_id": str(dl.id),
            "source_type": dl.source_type,
        }
