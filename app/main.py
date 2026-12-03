"""Shipment Exception Control Tower - Main Application Entrypoint.

Initializes FastAPI application with middleware, exception handlers,
lifespan events, and core monitoring endpoints.
"""

import hmac
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import AsyncGenerator

from fastapi import FastAPI, Request, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import BaseHTTPMiddleware

from app.common.constants import CORRELATION_ID_HEADER
from app.common.schemas import ApiResponse, HealthStatus
from app.config import get_settings
from app.core.ai_config_store import apply_ai_config_to_settings, load_runtime_ai_config
from app.core.exceptions import (
    AppException,
    UnauthorizedException,
    app_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from app.core.jwt import decode_access_token
from app.core.logging import (
    get_correlation_id,
    get_logger,
    set_correlation_id,
    setup_logging,
)
from app.core.rate_limit import RequestProtectionMiddleware
from app.database.connection import check_database_health
from app.integrations.mendix.sandbox import sandbox_router
from app.modules.ai.router import router as ai_router
from app.modules.analytics.router import router as analytics_router
from app.modules.audit.router import router as audit_router
from app.modules.authentication.router import router as auth_router
from app.modules.claims.router import router as claims_router
from app.modules.delivery.router import router as delivery_router
from app.modules.exceptions.router import router as exceptions_router
from app.modules.geofence.router import router as geofence_router
from app.modules.impact.router import router as impact_router
from app.modules.notifications.router import router as notifications_router
from app.modules.realtime.router import router as realtime_router
from app.modules.recovery.router import router as recovery_router
from app.modules.resources.router import router as resources_router
from app.modules.roles.router import router as roles_router
from app.modules.shipments.router import router as shipments_router
from app.modules.sla.router import router as sla_router
from app.modules.system.ai_config_router import router as ai_config_router
from app.modules.system.db_config_router import router as db_config_router
from app.modules.tracking.router import router as tracking_router
from app.modules.users.router import router as users_router
from app.modules.webhooks.router import router as webhooks_router

settings = get_settings()
logger = get_logger("control_tower.main")


class CorrelationIdMiddleware(BaseHTTPMiddleware):
    """Middleware to inject or propagate request correlation IDs and measure request latency."""

    async def dispatch(self, request: Request, call_next) -> Response:
        # Extract existing correlation ID or generate new UUID4
        correlation_id = request.headers.get(CORRELATION_ID_HEADER) or uuid.uuid4().hex
        set_correlation_id(correlation_id)

        start_time = time.perf_counter()

        response = await call_next(request)

        process_time_ms = round((time.perf_counter() - start_time) * 1000, 2)
        response.headers[CORRELATION_ID_HEADER] = correlation_id
        response.headers["X-Response-Time-Ms"] = str(process_time_ms)

        # Do not log healthcheck polling in access log to keep logs clean
        if not request.url.path.startswith("/health"):
            logger.info(
                f"{request.method} {request.url.path} returned {response.status_code} in {process_time_ms}ms"
            )

        return response


PUBLIC_API_PATHS = {
    "/api/v1/auth/login",
    "/api/v1/auth/register",
    "/api/v1/auth/refresh",
    "/api/v1/auth/logout",
    "/api/v1/auth/roles",
    "/api/v1/auth/system-status",
    "/api/v1/auth/initialize-admin",
    "/api/v1/auth/forgot-password",
    "/api/v1/auth/reset-password",
    "/api/v1/auth/sso/providers",
    "/api/v1/auth/sso/authorize",
    "/api/v1/auth/sso/callback",
    "/api/v1/docs",
    "/api/v1/redoc",
    "/api/v1/openapi.json",
    "/api/v1/ping",
    "/mock/mendix/health",
}


class DenyByDefaultAuthMiddleware(BaseHTTPMiddleware):
    """Enforces deny-by-default JWT authentication on all protected API and sandbox routes."""

    async def dispatch(self, request: Request, call_next) -> Response:
        if request.method == "OPTIONS":
            return await call_next(request)

        path = request.url.path
        is_protected_prefix = path.startswith(settings.API_V1_PREFIX) or path.startswith("/mock/mendix")
        if is_protected_prefix and path not in PUBLIC_API_PATHS:
            if path.startswith(f"{settings.API_V1_PREFIX}/mock/mendix"):
                api_key = request.headers.get("X-API-Key") or ""
                if settings.MENDIX_API_KEY and hmac.compare_digest(api_key, settings.MENDIX_API_KEY):
                    return await call_next(request)
            auth_header = request.headers.get("Authorization") or ""
            if not auth_header.startswith("Bearer ") or not auth_header[7:].strip():
                return JSONResponse(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    content={
                        "success": False,
                        "error": {
                            "code": "UNAUTHORIZED",
                            "message": "Authentication token is required (deny-by-default).",
                        },
                    },
                )
            token = auth_header.split(" ", 1)[1].strip()
            try:
                decode_access_token(token)
            except UnauthorizedException as exc:
                return JSONResponse(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    content={
                        "success": False,
                        "error": {
                            "code": "UNAUTHORIZED",
                            "message": exc.message,
                        },
                    },
                )
            except Exception:
                return JSONResponse(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    content={
                        "success": False,
                        "error": {
                            "code": "UNAUTHORIZED",
                            "message": "Invalid authentication token.",
                        },
                    },
                )

        return await call_next(request)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Application lifespan context manager for startup and shutdown hooks."""
    # Startup
    setup_logging(log_level=settings.LOG_LEVEL, log_format=settings.LOG_FORMAT)
    apply_ai_config_to_settings(load_runtime_ai_config())
    logger.info(
        f"Starting {settings.APP_NAME} v{settings.APP_VERSION} "
        f"[Environment: {settings.ENVIRONMENT}, Debug: {settings.DEBUG}]"
    )

    # Test database connectivity
    db_healthy, db_detail = await check_database_health()
    if db_healthy:
        logger.info("Database connection established successfully.")
    else:
        logger.warning(f"Database connection warning on startup: {db_detail}")

    yield

    # Shutdown
    logger.info(f"Shutting down {settings.APP_NAME} cleanly.")


OPENAPI_TAGS = [
    {
        "name": "System Diagnostics",
        "description": "Liveness probes, readiness probes, and comprehensive system health diagnostics.",
    },
    {
        "name": "Authentication",
        "description": "User authentication, RS256 JWT access tokens, HttpOnly refresh cookies with reuse detection, and session management.",
    },
    {
        "name": "Roles & RBAC",
        "description": "Role-Based Access Control: enterprise roles, granular permissions, and dynamic role assignments.",
    },
    {
        "name": "User Management",
        "description": "User CRUD, paginated search and filtering, status toggling with immediate session invalidation, and password resets.",
    },
    {
        "name": "Shipment Management",
        "description": "Shipment operational records, Mendix ingestion pipeline, tracking milestones, and status lifecycle management.",
    },
    {
        "name": "Tracking & Milestones",
        "description": "Real-time physical scan events, GPS telemetry pings, automated milestone progression, and dynamic delivery ETA recalculation.",
    },
    {
        "name": "Mendix Sandbox",
        "description": "Simulated Mendix REST API endpoints for external shipment ingestion and operational exception synchronization.",
    },
    {
        "name": "Exception Management",
        "description": "Operational disruption lifecycle, automated anomaly detection rules, and SLA tracking.",
    },
    {
        "name": "Impact Analysis",
        "description": "Financial loss estimation, customer SLA weighting, and automated priority escalation.",
    },
    {
        "name": "Carrier Recovery",
        "description": "Carrier proposals, dispatch orchestration, vehicle/driver allocation, and exception resolution.",
    },
    {
        "name": "Fleet Resources",
        "description": "Fleet vehicle and transport driver asset registry persisted in PostgreSQL.",
    },
    {
        "name": "SLA & Rules Governance",
        "description": "Service Level Agreement (SLA) thresholds, grace periods, and contractual penalty policies.",
    },
    {
        "name": "Notifications & Alerting",
        "description": "Multi-channel operational notifications, unread feeds, delivery preferences, and broadcasts.",
    },
    {
        "name": "Analytics & Reporting",
        "description": "Carrier performance scorecards, root cause Pareto rankings, SLA compliance metrics, and exports.",
    },
    {
        "name": "AI & Diagnostics",
        "description": "Local Ollama LLM integration, root cause diagnosis, recovery recommendations, and proactive customer communications.",
    },
    {
        "name": "Audit & Compliance",
        "description": "Cryptographically hash-chained immutable audit trail (SHA-256), tamper verification, and forensic regulatory exports.",
    },
    {
        "name": "Real-Time Streaming",
        "description": "Bidirectional WebSocket pub/sub stream for live GPS telemetry, instant operational alerts, and vehicle state tracking.",
    },
    {
        "name": "Delivery & Proof of Delivery",
        "description": "Electronic Proof of Delivery (e-POD), digital signature capture, photo verification, time-bound OTP release, and delivery attempt reconciliation.",
    },
    {
        "name": "Claims & SLA Penalties",
        "description": "Contractual carrier claims, SLA breach penalty assessment, dispute arbitration, counter-offers, and financial settlement ledgers.",
    },
    {
        "name": "Geofences & Dwell Monitoring",
        "description": "Geospatial boundary polygons, circular radial perimeters, dynamic route corridor departure detection, and stationary dwell tracking.",
    },
    {
        "name": "Webhooks & Ingestion",
        "description": "Universal webhook ingestion, automated payload conversion, real-time database upsert, and live event broadcasting.",
    },
]

SWAGGER_DESCRIPTION = """
### Enterprise Shipment Exception Control Tower API

The Central Operations Platform for multi-modal logistics tracking, real-time exception detection, 
SLA/financial impact assessment, fleet resource governance, and automated recovery orchestration.

---

### Authentication & Onboarding
- **First-Time Initialization**: When no System Administrator exists in PostgreSQL, initialize the root account via `POST /api/v1/auth/initialize-admin`.
- **Operator Login**: Authenticate via `POST /api/v1/auth/login` using credentials provisioned in **User & Access (RBAC Directory)** (`POST /api/v1/users`).
- **Database-Driven State**: All operational endpoints (`Shipments`, `Exceptions`, `Fleet Resources`, `SLA Rules`, `Tracking Events`, `Analytics`, `Audit`) read and persist directly to PostgreSQL.

#### How to Authorize in Swagger UI:
1. Call `POST /api/v1/auth/login` with your operator credentials.
2. Copy the `access_token` from the response.
3. Click the green **Authorize** button (top right of this page).
4. Enter `Bearer <your_access_token>` in the dialog and click **Authorize**.
5. Your authorization token is automatically persisted in your browser (`persistAuthorization: true`).
"""


def create_application() -> FastAPI:
    """Factory creating and configuring the primary FastAPI application."""
    app = FastAPI(
        title=f"{settings.APP_NAME} API",
        version=settings.APP_VERSION,
        description=SWAGGER_DESCRIPTION,
        openapi_url=None if settings.is_production else f"{settings.API_V1_PREFIX}/openapi.json",
        docs_url=None if settings.is_production else f"{settings.API_V1_PREFIX}/docs",
        redoc_url=None if settings.is_production else f"{settings.API_V1_PREFIX}/redoc",
        openapi_tags=OPENAPI_TAGS,
        swagger_ui_parameters={
            "persistAuthorization": True,
            "displayRequestDuration": True,
            "filter": True,
            "docExpansion": "list",
            "defaultModelsExpandDepth": 1,
        },
        lifespan=lifespan,
    )

    # Middleware Configuration (CORS, TrustedHost, RequestProtection, SecurityHeaders, Auth, CorrelationId)
    app.add_middleware(CorrelationIdMiddleware)
    app.add_middleware(DenyByDefaultAuthMiddleware)
    app.add_middleware(RequestProtectionMiddleware, max_concurrency=200)

    allowed_hosts = (
        settings.ALLOWED_HOSTS
        if isinstance(settings.ALLOWED_HOSTS, list)
        else [h.strip() for h in settings.ALLOWED_HOSTS.split(",") if h.strip()]
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)

    @app.middleware("http")
    async def security_headers_middleware(request: Request, call_next):
        response = await call_next(request)
        path = request.url.path or ""
        is_docs = path.startswith(f"{settings.API_V1_PREFIX}/docs") or path.startswith(
            f"{settings.API_V1_PREFIX}/redoc"
        )
        if not is_docs:
            response.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; "
                "script-src 'self'; "
                "style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: https:; "
                "font-src 'self' data:; "
                "connect-src 'self' ws: wss:; "
                "object-src 'none'; "
                "base-uri 'self'; "
                "frame-ancestors 'none'; "
                "form-action 'self'",
            )
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
        if settings.is_production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response

    # Configure CORS
    allowed_origins = (
        settings.ALLOWED_ORIGINS
        if isinstance(settings.ALLOWED_ORIGINS, list)
        else [settings.ALLOWED_ORIGINS]
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Correlation-ID", "X-CSRF-Token", "X-Requested-With"],
    )

    # Centralized Exception Handlers
    app.add_exception_handler(AppException, app_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)

    # Health & Diagnostics Endpoints
    @app.get(
        "/health",
        response_model=ApiResponse[HealthStatus],
        tags=["System Diagnostics"],
        summary="Comprehensive system health check",
    )
    async def health_check() -> ApiResponse[HealthStatus]:
        db_healthy, db_detail = await check_database_health()
        overall_status = "healthy" if db_healthy else "degraded"

        payload = HealthStatus(
            status=overall_status,
            timestamp=datetime.now(timezone.utc).isoformat(),
            app_name=settings.APP_NAME,
            version=settings.APP_VERSION,
            environment=settings.ENVIRONMENT,
            components={
                "api": "healthy",
                "database": "healthy" if db_healthy else f"unhealthy: {db_detail}",
                "mendix_adapter": "configured",
                "ai_provider": f"configured ({settings.OLLAMA_MODEL})",
                "realtime_stream": "active",
                "geofencing": "active",
                "claims_engine": "active",
            },
        )
        return ApiResponse(
            success=True,
            data=payload,
            correlation_id=get_correlation_id(),
        )

    @app.get(
        "/health/live",
        status_code=status.HTTP_200_OK,
        tags=["System Diagnostics"],
        summary="Kubernetes / Docker Liveness probe",
    )
    async def liveness_probe() -> dict[str, str]:
        return {"status": "live"}

    @app.get(
        "/health/ready",
        status_code=status.HTTP_200_OK,
        tags=["System Diagnostics"],
        summary="Kubernetes / Docker Readiness probe",
    )
    async def readiness_probe(response: Response) -> dict[str, str]:
        db_healthy, db_detail = await check_database_health()
        if not db_healthy:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
            return {"status": "unhealthy", "reason": f"Database unavailable: {db_detail}"}
        return {"status": "ready"}

    @app.get(
        f"{settings.API_V1_PREFIX}/ping",
        response_model=ApiResponse[dict[str, str]],
        tags=["System Diagnostics"],
        summary="Sanity ping endpoint",
    )
    async def ping() -> ApiResponse[dict[str, str]]:
        return ApiResponse(
            success=True,
            data={"message": "pong"},
            correlation_id=get_correlation_id(),
        )

    # Register Business Domain Routers
    app.include_router(
        auth_router,
        prefix=f"{settings.API_V1_PREFIX}/auth",
        tags=["Authentication"],
    )
    app.include_router(
        roles_router,
        prefix=f"{settings.API_V1_PREFIX}/roles",
        tags=["Roles & RBAC"],
    )
    app.include_router(
        users_router,
        prefix=f"{settings.API_V1_PREFIX}/users",
        tags=["User Management"],
    )
    app.include_router(
        shipments_router,
        prefix=f"{settings.API_V1_PREFIX}/shipments",
        tags=["Shipment Management"],
    )
    app.include_router(
        tracking_router,
        prefix=f"{settings.API_V1_PREFIX}/tracking",
        tags=["Tracking & Milestones"],
    )
    app.include_router(
        resources_router,
        prefix=f"{settings.API_V1_PREFIX}/resources",
        tags=["Fleet Resources"],
    )
    app.include_router(
        sla_router,
        prefix=f"{settings.API_V1_PREFIX}/sla-rules",
        tags=["SLA & Rules Governance"],
    )
    app.include_router(
        exceptions_router,
        prefix=f"{settings.API_V1_PREFIX}/exceptions",
        tags=["Exception Management"],
    )
    app.include_router(
        impact_router,
        prefix=f"{settings.API_V1_PREFIX}/impact",
        tags=["Impact Analysis"],
    )
    app.include_router(
        recovery_router,
        prefix=f"{settings.API_V1_PREFIX}/recovery",
        tags=["Carrier Recovery"],
    )
    app.include_router(
        notifications_router,
        prefix=f"{settings.API_V1_PREFIX}/notifications",
        tags=["Notifications & Alerting"],
    )
    app.include_router(
        analytics_router,
        prefix=f"{settings.API_V1_PREFIX}/analytics",
        tags=["Analytics & Reporting"],
    )
    app.include_router(
        ai_router,
        prefix=f"{settings.API_V1_PREFIX}/ai",
        tags=["AI & Diagnostics"],
    )
    app.include_router(
        audit_router,
        prefix=f"{settings.API_V1_PREFIX}/audit",
        tags=["Audit & Compliance"],
    )
    app.include_router(
        claims_router,
        prefix=settings.API_V1_PREFIX,
    )
    app.include_router(
        delivery_router,
        prefix=settings.API_V1_PREFIX,
    )
    app.include_router(
        geofence_router,
        prefix=settings.API_V1_PREFIX,
    )
    app.include_router(
        db_config_router,
        prefix=settings.API_V1_PREFIX,
    )
    app.include_router(
        ai_config_router,
        prefix=settings.API_V1_PREFIX,
    )
    app.include_router(
        realtime_router,
        prefix=settings.API_V1_PREFIX,
    )
    app.include_router(
        realtime_router,
        prefix=f"{settings.API_V1_PREFIX}/realtime",
    )
    if not settings.is_production:
        app.include_router(
            sandbox_router,
            prefix=settings.API_V1_PREFIX,
        )
    app.include_router(
        webhooks_router,
        prefix=f"{settings.API_V1_PREFIX}/webhooks",
        tags=["Webhooks & Ingestion"],
    )

    # Mount React Production Build if present
    frontend_dist = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend", "dist")
    if os.path.exists(frontend_dist):
        assets_dir = os.path.join(frontend_dist, "assets")
        if os.path.exists(assets_dir):
            app.mount("/assets", StaticFiles(directory=assets_dir), name="react-assets")

        @app.get("/app", response_class=FileResponse, include_in_schema=False)
        @app.get("/app/{full_path:path}", response_class=FileResponse, include_in_schema=False)
        async def serve_react_app(full_path: str = ""):
            return FileResponse(os.path.join(frontend_dist, "index.html"))

    if not settings.is_production:
        # Web Testing Console routes (disabled in production)
        @app.get("/console", response_class=FileResponse, include_in_schema=False)
        @app.get("/ui", response_class=FileResponse, include_in_schema=False)
        @app.get("/test", response_class=FileResponse, include_in_schema=False)
        async def serve_testing_console():
            index_path = os.path.join(os.path.dirname(__file__), "static", "index.html")
            return FileResponse(index_path)

        @app.get("/", include_in_schema=False)
        async def root_redirect():
            return RedirectResponse(url="/console")

        @app.get("/docs", include_in_schema=False)
        async def docs_redirect():
            return RedirectResponse(url=f"{settings.API_V1_PREFIX}/docs")

        @app.get("/redoc", include_in_schema=False)
        async def redoc_redirect():
            return RedirectResponse(url=f"{settings.API_V1_PREFIX}/redoc")
    else:
        @app.get("/", include_in_schema=False)
        async def prod_root_redirect():
            return RedirectResponse(url="/app")

    return app


app = create_application()
