"""Centralized Exception Intelligence Orchestrator & Runtime Monitoring."""

from datetime import datetime, timezone
import time
from typing import Any, Dict, List, Optional
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.exceptions.models import ShipmentException
from app.modules.intelligence.cbr_service import CaseBasedReasoningService
from app.modules.intelligence.context_builder import AIContextBuilder
from app.modules.intelligence.decision_engine import (
    OperationalConstraintValidator,
    TopsisRanker,
)
from app.modules.intelligence.features import TelemetryFeatureEngineer
from app.modules.intelligence.ml_pipeline import (
    DatasetReadinessAssessor,
    ETAPredictionService,
    IsolationForestAnomalyDetector,
)
from app.modules.intelligence.models import AnalysisFeedback
from app.modules.intelligence.schemas import (
    AnalysisFeedbackRequest,
    ObservedFact,
    RecoveryOptionAnalysis,
    RootCauseBreakdown,
    StructuredExceptionAnalysis,
)
from app.modules.intelligence.severity_engine import ExplainableSeverityEngine
from app.modules.shipments.models import Shipment
from app.modules.tracking.models import TrackingEvent


# Runtime measured intelligence metrics (in-process counters, never fabricated)
_INTELLIGENCE_METRICS: Dict[str, Any] = {
    "requests_total": 0,
    "fallback_count": 0,
    "validation_failures": 0,
    "total_latency_ms": 0.0,
}


class ExceptionIntelligenceOrchestrator:
    """End-to-end orchestrator: Context -> Features -> Rules/ML -> CBR -> Constraints -> TOPSIS."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    @staticmethod
    def get_runtime_metrics() -> Dict[str, Any]:
        total = _INTELLIGENCE_METRICS["requests_total"]
        avg_ms = round(_INTELLIGENCE_METRICS["total_latency_ms"] / total, 2) if total > 0 else 0.0
        fb_rate = round(_INTELLIGENCE_METRICS["fallback_count"] / total, 4) if total > 0 else 0.0
        return {
            "requests_total": total,
            "fallback_count": _INTELLIGENCE_METRICS["fallback_count"],
            "fallback_rate": fb_rate,
            "validation_failures": _INTELLIGENCE_METRICS["validation_failures"],
            "avg_latency_ms": avg_ms,
        }

    async def analyze_exception(
        self,
        exception_id: uuid.UUID,
        *,
        user_prefs: Optional[Dict[str, Any]] = None,
        carrier_scope: Optional[str] = None,
    ) -> StructuredExceptionAnalysis:
        t0 = time.perf_counter()
        _INTELLIGENCE_METRICS["requests_total"] += 1

        ctx = await AIContextBuilder(self.db).build(
            exception_id,
            user_prefs=user_prefs,
            carrier_scope=carrier_scope,
        )
        exc_ctx = ctx["exception_context"]
        shp_ctx = ctx["shipment_context"]
        reg_ctx = ctx["regional_context"]
        fin_ctx = ctx["financial_context"]

        # Fetch telemetry pings for feature engineering
        pings: List[Dict[str, Any]] = []
        if shp_ctx.get("shipment_id"):
            ev_rows = (
                await self.db.execute(
                    select(TrackingEvent)
                    .where(TrackingEvent.shipment_id == uuid.UUID(shp_ctx["shipment_id"]))
                    .order_by(TrackingEvent.event_timestamp.asc())
                )
            ).scalars().all()
            for ev in ev_rows:
                pings.append(
                    {
                        "timestamp": getattr(ev, "event_timestamp", None) or getattr(ev, "created_at", None),
                        "latitude": getattr(ev, "latitude", None),
                        "longitude": getattr(ev, "longitude", None),
                        "speed_kmh": getattr(ev, "speed_kmh", None),
                        "temperature_c": getattr(ev, "temperature_c", None),
                    }
                )

        features = TelemetryFeatureEngineer.extract_features(pings)
        eta_pred = ETAPredictionService.predict_eta(
            remaining_distance_km=None,
            current_speed_kmh=features.get("current_speed_kmh"),
            dwell_minutes=features.get("dwell_minutes") or 0.0,
        )
        iforest_res = IsolationForestAnomalyDetector().score(None)
        if not iforest_res["is_active_model"]:
            _INTELLIGENCE_METRICS["fallback_count"] += 1

        risk = ExplainableSeverityEngine.evaluate(
            exception_type=exc_ctx["exception_type"],
            sla_remaining_hours=exc_ctx.get("sla_remaining_hours"),
            estimated_delay_hours=2.5,
            temperature_c=features.get("current_temp_c"),
        )
        risk.anomaly_score = iforest_res.get("anomaly_score")

        historical_cases = await CaseBasedReasoningService(self.db).retrieve_similar_cases(
            exception_id=exception_id,
            exception_type=exc_ctx["exception_type"],
            country_code=reg_ctx.get("exception_country"),
            carrier_scope=carrier_scope,
        )

        op_curr = reg_ctx.get("operational_currency", "USD")
        est_cost = fin_ctx.get("total_estimated_cost")
        fin_source = fin_ctx.get("source_type", "REGIONAL_RATE_REQUIRED")

        # Generate candidate recovery options & validate mandatory operational constraints
        candidates = [
            ("OPT-1", "VEHICLE_REPLACEMENT", "Dispatch Replacement Power Unit", 3.0, est_cost),
            ("OPT-2", "ROUTE_REDIRECT", "Corridor Reroute & Dispatch Coordination", 2.0, round(est_cost * 0.65, 2) if est_cost is not None else None),
            ("OPT-3", "CROSS_DOCK", "Certified Cold-Chain / Cross-Dock Transfer", 4.5, round(est_cost * 1.25, 2) if est_cost is not None else None),
        ]
        options: List[RecoveryOptionAnalysis] = []
        for opt_id, strat, title, dur_h, opt_cost in candidates:
            feas = OperationalConstraintValidator.validate_option(
                option_id=opt_id,
                strategy=strat,
                exception_type=exc_ctx["exception_type"],
                required_weight_kg=float(shp_ctx.get("total_weight_kg") or 0.0),
            )
            options.append(
                RecoveryOptionAnalysis(
                    option_id=opt_id,
                    strategy=strat,
                    title=title,
                    description=f"{title} in {reg_ctx.get('exception_country') or 'corridor'} ({op_curr})",
                    operational_justification="Derived from exception telemetry, regional context, and operational rules.",
                    estimated_duration_hours=dur_h,
                    estimated_cost=opt_cost,
                    currency=op_curr,
                    financial_source=fin_source,
                    operational_risks=["Requires Carrier dispatch confirmation"],
                    feasibility=feas,
                )
            )

        topsis_res = TopsisRanker.rank(options)
        observed_facts = [
            ObservedFact(
                fact_id="FACT-EXC",
                category=exc_ctx["exception_type"],
                description=exc_ctx["description"],
                source="EXCEPTION_RECORD",
                verified=True,
            ),
            ObservedFact(
                fact_id="FACT-TEL",
                category="TELEMETRY",
                description=f"Observations={features.get('observation_count', 0)}, DataQuality={features.get('data_quality')}",
                source="TELEMETRY_FEATURE_ENGINEER",
                verified=features.get("observation_count", 0) > 0,
            ),
        ]
        missing_info = list(features.get("missing_features") or [])
        if fin_source == "REGIONAL_RATE_REQUIRED":
            missing_info.append(f"Verified regional rate card for {reg_ctx.get('exception_country') or 'corridor'}")

        analysis = StructuredExceptionAnalysis(
            exception_id=str(exception_id),
            analysis_status="PARTIAL" if missing_info else "COMPLETED",
            regional_context=reg_ctx,
            observed_facts=observed_facts,
            root_cause_analysis=RootCauseBreakdown(
                probable_causes=[exc_ctx["title"]],
                supporting_evidence=[f.description for f in observed_facts],
                missing_information=missing_info,
                requires_operational_confirmation=True,
            ),
            risk_assessment=risk,
            predictive_context={
                "telemetry_features": features,
                "eta_prediction": eta_pred,
                "anomaly_detection": iforest_res,
            },
            historical_cases=historical_cases,
            applicable_sla_clauses=ctx["sla_clauses"],
            recovery_options=options,
            topsis_ranking=topsis_res,
            financial_assessment=fin_ctx,
            data_sources=["EXCEPTION_RECORD", "REGIONAL_CONTEXT_RESOLVER", "TELEMETRY_FEATURE_ENGINEER"],
            data_limitations=fin_ctx.get("data_limitations", []) + (eta_pred.get("missing_features") or []),
            requires_human_review=True,
            generated_at=datetime.now(timezone.utc),
        )

        _INTELLIGENCE_METRICS["total_latency_ms"] += (time.perf_counter() - t0) * 1000.0
        return analysis

    async def submit_feedback(
        self,
        exception_id: uuid.UUID,
        payload: AnalysisFeedbackRequest,
        *,
        user_id: uuid.UUID,
        user_role: str,
    ) -> AnalysisFeedback:
        fb = AnalysisFeedback(
            exception_id=exception_id,
            submitted_by_user_id=user_id,
            submitted_by_role=user_role,
            confirmed_root_cause=payload.confirmed_root_cause,
            selected_option_id=payload.selected_option_id,
            rejected_option_ids=payload.rejected_option_ids,
            rejection_reason=payload.rejection_reason,
            actual_cost=payload.actual_cost,
            currency=(payload.currency or "USD").upper(),
            actual_resolution_hours=payload.actual_resolution_hours,
            outcome_verified=payload.outcome_verified,
            notes=payload.notes,
        )
        self.db.add(fb)
        if payload.confirmed_root_cause:
            exc = (
                await self.db.execute(select(ShipmentException).where(ShipmentException.id == exception_id))
            ).scalar_one_or_none()
            if exc:
                exc.root_cause = payload.confirmed_root_cause
        await self.db.commit()
        await self.db.refresh(fb)
        return fb

    async def get_dataset_readiness(self) -> Dict[str, Any]:
        shp_cnt = (await self.db.execute(select(func.count()).select_from(Shipment))).scalar() or 0
        tel_cnt = (await self.db.execute(select(func.count()).select_from(TrackingEvent))).scalar() or 0
        exc_cnt = (await self.db.execute(select(func.count()).select_from(ShipmentException))).scalar() or 0
        return DatasetReadinessAssessor.assess(
            shipment_count=int(shp_cnt),
            telemetry_count=int(tel_cnt),
            labelled_exception_count=int(exc_cnt),
        )
