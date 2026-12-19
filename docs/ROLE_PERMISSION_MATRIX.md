# TransitIQ Role–Resource–Action Permission Matrix

Authoritative active roles discovered in PostgreSQL (`roles` table) and `app/core/permissions.py`:
- **System Administrator** (full administrative access, except Carrier-only operational resolution confirmation before verification)
- **Control Tower Analyst** (global operational monitoring, exception analysis, recovery proposals, claim settlement/rejection, SLA approval)
- **Carrier** (isolated to own carrier code/name via `assert_shipment_access`, `assert_claim_access`, `assert_resource_access`, SLA filtering)
- **Warehouse Supervisor** (warehouse preparation, loading readiness, quality clearance)
- **Customer Service** (customer communication, coordination, ETA notifications)
- **Customer** (isolated to own associated shipments and portal visibility)

| Resource / Domain | System Administrator | Control Tower Analyst | Carrier | Warehouse Supervisor | Customer Service | Customer |
|---|---|---|---|---|---|---|
| **Shipments** (`read`, `create`, `assign`, `close`) | Full (`assert` global) | Read, Create, Assign, Close | Read/Accept/Reject/Start/Arrive **own** only | Read / Warehouse Prep | Read | Read **own** only |
| **Exceptions** (`read`, `create`, `ack`, `resolve`, `reopen`, `close`) | Read, Create, Ack, Reopen, Close | Read, Create, Ack, Recommend, Verify, Close (cannot bypass Carrier resolution) | Read, Accept/Reject/Alt Solution, **Resolve**, Reopen **own** only | Quality Clearance | Comment / Customer Coord | Read **own** shipment summary |
| **Recovery Plans & Actions** | Full | Propose, Assign Actions, Verify | Accept/Reject/Counter/Execute **own** only | Confirm Warehouse Actions | Confirm Customer Actions | — |
| **Fleet Resources (Vehicles/Drivers)** | Full | Read / Assign | Read/Manage **own** carrier fleet only | Read | — | — |
| **Claims** | Full | List, Summary, Export, Settle, Reject | Read & Dispute **own** carrier claims only | — | — | — |
| **SLA Agreements & RAG** | Full + Approve | List, Upload, Extract, Approve/Update/Delete | Read **own** + global SLA rules only | — | — | — |
| **Notifications & Email Gateway** | Full + Gateway Config, Broadcast, Dead-Letter Replay | Own Feed + Preferences | Own Feed + Preferences | Own Feed + Preferences | Own Feed + Preferences | Own Feed + Preferences |
| **Audit Logs & System Settings** | Full (DB Config, Users, Roles, AI/Email Config) | Read Analytics / Reports | — | — | — | — |
