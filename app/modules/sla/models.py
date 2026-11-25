"""SLA Rules Database Models."""

from typing import Optional
from sqlalchemy import Boolean, Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class SLARule(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Service Level Agreement threshold & penalty policy stored in PostgreSQL."""

    __tablename__ = "sla_rules"

    rule_code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    tier: Mapped[str] = mapped_column(String(64), nullable=False, default="Tier 1 Strategic")
    modality: Mapped[str] = mapped_column(String(32), nullable=False, default="All")
    pickup_deadline_hours: Mapped[float] = mapped_column(Float, nullable=False, default=2.0)
    delivery_deadline_hours: Mapped[float] = mapped_column(Float, nullable=False, default=24.0)
    grace_period_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    delay_penalty_per_hour: Mapped[float] = mapped_column(Float, nullable=False, default=500.0)
    max_penalty_cap: Mapped[float] = mapped_column(Float, nullable=False, default=10000.0)
    target_compliance_pct: Mapped[float] = mapped_column(Float, nullable=False, default=98.0)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
