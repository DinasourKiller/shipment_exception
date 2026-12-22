"""User Administration API Endpoints.

Protected by RBAC dependencies:
- POST   /api/v1/users
- GET    /api/v1/users
- GET    /api/v1/users/{user_id}
- PUT    /api/v1/users/{user_id}
- PATCH  /api/v1/users/{user_id}/status
- PUT    /api/v1/users/{user_id}/roles
- POST   /api/v1/users/{user_id}/reset-password
"""

import uuid
from typing import Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse, PaginatedResponse
from app.core.exceptions import EntityNotFoundException, ForbiddenException
from app.core.logging import get_correlation_id
from app.core.permissions import require_permissions, require_roles
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.modules.audit.service import AuditService
from app.modules.authentication.models import User
from app.modules.roles.repository import RoleRepository
from app.modules.users.repository import UserRepository
from app.modules.users.schemas import (
    AdminResetPasswordRequest,
    CarrierAccountCreateRequest,
    UserCreateRequest,
    UserDetailResponse,
    UserListItemResponse,
    UserRoleSyncRequest,
    UserStatusUpdateRequest,
    UserUpdateRequest,
)
from app.modules.users.service import UserService

router = APIRouter()


def get_user_repo(session: AsyncSession = Depends(get_db_session)) -> UserRepository:
    return UserRepository(session=session)


def get_user_service(
    session: AsyncSession = Depends(get_db_session),
    repo: UserRepository = Depends(get_user_repo),
) -> UserService:
    role_repo = RoleRepository(session=session)
    return UserService(repository=repo, role_repository=role_repo)


async def _log_user_audit(
    session: AsyncSession,
    actor: User,
    action: str,
    target_user_id: uuid.UUID,
    state_before: Optional[dict] = None,
    state_after: Optional[dict] = None,
) -> None:
    """Persist an immutable SystemAuditLog entry for user management actions."""
    try:
        role_repo = RoleRepository(session)
        actor_roles = await role_repo.get_user_role_names(actor.id)
        audit = AuditService(session)
        await audit.record_event(
            action=action,
            resource_type="USER",
            resource_id=str(target_user_id),
            state_before=state_before,
            state_after=state_after,
            actor_id=actor.id,
            actor_email=actor.email,
            actor_role=", ".join(actor_roles) if actor_roles else None,
        )
        await session.commit()
    except Exception:
        # Do not fail user operation if audit logging encounters a secondary issue
        pass


@router.post(
    "",
    response_model=ApiResponse[UserDetailResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Create a new user account",
    dependencies=[Depends(require_permissions("users:manage"))],
)
async def create_user(
    payload: UserCreateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: UserService = Depends(get_user_service),
) -> ApiResponse[UserDetailResponse]:
    created = await service.create_user(payload)
    await _log_user_audit(
        session=session,
        actor=current_user,
        action="CREATE_USER",
        target_user_id=created.id,
        state_after={"email": created.email, "full_name": created.full_name, "is_active": created.is_active},
    )
    return ApiResponse(
        success=True,
        data=created,
        message=f"User '{created.email}' created successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/carrier-account",
    response_model=ApiResponse[UserDetailResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Create a Carrier portal login account (Admin or Control Tower Analyst)",
    description="Least-privilege endpoint that forces the Carrier role server-side so Control Tower Analysts can provision Carrier logins without broader user management rights.",
    dependencies=[Depends(require_roles("System Administrator", "Control Tower Analyst"))],
)
async def create_carrier_account(
    payload: CarrierAccountCreateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: UserService = Depends(get_user_service),
) -> ApiResponse[UserDetailResponse]:
    role_repo = RoleRepository(session=session)
    carrier_role = await role_repo.get_role_by_name("Carrier")
    if not carrier_role:
        raise EntityNotFoundException("Role 'Carrier' not found in database.")

    # Force strictly the Carrier role server-side — prevents privilege escalation
    scoped_payload = UserCreateRequest(
        email=payload.email,
        password=payload.password,
        full_name=payload.full_name,
        is_active=payload.is_active,
        is_verified=payload.is_verified,
        role_ids=[carrier_role.id],
        send_welcome_email=payload.send_welcome_email,
    )
    created = await service.create_user(scoped_payload)
    await _log_user_audit(
        session=session,
        actor=current_user,
        action="CREATE_CARRIER_LOGIN",
        target_user_id=created.id,
        state_after={
            "email": created.email,
            "full_name": created.full_name,
            "assigned_role": "Carrier",
            "carrier_code": payload.carrier_code,
            "is_active": created.is_active,
        },
    )
    return ApiResponse(
        success=True,
        data=created,
        message=f"Carrier login '{created.email}' created successfully.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "",
    response_model=PaginatedResponse[UserListItemResponse],
    summary="List users with search, filtering, and pagination",
    dependencies=[Depends(require_permissions("users:read"))],
)
async def list_users(
    search: Optional[str] = Query(default=None, description="Search by name or email"),
    is_active: Optional[bool] = Query(default=None, description="Filter by active status"),
    role: Optional[str] = Query(default=None, description="Filter by assigned role name"),
    page: int = Query(default=1, ge=1, description="Page number"),
    page_size: int = Query(default=20, ge=1, le=100, description="Items per page"),
    service: UserService = Depends(get_user_service),
) -> PaginatedResponse[UserListItemResponse]:
    paginated = await service.list_users(
        search=search,
        is_active=is_active,
        role_name=role,
        page=page,
        page_size=page_size,
    )
    paginated.correlation_id = get_correlation_id()
    return paginated


@router.get(
    "/{user_id}",
    response_model=ApiResponse[UserDetailResponse],
    summary="Get user profile by UUID",
    dependencies=[Depends(require_permissions("users:read"))],
)
async def get_user_by_id(
    user_id: uuid.UUID,
    service: UserService = Depends(get_user_service),
) -> ApiResponse[UserDetailResponse]:
    user = await service.get_user_by_id(user_id)
    return ApiResponse(
        success=True,
        data=user,
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/{user_id}",
    response_model=ApiResponse[UserDetailResponse],
    summary="Update user profile information and roles",
    dependencies=[Depends(require_permissions("users:manage"))],
)
async def update_user(
    user_id: uuid.UUID,
    payload: UserUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: UserService = Depends(get_user_service),
) -> ApiResponse[UserDetailResponse]:
    before_user = await service.get_user_by_id(user_id)
    before_roles = [getattr(r, "name", "") for r in (before_user.roles or [])]
    if any((rn or "").strip().lower() == "customer" for rn in before_roles):
        raise ForbiddenException("Customer accounts cannot be edited; only activation/deactivation or deletion is permitted.")

    updated = await service.update_user(user_id, payload)
    session.expire_all()
    refreshed = await service.get_user_by_id(user_id)
    await _log_user_audit(
        session=session,
        actor=current_user,
        action="UPDATE_USER",
        target_user_id=user_id,
        state_before={"email": before_user.email, "full_name": before_user.full_name, "roles": before_roles},
        state_after={"email": refreshed.email, "full_name": refreshed.full_name, "roles": [getattr(r, "name", "") for r in (refreshed.roles or [])]},
    )
    return ApiResponse(
        success=True,
        data=refreshed,
        message="User profile updated successfully.",
        correlation_id=get_correlation_id(),
    )


@router.delete(
    "/{user_id}",
    response_model=ApiResponse[dict],
    summary="Delete a user account",
    dependencies=[Depends(require_permissions("users:manage"))],
)
async def delete_user(
    user_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: UserService = Depends(get_user_service),
) -> ApiResponse[dict]:
    before_user = await service.get_user_by_id(user_id)
    await service.delete_user(user_id=user_id, actor_id=current_user.id)
    await _log_user_audit(
        session=session,
        actor=current_user,
        action="DELETE_USER",
        target_user_id=user_id,
        state_before={"email": before_user.email, "full_name": before_user.full_name},
        state_after={"deleted": True},
    )
    return ApiResponse(
        success=True,
        data={"deleted_id": str(user_id)},
        message="User account deleted successfully.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{user_id}/status",
    response_model=ApiResponse[UserDetailResponse],
    summary="Activate or deactivate a user account",
    dependencies=[Depends(require_permissions("users:manage"))],
)
async def set_user_status(
    user_id: uuid.UUID,
    payload: UserStatusUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: UserService = Depends(get_user_service),
) -> ApiResponse[UserDetailResponse]:
    updated = await service.set_user_status(
        user_id=user_id,
        is_active=payload.is_active,
        actor_id=current_user.id,
    )
    status_str = "activated" if payload.is_active else "deactivated"
    await _log_user_audit(
        session=session,
        actor=current_user,
        action="ACTIVATE_USER" if payload.is_active else "DEACTIVATE_USER",
        target_user_id=user_id,
        state_before={"email": updated.email, "is_active": not payload.is_active},
        state_after={"email": updated.email, "is_active": payload.is_active},
    )
    return ApiResponse(
        success=True,
        data=updated,
        message=f"User account has been {status_str}.",
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/{user_id}/roles",
    response_model=ApiResponse[UserDetailResponse],
    summary="Synchronize assigned roles for a user",
    dependencies=[Depends(require_permissions("users:manage"))],
)
async def sync_user_roles(
    user_id: uuid.UUID,
    payload: UserRoleSyncRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: UserService = Depends(get_user_service),
) -> ApiResponse[UserDetailResponse]:
    await service.sync_user_roles(user_id, payload.role_ids)
    session.expire_all()
    refreshed = await service.get_user_by_id(user_id)
    await _log_user_audit(
        session=session,
        actor=current_user,
        action="SYNC_USER_ROLES",
        target_user_id=user_id,
        state_after={"email": refreshed.email, "roles": [getattr(r, "name", "") for r in (refreshed.roles or [])]},
    )
    return ApiResponse(
        success=True,
        data=refreshed,
        message="User roles synchronized successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{user_id}/reset-password",
    response_model=ApiResponse[dict],
    summary="Administrative password reset",
    dependencies=[Depends(require_permissions("users:manage"))],
)
async def admin_reset_password(
    user_id: uuid.UUID,
    payload: AdminResetPasswordRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: UserService = Depends(get_user_service),
) -> ApiResponse[dict]:
    await service.admin_reset_password(user_id, payload.new_password)
    await _log_user_audit(
        session=session,
        actor=current_user,
        action="ADMIN_RESET_PASSWORD",
        target_user_id=user_id,
        state_after={"password_reset": True},
    )
    return ApiResponse(
        success=True,
        data={"message": "Password reset successfully. All active sessions terminated."},
        correlation_id=get_correlation_id(),
    )
