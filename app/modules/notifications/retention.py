"""Configurable Data Retention & Archival Policy Service for Notifications.

Purges expired processed outbox events, old archived/read notifications, historical
delivery attempts, and resolved dead letters while strictly preserving:
- Active/unread notifications
- Unresolved/pending outbox or delivery jobs
- PENDING_REVIEW dead letters
- Immutable SystemAuditLog records
"""

from datetime import datetime, timedelta, timezone
from typing import Dict

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.logging import get_logger
from app.modules.notifications.models import (
    DeadLetterStatus,
    Notification,
    NotificationDeadLetter,
    NotificationDeliveryAttempt,
    NotificationOutbox,
    NotificationRecipient,
    OutboxStatus,
    RecipientReadState,
)

logger = get_logger("control_tower.notifications.retention")


class NotificationRetentionService:
    """Executes configurable retention policies without deleting active or legally required records."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def run_retention_sweep(self) -> Dict[str, int]:
        settings = get_settings()
        now = datetime.now(timezone.utc)

        outbox_cutoff = now - timedelta(days=max(1, settings.NOTIFICATION_OUTBOX_RETENTION_DAYS))
        attempt_cutoff = now - timedelta(days=max(7, settings.NOTIFICATION_DELIVERY_ATTEMPT_RETENTION_DAYS))
        archived_cutoff = now - timedelta(days=max(7, settings.NOTIFICATION_ARCHIVED_RETENTION_DAYS))
        dl_cutoff = now - timedelta(days=max(30, settings.NOTIFICATION_DEAD_LETTER_RETENTION_DAYS))
        read_cutoff = now - timedelta(days=max(14, settings.NOTIFICATION_RETENTION_DAYS))

        # 1. Processed outbox events older than retention window
        res_outbox = await self.session.execute(
            delete(NotificationOutbox).where(
                NotificationOutbox.processing_status == OutboxStatus.PROCESSED.value,
                NotificationOutbox.processed_at.is_not(None),
                NotificationOutbox.processed_at < outbox_cutoff,
            )
        )

        # 2. Historical delivery attempts older than retention window
        res_attempts = await self.session.execute(
            delete(NotificationDeliveryAttempt).where(
                NotificationDeliveryAttempt.attempted_at < attempt_cutoff
            )
        )

        # 3. Archived recipient records older than archived retention window
        res_archived = await self.session.execute(
            delete(NotificationRecipient).where(
                NotificationRecipient.read_state == RecipientReadState.ARCHIVED.value,
                NotificationRecipient.archived_at.is_not(None),
                NotificationRecipient.archived_at < archived_cutoff,
            )
        )

        # 4. Resolved dead letters (never PENDING_REVIEW) older than dead letter retention
        res_dl = await self.session.execute(
            delete(NotificationDeadLetter).where(
                NotificationDeadLetter.replay_status.in_(
                    [
                        DeadLetterStatus.REPLAYED.value,
                        DeadLetterStatus.DISCARDED.value,
                        DeadLetterStatus.REJECTED_STALE.value,
                    ]
                ),
                NotificationDeadLetter.failed_at < dl_cutoff,
            )
        )

        # 5. Expired notifications past their expires_at AND retention cutoff
        res_expired = await self.session.execute(
            delete(Notification).where(
                Notification.expires_at.is_not(None),
                Notification.expires_at < read_cutoff,
            )
        )

        await self.session.flush()
        stats = {
            "purged_outbox": int(res_outbox.rowcount or 0),
            "purged_attempts": int(res_attempts.rowcount or 0),
            "purged_archived_recipients": int(res_archived.rowcount or 0),
            "purged_dead_letters": int(res_dl.rowcount or 0),
            "purged_expired_notifications": int(res_expired.rowcount or 0),
        }
        logger.info("Notification retention sweep completed: %s", stats)
        return stats
