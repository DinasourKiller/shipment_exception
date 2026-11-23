"""Universal Webhooks & Payload Conversion Module."""

from app.modules.webhooks.router import router
from app.modules.webhooks.service import WebhookService

__all__ = ["router", "WebhookService"]
