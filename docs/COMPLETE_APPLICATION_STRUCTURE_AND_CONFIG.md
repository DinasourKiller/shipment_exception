# TransitIQ — Complete Application Structure, Use Cases & Configuration Reference

**Tagline:** *Smarter Logistics. Greater Control.*  
**Architecture:** Modular Monolith (FastAPI + SQLAlchemy 2.x Async + PostgreSQL 16 + Alembic + Redis + Celery + Ollama + React 19 / Vite)

---

## 1. Repository Overview & Metrics

| Layer | Location | Key Contents |
|---|---|---|
| **Root Config & Containers** | `/` | `Dockerfile`, `docker-compose.yml`, `docker-entrypoint.sh`, `alembic.ini`, `pytest.ini`, `requirements.txt`, `requirements-dev.txt`, `.env.example`, `.env.production.example`, `.gitleaks.toml` |
| **Backend Core & Database** | `app/core/`, `app/database/`, `app/api/` | `main.py`, `config.py`, `router_registry.py`, `connection.py`, `schema_readiness.py`, `31` Alembic migrations (`app/database/migrations/versions/`) |
| **Backend Domain Modules** | `app/modules/` | `25` domain modules (`318` files total) covering Auth, RBAC, Shipments, Exceptions, Recovery, SLA/RAG, AI, Notifications, Analytics, Audit, etc. |
| **External Integrations** | `app/integrations/` | Mendix ERP/TMS (`client.py`, `sandbox.py`, `transformer.py`), Ollama (`client.py`), Geo (`adapter.py`), Canonical Base (`adapter.py`, `canonical.py`, `http_client.py`) |
| **Background Workers** | `app/workers/` | `celery_app.py`, `notification_tasks.py` |
| **Frontend Application** | `frontend/src/` | `28` `.jsx` page views, `12` common components, `2` layout components, `3` contexts (`AuthContext`, `NotificationContext`, `ToastContext`), `12` CSS stylesheets, `api.js` |

---

## 2. End-to-End Architecture Diagram

```
[ React 19 + Vite UI ]  <-- HTTP REST (/api/v1/*) & WebSocket (/api/v1/ws, /api/v1/ws/notifications) -->  [ FastAPI App (app/main.py) ]
         |                                                                                                         |
   20s Polling Fallback (when WS offline)                                                      +-------------------+-------------------+
                                                                                               |                   |                   |
                                                                                       [ PostgreSQL 16 ]     [ Redis 7 ]         [ Ollama LLM ]
                                                                                       (55+ tables,         (Celery Broker &     (gemma2:2b +
                                                                                        Transactional        Pub/Sub Real-Time)  qwen3-embedding)
                                                                                        Outbox)                    |
                                                                                                            [ Celery Workers & Beat ]
                                                                                                            (Critical, Email/Retry,
                                                                                                             Standard, Scheduler)
```

---

## 3. Infrastructure & Docker Compose Services (`docker-compose.yml`)

| Service | Container Name | Image / Build | Port | Purpose |
|---|---|---|---|---|
| `api` | `control_tower_api` | `Dockerfile` | `8000:8000` | FastAPI backend + static SPA serving (`/health/live` healthcheck, `WORKERS=2`) |
| `postgres` | `control_tower_postgres` | `postgres:16-alpine` | `5432:5432` | Primary relational database (`shipment_control_tower`, volume `postgres_data`) |
| `redis` | `control_tower_redis` | `redis:7-alpine` | `6379:6379` | Celery broker/backend + WebSocket Pub/Sub (`--appendonly yes`, volume `redis_data`) |
| `ollama` | `control_tower_ollama` | `ollama/ollama:latest` | `11434:11434` | Local LLM & RAG embeddings (`gemma2:2b`, volume `ollama_models`) |
| `notification_critical_worker` | `control_tower_notification_critical_worker` | `Dockerfile` | — | Celery worker (`concurrency=2`) on queue `notifications.critical` |
| `notification_email_worker` | `control_tower_notification_email_worker` | `Dockerfile` | — | Celery worker (`concurrency=4`) on queues `notifications.email,notifications.retry` |
| `notification_worker` | `control_tower_notification_worker` | `Dockerfile` | — | Celery worker (`concurrency=2`) on queue `notifications.standard` |
| `notification_scheduler` | `control_tower_notification_scheduler` | `Dockerfile` | — | Celery Beat scheduler for outbox sweep, retries, digests & SLA reminders |

Network: `control_tower_network` (`bridge`).

---

## 4. Complete Environment & Runtime Configuration (`.env.example`)

### 4.1 Application & Server
- `ENVIRONMENT` (default: `development`) — Controls production checks, sandbox mounting, and cookie/secret enforcement.
- `APP_NAME` (`"Shipment Exception Control Tower"`), `APP_VERSION` (`1.0.0`), `DEBUG` (`false`).
- `API_V1_PREFIX` (`/api/v1`), `HOST` (`0.0.0.0`), `PORT` (`8000`).

### 4.2 Security, JWT & Cookies
- `ALLOWED_ORIGINS` (`["http://localhost:3000","http://127.0.0.1:3000"]`) — CORS & WebSocket origin validation.
- `SECRET_KEY` — Symmetric signing/encryption key (must be strong in production).
- `ACCESS_TOKEN_EXPIRE_MINUTES` (`15`), `REFRESH_TOKEN_EXPIRE_DAYS` (`7`).
- `JWT_ALGORITHM` (`RS256`), `JWT_PRIVATE_KEY_PATH` (`keys/jwt-private.pem`), `JWT_PUBLIC_KEY_PATH` (`keys/jwt-public.pem`).
- `COOKIE_SECURE` (`false` in dev / `True` in prod), `COOKIE_SAMESITE` (`lax`), `COOKIE_DOMAIN` (empty).

### 4.3 PostgreSQL Database
- `POSTGRES_SERVER` (`localhost` / `postgres` in Docker), `POSTGRES_PORT` (`5432`).
- `POSTGRES_USER` (`postgres`), `POSTGRES_PASSWORD`, `POSTGRES_DB` (`shipment_control_tower`), `POSTGRES_SCHEMA` (`public`).
- `DATABASE_POOL_SIZE` (`10`), `DATABASE_MAX_OVERFLOW` (`20`), `DATABASE_POOL_TIMEOUT` (`30`).
- `TRANSITIQ_DB_CONFIG_SOURCE` (`environment` or encrypted runtime DB config store).

### 4.4 External Integrations & AI
- **Mendix ERP/TMS:** `MENDIX_BASE_URL`, `MENDIX_API_KEY`, `MENDIX_TIMEOUT_SECONDS` (`10`), `MENDIX_MAX_RETRIES` (`3`).
- **Ollama AI:** `OLLAMA_BASE_URL` (`http://localhost:11434`), `OLLAMA_MODEL` (`llama3.1:8b` in `.env.example`, `gemma2:2b` in Docker), `OLLAMA_TIMEOUT_SECONDS` (`30`).
- **Runtime UI Stores:** Encrypted DB config (`app/core/db_config_store.py`), encrypted AI config (`app/core/ai_config_store.py`), and encrypted Email Gateway config (`email_configurations` table supporting SMTP + HTTPS Email APIs: Brevo, Resend, SendGrid, Custom Webhook).

### 4.5 Redis, Celery & Notification Retention
- `REDIS_URL` (`redis://localhost:6379/0`), `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND`.
- `CELERY_WORKER_CONCURRENCY` (`4`), `CELERY_TASK_SOFT_TIME_LIMIT` (`45`), `CELERY_TASK_TIME_LIMIT` (`60`).
- `NOTIFICATION_OUTBOX_LEASE_SECONDS` (`60`), `NOTIFICATION_SWEEP_INTERVAL_SECONDS` (`15`), `NOTIFICATION_RETRY_SWEEP_INTERVAL_SECONDS` (`30`).
- `NOTIFICATION_ALERT_COOLDOWN_MINUTES` (`15`), `NOTIFICATION_ETA_THRESHOLD_MINUTES` (`15`).
- Retention: `NOTIFICATION_RETENTION_DAYS` (`90`), `NOTIFICATION_ARCHIVED_RETENTION_DAYS` (`30`), `NOTIFICATION_OUTBOX_RETENTION_DAYS` (`14`), `NOTIFICATION_DELIVERY_ATTEMPT_RETENTION_DAYS` (`60`), `NOTIFICATION_DEAD_LETTER_RETENTION_DAYS` (`180`), `NOTIFICATION_CALLBACK_SECRET`.

### 4.6 Customer SSO (OAuth 2.0 / OIDC PKCE)
- `SSO_GOOGLE_CLIENT_ID`, `SSO_GOOGLE_CLIENT_SECRET`
- `SSO_MICROSOFT_CLIENT_ID`, `SSO_MICROSOFT_CLIENT_SECRET`, `SSO_MICROSOFT_TENANT_ID` (`common`)
- `SSO_GITHUB_CLIENT_ID`, `SSO_GITHUB_CLIENT_SECRET`
- `SSO_ALLOWED_REDIRECT_URIS`

### 4.7 Logging
- `LOG_LEVEL` (`INFO`), `LOG_FORMAT` (`json`).

---

## 5. Backend API Router Registry (`app/api/router_registry.py`)

All routes mount under `settings.API_V1_PREFIX` (`/api/v1`):

| Prefix | Module Router | Domain Use Case |
|---|---|---|
| `/api/v1/auth` | `app.modules.authentication.router` | Login, register, JWT refresh rotation, logout, password reset, Customer SSO |
| `/api/v1/roles` | `app.modules.roles.router` | RBAC roles and permission mappings |
| `/api/v1/users` | `app.modules.users.router` | User account management & role assignment |
| `/api/v1/shipments` | `app.modules.shipments.router` | Shipment CRUD, manual fallback creation, Mendix sync, resource assignment, pickup/arrival/close |
| `/api/v1/tracking` | `app.modules.tracking.router` | GPS pings, telemetry ingestion, tracking timeline |
| `/api/v1/resources` | `app.modules.resources.router` | Carriers, Vehicles, and Drivers fleet management |
| `/api/v1/documents` | `app.modules.documents.router` | SLA PDFs and disruption evidence upload/download |
| `/api/v1/sla-rules` | `app.modules.sla.router` | SLA rules CRUD, approval gate (`DRAFT`/`APPROVED`), RAG extraction & Q&A, rule resolution |
| `/api/v1/exceptions` | `app.modules.exceptions.router` | Exception triage, anomaly scan, escalation, UC-03 quality clearance, resolution, solution dispatch |
| `/api/v1/impact` | `app.modules.impact.router` | Financial exposure & SLA penalty impact modeling |
| `/api/v1/recovery` | `app.modules.recovery.router` | Smart recovery proposal, carrier accept/reject/counter-proposal, driver dispatch, failure reporting |
| `/api/v1/notifications` | `app.modules.notifications.router` | Notification feed, read/archive, preferences, email gateway config, action rules, templates, dead-letter replay |
| `/api/v1/analytics` | `app.modules.analytics.router` | KPIs, SLA compliance, carrier scorecards, delay/cost trends |
| `/api/v1/finance` | `app.modules.finance.router` | Multi-currency exchange rates & regional labor/penalty rates |
| `/api/v1/ai` | `app.modules.ai.router` | Root-cause analysis, recovery recommendations, customer draft, CS Assistant chatbot |
| `/api/v1/intelligence` | `app.modules.intelligence.router` | ML model registry & analyst feedback |
| `/api/v1/audit` | `app.modules.audit.router` | Hash-chained `system_audit_logs` queries & verification |
| `/api/v1/webhooks` | `app.modules.webhooks.router` | Inbound webhooks (`/ingest`, `/mendix`, `/telemetry`) |
| `/api/v1/*` | `claims`, `delivery`, `geofence`, `schedules`, `db_config`, `ai_config`, `integrations_config`, `realtime`, `ws_notifications` | Carrier claims, ePOD/OTP delivery, geofences, schedules, runtime DB/AI/connector config, WebSockets (`/ws`, `/stream`, `/ws/notifications`) |
| `/api/v1/mock/mendix` | `app.integrations.mendix.sandbox` | Non-production Mendix ERP sandbox simulator |

---

## 6. Backend Core, Database & Modules File-by-File

### 6.1 Core (`app/core/`)
- `exceptions.py`: `AppException` hierarchy + `app_exception_handler`, `validation_exception_handler`, `integrity_error_handler` (`409`), `sqlalchemy_error_handler` (`503`/`500`), `unhandled_exception_handler` (`500`).
- `jwt.py`, `security.py`, `csrf.py`, `rate_limit.py`: RS256/HS256 JWT lifecycle, bcrypt/argon2 password hashing, CSRF checks, rate limiting.
- `permissions.py`, `object_auth.py`, `object_safety.py`, `sql_safety.py`, `ssrf.py`, `file_security.py`: RBAC & carrier/customer isolation, safe setattr updates, SSRF URL blocking, isolated file storage & magic-byte validation.
- `domain_events.py`: Versioned domain event schema (`EventID`, `Aggregate`, `CorrelationID`).
- `encrypted_store.py`, `ai_config_store.py`, `db_config_store.py`, `db_migrator.py`: Encrypted runtime configuration management and Alembic migration helper.
- `logging.py`, `middleware.py`, `regional_context.py`: Correlation-ID JSON logging, security headers middleware, regional currency/timezone helpers.

### 6.2 Database (`app/database/`)
- `connection.py`: Async SQLAlchemy engine (`_build_engine_from_config`), `AsyncSessionLocal`, `get_db_session()`, health check.
- `base.py`, `schema_readiness.py`, `rls_policies.sql`: ORM `Base`, UUID/timestamp mixins, startup readiness validator, RLS policies.
- `migrations/env.py` + `31` versioned migration scripts in `migrations/versions/`.

### 6.3 Domain Modules (`app/modules/`)
Each module uses `models.py`, `schemas.py`, `repository.py`, `service.py`, `router.py` (with specialized helpers noted):
1. `authentication/` (+ `sso.py`)
2. `users/`
3. `roles/`
4. `shipments/`
5. `tracking/`
6. `geofence/`
7. `exceptions/`
8. `recovery/`
9. `sla/` (`models.py`, `rag_service.py`, `router.py`, `schemas.py`)
10. `impact/`
11. `finance/`
12. `claims/`
13. `delivery/`
14. `ai/` (+ `prompts.py`, `security_utils.py` for prompt-injection & secret redaction, `support_service.py`)
15. `intelligence/`
16. `analytics/`
17. `notifications/` (`models.py`, `repository.py`, `service.py`, `email_service.py`, `providers.py`, `orchestrator.py`, `outbox.py`, `outbox_processor.py`, `recipient_resolver.py`, `policy_engine.py`, `sla_scheduler.py`, `digest_service.py`, `retention_service.py`, `ws_realtime.py`, `router.py`, `schemas.py`)
18. `realtime/` (`manager.py`, `router.py`)
19. `webhooks/` (`converter.py`, `router.py`, `schemas.py`, `service.py`)
20. `audit/` (`hasher.py`, `models.py`, `repository.py`, `router.py`, `schemas.py`, `service.py`)
21. `documents/`
22. `resources/`
23. `schedules/`
24. `integrations_config/`
25. `system/` (`ai_config_router.py`, `db_config_router.py`)

---

## 7. Frontend Application Structure (`frontend/src/`)

### 7.1 Root, Contexts, Services & Utilities
- `frontend/index.html`: Loads Google Fonts (`Parkinsans`, `Roboto`, `Rokkitt`) and pre-hydrates theme/accent before React mounts.
- `frontend/src/main.jsx` & `App.jsx`: Top-level `<ErrorBoundary>`, `unhandledrejection` listener, `<AuthProvider>`, `<ToastProvider>`, `<NotificationProvider>`, and role-scoped view router.
- `context/AuthContext.jsx`: User auth state, JWT persistence, role resolution, and workspace design theme persistence.
- `context/NotificationContext.jsx`: Unread counts, WebSocket real-time notification events, mark-read/archive actions.
- `context/ToastContext.jsx`: Global toast notifications.
- `services/api.js`: Fetch wrapper with JWT refresh rotation, idle timeout, safe JSON/network error normalization, WebSocket client, and 20s `POLL_SYNC` fallback.
- `hooks/usePagination.js`, `utils/carrierModes.js`, `utils/formatters.js`, `utils/validators.js`.

### 7.2 Components (`frontend/src/components/`)
- `layout/Sidebar.jsx`: Role-filtered sidebar navigation, live badge counts (WS + `POLL_SYNC`), `<BrandLogo />`.
- `layout/Header.jsx`: Global search (`Ctrl+K`), `API Online` / `Stream Active` pills, `Sync ERP`, notification bell dropdown, `Design` theme modal trigger, and Light/Dark toggle.
- `common/BrandLogo.jsx`: **Parkinsans** TransitIQ logo lockup with highway-infinity-arrow emblem (`transitiq-icon.png`) and Light/Dark theme support.
- `common/SLACountdownTimer.jsx`: Real-time 1-second ticking SLA countdown & breach progress indicator.
- `common/LiveMap.jsx`: Leaflet geospatial shipment/telemetry map.
- `common/DesignSelectorModal.jsx`: Switcher for the 3 designs (`default` Minimal SaaS, `manga` Paper Manga Studio, `liquid_glass` Frosted Liquid Glass).
- `common/`: `CustomSelect.jsx`, `Modal.jsx`, `Pagination.jsx`, `TablePagination.jsx`, `ProgressiveLoader.jsx`, `StatCard.jsx`, `StatusBadge.jsx`.
- `notifications/NotificationAdminSuite.jsx`: Delivery metrics, dead-letter replay, templates, and broadcast management.
- `sla/CarrierSlaRagBuilder.jsx`: Carrier SLA PDF upload, RAG extraction, and rule approval UI.

### 7.3 Role-Based Pages (`frontend/src/pages/`)
- **Authentication:** `Login.jsx`
- **Operations & Control Tower:** `DashboardView.jsx`, `ShipmentsView.jsx`, `ExceptionsView.jsx`, `WarRoomView.jsx`, `RecoveryView.jsx`, `InvestigationView.jsx`, `DispatcherPlanningView.jsx`, `TrackingEventsView.jsx`, `GeofencesView.jsx`, `DeliveryView.jsx`, `WarehouseView.jsx`
- **Carrier Workspace:** `CarrierDashboardView.jsx`, `CarrierWorkspaceView.jsx` (Assignment Requests, My Shipments, Vehicles, Drivers, Live GPS Tracking, Disruption Reporting with Shipment Dropdown & GPS `Fetch Location`, Activity History)
- **Customer Portal:** `CustomerPortalView.jsx`
- **Governance, Finance & Settings:** `UsersView.jsx`, `CarriersView.jsx`, `ResourcesView.jsx`, `ClaimsView.jsx`, `AnalyticsView.jsx`, `AuditView.jsx`, `NotificationCentreView.jsx`, `DiagnosticsView.jsx`, `SettingsConfigView.jsx` (`settings/AiGovernanceTab.jsx`, `DatabaseConfigTab.jsx`, `IntegrationsStudioTab.jsx`, `OperationalRulesTab.jsx`)

### 7.4 Stylesheets (`frontend/src/styles/`)
- `main.css`: **Parkinsans** typography variables (`--font-family`), Light & Dark mode tokens and inline-card dark overrides.
- `design_themes.css`: Light & Dark variants for Paper Manga (`[data-design="manga"]`) and Frosted Liquid Glass (`[data-design="liquid_glass"]`).
- `minimal_saas_theme.css`, `layout.css`, `components.css`, `analyst.css`, `carrier.css`, `customer_portal.css`, `customer_service.css`, `dispatcher.css`, `warehouse.css`, `vendor/leaflet.css`.

---

## 8. Core End-to-End Business & Operational Flows

1. **Shipment Ingestion & Tracking Flow:** Mendix ERP sync or Manual Fallback (`ShipmentsView.jsx` -> `shipments/router.py`) creates shipment -> Carrier/Driver/Vehicle assigned -> Warehouse prep & pickup (`IN_TRANSIT`) -> Live GPS pings & geofence dwell checks (`tracking/`, `geofence/`, `webhooks/`).
2. **Exception Detection, SLA & AI Analysis Flow:** Anomaly scan, webhook breach, or Carrier Disruption Report (`CarrierWorkspaceView.jsx`) creates `ShipmentException` -> `sla/router.py` resolves `APPROVED` carrier SLA rule -> `SLACountdownTimer.jsx` ticks real-time SLA window -> `ai/service.py` runs mode-constrained root-cause & route analysis via Ollama (`gemma2:2b`).
3. **Recovery Proposal, Driver Dispatch & Resolution Flow:** CTA sends recovery proposal (`recovery/service.py` `smart_propose_and_route`) -> Carrier reviews on **Assignment Requests**, selects alternative route, and clicks **Accept & Send to Driver** -> `exceptions/service.py` closes exception, evaluates resolution SLA, emails assigned Driver with full instructions + alternative routes, and emails/notifies Customer with delay ETA only (redacting internal costs/reasoning).
4. **Notification & Real-Time Delivery Flow:** Domain events persist to `notification_outbox` -> Orchestrator resolves authorized recipients & preferences -> Celery/Email adapters dispatch via SMTP or HTTPS API (Brevo/Resend/SendGrid/Webhook) with In-App fallback -> Redis Pub/Sub + WebSocket (`/api/v1/ws`, `/api/v1/ws/notifications`) + 20s polling fallback keep UI badges & Notification Centre synchronized.
