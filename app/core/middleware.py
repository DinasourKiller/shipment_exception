"""Application HTTP Middleware: Correlation ID propagation & Deny-by-Default Auth."""

import hmac
import time
import uuid

from fastapi import Request, Response, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.common.constants import CORRELATION_ID_HEADER
from app.config import get_settings
from app.core.exceptions import UnauthorizedException
from app.core.jwt import decode_access_token
from app.core.logging import clear_audit_actor, get_logger, set_audit_actor, set_correlation_id

settings = get_settings()
logger = get_logger("control_tower.middleware")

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


class CorrelationIdMiddleware(BaseHTTPMiddleware):
    """Inject or propagate request correlation IDs and measure request latency."""

    async def dispatch(self, request: Request, call_next) -> Response:
        correlation_id = request.headers.get(CORRELATION_ID_HEADER) or uuid.uuid4().hex
        set_correlation_id(correlation_id)
        forwarded_for = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        client_ip = forwarded_for or (request.client.host if request.client else None)
        user_agent = (request.headers.get("User-Agent") or "")[:255] or None
        clear_audit_actor()
        set_audit_actor(ip_address=client_ip, user_agent=user_agent)

        start_time = time.perf_counter()
        try:
            response = await call_next(request)
        finally:
            clear_audit_actor()
        process_time_ms = round((time.perf_counter() - start_time) * 1000, 2)

        response.headers[CORRELATION_ID_HEADER] = correlation_id
        response.headers["X-Response-Time-Ms"] = str(process_time_ms)

        if not request.url.path.startswith("/health"):
            logger.info(
                f"{request.method} {request.url.path} returned {response.status_code} in {process_time_ms}ms"
            )

        return response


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
                        "error": {"code": "UNAUTHORIZED", "message": exc.message},
                    },
                )
            except Exception:
                return JSONResponse(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    content={
                        "success": False,
                        "error": {"code": "UNAUTHORIZED", "message": "Invalid authentication token."},
                    },
                )

        return await call_next(request)
