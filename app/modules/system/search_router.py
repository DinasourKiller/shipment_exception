"""RBAC-Scoped Global Command Search Endpoint (`Ctrl + K`)."""

from typing import Any, Dict, List, Literal, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.object_auth import (
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.modules.authentication.models import User
from app.modules.exceptions.models import ShipmentException
from app.modules.resources.models import FleetResource
from app.modules.shipments.models import Shipment

router = APIRouter(prefix="/search", tags=["Global Search"])


def _resolve_search_profile(roles: set[str]) -> Dict[str, Any]:
    """Resolve role-exact authorized target_view routes matching frontend App.jsx RBAC."""
    lowered = {r.lower() for r in roles}
    if any("admin" in r or "system" in r for r in lowered):
        return {
            "scope_kind": "admin",
            "ship_view": "shipments",
            "exc_view": "exceptions",
            "can_search_carriers": True,
            "carrier_only": False,
        }
    if any("analyst" in r or "control tower" in r for r in lowered):
        return {
            "scope_kind": "analyst",
            "ship_view": "analyst_shipments",
            "exc_view": "analyst_queue",
            "can_search_carriers": True,
            "carrier_only": True,
        }
    if any("warehouse" in r for r in lowered):
        return {
            "scope_kind": "warehouse",
            "ship_view": "warehouse_shipments",
            "exc_view": "warehouse_diverted",
            "can_search_carriers": False,
            "carrier_only": False,
        }
    if any("customer service" in r or "support" in r or r == "cs" for r in lowered):
        return {
            "scope_kind": "cs",
            "ship_view": "cs_shipments",
            "exc_view": "cs_queue",
            "can_search_carriers": False,
            "carrier_only": False,
        }
    if any("carrier" in r for r in lowered):
        return {
            "scope_kind": "carrier",
            "ship_view": "carrier_shipments",
            "exc_view": "carrier_disruptions",
            "can_search_carriers": True,
            "carrier_only": False,
        }
    if any("customer" in r or "shipper" in r for r in lowered):
        return {
            "scope_kind": "customer",
            "ship_view": "customer_track",
            "exc_view": "customer_home",
            "can_search_carriers": False,
            "carrier_only": False,
        }
    return {
        "scope_kind": "unknown",
        "ship_view": None,
        "exc_view": None,
        "can_search_carriers": False,
        "carrier_only": False,
    }


@router.get(
    "",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_200_OK,
    summary="RBAC-scoped global search across shipments, exceptions, and carriers",
)
async def global_search(
    q: str = Query(..., min_length=1, max_length=120, description="Search query"),
    scope: Literal["ALL", "SHIPMENTS", "EXCEPTIONS", "CARRIERS"] = Query("ALL"),
    limit: int = Query(8, ge=1, le=20),
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[Dict[str, Any]]:
    term = q.strip()
    like = f"%{term}%"
    roles = await get_user_roles_set(session, current_user.id, current_user)
    profile = _resolve_search_profile(roles)
    scope_kind = profile["scope_kind"]

    if scope_kind == "unknown":
        return ApiResponse(
            success=True,
            data={"query": term, "scope": scope, "total": 0, "results": []},
            correlation_id=get_correlation_id(),
        )

    is_carrier = scope_kind == "carrier"
    is_customer = scope_kind == "customer"

    carrier_tokens = await get_carrier_identity_tokens(session, current_user) if is_carrier else set()
    cust_email = (getattr(current_user, "email", None) or "").strip().lower()

    results: List[Dict[str, Any]] = []

    def _carrier_filter_for_shipment():
        conds = []
        for tok in carrier_tokens:
            if tok:
                conds.append(Shipment.carrier_code.ilike(tok))
                conds.append(Shipment.carrier_name.ilike(f"%{tok}%"))
        return or_(*conds) if conds else (Shipment.carrier_code == "__NONE__")

    # 1. Shipments
    if scope in ("ALL", "SHIPMENTS") and profile["ship_view"]:
        stmt = select(Shipment).where(
            or_(
                Shipment.tracking_number.ilike(like),
                Shipment.order_number.ilike(like),
                Shipment.external_reference.ilike(like),
                Shipment.origin_city.ilike(like),
                Shipment.destination_city.ilike(like),
                Shipment.carrier_name.ilike(like),
                Shipment.carrier_code.ilike(like),
            )
        )
        if is_carrier:
            stmt = stmt.where(_carrier_filter_for_shipment())
        elif is_customer:
            stmt = stmt.where(Shipment.customer_email.ilike(cust_email))

        shp_rows = (await session.execute(stmt.order_by(Shipment.updated_at.desc()).limit(limit))).scalars().all()
        ship_view = profile["ship_view"]
        for s in shp_rows:
            ref = s.tracking_number or s.external_reference or s.order_number
            results.append({
                "type": "SHIPMENT",
                "id": str(s.id),
                "title": f"{ref} • {s.origin_city} → {s.destination_city}",
                "subtitle": f"Carrier: {s.carrier_name} ({s.carrier_code}) • Mode: {s.transport_mode}",
                "badge": s.status,
                "target_view": ship_view,
            })

    # 2. Exceptions
    if scope in ("ALL", "EXCEPTIONS") and profile["exc_view"]:
        stmt = (
            select(ShipmentException, Shipment)
            .join(Shipment, ShipmentException.shipment_id == Shipment.id)
            .where(
                or_(
                    ShipmentException.title.ilike(like),
                    ShipmentException.exception_type.ilike(like),
                    ShipmentException.severity.ilike(like),
                    ShipmentException.status.ilike(like),
                    Shipment.tracking_number.ilike(like),
                    Shipment.external_reference.ilike(like),
                )
            )
        )
        if is_carrier:
            stmt = stmt.where(_carrier_filter_for_shipment())
        elif is_customer:
            stmt = stmt.where(Shipment.customer_email.ilike(cust_email))

        exc_rows = (await session.execute(stmt.order_by(ShipmentException.created_at.desc()).limit(limit))).all()
        exc_view = profile["exc_view"]
        for ex, shp in exc_rows:
            ref = shp.tracking_number or shp.external_reference or str(shp.id)[:8]
            results.append({
                "type": "EXCEPTION",
                "id": str(ex.id),
                "title": ex.title or ex.exception_type,
                "subtitle": f"{ref} • {ex.exception_type} • {shp.carrier_name}",
                "badge": ex.severity,
                "status": ex.status,
                "target_view": exc_view,
            })

    # 3. Carriers & Fleet (Role-authorized targets only)
    if scope in ("ALL", "CARRIERS") and profile["can_search_carriers"]:
        stmt = select(FleetResource).where(
            or_(
                FleetResource.carrier_name.ilike(like),
                FleetResource.resource_code.ilike(like),
                FleetResource.model.ilike(like),
                FleetResource.plate_number.ilike(like),
                FleetResource.assigned_driver.ilike(like),
            )
        )
        if profile["carrier_only"]:
            stmt = stmt.where(FleetResource.type.ilike("CARRIER"))
        if is_carrier:
            c_conds = []
            for tok in carrier_tokens:
                if tok:
                    c_conds.append(FleetResource.carrier_id.ilike(tok))
                    c_conds.append(FleetResource.carrier_name.ilike(f"%{tok}%"))
                    c_conds.append(FleetResource.resource_code.ilike(tok))
            stmt = stmt.where(or_(*c_conds) if c_conds else (FleetResource.resource_code == "__NONE__"))

        res_rows = (await session.execute(stmt.limit(limit))).scalars().all()
        for r in res_rows:
            r_type = (r.type or "Resource").upper()
            if is_carrier:
                target = (
                    "carrier_vehicles" if r_type == "VEHICLE"
                    else "carrier_drivers" if r_type == "DRIVER"
                    else "carrier_dashboard"
                )
            elif scope_kind == "analyst":
                target = "analyst_carriers"
            else:
                target = "carriers" if r_type == "CARRIER" else "resources"
            results.append({
                "type": "CARRIER" if r_type == "CARRIER" else "FLEET",
                "id": str(r.id),
                "title": f"{r.carrier_name or r.model} ({r.resource_code})",
                "subtitle": f"{r.type} • {r.status}{f' • {r.current_location}' if r.current_location else ''}",
                "badge": r.type,
                "target_view": target,
            })

    return ApiResponse(
        success=True,
        data={"query": term, "scope": scope, "total": len(results), "results": results[: limit * 2]},
        correlation_id=get_correlation_id(),
    )
