# Notification Management Implementation Status

**Last Updated:** 2026-12-16  
**Current Phase:** Phase 2 — Notification Database Architecture (Complete)  
**Active Alembic Revision:** `h8c9d0e1f2a3` (Phase 2 normalized architecture; builds on `g7b8c9d0e1f2` and `f6a7b8c9d0e1`)

---

## Entity Relationships & Normalized Architecture (Phase 2)

```text
Notification (1) ────────< (N) NotificationRecipient (N) >──────── (1) User
      │                              │
      │                              │ (optional FK: notification_recipient_id)
      ▼ (1:N)                        ▼
NotificationDelivery (1) ────────< (N) NotificationDeliveryAttempt
```

### Entities & Independent Lifecycle States
1. **`Notification` (`notifications`)**:
   - Stores notification content independently of delivery and read status.
   - Added `source_event_ref`, `category`, `action_url`, `action_required`, `expires_at` + indexes (`ix_notifications_source_event_ref`, `ix_notifications_category`, `ix_notifications_created_at`).
2. **`NotificationRecipient` (`notification_recipients`)**:
   - Independent per-recipient ownership & read state (`RecipientReadState`: `UNREAD`, `READ`, `ARCHIVED`).
   - Enforces `UniqueConstraint("notification_id", "recipient_user_id", name="uq_notification_recipient_user")` and `ix_notif_recipients_user_unread` (`recipient_user_id`, `read_state`, `created_at`).
   - Broadcasts create **one** shared `Notification` and **one** `NotificationRecipient` per target user for independent read states.
3. **`NotificationDelivery` (`notification_deliveries`)**:
   - Channel-specific delivery lifecycle (`DeliveryLifecycleStatus`: `QUEUED`, `PROCESSING`, `ACCEPTED`, `DELIVERED`, `RETRY_SCHEDULED`, `FAILED`, `BOUNCED`, `SUPPRESSED`, `CANCELLED`).
   - Enforces `CheckConstraint("notification_recipient_id IS NOT NULL OR external_destination IS NOT NULL", name="ck_notif_delivery_target_present")`, unique `idempotency_key`, and `ix_notif_deliveries_status_retry` (`delivery_status`, `next_retry_at`).
   - External email provider acceptance records `delivery_status = ACCEPTED` (`delivered_at = NULL`), never conflating provider acceptance with confirmed inbox delivery; reading an in-app notification updates `NotificationRecipient.read_state` without mutating `NotificationDelivery.delivery_status`.
4. **`NotificationDeliveryAttempt` (`notification_delivery_attempts`)**:
   - Historical attempt audit log (`delivery_id`, `attempt_number`, `provider`, `response_status`, `error_classification`, `processing_duration_ms`, `attempted_at`) with `UniqueConstraint("delivery_id", "attempt_number", name="uq_notif_delivery_attempt_number")` and `ix_notif_delivery_attempts_delivery_ts`.
   - *(Named `notification_delivery_attempts` to avoid colliding with the existing shipment `delivery_attempts` table in `app/modules/delivery/models.py`.)*

---

## Migration & Backward Compatibility
- **Migration `h8c9d0e1f2a3` (`20261216_1750_h8c9d0e1f2a3_notification_normalized_architecture.py`):**
  - Preserves all existing `notifications`, `email_configurations`, `notification_preferences`, and `action_email_rules` records.
  - Backfills `notification_recipients` **only** where `recipient_id IS NOT NULL` (reliably known ownership); ambiguous legacy rows remain inaccessible to unrelated users.
  - Backfills `notification_deliveries` for records with known `NotificationRecipient` or `recipient_email`, mapping `EMAIL` `SENT` to `ACCEPTED` and `IN_APP` `SENT`/`READ` to `DELIVERED`.
- **Schemas & Services (`schemas.py`, `repository.py`, `service.py`, `email_service.py`, `object_auth.py`):**
  - `NotificationResponse` preserves all existing fields while exposing optional `source_event_ref`, `category`, `action_url`, `action_required`, `expires_at`, `read_state`, and `delivery_status`.

---

## Completed Phases
- **Phase 1 — Notification Bug Fixes and Security:** Complete (strict recipient isolation, admin-only audience broadcasts, Header bell read-state persistence, preference enforcement, conditional gateway validation, Fernet credential encryption).
- **Phase 2 — Notification Database Architecture:** Complete (`h8c9d0e1f2a3` applied via `alembic upgrade head`).

## Pending / Next Phase Scope
- Background delivery/retry worker, provider webhooks/failover, or self-service Notification Preferences / Notification Center UI (awaiting Phase 3 instructions).


---

## Phase 3 — Event-Driven Notification Architecture (Completed)

### Migration Revision
- **`i9d0e1f2a3b4`** (`app/database/migrations/versions/20261216_1805_i9d0e1f2a3b4_notification_transactional_outbox.py`, revises `h8c9d0e1f2a3`):
  - Created `notification_outbox` table (`id`, `event_id` unique, `event_type`, `event_version`, `source_module`, `aggregate_type`, `aggregate_id`, `actor_id`, `correlation_id`, `payload` JSONB, `occurred_at`, `status`, `attempt_count`, `available_at`, `processing_started_at`, `lease_expires_at`, `last_error`, `processed_at`, `created_at`, `updated_at`)
  - Indexes: `ix_notif_outbox_claim (status, available_at)`, `ix_notif_outbox_lease (status, lease_expires_at)`
  - Processing states (`OutboxStatus`): `PENDING`, `PROCESSING`, `PROCESSED`, `RETRY_SCHEDULED`, `FAILED`.

### Architecture & Components Implemented
1. **Shared Domain Event Infrastructure (`app/core/domain_events.py`):**
   - Immutable Pydantic `DomainEvent` envelope (`event_id`, `event_type`, `event_version`, `source_module`, `aggregate_type`, `aggregate_id`, `actor_id`, `correlation_id`, `payload`, `occurred_at`).
2. **Transactional Outbox Enqueueing (`app/modules/notifications/outbox.py`):**
   - `enqueue_domain_event(session, event, available_at)` flushes `NotificationOutbox` inside the caller's active business transaction without committing or performing external network I/O.
3. **Centralized Notification Orchestrator (`app/modules/notifications/orchestrator.py`):**
   - `NotificationOrchestrator`: extensible stages for recipient resolution (`SHIPMENT_ASSIGNED`, `EXCEPTION_CREATED`, `RECOVERY_PLAN_PROPOSED`, `SLA_BREACHED`), carrier/customer/driver isolation checks, `ActionEmailRule` & priority evaluation, `NotificationPreference` enforcement (`in_app_enabled`, `email_enabled`, `min_priority`), database-backed idempotency (`<event_id>:<recipient_key>:<channel>` in `NotificationDelivery.idempotency_key`), and persistence of `Notification`, `NotificationRecipient`, and `NotificationDelivery`.
4. **Concurrency-Safe Event Processor (`app/modules/notifications/event_processor.py`):**
   - `OutboxEventProcessor`: `reclaim_abandoned_leases()`, `claim_pending_events()` using PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED`, short-transaction orchestration, and external email dispatch strictly outside database locks with `NotificationDeliveryAttempt` logging and retry scheduling.
5. **Initial Business Event Integrations:**
   - `SHIPMENT_ASSIGNED` in `app/modules/shipments/service.py` (`assign_resources`)
   - `EXCEPTION_CREATED` in `app/modules/exceptions/service.py` (`create_exception`, replacing inline transaction-bound email dispatch)
   - `RECOVERY_PLAN_PROPOSED` in `app/modules/recovery/service.py` (`smart_propose_and_route`, preserving `inline_email_sent` flag to prevent duplicate emails)
   - `SLA_BREACHED` in `app/modules/exceptions/repository.py` (`check_and_mark_sla_breaches`).

### Pending Dependencies / Next Phase (Phase 4)
- Background worker/scheduler loop calling `OutboxEventProcessor.process_batch()` continuously.
- Full business event catalog expansion, WebSocket push integration, and retry/dead-letter administration UI.


---

## Phase 4 — Background Notification Processing and Email Delivery (Completed)

### Migration Revision
- **`j0e1f2a3b4c5`** (`app/database/migrations/versions/20261216_1845_j0e1f2a3b4c5_notification_dead_letters.py`, revises `i9d0e1f2a3b4`):
  - Created `notification_dead_letters` table (`id`, `source_type`, `outbox_id`, `delivery_id`, `event_id`, `event_type`, `failure_reason`, `error_classification`, `attempt_count`, `failed_at`, `replay_status`, `replayed_at`, `replayed_by_id`, `replay_notes`, `payload_snapshot`, `created_at`, `updated_at`)
  - Indexes: `ix_notif_dead_letters_status_failed (replay_status, failed_at)` and per-column lookup indexes.

### Architecture & Components Implemented
1. **Celery & Redis Worker Infrastructure (`app/workers/celery_app.py`, `app/workers/notification_tasks.py`):**
   - Logical queues: `notifications.critical`, `notifications.standard`, `notifications.email`, `notifications.retry`.
   - Configured concurrency (`CELERY_WORKER_CONCURRENCY`), soft/hard timeouts (`45s`/`60s`), `task_acks_late=True`, `task_reject_on_worker_lost=True`, `worker_prefetch_multiplier=1`, and connection-loss cancellation.
   - Celery Beat periodic tasks:
     - `sweep_pending_outbox_task` (`15s`): recovers pending/lost outbox events from authoritative PostgreSQL and reclaims expired processing leases.
     - `sweep_due_retries_task` (`30s`): dispatches due `RETRY_SCHEDULED` and stale `QUEUED` email deliveries onto `notifications.retry`.
     - `monitor_notification_backlog_task` (`60s`): logs authoritative PostgreSQL queue backlog counts.
   - Post-commit SQLAlchemy `after_commit` hook in `app/modules/notifications/outbox.py` nudges Celery only after PostgreSQL commits (and discards on rollback).
2. **Reusable Email Provider Adapters (`app/modules/notifications/providers.py`):**
   - `SMTPProviderAdapter` (Gmail, Microsoft 365, AWS SES, Custom SMTP relay), `BrevoProviderAdapter`, `ResendProviderAdapter`, `SendGridProviderAdapter`, `CustomWebhookProviderAdapter`.
   - Normalizes responses (`ProviderSendResult`), extracts provider message IDs, parses `Retry-After` headers, and classifies temporary vs. permanent failures (`PERMANENT_AUTH`, `PERMANENT_RECIPIENT`, `PERMANENT_REQUEST`, `TEMPORARY_RATE_LIMIT`, `TEMPORARY_NETWORK`, `TEMPORARY_PROVIDER`, `AMBIGUOUS_TIMEOUT`).
   - `app/modules/notifications/email_service.py` delegates to these adapters without duplicating logic.
3. **Persistent Retry Management & Deduplicated In-App Fallback (`app/modules/notifications/event_processor.py`):**
   - Configurable retry intervals `[30, 120, 300, 900, 1800]` seconds with `±15%` jitter and `Retry-After` override.
   - Permanent failures and exhausted retries transition immediately to `FAILED`, record a `NotificationDeadLetter`, and trigger preference-aware, deduplicated in-app fallback (reusing existing `Notification` / `NotificationRecipient` for the same event and recipient).
4. **Dead Letter Management & Controlled Replay (`app/modules/notifications/dead_letter.py`, `app/modules/notifications/router.py`):**
   - `GET /api/v1/notifications/dead-letters` and `POST /api/v1/notifications/dead-letters/{dead_letter_id}/replay` (restricted to `System Administrator`).
   - Revalidates recipient authorization and business relevance (shipment/exception existence and non-terminal state) before re-queueing.
5. **Docker & Environment Configuration (`docker-compose.yml`, `.env.example`, `app/config.py`, `requirements.txt`):**
   - Added `redis`, `notification_worker`, and `notification_scheduler` services to `docker-compose.yml` and `celery[redis]>=5.4.0,<6.0.0` to `requirements.txt`.

### Startup Commands
- **API:** `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000`
- **Celery Worker:** `celery -A app.workers.celery_app:celery_app worker --loglevel=INFO --concurrency=4 -Q notifications.critical,notifications.standard,notifications.email,notifications.retry`
- **Celery Beat Scheduler:** `celery -A app.workers.celery_app:celery_app beat --loglevel=INFO`
- **Docker Compose:** `docker compose up -d`

### Pending Dependencies / Next Phase (Phase 5)
- WebSocket real-time notification push, advanced provider failover, full Notification Centre & administrative dead-letter UI.


---

## Phase 5 — Business Events and Role-Based Notification Routing (Completed)

### Architecture & Components Implemented
1. **Recipient Resolution Engine & Configurable Default Routing (`app/modules/notifications/routing.py`):**
   - `RecipientResolutionEngine` resolves active, authorized recipients across `System Administrator` (`Super Admin`), `Control Tower Analyst` (assigned analyst first when `assigned_to_user_id` is present), `Carrier` (strictly scoped via `carrier_email`, `carrier_code`, and `get_carrier_identity_tokens`), `Customer Service`, and `Customer` (strictly scoped by `customer_email`).
   - `DEFAULT_ROUTING_TABLE` maps all Shipment, Exception, AI, and Recovery events to default audiences, channels (`EMAIL`, `IN_APP`), priorities, and categories, while honoring `ActionEmailRule` overrides in PostgreSQL.
   - `build_audience_content` enforces strict Customer redaction (no internal AI reasoning, contractual penalties, recovery costs, internal notes, or unconfirmed recovery decisions) and distinguishes AI predictions (`[AI Prediction — Unconfirmed]`) from confirmed operational updates.
2. **Deduplication, Cooldowns, ETA Thresholds & Obsolete Suppression (`app/modules/notifications/orchestrator.py`, `app/config.py`):**
   - Event-level (`NotificationOutbox.event_id`), recipient-level, and channel-level (`<event_id>:<recipient_key>:<channel>`) idempotency.
   - Configurable alert cooldown (`NOTIFICATION_ALERT_COOLDOWN_MINUTES=15`) for cooldown-eligible events while never suppressing `EXCEPTION_ESCALATED`, `EXCEPTION_REOPENED`, `EXCEPTION_SEVERITY_CHANGED`, `SLA_BREACHED`, or `EXCEPTION_CRITICAL`.
   - Configurable confirmed ETA delta threshold (`NOTIFICATION_ETA_THRESHOLD_MINUTES=15`) and automatic suppression of obsolete pre-delivery/pre-resolution alerts.
3. **Business Workflow Integrations:**
   - **Shipments (`app/modules/shipments/service.py`):** `SHIPMENT_CREATED`, `SHIPMENT_BOOKED`, `SHIPMENT_SCHEDULED`, `SHIPMENT_ASSIGNED`, `SHIPMENT_ASSIGNMENT_ACCEPTED`, `SHIPMENT_ASSIGNMENT_REJECTED`, `SHIPMENT_PICKED_UP`, `SHIPMENT_IN_TRANSIT`, `SHIPMENT_ARRIVED`, `SHIPMENT_OUT_FOR_DELIVERY`, `SHIPMENT_DELIVERED`, `SHIPMENT_DELIVERY_FAILED`, `SHIPMENT_CANCELLED`, `SHIPMENT_RETURNED`, `SHIPMENT_CLOSED`.
   - **Exceptions & ETA (`app/modules/exceptions/service.py`, `repository.py`):** `EXCEPTION_CREATED`, `EXCEPTION_ASSIGNED`, `EXCEPTION_ESCALATED`, `EXCEPTION_SEVERITY_CHANGED`, `EXCEPTION_REOPENED`, `EXCEPTION_RESOLVED`, `CONFIRMED_ETA_UPDATED`, `SLA_BREACHED`.
   - **AI & Recovery (`app/modules/ai/service.py`, `app/modules/recovery/service.py`):** `AI_ANALYSIS_COMPLETED`, `RECOVERY_PLAN_PROPOSED`, `RECOVERY_PLAN_APPROVED`, `RECOVERY_PLAN_REJECTED`, `RECOVERY_DECISION_SUBMITTED`, `ALTERNATIVE_RECOVERY_PROPOSED`, `RECOVERY_PLAN_STARTED`, `RECOVERY_PLAN_COMPLETED`, `RECOVERY_PLAN_FAILED`.


---

## Phase 6 — Real-Time In-App Notifications (Completed)

### Architecture & Components Implemented
1. **Authenticated WebSocket Endpoint & Short-Lived Tickets (`app/modules/notifications/ws_realtime.py`, `app/modules/notifications/router.py`):**
   - `POST /api/v1/notifications/ws-ticket`: issues a 30-second single-use ticket stored in Redis (`ws_ticket:<ticket>`, with local TTL fallback). Long-lived JWT access tokens are never exposed in WebSocket URLs.
   - `WS /api/v1/ws/notifications?ticket=...`: validates Origin (`ALLOWED_ORIGINS` CSWSH check), consumes the single-use ticket, verifies `User.is_active == True`, supports multi-session per-user connections (`UserNotificationConnectionManager`), 25s server heartbeat monitoring, connection cleanup, and session revocation (`revoke_user_sessions`).
2. **Redis Pub/Sub Fan-Out (`NotificationPubSubBroker` in `app/modules/notifications/ws_realtime.py`, `app/main.py`):**
   - Subscribes to `transitiq:notifications:user:*` in FastAPI `lifespan` (cleanly cancelled on shutdown) to distribute authorized recipient-specific events (`notification.created`, `notification.updated`, `notification.read`, `notification.unread`, `notification.archived`, `notification.unread_count`, `notification.sync_required`, `heartbeat`) across backend instances.
   - Events are published strictly *after* PostgreSQL commits in `OutboxEventProcessor` and `NotificationService` (`mark_as_read`, `mark_all_as_read`).
3. **Centralized Frontend State & Connection Recovery (`frontend/src/context/NotificationContext.jsx`, `frontend/src/App.jsx`):**
   - `NotificationProvider` manages initial REST retrieval, pagination, deduplication, `unreadCount`, single shared WebSocket connection, cross-session read-state synchronization, exponential reconnection backoff (`1s`..`30s` + jitter), 40s heartbeat timeout watchdog, REST sync on reconnect, 45s polling fallback while disconnected, and session cleanup on logout.
   - Updated `frontend/src/components/layout/Header.jsx` and `frontend/src/pages/CustomerPortalView.jsx` to consume `useNotifications()`.
4. **Reverse Proxy & Deployment Integration:**
   - `frontend/vite.config.js` proxies `/api` with `ws: true`.
   - For production Nginx/reverse-proxy deployments, configure `/api/v1/ws/` with `proxy_http_version 1.1;`, `proxy_set_header Upgrade $http_upgrade;`, `proxy_set_header Connection "upgrade";`, and `proxy_read_timeout 3600s;`.


---

## Phase 7 — SLA Notification and Escalation Engine (Completed)

### Migration Revision
- **`k1f2a3b4c5d6`** (`app/database/migrations/versions/20261216_1915_k1f2a3b4c5d6_sla_reminder_schedules.py`, revises `j0e1f2a3b4c5`):
  - Created `sla_reminder_schedules` table (`id`, `exception_id`, `shipment_id`, `sla_rule_id`, `sla_type`, `threshold_pct`, `event_type`, `reminder_key` unique, `scheduled_at`, `sla_deadline_at`, `contractual_timezone`, `status`, `triggered_at`, `cancelled_at`, `cancellation_reason`, `outbox_event_id`, `metadata_payload`, `created_at`, `updated_at`) with `ix_sla_reminders_due (status, scheduled_at)`.

### Architecture & Components Implemented
1. **Deterministic SLA Notification & Escalation Engine (`app/modules/notifications/sla_engine.py`):**
   - `SLANotificationEngine` computes independent `RESPONSE` and `RESOLUTION` SLA timelines strictly deterministically from `sla_rule_snapshot` and `exception.sla_breach_at` (never LLM).
   - Persists scheduled reminders in `sla_reminder_schedules` for thresholds `50%`, `75%`, `90%`, `100%`, and `125%` (post-breach management escalation) with unique `reminder_key` constraints (`<exception_id>:<sla_type>:<pct>:v<version>`).
   - Formats contractual deadlines in the contractual timezone (`ZoneInfo`) and computes remaining/overdue duration.
   - `process_due_reminders()` uses PostgreSQL `FOR UPDATE SKIP LOCKED`, immediately revalidates exception/shipment status, cancels obsolete reminders (`RESOLVED`/`CLOSED`/`DISMISSED`, terminal shipment, or acknowledged `RESPONSE`), suppresses paused/on-hold exceptions, and emits `SLA_RESPONSE_WARNING`, `SLA_RESPONSE_BREACHED`, `SLA_RESOLUTION_WARNING`, `SLA_RESOLUTION_BREACHED`, `SLA_ESCALATED`, and `SLA_COMPLETED` via the transactional outbox.
2. **Routing, Content & Celery Beat Integration (`app/modules/notifications/routing.py`, `app/workers/notification_tasks.py`, `app/workers/celery_app.py`):**
   - Added all 6 SLA events to `DEFAULT_ROUTING_TABLE` and structured SLA content formatting in `build_audience_content` (shipment number, exception reference, severity, SLA type, deadline, remaining duration, breach status, required action, and entity link; internal SLA penalties never exposed to customers).
   - Added `sweep_sla_reminders_task` running every 30s on `notifications.critical` via Celery Beat.
3. **Exception Lifecycle Hooks (`app/modules/exceptions/service.py`):**
   - `create_exception`: schedules persistent Response & Resolution SLA reminders in the same transaction.
   - `acknowledge_exception`: cancels pending `RESPONSE` SLA reminders.
   - `resolve_exception` & `close_exception`: cancels pending reminders and emits `SLA_COMPLETED`.
   - `reopen_exception`: schedules new SLA reminders with a reopen tag.


---

## Phase 8 — Notification Centre and User Preferences (Completed)

### Migration Revision
- **`l2a3b4c5d6e7`** (`app/database/migrations/versions/20261216_1945_l2a3b4c5d6e7_notification_preferences_and_digests.py`, revises `k1f2a3b4c5d6`):
  - Extended `notification_preferences` with `category_preferences` (JSONB), `quiet_hours_enabled`, `quiet_hours_start`, `quiet_hours_end`, `timezone`, and `delivery_frequency` (`IMMEDIATE`, `HOURLY_DIGEST`, `DAILY_DIGEST`).
  - Created `notification_digest_items` table (`id`, `user_id`, `notification_id`, `frequency`, `digest_key` unique, `status`, `sent_at`, `created_at`) with `ix_notif_digest_pending (status, frequency, user_id)`.

### Architecture & Components Implemented
1. **10-Step Notification Policy Engine & Digest Processor (`app/modules/notifications/orchestrator.py`, `app/modules/notifications/digest.py`, `app/workers/notification_tasks.py`):**
   - Evaluates policies in strict order: (1) Recipient authorization, (2) Business relevance, (3) Notification rule, (4) Explicit auditable mandatory policy (`MANDATORY_POLICY_EVENTS`), (5) Channel & category preferences, (6) Minimum priority, (7) Quiet hours (`is_within_quiet_hours` in user timezone), (8) Digest configuration (`HOURLY_DIGEST` / `DAILY_DIGEST` for eligible non-critical alerts), (9) Deduplication & cooldown, (10) Persistence & delivery.
   - `DigestProcessor` aggregates pending items via `FOR UPDATE SKIP LOCKED` and sends summary emails without duplicate delivery (`digest_key` unique constraint). Scheduled via Celery Beat (`process-hourly-digest`, `process-daily-digest`).
2. **Search, Filters, Unread & Archive APIs (`app/modules/notifications/repository.py`, `service.py`, `router.py`):**
   - Extended `GET /api/v1/notifications` with `search`, `category`, `priority`, `read_state` (`UNREAD`, `READ`, `ARCHIVED`), `action_required`, `date_from`, `date_to`, and server-side pagination, enforcing recipient ownership on every query.
   - Added `PATCH /api/v1/notifications/{notification_id}/unread` and `PATCH /api/v1/notifications/{notification_id}/archive` with real-time WebSocket sync (`notification.unread`, `notification.archived`).
3. **Notification Centre & Preferences UI (`frontend/src/pages/NotificationCentreView.jsx`, `NotificationContext.jsx`, `Sidebar.jsx`, `Header.jsx`, `App.jsx`):**
   - Dedicated `NotificationCentreView` with 10 views (All, Unread, Action Required, Critical Alerts, Shipment Updates, Exception Alerts, Recovery Updates, SLA Alerts, System Announcements, Archived) + Preferences tab.
   - Supports search, multi-filter toolbar, server-side pagination, mark read/unread, mark all read, archive, and role-safe contextual actions.


---

## Phase 9 — Notification Administration and Email Gateway Enhancement (Completed)

### Migration Revision
- **`m3b4c5d6e7f8`** (`app/database/migrations/versions/20261216_2015_m3b4c5d6e7f8_notification_admin_enhancements.py`, revises `l2a3b4c5d6e7`):
  - Extended `email_configurations` with secondary failover fields (`secondary_enabled`, `secondary_delivery_mode`, `secondary_api_provider`, `secondary_api_endpoint`, `secondary_api_key`, `secondary_smtp_*`), circuit breaker & health fields (`provider_health_status`, `consecutive_failures`, `circuit_open_until`, `last_success_at`, `last_failure_at`, `last_failure_reason`, `rate_limit_per_minute`).
  - Extended `action_email_rules` with `recipient_audience`, `delivery_channel`, `min_priority`, `is_mandatory`, `cooldown_minutes`.
  - Created `notification_templates` (versioned Email/In-App templates with `uq_notif_template_ver`), `sla_escalation_policies`, and `delivery_callback_events` (`callback_event_id` unique for replay protection).

### Architecture & Components Implemented
1. **Controlled Failover, Circuit Breaker & Delivery Callbacks (`app/modules/notifications/event_processor.py`, `app/modules/notifications/callbacks.py`):**
   - `OutboxEventProcessor.dispatch_delivery_by_id` evaluates circuit breaker state (`CIRCUIT_OPEN` for 5m after 5 consecutive failures), performs controlled secondary failover ONLY on confirmed retryable failures (never on `AMBIGUOUS_TIMEOUT`), preserves logical `delivery_id`, and records each provider attempt.
   - `DeliveryCallbackService` (`POST /api/v1/notifications/callbacks/{provider}`) verifies HMAC-SHA256 webhook signatures (`NOTIFICATION_CALLBACK_SECRET`), enforces idempotent replay protection via `delivery_callback_events`, and maps `delivered`, `bounced`, `rejected`, `deferred`, and `complained` to `NotificationDelivery.delivery_status` (setting `delivered_at` only on confirmed `DELIVERED` callbacks).
2. **Versioned Templates, Admin Stats, Broadcasts & Escalation Policies (`app/modules/notifications/templates.py`, `app/modules/notifications/admin_service.py`, `app/modules/notifications/router.py`):**
   - `NotificationTemplateService`: restricted `{{variable}}` substitution with `html.escape`, variable validation, Draft/Published/Archived lifecycle, safe preview, and previous-version restoration.
   - `NotificationAdminService`: PostgreSQL-backed dashboard statistics (distinguishing `accepted_deliveries` from `confirmed_deliveries`), delivery/attempt inspection, Global/Role/Carrier/Customer/Scheduled broadcasts with expiration & audience preview, and SLA escalation policy configuration.
3. **System Admin UI (`frontend/src/components/notifications/NotificationAdminSuite.jsx`, `frontend/src/pages/SettingsConfigView.jsx`):**
   - Embedded `NotificationAdminSuite` inside `SettingsConfigView` (`notifications` tab) providing Operations Dashboard, Deliveries & Dead Letters (with Replay), Versioned Templates, Broadcasts, and SLA Escalation Policies.


---

## Phase 10 — Notification System Hardening and Deployment (Completed)

### 1. Security Hardening
- **SSRF & TLS Verification (`app/modules/notifications/providers.py`, `email_service.py`):** Custom Webhook endpoints are validated via `app.core.ssrf.validate_outbound_url` at both configuration save time and HTTP dispatch time, and `httpx.AsyncClient(..., verify=True)` enforces TLS certificate verification.
- **Trusted Action URLs (`app/modules/notifications/orchestrator.py`):** `sanitize_action_url()` permits only internal relative paths starting with `/` (blocking `//`, `javascript:`, or open redirects).
- **Duplicate Replay Guard (`app/modules/notifications/dead_letter.py`):** Dead-letter replay refuses to re-queue deliveries already in `ACCEPTED` or `DELIVERED` state.
- **Credential Protection, Ownership & Callbacks:** Fernet encryption at rest (`enc:v1:`), masked API responses, strict `assert_notification_ownership` & carrier/customer isolation, 30s single-use WS tickets, HMAC-SHA256 callback verification (`NOTIFICATION_CALLBACK_SECRET`), and restricted `{{variable}}` template rendering (`html.escape`).

### 2. Structured Audit Logging & Operational Metrics
- **`app/modules/notifications/observability.py`:**
  - `record_notification_audit()` logs sanitized admin/lifecycle events (`EMAIL_GATEWAY_CONFIG_UPDATED`, `NOTIFICATION_RULE_UPDATED`, `DEAD_LETTER_REPLAYED`, `BROADCAST_CREATED`) into `SystemAuditLog` with correlation IDs.
  - `collect_prometheus_metrics()` exposes Prometheus text metrics at `GET /api/v1/notifications/metrics` (`System Administrator` only): outbox/delivery backlog, retry count, dead letters, success/failure rates, active WebSocket connections, provider availability, SLA processing delay, average latencies, duplicate suppression count, and failover count.

### 3. Data Retention & Archival
- **`app/modules/notifications/retention.py` & `app/config.py`:**
  - Configurable retention windows (`NOTIFICATION_RETENTION_DAYS=90`, `NOTIFICATION_ARCHIVED_RETENTION_DAYS=30`, `NOTIFICATION_OUTBOX_RETENTION_DAYS=14`, `NOTIFICATION_DELIVERY_ATTEMPT_RETENTION_DAYS=60`, `NOTIFICATION_DEAD_LETTER_RETENTION_DAYS=180`).
  - Daily Celery Beat task `sweep_notification_retention_task` purges expired processed/archived records while preserving active/unread notifications, pending jobs, `PENDING_REVIEW` dead letters, and immutable `SystemAuditLog` records.

### 4. Consolidated Architecture & Operations Reference
- **Database Model Relationships:** `Notification` (content) -> `NotificationRecipient` (per-user read/archive state) -> `NotificationDelivery` (channel lifecycle + `idempotency_key`) -> `NotificationDeliveryAttempt` (attempt log); `NotificationOutbox` (transactional events); `NotificationDeadLetter` (exhausted/permanent failures); `SLAReminderSchedule` (deterministic SLA thresholds); `NotificationPreference` & `NotificationDigestItem`; `NotificationTemplate`, `SLAEscalationPolicy`, `DeliveryCallbackEvent`.
- **Migrations:** `h8c9d0e1f2a3` (Phase 2) → `i9d0e1f2a3b4` (Phase 3) → `j0e1f2a3b4c5` (Phase 4) → `k1f2a3b4c5d6` (Phase 7) → `l2a3b4c5d6e7` (Phase 8) → `m3b4c5d6e7f8` (Phase 9). Run: `python -m alembic upgrade head`.
- **Docker Services (`docker-compose.yml`):** `api`, `postgres`, `redis`, `ollama`, `notification_critical_worker`, `notification_email_worker`, `notification_worker`, `notification_scheduler`.
- **WebSocket Proxy (`docs/nginx.notifications.conf.example`):** Proxy `/api/v1/ws/` with `Upgrade`, `Connection "upgrade"`, and `proxy_read_timeout 3600s`.
- **Troubleshooting & Known Limitations:** Live Redis + Celery workers are required for asynchronous background processing, Beat SLA/digest/retention sweeps, and cross-instance WebSocket fan-out; callback signature verification requires `NOTIFICATION_CALLBACK_SECRET`; automated end-to-end test execution was excluded per phase constraints.

### 5. Consolidated Requirement-Wise Implementation Matrix
| Phase / Requirement | Status | Key Artifacts |
|---|---|---|
| Phase 1: Ownership, Read-State, Preferences, Gateway UI, Secrets | Implemented | `repository.py`, `service.py`, `email_service.py`, `Header.jsx`, `SettingsConfigView.jsx` |
| Phase 2: Normalized Notification, Recipient, Delivery, Attempt Models | Implemented | `models.py`, migration `h8c9d0e1f2a3` |
| Phase 3: DomainEvent, Transactional Outbox, Orchestrator, Processor | Implemented | `domain_events.py`, `outbox.py`, `orchestrator.py`, `event_processor.py`, `i9d0e1f2a3b4` |
| Phase 4: Celery/Redis Workers, Provider Adapters, Retries, Dead Letters | Implemented | `celery_app.py`, `notification_tasks.py`, `providers.py`, `dead_letter.py`, `j0e1f2a3b4c5` |
| Phase 5: Recipient Resolution Engine, 39-Event Routing, Cooldowns, Redaction | Implemented | `routing.py`, `shipments/service.py`, `exceptions/service.py`, `recovery/service.py`, `ai/service.py` |
| Phase 6: WS Tickets, `WS /api/v1/ws/notifications`, Redis Pub/Sub, `NotificationProvider` | Implemented | `ws_realtime.py`, `NotificationContext.jsx`, `Header.jsx`, `CustomerPortalView.jsx` |
| Phase 7: Deterministic SLA Engine, Thresholds, Beat Sweep, Cancellation | Implemented | `sla_engine.py`, `k1f2a3b4c5d6`, `exceptions/service.py` |
| Phase 8: Notification Centre (10 Views), Search/Filters, 10-Step Policy, Digests | Implemented | `NotificationCentreView.jsx`, `digest.py`, `l2a3b4c5d6e7` |
| Phase 9: Admin Dashboard, Failover/Circuit Breaker, Callbacks, Templates, Broadcasts | Implemented | `NotificationAdminSuite.jsx`, `callbacks.py`, `templates.py`, `admin_service.py`, `m3b4c5d6e7f8` |
| Phase 10: SSRF/TLS Hardening, Audit, Prometheus Metrics, Retention, Docker | Implemented | `observability.py`, `retention.py`, `docker-compose.yml`, `nginx.notifications.conf.example` |
| Production Callback HMAC & Live Redis/Celery Runtime | Requires external configuration | Set `NOTIFICATION_CALLBACK_SECRET`, `REDIS_URL`, run `docker compose up -d` |
