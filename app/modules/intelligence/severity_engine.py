"""Explainable Severity & Risk Scoring Engine with Mandatory Safety/Regulatory Overrides."""

from typing import Any, Dict, List, Optional
from app.modules.intelligence.schemas import RiskAssessmentSummary


class ExplainableSeverityEngine:
    """Deterministic, auditable severity scoring with safety & regulatory override guarantees."""

    DEFAULT_WEIGHTS: Dict[str, float] = {
        "cargo_safety": 0.25,
        "sla_breach_risk": 0.25,
        "delay_impact": 0.20,
        "financial_exposure": 0.15,
        "customer_regulatory": 0.15,
    }

    @classmethod
    def evaluate(
        cls,
        *,
        exception_type: str,
        cargo_category: Optional[str] = None,
        cargo_value_usd: float = 0.0,
        estimated_delay_hours: float = 0.0,
        sla_remaining_hours: Optional[float] = None,
        temperature_c: Optional[float] = None,
        temp_min_c: Optional[float] = None,
        temp_max_c: Optional[float] = None,
        human_safety_risk: bool = False,
        regulatory_violation: bool = False,
        custom_weights: Optional[Dict[str, float]] = None,
    ) -> RiskAssessmentSummary:
        exc_upper = (exception_type or "").upper()
        cargo_upper = (cargo_category or "").upper()
        factors: List[str] = []
        safety_risks: List[str] = []
        sla_risks: List[str] = []
        financial_risks: List[str] = []

        # Mandatory safety / regulatory override conditions (never downgraded by low financial exposure)
        safety_override = False
        if human_safety_risk:
            safety_override = True
            safety_risks.append("Human safety hazard flagged; mandatory CRITICAL severity override applied.")
        if regulatory_violation:
            safety_override = True
            safety_risks.append("Regulatory compliance violation detected; mandatory CRITICAL override.")
        if "HAZARD" in cargo_upper and exc_upper in {"VEHICLE_BREAKDOWN", "ROUTE_DEVIATION", "CARGO_DAMAGE"}:
            safety_override = True
            safety_risks.append("Hazardous cargo disruption requires immediate CRITICAL safety containment.")
        if exc_upper == "TEMPERATURE_EXCURSION" and temperature_c is not None:
            if (temp_max_c is not None and temperature_c > temp_max_c + 2.0) or (
                temp_min_c is not None and temperature_c < temp_min_c - 2.0
            ):
                safety_override = True
                safety_risks.append(
                    f"Severe thermal excursion ({temperature_c:.1f}C outside [{temp_min_c}, {temp_max_c}]C) threatens cargo integrity."
                )

        # Deterministic component scores (0.0 to 1.0)
        cargo_score = 0.9 if ("PHARMA" in cargo_upper or "COLD" in cargo_upper or "HAZARD" in cargo_upper) else 0.4
        sla_score = 0.2
        if sla_remaining_hours is not None:
            if sla_remaining_hours <= 0:
                sla_score = 1.0
                sla_risks.append("SLA window already breached.")
            elif sla_remaining_hours <= estimated_delay_hours:
                sla_score = 0.85
                sla_risks.append(
                    f"Estimated delay ({estimated_delay_hours:.1f}h) exceeds remaining SLA window ({sla_remaining_hours:.1f}h)."
                )
            elif sla_remaining_hours <= 4.0:
                sla_score = 0.65
                sla_risks.append(f"Tight SLA buffer ({sla_remaining_hours:.1f}h remaining).")

        delay_score = min(1.0, max(0.0, estimated_delay_hours / 12.0))
        fin_score = min(1.0, max(0.0, cargo_value_usd / 100000.0))
        if cargo_value_usd >= 50000:
            financial_risks.append(f"High declared cargo exposure ({cargo_value_usd:,.2f} reference value).")
        reg_score = 1.0 if (regulatory_violation or "PHARMA" in cargo_upper) else 0.3

        weights = custom_weights or cls.DEFAULT_WEIGHTS
        weighted = (
            weights.get("cargo_safety", 0.25) * cargo_score
            + weights.get("sla_breach_risk", 0.25) * sla_score
            + weights.get("delay_impact", 0.20) * delay_score
            + weights.get("financial_exposure", 0.15) * fin_score
            + weights.get("customer_regulatory", 0.15) * reg_score
        )

        if safety_override or weighted >= 0.78:
            severity = "CRITICAL"
        elif weighted >= 0.56:
            severity = "HIGH"
        elif weighted >= 0.34:
            severity = "MEDIUM"
        else:
            severity = "LOW"

        factors.append(f"Weighted severity index={weighted:.2f} (cargo={cargo_score:.2f}, sla={sla_score:.2f}, delay={delay_score:.2f})")
        return RiskAssessmentSummary(
            severity=severity,
            delay_probability=round(min(0.99, max(0.05, sla_score * 0.7 + delay_score * 0.3)), 3),
            probability_source="RULE_BASED_DETERMINISTIC",
            predicted_delay_minutes=round(estimated_delay_hours * 60.0, 1) if estimated_delay_hours > 0 else None,
            safety_risks=safety_risks,
            sla_risks=sla_risks,
            financial_risks=financial_risks,
            contributing_factors=factors,
            safety_override_applied=safety_override,
        )
