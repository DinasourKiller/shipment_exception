"""System Administrator Database Configuration Endpoints.

Allows authorized System Administrators (`admin` role) to inspect non-secret
PostgreSQL connection metadata, test connectivity, and update encrypted runtime
database configuration from the frontend UI without exposing passwords.
"""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.db_config_store import (
    ALLOWED_SSL_MODES,
    load_runtime_db_config,
    save_runtime_db_config,
)
from app.core.logging import get_correlation_id
from app.core.permissions import require_roles
from app.database.connection import (
    check_database_health,
    get_db_session,
    reconfigure_database_engine,
    test_database_connection,
)
from app.modules.audit.service import AuditService
from app.modules.authentication.models import User

router = APIRouter(prefix="/system", tags=["System Configuration"])

_HOST_PATTERN = r"^[A-Za-z0-9.\-:]+$"
_IDENT_PATTERN = r"^[A-Za-z0-9_.-]+$"


class DatabaseConfigResponse(BaseModel):
    """Non-secret database configuration metadata returned to System Admins."""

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


class DatabaseConfigTestRequest(BaseModel):
    """Strict schema for testing or updating PostgreSQL connection settings."""

    model_config = ConfigDict(extra="forbid")

    host: str = Field(..., min_length=1, max_length=255, pattern=_HOST_PATTERN)
    port: int = Field(default=5432, ge=1, le=65535)
    database: str = Field(..., min_length=1, max_length=64, pattern=_IDENT_PATTERN)
    schema_name: str = Field(default="public", min_length=1, max_length=64, pattern=_IDENT_PATTERN)
    username: str = Field(..., min_length=1, max_length=64, pattern=_IDENT_PATTERN)
    password: Optional[str] = Field(default=None, max_length=256)
    pool_size: int = Field(default=10, ge=1, le=100)
    max_overflow: int = Field(default=20, ge=0, le=200)
    pool_timeout: int = Field(default=30, ge=5, le=120)
    ssl_mode: Literal["disable", "allow", "prefer", "require", "verify-ca", "verify-full"] = "prefer"

    @field_validator("host", "database", "schema_name", "username", mode="before")
    @classmethod
    def strip_strings(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v


class DatabaseTestResult(BaseModel):
    """Result of a diagnostic PostgreSQL handshake."""

    success: bool
    latency_ms: float
    message: str


def _merge_with_active_password(payload: DatabaseConfigTestRequest) -> dict:
    """Resolve effective config, preserving stored password when input is blank."""
    current = load_runtime_db_config()
    effective_password = payload.password if (payload.password is not None and payload.password != "") else current["password"]
    return {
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
    summary="Get non-secret PostgreSQL connection configuration",
)
async def get_database_config(
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[DatabaseConfigResponse]:
    cfg = load_runtime_db_config()
    ok, _ = await check_database_health()
    return ApiResponse(
        success=True,
        data=DatabaseConfigResponse(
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
    summary="Test PostgreSQL connectivity without saving",
)
async def test_database_config(
    payload: DatabaseConfigTestRequest,
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[DatabaseTestResult]:
    cfg = _merge_with_active_password(payload)
    ok, latency_ms, msg = await test_database_connection(cfg)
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
    summary="Encrypt, save, and hot-reload PostgreSQL connection configuration",
)
async def update_database_config(
    payload: DatabaseConfigTestRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[DatabaseConfigResponse]:
    previous = load_runtime_db_config()
    cfg = _merge_with_active_password(payload)

    # Verify target database is reachable before committing encrypted config
    ok, latency_ms, msg = await test_database_connection(cfg)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Connection verification failed; configuration not saved ({msg}).",
        )

    save_runtime_db_config(cfg)
    await reconfigure_database_engine(cfg)

    # Record audit log without any secret/password fields
    try:
        audit_service = AuditService(session=session)
        await audit_service.log_event(
            actor=current_user,
            action="DATABASE_CONFIG_UPDATED",
            resource_type="SYSTEM_CONFIG",
            resource_id="postgresql",
            state_before={
                "host": previous["host"],
                "port": previous["port"],
                "database": previous["database"],
                "schema_name": previous["schema_name"],
                "ssl_mode": previous.get("ssl_mode", "prefer"),
            },
            state_after={
                "host": cfg["host"],
                "port": cfg["port"],
                "database": cfg["database"],
                "schema_name": cfg["schema_name"],
                "ssl_mode": cfg["ssl_mode"],
            },
            ip_address=request.client.host if request.client else None,
            user_agent=request.headers.get("user-agent"),
            correlation_id=get_correlation_id(),
        )
    except Exception:
        pass

    return ApiResponse(
        success=True,
        data=DatabaseConfigResponse(
            host=cfg["host"],
            port=cfg["port"],
            database=cfg["database"],
            schema_name=cfg["schema_name"],
            username=cfg["username"],
            password_configured=True,
            pool_size=cfg["pool_size"],
            max_overflow=cfg["max_overflow"],
            pool_timeout=cfg["pool_timeout"],
            ssl_mode=cfg["ssl_mode"],
            source="encrypted_store",
            connected=True,
        ),
        message=f"Database configuration encrypted and applied ({latency_ms}ms handshake).",
        correlation_id=get_correlation_id(),
    )
