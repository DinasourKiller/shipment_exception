# TransitIQ — Regional Intelligence, Multi-Currency & Location-Aware AI Implementation Plan

> **Note:** Per audit directive, no business feature code has been modified for these enhancements yet. Implementation will proceed only after explicit approval of this plan.

---

## 1. Target Architecture Overview

```
Detect Location (GPS / Shipment / User / Org)
  → RegionalContextResolver (Country, Region, Timezone, Units, Operational & Contractual Currency)
  → RegionalCostEstimationEngine (Verified Invoices > Contract Rates > Org Rates > Historical > Marked Assumptions)
  → Location-Aware AIService (Authorized Context + Strict JSON Schema + Deterministic Financial Validation)
  → ExchangeRateService (Decimal Conversion + Rate Source/Timestamp Snapshot, Original Currency Preserved)
  → Localized UI & Scoped Audit History
```

---

## 2. Core New / Extended Components (Reusing Existing Modules)

1. **`RegionalContextResolver` (`app/core/regional_context.py`)**
   - Distinguishes and resolves independently: `user_location`, `organization_location`, `shipment_origin`, `shipment_destination`, `current_shipment_location`, `exception_location`, and `contractual_region`.
   - Resolves ISO 3166-1 country code, region/state, IANA timezone, measurement units, `operational_currency`, `contractual_currency`, `display_currency`, context source, freshness, and confidence.
2. **Geocoding & Routing Adapter (`app/integrations/geo/adapter.py`)**
   - Provider-independent interface (`reverse_geocode(lat, lon)`, `route_distance(origin, dest)`) with caching, rate-limit handling, and graceful fallback (explicitly flagging straight-line/Haversine approximations when routing provider is unavailable).
3. **Currency & Exchange Rate Service (`app/modules/finance/exchange_service.py`)**
   - Maintained ISO 4217 currency metadata + country-to-currency defaults (supporting overrides).
   - Decimal arithmetic (`Decimal`), rate caching, provider + timestamp + `is_stale` tracking, historical rate snapshots, and safe failure handling (never silently substituting `rate = 1.0`).
4. **Regional Cost Estimation Engine (`app/modules/impact/cost_engine.py`)**
   - Priority order: (1) Verified invoices/quotes → (2) Approved `SLARule` contractual rates → (3) Organization regional rate table → (4) Verified historical averages → (5) Explicitly flagged estimation assumptions or `REGIONAL_RATE_REQUIRED`.
   - Deterministic calculators for Fuel Cost (`Distance ÷ Efficiency × Regional Fuel Price`), Driver Labor, Towing, Replacement Vehicle, SLA Penalty, Estimated Net Avoided Loss, and Actual Exception Cost (including failed recovery attempts without double-counting).
5. **User & Organization Regional Preferences (`users` & `system_config`)**
   - Store `preferred_country`, `preferred_currency`, `preferred_timezone`, `preferred_locale`, `unit_system` (`METRIC` / `IMPERIAL`), with browser geolocation opt-in and non-blocking fallback if permission is denied.

---

## 3. Phased Implementation Roadmap & Effort Estimates

| Phase | Scope | Key Files / Migrations | Priority | Est. Effort |
|---|---|---|---|---|
| **Phase 1: Regional Context Foundation** | `RegionalContextResolver`, reverse geocoding adapter, user/org location & timezone/unit preferences | `app/core/regional_context.py`, `app/integrations/geo/`, `users` Alembic migration | **P1** | 2–3 days |
| **Phase 2: Multi-Currency & Exchange Rates** | ISO 4217 metadata, `ExchangeRateService` with `Decimal` snapshots, backward-compatible `original_amount` + `original_currency` columns on `impact_assessments`, `recovery_plans`, `carrier_claims`, `sla_rules` | `app/modules/finance/`, Alembic migration | **P0** | 2–3 days |
| **Phase 3: Regional Cost Estimation Engine** | Configurable regional rate tables (fuel, labor, towing, cold-storage, tolls), deterministic cost calculators, source/confidence metadata | `app/modules/impact/cost_engine.py`, Settings UI tab | **P1** | 2 days |
| **Phase 4: Location-Aware AI & Schema Validation** | Enrich `AIService.generate_solution_package` with `regional_context`, `previous_analyses`, and strict Pydantic output validation (`PENDING_VERIFIED_INPUTS` when regional rates missing) | `app/modules/ai/service.py`, `app/modules/ai/schemas.py` | **P1** | 1.5–2 days |
| **Phase 5: UC-01..UC-06 Remaining Gaps** | UC-03 `exceptions:quality_clearance` permission & disposition gate; UC-05 `SLARule` versioning, `effective_from`/`to`, `contractual_currency`, and `APPROVED` workflow; UC-04 missing-GPS vs deviation separation & road-distance flagging; Pilot business-value analytics | `app/modules/sla/`, `app/modules/exceptions/`, `app/modules/analytics/` | **P0/P1** | 2–3 days |
| **Phase 6: Frontend Localization & Multi-Currency UI** | `formatCurrency(amount, currency, locale)` + `formatLocalTime(utcIso, tz)` across `AnalyticsView`, `ExceptionsView`, `RecoveryView`, `ClaimsView`, `CustomerPortalView`; user preference selector; dual original + converted display | `frontend/src/utils/formatters.js`, `frontend/src/pages/*.jsx` | **P1** | 2 days |
| **Phase 7: Testing & Verification** | Automated unit/integration/security tests for `TC-UC01..06`, `TC-REG-01..15`, `TC-FIN-01..18`, AI schema/fallback tests, Alembic upgrade/downgrade tests, full `pytest` & `vite build` | `tests/unit/`, `tests/integration/`, `tests/security/` | **P0** | 2 days |

---

## 4. External Dependencies & Fallback Strategy

| Dependency | Proposed Provider Category | Fallback When Unavailable |
|---|---|---|
| Reverse Geocoding & Routing | Self-hosted Nominatim/OSRM or OpenStreetMap/commercial API | Return cached/shipment city+country; flag straight-line distance as approximation |
| Exchange Rates | Configurable FX API (e.g., ECB / OpenExchangeRates) + Redis/DB cache | Preserve original currency amount; mark conversion unavailable/stale; allow admin-approved manual rate |
| Regional Fuel / Labor / Repair Rates | Org-configured regional rate cards + historical verified invoices | Return `REGIONAL_RATE_REQUIRED` or documented range; never fabricate local prices |
| Weather & Traffic | Optional external telemetry/weather API | Explicitly mark live weather/traffic as `UNAVAILABLE` in AI & ETA context |

---

## 5. Risks & Rollback Strategy

- **Financial Backward Compatibility Risk:** Existing `_usd` columns must never be overwritten or reinterpreted. **Mitigation:** Add parallel `original_amount`, `original_currency`, `exchange_rate`, `rate_timestamp` columns via forward-compatible Alembic migrations and keep `_usd` populated for legacy consumers.
- **Rollback Strategy:** Every database migration includes a clean `downgrade()`; new regional/FX providers are feature-flagged behind `DynamicConfigService` so the system safely degrades to existing single-currency behavior if disabled.

---

## 6. Acceptance Criteria for Implementation Approval

1. Zero hardcoded `$` / `USD` assumptions in financial calculations or AI cost estimates when a regional/contractual currency is resolved.
2. Original transaction & contractual currencies remain immutable when user display location/currency changes.
3. All `Decimal` monetary conversions store rate, source, and timestamp.
4. UC-03 pharmaceutical excursions cannot be closed without authorized quality clearance.
5. UC-05 AI-extracted SLA rules remain in `DRAFT` until human approval and preserve historical shipment SLA versions.
6. All `TC-UC*`, `TC-REG*`, `TC-FIN*`, and regression tests pass without fabricated live data.
