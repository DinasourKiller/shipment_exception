"""Mock Mendix Sandbox Router for Development & Integration Testing.

Simulates Mendix REST endpoints so the control tower can ingest shipments
and push exception updates in local and sandbox environments without needing
a live enterprise Mendix server.
"""

import hmac
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status

from app.config import get_settings
from app.core.permissions import require_permissions, require_roles
from app.integrations.mendix.schemas import (
    MendixExceptionSyncRequest,
    MendixShipmentListResponse,
    MendixShipmentPayload,
)

sandbox_router = APIRouter(prefix="/mock/mendix", tags=["Mendix Sandbox"])

MOCK_SHIPMENTS: Dict[str, MendixShipmentPayload] = {}


def _make_mendix_or_perm_dep(permission: str):
    perm_dep = require_permissions(permission)
    role_dep = require_roles("System Administrator", "Control Tower Analyst", "Operations Manager")

    async def _guard(
        request: Request,
        x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    ) -> None:
        settings = get_settings()
        if x_api_key and settings.MENDIX_API_KEY and hmac.compare_digest(x_api_key, settings.MENDIX_API_KEY):
            return
        # Otherwise require standard Bearer JWT + internal operator role + RBAC permission
        auth_hdr = request.headers.get("Authorization") or ""
        if not auth_hdr.startswith("Bearer "):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
        from fastapi.security import HTTPAuthorizationCredentials
        from app.database.connection import AsyncSessionLocal
        from app.modules.authentication.repository import AuthenticationRepository
        from app.dependencies import get_current_user

        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=auth_hdr.split(" ", 1)[1].strip())
        async with AsyncSessionLocal() as session:
            repo = AuthenticationRepository(session)
            user = await get_current_user(auth_header=creds, repo=repo)
            await role_dep(current_user=user, session=session)
            await perm_dep(current_user=user, session=session)

    return _guard


@sandbox_router.get("/health", status_code=status.HTTP_200_OK)
async def mendix_health_check():
    """Simulates Mendix REST health endpoint."""
    return {"status": "UP", "system": "Mendix Logistics REST API", "timestamp": datetime.now(timezone.utc).isoformat()}


@sandbox_router.get(
    "/shipments/{external_reference}",
    response_model=MendixShipmentPayload,
    dependencies=[Depends(_make_mendix_or_perm_dep("shipments:read"))],
)
async def get_mendix_shipment(
    external_reference: str,
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
):
    """Simulates retrieving a shipment by reference ID from Mendix."""
    if x_api_key == "invalid-key":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Mendix API Key")

    shipment = MOCK_SHIPMENTS.get(external_reference)
    if not shipment:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Shipment '{external_reference}' not found in Mendix database",
        )
    return shipment


@sandbox_router.get(
    "/shipments",
    response_model=MendixShipmentListResponse,
    dependencies=[Depends(_make_mendix_or_perm_dep("shipments:read"))],
)
async def list_mendix_shipments(
    updatedSince: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=100),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
):
    """Simulates paginated list of shipments from Mendix."""
    if x_api_key == "invalid-key":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Mendix API Key")

    items = list(MOCK_SHIPMENTS.values())[:limit]
    return MendixShipmentListResponse(totalCount=len(items), items=items)


@sandbox_router.post(
    "/shipments/{external_reference}/exceptions",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(_make_mendix_or_perm_dep("exceptions:manage"))],
)
async def sync_exception_to_mendix(
    external_reference: str,
    payload: MendixExceptionSyncRequest,
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
):
    """Simulates Mendix receiving an operational exception notification from Control Tower."""
    if x_api_key == "invalid-key":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Mendix API Key")

    if external_reference not in MOCK_SHIPMENTS:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Shipment '{external_reference}' not found",
        )

    return {
        "status": "ACCEPTED",
        "mendixId": external_reference,
        "syncTimestamp": datetime.now(timezone.utc).isoformat(),
        "message": f"Exception notice recorded in Mendix for {external_reference}",
    }
