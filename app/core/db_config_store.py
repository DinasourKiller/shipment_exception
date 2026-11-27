"""Encrypted Runtime Database Configuration Store.

Allows System Administrators to configure PostgreSQL connection settings from
the UI without exposing plaintext credentials in responses or relying solely on
`.env` edits. Configuration is encrypted at rest using Fernet (AES-128-CBC +
HMAC-SHA256) with a key derived from `SECRET_KEY` and persisted to
`keys/db_config.enc` (gitignored). `.env` / environment variables serve as the
initial bootstrap fallback when no encrypted override file exists.
"""

import base64
import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.engine import URL

from app.config import get_settings
from app.core.logging import get_logger

logger = get_logger("control_tower.db_config")

_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_ENC_CONFIG_PATH = _ROOT_DIR / "keys" / "db_config.enc"

ALLOWED_SSL_MODES = ("disable", "allow", "prefer", "require", "verify-ca", "verify-full")


def _get_fernet() -> Fernet:
    """Derive a deterministic 32-byte Fernet key from application SECRET_KEY."""
    settings = get_settings()
    digest = hashlib.sha256(f"bridges-db-cfg-v1:{settings.SECRET_KEY}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _env_defaults() -> Dict[str, Any]:
    """Return bootstrap database configuration from environment / .env."""
    settings = get_settings()
    return {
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
        return {
            "host": str(data.get("host") or defaults["host"]),
            "port": int(data.get("port") or defaults["port"]),
            "username": str(data.get("username") or defaults["username"]),
            "password": str(data.get("password") if data.get("password") is not None else defaults["password"]),
            "database": str(data.get("database") or defaults["database"]),
            "schema_name": str(data.get("schema_name") or defaults["schema_name"]),
            "pool_size": int(data.get("pool_size") or defaults["pool_size"]),
            "max_overflow": int(data.get("max_overflow") or defaults["max_overflow"]),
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
        "host": str(cfg["host"]),
        "port": int(cfg["port"]),
        "username": str(cfg["username"]),
        "password": str(cfg["password"]),
        "database": str(cfg["database"]),
        "schema_name": str(cfg.get("schema_name") or "public"),
        "pool_size": int(cfg.get("pool_size") or 10),
        "max_overflow": int(cfg.get("max_overflow") or 20),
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
    """Safely construct an asyncpg SQLAlchemy URL without string interpolation."""
    return URL.create(
        drivername="postgresql+asyncpg",
        username=cfg["username"],
        password=cfg["password"],
        host=cfg["host"],
        port=int(cfg["port"]),
        database=cfg["database"],
    )


def build_connect_args(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Build asyncpg connect_args including SSL mode and search_path."""
    args: Dict[str, Any] = {}
    ssl_mode = str(cfg.get("ssl_mode") or "prefer").lower()
    if ssl_mode == "disable":
        args["ssl"] = False
    elif ssl_mode in ("require", "verify-ca", "verify-full"):
        args["ssl"] = ssl_mode
    schema_name = str(cfg.get("schema_name") or "public").strip()
    if schema_name and schema_name != "public":
        args["server_settings"] = {"search_path": schema_name}
    return args
