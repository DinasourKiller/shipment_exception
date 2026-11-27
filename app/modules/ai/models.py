"""AI Response Cache & User-Wise Communication History Database Models."""

from typing import Optional
import uuid

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class AIResponseCache(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Cached LLM responses keyed by normalized question, tone, mode, and DB context hash."""

    __tablename__ = "ai_response_cache"

    cache_key: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    mode: Mapped[str] = mapped_column(String(32), nullable=False, default="chat")
    tone: Mapped[str] = mapped_column(String(32), nullable=False, default="Empathetic")
    shipment_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    question_normalized: Mapped[str] = mapped_column(Text, nullable=False)
    reply: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_response: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    shipment_summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    provider: Mapped[str] = mapped_column(String(120), nullable=False, default="ollama")
    hit_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class UserCommunicationHistory(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Per-user persisted communication & AI support history."""

    __tablename__ = "user_communication_history"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    user_email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    session_id: Mapped[Optional[str]] = mapped_column(String(64), index=True, nullable=True)
    session_title: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    channel: Mapped[str] = mapped_column(String(32), nullable=False, default="AI_CHAT")
    shipment_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    recipient: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    question_or_subject: Mapped[str] = mapped_column(Text, nullable=False)
    response_or_content: Mapped[str] = mapped_column(Text, nullable=False)
    tone: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    provider: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    from_cache: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="RECORDED")
