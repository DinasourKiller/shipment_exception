# TransitIQ — Role-Permission Test Matrix

Live execution results recorded against `http://127.0.0.1:8000/api/v1` (`docs/testing/evidence/phase2_rbac_matrix.json`).

| Endpoint | System Administrator | Control Tower Analyst | Carrier | Warehouse Supervisor | Customer Service | Customer |
|---|---|---|---|---|---|---|
| `GET /users` | 200 (ALLOW) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) |
| `GET /roles` | 200 (ALLOW) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) |
| `GET /system/ai-config` | 200 (ALLOW) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) |
| `GET /system/database-config` | 200 (ALLOW) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) |
| `GET /audit` | 200 (ALLOW) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) |
| `GET /claims` | 200 (ALLOW) | 200 (ALLOW) | 200 (ALLOW — own only) | 403 (DENY) | 403 (DENY) | 403 (DENY) |
| `GET /shipments` | 200 (ALLOW) | 200 (ALLOW) | 200 (ALLOW — own only) | 200 (ALLOW) | 200 (ALLOW) | 200 (ALLOW — own only) |
| `POST /shipments` | 422 (ALLOW past RBAC) | 422 (ALLOW past RBAC) | **422 (ALLOW — DEF-001)** | 403 (DENY) | 403 (DENY) | 403 (DENY) |
| `GET /notifications/email-config` | 200 (ALLOW) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) | 403 (DENY) |

## Key RBAC Findings
- **DEF-001 (HIGH):** `POST /api/v1/shipments` enforces only `require_permissions("shipments:write")`, which `Carrier` holds for tracking/status updates, allowing `Carrier` to create new manual shipments instead of returning `403 Forbidden`.
- **Object-Level Isolation Verified:** Cross-carrier `GET /shipments/{id}`, `POST /recovery/{id}/carrier-respond`, and `POST /claims/{id}/dispute` all returned `403 Forbidden` when accessed by an unauthorized carrier.
- **Carrier-Only Exception Resolution Verified:** `POST /exceptions/{id}/resolve` returned `403 Forbidden` for `Control Tower Analyst` and `200 OK` for the assigned `Carrier`.
