"""Real-Time In-App Notification WebSocket & Redis Pub/Sub Gateway.

Implements:
- Short-lived, single-use WebSocket connection tickets (30s TTL; no JWTs in WS URLs)
- Authenticated WS /api/v1/ws/notifications endpoint with Origin validation, multi-session
  support, heartbeat monitoring, connection cleanup, and session revocation handling
- Redis Pub/Sub fan-out across backend instances (PostgreSQL remains authoritative)
"""

import asyncio
import json
import secrets
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Set
from urllib.parse import urlparse

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import select

from app.config import get_settings
from app.core.logging import get_logger
from app.database.connection import AsyncSessionLocal
from app.modules.authentication.models import User

logger = get_logger("control_tower.notifications.ws_realtime")

REDIS_USER_CHANNEL_PREFIX = "transitiq:notifications:user:"
TICKET_TTL_SECONDS = 30
HEARTBEAT_INTERVAL_SECONDS = 25


class TicketStore:
    """Short-lived, single-use WebSocket ticket store (Redis-backed with local fallback)."""

    def __init__(self) -> None:
        self._local: Dict[str, tuple[str, float]] = {}

    async def issue_ticket(self, user_id: uuid.UUID) -> str:
        ticket = secrets.token_urlsafe(32)
        payload = json.dumps({"user_id": str(user_id), "issued_at": time.time()})
        settings = get_settings()
        try:
            import redis.asyncio as aioredis

            client = aioredis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=1.5)
            try:
                await client.setex(f"ws_ticket:{ticket}", TICKET_TTL_SECONDS, payload)
                return ticket
            finally:
                await client.aclose()
        except Exception:
            self._purge_expired_local()
            self._local[ticket] = (payload, time.monotonic() + TICKET_TTL_SECONDS)
            return ticket

    async def consume_ticket(self, ticket: str) -> Optional[uuid.UUID]:
        if not ticket or len(ticket) < 16:
            return None
        settings = get_settings()
        raw: Optional[str] = None
        try:
            import redis.asyncio as aioredis

            client = aioredis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=1.5)
            try:
                key = f"ws_ticket:{ticket}"
                raw = await client.get(key)
                if raw:
                    await client.delete(key)
            finally:
                await client.aclose()
        except Exception:
            self._purge_expired_local()
            entry = self._local.pop(ticket, None)
            if entry and entry[1] >= time.monotonic():
                raw = entry[0]

        if not raw:
            return None
        try:
            data = json.loads(raw)
            return uuid.UUID(data["user_id"])
        except Exception:
            return None

    def _purge_expired_local(self) -> None:
        now = time.monotonic()
        expired = [k for k, (_, exp) in self._local.items() if exp < now]
        for k in expired:
            self._local.pop(k, None)


class UserNotificationConnectionManager:
    """Tracks multi-session WebSocket connections per authenticated user."""

    def __init__(self) -> None:
        self._connections: Dict[uuid.UUID, Set[WebSocket]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, user_id: uuid.UUID, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections.setdefault(user_id, set()).add(websocket)

    async def disconnect(self, user_id: uuid.UUID, websocket: WebSocket) -> None:
        async with self._lock:
            conns = self._connections.get(user_id)
            if conns:
                conns.discard(websocket)
                if not conns:
                    self._connections.pop(user_id, None)

    async def send_to_user(self, user_id: uuid.UUID, frame: Dict[str, Any]) -> int:
        async with self._lock:
            targets = list(self._connections.get(user_id, set()))
        if not targets:
            return 0
        sent = 0
        stale: list[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_json(frame)
                sent += 1
            except Exception:
                stale.append(ws)
        for ws in stale:
            await self.disconnect(user_id, ws)
        return sent

    async def revoke_user_sessions(self, user_id: uuid.UUID, reason: str = "Session revoked") -> None:
        async with self._lock:
            targets = list(self._connections.pop(user_id, set()))
        for ws in targets:
            try:
                await ws.close(code=status.WS_1008_POLICY_VIOLATION, reason=reason)
            except Exception:
                pass


class NotificationPubSubBroker:
    """Distributes authorized recipient-specific notification events via Redis Pub/Sub."""

    def __init__(self, manager: UserNotificationConnectionManager) -> None:
        self.manager = manager
        self._subscriber_task: Optional[asyncio.Task[None]] = None
        self._stop_event = asyncio.Event()

    async def publish_user_event(
        self,
        user_id: uuid.UUID,
        event_type: str,
        payload: Dict[str, Any],
    ) -> None:
        frame = {
            "event_type": event_type,
            "payload": payload,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        channel = f"{REDIS_USER_CHANNEL_PREFIX}{user_id}"
        settings = get_settings()
        try:
            import redis.asyncio as aioredis

            client = aioredis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=1.5)
            try:
                await client.publish(channel, json.dumps(frame))
                return
            finally:
                await client.aclose()
        except Exception:
            # Fallback to local process delivery when Redis is offline in dev
            await self.manager.send_to_user(user_id, frame)

    async def _subscriber_loop(self) -> None:
        settings = get_settings()
        while not self._stop_event.is_set():
            try:
                import redis.asyncio as aioredis

                client = aioredis.from_url(settings.REDIS_URL, decode_responses=True, socket_connect_timeout=2.0)
                pubsub = client.pubsub()
                await pubsub.psubscribe(f"{REDIS_USER_CHANNEL_PREFIX}*")
                logger.info("Redis Pub/Sub subscriber listening on %s*", REDIS_USER_CHANNEL_PREFIX)
                try:
                    while not self._stop_event.is_set():
                        msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                        if not msg or msg.get("type") not in ("pmessage", "message"):
                            continue
                        ch = str(msg.get("channel") or "")
                        if not ch.startswith(REDIS_USER_CHANNEL_PREFIX):
                            continue
                        uid_str = ch[len(REDIS_USER_CHANNEL_PREFIX):]
                        try:
                            uid = uuid.UUID(uid_str)
                            frame = json.loads(msg["data"])
                            if frame.get("event_type") == "session.revoked":
                                await self.manager.revoke_user_sessions(uid)
                            else:
                                await self.manager.send_to_user(uid, frame)
                        except Exception:
                            pass
                finally:
                    await pubsub.aclose()
                    await client.aclose()
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.debug("Redis Pub/Sub subscriber retrying in 5s: %s", exc)
                try:
                    await asyncio.wait_for(self._stop_event.wait(), timeout=5.0)
                except asyncio.TimeoutError:
                    continue

    def start_subscriber(self) -> None:
        if self._subscriber_task is None or self._subscriber_task.done():
            self._stop_event.clear()
            self._subscriber_task = asyncio.create_task(self._subscriber_loop())

    async def stop_subscriber(self) -> None:
        self._stop_event.set()
        if self._subscriber_task and not self._subscriber_task.done():
            self._subscriber_task.cancel()
            try:
                await self._subscriber_task
            except asyncio.CancelledError:
                pass


ticket_store = TicketStore()
user_ws_manager = UserNotificationConnectionManager()
notification_pubsub = NotificationPubSubBroker(user_ws_manager)

ws_notifications_router = APIRouter(prefix="/ws", tags=["Real-Time Notifications"])


def _is_origin_allowed(websocket: WebSocket) -> bool:
    origin = websocket.headers.get("origin")
    if not origin:
        return True
    settings = get_settings()
    allowed = (
        settings.ALLOWED_ORIGINS
        if isinstance(settings.ALLOWED_ORIGINS, list)
        else [o.strip() for o in str(settings.ALLOWED_ORIGINS).split(",") if o.strip()]
    )
    allowed_netlocs = {urlparse(o).netloc.lower() for o in allowed if urlparse(o).netloc}
    host_hdr = (websocket.headers.get("host") or "").strip().lower()
    if host_hdr:
        allowed_netlocs.add(host_hdr)
    return urlparse(origin).netloc.lower() in allowed_netlocs


@ws_notifications_router.websocket("/notifications")
async def websocket_notifications_endpoint(
    websocket: WebSocket,
    ticket: Optional[str] = Query(default=None),
) -> None:
    """Authenticated user-scoped WebSocket for real-time In-App notifications."""
    if not _is_origin_allowed(websocket):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Untrusted origin")
        return

    if not ticket:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Missing connection ticket")
        return

    user_id = await ticket_store.consume_ticket(ticket)
    if user_id is None:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid or expired ticket")
        return

    # Verify user is still active in authoritative PostgreSQL
    async with AsyncSessionLocal() as session:
        user = (
            await session.execute(select(User).where(User.id == user_id, User.is_active.is_(True)))
        ).scalar_one_or_none()
        if user is None:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="User inactive or revoked")
            return

    await user_ws_manager.connect(user_id, websocket)
    try:
        await websocket.send_json(
            {
                "event_type": "heartbeat",
                "payload": {"status": "connected", "user_id": str(user_id)},
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        while True:
            try:
                raw_msg = await asyncio.wait_for(websocket.receive_text(), timeout=HEARTBEAT_INTERVAL_SECONDS)
                if raw_msg.strip().lower() in ("ping", '{"type":"ping"}', '{"event_type":"ping"}'):
                    await websocket.send_json(
                        {
                            "event_type": "heartbeat",
                            "payload": {"pong": True},
                            "timestamp": datetime.now(timezone.utc).isoformat(),
                        }
                    )
            except asyncio.TimeoutError:
                await websocket.send_json(
                    {
                        "event_type": "heartbeat",
                        "payload": {"keepalive": True},
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    }
                )
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("WS notifications connection closed for %s: %s", user_id, exc)
    finally:
        await user_ws_manager.disconnect(user_id, websocket)
