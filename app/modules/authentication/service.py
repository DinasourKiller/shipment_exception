"""Authentication Business Logic Service.

Implements enterprise authentication workflows:
- Argon2id password verification and automatic rehashing.
- Account lockout policy on repeated authentication failures.
- Access token generation (RS256 JWT).
- Opaque Refresh Token issuance and single-use rotation.
- Automatic Token Reuse Detection (revokes entire user session family if reused).
"""

import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple
from urllib.parse import urlparse

from app.config import get_settings
from app.core.exceptions import UnauthorizedException
from app.core.jwt import create_access_token
from app.core.logging import get_logger
from app.core.security import (
    generate_opaque_token,
    hash_password,
    hash_token,
    needs_rehash,
    verify_password,
)
from app.modules.authentication.models import PasswordResetToken, RefreshToken, User
from app.modules.authentication.repository import AuthenticationRepository
from app.modules.authentication.schemas import TokenResponse

logger = get_logger("control_tower.auth_service")
settings = get_settings()

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_DURATION_MINUTES = 15


class AuthenticationService:
    """Service handling authentication business operations."""

    def __init__(self, repository: AuthenticationRepository) -> None:
        self.repo = repository

    async def authenticate(
        self,
        email: str,
        password: str,
        ip_address: Optional[str] = None,
        user_agent: Optional[str] = None,
    ) -> Tuple[TokenResponse, str]:
        """Authenticate user credentials, enforce lockout, and issue token pair."""
        now = datetime.now(timezone.utc)
        user = await self.repo.get_user_by_email(email)

        if not user:
            await self.repo.record_login_attempt(
                email=email,
                success=False,
                ip_address=ip_address,
                user_agent=user_agent,
                failure_reason="User not found",
            )
            raise UnauthorizedException("Invalid email or password.")

        # Check account lockout
        if user.locked_until and user.locked_until > now:
            remaining_mins = int((user.locked_until - now).total_seconds() / 60) + 1
            await self.repo.record_login_attempt(
                email=email,
                success=False,
                ip_address=ip_address,
                user_agent=user_agent,
                failure_reason="Account temporarily locked",
            )
            raise UnauthorizedException(
                f"Account is temporarily locked due to failed attempts. Try again in {remaining_mins} minutes."
            )

        # Check active status
        if not user.is_active:
            await self.repo.record_login_attempt(
                email=email,
                success=False,
                ip_address=ip_address,
                user_agent=user_agent,
                failure_reason="Account inactive",
            )
            raise UnauthorizedException("Invalid email or password.")

        # Verify password with Argon2id
        if not verify_password(password, user.hashed_password):
            user.failed_login_attempts += 1
            if user.failed_login_attempts >= MAX_FAILED_ATTEMPTS:
                user.locked_until = now + timedelta(minutes=LOCKOUT_DURATION_MINUTES)
                logger.warning(f"User account locked for {email} after {MAX_FAILED_ATTEMPTS} failed attempts.")

            await self.repo.update_user(user)
            await self.repo.record_login_attempt(
                email=email,
                success=False,
                ip_address=ip_address,
                user_agent=user_agent,
                failure_reason="Invalid password",
            )
            await self.repo.session.commit()
            raise UnauthorizedException("Invalid email or password.")

        # Password is valid - reset lock counters
        user.failed_login_attempts = 0
        user.locked_until = None

        # Check if hash needs upgrading
        if needs_rehash(user.hashed_password):
            user.hashed_password = hash_password(password)

        await self.repo.update_user(user)
        await self.repo.record_login_attempt(
            email=email,
            success=True,
            ip_address=ip_address,
            user_agent=user_agent,
        )

        return await self._create_tokens_for_user(user)

    async def rotate_refresh_token(self, raw_refresh_token: str) -> Tuple[TokenResponse, str]:
        """Validate and rotate an opaque refresh token with reuse detection."""
        now = datetime.now(timezone.utc)
        token_hash = hash_token(raw_refresh_token)

        token_record = await self.repo.get_refresh_token_by_hash(token_hash)
        if not token_record:
            raise UnauthorizedException("Invalid or unrecognized refresh token.")

        # Token Reuse Detection: If token is already revoked, an attack may be occurring
        if token_record.is_revoked:
            logger.critical(
                f"SECURITY ALERT: Refresh token reuse detected for user {token_record.user_id}! "
                f"Revoking all active sessions for this user."
            )
            await self.repo.revoke_all_user_tokens(token_record.user_id)
            raise UnauthorizedException(
                "Security alert: Token reuse detected. All active sessions have been terminated."
            )

        # Check token expiration
        if token_record.expires_at < now:
            await self.repo.revoke_refresh_token(token_record)
            raise UnauthorizedException("Refresh token has expired. Please log in again.")

        # Check user status
        user = await self.repo.get_user_by_id(token_record.user_id)
        if not user or not user.is_active:
            await self.repo.revoke_refresh_token(token_record)
            raise UnauthorizedException("User account is inactive or not found.")

        # Generate new replacement token
        new_raw_token = generate_opaque_token()
        new_token_hash = hash_token(new_raw_token)
        expires_at = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

        new_token_record = RefreshToken(
            user_id=user.id,
            token_hash=new_token_hash,
            expires_at=expires_at,
        )
        new_token_record = await self.repo.create_refresh_token(new_token_record)

        # Revoke the old token and link to replacement
        await self.repo.revoke_refresh_token(
            token=token_record,
            replaced_by_token_id=new_token_record.id,
        )

        # Issue new short-lived access token with user roles
        user_roles = [r.name for r in user.roles] if hasattr(user, "roles") and user.roles else []
        access_token = create_access_token(user_id=user.id, email=user.email, roles=user_roles)
        token_response = TokenResponse(
            access_token=access_token,
            token_type="Bearer",
            expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )

        return token_response, new_raw_token

    async def logout(self, raw_refresh_token: Optional[str]) -> None:
        """Revoke refresh token session on user logout."""
        if not raw_refresh_token:
            return

        token_hash = hash_token(raw_refresh_token)
        token_record = await self.repo.get_refresh_token_by_hash(token_hash)
        if token_record and not token_record.is_revoked:
            await self.repo.revoke_refresh_token(token_record)

    async def change_password(
        self,
        user_id: uuid.UUID,
        current_password: str,
        new_password: str,
    ) -> None:
        """Change user password, rehash with Argon2id, and revoke existing sessions."""
        user = await self.repo.get_user_by_id(user_id)
        if not user:
            raise UnauthorizedException("User not found.")

        if not verify_password(current_password, user.hashed_password):
            raise UnauthorizedException("Current password is incorrect.")

        user.hashed_password = hash_password(new_password)
        await self.repo.update_user(user)

        # Invalidate all current active refresh tokens after password change
        await self.repo.revoke_all_user_tokens(user.id)

    async def request_password_reset(
        self,
        email: str,
        reset_base_url: Optional[str] = None,
    ) -> None:
        """Create a single-use 15-minute reset token and dispatch reset email if SMTP is enabled."""
        clean_email = (email or "").strip().lower()
        user = await self.repo.get_user_by_email(clean_email)
        recipient_email = user.email if user else clean_email
        if not user:
            from sqlalchemy import func, select
            from app.modules.authentication.models import User as UserModel
            res = await self.repo.session.execute(
                select(UserModel).where(
                    func.lower(UserModel.recovery_email) == clean_email,
                    UserModel.recovery_email_verified.is_(True),
                )
            )
            user = res.scalar_one_or_none()
            if user:
                recipient_email = clean_email
        if not user or not user.is_active:
            return

        await self.repo.invalidate_user_reset_tokens(user.id)

        raw_token = generate_opaque_token(32)
        now = datetime.now(timezone.utc)
        reset_record = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_token),
            expires_at=now + timedelta(minutes=15),
            is_used=False,
        )
        await self.repo.create_password_reset_token(reset_record)
        await self.repo.session.commit()

        # Validate reset_base_url against ALLOWED_ORIGINS (prevent Host/origin poisoning)
        allowed_origins = (
            settings.ALLOWED_ORIGINS
            if isinstance(settings.ALLOWED_ORIGINS, list)
            else [o.strip() for o in str(settings.ALLOWED_ORIGINS).split(",") if o.strip()]
        )
        safe_origin = allowed_origins[0] if allowed_origins else "http://localhost:3000"
        if reset_base_url:
            parsed_req = urlparse(reset_base_url.strip())
            candidate_origin = f"{parsed_req.scheme}://{parsed_req.netloc}".lower()
            if any(candidate_origin == o.strip().rstrip("/").lower() for o in allowed_origins):
                safe_origin = candidate_origin

        reset_link = f"{safe_origin.rstrip('/')}/?reset_token={raw_token}"

        try:
            from app.modules.notifications.email_service import (
                EmailService,
                _send_smtp_sync,
                render_corporate_html_email,
            )

            email_svc = EmailService(self.repo.session)
            smtp_cfg = await email_svc.get_or_create_config()
            if smtp_cfg.is_enabled and smtp_cfg.smtp_host and smtp_cfg.sender_email:
                subject = "Password Reset Request — BRIDGES Control Tower"
                body_text = (
                    f"Hello {user.full_name},\n\n"
                    f"We received a request to reset your BRIDGES Control Tower password. "
                    f"Use the single-use link below within 15 minutes:\n{reset_link}\n\n"
                    f"If you did not request this change, you can safely ignore this email."
                )
                html_content = render_corporate_html_email(
                    title=subject,
                    body_text=body_text,
                    action_event="SECURITY_PASSWORD_RESET",
                    context={"actionUrl": reset_link},
                )
                ok, msg, _ = await asyncio.to_thread(
                    _send_smtp_sync,
                    host=smtp_cfg.smtp_host,
                    port=smtp_cfg.smtp_port,
                    security=smtp_cfg.security_protocol,
                    username=smtp_cfg.smtp_username,
                    password=smtp_cfg.smtp_password,
                    from_name=smtp_cfg.sender_name,
                    from_email=smtp_cfg.sender_email,
                    to_emails=[recipient_email],
                    subject=subject,
                    html_content=html_content,
                    text_content=body_text,
                    reply_to=smtp_cfg.reply_to_email,
                )
                if not ok:
                    logger.warning("Password reset email delivery failed for %s: %s", clean_email, msg)
            else:
                logger.info("Password reset token issued for %s (SMTP disabled in EmailConfiguration).", clean_email)
        except Exception as exc:
            logger.warning("Password reset email dispatch error for %s: %s", clean_email, exc)

    async def reset_password(self, raw_token: str, new_password: str) -> None:
        """Verify single-use reset token, update password with Argon2id, and revoke all sessions."""
        token_hash = hash_token((raw_token or "").strip())
        record = await self.repo.get_password_reset_token_by_hash(token_hash)
        now = datetime.now(timezone.utc)
        if not record or record.is_used or record.expires_at <= now:
            raise UnauthorizedException("Invalid or expired password reset token.")

        user = await self.repo.get_user_by_id(record.user_id)
        if not user or not user.is_active:
            raise UnauthorizedException("Account is unavailable or inactive.")

        record.is_used = True
        record.used_at = now
        user.hashed_password = hash_password(new_password)
        user.failed_login_attempts = 0
        user.locked_until = None

        await self.repo.update_user(user)
        await self.repo.revoke_all_user_tokens(user.id)
        logger.info("Password reset completed for user %s; all sessions revoked.", user.email)

    async def _create_tokens_for_user(self, user: User) -> Tuple[TokenResponse, str]:
        """Internal helper to create a fresh JWT access token and opaque refresh token."""
        now = datetime.now(timezone.utc)

        # Generate opaque refresh token
        raw_refresh_token = generate_opaque_token()
        token_hash = hash_token(raw_refresh_token)
        expires_at = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)

        refresh_record = RefreshToken(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=expires_at,
        )
        await self.repo.create_refresh_token(refresh_record)

        # Generate JWT access token with user roles
        user_roles = [r.name for r in user.roles] if hasattr(user, "roles") and user.roles else []
        access_token = create_access_token(user_id=user.id, email=user.email, roles=user_roles)

        token_response = TokenResponse(
            access_token=access_token,
            token_type="Bearer",
            expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )

        return token_response, raw_refresh_token
