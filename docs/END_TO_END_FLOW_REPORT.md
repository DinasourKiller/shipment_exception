# TransitIQ — End-to-End Application Flow Report

This document maps every core business workflow in **TransitIQ** from the React UI through FastAPI routers, domain services, PostgreSQL models, background workers, and real-time WebSockets using exact repository file paths.

---

## 1. Application Entry, Routing & Role Shell

| Layer | File | Responsibility |
|---|---|---|
| Backend Entry & Lifespan | `app/main.py` | FastAPI app factory, security headers middleware, CORS, `assert_schema_ready` startup guard, router mounting |
| Configuration & DB Guard | `app/config.py`, `app/database/connection.py`, `app/database/schema_readiness.py` | Production secret validation, async PostgreSQL engine/session (`NullPool`/pool config), startup schema readiness |
| Frontend Entry & Guard | `frontend/src/main.jsx`, `frontend/src/App.jsx` | Lazy-loaded views, `getAllowedViewsForRole()`, `handleGuardedNavigate()`, `ErrorBoundary` |
| Navigation & Chrome | `frontend/src/components/layout/Sidebar.jsx`, `frontend/src/components/layout/Header.jsx` | Role-based sidebar menus, live open-exception / CS-queue badges, header search, notification bell & breadcrumbs |
| API & Auth Context | `frontend/src/services/api.js`, `frontend/src/context/AuthContext.jsx`, `frontend/src/context/NotificationContext.jsx` | JWT attach/refresh, WebSocket subscription, centralized notification state |

---

## 2. Authentication, RBAC & Google SSO Flow

1. **Login / First Admin / Forgot-Reset Password / SSO UI:** `frontend/src/pages/Login.jsx`
2. **Auth & SSO Endpoints:** `app/modules/authentication/router.py`, `app/modules/authentication/service.py`, `app/modules/authentication/models.py`, `app/modules/authentication/repository.py`
3. **JWT, Refresh Rotation & Security:** `app/core/jwt.py`, `app/core/security.py`, `app/dependencies.py`
4. **RBAC & Object Isolation:** `app/core/permissions.py` (`require_roles`, `require_permissions`), `app/core/object_auth.py` (`assert_shipment_access`, `assert_claim_access`, `assert_resource_access`), `app/modules/roles/router.py`, `app/modules/roles/models.py`
5. **User Administration UI:** `frontend/src/pages/UsersView.jsx` -> `app/modules/users/router.py`, `app/modules/users/service.py`

---

## 3. Carrier, Fleet Resources & SLA/RAG Flow

1. **Carrier Onboarding & SLA Rules UI:** `frontend/src/pages/CarriersView.jsx`, `frontend/src/components/sla/CarrierSlaRagBuilder.jsx`, `frontend/src/pages/ResourcesView.jsx`
2. **Fleet & Carrier API:** `app/modules/resources/router.py`, `app/modules/resources/models.py`, `app/modules/resources/schemas.py`
3. **SLA & RAG Pipeline:**
   - Endpoints & carrier SLA isolation + RAG `DRAFT` gate: `app/modules/sla/router.py`
   - PDF extraction, chunking, and rule extraction: `app/modules/sla/rag_service.py`
   - SLA database entities & schemas: `app/modules/sla/models.py`, `app/modules/sla/schemas.py`
   - Document upload & magic-byte validation: `app/modules/documents/router.py`, `app/modules/documents/models.py`, `app/core/file_security.py`

---

## 4. End-to-End Shipment Lifecycle Flow

```text
CREATED -> ASSIGNED / ASSIGNMENT_REJECTED -> BOOKED -> SCHEDULED -> AWAITING_PICKUP
-> LOADING -> PICKED_UP -> IN_TRANSIT -> ARRIVED_AT_DESTINATION -> UNLOADING
-> DELIVERED -> CLOSED   (plus ON_HOLD, DELAYED, EXCEPTION, DELIVERY_FAILED, RETURN_INITIATED, RETURNED, CANCELLED)
```

| Stage | Frontend Screen(s) | Backend Files |
|---|---|---|
| Creation, Assignment & Status | `frontend/src/pages/ShipmentsView.jsx`, `frontend/src/pages/DashboardView.jsx` | `app/modules/shipments/router.py`, `app/modules/shipments/service.py` (`ALLOWED_TRANSITIONS`, `close_shipment`), `app/modules/shipments/repository.py`, `app/modules/shipments/models.py` |
| Carrier Acceptance & Execution | `frontend/src/pages/CarrierDashboardView.jsx`, `frontend/src/pages/CarrierWorkspaceView.jsx` | `app/modules/shipments/service.py`, `app/modules/schedules/router.py` |
| Warehouse Readiness & Docks | `frontend/src/pages/WarehouseView.jsx` | `app/modules/shipments/service.py` (`confirm_warehouse_preparation`) |
| Delivery & e-POD (OTP) | `frontend/src/pages/DeliveryView.jsx` | `app/modules/delivery/router.py`, `app/modules/delivery/service.py`, `app/modules/delivery/models.py` |
| Customer Portal & CS Support | `frontend/src/pages/CustomerPortalView.jsx` | `app/modules/ai/support_service.py`, `app/modules/shipments/router.py` |

---

## 5. Exception Detection, AI Analysis & Recovery Flow

1. **Detection & Anomaly Rules:** `app/modules/exceptions/service.py`, `app/modules/geofence/service.py`
2. **Exception Management & Ownership:**
   - UI: `frontend/src/pages/ExceptionsView.jsx`, `frontend/src/pages/InvestigationView.jsx`, `frontend/src/pages/WarRoomView.jsx`, `frontend/src/pages/DispatcherPlanningView.jsx`
   - API & Service: `app/modules/exceptions/router.py`, `app/modules/exceptions/service.py`, `app/modules/exceptions/models.py` (enforces Carrier-only resolution confirmation, deduplication, SLA variance evaluation, and reopen with carrier expectation)
3. **AI & ML Intelligence:**
   - AI Exception Diagnostics & Prompts: `app/modules/ai/router.py`, `app/modules/ai/service.py`, `app/modules/ai/prompts.py`, `app/modules/ai/security_utils.py`
   - Intelligence Pipeline (Feature Engineering, Isolation Forest, CBR, TOPSIS Ranking, Hybrid RAG): `app/modules/intelligence/orchestrator.py`, `app/modules/intelligence/ml_pipeline.py`, `app/modules/intelligence/hybrid_rag.py`, `app/modules/intelligence/decision_engine.py`, `app/modules/intelligence/severity_engine.py`, `app/modules/intelligence/router.py`
4. **Recovery Planning & Execution:**
   - UI: `frontend/src/pages/RecoveryView.jsx`, `frontend/src/pages/CarrierWorkspaceView.jsx`
   - API & Service: `app/modules/recovery/router.py`, `app/modules/recovery/service.py`, `app/modules/recovery/models.py` (preserves failed recovery attempts, alternative proposals, and carrier decisions)

---

## 6. Financial Impact, Regional Intelligence & Claims Flow

| Capability | Frontend Screen(s) | Backend Files |
|---|---|---|
| Impact Assessment | `frontend/src/pages/ExceptionsView.jsx`, `frontend/src/pages/AnalyticsView.jsx` | `app/modules/impact/router.py`, `app/modules/impact/service.py`, `app/modules/impact/models.py` |
| Multi-Currency & Regional Rates | `frontend/src/pages/SettingsConfigView.jsx` | `app/modules/finance/router.py`, `app/modules/finance/exchange_service.py`, `app/core/regional_context.py`, `app/modules/finance/models.py` |
| Carrier SLA Claims | `frontend/src/pages/ClaimsView.jsx` | `app/modules/claims/router.py`, `app/modules/claims/service.py`, `app/modules/claims/models.py` |

---

## 7. Real-Time Tracking, Notifications, Celery Workers & Audit Flow

1. **Tracking, Geofencing & WebSockets:**
   - UI: `frontend/src/pages/TrackingEventsView.jsx`, `frontend/src/pages/GeofencesView.jsx`
   - Backend: `app/modules/tracking/router.py`, `app/modules/tracking/service.py`, `app/modules/geofence/router.py`, `app/modules/realtime/router.py`
   - External Integrations & Webhooks: `app/integrations/mendix/client.py`, `app/integrations/mendix/sandbox.py`, `app/modules/webhooks/router.py`, `app/modules/integrations_config/router.py`
2. **Event-Driven Notifications & Gateway:**
   - UI: `frontend/src/pages/NotificationCentreView.jsx`, `frontend/src/components/notifications/NotificationAdminSuite.jsx`, `frontend/src/pages/SettingsConfigView.jsx`
   - Outbox, Processor, SLA Escalation & Providers: `app/modules/notifications/outbox.py`, `app/modules/notifications/event_processor.py`, `app/modules/notifications/orchestrator.py`, `app/modules/notifications/sla_engine.py`, `app/modules/notifications/providers.py`, `app/modules/notifications/email_service.py`, `app/modules/notifications/dead_letter.py`, `app/modules/notifications/ws_realtime.py`, `app/modules/notifications/router.py`
   - Background Workers: `app/workers/celery_app.py`, `app/workers/notification_tasks.py`
3. **Audit, Diagnostics & Database Switching:**
   - UI: `frontend/src/pages/AuditView.jsx`, `frontend/src/pages/DiagnosticsView.jsx`, `frontend/src/pages/SettingsConfigView.jsx`
   - Backend: `app/modules/audit/router.py`, `app/modules/audit/service.py`, `app/modules/system/db_config_router.py`, `app/modules/system/ai_config_router.py`, `app/core/db_config_store.py`, `app/core/db_migrator.py`
