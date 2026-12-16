# Security Test Matrix

| Test ID | Security Category | Test Scenario | Expected Result | Actual Result | Status | Severity |
|---|---|---|---|---|---|---|
| ARCH-01 | Architecture & Middleware | Verify deny-by-default auth middleware covers `/api/v1/*` except explicit allowlist | Unauthenticated requests to protected routes return HTTP 401 | Verified `DenyByDefaultAuthMiddleware` in `app/core/middleware.py` | PASS | Info |
| ARCH-02 | Security Headers | Verify CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` | Security headers set on API responses | Verified `security_headers_middleware` in `app/main.py` | PASS | Info |
| ARCH-03 | Attack Surface | Inventory public endpoints (`PUBLIC_API_PATHS`) and WebSocket entry points | All public routes documented and justified | Documented 17 `PUBLIC_API_PATHS` + 2 WS endpoints; flagged `initialize-admin` and `callbacks/{provider}` for Phase 2/5 | PARTIALLY VERIFIED | Info |
| AUTH-01 | Unauthenticated API Access | `GET /api/v1/users` without token | HTTP 401 Unauthorized | HTTP 401 | PASS | Info |
| AUTH-02 | Invalid JWT Signature / Format | `GET /api/v1/users` with `Bearer invalid.jwt.token` | HTTP 401 Unauthorized | HTTP 401 | PASS | Info |
| AUTH-03 | Privileged Role Self-Registration | `POST /api/v1/auth/register` with `role_name="System Administrator"` | HTTP 403 Forbidden | HTTP 403 | PASS | Info |
| AUTH-04 | Password Hashing | Inspect `app/core/security.py` | Argon2id with strong parameters | Argon2id (`t=3, m=65536, p=4`) | PASS | Info |
| AUTH-05 | Refresh Token Rotation & Reuse | Inspect `rotate_refresh_token` in `authentication/service.py` | Single-use SHA-256 hashed tokens + reuse revocation | Implemented with `revoke_all_user_tokens` on reuse | PASS | Info |
| AUTH-06 | Session Invalidation on Password Change / Reset | Inspect `change_password`, `reset_password`, and `jwt.py` | Existing access & refresh tokens invalidated across all workers | Refresh tokens revoked in DB, but access tokens remain valid up to 24h (`_user_min_iat` in-memory & not called) | FAIL | High |
| AUTH-07 | Brute-Force & Rate Limiting | Inspect `app/core/rate_limit.py` and `app/config.py` | Shared Redis rate limiter with strict auth limit | In-memory per-worker limiter; `120 req/min` default | FAIL | Medium |
| AUTH-08 | Account Enumeration | Inspect `register` and `authenticate` error responses | Generic responses preventing email enumeration | `register` returns `409` with email; lockout reveals valid account | FAIL | Low |
| AUTH-09 | Password Complexity | Inspect `RegisterRequest` in `authentication/schemas.py` | Minimum length + complexity rules | Only `min_length=8` enforced | FAIL | Low |
| AUTH-10 | Cookie Security Attributes | Inspect `_set_refresh_token_cookie` in `authentication/router.py` & `config.py` | `HttpOnly=True`, `SameSite`, `Secure=True` in prod | `HttpOnly=True`, `SameSite=lax`, `COOKIE_SECURE=True` enforced when `is_production` | PASS | Info |
| AUTH-11 | Admin Bootstrap Lock | Inspect `initialize_admin` in `authentication/router.py` | Locked when any System Administrator exists | `409 Conflict` if `existing_admin_count > 0` | PASS | Info |
