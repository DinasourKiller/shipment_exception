# TransitIQ — Regression Test Checklist

Use this checklist before any release candidate or after fixing defects `DEF-001` through `DEF-012`:

- [ ] **Environment & Migrations:** `pip check` clean, `alembic check` clean, `/health` & `/health/ready` return `200`, Redis & Celery Beat/Workers online.
- [ ] **Baseline Automated Suite:** `pytest` (413+ tests across `unit/`, `integration/`, `security/`, `e2e/`) passes with 0 failures.
- [ ] **Auth & Session Security:** Login, empty/wrong password (`failed_login_attempts` increment), inactive/locked block, RS256 refresh rotation & reuse family revocation, logout, immediate JWT invalidation on disable, SSO redirect allowlist.
- [ ] **RBAC & Isolation (DEF-001):** Verify `Carrier` receives `403` on `POST /api/v1/shipments`; verify cross-carrier `403` on shipments, recovery plans, and claims; verify `Control Tower Analyst` receives `403` on `POST /exceptions/{id}/resolve`.
- [ ] **SLA RAG Gate (DEF-003):** Verify `POST /api/v1/sla-rules` with `rag_extracted=true` forces `approval_status="DRAFT"` and `is_active=false`, and `GET /sla-rules/resolve` excludes `DRAFT` rules until approved.
- [ ] **Exception Deduplication (DEF-004):** Verify duplicate `POST /api/v1/exceptions` on same shipment/type is deduplicated or rejected (`409`).
- [ ] **Recovery Failure Loop (DEF-005):** Verify `carrier_respond(accepted=true)` keeps exception in `IN_PROGRESS` / `ACCEPTED` (not `CLOSED`), so `fail_plan()` returns exception to `UNDER_ANALYSIS` and allows alternative recovery creation.
- [ ] **Middleware Public Paths (DEF-006, DEF-007):** Verify `POST /api/v1/notifications/callbacks/{provider}` (HMAC-signed) and `GET /api/v1/mock/mendix/health` are reachable without Bearer JWT.
- [ ] **Frontend E2E Walkthrough (DEF-008..012):** Run live Chrome DevTools walkthrough across all 6 roles verifying Analyst routing, real e-POD persistence, dynamic SLA rules in `ClaimsView`, error toasts on `!res.ok`, and backend-persisted dock/chat/document actions.
