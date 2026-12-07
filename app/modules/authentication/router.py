"""Authentication API Endpoints.

Implements versioned authentication endpoints:
- POST /api/v1/auth/login
- POST /api/v1/auth/refresh
- POST /api/v1/auth/logout
- GET  /api/v1/auth/me
- POST /api/v1/auth/change-password
- POST /api/v1/auth/forgot-password
"""

from typing import List, Optional
from fastapi import APIRouter, Cookie, Depends, Request, Response, status
from sqlalchemy import select, func, delete, insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.constants import REFRESH_TOKEN_COOKIE_NAME
from app.common.schemas import ApiResponse
from app.config import Settings, get_settings
from app.core.csrf import validate_same_origin_request
from app.core.exceptions import (
    ConflictException,
    EntityNotFoundException,
    ForbiddenException,
    UnauthorizedException,
)
from app.core.logging import get_correlation_id, get_logger
from app.core.security import hash_password
from app.database.connection import get_db_session
from app.dependencies import get_app_settings, get_auth_service, get_current_user
from app.modules.authentication.captcha import generate_captcha, verify_captcha
from app.modules.authentication.models import User
from app.modules.authentication.schemas import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    InitializeAdminRequest,
    LoginRequest,
    MessageResponse,
    RegisterRequest,
    ResetPasswordRequest,
    SsoAuthorizeRequest,
    SsoAuthorizeResponse,
    SsoCallbackRequest,
    SsoProviderInfo,
    SystemStatusResponse,
    TokenResponse,
    UpdateDesignThemeRequest,
    UserResponse,
)
from app.modules.authentication.sso import (
    build_authorization_url,
    complete_customer_sso_login,
    list_sso_providers,
)
from app.modules.authentication.service import AuthenticationService
from app.modules.roles.models import Role, user_roles

router = APIRouter()
logger = get_logger("control_tower.auth_router")


def _set_refresh_token_cookie(
    response: Response,
    raw_token: str,
    settings: Settings,
) -> None:
    """Helper to set secure, HttpOnly refresh token cookie."""
    max_age = settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60
    response.set_cookie(
        key=REFRESH_TOKEN_COOKIE_NAME,
        value=raw_token,
        max_age=max_age,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN if settings.COOKIE_DOMAIN else None,
        path="/api/v1/auth",
    )


def _clear_refresh_token_cookie(response: Response, settings: Settings) -> None:
    """Helper to clear refresh token cookie on logout."""
    response.delete_cookie(
        key=REFRESH_TOKEN_COOKIE_NAME,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        domain=settings.COOKIE_DOMAIN if settings.COOKIE_DOMAIN else None,
        path="/api/v1/auth",
    )


@router.get(
    "/system-status",
    response_model=ApiResponse[SystemStatusResponse],
    summary="Check system initialization status",
    description="Returns whether the control tower has been bootstrapped with at least one active System Administrator.",
)
async def get_system_status(
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[SystemStatusResponse]:
    """Check if any active System Administrator exists in database."""
    stmt = (
        select(func.count(User.id))
        .select_from(User)
        .join(user_roles, User.id == user_roles.c.user_id)
        .join(Role, user_roles.c.role_id == Role.id)
        .where(Role.name == "System Administrator", User.is_active == True)
    )
    res = await session.execute(stmt)
    admin_count = res.scalar() or 0
    has_admin = admin_count > 0

    return ApiResponse(
        success=True,
        data=SystemStatusResponse(
            initialized=has_admin,
            has_system_admin=has_admin,
            total_system_admins=admin_count,
        ),
        message="System status checked successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/initialize-admin",
    response_model=ApiResponse[TokenResponse],
    status_code=status.HTTP_201_CREATED,
    summary="First-time setup: initialize master System Administrator",
    description="Permitted ONLY when zero active System Administrators exist in database.",
)
async def initialize_admin(
    payload: InitializeAdminRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_db_session),
    service: AuthenticationService = Depends(get_auth_service),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[TokenResponse]:
    """Bootstrap master System Administrator profile when no system administrator exists."""
    # Check if a System Administrator already exists
    count_stmt = (
        select(func.count(User.id))
        .select_from(User)
        .join(user_roles, User.id == user_roles.c.user_id)
        .join(Role, user_roles.c.role_id == Role.id)
        .where(Role.name == "System Administrator", User.is_active == True)
    )
    res = await session.execute(count_stmt)
    existing_admin_count = res.scalar() or 0
    if existing_admin_count > 0:
        raise ConflictException(
            "System is already initialized with an active System Administrator. Initial setup is locked."
        )

    clean_email = payload.email.lower().strip()
    clean_name = payload.full_name.strip()

    # Find or create System Administrator role
    role_stmt = select(Role).where(Role.name == "System Administrator")
    role_res = await session.execute(role_stmt)
    admin_role = role_res.scalar_one_or_none()

    if not admin_role:
        admin_role = Role(
            name="System Administrator",
            description="Master system administrator with unrestricted control tower privileges",
        )
        session.add(admin_role)
        await session.commit()
        await session.refresh(admin_role)

    hashed_pwd = hash_password(payload.password)

    # Check if a user with this email already exists
    user_stmt = select(User).where(User.email == clean_email)
    user_res = await session.execute(user_stmt)
    user = user_res.scalar_one_or_none()

    if user:
        user.full_name = clean_name
        user.hashed_password = hashed_pwd
        user.is_active = True
        user.is_verified = True
    else:
        user = User(
            email=clean_email,
            hashed_password=hashed_pwd,
            full_name=clean_name,
            is_active=True,
            is_verified=True,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)

    # Assign System Administrator role
    await session.execute(delete(user_roles).where(user_roles.c.user_id == user.id))
    await session.execute(insert(user_roles).values(user_id=user.id, role_id=admin_role.id))
    await session.commit()

    # Authenticate and issue token pair
    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    token_response, raw_refresh_token = await service.authenticate(
        email=clean_email,
        password=payload.password,
        ip_address=client_ip,
        user_agent=user_agent,
    )
    _set_refresh_token_cookie(response, raw_refresh_token, settings)

    logger.info(f"Primary System Administrator initialized: {clean_email}")
    return ApiResponse(
        success=True,
        data=token_response,
        message="Primary System Administrator initialized successfully. Workspace ready.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/login",
    response_model=ApiResponse[TokenResponse],
    summary="Authenticate user and issue token pair",
    description="Authenticates credentials. Returns access token in JSON and sets HttpOnly refresh token cookie.",
)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    service: AuthenticationService = Depends(get_auth_service),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[TokenResponse]:
    client_ip = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    token_response, raw_refresh_token = await service.authenticate(
        email=payload.email,
        password=payload.password,
        ip_address=client_ip,
        user_agent=user_agent,
    )

    _set_refresh_token_cookie(response, raw_refresh_token, settings)

    return ApiResponse(
        success=True,
        data=token_response,
        message="Authentication successful.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/refresh",
    response_model=ApiResponse[TokenResponse],
    summary="Rotate refresh token and issue new access token",
    description="Rotates opaque refresh token from HttpOnly cookie. Replaces old token and issues fresh JWT.",
)
async def refresh_token(
    request: Request,
    response: Response,
    refresh_token: Optional[str] = Cookie(default=None, alias=REFRESH_TOKEN_COOKIE_NAME),
    service: AuthenticationService = Depends(get_auth_service),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[TokenResponse]:
    validate_same_origin_request(request, settings.ALLOWED_ORIGINS)
    if not refresh_token:
        raise UnauthorizedException("Refresh token cookie is missing.")

    token_response, new_raw_token = await service.rotate_refresh_token(refresh_token)
    _set_refresh_token_cookie(response, new_raw_token, settings)

    return ApiResponse(
        success=True,
        data=token_response,
        message="Session refreshed successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/logout",
    response_model=ApiResponse[MessageResponse],
    summary="Revoke session and clear refresh token cookie",
)
async def logout(
    request: Request,
    response: Response,
    refresh_token: Optional[str] = Cookie(default=None, alias=REFRESH_TOKEN_COOKIE_NAME),
    service: AuthenticationService = Depends(get_auth_service),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[MessageResponse]:
    validate_same_origin_request(request, settings.ALLOWED_ORIGINS)
    await service.logout(refresh_token)
    _clear_refresh_token_cookie(response, settings)

    return ApiResponse(
        success=True,
        data=MessageResponse(message="Successfully logged out."),
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/roles",
    response_model=ApiResponse[List[str]],
    summary="List available roles for user registration",
)
async def get_available_roles(
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[List[str]]:
    """Return distinct enterprise roles for dynamic role creation."""
    stmt = (
        select(Role.name)
        .where(
            ~Role.name.like("Test %"),
            ~Role.name.like("Custom %"),
        )
        .order_by(Role.name)
    )
    res = await session.execute(stmt)
    role_names = [name for (name,) in res.all()]
    # Only expose authentic enterprise operational roles
    priority_order = [
        "System Administrator",
        "Control Tower Analyst",
        "Carrier",
        "Warehouse Supervisor",
        "Customer Service",
    ]
    ordered_roles = [r for r in priority_order if r in role_names]
    return ApiResponse(
        success=True,
        data=ordered_roles,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/register",
    response_model=ApiResponse[UserResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user account with designated role",
)
async def register(
    payload: RegisterRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[UserResponse]:
    clean_email = payload.email.lower().strip()
    clean_name = payload.full_name.strip()

    # Check for existing email
    stmt = select(User).where(User.email == clean_email)
    res = await session.execute(stmt)
    existing = res.scalar_one_or_none()
    if existing:
        raise ConflictException(f"User with email '{clean_email}' already exists in database.")

    # Enforce server-side role assignment policy: public registration cannot assign privileged roles
    requested_role = (payload.role_name or "Carrier").strip()
    self_reg_allowed_roles = {"Carrier", "Customer"}
    if requested_role not in self_reg_allowed_roles:
        raise ForbiddenException(
            "Self-registration cannot assign privileged roles. Please contact a System Administrator."
        )

    role_stmt = select(Role).where(Role.name == requested_role)
    role_res = await session.execute(role_stmt)
    role = role_res.scalar_one_or_none()
    if not role:
        fallback_stmt = select(Role).where(Role.name.in_(list(self_reg_allowed_roles))).limit(1)
        role = (await session.execute(fallback_stmt)).scalar_one_or_none()

    # Hash password with Argon2id
    hashed_pwd = hash_password(payload.password)

    new_user = User(
        email=clean_email,
        hashed_password=hashed_pwd,
        full_name=clean_name,
        is_active=True,
        is_verified=True,
    )
    session.add(new_user)
    await session.commit()

    if role:
        from sqlalchemy import insert
        await session.execute(insert(user_roles).values(user_id=new_user.id, role_id=role.id))
        await session.commit()

    role_names = [role.name] if role else [requested_role]
    from datetime import datetime, timezone
    user_resp = UserResponse(
        id=new_user.id,
        email=new_user.email,
        full_name=new_user.full_name,
        is_active=new_user.is_active,
        is_verified=new_user.is_verified,
        created_at=datetime.now(timezone.utc),
        roles=role_names,
    )

    logger.info(f"User {clean_email} registered successfully with role {role_names}.")
    return ApiResponse(
        success=True,
        data=user_resp,
        message=f"User {clean_email} created successfully.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/me",
    response_model=ApiResponse[UserResponse],
    summary="Get current authenticated user profile",
)
async def get_me(
    current_user: User = Depends(get_current_user),
) -> ApiResponse[UserResponse]:
    role_names = [r.name for r in current_user.roles] if hasattr(current_user, "roles") and current_user.roles else []
    return ApiResponse(
        success=True,
        data=UserResponse(
            id=current_user.id,
            email=current_user.email,
            full_name=current_user.full_name,
            is_active=current_user.is_active,
            is_verified=current_user.is_verified,
            created_at=current_user.created_at,
            roles=role_names,
            ui_design_theme=getattr(current_user, "ui_design_theme", "default") or "default",
        ),
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/me/design-theme",
    response_model=ApiResponse[UserResponse],
    summary="Persist current user's personal UI design view preference",
)
async def update_my_design_theme(
    payload: UpdateDesignThemeRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[UserResponse]:
    """Update ONLY the authenticated user's own UI design theme without affecting any other user."""
    db_user = (await session.execute(select(User).where(User.id == current_user.id))).scalar_one()
    db_user.ui_design_theme = payload.ui_design_theme
    await session.commit()
    await session.refresh(db_user)
    role_names = [r.name for r in db_user.roles] if hasattr(db_user, "roles") and db_user.roles else []
    return ApiResponse(
        success=True,
        data=UserResponse(
            id=db_user.id,
            email=db_user.email,
            full_name=db_user.full_name,
            is_active=db_user.is_active,
            is_verified=db_user.is_verified,
            created_at=db_user.created_at,
            roles=role_names,
            ui_design_theme=db_user.ui_design_theme,
        ),
        message=f"Personal workspace design updated to '{db_user.ui_design_theme}'.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/captcha",
    response_model=ApiResponse[dict],
    summary="Generate human verification CAPTCHA challenge",
)
async def get_captcha(
    current_user: User = Depends(get_current_user),
) -> ApiResponse[dict]:
    captcha_id, svg_data_uri = generate_captcha(current_user.id)
    return ApiResponse(
        success=True,
        data={"captcha_id": captcha_id, "svg_data_uri": svg_data_uri},
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/change-password",
    response_model=ApiResponse[MessageResponse],
    summary="Change authenticated user password",
)
async def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    current_user: User = Depends(get_current_user),
    service: AuthenticationService = Depends(get_auth_service),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[MessageResponse]:
    verify_captcha(payload.captcha_id, payload.captcha_answer, current_user.id)
    await service.change_password(
        user_id=current_user.id,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    _clear_refresh_token_cookie(response, settings)

    return ApiResponse(
        success=True,
        data=MessageResponse(message="Password changed successfully. Please log in again."),
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/forgot-password",
    response_model=ApiResponse[MessageResponse],
    summary="Request password reset",
)
async def forgot_password(
    payload: ForgotPasswordRequest,
    service: AuthenticationService = Depends(get_auth_service),
) -> ApiResponse[MessageResponse]:
    await service.request_password_reset(
        email=payload.email,
        reset_base_url=payload.reset_base_url,
    )
    return ApiResponse(
        success=True,
        data=MessageResponse(
            message="If an account exists with this email, password reset instructions have been dispatched."
        ),
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/reset-password",
    response_model=ApiResponse[MessageResponse],
    summary="Complete password reset using single-use token",
)
async def reset_password(
    payload: ResetPasswordRequest,
    response: Response,
    service: AuthenticationService = Depends(get_auth_service),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[MessageResponse]:
    await service.reset_password(
        raw_token=payload.token,
        new_password=payload.new_password,
    )
    _clear_refresh_token_cookie(response, settings)
    return ApiResponse(
        success=True,
        data=MessageResponse(message="Password has been reset successfully. Please sign in with your new password."),
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/sso/providers",
    response_model=ApiResponse[List[SsoProviderInfo]],
    summary="List Customer SSO providers",
)
async def get_sso_providers(
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[List[SsoProviderInfo]]:
    providers = [SsoProviderInfo(**item) for item in list_sso_providers(settings)]
    return ApiResponse(
        success=True,
        data=providers,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/sso/authorize",
    response_model=ApiResponse[SsoAuthorizeResponse],
    summary="Initiate PKCE OIDC/OAuth2 SSO flow for Customer role",
)
async def sso_authorize(
    payload: SsoAuthorizeRequest,
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[SsoAuthorizeResponse]:
    auth_url, state = build_authorization_url(
        provider=payload.provider,
        redirect_uri=payload.redirect_uri,
        settings=settings,
    )
    return ApiResponse(
        success=True,
        data=SsoAuthorizeResponse(authorization_url=auth_url, state=state),
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/sso/callback",
    response_model=ApiResponse[TokenResponse],
    summary="Complete PKCE OIDC/OAuth2 SSO login for Customer role",
)
async def sso_callback(
    payload: SsoCallbackRequest,
    response: Response,
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[TokenResponse]:
    token_response, raw_refresh_token = await complete_customer_sso_login(
        session=session,
        provider=payload.provider,
        code=payload.code,
        state=payload.state,
        redirect_uri=payload.redirect_uri,
        settings=settings,
    )
    _set_refresh_token_cookie(response, raw_refresh_token, settings)
    return ApiResponse(
        success=True,
        data=token_response,
        message="Customer SSO authentication successful.",
        correlation_id=get_correlation_id(),
    )
