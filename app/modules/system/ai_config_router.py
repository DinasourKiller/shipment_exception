"""System Administrator AI Configuration Endpoints.

Protected strictly by `System Administrator` role authorization, strict schema
validation (`extra="forbid"`), SSRF outbound URL validation, Fernet encryption at
rest for optional API keys, and immutable SystemAuditLog recording.
"""

from typing import Dict, Literal, Optional
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.ai_config_store import (
    DEFAULT_APPROVAL_GATES,
    load_runtime_ai_config,
    save_runtime_ai_config,
)
from app.core.logging import get_correlation_id
from app.core.permissions import require_roles
from app.core.ssrf import validate_outbound_url
from app.database.connection import get_db_session
from app.integrations.ollama.client import OllamaClient
from app.modules.audit.service import AuditService
from app.modules.authentication.models import User

router = APIRouter(prefix="/system", tags=["System Configuration"])

_MODEL_NAME_PATTERN = r"^[A-Za-z0-9._:/\-]{1,120}$"


class ApprovalGatesSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    carrier_swap: bool = True
    route_diversion_gt_50mi: bool = True
    delivery_window_reschedule: bool = True
    split_shipment: bool = True
    air_charter_dispatch: bool = True


class AIConfigResponse(BaseModel):
    """Non-secret AI configuration metadata returned to System Administrators."""

    provider: str = "ollama"
    model_engine: str
    ollama_base_url: str
    ollama_model: str
    embedding_model: str = "qwen3-embedding:0.6b"
    temperature: float = 0.2
    top_p: float = 1.0
    reasoning_effort: str = "medium"
    max_tokens: int = 2048
    timeout_seconds: int
    optimization_strategy: str
    confidence_threshold: float
    prediction_horizon_hours: int
    autonomous_reroute: bool
    human_approval_gates: Dict[str, bool]
    api_key_configured: bool
    source: str
    ollama_status: Optional[str] = None
    installed_models: list[str] = Field(default_factory=list)


class AIConfigUpdateRequest(BaseModel):
    """Validated payload for updating dynamic AI provider & model configuration."""

    model_config = ConfigDict(extra="forbid")

    provider: Literal["ollama", "groq", "gemini", "openai", "anthropic", "openai_compatible"] = "ollama"
    model_engine: str = Field(..., min_length=2, max_length=120)
    ollama_base_url: str = Field(..., min_length=7, max_length=255)
    ollama_model: str = Field(..., min_length=1, max_length=120, pattern=_MODEL_NAME_PATTERN)
    embedding_model: str = Field(default="qwen3-embedding:0.6b", min_length=1, max_length=120, pattern=_MODEL_NAME_PATTERN)
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    top_p: float = Field(default=1.0, ge=0.0, le=1.0)
    reasoning_effort: Literal["none", "low", "medium", "high"] = "medium"
    max_tokens: int = Field(default=2048, ge=128, le=32768)
    timeout_seconds: int = Field(default=30, ge=5, le=300)
    optimization_strategy: str = Field(default="Cold-Chain Integrity First (Biopharmaceutical Safe)", min_length=2, max_length=120)
    confidence_threshold: float = Field(default=0.85, ge=0.5, le=0.99)
    prediction_horizon_hours: int = Field(default=4, ge=1, le=24)
    autonomous_reroute: bool = False
    human_approval_gates: ApprovalGatesSchema = Field(default_factory=ApprovalGatesSchema)
    api_key: Optional[str] = Field(default=None, max_length=512)

    @field_validator("ollama_base_url")
    @classmethod
    def check_ssrf_safe_url(cls, v: str) -> str:
        return validate_outbound_url(v.strip(), allow_private_dev=True).rstrip("/")

    @field_validator("ollama_model", mode="before")
    @classmethod
    def strip_model(cls, v: str) -> str:
        return v.strip() if isinstance(v, str) else v


class AIConfigTestRequest(BaseModel):
    """Payload for testing AI runtime connectivity with SSRF validation."""

    model_config = ConfigDict(extra="forbid")

    provider: Optional[str] = Field(default=None, max_length=32)
    ollama_base_url: str = Field(..., min_length=7, max_length=255)
    ollama_model: str = Field(..., min_length=1, max_length=120, pattern=_MODEL_NAME_PATTERN)
    timeout_seconds: int = Field(default=30, ge=5, le=300)
    api_key: Optional[str] = Field(default=None, max_length=512)

    @field_validator("ollama_base_url")
    @classmethod
    def check_ssrf_safe_url(cls, v: str) -> str:
        return validate_outbound_url(v.strip(), allow_private_dev=True).rstrip("/")


def _to_safe_response(cfg: dict, health: Optional[dict] = None) -> AIConfigResponse:
    gates = dict(DEFAULT_APPROVAL_GATES)
    if isinstance(cfg.get("human_approval_gates"), dict):
        gates.update({k: bool(v) for k, v in cfg["human_approval_gates"].items() if k in gates})
    return AIConfigResponse(
        provider=cfg.get("provider", "ollama"),
        model_engine=cfg.get("model_engine", "Ollama Local / Self-Hosted"),
        ollama_base_url=cfg.get("ollama_base_url", "http://127.0.0.1:11434"),
        ollama_model=cfg.get("ollama_model", "gemma2:2b"),
        embedding_model=cfg.get("embedding_model", "qwen3-embedding:0.6b"),
        temperature=float(cfg.get("temperature", 0.2)),
        top_p=float(cfg.get("top_p", 1.0)),
        reasoning_effort=str(cfg.get("reasoning_effort", "medium")),
        max_tokens=int(cfg.get("max_tokens", 2048)),
        timeout_seconds=int(cfg.get("timeout_seconds", 30)),
        optimization_strategy=cfg.get("optimization_strategy", "Cold-Chain Integrity First (Biopharmaceutical Safe)"),
        confidence_threshold=float(cfg.get("confidence_threshold", 0.85)),
        prediction_horizon_hours=int(cfg.get("prediction_horizon_hours", 4)),
        autonomous_reroute=bool(cfg.get("autonomous_reroute", False)),
        human_approval_gates=gates,
        api_key_configured=bool(cfg.get("api_key")),
        source=cfg.get("source", "env"),
        ollama_status=health.get("status") if health else None,
        installed_models=health.get("installed_models", []) if health else [],
    )


@router.get(
    "/ai-config",
    response_model=ApiResponse[AIConfigResponse],
    status_code=status.HTTP_200_OK,
    summary="Get encrypted AI engine & governance configuration (System Admin only)",
)
async def get_ai_configuration(
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[AIConfigResponse]:
    cfg = load_runtime_ai_config()
    health = await OllamaClient(
        base_url=cfg.get("ollama_base_url"),
        model=cfg.get("ollama_model"),
        timeout_seconds=cfg.get("timeout_seconds"),
    ).check_health()
    return ApiResponse(
        success=True,
        data=_to_safe_response(cfg, health=health),
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/ai-config",
    response_model=ApiResponse[AIConfigResponse],
    status_code=status.HTTP_200_OK,
    summary="Update encrypted AI engine & approval gate configuration (System Admin only)",
)
async def update_ai_configuration(
    payload: AIConfigUpdateRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[AIConfigResponse]:
    before = load_runtime_ai_config()
    save_payload = payload.model_dump()
    save_payload["human_approval_gates"] = payload.human_approval_gates.model_dump()
    saved = save_runtime_ai_config(save_payload)

    audit = AuditService(session)
    await audit.record_event(
        action="UPDATE_AI_CONFIG",
        resource_type="SYSTEM_AI_CONFIG",
        resource_id="global",
        state_before={k: v for k, v in before.items() if k != "api_key"},
        state_after={k: v for k, v in saved.items() if k != "api_key"},
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="System Administrator",
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )
    await session.commit()

    health = await OllamaClient(
        base_url=saved.get("ollama_base_url"),
        model=saved.get("ollama_model"),
        timeout_seconds=saved.get("timeout_seconds"),
    ).check_health()

    return ApiResponse(
        success=True,
        data=_to_safe_response(saved, health=health),
        message="AI engine configuration encrypted and saved.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/ai-config/test",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Test live AI runtime connectivity (System Admin only)",
)
async def test_ai_configuration(
    payload: AIConfigTestRequest,
    request: Request,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    stored_cfg = load_runtime_ai_config()
    health = await OllamaClient(
        base_url=payload.ollama_base_url,
        model=payload.ollama_model,
        timeout_seconds=payload.timeout_seconds,
        provider=payload.provider or stored_cfg.get("provider"),
        api_key=payload.api_key if payload.api_key else stored_cfg.get("api_key", ""),
    ).check_health()

    audit = AuditService(session)
    await audit.record_event(
        action="TEST_AI_CONFIG",
        resource_type="SYSTEM_AI_CONFIG",
        resource_id="global",
        state_after={"ollama_base_url": payload.ollama_base_url, "ollama_model": payload.ollama_model, "status": health.get("status")},
        actor_id=current_user.id,
        actor_email=current_user.email,
        actor_role="System Administrator",
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
    )
    await session.commit()

    return ApiResponse(
        success=True,
        data=health,
        message=f"AI runtime check completed: {health.get('status', 'unknown')}",
        correlation_id=get_correlation_id(),
    )
