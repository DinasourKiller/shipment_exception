# TransitIQ — Business Use Case & Regional Intelligence Audit Report

**Application:** TransitIQ — *Smarter Logistics. Greater Control.*
**Audit Basis:** Direct inspection of source code, SQLAlchemy models, Alembic migrations (`50d339c84685` → `a1b2c3d4e5f6`), REST/WebSocket endpoints, React UI, and automated test runs (`python -m pytest tests/unit/ -q` → **146 passed**; `npm --prefix frontend run build` → **built in 31.44s**).

---

## 1. Executive Summary

- **Overall Readiness Classification:** **Ready for Complete PoC / Controlled Pilot (Single-Currency USD Baseline)**; **Partially Ready for Multi-Region / Multi-Currency Enterprise Pilot**.
- **Core Operational Workflows (UC-01 through UC-06):** Lifecycle state machines, RBAC & cross-carrier isolation, exception deduplication, AI diagnostics with deterministic fallback, recovery plan/action history preservation, SLA RAG extraction, and Carrier-only operational resolution are **implemented and verified** at the unit/API level.
- **Key Cross-Cutting Gaps:**
  1. **Multi-Currency & Hardcoded USD Assumptions:** `ImpactAssessment`, `CarrierClaim`, `RecoveryPlan`, `AIService` heuristics, and `AnalyticsView` / `ExceptionsView` hardcode `USD` / `$` and fixed constants (`12500.0`, `2500.0`, `950.0`, `450.0`). No `ExchangeRateService` or ISO 4217 conversion snapshots exist.
  2. **Geographical & Regional Intelligence:** No centralized `RegionalContextResolver`, reverse geocoding adapter, road-network routing (uses cross-track/Haversine straight-line geometry in `geofence/service.py`), or regional fuel/labor/repair cost engine.
  3. **UC-03 Quality Clearance Gate:** Temperature excursion detection and deduplication exist, but pharmaceutical cargo disposition lacks an explicit `quality_clearance` permission/gate before closure.
  4. **UC-05 SLA Versioning & Approval Gate:** `SLARule` and `SLADocumentChunk` extract and persist rules, but lack `version`, `effective_from`/`effective_to`, `approval_status`, and `contractual_currency` fields to prevent unapproved RAG terms from activating or retroactively altering historical shipments.
  5. **UC-01 / Pilot Business Value Metrics:** `AnalyticsView` computes live counts/exposure, but does not yet compute configurable regional staff capacity recovery (`Recovered Hours × Regional Labor Cost`).

---

## 2. Hardcoded Currency, Geography & Financial Assumptions Inventory

| Area | File & Symbol | Hardcoded Value / Assumption | Action Needed |
|---|---|---|---|
| Impact Model | `app/modules/impact/models.py` (`ImpactAssessment`) | `cargo_value_at_risk_usd`, `sla_penalty_usd`, `total_financial_exposure_usd` | Add `original_currency`, `original_amount`, `reporting_currency`, `exchange_rate`, `rate_timestamp` (backward-compatible) |
| Claims | `app/modules/claims/models.py`, `service.py:69` | `claimed_amount_usd`, `assessed_penalty_usd`, `currency="USD"` | Preserve `USD` columns for compatibility; source `currency` from contractual SLA / regional context |
| Recovery | `app/modules/recovery/models.py`, `service.py:468,804` | `actual_cost_usd`, `currency="USD"` | Support operational currency + conversion snapshot |
| AI Heuristics | `app/modules/ai/service.py:427,503-505,655-670,747` | Fixed USD costs (`12500.0`, `2500.0`, `1450.0`, `950.0`, `450.0`, `650.0`) | Replace with `RegionalCostEstimationEngine` + `PENDING_VERIFIED_INPUTS` when regional rates unavailable |
| Frontend UI | `AnalyticsView.jsx:341-350`, `ExceptionsView.jsx` | Hardcoded `'$'` prefix and `_usd` display | Introduce centralized `formatCurrency(amount, currency, locale)` utility |
| Routing / Distance | `app/modules/geofence/service.py:344-354` | Cross-track / straight-line meters (`50.0 km` threshold) | Label straight-line approximations explicitly; add pluggable road-routing adapter |

---

## 3. Six Business Use Cases — Audit & Traceability Matrix

### UC-01 — Shipment Delay and SLA Breach Prevention
- **Status:** `PARTIALLY_IMPLEMENTED`
- **Implemented & Verified:**
  - Shipment creation, scheduling, assignment, GPS/milestone tracking (`app/modules/shipments/service.py`, `app/modules/tracking/service.py` — `recalculate_eta`, `record_tracking_event`).
  - Automated milestone delay detection & deduplication (`app/modules/exceptions/service.py` — `detect_milestone_delay_anomalies`, `create_exception` with `correlation_id` + `uq_active_exception_correlation`).
  - AI root-cause + multi-option recovery (`app/modules/ai/service.py` — `generate_solution_package`), Carrier execution & resolution (`accept_solution`, `resolve_exception`), audit timeline (`ExceptionAuditLog`).
- **Gaps:**
  - Regional traffic, weather, local holidays, border crossings, and timezone-aware operating hours are not factored into `recalculate_eta`.
  - `AnalyticsView` does not yet calculate configurable `Recovered Hours` / `Productivity Value` (`Recovered Hours × Regional Labor Rate`).
  - Financial exposure defaults to USD.

### UC-02 — Vehicle Breakdown and Recovery
- **Status:** `PARTIALLY_IMPLEMENTED`
- **Implemented & Verified:**
  - Breakdown reporting & exception creation, `RecoveryPlan` + `RecoveryActionItem` lifecycle (`PROPOSED` → `VERIFIED`/`FAILED`), multiple recovery attempts preserved on the same exception (`fail_plan` in `app/modules/recovery/service.py` + `test_transitiq_e2e_lifecycle.py`).
  - `actual_cost_usd` & `failure_reason` persisted on `recovery_plans` and `recovery_action_items`.
- **Gaps:**
  - Recovery recommendations do not evaluate nearby repair facilities, regional towing/labor/fuel rates, or live vehicle proximity at the breakdown coordinates.
  - Estimated costs use fixed USD heuristics instead of `RegionalCostEstimationEngine` (`INR 25,000` / `INR 8,000` style regional currency calculations).

### UC-03 — Cold-Chain Temperature Excursion
- **Status:** `PARTIALLY_IMPLEMENTED`
- **Implemented & Verified:**
  - Temperature excursion detection and correlation-based deduplication (`occurrence_count`, `observations[]`, severity escalation in `app/modules/exceptions/service.py` — verified in `test_transitiq_e2e_lifecycle.py::test_exception_deduplication_increments_occurrence_count`).
  - Cross-dock & thermal stabilization playbook in `AIService`.
- **Gaps:**
  - No dedicated excursion duration / max-temperature aggregator on `ShipmentException`.
  - Missing mandatory `quality_clearance` permission/gate (e.g. `exceptions:quality_clearance` assignable to an authorized role) preventing cargo release or closure solely on temperature restoration.
  - No regional cold-storage facility lookup or ambient weather context.

### UC-04 — Route Deviation and Excessive Dwell
- **Status:** `PARTIALLY_IMPLEMENTED`
- **Implemented & Verified:**
  - `GeofenceService.evaluate_telemetry` (`app/modules/geofence/service.py`): detects circular geofence breaches, cross-track corridor deviations (`> 50.0 km`), and stationary dwell (`ShipmentDwellEvent` + `max_permitted_dwell_minutes`), plus `detect_telemetry_silence_anomalies` for missing GPS.
- **Gaps:**
  - Corridor deviation uses geometric cross-track distance rather than road-network routing; straight-line approximations are not explicitly flagged in UI/API.
  - No regional fuel consumption / toll / additional distance cost calculator (`Additional Distance ÷ Fuel Efficiency × Regional Fuel Price + Tolls + Labor`).

### UC-05 — Carrier Agreement and SLA Configuration
- **Status:** `PARTIALLY_IMPLEMENTED`
- **Implemented & Verified:**
  - Agreement upload, isolated storage (`entity_documents` + `app/core/file_security.py`), chunking & embeddings (`SLADocumentChunk` with `qwen3-embedding:0.6b`), RAG extraction (`SLARagService` + `gemma2:2b`), Preview & Download UI (`CarriersView.jsx`).
- **Gaps:**
  - `SLARule` lacks `contractual_currency`, `applicable_countries`/`regions`, `version`, `effective_from`/`effective_to`, and `approval_status` (`DRAFT` → `APPROVED`) — currently extracted rules can be saved directly as `is_active=True` without an explicit approval workflow or historical shipment SLA version pinning.

### UC-06 — Exception Accountability and Customer Visibility
- **Status:** `IMPLEMENTED_AND_VERIFIED` (Operational Core) / `PARTIALLY_IMPLEMENTED` (Localization)
- **Implemented & Verified:**
  - Multi-exception per shipment, multi-plan & multi-action per exception, append-only `ExceptionAuditLog` + `RecoveryAuditLog`, strict Carrier & Customer object-level isolation (`app/core/object_auth.py`), Carrier-only operational resolution & Driver/Customer scoped notifications (`_notify_driver_and_customer_on_solution`).
- **Gaps:**
  - Customer-facing timestamps and monetary values are not yet formatted using a persisted user/customer locale, timezone, and display currency preference.

---

## 4. Verification Baseline Summary

- **Backend Unit Tests (`python -m pytest tests/unit/ -q`):** **146 passed, 16 warnings** (0 failed).
- **Frontend Production Build (`npm --prefix frontend run build`):** **Succeeded (`✓ built in 31.44s`)**.
- **Database Schema (`alembic current`):** `a1b2c3d4e5f6 (head)`.
