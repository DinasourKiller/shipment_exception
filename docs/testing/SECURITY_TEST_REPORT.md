# TransitIQ — Security Test Report

## 1. Automated Security Baseline
- `tests/security/` executed as part of the 227-test integration/security/e2e run: **100% PASS**.

## 2. Live Controlled Security Checks
| Test ID | Control | Result | Evidence |
|---|---|---|---|
| TC-SEC-01 | CORS untrusted origin (`https://evil.example.com`) & security headers | PASS | `access-control-allow-origin` omitted; `x-content-type-options: nosniff`, `x-frame-options: DENY` |
| TC-SEC-02 | Sensitive data exposure (`/auth/me`, `/users`, `/system/ai-config`) | PASS | No `hashed_password` or `$argon2` strings in responses |
| TC-SEC-03 | Cross-carrier IDOR on `GET /shipments/{id}`, `recovery`, `claims` | PASS | Unauthorized carrier receives `403 Forbidden` |
| TC-SEC-04 | SQL injection payload in `GET /shipments?search=...` | PASS | Parameterized query executed safely (`200 OK`) |
| TC-AUTH-09 | Refresh token reuse detection | PASS | Reusing rotated token returns `401` and revokes token family |
| TC-AUTH-11 | Session invalidation on account disable | PASS | Active JWT immediately rejected (`401`) after `is_active=false` |
| TC-AUTH-12 | Public registration privilege escalation (`role: System Administrator`) | PASS | Blocked (`422`), no admin role granted |
| TC-AUTH-15 | SSO open-redirect (`https://evil.example.com/cb`) | PASS | Rejected (`400`) by `SSO_ALLOWED_REDIRECT_URIS` |
| TC-AI-02 | AI CS Assistant prompt injection | PASS | `status=200`, no system prompt or DB credential leakage |
| TC-RBAC-01 | `POST /api/v1/shipments` by `Carrier` | **FAIL** | **DEF-001:** `Carrier` bypasses RBAC (`422` instead of `403`) |
