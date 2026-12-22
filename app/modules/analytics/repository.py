"""Analytics & Reporting Database Repository.

Executes aggregation queries across Shipments, Exceptions, Impact Assessments,
and Carrier Recovery plans.
"""

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import case, distinct, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.exceptions.models import ExceptionSeverity, ExceptionStatus, ShipmentException
from app.modules.impact.models import ImpactAssessment
from app.modules.recovery.models import RecoveryPlan, RecoveryStatus
from app.modules.shipments.models import Shipment


def _parse_iso_bound(value: Optional[str]) -> Optional[datetime]:
    """Parse an ISO date or datetime string into a timezone-aware UTC datetime."""
    if not value:
        return None
    s = value.strip()
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def resolve_period_range(
    period: Optional[str],
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> Tuple[Optional[datetime], Optional[datetime]]:
    """Resolve explicit [start_dt, end_dt) UTC range or fallback to rolling period window."""
    parsed_start = _parse_iso_bound(start_date)
    parsed_end = _parse_iso_bound(end_date)
    if parsed_start is not None or parsed_end is not None:
        return parsed_start, parsed_end

    if not period:
        return None, None
    p = period.strip().lower()
    now_utc = datetime.now(timezone.utc)
    if p in {"weekly", "week", "7d"}:
        return now_utc - timedelta(days=7), None
    if p in {"monthly", "month", "30d"}:
        return now_utc - timedelta(days=30), None
    if p in {"quarterly", "quarter", "90d"}:
        return now_utc - timedelta(days=90), None
    if p in {"yearly", "year", "365d"}:
        return now_utc - timedelta(days=365), None
    return None, None


def resolve_period_start(period: Optional[str]) -> Optional[datetime]:
    """Backward-compatible helper returning only the UTC start timestamp."""
    start_dt, _ = resolve_period_range(period)
    return start_dt


class AnalyticsRepository:
    """Provides analytical aggregation data access across operational domains."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_carrier_scorecard_data(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
    ) -> List[Dict[str, Any]]:
        """Aggregates shipment volume, disruption counts, and on-time performance by carrier."""
        # 1. Total shipments and on-time count per carrier
        shipment_stmt = select(
            Shipment.carrier_code,
            Shipment.carrier_name,
            func.count(distinct(Shipment.id)).label("total_shipments"),
            func.count(
                distinct(
                    case(
                        (
                            Shipment.status.in_(["DELIVERED", "COMPLETED", "CLOSED"]),
                            Shipment.id,
                        ),
                        else_=None,
                    )
                )
            ).label("delivered_count"),
            func.count(
                distinct(
                    case(
                        (
                            (Shipment.status.in_(["DELIVERED", "COMPLETED", "CLOSED"]))
                            & (Shipment.actual_delivery.is_not(None))
                            & (
                                Shipment.actual_delivery
                                <= func.coalesce(Shipment.original_estimated_delivery, Shipment.estimated_delivery)
                            ),
                            Shipment.id,
                        ),
                        else_=None,
                    )
                )
            ).label("on_time_count"),
        )
        if start_date is not None:
            shipment_stmt = shipment_stmt.where(Shipment.created_at >= start_date)
        if end_date is not None:
            shipment_stmt = shipment_stmt.where(Shipment.created_at < end_date)
        shipment_stmt = shipment_stmt.group_by(Shipment.carrier_code, Shipment.carrier_name)

        shipment_rows = (await self.session.execute(shipment_stmt)).all()

        # 2. Exceptions & SLA resolution metrics per carrier
        exc_stmt = (
            select(
                Shipment.carrier_code,
                func.count(distinct(ShipmentException.id)).label("exceptions_count"),
                func.count(distinct(case((ShipmentException.resolution_sla_status == "RESOLVED_EARLY", ShipmentException.id), else_=None))).label("resolved_early_count"),
                func.count(distinct(case((ShipmentException.resolution_sla_status.in_(["RESOLVED_ON_TIME", "RESOLVED_WITHIN_GRACE"]), ShipmentException.id), else_=None))).label("resolved_on_time_count"),
                func.count(distinct(case((ShipmentException.resolution_sla_status == "EXCEEDED_ESTIMATE", ShipmentException.id), else_=None))).label("exceeded_estimate_count"),
                func.count(distinct(case((ShipmentException.is_sla_breached.is_(True), ShipmentException.id), else_=None))).label("sla_breach_count"),
                func.avg(ShipmentException.actual_recovery_hours).label("actual_avg_rec_hours"),
                func.avg(ShipmentException.sla_variance_hours).label("avg_variance_hours"),
            )
            .join(ShipmentException, Shipment.id == ShipmentException.shipment_id)
        )
        if start_date is not None:
            exc_stmt = exc_stmt.where(ShipmentException.created_at >= start_date)
        if end_date is not None:
            exc_stmt = exc_stmt.where(ShipmentException.created_at < end_date)
        exc_stmt = exc_stmt.group_by(Shipment.carrier_code)
        exc_detail_rows = {row.carrier_code: row for row in (await self.session.execute(exc_stmt)).all()}

        # 2b. Top recurring exception type per carrier
        top_type_stmt = (
            select(
                Shipment.carrier_code,
                ShipmentException.exception_type,
                func.count(ShipmentException.id).label("cnt"),
            )
            .join(ShipmentException, Shipment.id == ShipmentException.shipment_id)
        )
        if start_date is not None:
            top_type_stmt = top_type_stmt.where(ShipmentException.created_at >= start_date)
        if end_date is not None:
            top_type_stmt = top_type_stmt.where(ShipmentException.created_at < end_date)
        top_type_stmt = top_type_stmt.group_by(Shipment.carrier_code, ShipmentException.exception_type).order_by(
            Shipment.carrier_code, func.count(ShipmentException.id).desc()
        )
        top_types: Dict[str, str] = {}
        for r in (await self.session.execute(top_type_stmt)).all():
            if r.carrier_code not in top_types:
                top_types[r.carrier_code] = f"{r.exception_type} ({r.cnt})"

        # 3. Average recovery turnaround hours per carrier (prefer actual_recovery_hours when available)
        rec_stmt = (
            select(
                RecoveryPlan.carrier_code,
                func.coalesce(func.avg(func.coalesce(RecoveryPlan.actual_recovery_hours, RecoveryPlan.estimated_recovery_hours)), 0.0).label("avg_rec_hours"),
            )
            .where(RecoveryPlan.status.in_([RecoveryStatus.DISPATCHED.value, RecoveryStatus.COMPLETED.value, RecoveryStatus.ACCEPTED.value]))
        )
        if start_date is not None:
            rec_stmt = rec_stmt.where(RecoveryPlan.created_at >= start_date)
        if end_date is not None:
            rec_stmt = rec_stmt.where(RecoveryPlan.created_at < end_date)
        rec_stmt = rec_stmt.group_by(RecoveryPlan.carrier_code)
        rec_rows = dict((await self.session.execute(rec_stmt)).all())

        results = []
        for row in shipment_rows:
            carrier_code = row.carrier_code
            tot = row.total_shipments
            on_time = row.on_time_count
            ex_row = exc_detail_rows.get(carrier_code)
            exc_count = ex_row.exceptions_count if ex_row else 0
            avg_rec = float(rec_rows.get(carrier_code, 2.5))
            actual_avg_rec = round(float(ex_row.actual_avg_rec_hours), 2) if (ex_row and ex_row.actual_avg_rec_hours is not None) else None
            avg_var = round(float(ex_row.avg_variance_hours), 2) if (ex_row and ex_row.avg_variance_hours is not None) else None

            results.append({
                "carrier_code": carrier_code,
                "carrier_name": row.carrier_name,
                "total_shipments": tot,
                "delivered_count": row.delivered_count,
                "on_time_count": on_time,
                "exceptions_count": exc_count,
                "resolved_early_count": ex_row.resolved_early_count if ex_row else 0,
                "resolved_on_time_count": ex_row.resolved_on_time_count if ex_row else 0,
                "exceeded_estimate_count": ex_row.exceeded_estimate_count if ex_row else 0,
                "sla_breach_count": ex_row.sla_breach_count if ex_row else 0,
                "actual_avg_recovery_hours": actual_avg_rec,
                "avg_variance_hours": avg_var,
                "top_exception_type": top_types.get(carrier_code),
                "avg_recovery_hours": round(actual_avg_rec if actual_avg_rec is not None else avg_rec, 1),
            })

        return results

    async def get_root_cause_distribution_data(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
    ) -> List[Dict[str, Any]]:
        """Calculates distribution of disruptions by exception type with associated financial damage."""
        stmt = (
            select(
                ShipmentException.exception_type,
                func.count(distinct(ShipmentException.id)).label("count"),
                func.coalesce(func.sum(ImpactAssessment.financial_impact), 0.0).label("total_loss"),
            )
            .outerjoin(ImpactAssessment, ShipmentException.id == ImpactAssessment.exception_id)
        )
        if start_date is not None:
            stmt = stmt.where(ShipmentException.created_at >= start_date)
        if end_date is not None:
            stmt = stmt.where(ShipmentException.created_at < end_date)
        stmt = stmt.group_by(ShipmentException.exception_type).order_by(func.count(distinct(ShipmentException.id)).desc())
        rows = (await self.session.execute(stmt)).all()
        return [
            {
                "exception_type": r.exception_type,
                "count": r.count,
                "total_loss": round(float(r.total_loss), 2),
            }
            for r in rows
        ]

    async def get_sla_compliance_data(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        """Calculates resolution SLA adherence metrics and duration averages."""
        stmt = select(
            func.count(ShipmentException.id).label("total_exceptions"),
            func.count(case((ShipmentException.is_sla_breached == True, 1), else_=None)).label("breached_count"),  # noqa: E712
            func.count(
                case(
                    (
                        ShipmentException.status.in_([ExceptionStatus.RESOLVED.value, "CLOSED"])
                        & (ShipmentException.is_sla_breached == False),  # noqa: E712
                        1,
                    ),
                    else_=None,
                )
            ).label("resolved_within_sla"),
            func.count(
                case(
                    (
                        (ShipmentException.severity == ExceptionSeverity.CRITICAL.value)
                        & (ShipmentException.is_sla_breached == False),  # noqa: E712
                        1,
                    ),
                    else_=None,
                )
            ).label("critical_adherent"),
            func.count(case((ShipmentException.severity == ExceptionSeverity.CRITICAL.value, 1), else_=None)).label("critical_total"),
            func.coalesce(
                func.avg(
                    case(
                        (
                            ShipmentException.resolved_at.is_not(None),
                            func.extract("epoch", ShipmentException.resolved_at - ShipmentException.created_at) / 3600.0,
                        ),
                        else_=None,
                    )
                ),
                0.0,
            ).label("avg_resolution_hours"),
        )
        if start_date is not None:
            stmt = stmt.where(ShipmentException.created_at >= start_date)
        if end_date is not None:
            stmt = stmt.where(ShipmentException.created_at < end_date)
        row = (await self.session.execute(stmt)).one()
        return {
            "total_exceptions": row.total_exceptions,
            "breached_count": row.breached_count,
            "resolved_within_sla": row.resolved_within_sla,
            "critical_adherent": row.critical_adherent,
            "critical_total": row.critical_total,
            "avg_resolution_hours": round(max(0.0, float(row.avg_resolution_hours or 0.0)), 1),
        }

    async def get_financial_exposure_data(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        """Calculates financial exposure metrics from all impact assessments."""
        stmt = select(
            func.count(ImpactAssessment.id).label("assessments_count"),
            func.coalesce(func.sum(ImpactAssessment.financial_impact), 0.0).label("total_exposure"),
            func.coalesce(func.sum(ImpactAssessment.delay_cost), 0.0).label("total_delay"),
            func.coalesce(func.sum(ImpactAssessment.cargo_damage_cost), 0.0).label("total_cargo"),
            func.coalesce(func.sum(ImpactAssessment.contractual_penalty_cost), 0.0).label("total_contract"),
            func.coalesce(
                func.sum(case((ImpactAssessment.is_auto_escalated == True, ImpactAssessment.financial_impact), else_=0.0)),  # noqa: E712
                0.0,
            ).label("auto_escalated_exposure"),
        )
        if start_date is not None:
            stmt = stmt.where(ImpactAssessment.created_at >= start_date)
        if end_date is not None:
            stmt = stmt.where(ImpactAssessment.created_at < end_date)
        row = (await self.session.execute(stmt)).one()
        return {
            "assessments_count": row.assessments_count,
            "total_exposure_usd": round(float(row.total_exposure), 2),
            "delay_costs_usd": round(float(row.total_delay), 2),
            "cargo_damage_usd": round(float(row.total_cargo), 2),
            "contractual_penalties_usd": round(float(row.total_contract), 2),
            "auto_escalated_exposure_usd": round(float(row.auto_escalated_exposure), 2),
        }

    async def get_exceptions_for_export(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
    ) -> List[Tuple[ShipmentException, Shipment]]:
        """Fetches exception records joined with shipments for CSV reporting."""
        stmt = (
            select(ShipmentException, Shipment)
            .join(Shipment, ShipmentException.shipment_id == Shipment.id)
        )
        if start_date is not None:
            stmt = stmt.where(ShipmentException.created_at >= start_date)
        if end_date is not None:
            stmt = stmt.where(ShipmentException.created_at < end_date)
        stmt = stmt.order_by(ShipmentException.created_at.desc())
        result = await self.session.execute(stmt)
        return list(result.all())
