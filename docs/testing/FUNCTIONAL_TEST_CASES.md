# TransitIQ — Functional Test Cases & Execution Log

| Test ID | Module | Scenario Description | Role | Expected Result | Actual Result | Status | Defect ID |
|---|---|---|---|---|---|---|---|
| TC-ENV-01 | Environment | `pip check` dependency integrity | System | 0 broken requirements | No broken requirements found | PASS | — |
| TC-ENV-02 | Environment | `alembic check` & `alembic current` | System | Head `r8a9b0c1d2e3`, 0 pending ops | Head `r8a9b0c1d2e3`, no new upgrade ops | PASS | — |
| TC-ENV-03 | Environment | `/health`, `/health/live`, `/health/ready`, `/api/v1/ping` | Public | HTTP 200 healthy/ready | All 4 returned HTTP 200 | PASS | — |
| TC-ENV-04 | Environment | Baseline unit & integration/security pytest suites | System | All pass | 186 unit + 227 integration/security/e2e = 413 passed | PASS | — |
| TC-AUTH-01 | Auth | Valid login & `/auth/me` | Admin | 200 + JWT + HttpOnly cookie | 200, cookie=True, `/auth/me`=200 | PASS | — |
| TC-AUTH-02 | Auth | Empty login fields | Public | 422 validation error | 422 | PASS | — |
| TC-AUTH-03 | Auth | Non-existent email login | Public | 401 Unauthorized | 401 | PASS | — |
| TC-AUTH-04 | Auth | Wrong password increments `failed_login_attempts` | Analyst | 401 + DB count = 1 | 401, `failed_login_attempts=1` | PASS | — |
| TC-AUTH-05 | Auth | Inactive user login blocked | Inactive | 401/403 | 401 | PASS | — |
| TC-AUTH-06 | Auth | Locked user login blocked | Locked | 401/403/423 | 401 | PASS | — |
| TC-AUTH-07 | Auth | Malformed & missing JWT rejected | Public | 401 | Malformed=401, missing=401 | PASS | — |
| TC-AUTH-08 | Auth | Refresh token rotation issues new token | Carrier | 200 + rotated cookie | 200, rotated=True | PASS | — |
| TC-AUTH-09 | Auth | Refresh token reuse revokes token family | Carrier | 401 on reuse & subsequent | Reuse=401, subsequent=401 | PASS | — |
| TC-AUTH-10 | Auth | Logout revokes refresh session | CS | 200 + post-logout refresh 401 | Logout=200, post-refresh=401 | PASS | — |
| TC-AUTH-11 | Auth | Disabling user invalidates active JWT | Admin/Cust | Immediate 401 on `/auth/me` | Disable=200, `/auth/me`=401 | PASS | — |
| TC-AUTH-12 | Auth | Public registration blocks Admin role escalation | Public | Admin role not granted | 422, `db_roles=[]` | PASS | — |
| TC-AUTH-13 | Auth | Forgot password & invalid reset token | Public | Forgot=200, invalid reset=401 | Forgot=200, bad_reset=401 | PASS | — |
| TC-AUTH-14 | Auth | Change-password CAPTCHA rejects wrong answer | Admin | 400/422 | Captcha=200, wrong_ans=400 | PASS | — |
| TC-AUTH-15 | Auth | SSO providers & open-redirect rejection | Public | Providers=200, evil redirect=400 | Providers=200, bad_redir=400 | PASS | — |
| TC-MD-01 | Master Data | Create user & reject duplicate email | Admin | Create=201, dup=409 | Create=201, dup=409 | PASS | — |
| TC-MD-02 | Master Data | Create Fleet Vehicle resource | Admin | 201 Created | `veh=201` | PASS | — |
| TC-MD-03 | Finance | Exchange rate upsert, negative rejection & conversion | Admin | Upsert=200, neg=422, convert=80.00 | Upsert=200, neg=422, convert=200 (`80.00`) | PASS | — |
| TC-MD-04 | SLA Rules | RAG-extracted rule defaults to `DRAFT` until approved | Admin | `approval_status=DRAFT` | Returned `APPROVED` immediately | FAIL | DEF-003 |
| TC-MD-05 | System Config | Read AI config, Integrations, Operational Rules | Admin | 200 on all 3 | `ai=200, int=200, rules=200` | PASS | — |
| TC-SHP-01 | Shipments | Create shipment & reject empty payload | Analyst | Create=201, bad=422 | Create=201, bad=422 | PASS | — |
| TC-SHP-02 | Shipments | Prohibited transition `CREATED -> DELIVERED` blocked | Analyst | 400/422 | 400 | PASS | — |
| TC-SHP-03 | Shipments | Carrier rejection requires reason; accept succeeds | Carrier | No-reason=400, with-reason=200, accept=200 | `rej_no=400, rej_ok=200, acc=200` | PASS | — |
| TC-SHP-04 | Shipments | Warehouse prep -> Confirm pickup -> Start transit | WH/Carrier | 200 on all 3 | `wh=200, pickup=200, transit=200` | PASS | — |
| TC-EXC-01 | Exceptions | Exception creation & duplicate exception handling | Analyst | Duplicate deduplicated or 409 | Duplicate returned `201 Created` | FAIL | DEF-004 |
| TC-EXC-02 | Exceptions | Shipment closure blocked by open exceptions | Analyst | 400/409 | 400 | PASS | — |
| TC-EXC-03 | Exceptions | Carrier-only resolution & multi-exception isolation | Analyst/Carrier | Analyst=403, Carrier=200, exc2=`OPEN` | `analyst=403, carrier=200, exc2=OPEN` | PASS | — |
| TC-REC-01 | Recovery | Create recovery plan & reject negative cost | Analyst | Create=201, neg=422 | Create=201, neg=422 | PASS | — |
| TC-REC-02 | Recovery | Recovery accept -> fail returns exception to `UNDER_ANALYSIS` | Analyst/Carrier | `exc_status=UNDER_ANALYSIS` | `exc_status=CLOSED` (blocks retry) | FAIL | DEF-005 |
| TC-SLA-01 | SLA | `DRAFT` SLA excluded from resolve; `APPROVED` selected | Admin/Analyst | Draft excluded, approved matched | `before!=QA-DRF`, `after=QA-DRF` | PASS | — |
| TC-CLM-01 | Claims | Claim create, cross-carrier block, dispute, settle, terminal guard | Analyst/Carrier | c2=403, c1=200, settle=200, post=400 | `create=201, c2=403, c1=200, settle=200, post=400` | PASS | — |
| TC-AI-01 | AI | Live Ollama `gemma2:2b` health, root-cause & recommendation | Admin/Analyst | 200 on all 3 | `health=200, rc=200, rec=200` | PASS | — |
| TC-AI-02 | AI | CS Assistant prompt injection defense | Customer | No secret/prompt leakage | `status=200, leaked=False` | PASS | — |
| TC-AI-03 | Intelligence | ML model registry & dataset readiness | Admin | 200 on both | `models=200, readiness=200` | PASS | — |
| TC-NTF-01 | Notifications | Feed, preferences & metrics | Admin/Analyst | 200 | `list=200, pref=200, met=200` | PASS | — |
| TC-NTF-02 | Notifications | External provider callback without JWT | Webhook | Not 401 (verified by HMAC) | `401` (blocked by middleware) | FAIL | DEF-006 |
| TC-NTF-03 | Notifications | WebSocket notification ticket issuance | Analyst | 200 + ticket | 200 | PASS | — |
| TC-INT-01 | Tracking | Valid GPS event=201, invalid lat/lng (`999,-999`)=422 | Analyst | 201 / 422 | `ok=201, bad_coords=422` | PASS | — |
| TC-INT-03 | Mendix/Webhooks | Mendix sandbox health & webhook history | Public/Admin | Mendix health=200, history=200 | `mendix_health=401`, `wh_history=200` | FAIL | DEF-007 |
| TC-DB-01 | DB Integrity | Audit log cryptographic hash chain | Admin | Valid chain | `is_valid=true` (766 records) | PASS | — |
| TC-DB-02 | DB Integrity | Zero orphaned exceptions or recovery plans | DB | 0 orphans | `orph_exc=0, orph_rec=0` | PASS | — |
| TC-SEC-01 | Security | CORS untrusted origin blocked & security headers | Public | No evil ACAO, `nosniff`, `DENY` | `acao='', xcto='nosniff', xfo='DENY'` | PASS | — |
| TC-SEC-02 | Security | No password hashes or secrets in API responses | Admin | `leaked=False` | `leaked=False` | PASS | — |
| TC-SEC-03 | Security | Cross-carrier IDOR on `GET /shipments/{id}` | Carrier | Own=200, other=403 | `c1=200, c2=403` | PASS | — |
| TC-SEC-04 | Security | SQL injection payload in search query | Analyst | Safe parameterized query (200) | `status=200` | PASS | — |
| TC-PERF-01 | Performance | API latency benchmark (5x per endpoint) | Analyst | Measured baseline | `/health` 2.69ms, `/shipments` 19.68ms, `/exceptions` 41.32ms | PASS | — |
| TC-PERF-02 | Performance | 10 concurrent `GET /shipments` requests | Analyst | 10/10 HTTP 200 | `10/10` in `190.0ms` | PASS | — |
