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
    is_global = is_global_operator(roles)
    is_carrier = not is_global and "Carrier" in roles
    is_customer = not is_global and not is_carrier and "Customer" in roles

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
    if scope in ("ALL", "SHIPMENTS"):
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
        ship_view = "carrier_shipments" if is_carrier else ("customer_track" if is_customer else "shipments")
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
    if scope in ("ALL", "EXCEPTIONS"):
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
        exc_view = "carrier_disruptions" if is_carrier else ("customer_home" if is_customer else "exceptions")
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

    # 3. Carriers & Fleet (Admin / Global Operators / Carrier own fleet)
    if scope in ("ALL", "CARRIERS") and not is_customer:
        stmt = select(FleetResource).where(
            or_(
                FleetResource.carrier_name.ilike(like),
                FleetResource.resource_code.ilike(like),
                FleetResource.model.ilike(like),
                FleetResource.plate_number.ilike(like),
                FleetResource.assigned_driver.ilike(like),
            )
        )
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
            target = (
                "carrier_vehicles" if (is_carrier and r_type == "VEHICLE")
                else "carrier_drivers" if (is_carrier and r_type == "DRIVER")
                else "carriers" if r_type == "CARRIER"
                else "resources"
            )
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
