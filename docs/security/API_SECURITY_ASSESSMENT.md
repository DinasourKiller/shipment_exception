# API Security Assessment Inventory (Phase 1)

**Total Mounted Route Decorators:** 226 across `app/modules/**/router.py` (`app/api/router_registry.py`)

## Mounted Router Prefixes (`/api/v1`)
| Prefix | Module | Auth Mechanism | Notes / Trust Boundary |
|---|---|---|---|
| `/api/v1/auth` | `authentication` | Mixed (12 public routes + protected profile/security routes) | Login, Register, Refresh, Logout, Reset Password, OAuth2 PKCE SSO |
| `/api/v1/roles` | `roles` | JWT + RBAC | Role & permission management |
| `/api/v1/users` | `users` | JWT + RBAC | User lifecycle & role assignment |
| `/api/v1/shipments` | `shipments` | JWT + Object Auth | Shipment lifecycle & carrier/customer isolation |
| `/api/v1/tracking` | `tracking` | JWT + Object Auth | GPS & milestone ingestion |
| `/api/v1/resources` | `resources` | JWT + Object Auth | Carriers, vehicles, drivers (`FleetResource`) |
| `/api/v1/documents` | `documents` | JWT + Object Auth | File upload, preview, download |
| `/api/v1/sla-rules` | `sla` | JWT + RBAC | SLA rules & RAG document chunks |
| `/api/v1/exceptions` | `exceptions` | JWT + Object Auth | Exception lifecycle, escalation, closure |
| `/api/v1/impact` | `impact` | JWT + Object Auth | Financial impact assessment |
| `/api/v1/recovery` | `recovery` | JWT + Object Auth | Carrier recovery plans & responses |
| `/api/v1/notifications` | `notifications` | JWT + Ownership / Admin + Callback HMAC | Feeds, preferences, admin suite, dead letters, `/metrics`, `/callbacks/{provider}` |
| `/api/v1/ws/notifications` | `notifications.ws_realtime` | 30s Single-Use Ticket (`?ticket=`) | User-scoped real-time notifications |
| `/api/v1/ws/stream` & `/api/v1/realtime` | `realtime` | `?token=` JWT | Telemetry & alert broadcast stream |
| `/api/v1/analytics`, `/finance` | `analytics`, `finance` | JWT + RBAC | KPIs, multi-currency rates |
| `/api/v1/ai`, `/intelligence` | `ai`, `intelligence` | JWT + RBAC | Ollama LLM, RAG, predictive analytics |
| `/api/v1/audit` | `audit` | JWT + RBAC | Hash-chained `SystemAuditLog` |
| `/api/v1/webhooks` | `webhooks` | Middleware JWT / Signature | External ingestion webhooks |
| `/api/v1/system/*`, `/integrations-config`, `/claims`, `/delivery`, `/geofences`, `/schedules` | Various | JWT + RBAC | Admin DB/AI/Integration config & domain ops |
| `/api/v1/mock/mendix*` | `integrations.mendix.sandbox` | `X-API-Key` or JWT | Mounted only when `not settings.is_production` |
