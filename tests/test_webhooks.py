"""Test Webhooks Ingestion and Conversion Pipeline."""

import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.core.jwt import create_access_token
from app.core.security import hash_password
from app.database.connection import get_db_session
from app.main import app
from app.modules.authentication.models import User
from app.modules.roles.models import Role, user_roles


@pytest.fixture
async def webhook_admin_headers() -> dict:
    email = f"wh_admin_{uuid.uuid4().hex[:8]}@controltower.corp"
    user_id = None
    async for session in get_db_session():
        role = (await session.execute(select(Role).where(Role.name == "System Administrator"))).scalar_one_or_none()
        u = User(
            email=email,
            hashed_password=hash_password("WebhookAdmin123!"),
            full_name="Webhook Admin",
            is_active=True,
            is_verified=True,
            roles=[role] if role else [],
        )
        session.add(u)
        await session.commit()
        await session.refresh(u)
        user_id = u.id
    token = create_access_token(user_id=user_id, email=email, roles=["System Administrator"])
    yield {"Authorization": f"Bearer {token}"}
    async for session in get_db_session():
        u = (await session.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
        if u:
            await session.execute(delete(user_roles).where(user_roles.c.user_id == u.id))
            await session.delete(u)
            await session.commit()


@pytest.mark.asyncio
async def test_webhook_simulate_endpoint(webhook_admin_headers):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver", headers=webhook_admin_headers) as client:
        response = await client.post("/api/v1/webhooks/simulate?simulation_type=sensor_telemetry")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert "message" in data["data"]


@pytest.mark.asyncio
async def test_webhook_ingest_endpoint(webhook_admin_headers):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver", headers=webhook_admin_headers) as client:
        payload = {
            "payload": {
                "shipment_id": "TEST-WEBHOOK-99",
                "tracking_number": "TRK-WH-99",
                "origin": "Dallas, TX",
                "destination": "Denver, CO",
                "status": "IN_TRANSIT",
                "carrier": "Bridges Global Logistics",
                "temperature": 18.5,
            },
            "source": "erp_sync",
            "event_type": "shipment.created",
        }
        response = await client.post("/api/v1/webhooks/ingest", json=payload)
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert "action_taken" in data["data"]
        assert "webhook_id" in data["data"]


@pytest.mark.asyncio
async def test_webhook_history_endpoint(webhook_admin_headers):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver", headers=webhook_admin_headers) as client:
        response = await client.get("/api/v1/webhooks/history?limit=10")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert isinstance(data["data"], list)
