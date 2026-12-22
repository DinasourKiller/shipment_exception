# TransitIQ — Management Demonstration Script

**Duration:** 25–30 minutes (20 min live demo + 5–10 min Q&A)  
**Audience:** Executive Management, Operations Leadership, IT & Compliance Stakeholders  
**Application:** TransitIQ — Enterprise Shipment Exception Control Tower  

---

## Pre-Demo Checklist (5 Minutes Before Presenting)

1. **Services Running:**
   - Backend API (`http://127.0.0.1:8000`) and health endpoint (`/health`) return OK.
   - PostgreSQL database is connected with seeded demo data (shipments, exceptions, carriers, SLA rules, claims, audit logs).
   - Frontend React app is open at the **Login** screen.
   - (Optional) Swagger docs open in a background tab (`http://127.0.0.1:8000/docs`) for technical Q&A.
2. **Browser Setup:**
   - Zoom at 100%, bookmarks bar hidden, notifications muted.
   - Keep demo credentials handy (do **not** share passwords on a recorded screen unnecessarily).
3. **Key Roles to Showcase:**
   - **System Administrator** (`admin@controltower.corp`) — Full governance, settings, audit & control tower.
   - **Control Tower Analyst** (`analyst@controltower.corp`) — Live monitoring, exceptions, AI diagnostics, claims & SLA.
   - **Carrier Representative** (`carrier@controltower.corp`) — Isolated carrier workspace & dispute flow.
   - **Warehouse Supervisor / Customer Service / Customer** — Quick mention or switch to highlight role isolation.

---

## Demo Agenda & Timing

| Time | Segment | Primary Screen | Core Message |
| :--- | :--- | :--- | :--- |
| 0:00 – 2:00 | **1. Opening & Business Problem** | Login Screen | Why TransitIQ exists & ROI |
| 2:00 – 5:00 | **2. Executive Control Tower** | `Dashboard` & `Analytics` | Real-time visibility & KPIs |
| 5:00 – 8:00 | **3. Live Tracking & Geofencing** | `Shipments`, `Tracking Events`, `Geofences` | Proactive anomaly detection |
| 8:00 – 12:00 | **4. Exception Triage & AI Diagnostics** | `Exceptions`, `Investigation`, `War Room` | Faster root-cause & SLA protection |
| 12:00 – 15:00 | **5. Recovery & Carrier Collaboration** | `Recovery` & `Carrier Workspace` | End-to-end resolution & role isolation |
| 15:00 – 18:00 | **6. e-POD, Claims & Financial Impact** | `Delivery` & `Claims` | Cost recovery & SLA settlements |
| 18:00 – 21:00 | **7. Security, Audit & Governance** | `Audit Logs`, `Users`, `Settings` | SOC 2 readiness, RBAC, AI & DB config |
| 21:00 – 23:00 | **8. Closing & Next Steps** | Summary Slide / Dashboard | Value recap & roadmap |
| 23:00 – 30:00 | **9. Q&A** | Open | Technical & business questions |

---

## Step-by-Step Script

### 1. Opening & Business Problem (0:00 – 2:00)

* **Screen:** `Login` page (light enterprise theme with TransitIQ showcase carousel).
* **Do:** Pause on the Login screen while introducing the platform. Point briefly to the 3 value pillars (Live Telemetry, Cold-Chain Guard, Automated Recovery).
* **Say:**
  > "Good [morning/afternoon], everyone. Today I'm excited to walk you through **TransitIQ**, our Enterprise Shipment Exception Control Tower.
  >
  > In traditional logistics, teams only find out about delays, temperature excursions, or stalled trucks after a customer complains. Data is scattered across emails, spreadsheets, and carrier portals—leading to missed SLAs, penalty costs, and slow claims settlement.
  >
  > TransitIQ solves this by giving us **one real-time command center** that detects exceptions automatically, quantifies the financial impact in multiple currencies, recommends recovery actions using local AI, and enforces strict role-based collaboration across our analysts, carriers, warehouses, customer service, and customers."

---

### 2. Executive Control Tower Overview (2:00 – 5:00)

* **Action:** Sign in as **System Administrator** (or **Control Tower Analyst**). Land on **`Dashboard`**.
* **Do:**
  - Highlight the top KPI cards (active shipments, open exceptions, SLA compliance, financial exposure).
  - Point out the live **Open Exceptions badge** in the left sidebar (updates automatically via WebSockets—no manual refresh).
  - Navigate to **`Analytics`** and show carrier scorecards, root-cause Pareto breakdowns, and operational bottlenecks.
* **Say:**
  > "The moment leadership or an analyst logs in, the **Control Tower Dashboard** gives an immediate pulse of the network—active shipments, open exceptions, SLA risk, and live alerts streaming in over WebSockets.
  >
  > In **Analytics**, management can move from firefighting to continuous improvement: comparing carrier performance scorecards, spotting our top root causes for delays, and identifying corridor bottlenecks before they erode margins."

---

### 3. Live Tracking, Telemetry & Geofencing (5:00 – 8:00)

* **Action:** Open **`Shipments`** → click a sample active shipment → open **`Tracking Events`** → open **`Geofences`**.
* **Do:**
  - Show multi-modal shipment details, milestones, and cargo items.
  - Show **Live Map** and telemetry events (temperature, humidity, shock, velocity/ETA projections).
  - Open **`Geofences`** to show radial fences, polygon zones, corridor deviation detection, and stationary dwell monitoring.
* **Say:**
  > "TransitIQ continuously ingests tracking and IoT telemetry—including temperature for cold-chain freight, shock, and GPS coordinates.
  >
  > Rather than relying on manual check-calls, our **Geofencing & Dwell engine** automatically monitors radial hubs, polygon zones, and planned corridors. If a vehicle deviates from its route or dwells too long at a stop, the system flags it immediately and recalculates downstream milestone ETAs."

---

### 4. Exception Triage, War Room & AI Diagnostics (8:00 – 12:00)

* **Action:** Open **`Exceptions`** → open a critical exception in **`Investigation`** → briefly show **`War Room`**.
* **Do:**
  - Filter by severity or status (`OPEN`, `ESCALATED`).
  - Point out the **SLA Countdown Timer** and automated severity classification (`DELAY`, `BREAKDOWN`, `TEMPERATURE`).
  - Show the **Financial Impact Assessment** (multi-currency SLA penalty calculation & regional exchange rates).
  - Show the **AI Diagnostics** output (root-cause summary and drafted customer advisory powered by local Ollama / Gemma 2 2B, with deterministic fallback so there is zero external dependency downtime).
  - Open **`War Room`** to show collaborative triage for high-severity incidents.
* **Say:**
  > "When an anomaly is detected, TransitIQ automatically creates and classifies the exception, assigns a severity score, and starts the **SLA countdown timer**.
  >
  > Inside **Investigation**, two capabilities save our team hours per incident:
  > 1. **Automated Financial Impact**: It calculates exact SLA penalty exposure using regional, multi-currency exchange rates.
  > 2. **AI Root-Cause Diagnostics & Advisory Drafting**: Using our self-hosted Ollama AI model—with deterministic fallbacks—it diagnoses the likely root cause and drafts a clear customer advisory in seconds. Because it runs locally, sensitive logistics data never leaves our infrastructure."

---

### 5. Recovery Workflow & Carrier Collaboration (12:00 – 15:00)

* **Action:** Open **`Recovery`** → show recovery options (`RE_ROUTE`, `ALTERNATE_CARRIER`, `EXPEDITE`). Then **switch user / open Carrier session** to show **`Carrier Workspace`**.
* **Do:**
  - Show how an analyst proposes a recovery plan and assigns actions (carrier, warehouse, customer service).
  - Log in as **Carrier Representative** (`carrier@controltower.corp`) to demonstrate **data isolation**: the carrier only sees *their own* shipments, fleet, exceptions, and claims.
  - Mention the dedicated **`Warehouse`** and **`Customer Portal`** views for end-to-end stakeholder alignment.
* **Say:**
  > "Detection is only half the story—resolution is where money is saved. In **Recovery**, analysts evaluate structured recovery strategies like re-routing, expediting, or assigning an alternate carrier, and dispatch tasks directly to the responsible teams.
  >
  > Notice what happens when I switch to the **Carrier** role: **strict tenant and carrier isolation**. Carriers only see their own shipments, vehicles, exceptions, and claims—never competitor data. The same applies to our **Warehouse Supervisor**, **Customer Service**, and **Customer Portal** views."

---

### 6. Delivery (e-POD) & Carrier Claims Settlement (15:00 – 18:00)

* **Action:** Switch back to **Admin / Analyst**. Open **`Delivery`** → open **`Claims`**.
* **Do:**
  - Show Electronic Proof of Delivery (**e-POD**): digital signature capture, 6-digit salted OTP verification, doorstep photo metadata, and failed-attempt auto-escalation.
  - Open **`Claims`**: show sequential claim numbering (`CLM-YYYY-XXXX`), auto-derivation from financial impact, dispute negotiation flow, and manager settlement/rejection authorization.
* **Say:**
  > "At the final mile, **Delivery Management** secures handover with electronic proof of delivery—signature capture, salted OTP verification, and photo metadata—while auto-escalating failed attempts.
  >
  > When an SLA breach occurs, **Carrier Claims** links directly back to the financial impact assessment. Claims are auto-numbered, tracked through carrier disputes, and formally settled or rejected by authorized managers—closing the loop from incident to financial recovery."

---

### 7. Security, Cryptographic Audit & Enterprise Settings (18:00 – 21:00)

* **Action:** Open **`Audit Logs`** → **`Users`** → **`Settings`** (briefly flip through `AI Governance`, `Database Config`, `Integrations Studio`, `Operational Rules`).
* **Do:**
  - In **`Audit Logs`**, highlight the **SHA-256 hash-chained audit trail** and tamper verification / SOC 2 CSV export.
  - In **`Users`**, point out the **6 RBAC roles** and strict permission boundaries.
  - In **`Settings`**, highlight **AI Governance**, **Integrations Studio** (Mendix, webhooks, email gateway), **Database Config**, and the **SLA RAG Builder** (upload and extract SLA agreements).
* **Say:**
  > "For IT, Legal, and Compliance teams, TransitIQ is built to enterprise standards:
  > - Authentication uses **Argon2id password hashing**, **RS256 asymmetric JWTs**, CSRF protection, and rate limiting.
  > - Every critical action is recorded in a **SHA-256 hash-chained Audit Log**—making it cryptographically tamper-evident and exportable for SOC 2 reviews.
  > - Through **Settings & Governance**, administrators manage RBAC roles, local AI settings, Mendix/webhook integrations, notification gateways, and **SLA agreements**—all without touching code."

---

### 8. Closing & Key Takeaways (21:00 – 23:00)

* **Screen:** Return to **`Dashboard`**.
* **Say:**
  > "To summarize what we saw today—TransitIQ delivers:
  > 1. **Proactive Visibility:** Real-time telemetry, geofencing, and WebSocket alerts instead of reactive check-calls.
  > 2. **Faster, Smarter Resolution:** Local AI diagnostics, automated financial impact, and structured recovery workflows.
  > 3. **Tighter Financial & SLA Control:** End-to-end e-POD, automated claims, and multi-currency SLA tracking.
  > 4. **Enterprise Security & Readiness:** Strict 6-role RBAC isolation, tamper-evident audit trails, Dockerized deployment, and **231 automated tests passing**.
  >
  > Next steps: I'd love to discuss pilot corridors, Mendix/carrier feed onboarding, and any specific KPIs leadership would like prioritized on the executive dashboard. Let's open the floor for questions."

---

## Quick Q&A Cheat Sheet (For Presenter)

| Likely Management Question | Concise Answer |
| :--- | :--- |
| **"Does our data go to OpenAI or external clouds?"** | No. AI diagnostics run locally via **Ollama (Gemma 2 2B)** with deterministic local fallbacks if the LLM is unavailable. |
| **"How do we prevent carriers from seeing each other's data?"** | Server-side object authorization (`assert_shipment_access`, `assert_claim_access`, `assert_resource_access`) plus PostgreSQL row-level isolation strictly scopes every carrier to their own records. |
| **"Can this integrate with our existing ERP / Mendix systems?"** | Yes. It has a dedicated **Mendix REST client** with circuit breaker and retry backoff, plus webhook ingestion and an **Integrations Studio** in Settings. |
| **"What about audit and compliance?"** | All critical events are written to a **SHA-256 hash-chained audit trail** with a tamper-verification endpoint and CSV export aligned with SOC 2 standards. |
| **"Is it ready for deployment?"** | Yes. The full stack (FastAPI API, PostgreSQL, Ollama) is containerized with **Docker Compose**, backed by Alembic migrations and **231 passing automated tests**. |
