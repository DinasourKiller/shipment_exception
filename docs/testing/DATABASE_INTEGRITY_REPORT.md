# TransitIQ — Database Integrity Report

## 1. Schema & Migration Verification
- **Engine:** PostgreSQL 16 (port `5432`, database `shipment_control_tower`).
- **ORM & Migrations:** SQLAlchemy 2.0.59 Async + Alembic 1.20.1.
- **Tables Discovered:** 55 SQLAlchemy tables mapped in `Base.metadata.tables`.
- **Alembic Status:** `alembic current` -> `r8a9b0c1d2e3 (head)`; `alembic check` -> `No new upgrade operations detected.`

## 2. Integrity & Constraint Checks Executed
| Check | Verification Method | Result |
|---|---|---|
| Schema Parity | `alembic check` + startup `assert_schema_ready` | PASS (0 drift) |
| Audit Log Hash Chain | `GET /api/v1/audit/verify` | PASS (`is_valid: true`, `766` records checked, `corrupted_sequence_number: null`) |
| Orphaned Exceptions | `SELECT COUNT(*) FROM shipment_exceptions e LEFT JOIN shipments s ON e.shipment_id=s.id WHERE s.id IS NULL` | PASS (`0` orphans) |
| Orphaned Recovery Plans | `SELECT COUNT(*) FROM recovery_plans r LEFT JOIN shipment_exceptions e ON r.exception_id=e.id WHERE e.id IS NULL` | PASS (`0` orphans) |
| Unique Email Constraint | `POST /api/v1/users` duplicate email | PASS (`409 Conflict`, no duplicate row) |
| Decimal Precision | `POST /api/v1/finance/convert` (`100.00` QAX @ `1.2500` per USD) | PASS (`80.00` USD exact) |
| Auth Brute-Force Tracking | Wrong password login -> `users.failed_login_attempts` | PASS (incremented to `1` in PostgreSQL) |
| Refresh Token Security | `refresh_tokens.token_hash` (SHA-256) + reuse revocation | PASS (reuse revokes token family in DB) |
