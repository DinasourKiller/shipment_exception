"""Pytest configuration and global fixtures."""

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

from app.config import Settings, get_settings
from app.database.connection import async_engine
from app.main import app


@pytest.fixture(scope="session")
def test_settings() -> Settings:
    """Fixture providing testing settings."""
    return get_settings()


@pytest.fixture
def client() -> TestClient:
    """Synchronous FastAPI TestClient fixture."""
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
async def async_client() -> AsyncClient:
    """Asynchronous HTTPX test client fixture."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


@pytest.fixture(scope="session", autouse=True)
async def cleanup_db_engine():
    """Clean up connection pool across test event loops."""
    yield
    await async_engine.dispose()


@pytest.fixture(autouse=True)
def seed_test_mendix_sandbox():
    """Populate Mendix sandbox in-memory test records only during pytest execution."""
    from app.integrations.mendix.sandbox import MOCK_SHIPMENTS
    from app.integrations.mendix.schemas import (
        MendixAddressModel,
        MendixCargoItemModel,
        MendixCarrierModel,
        MendixMilestoneModel,
        MendixPartyModel,
        MendixShipmentPayload,
    )

    if not MOCK_SHIPMENTS:
        MOCK_SHIPMENTS["MDX-SHP-1001"] = MendixShipmentPayload(
            mendixId="MDX-SHP-1001",
            orderNumber="ORD-2026-001",
            trackingNumber="1Z9999999999999999",
            statusCode="IN_TRANSIT",
            transportType="ROAD",
            carrier=MendixCarrierModel(code="APEX", name="Apex Logistics"),
            shipper=MendixPartyModel(
                partyId="SHP-01",
                companyName="Acme Industrial Corp",
                contactPerson="Jane Doe",
                phone="+1-312-555-0100",
                email="logistics@acme.example",
                address=MendixAddressModel(
                    street="100 Industrial Pkwy",
                    city="Chicago",
                    state="IL",
                    postalCode="60601",
                    countryCode="US",
                    lat=41.8781,
                    lng=-87.6298,
                ),
            ),
            consignee=MendixPartyModel(
                partyId="CON-01",
                companyName="Global Retail Warehouse",
                contactPerson="John Smith",
                phone="+1-206-555-0199",
                email="receiving@pacificmed.example",
                address=MendixAddressModel(
                    street="500 Harbor Ave",
                    city="Dallas",
                    state="TX",
                    postalCode="75201",
                    countryCode="US",
                    lat=32.7767,
                    lng=-96.7970,
                ),
            ),
            cargoItems=[
                MendixCargoItemModel(
                    itemSku="SKU-ELEC-409",
                    itemDescription="Electronic Control Modules",
                    quantity=20,
                    weightKg=450.5,
                    declaredValue=25000.0,
                    currency="USD",
                )
            ],
            milestones=[
                MendixMilestoneModel(
                    code="PICKUP_COMPLETED",
                    description="Origin Pickup Completed",
                    location="Chicago, IL",
                    status="COMPLETED",
                ),
                MendixMilestoneModel(
                    code="HUB_TRANSIT",
                    description="Departed Origin Hub",
                    location="St. Louis, MO",
                    status="PENDING",
                ),
            ],
            expectedDelivery="2026-12-20T18:00:00Z",
        )
        MOCK_SHIPMENTS["MDX-SHP-1002"] = MendixShipmentPayload(
            mendixId="MDX-SHP-1002",
            orderNumber="ORD-2026-002",
            trackingNumber="1Z8888888888888888",
            statusCode="DELAYED",
            transportType="AIR",
            carrier=MendixCarrierModel(code="SKYCARGO", name="SkyBridge Cargo"),
            shipper=MendixPartyModel(
                partyId="SHP-02",
                companyName="Global BioTech",
                address=MendixAddressModel(city="Boston", state="MA", countryCode="US", lat=42.3601, lng=-71.0589),
            ),
            consignee=MendixPartyModel(
                partyId="CON-02",
                companyName="Austin Labs",
                address=MendixAddressModel(city="Austin", state="TX", countryCode="US", lat=30.2672, lng=-97.7431),
            ),
            cargoItems=[
                MendixCargoItemModel(
                    itemSku="SKU-BIO-02",
                    itemDescription="Cold-Chain Reagents",
                    quantity=5,
                    weightKg=120.0,
                    declaredValue=15000.0,
                    currency="USD",
                )
            ],
            expectedDelivery="2026-12-21T12:00:00Z",
        )
    yield
