# Role-Permission Security Matrix (Phase 1 Baseline)

**Application Roles Identified (`app/core/object_auth.py`, `app/core/permissions.py`):**
1. `System Administrator` (Global admin; bypasses `require_roles` permission checks)
2. `Control Tower Analyst` (Global operator; cross-carrier operational monitoring & triage)
3. `Carrier` (Tenant-scoped via `get_carrier_identity_tokens` on `FleetResource`)
4. `Warehouse Supervisor` (Global operator role for warehouse readiness/dock operations)
5. `Customer Service` (Global operator role for customer communications & queries)
6. `Customer` (Tenant-scoped via `Shipment.customer_email`)

*(Full endpoint-by-endpoint Role-Permission Matrix will be verified and populated in Phase 3 — Authorization and Access Control.)*
