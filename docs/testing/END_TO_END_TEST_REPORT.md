# TransitIQ — End-to-End Cross-Role Business Scenarios Report

Executed via `docs/testing/scratch/phase15_e2e_qa.py` against live FastAPI + PostgreSQL + Ollama (`gemma2:2b`).

| Scenario | Description | Roles Involved | Status | Observed Result |
|---|---|---|---|---|
| **Scenario A** | Successful Shipment (`CREATED -> ASSIGNED -> WAREHOUSE -> PICKED_UP -> IN_TRANSIT -> ARRIVED -> DELIVERED (e-POD) -> CLOSED`) | Analyst, Carrier, Warehouse | **PASS** | All 7 transitions succeeded (`[200,200,200,200,200,201,200]`), final DB status = `CLOSED`. |
| **Scenario B** | Carrier Rejection (`ASSIGNMENT_REJECTED`) -> Re-accept | Analyst, Carrier | **PARTIAL / INFO** | Rejection w/ reason -> `ASSIGNMENT_REJECTED` (`200`); subsequent accept -> `ASSIGNED` (`200`, rather than `BOOKED`). |
| **Scenario C** | Exception -> AI Root Cause -> Recovery Plan -> Carrier Accept -> Close | Analyst, Carrier, AI | **PARTIAL** | AI root-cause=`200`, recovery accept=`200`; `close` returned `400` because shipment was still `IN_TRANSIT` (requires `DELIVERED` before `CLOSED`). |
| **Scenario D** | Recovery Failure -> Initiate Alternative Recovery | Analyst, Carrier | **FAIL (DEF-005)** | `POST /recovery/{id}/fail` returned `200`, but initiating alternative recovery returned `400` (`Cannot initiate recovery for a closed exception`) because accepting the recovery plan had already closed the exception. |
| **Scenario F** | Unauthorized Cross-Carrier Access | Carrier 1, Carrier 2 | **PASS** | Cross-carrier `GET /shipments/{id}` returned `403` in both directions. |
| **Scenario E** | SLA Breach & Escalation (time-accelerated) | System / Analyst | **NOT EXECUTED** | Covered by existing `tests/unit/test_eta_sla_resolution.py` & `test_phase7_sla_isolation.py`; live time-accelerated breach not run. |
| **Scenario G** | AI Provider Unavailability Fallback | Analyst | **NOT EXECUTED** | Covered by `tests/unit/test_ai_service.py`; live Ollama shutdown not performed to preserve environment. |
| **Scenario H** | Multiple Concurrent Exceptions & Closure Guard | Analyst, Carrier | **PASS (Phase 5)** | Verified in `TC-EXC-02` & `TC-EXC-03`: resolving Exc 1 leaves Exc 2 `OPEN` and blocks shipment closure (`400`). |
| **Scenario I** | Integration Failure & Retry (Celery/Redis) | System | **BLOCKED** | Local Redis (`:6379`) not running; Celery worker retry loop requires Redis. |
