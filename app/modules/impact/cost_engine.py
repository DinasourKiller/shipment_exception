"""Deterministic regional cost estimation engine for TransitIQ.

Implements multi-currency, location-aware financial calculations using Decimal
arithmetic. Never fabricates local market prices when regional rate inputs
are unavailable — instead marks estimates with `REGIONAL_RATE_REQUIRED` and
`is_verified=False`.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional

from app.core.regional_context import ResolvedRegionalContext
from app.modules.finance.exchange_service import ISO_4217_DECIMALS


def _to_decimal(value: Any, default: Optional[Decimal] = None) -> Optional[Decimal]:
    if value is None:
        return default
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except Exception:
        return default


def _quantize_money(amount: Decimal, currency: str) -> Decimal:
    decimals = ISO_4217_DECIMALS.get((currency or "USD").upper(), 2)
    quantum = Decimal(10) ** -decimals
    return amount.quantize(quantum, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class CostLineItem:
    label: str
    amount: Optional[Decimal]
    currency: str
    source_type: str  # CONTRACTUAL_SLA_RATE | CONFIGURED_REGIONAL_RATE | ACTUAL_LOGGED_EXPENSE | HISTORICAL_REGIONAL_BASELINE | REGIONAL_RATE_REQUIRED
    is_verified: bool
    assumption_note: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "label": self.label,
            "amount": float(self.amount) if self.amount is not None else None,
            "currency": self.currency,
            "source_type": self.source_type,
            "is_verified": self.is_verified,
            "assumption_note": self.assumption_note,
        }


@dataclass
class RecoveryCostEstimate:
    currency: str
    total_estimated_cost: Optional[Decimal]
    source_type: str
    is_verified: bool
    breakdown: list[CostLineItem] = field(default_factory=list)
    data_limitations: list[str] = field(default_factory=list)
    compliance_checks: list[str] = field(default_factory=list)
    distance_km: Optional[float] = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "currency": self.currency,
            "total_estimated_cost": float(self.total_estimated_cost) if self.total_estimated_cost is not None else None,
            "source_type": self.source_type,
            "is_verified": self.is_verified,
            "distance_km": self.distance_km,
            "breakdown": [item.to_dict() for item in self.breakdown],
            "data_limitations": list(self.data_limitations),
            "compliance_checks": list(self.compliance_checks),
        }


class RegionalCostEstimationEngine:
    """Deterministic cost & financial-impact calculator for UC-01 through UC-06."""

    def calculate_fuel_cost(
        self,
        additional_distance_km: Any,
        fuel_efficiency_km_per_liter: Any,
        regional_fuel_price_per_liter: Any,
        currency: str,
        source_type: str = "CONFIGURED_REGIONAL_RATE",
    ) -> CostLineItem:
        """UC-04: Additional Fuel Cost = (Additional Distance / Efficiency) * Fuel Price."""
        dist = _to_decimal(additional_distance_km)
        eff = _to_decimal(fuel_efficiency_km_per_liter)
        price = _to_decimal(regional_fuel_price_per_liter)
        curr = (currency or "USD").upper()

        if dist is None or dist < 0 or eff is None or eff <= 0 or price is None or price < 0:
            return CostLineItem(
                label="Additional Fuel Cost",
                amount=None,
                currency=curr,
                source_type="REGIONAL_RATE_REQUIRED",
                is_verified=False,
                assumption_note="Requires valid distance (km), vehicle fuel efficiency (km/L), and regional fuel price per liter.",
            )

        liters = dist / eff
        cost = _quantize_money(liters * price, curr)
        return CostLineItem(
            label="Additional Fuel Cost",
            amount=cost,
            currency=curr,
            source_type=source_type,
            is_verified=source_type in {"CONTRACTUAL_SLA_RATE", "CONFIGURED_REGIONAL_RATE", "ACTUAL_LOGGED_EXPENSE"},
            assumption_note=f"{float(dist):.2f} km / {float(eff):.2f} km/L * {float(price):.2f} {curr}/L",
        )

    def calculate_labor_cost(
        self,
        hours: Any,
        hourly_rate: Any,
        currency: str,
        label: str = "Operational Labor Cost",
        source_type: str = "CONFIGURED_REGIONAL_RATE",
    ) -> CostLineItem:
        """UC-01 / UC-04: Labor Cost = Hours * Regional Labor Rate."""
        hrs = _to_decimal(hours)
        rate = _to_decimal(hourly_rate)
        curr = (currency or "USD").upper()

        if hrs is None or hrs < 0 or rate is None or rate < 0:
            return CostLineItem(
                label=label,
                amount=None,
                currency=curr,
                source_type="REGIONAL_RATE_REQUIRED",
                is_verified=False,
                assumption_note="Requires configured regional hourly labor rate and valid duration.",
            )

        cost = _quantize_money(hrs * rate, curr)
        return CostLineItem(
            label=label,
            amount=cost,
            currency=curr,
            source_type=source_type,
            is_verified=source_type in {"CONTRACTUAL_SLA_RATE", "CONFIGURED_REGIONAL_RATE", "ACTUAL_LOGGED_EXPENSE"},
            assumption_note=f"{float(hrs):.2f} hrs * {float(rate):.2f} {curr}/hr",
        )

    def calculate_net_avoided_loss(
        self,
        estimated_loss_without_recovery: Any,
        estimated_residual_loss: Any,
        recovery_cost: Any,
        currency: str,
    ) -> dict[str, Any]:
        """UC-02 / UC-03: Net Avoided Loss = Loss Without Recovery - Residual Loss - Recovery Cost."""
        curr = (currency or "USD").upper()
        loss_without = _to_decimal(estimated_loss_without_recovery, Decimal("0"))
        residual = _to_decimal(estimated_residual_loss, Decimal("0"))
        rec_cost = _to_decimal(recovery_cost, Decimal("0"))

        net = _quantize_money(loss_without - residual - rec_cost, curr)
        return {
            "currency": curr,
            "estimated_loss_without_recovery": float(_quantize_money(loss_without, curr)),
            "estimated_residual_loss": float(_quantize_money(residual, curr)),
            "recovery_cost": float(_quantize_money(rec_cost, curr)),
            "estimated_net_avoided_loss": float(net),
        }

    def calculate_actual_exception_cost(
        self,
        recovery_actions: list[Any],
        sla_penalty_amount: Any = Decimal("0"),
        cargo_loss_amount: Any = Decimal("0"),
        customer_compensation_amount: Any = Decimal("0"),
        currency: str = "USD",
    ) -> dict[str, Any]:
        """Sum actual incurred costs across ALL recovery actions (including FAILED attempts)."""
        curr = (currency or "USD").upper()
        successful_cost = Decimal("0")
        failed_cost = Decimal("0")

        for action in recovery_actions or []:
            raw_cost = getattr(action, "actual_cost_usd", None)
            if raw_cost is None and isinstance(action, dict):
                raw_cost = action.get("actual_cost") or action.get("actual_cost_usd")
            cost_val = _to_decimal(raw_cost, Decimal("0"))
            if cost_val <= 0:
                continue

            status = str(getattr(action, "status", None) or (action.get("status") if isinstance(action, dict) else "") or "").upper()
            if "FAIL" in status or "REJECT" in status:
                failed_cost += cost_val
            else:
                successful_cost += cost_val

        penalty = _to_decimal(sla_penalty_amount, Decimal("0"))
        cargo_loss = _to_decimal(cargo_loss_amount, Decimal("0"))
        cust_comp = _to_decimal(customer_compensation_amount, Decimal("0"))
        total_actual = successful_cost + failed_cost + penalty + cargo_loss + cust_comp

        return {
            "currency": curr,
            "successful_recovery_cost": float(_quantize_money(successful_cost, curr)),
            "failed_recovery_cost": float(_quantize_money(failed_cost, curr)),
            "actual_sla_penalty": float(_quantize_money(penalty, curr)),
            "actual_cargo_loss": float(_quantize_money(cargo_loss, curr)),
            "customer_compensation": float(_quantize_money(cust_comp, curr)),
            "total_actual_cost": float(_quantize_money(total_actual, curr)),
        }

    def estimate_recovery_cost(
        self,
        regional_context: ResolvedRegionalContext,
        contractual_recovery_rate: Any = None,
        configured_regional_rates: Optional[dict[str, Any]] = None,
        additional_distance_km: Any = None,
        estimated_hours: Any = None,
        is_temperature_sensitive: bool = False,
        strategy: Optional[str] = None,
        cargo_value: Any = None,
    ) -> RecoveryCostEstimate:
        """Estimate recovery cost following strict source priority without fabricating rates."""
        curr = regional_context.operational_currency
        rates = configured_regional_rates or {}
        breakdown: list[CostLineItem] = []
        limitations: list[str] = []
        compliance_checks: list[str] = []
        dist_float = float(_to_decimal(additional_distance_km)) if additional_distance_km is not None else None

        # Indian Regulatory & Statutory Compliance Checks (when operating in IN)
        country_u = (regional_context.exception_country or regional_context.current_shipment_country or "").upper()
        strat_u = (strategy or "").upper()
        if country_u == "IN":
            val_dec = _to_decimal(cargo_value, Decimal("0")) or Decimal("0")
            if val_dec >= Decimal("50000") or val_dec == Decimal("0"):
                if strat_u in {"VEHICLE_REPLACEMENT", "CROSS_DOCK"}:
                    compliance_checks.append(
                        "CGST Rule 138 (e-Way Bill): Part-B vehicle number update mandatory before onward dispatch after transshipment/vehicle swap."
                    )
                else:
                    compliance_checks.append(
                        "CGST Rule 138 (e-Way Bill): Verify e-Way Bill validity (200 km/day threshold) for diverted corridor."
                    )
            if is_temperature_sensitive:
                compliance_checks.append(
                    "FSSAI / Cold-Chain Compliance: Continuous 2.0°C–8.0°C digital temperature log & re-chill certificate required."
                )
            compliance_checks.append(
                "Motor Vehicles Act / CMVR: Ensure driver duty-hour limits and valid National Permit / FASTag balance."
            )

        # 1. Contractual SLA Rate (highest priority)
        contract_amt = _to_decimal(contractual_recovery_rate)
        if contract_amt is not None and contract_amt >= 0:
            contract_curr = regional_context.contractual_currency or curr
            q_amt = _quantize_money(contract_amt, contract_curr)
            breakdown.append(
                CostLineItem(
                    label="Contractual SLA Recovery Rate",
                    amount=q_amt,
                    currency=contract_curr,
                    source_type="CONTRACTUAL_SLA_RATE",
                    is_verified=True,
                    assumption_note="Derived from approved carrier SLA terms.",
                )
            )
            return RecoveryCostEstimate(
                currency=contract_curr,
                total_estimated_cost=q_amt,
                source_type="CONTRACTUAL_SLA_RATE",
                is_verified=True,
                breakdown=breakdown,
                data_limitations=limitations,
                compliance_checks=compliance_checks,
                distance_km=dist_float,
            )

        # 2. Configured Regional Rates (fuel, labor, tolls, refrigerated surcharge, towing/transfer)
        has_any_configured = False
        subtotal = Decimal("0")

        if additional_distance_km is not None:
            fuel_item = self.calculate_fuel_cost(
                additional_distance_km=additional_distance_km,
                fuel_efficiency_km_per_liter=rates.get("fuel_efficiency_km_per_liter"),
                regional_fuel_price_per_liter=rates.get("fuel_price_per_liter"),
                currency=curr,
            )
            breakdown.append(fuel_item)
            if fuel_item.amount is not None:
                subtotal += fuel_item.amount
                has_any_configured = True
            else:
                limitations.append(fuel_item.assumption_note or "Regional fuel rate unavailable.")

            toll_rate = _to_decimal(rates.get("toll_per_km"))
            dist_dec = _to_decimal(additional_distance_km)
            if toll_rate is not None and toll_rate > 0 and dist_dec is not None and dist_dec >= 0:
                toll_amt = _quantize_money(dist_dec * toll_rate, curr)
                breakdown.append(
                    CostLineItem(
                        label="Highway Tolls & Corridor Permits",
                        amount=toll_amt,
                        currency=curr,
                        source_type="CONFIGURED_REGIONAL_RATE",
                        is_verified=True,
                        assumption_note=f"{float(dist_dec):.2f} km * {float(toll_rate):.2f} {curr}/km",
                    )
                )
                subtotal += toll_amt
                has_any_configured = True

        if estimated_hours is not None:
            labor_item = self.calculate_labor_cost(
                hours=estimated_hours,
                hourly_rate=rates.get("labor_rate_per_hour"),
                currency=curr,
            )
            breakdown.append(labor_item)
            if labor_item.amount is not None:
                subtotal += labor_item.amount
                has_any_configured = True
            else:
                limitations.append(labor_item.assumption_note or "Regional labor rate unavailable.")

            if is_temperature_sensitive:
                reefer_rate = _to_decimal(rates.get("refrigerated_surcharge_per_hour"))
                hrs_dec = _to_decimal(estimated_hours)
                if reefer_rate is not None and reefer_rate > 0 and hrs_dec is not None and hrs_dec >= 0:
                    reefer_amt = _quantize_money(hrs_dec * reefer_rate, curr)
                    breakdown.append(
                        CostLineItem(
                            label="Reefer / Cold-Chain Stabilization Surcharge",
                            amount=reefer_amt,
                            currency=curr,
                            source_type="CONFIGURED_REGIONAL_RATE",
                            is_verified=True,
                            assumption_note=f"{float(hrs_dec):.2f} hrs * {float(reefer_rate):.2f} {curr}/hr",
                        )
                    )
                    subtotal += reefer_amt
                    has_any_configured = True

        base_dispatch = _to_decimal(rates.get("dispatch_or_towing_fee"))
        if base_dispatch is not None and base_dispatch >= 0:
            q_disp = _quantize_money(base_dispatch, curr)
            breakdown.append(
                CostLineItem(
                    label="Regional Dispatch / Transfer Fee",
                    amount=q_disp,
                    currency=curr,
                    source_type="CONFIGURED_REGIONAL_RATE",
                    is_verified=True,
                    assumption_note=f"Configured regional rate for {regional_context.exception_country or 'corridor'}.",
                )
            )
            subtotal += q_disp
            has_any_configured = True

        # Apply Indian GTA GST (5% RCM) when operating in India and subtotal > 0
        if has_any_configured and country_u == "IN" and subtotal > Decimal("0"):
            gst_rate = Decimal("0.05")
            gst_amt = _quantize_money(subtotal * gst_rate, curr)
            breakdown.append(
                CostLineItem(
                    label="GST on Freight / Recovery (5% GTA)",
                    amount=gst_amt,
                    currency=curr,
                    source_type="STATUTORY_TAX_RATE",
                    is_verified=True,
                    assumption_note="5% GST under Indian Goods Transport Agency (GTA) rules",
                )
            )
            subtotal += gst_amt

        if has_any_configured:
            return RecoveryCostEstimate(
                currency=curr,
                total_estimated_cost=_quantize_money(subtotal, curr),
                source_type="CONFIGURED_REGIONAL_RATE",
                is_verified=not bool(limitations),
                breakdown=breakdown,
                data_limitations=limitations,
                compliance_checks=compliance_checks,
                distance_km=dist_float,
            )

        # 3. No verified rate available -> explicitly flag REGIONAL_RATE_REQUIRED
        limitations.append(
            f"No verified contractual or regional rate card configured for {regional_context.exception_country or 'this corridor'} ({curr})."
        )
        return RecoveryCostEstimate(
            currency=curr,
            total_estimated_cost=None,
            source_type="REGIONAL_RATE_REQUIRED",
            is_verified=False,
            breakdown=breakdown,
            data_limitations=limitations,
            compliance_checks=compliance_checks,
            distance_km=dist_float,
        )
