"""Centralized FastAPI Router Registration."""

from fastapi import FastAPI

from app.config import Settings
from app.integrations.mendix.sandbox import iot_sandbox_router, sandbox_router
from app.modules.ai.router import router as ai_router
from app.modules.analytics.router import router as analytics_router
from app.modules.audit.router import router as audit_router
from app.modules.authentication.router import router as auth_router
from app.modules.claims.router import router as claims_router
from app.modules.delivery.router import router as delivery_router
from app.modules.documents.router import router as documents_router
from app.modules.exceptions.router import router as exceptions_router
from app.modules.finance.router import router as finance_router
from app.modules.geofence.router import router as geofence_router
from app.modules.impact.router import router as impact_router
from app.modules.intelligence.router import router as intelligence_router
from app.modules.notifications.router import router as notifications_router
from app.modules.realtime.router import router as realtime_router
from app.modules.notifications.ws_realtime import ws_notifications_router
from app.modules.recovery.router import router as recovery_router
from app.modules.schedules.router import router as schedules_router
from app.modules.resources.router import router as resources_router
from app.modules.roles.router import router as roles_router
from app.modules.shipments.router import router as shipments_router
from app.modules.sla.router import router as sla_router
from app.modules.system.ai_config_router import router as ai_config_router
from app.modules.system.db_config_router import router as db_config_router
from app.modules.system.search_router import router as search_router
from app.modules.integrations_config.router import router as integrations_config_router
from app.modules.tracking.router import router as tracking_router
from app.modules.users.router import router as users_router
from app.modules.webhooks.router import router as webhooks_router


def register_api_routers(app: FastAPI, settings: Settings) -> None:
    """Mount all domain routers onto the FastAPI application."""
    v1 = settings.API_V1_PREFIX

    prefixed_routes = [
        (auth_router, "/auth", ["Authentication"]),
        (roles_router, "/roles", ["Roles & RBAC"]),
        (users_router, "/users", ["User Management"]),
        (shipments_router, "/shipments", ["Shipment Management"]),
        (tracking_router, "/tracking", ["Tracking & Milestones"]),
        (resources_router, "/resources", ["Fleet Resources"]),
        (documents_router, "/documents", ["Documents & Compliance"]),
        (sla_router, "/sla-rules", ["SLA & Rules Governance"]),
        (exceptions_router, "/exceptions", ["Exception Management"]),
        (impact_router, "/impact", ["Impact Analysis"]),
        (recovery_router, "/recovery", ["Carrier Recovery"]),
        (notifications_router, "/notifications", ["Notifications & Alerting"]),
        (analytics_router, "/analytics", ["Analytics & Reporting"]),
        (finance_router, "/finance", ["Multi-Currency & Regional Rates"]),
        (ai_router, "/ai", ["AI & Diagnostics"]),
        (intelligence_router, "/intelligence", ["Predictive & Decision Intelligence"]),
        (audit_router, "/audit", ["Audit & Compliance"]),
        (webhooks_router, "/webhooks", ["Webhooks & Ingestion"]),
    ]

    for router, sub_prefix, tags in prefixed_routes:
        app.include_router(router, prefix=f"{v1}{sub_prefix}", tags=tags)

    for router in (claims_router, delivery_router, geofence_router, schedules_router, db_config_router, ai_config_router, integrations_config_router, search_router, realtime_router, ws_notifications_router):
        app.include_router(router, prefix=v1)

    app.include_router(realtime_router, prefix=f"{v1}/realtime")

    if not settings.is_production:
        app.include_router(sandbox_router, prefix=v1)
        app.include_router(iot_sandbox_router, prefix=v1)
