"""Fleet Resources Database Models."""

from typing import Optional
from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class FleetResource(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Fleet vehicle or driver asset persisted in PostgreSQL."""

    __tablename__ = "fleet_resources"

    resource_code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    type: Mapped[str] = mapped_column(String(32), index=True, nullable=False, default="Vehicle")
    category: Mapped[str] = mapped_column(String(64), nullable=False, default="Ground Unit")
    model: Mapped[str] = mapped_column(String(200), nullable=False)
    plate_number: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    carrier_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    carrier_name: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    capacity: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(32), index=True, nullable=False, default="Active")
    current_location: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    assigned_driver: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
