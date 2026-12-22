"""Analytics, Reporting & Trend Engine Service.

Computes carrier scorecards, root cause Pareto rankings, SLA compliance percentages,
financial exposure metrics, and generates operational CSV exports.
"""

import csv
import io
from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.modules.analytics.repository import AnalyticsRepository, resolve_period_range
from app.modules.analytics.schemas import (
    CarrierPerformanceMetric,
    CarrierPerformanceResponse,
    FinancialExposureSummary,
    RootCauseDistributionResponse,
    RootCauseItem,
    SLAComplianceMetric,
)

logger = get_logger("control_tower.analytics.service")


class AnalyticsService:
    """Core domain service for calculating KPIs and analytics trends."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = AnalyticsRepository(session)

    async def get_carrier_performance(
        self,
        period: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> CarrierPerformanceResponse:
        """Calculates multi-dimensional performance scorecards for active carriers."""
        sdt, edt = resolve_period_range(period, start_date=start_date, end_date=end_date)
        raw_data = await self.repository.get_carrier_scorecard_data(start_date=sdt, end_date=edt)
        metrics: List[CarrierPerformanceMetric] = []

        for item in raw_data:
            total_shipments = max(1, item["total_shipments"])
            exc_count = item["exceptions_count"]
            on_time_count = item["on_time_count"]
            avg_rec_hours = item["avg_recovery_hours"]

            # Exception rate %
            exc_rate = min(100.0, round((exc_count / total_shipments) * 100.0, 1))

            # On-time delivery % — strictly computed from delivered shipments
            delivered_count = item.get("delivered_count")
            if delivered_count is not None:
                if delivered_count > 0:
                    on_time_pct: Optional[float] = round((on_time_count / delivered_count) * 100.0, 1)
                else:
                    on_time_pct = None
            elif item["total_shipments"] > 0 and on_time_count > 0:
                on_time_pct = round((on_time_count / total_shipments) * 100.0, 1)
            else:
                on_time_pct = None

            # Turnaround score: 20 points (fast <= 2h = 20, 4h = 15, >= 8h = 5)
            turnaround_score = max(5.0, min(20.0, 25.0 - (avg_rec_hours * 2.5)))

            # Composite Score (0 - 100)
            # 50% on-time delivery + 30% low disruption frequency + 20% recovery agility
            if on_time_pct is not None:
                score = (on_time_pct * 0.50) + ((100.0 - exc_rate) * 0.30) + turnaround_score
            else:
                score = ((100.0 - exc_rate) * 0.60) + (turnaround_score * 2.0)
            score = max(0.0, min(100.0, round(score, 1)))

            # Letter grade
            if score >= 90.0:
                grade = "A"
            elif score >= 80.0:
                grade = "B"
            elif score >= 65.0:
                grade = "C"
            else:
                grade = "D"

            early_cnt = int(item.get("resolved_early_count") or 0)
            on_time_res_cnt = int(item.get("resolved_on_time_count") or 0)
            exceeded_cnt = int(item.get("exceeded_estimate_count") or 0)
            breach_cnt = int(item.get("sla_breach_count") or 0)
            actual_avg_rec = item.get("actual_avg_recovery_hours")
            avg_var = item.get("avg_variance_hours")
            sla_comp_pct = (
                round(((exc_count - breach_cnt) / exc_count) * 100.0, 1)
                if exc_count > 0
                else None
            )

            improvement_areas: List[str] = []
            if breach_cnt > 0:
                improvement_areas.append(f"Reduce SLA breaches ({breach_cnt} of {exc_count} exceptions breached SLA deadline)")
            if exceeded_cnt > 0:
                improvement_areas.append(f"Improve resolution speed ({exceeded_cnt} exceeded estimated resolve time)")
            if avg_var is not None and avg_var > 0.5:
                improvement_areas.append(f"Average turnaround overrun (+{avg_var:.1f}h vs estimate)")
            if item.get("top_exception_type"):
                improvement_areas.append(f"Recurring incident focus: {item['top_exception_type']}")
            if not improvement_areas and exc_count == 0:
                improvement_areas.append("No recorded exceptions; maintain current SLA adherence.")

            metrics.append(
                CarrierPerformanceMetric(
                    carrier_code=item["carrier_code"],
                    carrier_name=item["carrier_name"],
                    total_shipments=item["total_shipments"],
                    exceptions_count=exc_count,
                    exception_rate_pct=exc_rate,
                    on_time_delivery_pct=on_time_pct,
                    avg_recovery_hours=avg_rec_hours,
                    actual_avg_recovery_hours=actual_avg_rec,
                    avg_variance_hours=avg_var,
                    resolved_early_count=early_cnt,
                    resolved_on_time_count=on_time_res_cnt,
                    exceeded_estimate_count=exceeded_cnt,
                    sla_breach_count=breach_cnt,
                    sla_compliance_pct=sla_comp_pct,
                    improvement_areas=improvement_areas,
                    performance_score=score,
                    rating_grade=grade,
                )
            )

        # Sort by performance score descending
        metrics.sort(key=lambda m: m.performance_score, reverse=True)
        return CarrierPerformanceResponse(
            carriers=metrics,
            total_carriers=len(metrics),
        )

    async def get_root_cause_distribution(
        self,
        period: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> RootCauseDistributionResponse:
        """Calculates Pareto distribution across logged exception types."""
        sdt, edt = resolve_period_range(period, start_date=start_date, end_date=end_date)
        raw_items = await self.repository.get_root_cause_distribution_data(start_date=sdt, end_date=edt)
        total_exc = sum(r["count"] for r in raw_items)

        items: List[RootCauseItem] = []
        for r in raw_items:
            pct = round((r["count"] / total_exc) * 100.0, 1) if total_exc > 0 else 0.0
            items.append(
                RootCauseItem(
                    exception_type=r["exception_type"],
                    count=r["count"],
                    percentage=pct,
                    total_financial_loss_usd=r["total_loss"],
                )
            )

        most_frequent = items[0].exception_type if items else "NONE"
        return RootCauseDistributionResponse(
            items=items,
            total_exceptions=total_exc,
            most_frequent_type=most_frequent,
        )

    async def get_sla_compliance(
        self,
        period: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> SLAComplianceMetric:
        """Calculates overall operational SLA compliance and breach statistics."""
        sdt, edt = resolve_period_range(period, start_date=start_date, end_date=end_date)
        data = await self.repository.get_sla_compliance_data(start_date=sdt, end_date=edt)
        tot = data["total_exceptions"]
        breached = data["breached_count"]
        resolved_within = data["resolved_within_sla"]
        crit_adh = data["critical_adherent"]
        crit_tot = data["critical_total"]

        compliance_rate = (
            round(((tot - breached) / tot) * 100.0, 1) if tot > 0 else 0.0
        )
        crit_compliance_rate = (
            round((crit_adh / crit_tot) * 100.0, 1) if crit_tot > 0 else 0.0
        )

        return SLAComplianceMetric(
            total_exceptions=tot,
            resolved_within_sla=resolved_within,
            breached_sla=breached,
            compliance_rate_pct=compliance_rate,
            avg_resolution_hours=data.get("avg_resolution_hours", 0.0),
            critical_compliance_rate_pct=crit_compliance_rate,
        )

    async def get_financial_exposure(
        self,
        period: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        currency: str = "USD",
    ) -> FinancialExposureSummary:
        """Retrieves financial damage aggregation across impact assessments in target regional currency."""
        from sqlalchemy import select as _sa_select
        from app.modules.finance.models import ExchangeRateRecord

        sdt, edt = resolve_period_range(period, start_date=start_date, end_date=end_date)
        data = await self.repository.get_financial_exposure_data(start_date=sdt, end_date=edt)
        curr = (currency or "INR").strip().upper()
        fx_mult = 1.0
        if curr != "USD":
            try:
                fx_row = (
                    await self.repository.session.execute(
                        _sa_select(ExchangeRateRecord).where(
                            ExchangeRateRecord.currency_code == curr,
                            ExchangeRateRecord.is_active.is_(True),
                        )
                    )
                ).scalars().first()
                if fx_row and fx_row.rate_per_usd:
                    fx_mult = float(fx_row.rate_per_usd)
                elif curr == "INR":
                    fx_mult = 84.50
            except Exception:
                if curr == "INR":
                    fx_mult = 84.50

        if fx_mult != 1.0:
            for k in (
                "total_exposure_usd",
                "delay_costs_usd",
                "cargo_damage_usd",
                "contractual_penalties_usd",
                "auto_escalated_exposure_usd",
            ):
                if k in data and data[k] is not None:
                    data[k] = round(float(data[k]) * fx_mult, 2)
        data["currency"] = curr
        return FinancialExposureSummary(**data)

    async def get_pilot_business_value(
        self,
        minutes_saved_per_exception: float = 15.0,
        regional_labor_cost_per_hour: Optional[float] = None,
        currency: str = "USD",
    ):
        """UC-01: Recovered Hours = Exceptions * Minutes Saved / 60; configurable labor rate."""
        from decimal import Decimal, ROUND_HALF_UP
        from app.modules.analytics.schemas import PilotBusinessValueMetric

        sla_data = await self.repository.get_sla_compliance_data()
        exc_count = int(sla_data.get("total_exceptions", 0) or 0)
        mins = max(0.0, float(minutes_saved_per_exception))
        recovered_hrs = float(
            (Decimal(str(exc_count)) * Decimal(str(mins)) / Decimal("60")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
        )
        curr = (currency or "USD").upper()
        prod_val = None
        is_verified = False
        if regional_labor_cost_per_hour is not None and regional_labor_cost_per_hour >= 0:
            prod_val = float(
                (Decimal(str(recovered_hrs)) * Decimal(str(regional_labor_cost_per_hour))).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )
            )
            is_verified = True
            note = f"Calculated using configured regional labor rate ({regional_labor_cost_per_hour} {curr}/hr) and {mins} min saved/exception."
        else:
            note = "Regional labor rate not configured; supply regional_labor_cost_per_hour to compute productivity value."

        return PilotBusinessValueMetric(
            exceptions_count=exc_count,
            minutes_saved_per_exception=mins,
            recovered_hours=recovered_hrs,
            regional_labor_cost_per_hour=regional_labor_cost_per_hour,
            currency=curr,
            productivity_value=prod_val,
            is_verified=is_verified,
            assumption_note=note,
        )

    async def generate_exceptions_csv(
        self,
        period: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> str:
        """Compiles a CSV formatted report of operational disruptions and shipments."""
        sdt, edt = resolve_period_range(period, start_date=start_date, end_date=end_date)
        records = await self.repository.get_exceptions_for_export(start_date=sdt, end_date=edt)
        output = io.StringIO()
        writer = csv.writer(output)

        # Header row
        writer.writerow([
            "Exception_ID",
            "Shipment_Ref",
            "Order_Number",
            "Carrier_Code",
            "Carrier_Name",
            "Transport_Mode",
            "Origin_City",
            "Destination_City",
            "Exception_Type",
            "Severity",
            "Status",
            "SLA_Breached",
            "SLA_Deadline",
            "Created_At",
            "Resolved_At",
        ])

        from app.core.file_security import sanitize_csv_cell

        for exc, ship in records:
            writer.writerow([
                sanitize_csv_cell(str(exc.id)),
                sanitize_csv_cell(ship.external_reference),
                sanitize_csv_cell(ship.order_number),
                sanitize_csv_cell(ship.carrier_code),
                sanitize_csv_cell(ship.carrier_name),
                sanitize_csv_cell(ship.transport_mode),
                sanitize_csv_cell(ship.origin_city),
                sanitize_csv_cell(ship.destination_city),
                sanitize_csv_cell(exc.exception_type),
                sanitize_csv_cell(exc.severity),
                sanitize_csv_cell(exc.status),
                "YES" if exc.is_sla_breached else "NO",
                exc.sla_breach_at.isoformat() if exc.sla_breach_at else "",
                exc.created_at.isoformat() if exc.created_at else "",
                exc.resolved_at.isoformat() if exc.resolved_at else "",
            ])

        return output.getvalue()
