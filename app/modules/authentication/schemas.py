"""Pydantic Schemas for Authentication Request and Response Models."""

import uuid
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class LoginRequest(BaseModel):
    """Credentials required to authenticate."""

    email: EmailStr = Field(..., description="User email address")
    password: str = Field(..., min_length=1, description="User plaintext password")


class RegisterRequest(BaseModel):
    """Credentials and profile required to register an account."""

    email: EmailStr = Field(..., description="Corporate email address")
    password: str = Field(..., min_length=6, description="User plaintext password (minimum 6 characters)")
    full_name: str = Field(..., min_length=2, description="Full name of user")
    role_name: Optional[str] = Field(default="Control Tower Analyst", description="Assigned role name")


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


class ChangePasswordRequest(BaseModel):
    """Payload to update an authenticated user's password."""

    current_password: str = Field(..., min_length=8, description="Existing plaintext password")
    new_password: str = Field(..., min_length=8, description="New plaintext password (min 8 characters)")


class ForgotPasswordRequest(BaseModel):
    """Payload to initiate a password reset flow."""

    email: EmailStr = Field(..., description="Registered user email address")


class MessageResponse(BaseModel):
    """Generic message response."""

    message: str = Field(..., description="Informational message")
