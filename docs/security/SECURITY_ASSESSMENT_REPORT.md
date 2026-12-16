# TransitIQ Security Assessment Report

**Application:** TransitIQ — AI-Powered Shipment Exception Management System & Logistics Control Tower  
**Assessment Methodology:** OWASP Top 10 (2021), OWASP API Security Top 10 (2023), OWASP ASVS (v4.0.3), OWASP WSTG (v4.2)  
**Environment:** Local Authorized Staging/Development Workspace (`d:\AShipmentExceptionProject`)  
**Current Phase Completed:** Phase 1 — Application Architecture and Attack Surface Analysis  

---

## Persistent Assessment Tracker

| Phase | Title | Status |
|---|---|---|
| Phase 1 | Application Architecture and Attack Surface Analysis | **COMPLETED** |
| Phase 2 | Authentication and Session Security | **COMPLETED** |
| Phase 3 | Authorization and Access Control | PENDING |
| Phase 4 | Input Validation and Injection Security | PENDING |
| Phase 5 | API Security Testing | PENDING |
| Phase 6 | Database and Sensitive Data Security | PENDING |
| Phase 7 | File Upload, Download and Storage Security | PENDING |
| Phase 8 | Business Logic Security | PENDING |
| Phase 9 | Frontend and Browser Security | PENDING |
| Phase 10 | Infrastructure and Deployment Security | PENDING |
| Phase 11 | Dependency and Software Supply Chain Security | PENDING |
| Phase 12 | AI, LLM and RAG Security | PENDING |
| Phase 13 | Logging, Auditing and Monitoring | PENDING |
| Phase 14 | Consolidated Security Assessment Report | PENDING |
| Phase 15 | Security Remediation and Regression Verification | AWAITING APPROVAL |

---

## Phase 1 — Application Architecture & Attack Surface Analysis

### 1.1 Technology Stack & Frameworks
- **Frontend:** React 19.3.1, Vite 8.3.6, Leaflet 1.9.4, Lucide-React 1.77.0 (`frontend/package.json`), served via Vite dev server (`127.0.0.1:3000`) with `/api` + `/health` proxy (`ws: true`) to backend (`127.0.0.1:8000`).
- **Backend:** Python 3.13, FastAPI, Uvicorn, Pydantic v2 / `pydantic-settings`, SQLAlchemy 2.x (async via `asyncpg`), Alembic migrations, `httpx`, `argon2-cffi`, `PyJWT` (`RS256` default), `cryptography` (Fernet).
- **Database & Cache/Broker:** PostgreSQL 16 (`shipment_control_tower`), Redis 7 (`REDIS_URL`).
- **Background Workers & Scheduling:** Celery 5.7.0 (`app/workers/celery_app.py`) with 4 logical queues (`notifications.critical`, `notifications.standard`, `notifications.email`, `notifications.retry`) and Celery Beat periodic sweeps (outbox, retries, SLA reminders, digests, retention).
- **AI & RAG:** Local Ollama runtime (`OLLAMA_BASE_URL`, `gemma2:2b`) + PostgreSQL `sla_document_chunks` vector/chunk storage (`qwen3-embedding:0.6b`).

### 1.2 Trust Boundaries & Entry Points
1. **Browser → Vite/Reverse Proxy → FastAPI HTTP/WebSocket:**
   - Security middleware stack (`app/main.py`): `CorrelationIdMiddleware` → `DenyByDefaultAuthMiddleware` → `RequestProtectionMiddleware` (`max_concurrency=200`) → `TrustedHostMiddleware` → `security_headers_middleware` (CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in prod) → `CORSMiddleware`.
2. **Public Unauthenticated Entry Points (`PUBLIC_API_PATHS` in `app/core/middleware.py`):**
   - Auth lifecycle: `/api/v1/auth/login`, `/register`, `/refresh`, `/logout`, `/roles`, `/system-status`, `/initialize-admin`, `/forgot-password`, `/reset-password`, `/sso/providers`, `/sso/authorize`, `/sso/callback`.
   - Health/Docs: `/health`, `/api/v1/ping`, `/api/v1/docs`, `/api/v1/redoc`, `/api/v1/openapi.json` (disabled when `is_production=True`), `/mock/mendix/health`.
   - Machine-to-Machine bypass: `/api/v1/mock/mendix*` accepts `X-API-Key` compared with `settings.MENDIX_API_KEY`.
3. **WebSocket Entry Points:**
   - `WS /api/v1/ws/stream` (telemetry/alerts, `?token=` or `Authorization` header).
   - `WS /api/v1/ws/notifications` (user-scoped notifications via 30s single-use `?ticket=` issued by `POST /api/v1/notifications/ws-ticket`).
4. **File Upload / Download Entry Points:**
   - `/api/v1/documents/*` (carrier agreements, POD, compliance documents; `storage/` persistence + `app/core/file_security.py`).
5. **External Integrations & Outbound Requests:**
   - Mendix REST adapter, Ollama LLM (`11434`), SMTP & HTTPS Email Providers (Brevo, Resend, SendGrid, Custom Webhook via `app/core/ssrf.py`), OAuth2/OIDC SSO (Google, Microsoft, GitHub), Geocoding / Exchange Rate adapters.

### 1.3 User Roles & Tenant/Organizational Boundaries
- **Roles:** `System Administrator` (admin bypass in `require_roles`), `Control Tower Analyst`, `Carrier`, `Warehouse Supervisor`, `Customer Service`, `Customer`.
- **Isolation Boundaries (`app/core/object_auth.py`):**
  - `GLOBAL_OPERATOR_ROLES`: `System Administrator`, `Control Tower Analyst`, `Warehouse Supervisor`, `Customer Service`.
  - `Carrier`: Scoped to shipments/resources/exceptions/plans matching `get_carrier_identity_tokens` (`FleetResource(type="Carrier")`).
  - `Customer`: Scoped to shipments/exceptions matching `customer_email`.

### 1.4 Initial Attack Surface Risk Observations (To Verify in Phases 2–13)
- **AS-01:** `POST /api/v1/auth/initialize-admin` is on `PUBLIC_API_PATHS` — verify idempotency/guard against unauthorized re-initialization in Phase 2.
- **AS-02:** `WS /api/v1/ws/stream` uses `?token=` query parameter (unlike `WS /api/v1/ws/notifications` which uses short-lived tickets) — verify token exposure & revocation in Phase 2/5.
- **AS-03:** `POST /api/v1/notifications/callbacks/{provider}` is mounted under `/api/v1/notifications` without being listed in `PUBLIC_API_PATHS` — verify whether `DenyByDefaultAuthMiddleware` blocks legitimate external callbacks or if signature verification is bypassed when `NOTIFICATION_CALLBACK_SECRET` is unset (Phase 5).
- **AS-04:** Dual `SystemAuditLog` / `AuditService` usage and `sandbox_router` availability when `ENVIRONMENT != production` — verify in Phase 10 & Phase 13.

### 1.5 Security Testing Execution Plan (Phases 2–13)
- **Phase 2:** Test JWT RS256/HS256 validation, refresh token rotation/reuse detection, cookie flags, `initialize-admin`, forgot-password OTP/reset, rate limiting, and OAuth2 PKCE state validation.
- **Phase 3:** Test BOLA/IDOR across Carriers, Customers, Analysts, and Admins on shipments, exceptions, recovery plans, claims, documents, and notifications.
- **Phase 4–5:** Audit SQLAlchemy queries, XSS/HTML rendering, SSRF (`ssrf.py`), template rendering, rate limiting, CORS/CSRF, and webhook endpoints.
- **Phase 6–8:** Audit PostgreSQL credentials, Fernet encryption, PII redaction, file upload MIME/magic-byte validation (`file_security.py`), and state-machine bypasses.
- **Phase 9–13:** Audit frontend storage/CSP, Docker/TLS/headers, `npm audit`/`pip-audit`, Ollama/RAG prompt-injection boundaries, and audit-log immutability.

*(Consolidated Sections A–F will be populated in Phase 14 after executing Phases 2–13.)*

---

## Phase 2 — Authentication and Session Security Summary

### Controls Verified (PASS)
- **Password Hashing (`app/core/security.py`):** Argon2id (`time_cost=3`, `memory_cost=65536`, `parallelism=4`, `hash_len=32`, `salt_len=16`) with automatic `needs_rehash` upgrade on login.
- **Refresh Token Lifecycle (`app/modules/authentication/service.py`):** 48-byte opaque tokens stored as SHA-256 hashes, single-use rotation, and token-reuse detection revoking all user refresh tokens.
- **JWT Validation (`app/core/jwt.py`):** Explicit algorithm allowlist (`RS256`, `ES256`, `HS256`), `iss`/`aud`/`exp`/`iat`/`jti`/`sub`/`type` validation, `leeway=0`, production fail-closed when asymmetric PEM keys are absent.
- **Dynamic Runtime Checks (`http://127.0.0.1:8000`):** Unauthenticated `/api/v1/users` → `401`; malformed Bearer JWT → `401`; privileged role self-registration (`System Administrator`) → `403`; invalid login → `401`.
- **Bootstrap & Reset Protections:** `/api/v1/auth/initialize-admin` locks after first System Administrator (`409`); password reset validates `reset_base_url` against `ALLOWED_ORIGINS` and uses 15-minute single-use SHA-256 hashed tokens.

### Confirmed Gaps & Vulnerabilities (Logged in `VULNERABILITY_REGISTER.md`)
- **SEC-001 (High):** In-memory-only JWT access token revocation (`_revoked_jtis`, `_user_min_iat` in `app/core/jwt.py`) + `change_password`/`reset_password` in `app/modules/authentication/service.py` do not invoke `revoke_user_tokens_before(user.id)` — combined with `ACCESS_TOKEN_EXPIRE_MINUTES=1440` (24h), access tokens remain valid across workers/restarts and after password changes.
- **SEC-002 (Medium):** Auth rate limiter (`app/core/rate_limit.py`) is process-local in-memory (not Redis-backed across workers) and `RATE_LIMIT_AUTH_PER_MINUTE=120` is overly permissive for credential endpoints.
- **SEC-003 (Low):** Account enumeration via `POST /api/v1/auth/register` (`409` with email) and distinct lockout message in `authenticate()`.
- **SEC-004 (Low):** Weak password policy (`min_length=8` only in `RegisterRequest`, no complexity enforcement).
