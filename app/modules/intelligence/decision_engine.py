"""Operational Constraint Validator, TOPSIS MCDA Ranker, and Resource Assignment Optimizer."""

from typing import Any, Dict, List, Optional
import numpy as np
from scipy.optimize import linear_sum_assignment

from app.modules.intelligence.schemas import (
    ConstraintValidationResult,
    RecoveryOptionAnalysis,
    TopsisCriterion,
    TopsisRankedOption,
    TopsisResult,
)


class OperationalConstraintValidator:
    """Validates mandatory safety, regulatory, cargo, and fleet constraints before ranking."""

    @staticmethod
    def validate_option(
        *,
        option_id: str,
        strategy: str,
        exception_type: str,
        cargo_category: Optional[str] = None,
        requires_cold_chain: bool = False,
        required_weight_kg: float = 0.0,
        available_vehicles: Optional[List[Dict[str, Any]]] = None,
        available_drivers: Optional[List[Dict[str, Any]]] = None,
        quality_cleared: bool = False,
    ) -> ConstraintValidationResult:
        satisfied: List[str] = []
        violated: List[str] = []
        confirmations: List[str] = []

        strat_upper = (strategy or "").upper()
        exc_upper = (exception_type or "").upper()
        cargo_upper = (cargo_category or "").upper()
        is_cold = requires_cold_chain or "COLD" in cargo_upper or "PHARMA" in cargo_upper or exc_upper == "TEMPERATURE_EXCURSION"

        # 1. Cold-chain & temperature constraint
        if is_cold and strat_upper in {"STANDARD_TRUCK_SWAP", "AMBIENT_WAREHOUSE_HOLD"}:
            violated.append("Cold-chain cargo cannot use non-refrigerated vehicle or ambient storage.")
        elif is_cold:
            satisfied.append("Cold-chain compatibility requirement preserved.")
            if exc_upper == "TEMPERATURE_EXCURSION" and not quality_cleared:
                confirmations.append("UC-03 Quality Clearance required before cargo release/closure.")

        # 2. Fleet capacity & driver availability when resource replacement is selected
        if strat_upper in {"VEHICLE_REPLACEMENT", "CROSS_DOCK", "REROUTE", "ROUTE_REDIRECT"}:
            if available_vehicles is not None:
                eligible_v = [
                    v for v in available_vehicles
                    if str(v.get("status", "")).upper() in {"AVAILABLE", "ACTIVE", "IDLE"}
                    and float(v.get("capacity_kg", required_weight_kg or 0) or 0) >= required_weight_kg
                ]
                if not eligible_v and strat_upper == "VEHICLE_REPLACEMENT":
                    violated.append("No active replacement vehicle with sufficient cargo capacity.")
                elif eligible_v:
                    satisfied.append(f"{len(eligible_v)} eligible vehicle(s) meet capacity constraint.")
            else:
                confirmations.append("Confirm active vehicle capacity and availability with Carrier.")

            if available_drivers is not None and strat_upper == "VEHICLE_REPLACEMENT":
                eligible_d = [
                    d for d in available_drivers
                    if str(d.get("status", "")).upper() in {"AVAILABLE", "ACTIVE", "IDLE"}
                ]
                if not eligible_d:
                    violated.append("No eligible active driver available for replacement dispatch.")
                else:
                    satisfied.append(f"{len(eligible_d)} active driver(s) available.")

        if violated:
            status = "INFEASIBLE"
        elif confirmations:
            status = "CONDITIONALLY_FEASIBLE"
        else:
            status = "FEASIBLE"

        return ConstraintValidationResult(
            option_id=option_id,
            status=status,
            satisfied_constraints=satisfied,
            violated_constraints=violated,
            required_confirmations=confirmations,
        )


class TopsisRanker:
    """Multi-Criteria Decision Analysis (TOPSIS) over feasible recovery options."""

    DEFAULT_CRITERIA: List[TopsisCriterion] = [
        TopsisCriterion(name="estimated_duration_hours", weight=0.30, criterion_type="cost"),
        TopsisCriterion(name="estimated_cost", weight=0.25, criterion_type="cost"),
        TopsisCriterion(name="sla_compliance_score", weight=0.20, criterion_type="benefit"),
        TopsisCriterion(name="operational_risk_score", weight=0.15, criterion_type="cost"),
        TopsisCriterion(name="resource_readiness_score", weight=0.10, criterion_type="benefit"),
    ]

    @classmethod
    def rank(
        cls,
        options: List[RecoveryOptionAnalysis],
        criteria: Optional[List[TopsisCriterion]] = None,
    ) -> TopsisResult:
        crits = criteria or cls.DEFAULT_CRITERIA
        total_w = sum(c.weight for c in crits)
        if abs(total_w - 1.0) > 1e-4:
            raise ValueError(f"TOPSIS criteria weights must sum to 1.0 (got {total_w:.4f}).")

        eligible = [o for o in options if o.feasibility.status != "INFEASIBLE"]
        weights_map = {c.name: c.weight for c in crits}
        if not eligible:
            return TopsisResult(
                weights_used=weights_map,
                ranked_options=[],
                sensitivity_notes="All candidate options failed mandatory operational constraints.",
            )

        if len(eligible) == 1:
            only = eligible[0]
            only.topsis_score = 1.0
            only.rank = 1
            return TopsisResult(
                weights_used=weights_map,
                ranked_options=[
                    TopsisRankedOption(
                        option_id=only.option_id,
                        relative_closeness_score=1.0,
                        rank=1,
                        explanation="Single feasible option remaining after constraint validation.",
                    )
                ],
            )

        missing_handled: List[str] = []
        matrix = np.zeros((len(eligible), len(crits)), dtype=float)

        for j, crit in enumerate(crits):
            col_vals: List[Optional[float]] = []
            for opt in eligible:
                if crit.name == "estimated_duration_hours":
                    col_vals.append(opt.estimated_duration_hours)
                elif crit.name == "estimated_cost":
                    col_vals.append(opt.estimated_cost)
                elif crit.name == "sla_compliance_score":
                    col_vals.append(1.0 if opt.feasibility.status == "FEASIBLE" else 0.7)
                elif crit.name == "operational_risk_score":
                    col_vals.append(float(max(1, len(opt.operational_risks))))
                elif crit.name == "resource_readiness_score":
                    col_vals.append(1.0 if "AVAILABLE" in opt.resource_availability_status else 0.5)
                else:
                    col_vals.append(None)

            valid = [v for v in col_vals if v is not None]
            if not valid:
                fill_val = 1.0
                missing_handled.append(f"{crit.name} (unavailable across options; neutral 1.0 applied)")
            else:
                fill_val = float(np.mean(valid))
                if len(valid) < len(col_vals):
                    missing_handled.append(f"{crit.name} (partial missing values imputed with option mean {fill_val:.2f})")

            for i, v in enumerate(col_vals):
                matrix[i, j] = float(v) if v is not None else fill_val

        # Vector normalization with zero-denominator guard
        norms = np.sqrt(np.sum(matrix ** 2, axis=0))
        norms = np.where(norms == 0.0, 1.0, norms)
        norm_matrix = matrix / norms

        weights_vec = np.array([c.weight for c in crits], dtype=float)
        weighted = norm_matrix * weights_vec

        ideal_best = np.zeros(len(crits), dtype=float)
        ideal_worst = np.zeros(len(crits), dtype=float)
        for j, crit in enumerate(crits):
            if crit.criterion_type == "benefit":
                ideal_best[j] = np.max(weighted[:, j])
                ideal_worst[j] = np.min(weighted[:, j])
            else:
                ideal_best[j] = np.min(weighted[:, j])
                ideal_worst[j] = np.max(weighted[:, j])

        d_best = np.sqrt(np.sum((weighted - ideal_best) ** 2, axis=1))
        d_worst = np.sqrt(np.sum((weighted - ideal_worst) ** 2, axis=1))
        denom = d_best + d_worst
        scores = np.where(denom == 0.0, 0.5, d_worst / np.where(denom == 0.0, 1.0, denom))

        order = np.argsort(-scores)
        ranked: List[TopsisRankedOption] = []
        for rank_idx, opt_idx in enumerate(order, start=1):
            opt = eligible[int(opt_idx)]
            s = round(float(scores[int(opt_idx)]), 4)
            opt.topsis_score = s
            opt.rank = rank_idx
            ranked.append(
                TopsisRankedOption(
                    option_id=opt.option_id,
                    relative_closeness_score=s,
                    rank=rank_idx,
                    explanation=f"Rank #{rank_idx} relative decision score {s:.4f} (human approval required).",
                )
            )

        return TopsisResult(
            weights_used=weights_map,
            ranked_options=ranked,
            missing_criteria_handled=missing_handled,
        )


class ResourceAssignmentOptimizer:
    """Constraint-aware vehicle/driver assignment optimizer (OR-Tools optional, SciPy fallback)."""

    @staticmethod
    def optimize_assignment(
        shipments_needing_recovery: List[Dict[str, Any]],
        available_vehicles: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        if not shipments_needing_recovery or not available_vehicles:
            return {
                "solver_engine": "scipy_linear_sum_assignment",
                "solver_status": "NO_RESOURCES_OR_DEMAND",
                "proposed_assignments": [],
                "unassigned_shipments": [s.get("shipment_id") for s in shipments_needing_recovery],
                "requires_human_approval": True,
            }

        n_shp = len(shipments_needing_recovery)
        n_veh = len(available_vehicles)
        BIG_M = 1e6
        cost_matrix = np.full((n_shp, n_veh), BIG_M, dtype=float)

        for i, shp in enumerate(shipments_needing_recovery):
            req_kg = float(shp.get("weight_kg", 0) or 0)
            req_cold = bool(shp.get("requires_cold_chain", False))
            for j, veh in enumerate(available_vehicles):
                cap_kg = float(veh.get("capacity_kg", 0) or 0)
                is_active = str(veh.get("status", "")).upper() in {"AVAILABLE", "ACTIVE", "IDLE"}
                veh_cold = bool(veh.get("is_refrigerated", True))
                if not is_active or cap_kg < req_kg or (req_cold and not veh_cold):
                    continue
                est_cost = float(veh.get("estimated_dispatch_cost", 100.0) or 100.0)
                cost_matrix[i, j] = est_cost

        row_ind, col_ind = linear_sum_assignment(cost_matrix)
        assignments: List[Dict[str, Any]] = []
        assigned_shipments = set()
        total_obj = 0.0

        for r, c in zip(row_ind, col_ind):
            if cost_matrix[r, c] >= BIG_M:
                continue
            shp = shipments_needing_recovery[r]
            veh = available_vehicles[c]
            assigned_shipments.add(shp.get("shipment_id"))
            total_obj += float(cost_matrix[r, c])
            assignments.append(
                {
                    "shipment_id": shp.get("shipment_id"),
                    "vehicle_id": veh.get("vehicle_id"),
                    "estimated_cost": float(cost_matrix[r, c]),
                }
            )

        unassigned = [
            s.get("shipment_id") for s in shipments_needing_recovery if s.get("shipment_id") not in assigned_shipments
        ]
        return {
            "solver_engine": "scipy_linear_sum_assignment",
            "solver_status": "OPTIMAL" if not unassigned else "PARTIAL_FEASIBLE",
            "objective_value": round(total_obj, 2),
            "proposed_assignments": assignments,
            "unassigned_shipments": unassigned,
            "requires_human_approval": True,
        }
