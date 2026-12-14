"""Real-Time Streaming WebSocket and Event Broadcast Router."""

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError

from app.common.schemas import ApiResponse
from app.config import get_settings
from app.core.exceptions import UnauthorizedException
from app.core.jwt import decode_access_token
from app.core.logging import get_logger
from app.core.permissions import require_permissions, require_roles
from app.dependencies import get_current_user
from app.modules.authentication.models import User
from app.modules.realtime.broadcaster import broadcaster
from app.modules.realtime.connection_manager import connection_manager
from app.modules.realtime.schemas import (
    CHANNEL_ALERTS_ALL,
    CHANNEL_TELEMETRY_ALL,
    EVENT_PONG,
    EVENT_SUBSCRIPTION_CONFIRMED,
    EVENT_SYSTEM_ALERT,
    EVENT_TELEMETRY_RECORDED,
    SimulateTelemetryRequest,
    SystemAlertBroadcastRequest,
)

logger = get_logger("control_tower.realtime.router")

router = APIRouter(prefix="/ws", tags=["Real-Time Streaming"])


@router.websocket("/stream")
@router.websocket("/ws")
@router.websocket("")
async def websocket_stream_endpoint(
    websocket: WebSocket,
    token: Optional[str] = Query(default=None),
) -> None:
    """Authenticated WebSocket stream delivering real-time telemetry, alerts, and state events.

    Clients must authenticate by providing a valid JWT Bearer token in the `?token=` query parameter.
    """
    # 0. Validate Origin header against ALLOWED_ORIGINS (CSWSH protection)
    origin = websocket.headers.get("origin")
    if origin:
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
        if urlparse(origin).netloc.lower() not in allowed_netlocs:
            logger.warning("WebSocket connection rejected: untrusted Origin %s", origin)
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Untrusted origin")
            return

    # 1. Authenticate connection handshake
    auth_token = token
    if not auth_token:
        # Check Sec-WebSocket-Protocol or Authorization header if provided
        headers = dict(websocket.headers)
        auth_header = headers.get("authorization")
        if auth_header and auth_header.startswith("Bearer "):
            auth_token = auth_header.split(" ", 1)[1]

    if not auth_token:
        logger.warning("WebSocket connection rejected: missing authentication token.")
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Missing token")
        return

    try:
        token_payload = decode_access_token(auth_token)
        from app.database.connection import AsyncSessionLocal
        from app.modules.authentication.repository import AuthenticationRepository

        async with AsyncSessionLocal() as session:
            ws_user = await AuthenticationRepository(session).get_user_by_id(uuid.UUID(str(token_payload.get("sub"))))
            if not ws_user or not ws_user.is_active:
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Account inactive or missing")
                return
    except UnauthorizedException as exc:
        logger.warning("WebSocket authentication failed: %s", exc.message)
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Unauthorized")
        return
    except Exception as exc:
        logger.error("Unexpected error validating WebSocket token: %s", exc)
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Token invalid")
        return

    # 2. Accept and bind to authorized channels (with connection limits)
    try:
        auto_channels = await connection_manager.connect(websocket, token_payload)
    except Exception:
        return

    # Send initial connection handshake confirmation
    user_email = token_payload.get("email", "unknown")
    roles = token_payload.get("roles", [])
    token_exp = token_payload.get("exp")
    initial_frame = {
        "event_type": "CONNECTED",
        "channel": "system",
        "payload": {
            "message": "Connected to Shipment Exception Control Tower Real-Time Stream",
            "user": user_email,
            "roles": roles,
            "subscribed_channels": auto_channels,
        },
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "correlation_id": None,
    }
    await websocket.send_json(initial_frame)

    # 3. Message loop handling bounded client commands & session expiration
    MAX_WS_MESSAGE_BYTES = 16384
    try:
        while True:
            raw_text = await websocket.receive_text()
            if token_exp and datetime.now(timezone.utc).timestamp() >= float(token_exp):
                await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Session expired")
                await connection_manager.disconnect(websocket)
                return

            if len(raw_text.encode("utf-8")) > MAX_WS_MESSAGE_BYTES:
                await websocket.close(code=status.WS_1009_MESSAGE_TOO_BIG, reason="Message too large")
                await connection_manager.disconnect(websocket)
                return

            try:
                data = json.loads(raw_text)
            except Exception:
                continue
            if not isinstance(data, dict):
                continue

            action = data.get("action")

            if action == "ping":
                await websocket.send_json({
                    "event_type": EVENT_PONG,
                    "channel": "system",
                    "payload": {
                        "client_timestamp": data.get("timestamp"),
                        "server_timestamp": datetime.now(timezone.utc).isoformat(),
                    },
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "correlation_id": data.get("correlation_id"),
                })

            elif action == "subscribe":
                channel = data.get("channel")
                if channel and isinstance(channel, str) and len(channel) <= 128:
                    ok = False
                    if channel.startswith("telemetry:") and channel != CHANNEL_TELEMETRY_ALL:
                        target_ref = channel.split(":", 1)[1]
                        try:
                            target_uuid = uuid.UUID(target_ref)
                            from app.core.object_auth import assert_shipment_access
                            from app.database.connection import AsyncSessionLocal
                            from app.modules.authentication.repository import AuthenticationRepository
                            from app.modules.shipments.repository import ShipmentRepository

                            async with AsyncSessionLocal() as session:
                                user_obj = await AuthenticationRepository(session).get_user_by_id(uuid.UUID(str(token_payload.get("sub"))))
                                shipment_obj = await ShipmentRepository(session).get_by_id(target_uuid)
                                if user_obj and user_obj.is_active and shipment_obj:
                                    await assert_shipment_access(session, user_obj, shipment_obj)
                                    ok = await connection_manager.subscribe(websocket, channel)
                        except Exception:
                            ok = False
                    else:
                        ok = await connection_manager.subscribe(websocket, channel)
                    await websocket.send_json({
                        "event_type": EVENT_SUBSCRIPTION_CONFIRMED if ok else "SUBSCRIPTION_DENIED",
                        "channel": channel,
                        "payload": {
                            "status": "subscribed" if ok else "denied",
                            "channel": channel,
                        },
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "correlation_id": data.get("correlation_id"),
                    })

            elif action == "unsubscribe":
                channel = data.get("channel")
                if channel and isinstance(channel, str):
                    await connection_manager.unsubscribe(websocket, channel)

            elif action == "gps_ping":
                allowed_gps_roles = {
                    "System Administrator",
                    "Control Tower Analyst",
                    "Operations Manager",
                    "Warehouse Supervisor",
                    "Carrier",
                }
                if not any(r in allowed_gps_roles for r in roles):
                    await websocket.send_json({
                        "event_type": "GPS_PING_ERROR",
                        "channel": "system",
                        "payload": {"message": "Not authorized to stream GPS telemetry."},
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "correlation_id": data.get("correlation_id"),
                    })
                    continue

                try:
                    shp_uuid = uuid.UUID(str(data.get("shipment_id", "")))
                    lat = float(data.get("latitude"))
                    lng = float(data.get("longitude"))
                    if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
                        raise ValueError("Coordinates out of bounds.")
                except (TypeError, ValueError) as exc:
                    await websocket.send_json({
                        "event_type": "GPS_PING_ERROR",
                        "channel": "system",
                        "payload": {"message": f"Invalid GPS payload: {exc}"},
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "correlation_id": data.get("correlation_id"),
                    })
                    continue

                allowed_event_codes = {
                    "GPS_PING": "Live GPS Position Ping",
                    "PICKUP_SCANNED": "Picked Up at Origin Hub",
                    "HUB_ARRIVED": "Arrived at Transit Hub",
                    "IN_TRANSIT": "In Transit Corridor Ping",
                    "OUT_FOR_DELIVERY": "Out for Final Delivery",
                    "DELIVERED": "Delivered at Destination",
                }
                raw_code = str(data.get("event_code") or "GPS_PING").strip().upper()
                event_code = raw_code if raw_code in allowed_event_codes else "GPS_PING"
                event_name = str(data.get("event_name") or allowed_event_codes[event_code])[:200]
                location_name = str(data.get("location_name") or f"{lat:.4f}, {lng:.4f}")[:200]
                notes = str(data.get("notes"))[:500] if data.get("notes") else None
                carrier_code = str(data.get("carrier_code"))[:50] if data.get("carrier_code") else None

                try:
                    from app.core.object_auth import assert_shipment_access
                    from app.database.connection import AsyncSessionLocal
                    from app.modules.authentication.repository import AuthenticationRepository
                    from app.modules.shipments.repository import ShipmentRepository
                    from app.modules.tracking.repository import TrackingRepository
                    from app.modules.tracking.schemas import TrackingEventCreateRequest
                    from app.modules.tracking.service import TrackingService

                    async with AsyncSessionLocal() as session:
                        user_obj = await AuthenticationRepository(session).get_user_by_id(
                            uuid.UUID(str(token_payload.get("sub")))
                        )
                        shipment_repo = ShipmentRepository(session)
                        shipment_obj = await shipment_repo.get_by_id(shp_uuid)
                        if not user_obj or not user_obj.is_active or not shipment_obj:
                            raise ValueError("Shipment or active authenticated user not found.")
                        await assert_shipment_access(session, user_obj, shipment_obj)
                        svc = TrackingService(
                            tracking_repo=TrackingRepository(session),
                            shipment_repo=shipment_repo,
                        )
                        recorded = await svc.record_event(
                            shipment_id=shp_uuid,
                            request=TrackingEventCreateRequest(
                                event_code=event_code,
                                event_name=event_name,
                                source="GPS_DEVICE",
                                latitude=lat,
                                longitude=lng,
                                location_name=location_name,
                                carrier_code=carrier_code,
                                notes=notes,
                            ),
                        )
                        await session.commit()

                    await websocket.send_json({
                        "event_type": "GPS_PING_ACK",
                        "channel": f"telemetry:{shp_uuid}",
                        "payload": {
                            "id": str(recorded.id),
                            "shipment_id": str(shp_uuid),
                            "event_code": recorded.event_code,
                            "event_name": recorded.event_name,
                            "latitude": recorded.latitude,
                            "longitude": recorded.longitude,
                            "location_name": recorded.location_name,
                            "event_timestamp": recorded.event_timestamp.isoformat() if recorded.event_timestamp else None,
                            "notes": recorded.notes,
                        },
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "correlation_id": data.get("correlation_id"),
                    })
                except Exception as exc:
                    logger.warning("WebSocket gps_ping failed: %s", exc)
                    await websocket.send_json({
                        "event_type": "GPS_PING_ERROR",
                        "channel": "system",
                        "payload": {"message": "Unable to record GPS ping. Verify coordinates and permissions."},
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                        "correlation_id": data.get("correlation_id"),
                    })

    except WebSocketDisconnect:
        await connection_manager.disconnect(websocket)
    except Exception as exc:
        logger.debug("WebSocket session ended: %s", exc)
        await connection_manager.disconnect(websocket)


@router.get("/status", response_model=ApiResponse[Dict[str, Any]])
async def get_stream_status(
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Operations Manager")),
) -> ApiResponse[Dict[str, Any]]:
    """Retrieve diagnostic statistics on active WebSocket connections and channel subscriptions."""
    stats = connection_manager.get_stats()
    return ApiResponse(
        success=True,
        data=stats,
        message="Real-time streaming status retrieved.",
    )


@router.post("/simulate/telemetry", response_model=ApiResponse[Dict[str, Any]])
async def simulate_telemetry_event(
    body: SimulateTelemetryRequest,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Operations Manager")),
) -> ApiResponse[Dict[str, Any]]:
    """Inject a synthetic real-time telemetry breadcrumb and broadcast to active subscribers.

    Emits `TELEMETRY_RECORDED` to both `telemetry:{shipment_id}` and `telemetry:all`.
    """
    telemetry_payload = {
        "shipment_id": body.shipment_id,
        "latitude": body.latitude,
        "longitude": body.longitude,
        "speed_mph": body.speed_mph,
        "temperature_c": body.temperature_c,
        "battery_pct": body.battery_pct,
        "status_note": body.status_note,
        "simulated_by": current_user.email,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
    }

    # Broadcast to shipment-specific channel and global telemetry channel
    recipients_specific = await broadcaster.broadcast_event(
        channel=f"telemetry:{body.shipment_id}",
        event_type=EVENT_TELEMETRY_RECORDED,
        payload=telemetry_payload,
    )
    recipients_all = await broadcaster.broadcast_event(
        channel=CHANNEL_TELEMETRY_ALL,
        event_type=EVENT_TELEMETRY_RECORDED,
        payload=telemetry_payload,
    )

    return ApiResponse(
        success=True,
        data={
            "telemetry": telemetry_payload,
            "dispatched_recipients": recipients_specific + recipients_all,
        },
        message="Simulated telemetry frame broadcasted successfully.",
    )


@router.post("/broadcast/alert", response_model=ApiResponse[Dict[str, Any]])
async def broadcast_system_alert(
    body: SystemAlertBroadcastRequest,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Operations Manager")),
) -> ApiResponse[Dict[str, Any]]:
    """Broadcast an urgent operational banner or toast alert across all connected client consoles."""
    alert_payload = {
        "severity": body.severity,
        "title": body.title,
        "message": body.message,
        "broadcast_by": current_user.email,
        "broadcast_at": datetime.now(timezone.utc).isoformat(),
    }

    recipients = await broadcaster.broadcast_event(
        channel=CHANNEL_ALERTS_ALL,
        event_type=EVENT_SYSTEM_ALERT,
        payload=alert_payload,
    )

    return ApiResponse(
        success=True,
        data={
            "alert": alert_payload,
            "recipients_count": recipients,
        },
        message=f"System alert broadcasted to {recipients} active subscriber(s).",
    )
