"""Encrypted Runtime Database Configuration Store.

Supports dynamic multi-engine database configuration (PostgreSQL, SQLite,
MySQL/MariaDB) encrypted at rest with Fernet (AES + HMAC-SHA256) in
`keys/db_config.enc` (gitignored), with `.env` as the bootstrap fallback.
"""

import importlib.util
import os
from pathlib import Path
from typing import Any, Dict, Tuple

from sqlalchemy.engine import URL

from app.config import get_settings
from app.core.encrypted_store import load_encrypted_json, save_encrypted_json
from app.core.logging import get_logger

logger = get_logger("control_tower.db_config")

_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_ENC_CONFIG_PATH = _ROOT_DIR / "keys" / "db_config.enc"
_PREV_ENC_CONFIG_PATH = _ROOT_DIR / "keys" / "db_config.prev.enc"
_DB_KEY_NAMESPACE = "bridges-db-cfg-v1"

ALLOWED_DB_TYPES = ("postgresql", "sqlite", "mysql")
ALLOWED_SSL_MODES = ("disable", "allow", "prefer", "require", "verify-ca", "verify-full")


def check_driver_available(db_type: str) -> Tuple[bool, str]:
    """Verify the required async SQLAlchemy driver is installed for `db_type`."""
    dt = (db_type or "postgresql").lower()
    if dt == "postgresql":
        if importlib.util.find_spec("asyncpg") is not None:
            return True, "postgresql+asyncpg"
        return False, "Missing driver 'asyncpg' for PostgreSQL."
    if dt == "sqlite":
        if importlib.util.find_spec("aiosqlite") is not None:
            return True, "sqlite+aiosqlite"
        return False, "Missing driver 'aiosqlite' for SQLite."
    if dt == "mysql":
        if importlib.util.find_spec("aiomysql") is not None:
            return True, "mysql+aiomysql"
        if importlib.util.find_spec("asyncmy") is not None:
            return True, "mysql+asyncmy"
        return False, "Missing async MySQL driver ('aiomysql' or 'asyncmy'). Install one on the server to use MySQL."
    return False, f"Unsupported database type '{db_type}'."


def _env_defaults() -> Dict[str, Any]:
    """Return bootstrap database configuration from environment / .env."""
    settings = get_settings()
    return {
        "db_type": "postgresql",
        "host": settings.POSTGRES_SERVER,
        "port": int(settings.POSTGRES_PORT),
        "username": settings.POSTGRES_USER,
        "password": settings.POSTGRES_PASSWORD,
        "database": settings.POSTGRES_DB,
        "schema_name": settings.POSTGRES_SCHEMA or "public",
        "pool_size": int(settings.DATABASE_POOL_SIZE),
        "max_overflow": int(settings.DATABASE_MAX_OVERFLOW),
        "pool_timeout": int(settings.DATABASE_POOL_TIMEOUT),
        "ssl_mode": "prefer",
        "source": "env",
    }


def get_database_config_source() -> str:
    """Choose one configuration source for the application and migrations."""
    source = os.environ.get(
        "TRANSITIQ_DB_CONFIG_SOURCE", "runtime"
    ).strip().lower()

    if source not in ("runtime", "environment"):
        raise RuntimeError(
            "TRANSITIQ_DB_CONFIG_SOURCE must be runtime or environment."
        )

    return source


def load_runtime_db_config() -> Dict[str, Any]:
    """Resolve the database configuration without silently switching targets."""
    defaults = _env_defaults()

    # Explicit isolation mode: never read the encrypted store.
    if get_database_config_source() == "environment":
        return defaults

    if not _ENC_CONFIG_PATH.exists():
        return defaults

    data = load_encrypted_json(_ENC_CONFIG_PATH, _DB_KEY_NAMESPACE)

    # The store exists but cannot be read: fail rather than connect elsewhere.
    if not data:
        raise RuntimeError(
            "The encrypted database configuration exists but could not "
            "be loaded. Restore the correct configuration and encryption "
            "key, or explicitly select environment mode."
        )

    db_type = str(data.get("db_type") or "").strip().lower()

    if db_type not in ALLOWED_DB_TYPES:
        raise RuntimeError("Invalid stored database type.")

    required = (
        "host", "port", "username", "password", "database", "schema_name"
    )

    if any(key not in data or data[key] is None for key in required):
        raise RuntimeError(
            "Stored database configuration is incomplete. "
            "Automatic fallback to a different database is disabled."
        )

    if not str(data["database"]).strip():
        raise RuntimeError("Stored database name is empty.")

    if db_type != "sqlite" and (
        not str(data["host"]).strip()
        or not str(data["username"]).strip()
        or not str(data["schema_name"]).strip()
    ):
        raise RuntimeError("Stored network database target is incomplete.")

    port = int(data["port"])
    if not 1 <= port <= 65535:
        raise RuntimeError("Stored database port is invalid.")

    ssl_mode = str(data.get("ssl_mode") or "prefer").lower()
    if ssl_mode not in ALLOWED_SSL_MODES:
        raise RuntimeError("Stored SSL mode is invalid.")

    return {
        "db_type": db_type,
        "host": str(data["host"]),
        "port": port,
        "username": str(data["username"]),
        "password": str(data["password"]),
        "database": str(data["database"]),
        "schema_name": str(data["schema_name"]),
        "pool_size": int(data.get("pool_size") or defaults["pool_size"]),
        "max_overflow": int(
            data["max_overflow"]
            if data.get("max_overflow") is not None
            else defaults["max_overflow"]
        ),
        "pool_timeout": int(data.get("pool_timeout") or defaults["pool_timeout"]),
        "ssl_mode": ssl_mode,
        "source": "encrypted_store",
    }


def save_runtime_db_config(cfg: Dict[str, Any]) -> None:
    """Encrypt and persist database configuration to `keys/db_config.enc`."""
    if get_database_config_source() != "runtime":
        raise RuntimeError(
            "Encrypted configuration writes are disabled in environment mode."
        )

    payload = {
        "db_type": str(cfg.get("db_type") or "postgresql").lower(),
        "host": str(cfg.get("host") or ""),
        "port": int(cfg.get("port") or 5432),
        "username": str(cfg.get("username") or ""),
        "password": str(cfg.get("password") or ""),
        "database": str(cfg["database"]),
        "schema_name": str(cfg.get("schema_name") or "public"),
        "pool_size": int(cfg.get("pool_size") or 10),
        "max_overflow": int(cfg.get("max_overflow") if cfg.get("max_overflow") is not None else 20),
        "pool_timeout": int(cfg.get("pool_timeout") or 30),
        "ssl_mode": str(cfg.get("ssl_mode") or "prefer"),
    }
    save_encrypted_json(_ENC_CONFIG_PATH, _DB_KEY_NAMESPACE, payload)


def has_rollback_db_config() -> bool:
    """Return True if a previous encrypted database configuration snapshot exists."""
    return _PREV_ENC_CONFIG_PATH.exists()


def load_rollback_db_config() -> Dict[str, Any] | None:
    """Load the previous database configuration snapshot if present."""
    if not _PREV_ENC_CONFIG_PATH.exists():
        return None
    return load_encrypted_json(_PREV_ENC_CONFIG_PATH, _DB_KEY_NAMESPACE)


def activate_runtime_db_config(new_cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Persist previous config for rollback and save new validated config for restart activation."""
    from datetime import datetime, timezone

    if get_database_config_source() != "runtime":
        raise RuntimeError(
            "Restart-based runtime database activation is disabled when TRANSITIQ_DB_CONFIG_SOURCE=environment."
        )
    current = load_runtime_db_config()
    now_iso = datetime.now(timezone.utc).isoformat()
    prev_payload = {
        k: current.get(k)
        for k in (
            "db_type", "host", "port", "username", "password", "database",
            "schema_name", "pool_size", "max_overflow", "pool_timeout", "ssl_mode",
        )
    }
    prev_payload["activated_at"] = now_iso
    save_encrypted_json(_PREV_ENC_CONFIG_PATH, _DB_KEY_NAMESPACE, prev_payload)
    save_runtime_db_config(new_cfg)
    return {"activated_at": now_iso, "previous_database": current.get("database"), "target_database": new_cfg.get("database")}


def rollback_runtime_db_config() -> Dict[str, Any]:
    """Restore the previous encrypted database configuration for restart activation."""
    if get_database_config_source() != "runtime":
        raise RuntimeError(
            "Database rollback is disabled when TRANSITIQ_DB_CONFIG_SOURCE=environment."
        )
    prev = load_rollback_db_config()
    if not prev:
        raise RuntimeError("No previous database configuration snapshot is available for rollback.")
    save_runtime_db_config(prev)
    try:
        _PREV_ENC_CONFIG_PATH.unlink(missing_ok=True)
    except Exception:
        pass
    return prev


def build_async_db_url(cfg: Dict[str, Any]) -> URL:
    """Safely construct an async SQLAlchemy URL for the configured db_type."""
    db_type = str(cfg.get("db_type") or "postgresql").lower()
    ok, driver_or_err = check_driver_available(db_type)
    if not ok:
        raise RuntimeError(driver_or_err)

    if db_type == "sqlite":
        raw_path = str(cfg["database"]).strip()
        if raw_path != ":memory:":
            db_path = Path(raw_path)
            if not db_path.is_absolute():
                db_path = _ROOT_DIR / db_path
            db_path.parent.mkdir(parents=True, exist_ok=True)
            raw_path = db_path.as_posix()
        return URL.create(drivername=driver_or_err, database=raw_path)

    return URL.create(
        drivername=driver_or_err,
        username=cfg.get("username") or None,
        password=cfg.get("password") or None,
        host=cfg.get("host") or "localhost",
        port=int(cfg.get("port") or (3306 if db_type == "mysql" else 5432)),
        database=cfg["database"],
    )


def build_connect_args(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Build dialect-specific connect_args including SSL mode and search_path."""
    db_type = str(cfg.get("db_type") or "postgresql").lower()
    args: Dict[str, Any] = {}
    if db_type == "sqlite":
        return args

    ssl_mode = str(cfg.get("ssl_mode") or "prefer").lower()
    if db_type == "postgresql":
        if ssl_mode == "disable":
            args["ssl"] = False
        elif ssl_mode in ("require", "verify-ca", "verify-full"):
            args["ssl"] = ssl_mode
        schema_name = str(cfg.get("schema_name") or "public").strip()
        if not schema_name or "\x00" in schema_name:
            raise ValueError("Invalid PostgreSQL schema name.")

        # Explicitly select the intended schema, including public.
        # Quote as one identifier rather than a search-path list.
        quoted_schema = '"' + schema_name.replace('"', '""') + '"'
        args["server_settings"] = {"search_path": quoted_schema}
    return args


def is_same_database_target(a: Dict[str, Any], b: Dict[str, Any]) -> bool:
    """Return True if two configs point to the same logical database."""
    ta = str(a.get("db_type") or "postgresql").lower()
    tb = str(b.get("db_type") or "postgresql").lower()
    if ta != tb:
        return False
    if ta == "sqlite":
        return str(a.get("database", "")).strip() == str(b.get("database", "")).strip()
    return (
        str(a.get("host", "")).strip().lower() == str(b.get("host", "")).strip().lower()
        and int(a.get("port") or 0) == int(b.get("port") or 0)
        and str(a.get("database", "")).strip() == str(b.get("database", "")).strip()
        and str(a.get("schema_name", "public")).strip() == str(b.get("schema_name", "public")).strip()
    )
