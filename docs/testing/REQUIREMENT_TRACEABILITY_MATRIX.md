# TransitIQ — Requirement & Module Traceability Matrix (Final)

| Module / Domain | API Prefix / Scope | Key Tables | Frontend Views | Executed Test IDs | Execution Status | Defects |
|---|---|---|---|---|---|---|
| System & Health | `/health*`, `/api/v1/ping` | — | `DiagnosticsView` | TC-ENV-01..04 | **PASS** | — |
| Authentication & SSO | `/api/v1/auth/*` | `users`, `refresh_tokens`, `login_attempts`, `password_reset_tokens` | `Login`, `Sidebar` | TC-AUTH-01..15 | **PASS** | DEF-002 |
| Roles & Users | `/api/v1/roles/*`, `/api/v1/users/*` | `roles`, `permissions`, `role_permissions`, `user_roles`, `users` | `UsersView` | TC-RBAC-01, TC-MD-01 | **PARTIAL FAIL** | DEF-001 |
| Shipments | `/api/v1/shipments/*` | `shipments`, `shipment_parties`, `cargo_items` | `ShipmentsView`, `DashboardView`, `CarrierWorkspaceView` | TC-SHP-01..04, Scenario A/B/F | **PARTIAL FAIL** | DEF-001 |
| Tracking & Milestones | `/api/v1/tracking/*` | `tracking_events`, `shipment_milestones` | `TrackingEventsView`, `GeofencesView` | TC-INT-01 | **PASS (API) / FAIL (UI)** | DEF-011 |
| Fleet Resources | `/api/v1/resources/*` | `fleet_resources`, `carrier_schedules` | `ResourcesView`, `CarriersView` | TC-MD-02 | **PASS (API) / FAIL (UI)** | DEF-012 |
| Exceptions | `/api/v1/exceptions/*` | `shipment_exceptions`, `exception_audit_logs` | `ExceptionsView`, `InvestigationView`, `WarRoomView` | TC-EXC-01..03, Scenario H | **PARTIAL FAIL** | DEF-004, DEF-012 |
| Recovery Plans & Actions | `/api/v1/recovery/*` | `recovery_plans`, `recovery_action_items`, `recovery_audit_logs` | `RecoveryView`, `DispatcherPlanningView`, `CarrierWorkspaceView` | TC-REC-01..02, Scenario C/D | **FAIL** | DEF-005, DEF-008 |
| SLA Rules & RAG | `/api/v1/sla-rules/*` | `sla_rules`, `sla_document_chunks`, `sla_escalation_policies` | `SettingsConfigView`, `ClaimsView` | TC-MD-04, TC-SLA-01 | **PARTIAL FAIL** | DEF-003, DEF-010 |
| Claims & Penalties | `/api/v1/claims/*` | `carrier_claims`, `claim_audit_events` | `ClaimsView` | TC-CLM-01 | **PASS (API) / FAIL (UI)** | DEF-010 |
| Delivery & e-POD | `/api/v1/deliveries/*` | `proof_of_deliveries`, `delivery_attempts`, `delivery_otps` | `DeliveryView` | Scenario A | **PASS (API) / FAIL (UI)** | DEF-009 |
| Finance & Regional Rates | `/api/v1/finance/*` | `exchange_rate_records`, `regional_rate_configs` | `SettingsConfigView` | TC-MD-03 | **PASS** | — |
| AI & Intelligence | `/api/v1/ai/*`, `/api/v1/intelligence/*` | `ai_response_cache`, `analysis_feedback`, `ml_model_registry` | `InvestigationView`, `CustomerPortalView` | TC-AI-01..03 | **PASS** | — |
| Notifications & Workers | `/api/v1/notifications/*`, `/api/v1/ws/notifications` | `notifications`, `notification_outbox`, `notification_preferences`, `notification_templates` | `NotificationCentreView`, `SettingsConfigView` | TC-NTF-01..03, Scenario I | **PARTIAL FAIL / BLOCKED** | DEF-006, DEF-008 |
| Audit & Security | `/api/v1/audit/*`, CORS/Headers | `system_audit_logs` | `AuditView` | TC-DB-01..02, TC-SEC-01..04 | **PASS** | — |
| Webhooks, Mendix & Perf | `/api/v1/webhooks/*`, `/api/v1/mock/mendix/*` | `integration_connectors`, `operational_rule_configs` | `TrackingEventsView`, `SettingsConfigView` | TC-INT-03, TC-PERF-01..02 | **PARTIAL FAIL** | DEF-007 |
