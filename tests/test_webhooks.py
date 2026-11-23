"""Test Webhooks Ingestion and Conversion Pipeline."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app


@pytest.mark.asyncio
async def test_webhook_simulate_endpoint():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post("/api/v1/webhooks/simulate?simulation_type=sensor_telemetry")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert "message" in data["data"]


@pytest.mark.asyncio
async def test_webhook_ingest_endpoint():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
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
async def test_webhook_history_endpoint():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/v1/webhooks/history?limit=10")
        assert response.status_code == 200
        data = response.json()
        assert data["success"] is True
        assert isinstance(data["data"], list)
