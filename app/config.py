"""Application Configuration Module.

Loads and validates settings from environment variables using Pydantic Settings.
Strictly avoids hardcoded credentials and provides validated defaults for development.
"""

from functools import lru_cache
from typing import List, Union
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central application settings validated against environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Application Settings
    ENVIRONMENT: str = Field(default="development", description="Runtime environment: development, staging, production")
    APP_NAME: str = Field(default="Shipment Exception Control Tower", description="Human-readable application name")
    APP_VERSION: str = Field(default="1.0.0", description="SemVer application version")
    DEBUG: bool = Field(default=False, description="Debug mode flag")
    API_V1_PREFIX: str = Field(default="/api/v1", description="Prefix for Version 1 API routes")
    HOST: str = Field(default="0.0.0.0", description="Host interface to bind")
    PORT: int = Field(default=8000, description="Port to listen on")

    # Security & CORS
    ALLOWED_ORIGINS: Union[List[str], str] = Field(
        default=["http://localhost:3000", "http://127.0.0.1:3000"],
        description="Allowed CORS origins",
    )
    ALLOWED_HOSTS: Union[List[str], str] = Field(
        default=["localhost", "127.0.0.1", "testserver", "*.localhost"],
        description="Trusted Host header allowlist",
    )
    TRUSTED_PROXY_IPS: Union[List[str], str] = Field(
        default=["127.0.0.1", "::1"],
        description="Reverse proxy IPs trusted for X-Forwarded-For extraction",
    )
    RATE_LIMIT_AUTH_PER_MINUTE: int = Field(default=120, description="Max auth requests per minute per IP")
    RATE_LIMIT_API_PER_MINUTE: int = Field(default=600, description="Max API requests per minute per IP")
    MAX_REQUEST_BODY_BYTES: int = Field(default=10 * 1024 * 1024, description="Max HTTP request body size (10 MB)")
    SECRET_KEY: str = Field(
        default="dev-insecure-secret-key-change-in-production-must-be-min-32-chars",
        description="Master secret key for internal cryptographic operations",
    )
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=1440, description="Access token TTL in minutes (default 24h for active workstation sessions)")
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7, description="Refresh token TTL in days (7-30d)")
    JWT_ALGORITHM: str = Field(default="RS256", description="JWT signing algorithm: RS256, ES256, or HS256")
    JWT_PRIVATE_KEY_PATH: str = Field(default="keys/jwt-private.pem", description="Path to RSA/EC private key")
    JWT_PUBLIC_KEY_PATH: str = Field(default="keys/jwt-public.pem", description="Path to RSA/EC public key")

    # Cookie Configuration (for refresh token)
    COOKIE_SECURE: bool = Field(default=False, description="Set True in production for HTTPS only cookies")
    COOKIE_SAMESITE: str = Field(default="lax", description="SameSite policy: lax, strict, none")
    COOKIE_DOMAIN: str = Field(default="", description="Cookie domain scope")

    # Customer SSO (OAuth 2.0 / OpenID Connect with PKCE)
    SSO_GOOGLE_CLIENT_ID: str = Field(default="", description="Google OAuth2/OIDC Client ID")
    SSO_GOOGLE_CLIENT_SECRET: str = Field(default="", description="Google OAuth2/OIDC Client Secret")
    SSO_MICROSOFT_CLIENT_ID: str = Field(default="", description="Microsoft Entra ID OIDC Client ID")
    SSO_MICROSOFT_CLIENT_SECRET: str = Field(default="", description="Microsoft Entra ID OIDC Client Secret")
    SSO_MICROSOFT_TENANT_ID: str = Field(default="common", description="Microsoft Entra ID Tenant ID")
    SSO_GITHUB_CLIENT_ID: str = Field(default="", description="GitHub OAuth2 Client ID")
    SSO_GITHUB_CLIENT_SECRET: str = Field(default="", description="GitHub OAuth2 Client Secret")
    SSO_ALLOWED_REDIRECT_URIS: Union[List[str], str] = Field(
        default=[
            "http://localhost:3000",
            "http://localhost:3000/",
            "http://localhost:3000/oauth/v2/callback",
            "http://127.0.0.1:3000",
            "http://127.0.0.1:3000/",
            "http://127.0.0.1:3000/oauth/v2/callback",
            "http://127.0.0.1:8000/app",
            "http://127.0.0.1:8000/app/oauth/v2/callback",
            "http://localhost:8000/app",
            "http://localhost:8000/app/oauth/v2/callback",
        ],
        description="Exact-match allowlist of permitted OAuth/OIDC redirect URIs",
    )
    SSO_STATE_TTL_SECONDS: int = Field(default=300, description="SSO state/nonce/PKCE expiration in seconds")

    # Database Configuration (PostgreSQL)
    POSTGRES_SERVER: str = Field(default="localhost", description="PostgreSQL host")
    POSTGRES_PORT: int = Field(default=5432, description="PostgreSQL port")
    POSTGRES_USER: str = Field(default="postgres", description="PostgreSQL username")
    POSTGRES_PASSWORD: str = Field(default="postgres", description="PostgreSQL password")
    POSTGRES_DB: str = Field(default="shipment_control_tower", description="PostgreSQL database name")
    POSTGRES_SCHEMA: str = Field(default="public", description="Default PostgreSQL schema")
    DATABASE_POOL_SIZE: int = Field(default=10, description="SQLAlchemy connection pool size")
    DATABASE_MAX_OVERFLOW: int = Field(default=20, description="Max overflow connections")
    DATABASE_POOL_TIMEOUT: int = Field(default=30, description="Pool connection timeout in seconds")

    # External Integrations - Mendix
    MENDIX_BASE_URL: str = Field(
        default="http://127.0.0.1:8000/api/v1/mock/mendix",
        description="Base URL for Mendix REST API",
    )
    MENDIX_API_KEY: str = Field(default="mendix-placeholder-key", description="Mendix REST API Key")
    MENDIX_TIMEOUT_SECONDS: int = Field(default=10, description="HTTP timeout for Mendix requests")
    MENDIX_MAX_RETRIES: int = Field(default=3, description="Maximum retry count for transient errors")

    # AI Runtime - Ollama
    OLLAMA_BASE_URL: str = Field(default="http://localhost:11434", description="Ollama API base URL")
    OLLAMA_MODEL: str = Field(default="gemma2:2b", description="Default Ollama model for analysis")
    OLLAMA_TIMEOUT_SECONDS: int = Field(default=30, description="Timeout for LLM inference requests")

    # Logging
    LOG_LEVEL: str = Field(default="INFO", description="Log level: DEBUG, INFO, WARNING, ERROR, CRITICAL")
    LOG_FORMAT: str = Field(default="json", description="Log format: json or text")

    # Background Worker Infrastructure (Redis & Celery)
    REDIS_URL: str = Field(default="redis://localhost:6379/0", description="Redis connection URL for Celery broker/backend")
    CELERY_BROKER_URL: str = Field(default="", description="Optional Celery broker override (defaults to REDIS_URL)")
    CELERY_RESULT_BACKEND: str = Field(default="", description="Optional Celery result backend override (defaults to REDIS_URL)")
    CELERY_WORKER_CONCURRENCY: int = Field(default=4, description="Default Celery worker concurrency")
    CELERY_TASK_SOFT_TIME_LIMIT: int = Field(default=45, description="Soft task timeout in seconds")
    CELERY_TASK_TIME_LIMIT: int = Field(default=60, description="Hard task timeout in seconds")
    NOTIFICATION_OUTBOX_LEASE_SECONDS: int = Field(default=60, description="Processing lease duration in seconds")
    NOTIFICATION_RETRY_DELAYS_SECONDS: List[int] = Field(
        default=[30, 120, 300, 900, 1800],
        description="Configurable retry backoff schedule in seconds (30s, 2m, 5m, 15m, 30m)",
    )
    NOTIFICATION_SWEEP_INTERVAL_SECONDS: int = Field(default=15, description="Outbox recovery sweep interval in seconds")
    NOTIFICATION_RETRY_SWEEP_INTERVAL_SECONDS: int = Field(default=30, description="Retry/lease recovery sweep interval in seconds")
    NOTIFICATION_ALERT_COOLDOWN_MINUTES: int = Field(default=15, description="Cooldown window in minutes for repeated non-escalated alerts")
    NOTIFICATION_ETA_THRESHOLD_MINUTES: int = Field(default=15, description="Minimum confirmed ETA delta in minutes before notifying customers")
    NOTIFICATION_RETENTION_DAYS: int = Field(default=90, description="Retention days for read non-archived notifications")
    NOTIFICATION_ARCHIVED_RETENTION_DAYS: int = Field(default=30, description="Retention days for archived notifications")
    NOTIFICATION_OUTBOX_RETENTION_DAYS: int = Field(default=14, description="Retention days for PROCESSED outbox events")
    NOTIFICATION_DELIVERY_ATTEMPT_RETENTION_DAYS: int = Field(default=60, description="Retention days for historical delivery attempts")
    NOTIFICATION_DEAD_LETTER_RETENTION_DAYS: int = Field(default=180, description="Retention days for REPLAYED/DISCARDED dead letters")

    @property
    def celery_broker(self) -> str:
        return (self.CELERY_BROKER_URL or "").strip() or self.REDIS_URL

    @property
    def celery_backend(self) -> str:
        return (self.CELERY_RESULT_BACKEND or "").strip() or self.REDIS_URL

    @field_validator("ALLOWED_ORIGINS", mode="before")
    @classmethod
    def parse_allowed_origins(cls, v: Union[str, List[str]]) -> List[str]:
        """Parse allowed origins from JSON string or comma-separated list if provided as string."""
        if isinstance(v, str):
            if v.startswith("[") and v.endswith("]"):
                import json
                try:
                    return json.loads(v)
                except Exception:
                    pass
            return [i.strip() for i in v.split(",") if i.strip()]
        return v

    @property
    def async_database_url(self) -> str:
        """Construct PostgreSQL async connection URI for asyncpg."""
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}@"
            f"{self.POSTGRES_SERVER}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @property
    def sync_database_url(self) -> str:
        """Construct PostgreSQL sync connection URI for Alembic and sync tools."""
        return (
            f"postgresql+psycopg2://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}@"
            f"{self.POSTGRES_SERVER}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @property
    def is_production(self) -> bool:
        """Helper to determine whether the app is running in production."""
        return self.ENVIRONMENT.lower() in ("production", "prod")

    @model_validator(mode="after")
    def validate_production_secrets(self) -> "Settings":
        """Fail fast in production if default/placeholder secrets are still configured."""
        if self.is_production:
            insecure_prefixes = ("dev-insecure", "replace-with", "mendix-placeholder", "mendix-test")
            if len(self.SECRET_KEY) < 32 or self.SECRET_KEY.lower().startswith(insecure_prefixes):
                raise ValueError("Production requires a strong, non-default SECRET_KEY (min 32 chars).")
            if self.POSTGRES_PASSWORD in ("postgres", "root", "CHANGE_ME", ""):
                raise ValueError("Production requires a non-default POSTGRES_PASSWORD.")
            if self.MENDIX_API_KEY.lower().startswith(insecure_prefixes):
                raise ValueError("Production requires a non-default MENDIX_API_KEY.")
            origins = self.ALLOWED_ORIGINS if isinstance(self.ALLOWED_ORIGINS, list) else [self.ALLOWED_ORIGINS]
            if "*" in origins:
                raise ValueError("Production CORS ALLOWED_ORIGINS cannot contain wildcard '*' with credentials.")
            if self.DEBUG:
                raise ValueError("Production requires DEBUG=False.")
            if not self.COOKIE_SECURE:
                raise ValueError("Production requires COOKIE_SECURE=True for HTTPS cookies.")
        return self


@lru_cache()
def get_settings() -> Settings:
    """Return cached singleton instance of Settings."""
    return Settings()
