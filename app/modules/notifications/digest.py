"""Scheduled Notification Digest Aggregation Processor.

Aggregates eligible non-critical notifications buffered in `notification_digest_items`
for users configured with HOURLY_DIGEST or DAILY_DIGEST, preventing duplicate delivery.
"""

from datetime import datetime, timezone
from typing import Dict, List
import uuid
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.modules.authentication.models import User
from app.modules.notifications.email_service import EmailService
from app.modules.notifications.models import Notification, NotificationDigestItem

logger = get_logger("control_tower.notifications.digest")


class DigestProcessor:
    """Processes pending HOURLY_DIGEST or DAILY_DIGEST notification batches."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def process_frequency(self, frequency: str) -> Dict[str, int]:
        stmt = (
            select(NotificationDigestItem)
            .where(
                NotificationDigestItem.status == "PENDING",
                NotificationDigestItem.frequency == frequency,
            )
            .order_by(NotificationDigestItem.created_at.asc())
            .limit(500)
            .with_for_update(skip_locked=True)
        )
        items = list((await self.session.execute(stmt)).scalars().all())
        if not items:
            return {"users": 0, "items": 0, "emails_sent": 0}

        by_user: Dict[uuid.UUID, List[NotificationDigestItem]] = {}
        for item in items:
            by_user.setdefault(item.user_id, []).append(item)

        email_svc = EmailService(self.session)
        emails_sent = 0
        now = datetime.now(timezone.utc)

        for uid, user_items in by_user.items():
            user = (
                await self.session.execute(select(User).where(User.id == uid, User.is_active.is_(True)))
            ).scalar_one_or_none()
            if not user or not user.email:
                for it in user_items:
                    it.status = "SENT"
                    it.sent_at = now
                continue

            notif_ids = [it.notification_id for it in user_items]
            notifs = list(
                (
                    await self.session.execute(
                        select(Notification).where(Notification.id.in_(notif_ids))
                    )
                )
                .scalars()
                .all()
            )
            if notifs:
                lines = [
                    f"- [{n.priority}] {n.title}: {n.message}"
                    for n in notifs[:25]
                ]
                if len(notifs) > 25:
                    lines.append(f"... and {len(notifs) - 25} more notification(s) in your Notification Centre.")
                label = "Hourly" if frequency == "HOURLY_DIGEST" else "Daily"
                subject = f"TransitIQ {label} Notification Digest ({len(notifs)} update{'s' if len(notifs) != 1 else ''})"
                body = (
                    f"Hello {user.full_name or user.email},\n\n"
                    f"Here is your {label.lower()} summary of operational notifications:\n\n"
                    + "\n".join(lines)
                )
                try:
                    res = await email_svc.send_direct_email(
                        to_email=user.email,
                        subject=subject,
                        body=body,
                        event_code=frequency,
                    )
                    if res.get("email_sent"):
                        emails_sent += 1
                except Exception as exc:
                    logger.warning("Digest email failed for user %s: %s", uid, exc)

            for it in user_items:
                it.status = "SENT"
                it.sent_at = now

        await self.session.flush()
        return {"users": len(by_user), "items": len(items), "emails_sent": emails_sent}
