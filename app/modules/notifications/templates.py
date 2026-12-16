"""Versioned Notification Template Management with Restricted Safe Rendering.

Supports Email and In-App templates scoped by role and locale, Draft/Published/Archived
versions, variable validation, preview, and previous-version restoration.
Uses restricted {{variable}} substitution with HTML escaping (zero code execution).
"""

from datetime import datetime, timezone
import html
import re
from typing import Any, Dict, List, Optional, Set
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import EntityNotFoundException, ValidationException
from app.modules.notifications.models import NotificationTemplate

VAR_PATTERN = re.compile(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}")

DEFAULT_ALLOWED_VARIABLES: Set[str] = {
    "shipment_number",
    "tracking_number",
    "reference_number",
    "origin",
    "destination",
    "carrier_name",
    "carrier_code",
    "customer_name",
    "exception_reference",
    "exception_type",
    "severity",
    "sla_type",
    "sla_deadline",
    "remaining_duration",
    "breach_status",
    "required_action",
    "estimated_delivery",
    "revised_eta",
    "recovery_strategy",
    "action_url",
    "user_name",
}


def extract_template_variables(text: str) -> Set[str]:
    return set(VAR_PATTERN.findall(text or ""))


def validate_template_variables(
    subject: str, body: str, allowed_variables: Optional[List[str]] = None
) -> Set[str]:
    allowed = set(allowed_variables) if allowed_variables else DEFAULT_ALLOWED_VARIABLES
    used = extract_template_variables(subject) | extract_template_variables(body)
    unknown = used - allowed
    if unknown:
        raise ValidationException(
            f"Unsupported template variable(s): {', '.join(sorted(unknown))}. "
            f"Allowed: {', '.join(sorted(allowed))}"
        )
    return used


def render_safe_template(
    template_text: str, variables: Dict[str, Any], escape_html: bool = False
) -> str:
    """Safely substitute {{variable}} placeholders without eval or attribute traversal."""

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        val = variables.get(key, "")
        text_val = "" if val is None else str(val)
        return html.escape(text_val) if escape_html else text_val

    return VAR_PATTERN.sub(_replace, template_text or "")


class NotificationTemplateService:
    """Manages versioned Email and In-App notification templates."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_templates(
        self, template_key: Optional[str] = None, channel: Optional[str] = None
    ) -> List[NotificationTemplate]:
        stmt = select(NotificationTemplate).order_by(
            NotificationTemplate.template_key.asc(),
            NotificationTemplate.version.desc(),
        )
        if template_key:
            stmt = stmt.where(NotificationTemplate.template_key == template_key)
        if channel:
            stmt = stmt.where(NotificationTemplate.channel == channel.upper())
        return list((await self.session.execute(stmt)).scalars().all())

    async def create_draft(
        self,
        *,
        template_key: str,
        channel: str,
        role_scope: str,
        locale: str,
        subject_template: str,
        body_template: str,
        allowed_variables: Optional[List[str]] = None,
        actor_id: Optional[uuid.UUID] = None,
    ) -> NotificationTemplate:
        validate_template_variables(subject_template, body_template, allowed_variables)
        max_ver = (
            await self.session.execute(
                select(func.max(NotificationTemplate.version)).where(
                    NotificationTemplate.template_key == template_key.strip().upper(),
                    NotificationTemplate.channel == channel.strip().upper(),
                    NotificationTemplate.role_scope == role_scope.strip(),
                    NotificationTemplate.locale == locale.strip(),
                )
            )
        ).scalar() or 0

        tpl = NotificationTemplate(
            id=uuid.uuid4(),
            template_key=template_key.strip().upper(),
            channel=channel.strip().upper(),
            role_scope=role_scope.strip() or "ALL",
            locale=locale.strip() or "en",
            version=int(max_ver) + 1,
            status="DRAFT",
            subject_template=subject_template.strip(),
            body_template=body_template.strip(),
            allowed_variables=sorted(allowed_variables or list(DEFAULT_ALLOWED_VARIABLES)),
            created_by_id=actor_id,
        )
        self.session.add(tpl)
        await self.session.flush()
        return tpl

    async def publish_version(self, template_id: uuid.UUID) -> NotificationTemplate:
        tpl = (
            await self.session.execute(
                select(NotificationTemplate).where(NotificationTemplate.id == template_id)
            )
        ).scalar_one_or_none()
        if tpl is None:
            raise EntityNotFoundException("NotificationTemplate", template_id)

        validate_template_variables(tpl.subject_template, tpl.body_template, tpl.allowed_variables or None)

        # Archive currently published versions for the same (key, channel, role_scope, locale)
        prev_published = list(
            (
                await self.session.execute(
                    select(NotificationTemplate).where(
                        NotificationTemplate.template_key == tpl.template_key,
                        NotificationTemplate.channel == tpl.channel,
                        NotificationTemplate.role_scope == tpl.role_scope,
                        NotificationTemplate.locale == tpl.locale,
                        NotificationTemplate.status == "PUBLISHED",
                    )
                )
            )
            .scalars()
            .all()
        )
        for p in prev_published:
            p.status = "ARCHIVED"

        tpl.status = "PUBLISHED"
        tpl.published_at = datetime.now(timezone.utc)
        await self.session.flush()
        return tpl

    async def restore_version(
        self, template_id: uuid.UUID, actor_id: Optional[uuid.UUID] = None
    ) -> NotificationTemplate:
        """Create a new PUBLISHED version cloned from a previous version."""
        source = (
            await self.session.execute(
                select(NotificationTemplate).where(NotificationTemplate.id == template_id)
            )
        ).scalar_one_or_none()
        if source is None:
            raise EntityNotFoundException("NotificationTemplate", template_id)

        draft = await self.create_draft(
            template_key=source.template_key,
            channel=source.channel,
            role_scope=source.role_scope,
            locale=source.locale,
            subject_template=source.subject_template,
            body_template=source.body_template,
            allowed_variables=source.allowed_variables,
            actor_id=actor_id,
        )
        return await self.publish_version(draft.id)

    @staticmethod
    def preview(
        subject_template: str,
        body_template: str,
        variables: Dict[str, Any],
        channel: str = "EMAIL",
    ) -> Dict[str, str]:
        validate_template_variables(subject_template, body_template)
        is_html = channel.upper() == "EMAIL"
        return {
            "subject": render_safe_template(subject_template, variables, escape_html=False),
            "body": render_safe_template(body_template, variables, escape_html=is_html),
        }
