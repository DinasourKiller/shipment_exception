"""System Administrator Database Configuration Endpoints.

Allows authorized System Administrators (`System Administrator` role) to
inspect non-secret database connection metadata, test connectivity across
supported SQL dialects (PostgreSQL, SQLite, MySQL/MariaDB), migrate existing
data automatically when switching databases, and hot-reload the live pool.
"""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.db_config_store import (
    ALLOWED_DB_TYPES,
    ALLOWED_SSL_MODES,
    check_driver_available,
    is_same_database_target,
    load_runtime_db_config,
    save_runtime_db_config,
)
from app.core.db_migrator import migrate_database_data
from app.core.logging import get_correlation_id
from app.core.permissions import require_roles
from app.database import connection as db_connection
from app.modules.audit.service import AuditService
from app.modules.authentication.models import User

router = APIRouter(prefix="/system", tags=["System Configuration"])

_HOST_PATTERN = r"^[A-Za-z0-9.\-:]+$"
_IDENT_PATTERN = r"^[A-Za-z0-9_.\-/\\:]+$"


class DatabaseConfigResponse(BaseModel):
    """Non-secret database configuration metadata returned to System Admins."""

    db_type: str
    host: str
    port: int
    database: str
    schema_name: str
    username: str
    password_configured: bool
    pool_size: int
    max_overflow: int
    pool_timeout: int
    ssl_mode: str
    source: str
    connected: bool
    migrated_tables: int = 0
    migrated_rows: int = 0


class DatabaseConfigTestRequest(BaseModel):
    """Strict schema for testing or updating database connection settings."""

    model_config = ConfigDict(extra="forbid")

    db_type: Literal["postgresql", "sqlite", "mysql"] = "postgresql"
    host: str = Field(default="localhost", max_length=255)
    port: int = Field(default=5432, ge=1, le=65535)
    database: str = Field(..., min_length=1, max_length=255, pattern=_IDENT_PATTERN)
    schema_name: str = Field(default="public", min_length=1, max_length=64, pattern=_IDENT_PATTERN)
    username: str = Field(default="", max_length=64)
    password: Optional[str] = Field(default=None, max_length=256)
    pool_size: int = Field(default=10, ge=1, le=100)
    max_overflow: int = Field(default=20, ge=0, le=200)
    pool_timeout: int = Field(default=30, ge=5, le=120)
    ssl_mode: Literal["disable", "allow", "prefer", "require", "verify-ca", "verify-full"] = "prefer"
    migrate_data: bool = True

    @field_validator("host", "database", "schema_name", "username", mode="before")
    @classmethod
    def strip_strings(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v

    @model_validator(mode="after")
    def validate_by_db_type(self) -> "DatabaseConfigTestRequest":
        if self.db_type == "sqlite":
            if ".." in self.database:
                raise ValueError("SQLite database path cannot contain '..' traversal segments.")
        else:
            import re

            if not self.host or not re.match(_HOST_PATTERN, self.host):
                raise ValueError("A valid database host is required for network databases.")
            if not self.username:
                raise ValueError("Database username is required.")
        return self


class DatabaseTestResult(BaseModel):
    """Result of a diagnostic database handshake."""

    success: bool
    latency_ms: float
    message: str


def _merge_with_active_password(payload: DatabaseConfigTestRequest) -> dict:
    """Resolve effective config, preserving stored password when input is blank."""
    current = load_runtime_db_config()
    if payload.db_type == "sqlite":
        effective_password = ""
    elif payload.password is not None and payload.password != "":
        effective_password = payload.password
    elif payload.db_type == current.get("db_type", "postgresql"):
        effective_password = current["password"]
    else:
        effective_password = ""

    return {
        "db_type": payload.db_type if payload.db_type in ALLOWED_DB_TYPES else "postgresql",
        "host": payload.host,
        "port": payload.port,
        "database": payload.database,
        "schema_name": payload.schema_name,
        "username": payload.username,
        "password": effective_password,
        "pool_size": payload.pool_size,
        "max_overflow": payload.max_overflow,
        "pool_timeout": payload.pool_timeout,
        "ssl_mode": payload.ssl_mode if payload.ssl_mode in ALLOWED_SSL_MODES else "prefer",
    }


@router.get(
    "/database-config",
    response_model=ApiResponse[DatabaseConfigResponse],
    status_code=status.HTTP_200_OK,
    summary="Get non-secret database connection configuration",
)
async def get_database_config(
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[DatabaseConfigResponse]:
    cfg = load_runtime_db_config()
    ok, _ = await db_connection.check_database_health()
    return ApiResponse(
        success=True,
        data=DatabaseConfigResponse(
            db_type=cfg.get("db_type", "postgresql"),
            host=cfg["host"],
            port=cfg["port"],
            database=cfg["database"],
            schema_name=cfg["schema_name"],
            username=cfg["username"],
            password_configured=bool(cfg.get("password")),
            pool_size=cfg["pool_size"],
            max_overflow=cfg["max_overflow"],
            pool_timeout=cfg["pool_timeout"],
            ssl_mode=cfg.get("ssl_mode", "prefer"),
            source=cfg.get("source", "env"),
            connected=ok,
        ),
        message="Database configuration retrieved.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/database-config/test",
    response_model=ApiResponse[DatabaseTestResult],
    status_code=status.HTTP_200_OK,
    summary="Test database connectivity without saving",
)
async def test_database_config(
    payload: DatabaseConfigTestRequest,
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[DatabaseTestResult]:
    driver_ok, driver_msg = check_driver_available(payload.db_type)
    if not driver_ok:
        return ApiResponse(
            success=True,
            data=DatabaseTestResult(success=False, latency_ms=0.0, message=driver_msg),
            message=driver_msg,
            correlation_id=get_correlation_id(),
        )

    cfg = _merge_with_active_password(payload)
    ok, latency_ms, msg = await db_connection.test_database_connection(cfg)
    return ApiResponse(
        success=True,
        data=DatabaseTestResult(success=ok, latency_ms=latency_ms, message=msg),
        message=msg,
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/database-config",
    response_model=ApiResponse[DatabaseConfigResponse],
    status_code=status.HTTP_200_OK,
    summary="Encrypt, migrate data (if target changed), save, and hot-reload DB connection",
)
async def update_database_config(
    payload: DatabaseConfigTestRequest,
    request: Request,
    session: AsyncSession = Depends(db_connection.get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[DatabaseConfigResponse]:
    driver_ok, driver_msg = check_driver_available(payload.db_type)
    if not driver_ok:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=driver_msg)

    previous = load_runtime_db_config()
    cfg = _merge_with_active_password(payload)

    # 1. Verify target database is reachable before migrating or saving
    ok, latency_ms, msg = await db_connection.test_database_connection(cfg)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Connection verification failed; configuration not saved ({msg}).",
        )

    # 2. If switching to a different database target, create schema & migrate existing rows
    migrated_tables = 0
    migrated_rows = 0
    if payload.migrate_data and not is_same_database_target(previous, cfg):
        try:
            migrated_tables, migrated_rows = await migrate_database_data(
                db_connection.async_engine,
                cfg,
            )
        except Exception as mig_exc:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Data migration to target database failed ({type(mig_exc).__name__}). Active database unchanged.",
            )

    # 3. Persist encrypted config & hot-swap live engine
    save_runtime_db_config(cfg)
    await db_connection.reconfigure_database_engine(cfg)

    # 4. Audit log without any secret/password fields
    try:
        audit_service = AuditService(session=session)
        await audit_service.log_event(
            actor=current_user,
            action="DATABASE_CONFIG_UPDATED",
            resource_type="SYSTEM_CONFIG",
            resource_id=cfg["db_type"],
            state_before={
                "db_type": previous.get("db_type", "postgresql"),
                "host": previous["host"],
                "port": previous["port"],
                "database": previous["database"],
                "schema_name": previous["schema_name"],
            },
            state_after={
                "db_type": cfg["db_type"],
                "host": cfg["host"],
                "port": cfg["port"],
                "database": cfg["database"],
                "schema_name": cfg["schema_name"],
                "migrated_tables": migrated_tables,
                "migrated_rows": migrated_rows,
            },
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
            correlation_id=get_correlation_id(),
        )
    except Exception:
        pass

    migration_note = (
        f" Migrated {migrated_rows} rows across {migrated_tables} tables."
        if migrated_rows > 0
        else (" Target schema initialized." if not is_same_database_target(previous, cfg) else "")
    )
    return ApiResponse(
        success=True,
        data=DatabaseConfigResponse(
            db_type=cfg["db_type"],
            host=cfg["host"],
            port=cfg["port"],
            database=cfg["database"],
            schema_name=cfg["schema_name"],
            username=cfg["username"],
            password_configured=bool(cfg.get("password")),
            pool_size=cfg["pool_size"],
            max_overflow=cfg["max_overflow"],
            pool_timeout=cfg["pool_timeout"],
            ssl_mode=cfg["ssl_mode"],
            source="encrypted_store",
            connected=True,
            migrated_tables=migrated_tables,
            migrated_rows=migrated_rows,
        ),
        message=f"Database configuration encrypted and applied ({latency_ms}ms handshake).{migration_note}",
        correlation_id=get_correlation_id(),
    )
