"""API Rate Limiting, Request Size Limits, Concurrency Limits, and Trusted Proxy Helpers."""

import asyncio
import time
from collections import defaultdict, deque
from typing import Deque, Dict, Iterable, Optional, Set
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.config import get_settings


def extract_client_ip(request: Request, trusted_proxies: Set[str]) -> str:
    """Resolve client IP safely, honoring X-Forwarded-For only from trusted proxies."""
    peer_ip = request.client.host if request.client else "unknown"
    if peer_ip in trusted_proxies or "*" in trusted_proxies:
        xff = request.headers.get("x-forwarded-for")
        if xff:
            return xff.split(",")[0].strip()
        xri = request.headers.get("x-real-ip")
        if xri:
            return xri.strip()
    return peer_ip


class SlidingWindowRateLimiter:
    """In-memory sliding window rate limiter (per-worker; Redis-ready interface)."""

    def __init__(self) -> None:
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, key: str, limit: int, window_seconds: int = 60) -> Optional[int]:
        """Return None if allowed, or retry-after seconds if limit exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        if len(self._buckets) > 2000:
            stale = [k for k, q in self._buckets.items() if not q or q[-1] <= cutoff]
            for k in stale:
                self._buckets.pop(k, None)
        bucket = self._buckets[key]
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            retry_after = max(1, int(window_seconds - (now - bucket[0])) + 1)
            return retry_after
        bucket.append(now)
        return None


_rate_limiter = SlidingWindowRateLimiter()


class RequestProtectionMiddleware(BaseHTTPMiddleware):
    """Enforces request size limits, concurrency bounds, and tiered rate limits."""

    AUTH_PATHS = (
        "/api/v1/auth/login",
        "/api/v1/auth/register",
        "/api/v1/auth/forgot-password",
        "/api/v1/auth/reset-password",
        "/api/v1/auth/initialize-admin",
        "/api/v1/auth/sso/authorize",
        "/api/v1/auth/sso/callback",
        "/api/v1/auth/recovery-email/verify",
        "/api/v1/auth/refresh",
    )

    def __init__(self, app, max_concurrency: int = 200) -> None:
        super().__init__(app)
        self._semaphore = asyncio.Semaphore(max_concurrency)

    async def dispatch(self, request: Request, call_next) -> Response:
        settings = get_settings()

        # 1. Request Size Limit (Content-Length check)
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                if int(content_length) > settings.MAX_REQUEST_BODY_BYTES:
                    return JSONResponse(
                        status_code=413,
                        content={
                            "success": False,
                            "error": {
                                "code": "PAYLOAD_TOO_LARGE",
                                "message": f"Request body exceeds maximum permitted size ({settings.MAX_REQUEST_BODY_BYTES} bytes).",
                            },
                        },
                    )
            except ValueError:
                return JSONResponse(
                    status_code=400,
                    content={
                        "success": False,
                        "error": {"code": "INVALID_CONTENT_LENGTH", "message": "Invalid Content-Length header."},
                    },
                )
        elif request.method in ("POST", "PUT", "PATCH") and "chunked" in (request.headers.get("transfer-encoding") or "").lower():
            body = await request.body()
            if len(body) > settings.MAX_REQUEST_BODY_BYTES:
                return JSONResponse(
                    status_code=413,
                    content={
                        "success": False,
                        "error": {
                            "code": "PAYLOAD_TOO_LARGE",
                            "message": f"Request body exceeds maximum permitted size ({settings.MAX_REQUEST_BODY_BYTES} bytes).",
                        },
                    },
                )

        # 2. Tiered Rate Limiting (disabled only for /health* probes)
        path = request.url.path or ""
        if path.startswith("/api/"):
            trusted = set(settings.TRUSTED_PROXY_IPS) if isinstance(settings.TRUSTED_PROXY_IPS, list) else set()
            client_ip = extract_client_ip(request, trusted)
            is_auth_sensitive = any(path.startswith(p) for p in self.AUTH_PATHS)
            tier = "auth" if is_auth_sensitive else "api"
            limit = settings.RATE_LIMIT_AUTH_PER_MINUTE if is_auth_sensitive else settings.RATE_LIMIT_API_PER_MINUTE
            retry_after = _rate_limiter.check(f"{tier}:{client_ip}", limit=limit, window_seconds=60)
            if retry_after is not None:
                return JSONResponse(
                    status_code=429,
                    headers={"Retry-After": str(retry_after)},
                    content={
                        "success": False,
                        "error": {
                            "code": "RATE_LIMIT_EXCEEDED",
                            "message": "Too many requests. Please slow down and retry shortly.",
                        },
                    },
                )

        # 3. Concurrency Bound
        async with self._semaphore:
            return await call_next(request)
