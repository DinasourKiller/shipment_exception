# Security Remediation Plan

**Application:** TransitIQ  
**Status:** Initialized in Phase 1. Actionable P0–P3 remediation items will be added upon completion of Phases 2–13 and executed only after explicit approval in Phase 15.

- **P0 – Immediate Remediation:** *(TBD)*
- **P1 – High-Priority Before Production:**
  - **SEC-001:** Reduce `ACCESS_TOKEN_EXPIRE_MINUTES` to `15`–`30` minutes, move `_revoked_jtis` / `_user_min_iat` to Redis (with DB fallback), and call `revoke_user_tokens_before(user.id)` in `change_password` and `reset_password`.
  - **SEC-002:** Back `SlidingWindowRateLimiter` with Redis (`REDIS_URL`) for multi-worker consistency and tighten `RATE_LIMIT_AUTH_PER_MINUTE` (e.g., `10`–`20` req/min on login/reset).
- **P2 – Planned Security Improvements:**
  - **SEC-003:** Return generic responses on `register` / lockout where appropriate to reduce account enumeration.
  - **SEC-004:** Enforce password complexity (mixed case, digit/symbol, min 10–12 chars) across registration, password change, and password reset schemas.
- **P3 – Long-Term Hardening:** *(TBD)*
