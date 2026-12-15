"""Pydantic Schemas for Authentication Request and Response Models."""

import uuid
from datetime import datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class LoginRequest(BaseModel):
    """Credentials required to authenticate."""

    email: EmailStr = Field(..., description="User email address")
    password: str = Field(..., min_length=1, description="User plaintext password")


class RegisterRequest(BaseModel):
    """Credentials and profile required to register an account."""

    model_config = ConfigDict(extra="forbid")

    email: EmailStr = Field(..., description="Corporate email address")
    password: str = Field(..., min_length=8, description="User plaintext password (minimum 8 characters)")
    full_name: str = Field(..., min_length=2, description="Full name of user")
    role_name: Optional[str] = Field(default="Carrier", description="Requested non-privileged role name")


class TokenResponse(BaseModel):
    """Response returned upon successful authentication or token refresh."""

    access_token: str = Field(..., description="Short-lived RS256 JWT access token")
    token_type: str = Field(default="Bearer", description="Token schema type")
    expires_in: int = Field(..., description="Access token expiration window in seconds")


class UserResponse(BaseModel):
    """Public user profile information."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID = Field(..., description="Unique user identifier")
    email: EmailStr = Field(..., description="User email address")
    full_name: str = Field(..., description="Full legal name")
    is_active: bool = Field(..., description="Account active status")
    is_verified: bool = Field(..., description="Email verification status")
    created_at: datetime = Field(..., description="Account creation timestamp")
    roles: List[str] = Field(default_factory=list, description="Assigned role names")
    ui_design_theme: str = Field(default="default", description="Per-user UI design preference")
    preferred_country: Optional[str] = Field(default="US", description="ISO 3166-1 alpha-2 country code")
    preferred_currency: Optional[str] = Field(default="USD", description="ISO 4217 display currency code")
    preferred_timezone: Optional[str] = Field(default="UTC", description="IANA timezone string")
    preferred_locale: Optional[str] = Field(default="en-US", description="BCP 47 locale tag")
    unit_system: Optional[str] = Field(default="METRIC", description="METRIC or IMPERIAL")


class UpdateDesignThemeRequest(BaseModel):
    """Per-user UI design view preference update (strictly allowlisted)."""

    model_config = ConfigDict(extra="forbid")

    ui_design_theme: Literal["default", "manga", "liquid_glass"]


class UpdateRegionalPreferencesRequest(BaseModel):
    """Per-user regional display preferences (never modifies authorization permissions)."""

    model_config = ConfigDict(extra="forbid")

    preferred_country: Optional[str] = Field(default=None, min_length=2, max_length=2)
    preferred_currency: Optional[str] = Field(default=None, min_length=3, max_length=3)
    preferred_timezone: Optional[str] = Field(default=None, min_length=2, max_length=64)
    preferred_locale: Optional[str] = Field(default=None, min_length=2, max_length=20)
    unit_system: Optional[Literal["METRIC", "IMPERIAL"]] = None


class ChangePasswordRequest(BaseModel):
    """Payload to update an authenticated user's password."""

    current_password: str = Field(..., min_length=8, description="Existing plaintext password")
    new_password: str = Field(..., min_length=8, description="New plaintext password (min 8 characters)")
    captcha_id: str = Field(..., min_length=8, description="Server-issued CAPTCHA challenge ID")
    captcha_answer: str = Field(..., min_length=4, max_length=12, description="Human verification CAPTCHA code")


class ForgotPasswordRequest(BaseModel):
    """Payload to initiate a password reset flow."""

    email: EmailStr = Field(..., description="Registered user email address")
    reset_base_url: Optional[str] = Field(default=None, max_length=255, description="Frontend origin for reset link")


class ResetPasswordRequest(BaseModel):
    """Complete password reset using single-use token."""

    token: str = Field(..., min_length=16, max_length=256)
    new_password: str = Field(..., min_length=8, max_length=128)


class SystemStatusResponse(BaseModel):
    """Response indicating whether the system has been initialized with a System Administrator."""

    initialized: bool = Field(..., description="Whether the system has at least one active System Administrator")
    has_system_admin: bool = Field(..., description="Alias for initialized")
    total_system_admins: int = Field(default=0, description="Total active System Administrators in database")
    system_name: str = Field(default="BRIDGES Exception Control Tower", description="Platform branding")


class InitializeAdminRequest(BaseModel):
    """Payload to create the master System Administrator on initial application setup."""

    email: EmailStr = Field(..., description="Master administrator work email address")
    password: str = Field(..., min_length=6, description="Master administrator plaintext password")
    full_name: str = Field(..., min_length=2, description="Master administrator full name")


class MessageResponse(BaseModel):
    """Generic message response."""

    message: str = Field(..., description="Informational message")


class SsoProviderInfo(BaseModel):
    """Metadata for a Customer SSO identity provider."""

    provider: str
    display_name: str
    protocol: str
    configured: bool
    role_scope: str = "Customer"


class SsoAuthorizeRequest(BaseModel):
    """Request payload to initiate PKCE OIDC/OAuth2 SSO flow."""

    provider: str = Field(..., min_length=2, max_length=32)
    redirect_uri: str = Field(..., min_length=8, max_length=500)


class SsoAuthorizeResponse(BaseModel):
    """Authorization URL and state token for SSO redirect."""

    authorization_url: str
    state: str


class SsoCallbackRequest(BaseModel):
    """Callback payload completing PKCE OIDC/OAuth2 SSO login."""

    provider: str = Field(..., min_length=2, max_length=32)
    code: str = Field(..., min_length=1, max_length=2048)
    state: str = Field(..., min_length=8, max_length=512)
    redirect_uri: str = Field(..., min_length=8, max_length=500)
