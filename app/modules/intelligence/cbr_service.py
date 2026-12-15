"""Case-Based Reasoning (CBR) Historical Exception Intelligence Service."""

from typing import Any, Dict, List, Optional
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.exceptions.models import ExceptionStatus, ShipmentException
from app.modules.intelligence.schemas import HistoricalCaseSummary
from app.modules.recovery.models import RecoveryPlan
from app.modules.shipments.models import Shipment


class CaseBasedReasoningService:
    """Implements Retrieve -> Reuse -> Revise -> Retain over verified historical exceptions."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def retrieve_similar_cases(
        self,
        *,
        exception_id: uuid.UUID,
        exception_type: str,
        country_code: Optional[str] = None,
        carrier_scope: Optional[str] = None,
        limit: int = 5,
    ) -> List[HistoricalCaseSummary]:
        """Retrieve verified historical exceptions, preserving both successful and failed recovery attempts."""
        stmt = (
            select(ShipmentException)
            .where(
                ShipmentException.id != exception_id,
                ShipmentException.status.in_([ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value]),
            )
            .order_by(ShipmentException.updated_at.desc())
            .limit(40)
        )
        candidates = (await self.db.execute(stmt)).scalars().all()
        results: List[HistoricalCaseSummary] = []

        for cand in candidates:
            shp = None
            if cand.shipment_id:
                shp = (await self.db.execute(select(Shipment).where(Shipment.id == cand.shipment_id))).scalar_one_or_none()
            # Tenant/Carrier isolation
            if carrier_scope and shp and (shp.carrier_code or "").upper() != carrier_scope.upper():
                continue

            score = 0.0
            if (cand.exception_type or "").upper() == (exception_type or "").upper():
                score += 0.55
            cand_country = getattr(shp, "origin_country", None) if shp else None
            if country_code and cand_country and cand_country.upper() == country_code.upper():
                score += 0.25
            if getattr(cand, "root_cause", None):
                score += 0.10
            if getattr(cand, "resolution_notes", None):
                score += 0.10

            if score < 0.45:
                continue

            plans = (
                await self.db.execute(select(RecoveryPlan).where(RecoveryPlan.exception_id == cand.id))
            ).scalars().all()

            outcome = "SUCCESSFUL"
            actual_cost: Optional[float] = None
            action_taken = getattr(cand, "recommended_action", None)
            if plans:
                failed = [p for p in plans if "FAIL" in str(getattr(p, "status", "")).upper() or "REJECT" in str(getattr(p, "status", "")).upper()]
                succeeded = [p for p in plans if "COMPLET" in str(getattr(p, "status", "")).upper()]
                if failed and not succeeded:
                    outcome = "FAILED"
                elif failed and succeeded:
                    outcome = "PARTIAL"
                costs = [float(getattr(p, "actual_cost_usd", 0) or getattr(p, "estimated_cost_usd", 0) or 0) for p in plans]
                if costs:
                    actual_cost = round(sum(costs), 2)
                action_taken = action_taken or str(getattr(plans[-1], "strategy", ""))

            res_hrs: Optional[float] = None
            if getattr(cand, "resolved_at", None) and getattr(cand, "created_at", None):
                res_hrs = round((cand.resolved_at - cand.created_at).total_seconds() / 3600.0, 2)

            results.append(
                HistoricalCaseSummary(
                    exception_id=str(cand.id),
                    exception_type=cand.exception_type,
                    country=cand_country,
                    root_cause=getattr(cand, "root_cause", None),
                    action_taken=action_taken,
                    outcome=outcome,
                    actual_cost=actual_cost,
                    currency="USD",
                    resolution_hours=res_hrs,
                    similarity_score=round(min(1.0, score), 2),
                )
            )

        results.sort(key=lambda c: c.similarity_score, reverse=True)
        return results[:limit]
