"""User Management Business Logic Service.

Implements business operations and rules:
- Unique email enforcement.
- Safe password hashing with Argon2id.
- Pagination calculation and metadata.
- Account deactivation rules (prevents deactivating the last active System Administrator).
- Session revocation on deactivation and administrative password resets.
"""

import asyncio
import math
import uuid
from typing import List, Optional

from app.common.schemas import PaginatedResponse, PaginationMetadata
from app.core.exceptions import (
    BusinessRuleViolationException,
    ConflictException,
    EntityNotFoundException,
)
from app.core.logging import get_logger
from app.core.security import hash_password
from app.modules.authentication.models import User
from app.modules.notifications.models import (
    Notification,
    NotificationChannel,
    NotificationPriority,
    NotificationStatus,
)
from app.modules.roles.repository import RoleRepository
from app.modules.roles.schemas import RoleResponse
from app.modules.users.repository import UserRepository
from app.modules.users.schemas import (
    UserCreateRequest,
    UserDetailResponse,
    UserListItemResponse,
    UserUpdateRequest,
)

logger = get_logger("control_tower.user_service")


class UserService:
    """Service handling user administration business logic."""

    def __init__(self, repository: UserRepository, role_repository: RoleRepository) -> None:
        self.repo = repository
        self.role_repo = role_repository

    async def create_user(self, payload: UserCreateRequest) -> UserDetailResponse:
        """Create a new user account with initial role assignments."""
        existing = await self.repo.get_by_email(payload.email)
        if existing:
            raise ConflictException(f"User with email '{payload.email}' already exists.")

        # Hash initial password with Argon2id
        hashed_pwd = hash_password(payload.password)

        user = User(
            email=payload.email.lower().strip(),
            hashed_password=hashed_pwd,
            full_name=payload.full_name.strip(),
            is_active=payload.is_active,
            is_verified=payload.is_verified,
        )
        user = await self.repo.create(user)

        # Assign initial roles if provided
        assigned_role_names: List[str] = []
        if payload.role_ids:
            for role_id in payload.role_ids:
                role = await self.role_repo.get_role_by_id(role_id)
                if not role:
                    raise EntityNotFoundException("Role", role_id)
                assigned_role_names.append(role.name)
            await self.repo.sync_roles(user.id, payload.role_ids)

        role_label = ", ".join(assigned_role_names) if assigned_role_names else "Operator"

        # Dispatch welcome email with portal link if requested and SMTP gateway is enabled
        welcome_email_sent: Optional[bool] = None
        welcome_email_error: Optional[str] = None
        if payload.send_welcome_email:
            try:
                from app.modules.notifications.email_service import (
                    EmailService,
                    _send_smtp_sync,
                    render_corporate_html_email,
                )

                portal_url = "http://127.0.0.1:3000"
                email_srv = EmailService(self.repo.session)
                config = await email_srv.get_or_create_config()
                if config.is_enabled and config.smtp_host:
                    subject = "Welcome to BRIDGES Control Tower — Account Provisioned"
                    body_text = (
                        f"Hello {user.full_name},\n\n"
                        f"Your BRIDGES Shipment Exception Control Tower account has been created.\n\n"
                        f"Portal URL: {portal_url}\n"
                        f"Login Email: {user.email}\n"
                        f"Assigned Role: {role_label}\n"
                        f"Temporary Password: {payload.password}\n\n"
                        f"Click the button below or visit {portal_url} to sign in and update your password."
                    )
                    html_body = render_corporate_html_email(
                        title="Operator Account Provisioned",
                        body_text=body_text,
                        action_event="ACCOUNT_ONBOARDING",
                        context={
                            "carrierName": role_label,
                            "shipmentId": user.email,
                            "actionUrl": portal_url,
                        },
                    )
                    ok, msg, _ = await asyncio.to_thread(
                        _send_smtp_sync,
                        config.smtp_host,
                        config.smtp_port,
                        config.security_protocol,
                        config.smtp_username,
                        config.smtp_password,
                        config.sender_name,
                        config.sender_email,
                        [user.email],
                        subject,
                        html_body,
                        body_text,
                        config.reply_to_email,
                    )
                    email_log = Notification(
                        recipient_id=user.id,
                        recipient_email=user.email,
                        channel=NotificationChannel.EMAIL.value,
                        priority=NotificationPriority.MEDIUM.value,
                        title=subject,
                        message=msg,
                        status=NotificationStatus.SENT.value if ok else NotificationStatus.FAILED.value,
                    )
                    self.repo.session.add(email_log)
                    await self.repo.session.flush()
                    welcome_email_sent = ok
                    welcome_email_error = None if ok else msg
                else:
                    welcome_email_sent = False
                    welcome_email_error = "SMTP gateway is disabled or not configured in Settings."
            except Exception as exc:
                logger.warning(f"Welcome email dispatch skipped/failed for {user.email}: {exc}")
                welcome_email_sent = False
                welcome_email_error = str(exc)

        # Refresh and return detailed user
        created_user = await self.repo.get_by_id(user.id)
        return self._to_detail_response(
            created_user or user,
            welcome_email_sent=welcome_email_sent,
            welcome_email_error=welcome_email_error,
        )

    async def list_users(
        self,
        search: Optional[str] = None,
        is_active: Optional[bool] = None,
        role_name: Optional[str] = None,
        page: int = 1,
        page_size: int = 20,
    ) -> PaginatedResponse[UserListItemResponse]:
        """Retrieve paginated, filtered list of users."""
        users, total_items = await self.repo.list_users_paginated(
            search=search,
            is_active=is_active,
            role_name=role_name,
            page=page,
            page_size=page_size,
        )

        total_pages = math.ceil(total_items / page_size) if total_items > 0 else 0

        items = [
            UserListItemResponse(
                id=u.id,
                email=u.email,
                full_name=u.full_name,
                is_active=u.is_active,
                is_verified=u.is_verified,
                created_at=u.created_at,
                roles=[RoleResponse.model_validate(r) for r in u.roles],
            )
            for u in users
        ]

        pagination = PaginationMetadata(
            page=page,
            page_size=page_size,
            total_items=total_items,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        )

        return PaginatedResponse(data=items, pagination=pagination)

    async def get_user_by_id(self, user_id: uuid.UUID) -> UserDetailResponse:
        """Fetch user by unique UUID."""
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise EntityNotFoundException("User", user_id)
        return self._to_detail_response(user)

    async def update_user(self, user_id: uuid.UUID, payload: UserUpdateRequest) -> UserDetailResponse:
        """Update user profile information, active status, and assigned roles."""
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise EntityNotFoundException("User", user_id)

        if payload.email and payload.email.lower().strip() != user.email:
            existing = await self.repo.get_by_email(payload.email)
            if existing and existing.id != user_id:
                raise ConflictException(f"Email '{payload.email}' is already in use by another user.")
            user.email = payload.email.lower().strip()

        if payload.full_name is not None:
            user.full_name = payload.full_name.strip()

        if payload.is_active is not None:
            if not payload.is_active and user.is_active:
                if "System Administrator" in [r.name for r in user.roles]:
                    if await self.repo.count_active_admins() <= 1:
                        raise BusinessRuleViolationException(
                            message="Cannot deactivate the last active System Administrator.",
                            rule="RULE_PREVENT_ADMIN_LOCKOUT",
                        )
                await self.repo.revoke_all_user_sessions(user_id)
            user.is_active = payload.is_active

        await self.repo.update(user)
        if payload.is_active is not None:
            await self._sync_carrier_resource_status(user, payload.is_active)

        if payload.role_ids is not None:
            for role_id in payload.role_ids:
                role = await self.role_repo.get_role_by_id(role_id)
                if not role:
                    raise EntityNotFoundException("Role", role_id)
            await self.repo.sync_roles(user.id, payload.role_ids)
            await self.repo.revoke_all_user_sessions(user.id)

        updated_user = await self.repo.get_by_id(user_id)
        return self._to_detail_response(updated_user or user)

    async def delete_user(self, user_id: uuid.UUID, actor_id: uuid.UUID) -> None:
        """Delete a user account with self-deletion and last-admin protections."""
        if user_id == actor_id:
            raise BusinessRuleViolationException(
                message="You cannot delete your own active administrator account.",
                rule="RULE_PREVENT_SELF_DELETE",
            )
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise EntityNotFoundException("User", user_id)

        if user.is_active and "System Administrator" in [r.name for r in user.roles]:
            if await self.repo.count_active_admins() <= 1:
                raise BusinessRuleViolationException(
                    message="Cannot delete the last active System Administrator.",
                    rule="RULE_PREVENT_ADMIN_LOCKOUT",
                )

        await self.repo.revoke_all_user_sessions(user_id)
        await self.repo.delete_user(user)
        logger.info(f"User {user.email} deleted by {actor_id}.")

    async def set_user_status(
        self,
        user_id: uuid.UUID,
        is_active: bool,
        actor_id: uuid.UUID,
    ) -> UserDetailResponse:
        """Activate or deactivate a user account with safety checks."""
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise EntityNotFoundException("User", user_id)

        # Safety Check: Prevent deactivating the last active System Administrator
        if not is_active and user.is_active:
            user_roles_names = [r.name for r in user.roles]
            if "System Administrator" in user_roles_names:
                active_admins = await self.repo.count_active_admins()
                if active_admins <= 1:
                    raise BusinessRuleViolationException(
                        message="Cannot deactivate the last active System Administrator.",
                        rule="RULE_PREVENT_ADMIN_LOCKOUT",
                    )

            # Invalidate all active user sessions upon deactivation
            await self.repo.revoke_all_user_sessions(user_id)
            logger.info(f"User {user.email} deactivated by {actor_id}; all active sessions terminated.")

        user.is_active = is_active
        await self.repo.update(user)
        await self._sync_carrier_resource_status(user, is_active)
        updated_user = await self.repo.get_by_id(user_id)
        return self._to_detail_response(updated_user or user)

    async def sync_user_roles(self, user_id: uuid.UUID, role_ids: List[uuid.UUID]) -> UserDetailResponse:
        """Synchronize assigned roles for a user."""
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise EntityNotFoundException("User", user_id)

        # Validate that all role IDs exist
        for role_id in role_ids:
            role = await self.role_repo.get_role_by_id(role_id)
            if not role:
                raise EntityNotFoundException("Role", role_id)

        await self.repo.sync_roles(user_id, role_ids)

        # Revoke user sessions so JWT reflects updated role claims on next login
        await self.repo.revoke_all_user_sessions(user_id)

        updated_user = await self.repo.get_by_id(user_id)
        return self._to_detail_response(updated_user or user)

    async def admin_reset_password(self, user_id: uuid.UUID, new_password: str) -> None:
        """Administrator resets user password and revokes all active sessions."""
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise EntityNotFoundException("User", user_id)

        user.hashed_password = hash_password(new_password)
        user.failed_login_attempts = 0
        user.locked_until = None
        await self.repo.update(user)

        # Revoke all active sessions
        await self.repo.revoke_all_user_sessions(user_id)
        logger.info(f"Password reset by admin for user {user.email}; all existing sessions terminated.")

    async def _sync_carrier_resource_status(self, user: User, is_active: bool) -> None:
        """Keep linked FleetResource(type='Carrier') status in sync with user active state."""
        try:
            from sqlalchemy import or_, select
            from app.modules.resources.models import FleetResource

            target_status = "Active" if is_active else "Deactivated"
            carrier_prefix = (user.full_name or "").split(" (")[0].strip()
            conditions = [FleetResource.plate_number == user.email]
            if carrier_prefix:
                conditions.append(FleetResource.carrier_name == carrier_prefix)
            stmt = select(FleetResource).where(
                FleetResource.type == "Carrier",
                or_(*conditions),
            )
            resources = (await self.repo.session.execute(stmt)).scalars().all()
            for res in resources:
                res.status = target_status
            if resources:
                await self.repo.session.flush()
        except Exception as exc:
            logger.warning(f"Carrier resource status sync skipped for {user.email}: {exc}")

    def _to_detail_response(
        self,
        user: User,
        welcome_email_sent: Optional[bool] = None,
        welcome_email_error: Optional[str] = None,
    ) -> UserDetailResponse:
        """Helper to convert User model to UserDetailResponse."""
        return UserDetailResponse(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            is_active=user.is_active,
            is_verified=user.is_verified,
            failed_login_attempts=user.failed_login_attempts,
            locked_until=user.locked_until,
            created_at=user.created_at,
            updated_at=user.updated_at,
            roles=[RoleResponse.model_validate(r) for r in user.roles],
            welcome_email_sent=welcome_email_sent,
            welcome_email_error=welcome_email_error,
        )
