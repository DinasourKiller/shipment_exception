# TransitIQ — UI Functional Test Report

## 1. Execution Status & Environmental Blocker
- **Live Browser Interaction (Chrome DevTools):** **BLOCKED** — `chrome_devtools` MCP tools were unavailable in the `browser` subagent's toolset during this session.
- **Verified Automated & Static Checks:**
  - `GET http://127.0.0.1:8000/app` -> **200 OK** (serves built React bundle `frontend/dist/index.html`).
  - `tests/e2e/test_react_app.py` and `tests/e2e/test_frontend_assets.py` -> **PASS**.
  - `npm run lint` (`oxlint` on 104 files) -> **0 errors** (2,388 warnings, mostly from scanning minified `dist/` assets).

## 2. Frontend Code & Integration Audit Findings (Confirmed Defects)
| Defect ID | File | Severity | Finding |
|---|---|---|---|
| **DEF-008** | `frontend/src/App.jsx`, `NotificationCentreView.jsx`, `DispatcherPlanningView.jsx` | **MEDIUM** | Broken Analyst routing: `analyst_recoveries` and `analyst_history` are in `switch (currentView)` but missing from `getAllowedViewsForRole()` for Control Tower Analyst; `NotificationCentreView` routes Analysts to Admin-only keys (`exceptions`, `recovery`, `shipments`), triggering silent redirects/403. |
| **DEF-009** | `frontend/src/pages/DeliveryView.jsx` | **HIGH** | e-POD submission ignores `api.confirmDeliveryPOD()` response, uses hardcoded Unsplash `photo_url`, random `sig_sha256_...` hash, and `"Download Certificate (PDF)"` button only shows a toast without downloading a file. |
| **DEF-010** | `frontend/src/pages/ClaimsView.jsx`, `DispatcherPlanningView.jsx` | **MEDIUM** | `ClaimsView` renders hardcoded static SLA rule cards instead of `/sla-rules` and shows success toasts even when `!res.ok`; `DispatcherPlanningView` shows success toast on `!res.ok` in `handleIssueTender`. |
| **DEF-011** | `frontend/src/pages/TrackingEventsView.jsx`, `services/api.js` | **MEDIUM** | `TrackingEventsView` passes an object as `simulationType` to `api.simulateWebhook()`, serializing `?simulation_type=[object+Object]`; `api.js` also defines `POST /geofences/circle` and `/geofences/polygon` which do not exist on the backend. |
| **DEF-012** | `frontend/src/pages/WarehouseView.jsx`, `WarRoomView.jsx`, `ResourcesView.jsx` | **MEDIUM** | Local-only / non-persisted state: `WarehouseView` synthesizes docks from `shipments.slice(0,8)` and mutates dock reschedules only in React state; `WarRoomView` chat messages are local-only; `ResourcesView` stores compliance docs in `localStorage` instead of `/api/v1/documents`. |
