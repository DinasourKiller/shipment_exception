"""Database models for persistent Exchange Rates and Regional Cost Configurations."""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Base,
    TimestampMixin,
    UUIDPrimaryKeyOnlyMixin,
)


class ExchangeRateRecord(
    Base,
    UUIDPrimaryKeyOnlyMixin,
    TimestampMixin,
):
    """Persisted exchange rate against USD for auditable multi-currency conversions."""

    __tablename__ = "exchange_rate_records"

    __table_args__ = (
        UniqueConstraint(
            "currency_code",
            name="uq_exchange_rate_currency_code",
        ),
    )

    currency_code: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
    )

    rate_per_usd: Mapped[Decimal] = mapped_column(
        Numeric(18, 8),
        nullable=False,
    )

    source: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="ADMIN_CONFIGURED",
    )

    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
    )


class RegionalRateConfig(
    Base,
    UUIDPrimaryKeyOnlyMixin,
    TimestampMixin,
):
    """Configurable regional operational rate card (fuel, labor, dispatch/towing, cold-chain)."""

    __tablename__ = "regional_rate_configs"

    __table_args__ = (
        UniqueConstraint(
            "country_code",
            "region",
            name="uq_regional_rate_country_region",
        ),
    )

    country_code: Mapped[str] = mapped_column(
        String(4),
        index=True,
        nullable=False,
    )

    region: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="DEFAULT",
    )

    currency: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
    )

    fuel_price_per_liter: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(14, 4),
        nullable=True,
    )

    fuel_efficiency_km_per_liter: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(10, 4),
        nullable=True,
    )

    labor_rate_per_hour: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(14, 4),
        nullable=True,
    )

    dispatch_or_towing_fee: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(14, 4),
        nullable=True,
    )

    refrigerated_surcharge_per_hour: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(14, 4),
        nullable=True,
    )

    toll_per_km: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(14, 4),
        nullable=True,
    )

    source: Mapped[str] = mapped_column(
        String(128),
        nullable=False,
        default="ADMIN_CONFIGURED",
    )

    is_verified: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
    )

    notes: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )