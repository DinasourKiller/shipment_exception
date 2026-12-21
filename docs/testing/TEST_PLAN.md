# TransitIQ — Comprehensive End-to-End Test Plan

## 1. Objective & Scope
Conduct comprehensive, evidence-based end-to-end quality assurance testing of **TransitIQ — Shipment Exception Management and Control Tower** across:
- **Backend:** FastAPI (`app/main.py`, 27 router groups, 209 paths / 240 operations)
- **Database:** PostgreSQL 16 + SQLAlchemy Async (`55` tables, Alembic head `r8a9b0c1d2e3`)
- **Frontend:** React 19 + Vite (`24` lazy-loaded views, role-based navigation for 6 active roles)
- **AI & Intelligence:** Ollama (`gemma2:2b`), Hybrid RAG, ML Pipeline (`Isolation Forest`, `CBR`, `TOPSIS`)
- **Background & Real-Time:** Celery workers (`app/workers/`), WebSockets (`/api/v1/ws/*`), Mendix Adapter, Email/Webhook gateways

## 2. Discovered Architecture Summary
- **Active Roles in DB (`roles` table):** `System Administrator`, `Control Tower Analyst`, `Carrier`, `Warehouse Supervisor`, `Customer Service`, `Customer` (note: `UserRole` enum also defines `Operations Manager`, not currently seeded in `roles`).
- **Existing Automated Tests:** 413 collected tests across `tests/unit/`, `tests/integration/`, `tests/security/`, `tests/e2e/`, `tests/test_dynamic_auth.py`, `tests/test_webhooks.py`.
- **Testing Tools:** `pytest` 9.2.0, `httpx` 0.29.0, `sqlalchemy` 2.0.59, `alembic` 1.20.1, live Chrome DevTools browser automation (`browser` subagent), PostgreSQL direct verification queries.

## 3. Test Strategy & Phases (0–15)
1. **Phase 0 (Done):** Repository, API, DB, UI, and state-machine discovery.
2. **Phase 1:** Environment, dependencies, startup, Alembic migrations, health/readiness, missing-service graceful degradation.
3. **Phase 2:** Auth (login, JWT RS256, refresh rotation & reuse detection, logout, SSO OAuth/PKCE, password reset, change password, CAPTCHA) & RBAC/object-level isolation across all 6 roles.
4. **Phase 3:** Master Data & Admin (Users, Roles, Carriers, Fleet Resources, Regional/Currency Rates, Operational Rules, SLA Rules, Email/Notification Config, AI Config, Integrations Config, DB Config).
5. **Phase 4:** Shipment Lifecycle (21 statuses, allowed/prohibited transitions, assignment, rejection, warehouse prep, pickup, transit, arrival, delivery/e-POD, closure guards).
6. **Phase 5:** Exception Management (manual/automated/telemetry detection, deduplication, severity, escalation, Carrier-only resolution confirmation, reopen, multi-exception isolation).
7. **Phase 6:** Recovery Planning & Action Items (plan lifecycle, carrier acceptance/rejection/counter-proposal, action item transitions, driver/vehicle dispatch, failure handling).
8. **Phase 7:** SLA Management & Regional Intelligence (SLA rules, RAG extraction & `DRAFT` gate, deadline/breach/escalation, multi-currency decimal conversion & stale-rate handling).
9. **Phase 8:** AI, RAG & Intelligence (Ollama connectivity, fallback behavior, prompt injection defenses, ML registry, CS AI support chatbot).
10. **Phase 9:** Notifications & Communication (in-app, outbox, templates, action rules, preferences, unread/read, SLA reminders, dead-letter replay, callback auth).
11. **Phase 10:** Telemetry, GPS, Geofencing & External Integrations (tracking events, bulk/out-of-order/invalid coordinates, geofence dwell, Mendix sandbox/adapter, webhooks).
12. **Phase 11:** Frontend UI Functional Testing (real browser navigation across roles, forms, tables, modals, error/empty states, broken buttons, hardcoded mocks).
13. **Phase 12:** API & Database Integrity (schemas, status codes, constraints, transactions, audit hash chaining, decimal precision).
14. **Phase 13:** Security & Data Isolation (IDOR, injection, XSS, CSRF/CORS, SSRF, secret exposure, rate limiting).
15. **Phase 14:** Performance, Concurrency & Reliability (endpoint latency, concurrent updates, DB/AI/Redis unavailability).
16. **Phase 15:** End-to-End Cross-Role Business Scenarios (Scenarios A–I + discovered flows).

## 4. Test Data & Isolation Policy
- All test records created against the live database use identifiable prefixes (`QA_TEST_`, `qa_test_`, `QA-SHP-`, etc.) and are cleaned up after verification.
- Existing application data, users, and configurations are preserved.
- No application source code is modified during testing.
