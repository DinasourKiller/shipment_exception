"""Object-Level Authorization (BOLA / IDOR) Guards.

Ensures that every endpoint accepting a resource identifier (user_id,
shipment_id, plan_id, claim_id, resource_id, notification_id) validates
resource ownership and tenant/carrier isolation on the server side.
"""

import uuid
from typing import Any, List, Optional, Set
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ForbiddenException
from app.core.logging import get_logger
from app.modules.authentication.models import User
from app.modules.roles.repository import RoleRepository

logger = get_logger("control_tower.object_auth")

GLOBAL_OPERATOR_ROLES: Set[str] = {
    "System Administrator",
    "Control Tower Analyst",
    "Warehouse Supervisor",
    "Customer Service",
}


async def get_user_roles_set(session: AsyncSession, user_id: uuid.UUID, current_user: Any = None) -> Set[str]:
    """Return the set of role names assigned to a user (intersected with SSO token scope if applicable)."""
    repo = RoleRepository(session)
    roles = set(await repo.get_user_role_names(user_id))
    if current_user is not None and getattr(current_user, "_sso_scoped", False):
        token_roles = getattr(current_user, "_token_roles", set())
        roles = roles & token_roles
    return roles


def is_global_operator(role_names: Set[str]) -> bool:
    """Return True if the user holds an internal/control-tower role with cross-tenant visibility."""
    return any(r in GLOBAL_OPERATOR_ROLES for r in role_names)


async def get_carrier_identity_tokens(session: AsyncSession, user: User) -> Set[str]:
    """Collect normalized carrier identifiers (names, codes) associated with a Carrier user."""
    from app.modules.resources.models import FleetResource

    tokens: Set[str] = set()
    if user.full_name:
        full_clean = user.full_name.strip().lower()
        tokens.add(full_clean)
        if "(" in full_clean:
            prefix = full_clean.split("(", 1)[0].strip()
            if prefix:
                tokens.add(prefix)

    # Match registered Carrier partner records by email or name
    stmt = select(FleetResource).where(FleetResource.type == "Carrier")
    carriers = (await session.execute(stmt)).scalars().all()
    user_email_lower = (user.email or "").strip().lower()
    for c in carriers:
        c_email = (c.plate_number or "").strip().lower()
        c_name = (c.carrier_name or c.model or "").strip().lower()
        c_code = (c.carrier_id or c.resource_code or "").strip().lower()
        if (c_email and c_email == user_email_lower) or (c_name and c_name in tokens):
            if c_name:
                tokens.add(c_name)
            if c_code:
                tokens.add(c_code)

    return tokens


def _carrier_matches(tokens: Set[str], *candidates: Optional[str]) -> bool:
    """Return True if any non-empty candidate matches the user's carrier identity tokens."""
    if not tokens:
        return False
    for cand in candidates:
        if not cand:
            continue
        c_norm = cand.strip().lower()
        if c_norm in tokens:
            return True
    return False


async def assert_resource_access(
    session: AsyncSession,
    current_user: User,
    resource: Any,
) -> None:
    """Enforce object-level ownership for FleetResource records."""
    roles = await get_user_roles_set(session, current_user.id)
    if is_global_operator(roles):
        return

    if "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        if _carrier_matches(
            tokens,
            getattr(resource, "carrier_name", None),
            getattr(resource, "carrier_id", None),
            getattr(resource, "model", None) if getattr(resource, "type", None) == "Carrier" else None,
            getattr(resource, "resource_code", None) if getattr(resource, "type", None) == "Carrier" else None,
        ):
            return
        logger.warning(
            "Object-level access denied on FleetResource %s for user %s",
            getattr(resource, "id", None),
            current_user.email,
        )
        raise ForbiddenException("Access denied: you do not own this fleet resource.")

    raise ForbiddenException("Access denied: insufficient privileges for this fleet resource.")


async def assert_shipment_access(
    session: AsyncSession,
    current_user: User,
    shipment: Any,
) -> None:
    """Enforce object-level access for Shipment records."""
    roles = await get_user_roles_set(session, current_user.id)
    if is_global_operator(roles):
        return

    if "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        if _carrier_matches(
            tokens,
            getattr(shipment, "carrier_name", None),
            getattr(shipment, "carrier_code", None),
        ):
            return
        logger.warning(
            "Object-level access denied on Shipment %s for carrier user %s",
            getattr(shipment, "id", None),
            current_user.email,
        )
        raise ForbiddenException("Access denied: shipment is not assigned to your carrier account.")

    if "Customer" in roles:
        user_email = (current_user.email or "").strip().lower()
        ship_email = (getattr(shipment, "customer_email", None) or "").strip().lower()
        if user_email and ship_email and user_email == ship_email:
            return
        raise ForbiddenException("Access denied: you do not have access to this shipment.")

    raise ForbiddenException("Access denied: you do not have access to this shipment.")


async def assert_recovery_access(
    session: AsyncSession,
    current_user: User,
    plan: Any,
) -> None:
    """Enforce object-level access for RecoveryPlan records."""
    roles = await get_user_roles_set(session, current_user.id)
    if is_global_operator(roles):
        return

    if "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        if _carrier_matches(
            tokens,
            getattr(plan, "carrier_name", None),
            getattr(plan, "carrier_code", None),
        ):
            return
        logger.warning(
            "Object-level access denied on RecoveryPlan %s for carrier user %s",
            getattr(plan, "id", None),
            current_user.email,
        )
        raise ForbiddenException("Access denied: recovery plan is not assigned to your carrier account.")

    raise ForbiddenException("Access denied: you do not have access to this recovery plan.")


async def assert_claim_access(
    session: AsyncSession,
    current_user: User,
    claim: Any,
) -> None:
    """Enforce object-level access for CarrierClaim records."""
    roles = await get_user_roles_set(session, current_user.id)
    if is_global_operator(roles):
        return

    if "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        if _carrier_matches(
            tokens,
            getattr(claim, "carrier_name", None),
            getattr(claim, "carrier_code", None),
        ):
            return
        logger.warning(
            "Object-level access denied on Claim %s for carrier user %s",
            getattr(claim, "id", None),
            current_user.email,
        )
        raise ForbiddenException("Access denied: claim belongs to another carrier account.")

    raise ForbiddenException("Access denied: you do not have access to this claim.")


async def assert_notification_ownership(
    session: AsyncSession,
    current_user: User,
    notification: Any,
) -> None:
    """Enforce object-level ownership on Notification records."""
    roles = await get_user_roles_set(session, current_user.id)
    if "System Administrator" in roles:
        return

    rec_id = getattr(notification, "recipient_id", None)
    rec_email = (getattr(notification, "recipient_email", None) or "").strip().lower()
    channel = (getattr(notification, "channel", None) or "").strip().upper()
    if rec_id == current_user.id:
        return
    if any(getattr(r, "recipient_user_id", None) == current_user.id for r in (getattr(notification, "recipients", None) or [])):
        return
    if rec_id is None and rec_email and rec_email == (current_user.email or "").strip().lower() and channel == "IN_APP":
        return

    logger.warning(
        "Object-level access denied on Notification %s for user %s",
        getattr(notification, "id", None),
        current_user.email,
    )
    raise ForbiddenException("Access denied: notification belongs to another user.")
