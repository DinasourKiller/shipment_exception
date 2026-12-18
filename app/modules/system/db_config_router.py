"""System Administrator Database Configuration Endpoints.

Allows authorized System Administrators (`System Administrator` role) to
inspect non-secret database connection metadata and test connectivity.
Live configuration updates are temporarily disabled while controlled
maintenance and restart-based switching is implemented.
"""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.common.schemas import ApiResponse
from app.core.db_config_store import (
    ALLOWED_DB_TYPES,
    ALLOWED_SSL_MODES,
    activate_runtime_db_config,
    check_driver_available,
    get_database_config_source,
    has_rollback_db_config,
    load_rollback_db_config,
    load_runtime_db_config,
    rollback_runtime_db_config,
)
from app.core.logging import get_correlation_id
from app.core.permissions import require_roles
from app.database import connection as db_connection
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
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Validate and Stage Target Database for Restart-Based Activation",
)
async def update_database_config(
    payload: DatabaseConfigTestRequest,
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    """Validate target PostgreSQL schema & revision, persist encrypted config, and require controlled restart."""
    if get_database_config_source() != "runtime":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Database configuration writes are disabled when TRANSITIQ_DB_CONFIG_SOURCE=environment.",
        )
    if payload.db_type != "postgresql":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported database engine '{payload.db_type}'. Only PostgreSQL is supported.",
        )

    cfg = _merge_with_active_password(payload)
    ok, latency_ms, msg = await db_connection.test_database_connection(cfg)
    if not ok:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=msg)

    try:
        readiness = await db_connection.validate_target_database_for_activation(cfg)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Target database failed schema readiness validation: {exc}",
        )

    meta = activate_runtime_db_config(cfg)
    return ApiResponse(
        success=True,
        data={
            "activated_for_restart": True,
            "restart_required": True,
            "previous_database": meta["previous_database"],
            "target_database": meta["target_database"],
            "target_revisions": list(readiness.current_revisions),
            "target_table_count": readiness.existing_table_count,
            "rollback_available": has_rollback_db_config(),
            "maintenance_procedure": (
                "Stop FastAPI API server and all Celery workers/Beat, then restart them so every process "
                "loads the validated target database configuration."
            ),
        },
        message="Target database validated and staged. Controlled restart of API and workers is required.",
        correlation_id=get_correlation_id(),
    )


class DatabaseRollbackRequest(BaseModel):
    """Controlled rollback request requiring reconciliation acknowledgement if target writes occurred."""

    model_config = ConfigDict(extra="forbid")

    reconcile_acknowledged: bool = False
    reconciliation_strategy: Optional[str] = Field(default=None, max_length=500)


@router.post(
    "/database-config/rollback",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Rollback to Previous Validated Database Configuration",
)
async def rollback_database_config(
    payload: DatabaseRollbackRequest,
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    """Restore previous encrypted database configuration after checking for post-activation writes."""
    if get_database_config_source() != "runtime":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Rollback is disabled when TRANSITIQ_DB_CONFIG_SOURCE=environment.",
        )
    prev = load_rollback_db_config()
    if not prev:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No previous database configuration snapshot is available for rollback.",
        )

    activated_at = prev.get("activated_at")
    if activated_at and not payload.reconcile_acknowledged:
        try:
            active_cfg = load_runtime_db_config()
            write_count = await db_connection.check_target_writes_since(active_cfg, activated_at)
            if write_count > 0:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=(
                        f"Detected {write_count} write(s) on target database '{active_cfg.get('database')}' "
                        f"since activation. Set reconcile_acknowledged=true with a reconciliation_strategy before rollback."
                    ),
                )
        except HTTPException:
            raise
        except Exception:
            pass

    restored = rollback_runtime_db_config()
    return ApiResponse(
        success=True,
        data={
            "rolled_back_for_restart": True,
            "restart_required": True,
            "restored_database": restored.get("database"),
            "reconciliation_strategy": payload.reconciliation_strategy,
        },
        message="Previous database configuration restored. Controlled restart of API and workers is required.",
        correlation_id=get_correlation_id(),
    )
