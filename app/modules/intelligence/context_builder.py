"""Centralized AI Context Builder assembling authorized shipment, regional, financial & SLA context."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.regional_context import RegionalContextResolver
from app.modules.exceptions.models import ShipmentException
from app.modules.finance.models import RegionalRateConfig
from app.modules.impact.cost_engine import RegionalCostEstimationEngine
from app.modules.shipments.models import Shipment
from app.modules.sla.models import SLARule


class AIContextBuilder:
    """Assembles structured, authorization-scoped context without transmitting unnecessary PII."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def build(
        self,
        exception_id: uuid.UUID,
        *,
        user_prefs: Optional[Dict[str, Any]] = None,
        carrier_scope: Optional[str] = None,
    ) -> Dict[str, Any]:
        exc = (
            await self.db.execute(select(ShipmentException).where(ShipmentException.id == exception_id))
        ).scalar_one_or_none()
        if not exc:
            raise ValueError(f"Exception {exception_id} not found.")

        shp = None
        if exc.shipment_id:
            shp = (
                await self.db.execute(select(Shipment).where(Shipment.id == exc.shipment_id))
            ).scalar_one_or_none()

        # Enforce carrier isolation at context-retrieval level if carrier_scope is provided
        if carrier_scope and shp and (shp.carrier_code or "").upper() != carrier_scope.upper():
            raise PermissionError("Unauthorized cross-carrier AI context access.")

        # Approved SLA contractual currency & clauses
        sla_clauses: List[Dict[str, Any]] = []
        contractual_currency: Optional[str] = None
        if shp and getattr(shp, "carrier_name", None):
            sla_rows = (
                await self.db.execute(
                    select(SLARule).where(
                        SLARule.carrier_name.ilike(shp.carrier_name),
                        SLARule.is_active == True,
                        SLARule.approval_status == "APPROVED",
                    )
                )
            ).scalars().all()
            for r in sla_rows:
                if not contractual_currency:
                    contractual_currency = getattr(r, "contractual_currency", None)
                sla_clauses.append(
                    {
                        "rule_code": r.rule_code,
                        "name": r.name,
                        "version": getattr(r, "version", 1),
                        "contractual_currency": getattr(r, "contractual_currency", "USD"),
                        "delivery_deadline_hours": r.delivery_deadline_hours,
                        "delay_penalty_per_hour": r.delay_penalty_per_hour,
                        "source_document": r.source_document,
                    }
                )

        regional_ctx = RegionalContextResolver.resolve(
            user_prefs=user_prefs,
            origin_city=getattr(shp, "origin_city", None) if shp else None,
            origin_country=getattr(shp, "origin_country", None) if shp else None,
            destination_city=getattr(shp, "destination_city", None) if shp else None,
            destination_country=getattr(shp, "destination_country", None) if shp else None,
            current_city=getattr(shp, "current_location_city", None) if shp else None,
            exception_city=getattr(shp, "current_location_city", None) if shp else None,
            contractual_currency=contractual_currency,
        )

        # Load verified regional rate config if configured for exception country
        configured_rates = None
        if regional_ctx.exception_country:
            rc = (
                await self.db.execute(
                    select(RegionalRateConfig).where(
                        RegionalRateConfig.country_code == regional_ctx.exception_country
                    )
                )
            ).scalars().first()
            if rc:
                configured_rates = {
                    "fuel_price_per_liter": rc.fuel_price_per_liter,
                    "fuel_efficiency_km_per_liter": rc.fuel_efficiency_km_per_liter,
                    "labor_rate_per_hour": rc.labor_rate_per_hour,
                    "dispatch_or_towing_fee": rc.dispatch_or_towing_fee,
                    "source": rc.source,
                    "is_verified": rc.is_verified,
                }

        cost_est = RegionalCostEstimationEngine().estimate_recovery_cost(
            regional_context=regional_ctx,
            configured_regional_rates=configured_rates,
            estimated_hours=2.5,
        )

        now = datetime.now(timezone.utc)
        sla_remaining_hrs: Optional[float] = None
        if getattr(exc, "sla_breach_at", None):
            sla_remaining_hrs = round((exc.sla_breach_at - now).total_seconds() / 3600.0, 2)

        return {
            "shipment_context": {
                "shipment_id": str(shp.id) if shp else None,
                "tracking_number": getattr(shp, "tracking_number", None),
                "carrier_code": getattr(shp, "carrier_code", None),
                "carrier_name": getattr(shp, "carrier_name", None),
                "transport_mode": getattr(shp, "transport_mode", None),
                "origin_city": getattr(shp, "origin_city", None),
                "destination_city": getattr(shp, "destination_city", None),
                "current_city": getattr(shp, "current_location_city", None),
                "status": getattr(shp, "status", None),
                "total_weight_kg": getattr(shp, "total_weight_kg", None),
            },
            "exception_context": {
                "exception_id": str(exc.id),
                "exception_type": exc.exception_type,
                "severity": exc.severity,
                "status": exc.status,
                "title": exc.title,
                "description": exc.description,
                "sla_remaining_hours": sla_remaining_hrs,
                "metadata_payload": getattr(exc, "metadata_payload", None) or {},
            },
            "regional_context": regional_ctx.to_dict(),
            "sla_clauses": sla_clauses,
            "financial_context": cost_est.to_dict(),
            "configured_rates": configured_rates,
        }
