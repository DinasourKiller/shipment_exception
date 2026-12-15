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
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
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
    UpdateRegionalPreferencesRequest,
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
    # Check if ANY System Administrator account/role assignment already exists (active or inactive)
    count_stmt = (
        select(func.count(User.id))
        .select_from(User)
        .join(user_roles, User.id == user_roles.c.user_id)
        .join(Role, user_roles.c.role_id == Role.id)
        .where(Role.name == "System Administrator")
    )
    res = await session.execute(count_stmt)
    existing_admin_count = res.scalar() or 0
    if existing_admin_count > 0:
        raise ConflictException(
            "System is already initialized with a System Administrator. Initial setup is locked."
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
        raise ConflictException("An account with this email already exists; initial admin bootstrap cannot overwrite existing users.")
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
    auth_header = request.headers.get("authorization") or ""
    if auth_header.startswith("Bearer "):
        try:
            from app.core.jwt import decode_access_token, revoke_access_token_jti
            payload = decode_access_token(auth_header.split(" ", 1)[1].strip())
            revoke_access_token_jti(payload.get("jti"), payload.get("exp"))
        except Exception:
            pass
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
            preferred_country=getattr(current_user, "preferred_country", "US") or "US",
            preferred_currency=getattr(current_user, "preferred_currency", "USD") or "USD",
            preferred_timezone=getattr(current_user, "preferred_timezone", "UTC") or "UTC",
            preferred_locale=getattr(current_user, "preferred_locale", "en-US") or "en-US",
            unit_system=getattr(current_user, "unit_system", "METRIC") or "METRIC",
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
            preferred_country=getattr(db_user, "preferred_country", "US") or "US",
            preferred_currency=getattr(db_user, "preferred_currency", "USD") or "USD",
            preferred_timezone=getattr(db_user, "preferred_timezone", "UTC") or "UTC",
            preferred_locale=getattr(db_user, "preferred_locale", "en-US") or "en-US",
            unit_system=getattr(db_user, "unit_system", "METRIC") or "METRIC",
        ),
        message=f"Personal workspace design updated to '{db_user.ui_design_theme}'.",
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/me/preferences",
    response_model=ApiResponse[UserResponse],
    summary="Persist current user's regional display preferences",
)
async def update_my_regional_preferences(
    payload: UpdateRegionalPreferencesRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[UserResponse]:
    """Update ONLY the authenticated user's regional display preferences (country/currency/timezone/units)."""
    from app.core.regional_context import RegionalContextResolver

    db_user = (await session.execute(select(User).where(User.id == current_user.id))).scalar_one()
    if payload.preferred_country is not None:
        cc = payload.preferred_country.strip().upper()
        defaults = RegionalContextResolver.get_country_defaults(cc)
        db_user.preferred_country = cc
        if payload.preferred_currency is None:
            db_user.preferred_currency = defaults["currency"]
        if payload.preferred_timezone is None:
            db_user.preferred_timezone = defaults["timezone"]
        if payload.preferred_locale is None:
            db_user.preferred_locale = defaults["locale"]
        if payload.unit_system is None:
            db_user.unit_system = defaults["units"]

    if payload.preferred_currency is not None:
        db_user.preferred_currency = payload.preferred_currency.strip().upper()
    if payload.preferred_timezone is not None:
        db_user.preferred_timezone = payload.preferred_timezone.strip()
    if payload.preferred_locale is not None:
        db_user.preferred_locale = payload.preferred_locale.strip()
    if payload.unit_system is not None:
        db_user.unit_system = payload.unit_system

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
            ui_design_theme=getattr(db_user, "ui_design_theme", "default") or "default",
            preferred_country=db_user.preferred_country,
            preferred_currency=db_user.preferred_currency,
            preferred_timezone=db_user.preferred_timezone,
            preferred_locale=db_user.preferred_locale,
            unit_system=db_user.unit_system,
        ),
        message="Regional preferences updated.",
        correlation_id=get_correlation_id(),
    )


class RecoveryEmailRequest(BaseModel):
    recovery_email: EmailStr


class RecoveryEmailVerifyRequest(BaseModel):
    otp: str = Field(..., min_length=6, max_length=6)


@router.get("/account-security", summary="Get primary & verified recovery email status")
async def get_account_security(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[dict]:
    db_user = (await session.execute(select(User).where(User.id == current_user.id))).scalar_one()
    return ApiResponse(
        success=True,
        data={
            "primary_email": db_user.email,
            "recovery_email": db_user.recovery_email,
            "recovery_email_verified": bool(db_user.recovery_email_verified),
        },
        correlation_id=get_correlation_id(),
    )


@router.post("/recovery-email/request-otp", summary="Add/update recovery email and send verification OTP")
async def request_recovery_email_otp(
    payload: RecoveryEmailRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
    settings: Settings = Depends(get_app_settings),
) -> ApiResponse[dict]:
    import hashlib
    import secrets
    from datetime import datetime, timedelta, timezone

    target_email = str(payload.recovery_email).strip().lower()
    db_user = (await session.execute(select(User).where(User.id == current_user.id))).scalar_one()
    if target_email == db_user.email.strip().lower():
        raise HTTPException(status_code=400, detail="Recovery email must differ from your primary login email.")

    conflict = (await session.execute(select(User).where(User.email == target_email, User.id != db_user.id))).scalar_one_or_none()
    if conflict:
        raise HTTPException(status_code=409, detail="This email is already used as a primary login for another account.")

    otp = f"{secrets.randbelow(1000000):06d}"
    db_user.recovery_email = target_email
    db_user.recovery_email_verified = False
    db_user.recovery_email_otp_hash = f"0:{hashlib.sha256(otp.encode('utf-8')).hexdigest()}"
    db_user.recovery_email_otp_expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    await session.flush()

    email_sent = False
    try:
        from app.modules.notifications.email_service import EmailService
        res = await EmailService(session).send_direct_email(
            to_email=target_email,
            subject="[BRIDGES Security] Verify Your Recovery Email",
            body=f"Your verification code for setting {target_email} as your recovery email is: {otp}\n\nThis code expires in 10 minutes.",
            event_code="RECOVERY_EMAIL_OTP",
        )
        email_sent = bool(res.get("success"))
    except Exception:
        pass

    try:
        from app.modules.audit.service import AuditService
        await AuditService(session).record_event(
            action="RECOVERY_EMAIL_OTP_REQUESTED",
            resource_type="USER",
            resource_id=str(db_user.id),
            actor_id=db_user.id,
            state_after={"recovery_email": target_email, "verified": False},
        )
    except Exception:
        pass

    await session.commit()
    show_preview = (not email_sent) and (not settings.is_production)
    return ApiResponse(
        success=True,
        data={"recovery_email": target_email, "email_sent": email_sent, "otp_preview": otp if show_preview else None},
        message=f"Verification OTP sent to {target_email}." if email_sent else (f"OTP generated (SMTP offline; dev preview: {otp})." if show_preview else "Verification OTP dispatched."),
        correlation_id=get_correlation_id(),
    )


@router.post("/recovery-email/verify", summary="Verify recovery email ownership via OTP")
async def verify_recovery_email(
    payload: RecoveryEmailVerifyRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[dict]:
    import hashlib
    import hmac
    from datetime import datetime, timezone

    db_user = (await session.execute(select(User).where(User.id == current_user.id))).scalar_one()
    if not db_user.recovery_email or not db_user.recovery_email_otp_hash:
        raise HTTPException(status_code=400, detail="No pending recovery email verification found.")
    if not db_user.recovery_email_otp_expires_at or datetime.now(timezone.utc) > db_user.recovery_email_otp_expires_at:
        db_user.recovery_email_otp_hash = None
        db_user.recovery_email_otp_expires_at = None
        await session.commit()
        raise HTTPException(status_code=400, detail="Verification OTP expired. Please request a new code.")

    stored = db_user.recovery_email_otp_hash
    if ":" in stored:
        attempts_str, expected_hash = stored.split(":", 1)
        attempts = int(attempts_str) if attempts_str.isdigit() else 0
    else:
        attempts, expected_hash = 0, stored

    otp_hash = hashlib.sha256(payload.otp.strip().encode("utf-8")).hexdigest()
    if not hmac.compare_digest(otp_hash, expected_hash):
        attempts += 1
        if attempts >= 5:
            db_user.recovery_email_otp_hash = None
            db_user.recovery_email_otp_expires_at = None
            await session.commit()
            raise HTTPException(status_code=429, detail="Too many failed OTP attempts. Please request a new verification code.")
        db_user.recovery_email_otp_hash = f"{attempts}:{expected_hash}"
        await session.commit()
        raise HTTPException(status_code=400, detail="Invalid verification OTP.")

    db_user.recovery_email_verified = True
    db_user.recovery_email_otp_hash = None
    db_user.recovery_email_otp_expires_at = None
    try:
        from app.modules.audit.service import AuditService
        await AuditService(session).record_event(
            action="RECOVERY_EMAIL_VERIFIED",
            resource_type="USER",
            resource_id=str(db_user.id),
            actor_id=db_user.id,
            state_after={"recovery_email": db_user.recovery_email, "verified": True},
        )
    except Exception:
        pass

    await session.commit()
    return ApiResponse(
        success=True,
        data={"recovery_email": db_user.recovery_email, "recovery_email_verified": True},
        message=f"Recovery email {db_user.recovery_email} verified successfully.",
        correlation_id=get_correlation_id(),
    )


@router.delete("/recovery-email", summary="Remove verified recovery email")
async def remove_recovery_email(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[dict]:
    db_user = (await session.execute(select(User).where(User.id == current_user.id))).scalar_one()
    old = db_user.recovery_email
    db_user.recovery_email = None
    db_user.recovery_email_verified = False
    db_user.recovery_email_otp_hash = None
    db_user.recovery_email_otp_expires_at = None
    try:
        from app.modules.audit.service import AuditService
        await AuditService(session).record_event(
            action="RECOVERY_EMAIL_REMOVED",
            resource_type="USER",
            resource_id=str(db_user.id),
            actor_id=db_user.id,
            state_before={"recovery_email": old},
        )
    except Exception:
        pass
    await session.commit()
    return ApiResponse(success=True, data={"removed": True}, message="Recovery email removed.", correlation_id=get_correlation_id())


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
    from app.core.jwt import revoke_user_tokens_before
    revoke_user_tokens_before(current_user.id)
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
