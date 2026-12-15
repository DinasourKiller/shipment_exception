"""Centralized Decimal Currency Exchange & ISO 4217 Formatting Service."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, Optional, Tuple

ISO_4217_DECIMALS: Dict[str, int] = {
    "JPY": 0,
    "KRW": 0,
    "VND": 0,
    "BHD": 3,
    "KWD": 3,
    "OMR": 3,
}


@dataclass
class ExchangeRateSnapshot:
    original_amount: Decimal
    original_currency: str
    target_currency: str
    exchange_rate: Optional[Decimal]
    converted_amount: Optional[Decimal]
    rate_source: str
    rate_timestamp: Optional[datetime]
    is_stale: bool
    conversion_status: str  # CONVERTED | IDENTITY | UNAVAILABLE | STALE
    rounding_method: str = "ROUND_HALF_UP"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "original_amount": str(self.original_amount),
            "original_currency": self.original_currency,
            "target_currency": self.target_currency,
            "exchange_rate": str(self.exchange_rate) if self.exchange_rate is not None else None,
            "converted_amount": str(self.converted_amount) if self.converted_amount is not None else None,
            "rate_source": self.rate_source,
            "rate_timestamp": self.rate_timestamp.isoformat() if self.rate_timestamp else None,
            "is_stale": self.is_stale,
            "conversion_status": self.conversion_status,
            "rounding_method": self.rounding_method,
        }


class ExchangeRateService:
    """Decimal-safe currency conversion service with rate snapshots and safe fallback."""

    def __init__(
        self,
        rates_against_usd: Optional[Dict[str, Tuple[Decimal, datetime, str]]] = None,
        max_rate_age_hours: int = 24,
    ) -> None:
        # Store explicit configured/approved rates only (never invent rates silently)
        self._rates: Dict[str, Tuple[Decimal, datetime, str]] = dict(rates_against_usd or {})
        now = datetime.now(timezone.utc)
        self._rates.setdefault("USD", (Decimal("1"), now, "ISO_BASE"))
        self._max_age = timedelta(hours=max_rate_age_hours)

    @staticmethod
    def quantize_currency(amount: Decimal, currency: str) -> Decimal:
        decimals = ISO_4217_DECIMALS.get((currency or "USD").upper(), 2)
        q = Decimal("1") if decimals == 0 else Decimal(f"1.{'0' * decimals}")
        return amount.quantize(q, rounding=ROUND_HALF_UP)

    def set_rate(self, currency: str, rate_per_usd: Decimal, source: str = "ADMIN_CONFIGURED", at: Optional[datetime] = None) -> None:
        if rate_per_usd <= Decimal("0"):
            raise ValueError("Exchange rate must be positive.")
        self._rates[currency.strip().upper()] = (Decimal(str(rate_per_usd)), at or datetime.now(timezone.utc), source)

    def convert(
        self,
        amount: Any,
        from_currency: str,
        to_currency: str,
    ) -> ExchangeRateSnapshot:
        src = (from_currency or "USD").strip().upper()
        tgt = (to_currency or "USD").strip().upper()
        orig_dec = self.quantize_currency(Decimal(str(amount)), src)

        if src == tgt:
            return ExchangeRateSnapshot(
                original_amount=orig_dec,
                original_currency=src,
                target_currency=tgt,
                exchange_rate=Decimal("1"),
                converted_amount=orig_dec,
                rate_source="SAME_CURRENCY",
                rate_timestamp=datetime.now(timezone.utc),
                is_stale=False,
                conversion_status="IDENTITY",
            )

        src_entry = self._rates.get(src)
        tgt_entry = self._rates.get(tgt)
        if not src_entry or not tgt_entry:
            # Never silently substitute 1.0 when FX rate is unavailable
            return ExchangeRateSnapshot(
                original_amount=orig_dec,
                original_currency=src,
                target_currency=tgt,
                exchange_rate=None,
                converted_amount=None,
                rate_source="UNAVAILABLE",
                rate_timestamp=None,
                is_stale=True,
                conversion_status="UNAVAILABLE",
            )

        src_rate, src_ts, src_provider = src_entry
        tgt_rate, tgt_ts, tgt_provider = tgt_entry
        oldest_ts = min(src_ts, tgt_ts)
        is_stale = (datetime.now(timezone.utc) - oldest_ts) > self._max_age
        cross_rate = (tgt_rate / src_rate).quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
        converted = self.quantize_currency(orig_dec * cross_rate, tgt)

        return ExchangeRateSnapshot(
            original_amount=orig_dec,
            original_currency=src,
            target_currency=tgt,
            exchange_rate=cross_rate,
            converted_amount=converted,
            rate_source=f"{src_provider}->{tgt_provider}",
            rate_timestamp=oldest_ts,
            is_stale=is_stale,
            conversion_status="STALE" if is_stale else "CONVERTED",
        )
