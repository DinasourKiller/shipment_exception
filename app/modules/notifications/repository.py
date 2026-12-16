"""Notification & Alerting Database Repository.

Provides data access methods for notification feeds, preferences, and mark-as-read updates.
"""

import uuid
from datetime import datetime, timezone
from typing import List, Optional, Tuple
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.notifications.models import (
    Notification,
    NotificationChannel,
    NotificationDelivery,
    NotificationDeliveryAttempt,
    NotificationPreference,
    NotificationPriority,
    NotificationRecipient,
    NotificationStatus,
    RecipientReadState,
)


class NotificationRepository:
    """Encapsulates database operations for notifications and preferences."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, notification: Notification) -> Notification:
        """Persist a newly dispatched notification."""
        self.session.add(notification)
        await self.session.flush()
        await self.session.refresh(notification)
        return notification

    async def set_recipient_read_state(
        self,
        notification_id: uuid.UUID,
        user_id: uuid.UUID,
        target_state: str,
        recipient_email: Optional[str] = None,
    ) -> Optional[Notification]:
        """Transition a recipient's notification state to UNREAD, READ, or ARCHIVED."""
        stmt = select(Notification).where(
            Notification.id == notification_id,
            self._build_user_visibility_filter(user_id, recipient_email, include_archived=True),
        )
        notification = (await self.session.execute(stmt)).scalar_one_or_none()
        if not notification:
            return None

        now = datetime.now(timezone.utc)
        rec_row = (
            await self.session.execute(
                select(NotificationRecipient).where(
                    NotificationRecipient.notification_id == notification.id,
                    NotificationRecipient.recipient_user_id == user_id,
                )
            )
        ).scalar_one_or_none()
        if rec_row is None:
            rec_row = NotificationRecipient(
                id=uuid.uuid4(),
                notification_id=notification.id,
                recipient_user_id=user_id,
                audience_type="DIRECT",
                read_state=target_state,
            )
            self.session.add(rec_row)
        else:
            rec_row.read_state = target_state

        if target_state == RecipientReadState.READ.value:
            rec_row.read_at = now
            if notification.recipient_id == user_id:
                notification.status = NotificationStatus.READ.value
                notification.read_at = now
        elif target_state == RecipientReadState.UNREAD.value:
            rec_row.read_at = None
            rec_row.archived_at = None
            if notification.recipient_id == user_id:
                notification.status = NotificationStatus.SENT.value
                notification.read_at = None
        elif target_state == RecipientReadState.ARCHIVED.value:
            rec_row.archived_at = now

        await self.session.flush()
        await self.session.refresh(notification)
        return notification

    async def get_by_id(self, notification_id: uuid.UUID) -> Optional[Notification]:
        """Fetch notification by primary key."""
        stmt = select(Notification).where(Notification.id == notification_id)
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    @staticmethod
    def _build_user_visibility_filter(
        user_id: uuid.UUID,
        recipient_email: Optional[str] = None,
        include_archived: bool = False,
    ):
        """Strict recipient-scoped visibility filter supporting NotificationRecipient & legacy owned records."""
        rec_filters = [NotificationRecipient.recipient_user_id == user_id]
        if not include_archived:
            rec_filters.append(NotificationRecipient.read_state != RecipientReadState.ARCHIVED.value)
        recipient_subq = select(NotificationRecipient.notification_id).where(*rec_filters)
        clauses = [
            Notification.id.in_(recipient_subq),
            Notification.recipient_id == user_id,
        ]
        clean_email = (recipient_email or "").strip().lower()
        if clean_email:
            clauses.append(
                and_(
                    Notification.recipient_id.is_(None),
                    Notification.recipient_email.is_not(None),
                    Notification.recipient_email != "",
                    func.lower(func.trim(Notification.recipient_email)) == clean_email,
                    Notification.channel == NotificationChannel.IN_APP.value,
                )
            )
        return or_(*clauses)

    async def list_for_user(
        self,
        user_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
        status: Optional[str] = None,
        channel: Optional[str] = None,
        priority: Optional[str] = None,
        recipient_email: Optional[str] = None,
        category: Optional[str] = None,
        read_state: Optional[str] = None,
        action_required: Optional[bool] = None,
        search: Optional[str] = None,
        date_from: Optional[datetime] = None,
        date_to: Optional[datetime] = None,
    ) -> Tuple[List[Notification], int, int]:
        """Fetch authorized notifications visible to user with search, filters, and unread count."""
        is_archived_view = (read_state or "").upper() == RecipientReadState.ARCHIVED.value
        base_filter = self._build_user_visibility_filter(
            user_id, recipient_email, include_archived=is_archived_view
        )

        query = select(Notification).where(base_filter)
        if status:
            query = query.where(Notification.status == status)
        if channel:
            query = query.where(Notification.channel == channel)
        if priority:
            query = query.where(Notification.priority == priority.upper())
        if category:
            query = query.where(Notification.category == category.upper())
        if action_required is not None:
            query = query.where(Notification.action_required.is_(action_required))
        if date_from is not None:
            query = query.where(Notification.sent_at >= date_from)
        if date_to is not None:
            query = query.where(Notification.sent_at <= date_to)
        if search and search.strip():
            term = f"%{search.strip()}%"
            query = query.where(
                or_(
                    Notification.title.ilike(term),
                    Notification.message.ilike(term),
                    Notification.source_event_ref.ilike(term),
                )
            )
        if read_state:
            rs_upper = read_state.upper()
            if rs_upper == RecipientReadState.ARCHIVED.value:
                arch_subq = select(NotificationRecipient.notification_id).where(
                    NotificationRecipient.recipient_user_id == user_id,
                    NotificationRecipient.read_state == RecipientReadState.ARCHIVED.value,
                )
                query = query.where(Notification.id.in_(arch_subq))
            elif rs_upper == RecipientReadState.READ.value:
                r_subq = select(NotificationRecipient.notification_id).where(
                    NotificationRecipient.recipient_user_id == user_id,
                    NotificationRecipient.read_state == RecipientReadState.READ.value,
                )
                query = query.where(or_(Notification.id.in_(r_subq), Notification.status == NotificationStatus.READ.value))
            elif rs_upper == RecipientReadState.UNREAD.value:
                u_subq = select(NotificationRecipient.notification_id).where(
                    NotificationRecipient.recipient_user_id == user_id,
                    NotificationRecipient.read_state == RecipientReadState.UNREAD.value,
                )
                ra_subq = select(NotificationRecipient.notification_id).where(
                    NotificationRecipient.recipient_user_id == user_id,
                    NotificationRecipient.read_state.in_([RecipientReadState.READ.value, RecipientReadState.ARCHIVED.value]),
                )
                query = query.where(
                    or_(
                        Notification.id.in_(u_subq),
                        and_(~Notification.id.in_(ra_subq), Notification.status != NotificationStatus.READ.value),
                    )
                )

        # Count total
        count_stmt = select(func.count()).select_from(query.subquery())
        total = (await self.session.execute(count_stmt)).scalar() or 0

        # Count unread using independent NotificationRecipient.read_state when present
        unread_rec_subq = select(NotificationRecipient.notification_id).where(
            NotificationRecipient.recipient_user_id == user_id,
            NotificationRecipient.read_state == RecipientReadState.UNREAD.value,
        )
        read_rec_subq = select(NotificationRecipient.notification_id).where(
            NotificationRecipient.recipient_user_id == user_id,
            NotificationRecipient.read_state.in_([RecipientReadState.READ.value, RecipientReadState.ARCHIVED.value]),
        )
        unread_stmt = select(func.count()).where(
            base_filter,
            or_(
                Notification.id.in_(unread_rec_subq),
                and_(
                    ~Notification.id.in_(read_rec_subq),
                    Notification.status != NotificationStatus.READ.value,
                ),
            ),
        )
        unread_count = (await self.session.execute(unread_stmt)).scalar() or 0

        # Pagination & ordering
        query = (
            query.order_by(Notification.sent_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        result = await self.session.execute(query)
        items = list(result.scalars().all())

        return items, total, unread_count

    async def mark_as_read(
        self,
        notification_id: uuid.UUID,
        user_id: Optional[uuid.UUID] = None,
        recipient_email: Optional[str] = None,
    ) -> Optional[Notification]:
        """Mark a single notification as read."""
        stmt = select(Notification).where(Notification.id == notification_id)
        if user_id:
            stmt = stmt.where(self._build_user_visibility_filter(user_id, recipient_email))

        result = await self.session.execute(stmt)
        notification = result.scalar_one_or_none()
        if notification:
            now = datetime.now(timezone.utc)
            if user_id:
                rec_row = (
                    await self.session.execute(
                        select(NotificationRecipient).where(
                            NotificationRecipient.notification_id == notification.id,
                            NotificationRecipient.recipient_user_id == user_id,
                        )
                    )
                ).scalar_one_or_none()
                if rec_row:
                    if rec_row.read_state != RecipientReadState.READ.value:
                        rec_row.read_state = RecipientReadState.READ.value
                        rec_row.read_at = now
                else:
                    self.session.add(
                        NotificationRecipient(
                            id=uuid.uuid4(),
                            notification_id=notification.id,
                            recipient_user_id=user_id,
                            audience_type="DIRECT",
                            read_state=RecipientReadState.READ.value,
                            read_at=now,
                        )
                    )
            if notification.recipient_id == user_id and notification.status != NotificationStatus.READ.value:
                notification.status = NotificationStatus.READ.value
                notification.read_at = now
            await self.session.flush()
            await self.session.refresh(notification)

        return notification

    async def set_recipient_read_state(
        self,
        notification_id: uuid.UUID,
        user_id: uuid.UUID,
        target_state: str,
        recipient_email: Optional[str] = None,
    ) -> Optional[Notification]:
        """Transition a recipient's notification state to UNREAD, READ, or ARCHIVED."""
        stmt = select(Notification).where(
            Notification.id == notification_id,
            self._build_user_visibility_filter(user_id, recipient_email, include_archived=True),
        )
        notification = (await self.session.execute(stmt)).scalar_one_or_none()
        if not notification:
            return None

        now = datetime.now(timezone.utc)
        rec_row = (
            await self.session.execute(
                select(NotificationRecipient).where(
                    NotificationRecipient.notification_id == notification.id,
                    NotificationRecipient.recipient_user_id == user_id,
                )
            )
        ).scalar_one_or_none()
        if rec_row is None:
            rec_row = NotificationRecipient(
                id=uuid.uuid4(),
                notification_id=notification.id,
                recipient_user_id=user_id,
                audience_type="DIRECT",
                read_state=target_state,
            )
            self.session.add(rec_row)
        else:
            rec_row.read_state = target_state

        if target_state == RecipientReadState.READ.value:
            rec_row.read_at = now
            if notification.recipient_id == user_id:
                notification.status = NotificationStatus.READ.value
                notification.read_at = now
        elif target_state == RecipientReadState.UNREAD.value:
            rec_row.read_at = None
            rec_row.archived_at = None
            if notification.recipient_id == user_id:
                notification.status = NotificationStatus.SENT.value
                notification.read_at = None
        elif target_state == RecipientReadState.ARCHIVED.value:
            rec_row.archived_at = now

        await self.session.flush()
        await self.session.refresh(notification)
        return notification

    async def mark_all_as_read(self, user_id: uuid.UUID, recipient_email: Optional[str] = None) -> int:
        """Mark all unread notifications for a user as read using independent NotificationRecipient states."""
        now = datetime.now(timezone.utc)
        rec_upd = (
            update(NotificationRecipient)
            .where(
                NotificationRecipient.recipient_user_id == user_id,
                NotificationRecipient.read_state == RecipientReadState.UNREAD.value,
            )
            .values(read_state=RecipientReadState.READ.value, read_at=now)
        )
        rec_res = await self.session.execute(rec_upd)

        stmt = (
            update(Notification)
            .where(
                Notification.recipient_id == user_id,
                Notification.status != NotificationStatus.READ.value,
            )
            .values(status=NotificationStatus.READ.value, read_at=now)
        )
        result = await self.session.execute(stmt)
        return max(rec_res.rowcount or 0, result.rowcount or 0)

    async def get_or_create_preference(self, user_id: uuid.UUID) -> NotificationPreference:
        """Fetch or initialize default notification preferences for a user."""
        stmt = select(NotificationPreference).where(NotificationPreference.user_id == user_id)
        result = await self.session.execute(stmt)
        pref = result.scalar_one_or_none()
        if not pref:
            pref = NotificationPreference(
                id=uuid.uuid4(),
                user_id=user_id,
                in_app_enabled=True,
                email_enabled=True,
                webhook_enabled=False,
                min_priority=NotificationPriority.LOW.value,
            )
            self.session.add(pref)
            await self.session.flush()
            await self.session.refresh(pref)
        return pref

    async def update_preference(self, pref: NotificationPreference) -> NotificationPreference:
        """Update notification preference settings."""
        await self.session.flush()
        await self.session.refresh(pref)
        return pref
