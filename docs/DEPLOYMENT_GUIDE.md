# TransitIQ — Deployment, Backup & Rollback Guide

## 1. Prerequisites
- Docker & Docker Compose v2
- PostgreSQL 16 (or managed PostgreSQL 16+ instance)
- Redis 7+
- Strong non-default environment secrets (never commit `.env` or `keys/`):
  - `POSTGRES_USER` (default `control_tower_app`)
  - `POSTGRES_PASSWORD` (non-default)
  - `SECRET_KEY` (minimum 32 random chars)
  - `MENDIX_API_KEY` (non-default)
  - `COOKIE_SECURE=True` (required when `ENVIRONMENT=production`)
  - `TRANSITIQ_DB_CONFIG_SOURCE=environment` (or `runtime` for encrypted DB switching)

## 2. Container Deployment (Docker Compose)
```bash
docker compose config --quiet
docker compose build
docker compose up -d
```
Services started:
- `postgres` (PostgreSQL 16, `pg_isready` healthcheck)
- `redis` (Redis 7 AOF persistence, `redis-cli ping` healthcheck)
- `api` (runs `alembic upgrade head` via `docker-entrypoint.sh`, then `uvicorn app.main:app` with `assert_schema_ready`)
- `notification_critical_worker` (`notifications.critical` queue)
- `notification_email_worker` (`notifications.email,notifications.retry` queues)
- `notification_worker` (`notifications.standard` queue)
- `notification_scheduler` (Celery Beat)
- `ollama` (local LLM inference)

## 3. Backup Procedure
Back up **all four** state layers together before upgrades or DB switches:
1. **PostgreSQL database:**
   ```bash
   pg_dump -h <host> -p <port> -U <user> -Fc -f backup_$(date +%Y%m%d_%H%M%S).dump <db_name>
   ```
2. **Encryption keys:** `keys/` (`db_config.enc`, `db_config.prev.enc`, JWT/Fernet keys)
3. **Uploaded documents & ML artifacts:** `storage/`
4. **PostgreSQL roles & grants:** `pg_dumpall --roles-only`

## 4. Restart-Based Database Activation & Rollback
1. Validate & stage target PostgreSQL database via `PUT /api/v1/system/database-config` (`TRANSITIQ_DB_CONFIG_SOURCE=runtime` required; target must pass `assert_schema_ready` at head `r8a9b0c1d2e3`).
2. Stop FastAPI and all Celery workers/Beat, then restart all processes so every process loads the new active database.
3. To roll back: call `POST /api/v1/system/database-config/rollback`. If writes occurred on the target since activation (`system_audit_logs`), the API returns `409 Conflict` until `reconcile_acknowledged=true` and `reconciliation_strategy` are explicitly provided. Restart all API/worker processes after rollback.
