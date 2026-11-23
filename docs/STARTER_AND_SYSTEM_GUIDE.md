# BRIDGES Control Tower - Complete Architectural Flow, Configuration & Starter Guide

## 1. Executive Summary & Application Overview

**BRIDGES Control Tower** is an enterprise-grade, multi-modal **Shipment Exception Management & Recovery Platform**. It acts as an operational nerve center for supply chain visibility, connecting upstream ERP systems (such as Mendix, SAP, and custom TMS), IoT telematics devices, and freight carriers into a unified operational dashboard.

### Core Value Proposition
- **Real-Time Telematics & Tracking**: Ingests continuous GPS breadcrumbs, ambient & cargo temperatures, vehicle speed, and carrier physical scans.
- **Automated Disruption & SLA Anomaly Detection**: Automatically identifies temperature breaches ($> -18^\circ\text{C}$ for cold-chain vaccines/biopharma), geofence corridor departures, stationary dwell violations, and vehicle breakdowns.
- **Financial & Customer Impact Triage**: Computes contractual penalties, estimated financial exposure, cargo loss risk, and customer weighting before SLA deadlines expire.
- **Automated Carrier Recovery Orchestration**: Issues recovery tenders, alternative carrier intercepts, cross-dock bay allocations, and multi-stakeholder consensus War Rooms.
- **Electronic Proof of Delivery (e-POD)**: Captures digital signatures, driver photos, geofenced drop-offs, and time-bound OTP releases.
- **Immutable Cryptographic Audit Trail**: Formats every administrative action, status update, and tender dispatch into a tamper-evident **SHA-256 Merkle hash chain** for regulatory compliance (SOC 2, FDA 21 CFR Part 11).

---

## 2. End-to-End Architectural Flow

The platform is designed around an event-driven, decoupled micro-modular backend paired with a high-performance reactive frontend.

```mermaid
flowchart TD
    subgraph ExternalSources["Upstream Systems & External Data Sources"]
        Mendix["Mendix Enterprise ERP\n(REST Connector)"]
        IoT["IoT Telemetry Sensors\n(GPS / Temp Beacons)"]
        EDI["Carrier Scans & EDI 214\n(Status Updates)"]
        CustomERP["Custom ERP / Webhooks\n(JSON Payloads)"]
    end

    subgraph IngestionGateway["Universal Ingestion & Conversion Pipeline"]
        WebhookRouter["/api/v1/webhooks/ingest"]
        AutoConverter["WebhookConverter\nPayload Format Auto-Detection"]
        AnomalyEngine["Automated Anomaly Rules\n(SLA, Temp Excursions, Dwell)"]
    end

    subgraph Database["PostgreSQL Relational Storage"]
        DBShipments[("shipments\n& cargo_items")]
        DBTracking[("tracking_events\n(GPS, Temp, Milestones)")]
        DBExceptions[("shipment_exceptions\n& audit logs")]
        DBUsers[("users, roles,\n& permissions")]
        DBClaims[("claims & penalties")]
        DBAuditChain[("audit_logs\n(SHA-256 Merkle Chain)")]
    end

    subgraph RealTimeLayer["Real-Time Streaming Engine"]
        Broadcaster["Broadcaster\n(Event Channel Router)"]
        WebSocketHub["WebSocket Connection Hub\n(/api/v1/ws/stream)"]
    end

    subgraph FrontendSPA["BRIDGES React Control Tower UI"]
        Dashboard["Control Tower Dashboard\n(Live Dynamic KPIs & Map)"]
        WarRoom["Collaborative War Room\n(Real-Time Incident Stream)"]
        ShipmentLedger["Shipments Ledger & Milestones"]
        ExceptionQueue["Exception Triage & SLA Timers"]
        CarrierRecovery["Carrier Tender & Recovery"]
        WarehouseOps["Dallas SuperHub Bay Management"]
        UsersRBAC["RBAC Access Governance"]
    end

    Mendix --> WebhookRouter
    IoT --> WebhookRouter
    EDI --> WebhookRouter
    CustomERP --> WebhookRouter

    WebhookRouter --> AutoConverter
    AutoConverter --> DBShipments
    AutoConverter --> DBTracking
    AutoConverter --> AnomalyEngine

    AnomalyEngine --> DBExceptions
    AnomalyEngine --> DBAuditChain

    AutoConverter --> Broadcaster
    AnomalyEngine --> Broadcaster
    Broadcaster --> WebSocketHub

    WebSocketHub <-->|Bi-directional pub/sub| FrontendSPA
    FrontendSPA <-->|REST API (RS256 JWT)| IngestionGateway
    FrontendSPA <-->|REST API| Database
```

---

## 3. Data Ingestion & Conversion Lifecycle

### Step 1: External Payload Reception
External JSON payloads are posted to `/api/v1/webhooks/ingest` (or dedicated listeners `/mendix`, `/telemetry`, `/carrier`).
- Ingestion supports arbitrary structures (IoT sensor objects, Mendix data models, or EDI standard records).
- The `WebhookConverter` examines JSON keys to classify the payload:
  - `device_id`, `temperature_celsius`, `latitude`, `speed_mph` $\rightarrow$ Classified as **IoT Sensor Telemetry**.
  - `ShipmentID`, `CarrierCode`, `OrderNo`, `MilestoneStatus` $\rightarrow$ Classified as **Mendix ERP**.
  - `checkpoint`, `carrier_code`, `status_code` $\rightarrow$ Classified as **Carrier Checkpoint**.

### Step 2: Database Persistence
- **Shipments**: Ingested records are upserted into the `shipments` table with origin/destination cities, carrier metadata, weight, packages, and custom JSON metadata.
- **Tracking Events**: GPS coordinates and sensor breadcrumbs are inserted into `tracking_events`.
- **Automated Anomaly Detection**: If cold-chain telemetry exceeds $-18.0^\circ\text{C}$, the engine instantly registers a `ShipmentException` record (`TEMPERATURE_EXCURSION`, severity `CRITICAL`) linked to the shipment.

### Step 3: Event Broadcasting & Frontend Refresh
- The backend broadcaster dispatches a `RealtimeEvent` to subscribers on `telemetry:all`, `alerts:all`, and `shipments:all`.
- Connected frontend browsers immediately receive the WebSocket event and dynamically refresh the KPI cards, the Leaflet map, and the Active Incident Banner without a page reload.

---

## 4. Configuration Guide

The application uses Pydantic Settings reading strictly from `.env` in the project root.

### Environment Variables Matrix (`.env`)

| Variable | Default Value | Description |
| :--- | :--- | :--- |
| `ENVIRONMENT` | `development` | Runtime environment (`development`, `staging`, `production`) |
| `APP_NAME` | `Shipment Exception Control Tower` | Application display name |
| `API_V1_PREFIX` | `/api/v1` | Base prefix for all REST API routes |
| `HOST` | `0.0.0.0` | Bind IP interface for Uvicorn |
| `PORT` | `8000` | HTTP port for Uvicorn |
| `ALLOWED_ORIGINS` | `["http://localhost:3000","http://127.0.0.1:3000"]` | Allowed CORS origins for frontend requests |
| `SECRET_KEY` | *(min 32-char hex string)* | Master cryptographic secret key |
| `JWT_ALGORITHM` | `RS256` | Asymmetric JWT signing algorithm (`RS256`) |
| `JWT_PRIVATE_KEY_PATH` | `keys/jwt-private.pem` | Path to RSA private key (used to sign JWTs) |
| `JWT_PUBLIC_KEY_PATH` | `keys/jwt-public.pem` | Path to RSA public key (used to verify tokens) |
| `POSTGRES_SERVER` | `localhost` | PostgreSQL database host |
| `POSTGRES_PORT` | `5432` | PostgreSQL database port |
| `POSTGRES_USER` | `postgres` | PostgreSQL username |
| `POSTGRES_PASSWORD` | `root` | PostgreSQL password |
| `POSTGRES_DB` | `Shipment` | PostgreSQL database name |
| `MENDIX_BASE_URL` | `http://127.0.0.1:8000/api/v1/mock/mendix` | Upstream Mendix ERP endpoint |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama LLM endpoint for local AI diagnostics |
| `OLLAMA_MODEL` | `gemma2:2b` | Target language model for root-cause analysis |

### RSA Key Pair Generation
The platform requires an RSA 2048-bit key pair for RS256 token issuance. To regenerate:
```powershell
python scripts/generate_keys.py
```
This generates `keys/jwt-private.pem` and `keys/jwt-public.pem`.

---

## 5. Starter & Quickstart Guide

### Prerequisites
- **Python**: 3.11+ (Python 3.13 supported)
- **Node.js**: v18+ (Node 20+ recommended) & `npm`
- **PostgreSQL**: 14+ installed and running on port 5432
- **PowerShell** or Unix Terminal

### Step 1: Clone & Configure Environment
1. Ensure your PostgreSQL service is running and database `Shipment` is created:
   ```sql
   CREATE DATABASE "Shipment";
   ```
2. Verify `.env` matches your local database credentials (e.g. `POSTGRES_PASSWORD=root`).

### Step 2: Initialize Database & Seed Operational Records
Run the automated migration and seed scripts:
```powershell
# 1. Apply database migrations
python -m alembic upgrade head

# 2. Seed RBAC roles & system permissions
$env:PYTHONPATH="."
python scripts/seed_rbac.py

# 3. Seed enterprise demo user accounts
python scripts/seed_demo_users.py

# 4. Seed operational multi-modal shipments, tracking & exceptions
python scripts/seed_operational_data.py
```

### Step 3: Build & Start the Servers

#### Terminal 1: Backend FastAPI Server
```powershell
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
- **API Swagger Documentation**: [http://127.0.0.1:8000/api/v1/docs](http://127.0.0.1:8000/api/v1/docs)
- **Interactive Testing Console**: [http://127.0.0.1:8000/console](http://127.0.0.1:8000/console)
- **Health Check Probe**: [http://127.0.0.1:8000/health](http://127.0.0.1:8000/health)

#### Terminal 2: Frontend React SPA (Vite)
```powershell
npm --prefix frontend run dev -- --host 127.0.0.1 --port 3000
```
- **React Application**: [http://127.0.0.1:3000](http://127.0.0.1:3000)

---

## 6. Seeded Enterprise Role Credentials

Authenticate directly via the login page or through `POST /api/v1/auth/login`:

| Enterprise Role | Email Address | Password | Permissions Scope |
| :--- | :--- | :--- | :--- |
| **System Administrator** | `admin@controltower.corp` | `Password123!` | Full unrestricted access, user administration, cryptographic audit chain |
| **Control Tower Analyst** | `analyst@controltower.corp` | `Password123!` | Exceptions queue, forensic triage, AI diagnostics, impact modeling |
| **Dispatcher / Planner** | `dispatcher@controltower.corp` | `Password123!` | Corridor management, route deviations, carrier resource allocation |
| **Operations Manager** | `manager@controltower.corp` | `Password123!` | Executive KPI oversight, SLA dispute approvals, hub governance |
| **Carrier Partner** | `carrier@controltower.corp` | `Password123!` | Tender acceptance, fleet vehicle allocation, milestone reporting |
| **Warehouse Supervisor**| `warehouse@controltower.corp` | `Password123!`| Dock door assignment, cold bay triage, cross-dock intercept staging |
| **Customer Service** | `support@controltower.corp` | `Password123!`| Shipper inquiries, customer advisory drafting, delivery ETAs |
| **Customer / Shipper** | `customer@controltower.corp` | `Password123!`| Consignment tracking, temperature verification, 24/7 AI copilot |

---

## 7. Webhook Ingestion Examples

### Ingesting IoT Temperature Alert
```bash
curl -X POST http://127.0.0.1:8000/api/v1/webhooks/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "source": "iot_sensor",
    "event_type": "telemetry.alert",
    "payload": {
      "device_id": "SENSOR-REEFER-09",
      "shipment_code": "BRG-2843",
      "telemetry": {
        "latitude": 39.7392,
        "longitude": -104.9903,
        "temperature_celsius": -13.8,
        "speed_mph": 56.2,
        "battery_pct": 89
      }
    }
  }'
```

### Simulating Webhooks with Built-In Generator
Trigger test events using the simulation endpoint:
- **Thermal Breach Excursion**: `POST /api/v1/webhooks/simulate?simulation_type=thermal_breach`
- **GPS Telemetry Ping**: `POST /api/v1/webhooks/simulate?simulation_type=sensor_telemetry`
- **Carrier Milestone Scan**: `POST /api/v1/webhooks/simulate?simulation_type=carrier_checkpoint`

---

## 8. Running Automated Test Suites

```powershell
# Run end-to-end React and Webhook test suite
python -m pytest tests/e2e/test_react_app.py tests/test_webhooks.py -v

# Run full project regression suite
python -m pytest -v
```
