"""Celery Application & Queue Topology for Notification Processing.

Defines logical queues:
- notifications.critical : Urgent/Critical SLA breaches & critical exception alerts
- notifications.standard : Standard operational domain events
- notifications.email    : Asynchronous outbound email delivery
- notifications.retry    : Scheduled retry & lease-recovery processing

PostgreSQL remains the authoritative store for outbox events and delivery jobs.
"""

from celery import Celery
from kombu import Exchange, Queue

from app.config import get_settings

settings = get_settings()

celery_app = Celery(
    "transitiq_notifications",
    broker=settings.celery_broker,
    backend=settings.celery_backend,
    include=["app.workers.notification_tasks"],
)

default_exchange = Exchange("notifications", type="direct")

celery_app.conf.update(
    timezone="UTC",
    enable_utc=True,
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    task_default_queue="notifications.standard",
    task_default_exchange="notifications",
    task_default_routing_key="notifications.standard",
    task_queues=(
        Queue("notifications.critical", default_exchange, routing_key="notifications.critical"),
        Queue("notifications.standard", default_exchange, routing_key="notifications.standard"),
        Queue("notifications.email", default_exchange, routing_key="notifications.email"),
        Queue("notifications.retry", default_exchange, routing_key="notifications.retry"),
    ),
    task_routes={
        "app.workers.notification_tasks.deliver_email_task": {"queue": "notifications.email"},
        "app.workers.notification_tasks.sweep_due_retries_task": {"queue": "notifications.retry"},
        "app.workers.notification_tasks.sweep_pending_outbox_task": {"queue": "notifications.standard"},
        "app.workers.notification_tasks.monitor_notification_backlog_task": {"queue": "notifications.standard"},
        "app.workers.notification_tasks.sweep_sla_reminders_task": {"queue": "notifications.critical"},
    },
    # Reliability, concurrency, timeouts & graceful shutdown
    worker_concurrency=settings.CELERY_WORKER_CONCURRENCY,
    worker_prefetch_multiplier=1,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_cancel_long_running_tasks_on_connection_loss=True,
    task_soft_time_limit=settings.CELERY_TASK_SOFT_TIME_LIMIT,
    task_time_limit=settings.CELERY_TASK_TIME_LIMIT,
    broker_connection_retry=False,
    broker_connection_retry_on_startup=True,
    broker_connection_max_retries=1,
    broker_transport_options={
        "visibility_timeout": max(120, settings.NOTIFICATION_OUTBOX_LEASE_SECONDS * 2),
        "socket_connect_timeout": 1,
        "socket_timeout": 1,
    },
    result_expires=3600,
    beat_schedule={
        "sweep-pending-outbox-every-15s": {
            "task": "app.workers.notification_tasks.sweep_pending_outbox_task",
            "schedule": float(settings.NOTIFICATION_SWEEP_INTERVAL_SECONDS),
            "options": {"queue": "notifications.standard"},
        },
        "sweep-due-retries-every-30s": {
            "task": "app.workers.notification_tasks.sweep_due_retries_task",
            "schedule": float(settings.NOTIFICATION_RETRY_SWEEP_INTERVAL_SECONDS),
            "options": {"queue": "notifications.retry"},
        },
        "monitor-notification-backlog-every-60s": {
            "task": "app.workers.notification_tasks.monitor_notification_backlog_task",
            "schedule": 60.0,
            "options": {"queue": "notifications.standard"},
        },
        "sweep-sla-reminders-every-30s": {
            "task": "app.workers.notification_tasks.sweep_sla_reminders_task",
            "schedule": 30.0,
            "options": {"queue": "notifications.critical"},
        },
        "process-hourly-digest": {
            "task": "app.workers.notification_tasks.process_digest_task",
            "schedule": 3600.0,
            "args": ("HOURLY_DIGEST",),
            "options": {"queue": "notifications.email"},
        },
        "process-daily-digest": {
            "task": "app.workers.notification_tasks.process_digest_task",
            "schedule": 86400.0,
            "args": ("DAILY_DIGEST",),
            "options": {"queue": "notifications.email"},
        },
        "sweep-notification-retention-daily": {
            "task": "app.workers.notification_tasks.sweep_notification_retention_task",
            "schedule": 86400.0,
            "options": {"queue": "notifications.standard"},
        },
    },
)
