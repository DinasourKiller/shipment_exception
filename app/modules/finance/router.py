"""Multi-Currency Exchange Rate, Regional Rate Configuration & Location Resolution API."""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.permissions import require_roles
from app.core.regional_context import RegionalContextResolver
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.integrations.geo.adapter import GeocodingAdapter
from app.modules.authentication.models import User
from app.modules.finance.exchange_service import ExchangeRateService
from app.modules.finance.models import ExchangeRateRecord, RegionalRateConfig

router = APIRouter()


class ExchangeRateUpsertRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    currency_code: str = Field(..., min_length=3, max_length=8)
    rate_per_usd: Decimal = Field(..., gt=0)
    source: str = Field(default="ADMIN_CONFIGURED", max_length=64)


class ConvertCurrencyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount: Decimal
    from_currency: str = Field(..., min_length=3, max_length=8)
    to_currency: str = Field(..., min_length=3, max_length=8)


class RegionalRateUpsertRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    country_code: str = Field(..., min_length=2, max_length=4)
    region: str = Field(default="DEFAULT", max_length=64)
    currency: str = Field(..., min_length=3, max_length=8)
    fuel_price_per_liter: Optional[Decimal] = Field(default=None, ge=0)
    fuel_efficiency_km_per_liter: Optional[Decimal] = Field(default=None, gt=0)
    labor_rate_per_hour: Optional[Decimal] = Field(default=None, ge=0)
    dispatch_or_towing_fee: Optional[Decimal] = Field(default=None, ge=0)
    refrigerated_surcharge_per_hour: Optional[Decimal] = Field(default=None, ge=0)
    toll_per_km: Optional[Decimal] = Field(default=None, ge=0)
    source: str = Field(default="ADMIN_CONFIGURED", max_length=128)
    is_verified: bool = True
    notes: Optional[str] = None


class ResolveLocationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    country_code: Optional[str] = Field(default=None, min_length=2, max_length=4)


@router.get("/exchange-rates", response_model=ApiResponse[List[Dict[str, Any]]], status_code=status.HTTP_200_OK)
async def list_exchange_rates(
    limit: int = Query(200, ge=1, le=500),
    session: AsyncSession = Depends(get_db_session),
    _: User = Depends(get_current_user),
) -> ApiResponse[List[Dict[str, Any]]]:
    rows = (await session.execute(select(ExchangeRateRecord).order_by(ExchangeRateRecord.currency_code).limit(limit))).scalars().all()
    data = [
        {
            "id": str(r.id),
            "currency_code": r.currency_code,
            "rate_per_usd": str(r.rate_per_usd),
            "source": r.source,
            "fetched_at": r.fetched_at.isoformat() if r.fetched_at else None,
            "is_active": r.is_active,
        }
        for r in rows
    ]
    return ApiResponse(success=True, data=data, correlation_id=get_correlation_id())


@router.post("/exchange-rates", response_model=ApiResponse[Dict[str, Any]], status_code=status.HTTP_200_OK)
async def upsert_exchange_rate(
    payload: ExchangeRateUpsertRequest,
    session: AsyncSession = Depends(get_db_session),
    _: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[Dict[str, Any]]:
    cc = payload.currency_code.strip().upper()
    existing = (
        await session.execute(select(ExchangeRateRecord).where(ExchangeRateRecord.currency_code == cc))
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if existing:
        existing.rate_per_usd = payload.rate_per_usd
        existing.source = payload.source
        existing.fetched_at = now
        existing.is_active = True
        rec = existing
    else:
        rec = ExchangeRateRecord(
            currency_code=cc,
            rate_per_usd=payload.rate_per_usd,
            source=payload.source,
            fetched_at=now,
            is_active=True,
        )
        session.add(rec)
    await session.commit()
    await session.refresh(rec)
    return ApiResponse(
        success=True,
        data={
            "id": str(rec.id),
            "currency_code": rec.currency_code,
            "rate_per_usd": str(rec.rate_per_usd),
            "source": rec.source,
            "fetched_at": rec.fetched_at.isoformat(),
        },
        message=f"Exchange rate for {cc} saved.",
        correlation_id=get_correlation_id(),
    )


@router.post("/convert", response_model=ApiResponse[Dict[str, Any]], status_code=status.HTTP_200_OK)
async def convert_currency(
    payload: ConvertCurrencyRequest,
    session: AsyncSession = Depends(get_db_session),
    _: User = Depends(get_current_user),
) -> ApiResponse[Dict[str, Any]]:
    rows = (
        await session.execute(select(ExchangeRateRecord).where(ExchangeRateRecord.is_active == True))
    ).scalars().all()
    rates = {r.currency_code: (Decimal(str(r.rate_per_usd)), r.fetched_at, r.source) for r in rows}
    svc = ExchangeRateService(rates_against_usd=rates)
    snap = svc.convert(payload.amount, payload.from_currency, payload.to_currency)
    return ApiResponse(success=True, data=snap.to_dict(), correlation_id=get_correlation_id())


@router.get("/regional-rates", response_model=ApiResponse[List[Dict[str, Any]]], status_code=status.HTTP_200_OK)
async def list_regional_rates(
    limit: int = Query(200, ge=1, le=500),
    session: AsyncSession = Depends(get_db_session),
    _: User = Depends(get_current_user),
) -> ApiResponse[List[Dict[str, Any]]]:
    rows = (await session.execute(select(RegionalRateConfig).order_by(RegionalRateConfig.country_code).limit(limit))).scalars().all()
    data = [
        {
            "id": str(r.id),
            "country_code": r.country_code,
            "region": r.region,
            "currency": r.currency,
            "fuel_price_per_liter": float(r.fuel_price_per_liter) if r.fuel_price_per_liter is not None else None,
            "fuel_efficiency_km_per_liter": float(r.fuel_efficiency_km_per_liter) if r.fuel_efficiency_km_per_liter is not None else None,
            "labor_rate_per_hour": float(r.labor_rate_per_hour) if r.labor_rate_per_hour is not None else None,
            "dispatch_or_towing_fee": float(r.dispatch_or_towing_fee) if r.dispatch_or_towing_fee is not None else None,
            "refrigerated_surcharge_per_hour": float(r.refrigerated_surcharge_per_hour) if r.refrigerated_surcharge_per_hour is not None else None,
            "toll_per_km": float(r.toll_per_km) if r.toll_per_km is not None else None,
            "source": r.source,
            "is_verified": r.is_verified,
            "notes": r.notes,
        }
        for r in rows
    ]
    return ApiResponse(success=True, data=data, correlation_id=get_correlation_id())


@router.post("/regional-rates", response_model=ApiResponse[Dict[str, Any]], status_code=status.HTTP_200_OK)
async def upsert_regional_rate(
    payload: RegionalRateUpsertRequest,
    session: AsyncSession = Depends(get_db_session),
    _: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[Dict[str, Any]]:
    cc = payload.country_code.strip().upper()
    reg = (payload.region or "DEFAULT").strip().upper()
    existing = (
        await session.execute(
            select(RegionalRateConfig).where(
                RegionalRateConfig.country_code == cc,
                RegionalRateConfig.region == reg,
            )
        )
    ).scalar_one_or_none()
    if existing:
        existing.currency = payload.currency.strip().upper()
        existing.fuel_price_per_liter = payload.fuel_price_per_liter
        existing.fuel_efficiency_km_per_liter = payload.fuel_efficiency_km_per_liter
        existing.labor_rate_per_hour = payload.labor_rate_per_hour
        existing.dispatch_or_towing_fee = payload.dispatch_or_towing_fee
        existing.refrigerated_surcharge_per_hour = payload.refrigerated_surcharge_per_hour
        existing.toll_per_km = payload.toll_per_km
        existing.source = payload.source
        existing.is_verified = payload.is_verified
        existing.notes = payload.notes
        rec = existing
    else:
        rec = RegionalRateConfig(
            country_code=cc,
            region=reg,
            currency=payload.currency.strip().upper(),
            fuel_price_per_liter=payload.fuel_price_per_liter,
            fuel_efficiency_km_per_liter=payload.fuel_efficiency_km_per_liter,
            labor_rate_per_hour=payload.labor_rate_per_hour,
            dispatch_or_towing_fee=payload.dispatch_or_towing_fee,
            refrigerated_surcharge_per_hour=payload.refrigerated_surcharge_per_hour,
            toll_per_km=payload.toll_per_km,
            source=payload.source,
            is_verified=payload.is_verified,
            notes=payload.notes,
        )
        session.add(rec)
    await session.commit()
    await session.refresh(rec)
    return ApiResponse(
        success=True,
        data={"id": str(rec.id), "country_code": rec.country_code, "region": rec.region, "currency": rec.currency},
        message=f"Regional rate card for {cc}/{reg} saved.",
        correlation_id=get_correlation_id(),
    )


@router.post("/resolve-location", response_model=ApiResponse[Dict[str, Any]], status_code=status.HTTP_200_OK)
async def resolve_user_location(
    payload: ResolveLocationRequest,
    _: User = Depends(get_current_user),
) -> ApiResponse[Dict[str, Any]]:
    geo = (
        GeocodingAdapter.reverse_geocode_coords(payload.latitude, payload.longitude)
        if payload.latitude is not None and payload.longitude is not None
        else {"valid": False, "country_code": payload.country_code, "source": "MANUAL_OR_UNAVAILABLE"}
    )
    cc = geo.get("country_code") or payload.country_code or "US"
    defaults = RegionalContextResolver.get_country_defaults(cc)
    return ApiResponse(
        success=True,
        data={
            "country_code": cc,
            "currency": defaults["currency"],
            "timezone": defaults["timezone"],
            "locale": defaults["locale"],
            "unit_system": defaults["units"],
            "country_name": defaults["name"],
            "geo_source": geo.get("source"),
        },
        correlation_id=get_correlation_id(),
    )
