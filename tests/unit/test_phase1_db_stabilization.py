"""Phase 1 — Backend & Database Stabilization Regression Tests."""

import pytest
from fastapi import HTTPException

from app.core import db_config_store
from app.core.db_config_store import (
    activate_runtime_db_config,
    get_database_config_source,
    has_rollback_db_config,
    load_runtime_db_config,
    rollback_runtime_db_config,
    save_runtime_db_config,
)
from app.core.db_migrator import migrate_database_data
from app.database.connection import (
    reconfigure_database_engine,
    validate_target_database_for_activation,
)
from app.modules.system import db_config_router
from app.modules.system.db_config_router import (
    DatabaseConfigTestRequest,
    DatabaseRollbackRequest,
    rollback_database_config,
    update_database_config,
)


@pytest.mark.asyncio
async def test_runtime_engine_switching_is_blocked():
    with pytest.raises(RuntimeError, match="Runtime database engine switching is disabled"):
        await reconfigure_database_engine({"db_type": "postgresql", "database": "other"})


@pytest.mark.asyncio
async def test_runtime_row_by_row_migration_is_blocked():
    with pytest.raises(RuntimeError):
        await migrate_database_data(None, None)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_unsupported_database_engine_activation_rejected():
    with pytest.raises(ValueError, match="Only PostgreSQL is supported"):
        await validate_target_database_for_activation({"db_type": "sqlite", "database": ":memory:"})


def test_invalid_db_config_source_rejected(monkeypatch):
    monkeypatch.setenv("TRANSITIQ_DB_CONFIG_SOURCE", "invalid_source")
    with pytest.raises(RuntimeError, match="TRANSITIQ_DB_CONFIG_SOURCE"):
        get_database_config_source()


def test_activate_and_rollback_runtime_db_config(monkeypatch, tmp_path):
    enc_path = tmp_path / "db_config.enc"
    prev_path = tmp_path / "db_config.prev.enc"
    monkeypatch.setattr(db_config_store, "_ENC_CONFIG_PATH", enc_path)
    monkeypatch.setattr(db_config_store, "_PREV_ENC_CONFIG_PATH", prev_path)
    monkeypatch.setenv("TRANSITIQ_DB_CONFIG_SOURCE", "runtime")

    initial = {
        "db_type": "postgresql",
        "host": "localhost",
        "port": 5432,
        "username": "postgres",
        "password": "secret",
        "database": "Shipment",
        "schema_name": "public",
    }
    target = {
        "db_type": "postgresql",
        "host": "localhost",
        "port": 5432,
        "username": "postgres",
        "password": "secret",
        "database": "ShipmentTarget",
        "schema_name": "public",
    }

    save_runtime_db_config(initial)
    assert not has_rollback_db_config()

    meta = activate_runtime_db_config(target)
    assert meta["previous_database"] == "Shipment"
    assert meta["target_database"] == "ShipmentTarget"
    assert has_rollback_db_config()
    assert load_runtime_db_config()["database"] == "ShipmentTarget"

    restored = rollback_runtime_db_config()
    assert restored["database"] == "Shipment"
    assert not has_rollback_db_config()
    assert load_runtime_db_config()["database"] == "Shipment"


@pytest.mark.asyncio
async def test_update_database_config_guards(monkeypatch):
    payload = DatabaseConfigTestRequest(db_type="postgresql", username="postgres", database="ShipmentTarget")

    monkeypatch.setenv("TRANSITIQ_DB_CONFIG_SOURCE", "environment")
    with pytest.raises(HTTPException) as exc_env:
        await update_database_config(payload, current_user=None)  # type: ignore[arg-type]
    assert exc_env.value.status_code == 409

    monkeypatch.setenv("TRANSITIQ_DB_CONFIG_SOURCE", "runtime")
    sqlite_payload = DatabaseConfigTestRequest(db_type="sqlite", database="test.db")
    with pytest.raises(HTTPException) as exc_pg:
        await update_database_config(sqlite_payload, current_user=None)  # type: ignore[arg-type]
    assert exc_pg.value.status_code == 400


@pytest.mark.asyncio
async def test_rollback_database_config_write_conflict_guard(monkeypatch, tmp_path):
    enc_path = tmp_path / "db_config.enc"
    prev_path = tmp_path / "db_config.prev.enc"
    monkeypatch.setattr(db_config_store, "_ENC_CONFIG_PATH", enc_path)
    monkeypatch.setattr(db_config_store, "_PREV_ENC_CONFIG_PATH", prev_path)
    monkeypatch.setenv("TRANSITIQ_DB_CONFIG_SOURCE", "runtime")

    save_runtime_db_config({"db_type": "postgresql", "host": "localhost", "port": 5432, "username": "postgres", "password": "secret", "database": "Shipment"})
    activate_runtime_db_config({"db_type": "postgresql", "host": "localhost", "port": 5432, "username": "postgres", "password": "secret", "database": "ShipmentTarget"})

    async def fake_write_count(cfg, since_iso):
        return 3

    monkeypatch.setattr(db_config_router.db_connection, "check_target_writes_since", fake_write_count)

    with pytest.raises(HTTPException) as exc_conflict:
        await rollback_database_config(DatabaseRollbackRequest(reconcile_acknowledged=False), current_user=None)  # type: ignore[arg-type]
    assert exc_conflict.value.status_code == 409

    resp = await rollback_database_config(
        DatabaseRollbackRequest(reconcile_acknowledged=True, reconciliation_strategy="manual_replay"),
        current_user=None,  # type: ignore[arg-type]
    )
    assert resp.success is True
    assert resp.data["restored_database"] == "Shipment"
    assert resp.data["restart_required"] is True
    assert load_runtime_db_config()["database"] == "Shipment"
