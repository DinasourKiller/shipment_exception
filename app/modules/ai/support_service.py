"""AI Support, Chat Session History & Support Ticket Service."""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
import uuid

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import EntityNotFoundException, ForbiddenException
from app.core.object_auth import get_user_roles_set, is_global_operator
from app.core.sql_safety import build_ilike_pattern
from app.modules.ai.models import UserCommunicationHistory
from app.modules.ai.schemas import ChatSessionSummary


class AISupportService:
    """Manages user-scoped AI chat sessions, communication history, and support tickets."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def record_user_history(
        self,
        current_user: Optional[Any],
        channel: str,
        question_or_subject: str,
        response_or_content: str,
        shipment_ref: Optional[str] = None,
        recipient: Optional[str] = None,
        tone: Optional[str] = None,
        provider: Optional[str] = None,
        from_cache: bool = False,
        status_val: str = "RECORDED",
        session_id: Optional[str] = None,
        session_title: Optional[str] = None,
    ) -> None:
        """Persist a user-scoped communication / AI interaction row."""
        if current_user is None:
            return
        entry = UserCommunicationHistory(
            user_id=current_user.id,
            user_email=getattr(current_user, "email", None),
            session_id=session_id,
            session_title=(session_title or question_or_subject[:80]) if session_id else None,
            channel=channel,
            shipment_ref=shipment_ref,
            recipient=recipient or getattr(current_user, "email", "Customer Service"),
            question_or_subject=question_or_subject[:500],
            response_or_content=response_or_content[:5000],
            tone=tone,
            provider=provider,
            from_cache=from_cache,
            status=status_val,
        )
        self.db.add(entry)
        await self.db.commit()

    async def list_user_chat_sessions(self, user_id: uuid.UUID) -> list:
        """Return active (last 7 days) AI chat sessions for `user_id`."""
        cutoff = datetime.now(timezone.utc) - timedelta(days=7)
        stmt = (
            select(UserCommunicationHistory)
            .where(
                UserCommunicationHistory.user_id == user_id,
                UserCommunicationHistory.channel == "AI_CHAT",
                UserCommunicationHistory.session_id.isnot(None),
            )
            .order_by(UserCommunicationHistory.created_at.asc())
        )
        rows = list((await self.db.execute(stmt)).scalars().all())
        grouped: Dict[str, Dict[str, Any]] = {}
        for r in rows:
            sid = r.session_id
            if not sid:
                continue
            if sid not in grouped:
                grouped[sid] = {
                    "session_id": sid,
                    "title": r.session_title or r.question_or_subject[:60] or "Chat Session",
                    "message_count": 0,
                    "last_message_at": r.created_at,
                }
            grouped[sid]["message_count"] += 1
            if r.created_at and r.created_at > grouped[sid]["last_message_at"]:
                grouped[sid]["last_message_at"] = r.created_at

        now = datetime.now(timezone.utc)
        active_sessions = []
        for g in grouped.values():
            last_dt = g["last_message_at"]
            if last_dt.tzinfo is None:
                last_dt = last_dt.replace(tzinfo=timezone.utc)
            if last_dt < cutoff:
                continue
            expires_at = last_dt + timedelta(days=7)
            active_sessions.append(
                ChatSessionSummary(
                    session_id=g["session_id"],
                    title=g["title"],
                    message_count=g["message_count"],
                    last_message_at=last_dt,
                    expires_at=expires_at,
                    is_expired=False,
                    days_remaining=max(0, (expires_at - now).days),
                )
            )
        active_sessions.sort(key=lambda s: s.last_message_at, reverse=True)
        return active_sessions

    async def get_user_chat_session_messages(self, user_id: uuid.UUID, session_id: str) -> list:
        """Load messages for a specific chat session owned by `user_id` if not expired (>7 days)."""
        stmt = (
            select(UserCommunicationHistory)
            .where(
                UserCommunicationHistory.user_id == user_id,
                UserCommunicationHistory.session_id == session_id,
                UserCommunicationHistory.channel == "AI_CHAT",
            )
            .order_by(UserCommunicationHistory.created_at.asc())
        )
        rows = list((await self.db.execute(stmt)).scalars().all())
        if not rows:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chat session not found.")
        last_dt = rows[-1].created_at
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) - last_dt > timedelta(days=7):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This chat session has expired after 7 days. Please start a new chat (all messages remain saved in Communication History).",
            )
        return rows

    async def list_user_communication_history(
        self,
        user_id: uuid.UUID,
        search: Optional[str] = None,
        limit: int = 100,
    ) -> list:
        """Return communication history strictly scoped to `user_id`."""
        stmt = select(UserCommunicationHistory).where(UserCommunicationHistory.user_id == user_id)
        if search and search.strip():
            pat = build_ilike_pattern(search.strip())
            stmt = stmt.where(
                or_(
                    UserCommunicationHistory.question_or_subject.ilike(pat, escape="\\"),
                    UserCommunicationHistory.response_or_content.ilike(pat, escape="\\"),
                    UserCommunicationHistory.shipment_ref.ilike(pat, escape="\\"),
                    UserCommunicationHistory.recipient.ilike(pat, escape="\\"),
                )
            )
        stmt = stmt.order_by(UserCommunicationHistory.created_at.desc()).limit(min(max(limit, 1), 200))
        return list((await self.db.execute(stmt)).scalars().all())

    async def create_user_communication_history(self, current_user: Any, payload: Any):
        """Persist an explicit communication entry for `current_user`."""
        entry = UserCommunicationHistory(
            user_id=current_user.id,
            user_email=getattr(current_user, "email", None),
            channel=(payload.channel or "EMAIL")[:32],
            shipment_ref=payload.shipment_ref,
            recipient=payload.recipient,
            question_or_subject=payload.question_or_subject,
            response_or_content=payload.response_or_content,
            tone=payload.tone,
            provider="gateway",
            from_cache=False,
            status=(payload.status or "SENT")[:32],
        )
        self.db.add(entry)
        await self.db.commit()
        await self.db.refresh(entry)
        return entry

    async def list_support_tickets(self, current_user: Any, limit: int = 100) -> list:
        """List support tickets: all tickets for operators, own tickets for Customers."""
        roles = await get_user_roles_set(self.db, current_user.id)
        stmt = select(UserCommunicationHistory).where(UserCommunicationHistory.channel == "SUPPORT_TICKET")
        if not is_global_operator(roles):
            stmt = stmt.where(UserCommunicationHistory.user_id == current_user.id)
        stmt = stmt.order_by(UserCommunicationHistory.created_at.desc()).limit(min(max(limit, 1), 200))
        return list((await self.db.execute(stmt)).scalars().all())

    async def create_support_ticket(self, current_user: Any, payload: Any):
        """Persist a Customer Support ticket in PostgreSQL, enforcing customer shipment ownership."""
        roles = await get_user_roles_set(self.db, current_user.id, current_user)
        clean_ref = (payload.shipment_ref or "").strip() or None
        if clean_ref and not is_global_operator(roles):
            from app.modules.shipments.models import Shipment
            shp = (
                await self.db.execute(
                    select(Shipment).where(
                        or_(
                            Shipment.tracking_number == clean_ref,
                            Shipment.external_reference == clean_ref,
                        )
                    )
                )
            ).scalar_one_or_none()
            user_email = (getattr(current_user, "email", None) or "").strip().lower()
            if not shp or (shp.customer_email or "").strip().lower() != user_email:
                raise ForbiddenException("Access denied: you can only raise support queries for your own shipments.")

        ticket_code = f"TKT-{uuid.uuid4().hex[:6].upper()}"
        note = (payload.message or "").strip() or "Ticket submitted to Customer Care team."
        entry = UserCommunicationHistory(
            user_id=current_user.id,
            user_email=getattr(current_user, "email", None),
            session_id=ticket_code,
            session_title=(payload.category or "General Inquiry")[:200],
            channel="SUPPORT_TICKET",
            shipment_ref=clean_ref,
            recipient=(getattr(current_user, "full_name", None) or getattr(current_user, "email", None) or "Customer")[:200],
            question_or_subject=payload.subject.strip(),
            response_or_content=note,
            tone=(payload.category or "General Inquiry")[:32],
            provider="support_portal",
            from_cache=False,
            status="In Progress",
        )
        self.db.add(entry)
        await self.db.commit()
        await self.db.refresh(entry)
        return entry

    async def update_support_ticket(self, current_user: Any, ticket_id: uuid.UUID, payload: Any):
        """Update support ticket status/resolution note with ownership or operator check."""
        entry = (
            await self.db.execute(
                select(UserCommunicationHistory).where(
                    UserCommunicationHistory.id == ticket_id,
                    UserCommunicationHistory.channel == "SUPPORT_TICKET",
                )
            )
        ).scalar_one_or_none()
        if not entry:
            raise EntityNotFoundException("SupportTicket", str(ticket_id))

        roles = await get_user_roles_set(self.db, current_user.id, current_user)
        if not is_global_operator(roles) and entry.user_id != current_user.id:
            raise ForbiddenException("Access denied: you do not have access to this support ticket.")

        clean_status = payload.status.strip()[:32]
        if not is_global_operator(roles) and clean_status.lower() in {"resolved", "closed", "escalated"}:
            raise ForbiddenException("Customers cannot mark support tickets as Resolved, Closed, or Escalated.")

        entry.status = clean_status
        if payload.resolution_note is not None and payload.resolution_note.strip():
            entry.response_or_content = payload.resolution_note.strip()
        await self.db.commit()
        await self.db.refresh(entry)
        return entry
