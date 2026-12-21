# TransitIQ — API Test Report

## 1. Scope & Inventory
- **OpenAPI Specification:** 209 paths, 240 operations across 27 domain tags (`http://127.0.0.1:8000/api/v1/openapi.json`).
- **Automated Baseline:** 413/413 existing pytest cases passed (`186` unit + `227` integration/security/e2e).
- **Live HTTP Execution:** Executed against live FastAPI + PostgreSQL + Ollama (`gemma2:2b`) using `httpx.AsyncClient` across Phases 1–10 and 12–15.

## 2. Summary of Live API Verification
- **Authentication & Sessions (`/api/v1/auth/*`):** 15/15 live tests passed (login, empty/wrong credentials, inactive/locked accounts, malformed/missing JWT, RS256 refresh token rotation & reuse family revocation, logout, immediate session invalidation on disable, registration privilege escalation block, forgot/reset password, CAPTCHA, SSO redirect URI allowlist).
- **Master Data & Config (`/users`, `/resources`, `/finance`, `/sla-rules`, `/system/*`):** Verified CRUD, duplicate email (`409`), negative exchange rate (`422`), decimal currency conversion (`80.00`), AI/integrations/rules config (`200`). Identified **DEF-003** (`POST /sla-rules` with `rag_extracted=true` defaults to `APPROVED` instead of `DRAFT`).
- **Shipments, Exceptions, Recovery, Claims:** Verified 21-state shipment transitions, prohibited jump blocking (`400`), carrier rejection reason enforcement (`400`), warehouse prep, pickup, transit, arrival, e-POD, closure guard (`400`), claims dispute/settle/terminal guard. Identified **DEF-001** (`Carrier` allowed on `POST /shipments`), **DEF-004** (duplicate exception creation returns `201`), and **DEF-005** (accepting recovery closes exception, preventing `fail_plan` from returning it to `UNDER_ANALYSIS`).
- **AI, Notifications, Tracking, Mendix:** Verified live Ollama `gemma2:2b` root-cause/recovery (`200`), prompt injection defense, ML registry, WS ticket (`200`), tracking GPS validation (`422` on `lat=999`). Identified **DEF-006** (`/notifications/callbacks/{provider}` returns `401`) and **DEF-007** (`/api/v1/mock/mendix/health` returns `401`).

## 3. Measured Latency Baseline (`TC-PERF-01`, 5 runs each)
| Endpoint | Avg (ms) | Max (ms) | Status |
|---|---|---|---|
| `GET /health` | 2.69 | 3.22 | 200 |
| `GET /api/v1/shipments` | 19.68 | 21.24 | 200 |
| `GET /api/v1/exceptions` | 41.32 | 49.29 | 200 |
| 10x Concurrent `GET /api/v1/shipments` | 190.0 total | — | 10/10 (200) |
