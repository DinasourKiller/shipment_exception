"""Encrypted Runtime Database Configuration Store.

Supports dynamic multi-engine database configuration (PostgreSQL, SQLite,
MySQL/MariaDB) encrypted at rest with Fernet (AES + HMAC-SHA256) in
`keys/db_config.enc` (gitignored), with `.env` as the bootstrap fallback.
"""

import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
from typing import Any, Dict, Tuple

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.engine import URL

from app.config import get_settings
from app.core.logging import get_logger

logger = get_logger("control_tower.db_config")

_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_ENC_CONFIG_PATH = _ROOT_DIR / "keys" / "db_config.enc"

ALLOWED_DB_TYPES = ("postgresql", "sqlite", "mysql")
ALLOWED_SSL_MODES = ("disable", "allow", "prefer", "require", "verify-ca", "verify-full")


def _get_fernet() -> Fernet:
    """Derive a deterministic 32-byte Fernet key from application SECRET_KEY."""
    settings = get_settings()
    digest = hashlib.sha256(f"bridges-db-cfg-v1:{settings.SECRET_KEY}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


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


def load_runtime_db_config() -> Dict[str, Any]:
    """Load decrypted database configuration if present, else `.env` defaults."""
    defaults = _env_defaults()
    if not _ENC_CONFIG_PATH.exists():
        return defaults
    try:
        encrypted = _ENC_CONFIG_PATH.read_bytes()
        decrypted = _get_fernet().decrypt(encrypted)
        data = json.loads(decrypted.decode("utf-8"))
        db_type = str(data.get("db_type") or "postgresql").lower()
        if db_type not in ALLOWED_DB_TYPES:
            db_type = "postgresql"
        return {
            "db_type": db_type,
            "host": str(data.get("host") if data.get("host") is not None else defaults["host"]),
            "port": int(data.get("port") or defaults["port"]),
            "username": str(data.get("username") if data.get("username") is not None else defaults["username"]),
            "password": str(data.get("password") if data.get("password") is not None else defaults["password"]),
            "database": str(data.get("database") or defaults["database"]),
            "schema_name": str(data.get("schema_name") or defaults["schema_name"]),
            "pool_size": int(data.get("pool_size") or defaults["pool_size"]),
            "max_overflow": int(data.get("max_overflow") if data.get("max_overflow") is not None else defaults["max_overflow"]),
            "pool_timeout": int(data.get("pool_timeout") or defaults["pool_timeout"]),
            "ssl_mode": str(data.get("ssl_mode") or "prefer"),
            "source": "encrypted_store",
        }
    except (InvalidToken, Exception) as exc:
        logger.error("Failed to decrypt %s; falling back to .env defaults: %s", _ENC_CONFIG_PATH, exc)
        return defaults


def save_runtime_db_config(cfg: Dict[str, Any]) -> None:
    """Encrypt and persist database configuration to `keys/db_config.enc`."""
    _ENC_CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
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
    token = _get_fernet().encrypt(json.dumps(payload).encode("utf-8"))
    _ENC_CONFIG_PATH.write_bytes(token)
    try:
        os.chmod(_ENC_CONFIG_PATH, 0o600)
    except OSError:
        pass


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
        if schema_name and schema_name != "public":
            args["server_settings"] = {"search_path": schema_name}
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
