import asyncio
import json
import uuid
from app.database.connection import async_engine
from sqlalchemy import text

async def init_email_tables():
    async with async_engine.begin() as conn:
        print("1. Creating email_configurations table...")
        await conn.execute(text("""
            CREATE TABLE IF NOT EXISTS email_configurations (
                id UUID PRIMARY KEY,
                is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
                smtp_host VARCHAR(255) NOT NULL DEFAULT 'smtp.sendgrid.net',
                smtp_port INTEGER NOT NULL DEFAULT 587,
                security_protocol VARCHAR(20) NOT NULL DEFAULT 'STARTTLS',
                smtp_username VARCHAR(255),
                smtp_password VARCHAR(255),
                sender_name VARCHAR(255) NOT NULL DEFAULT 'BRIDGES Control Tower Alert',
                sender_email VARCHAR(255) NOT NULL DEFAULT 'alerts@controltower.corp',
                reply_to_email VARCHAR(255),
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
            );
        """))

        # Seed default config if empty
        res = await conn.execute(text("SELECT count(*) FROM email_configurations;"))
        if res.scalar() == 0:
            config_id = str(uuid.uuid4())
            await conn.execute(text("""
                INSERT INTO email_configurations (
                    id, is_enabled, smtp_host, smtp_port, security_protocol,
                    smtp_username, smtp_password, sender_name, sender_email, reply_to_email
                ) VALUES (
                    :id, FALSE, 'smtp.sendgrid.net', 587, 'STARTTLS',
                    'apikey', '', 'BRIDGES Control Tower Alert', 'alerts@controltower.corp', 'support@controltower.corp'
                );
            """), {"id": config_id})
            print("Seeded initial email_configurations record.")

        print("2. Creating action_email_rules table...")
        await conn.execute(text("""
            CREATE TABLE IF NOT EXISTS action_email_rules (
                id UUID PRIMARY KEY,
                action_event VARCHAR(80) UNIQUE NOT NULL,
                event_label VARCHAR(150) NOT NULL,
                description TEXT NOT NULL,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                recipient_roles JSONB NOT NULL DEFAULT '[]',
                custom_emails JSONB NOT NULL DEFAULT '[]',
                subject_template VARCHAR(255) NOT NULL,
                body_template TEXT NOT NULL,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
            );
        """))

        rules = [
            (
                "EXCEPTION_CRITICAL",
                "Critical Exception Disruption Advisory",
                "Triggered immediately when a CRITICAL severity exception (such as cold-chain thermal failure or collision) is detected.",
                True,
                json.dumps(["Carrier", "Dispatcher / Planner", "Operations Manager"]),
                json.dumps(["coldchain-desk@controltower.corp"]),
                "🚨 [CRITICAL ALERT] {exceptionTitle} on Shipment {shipmentId}",
                "A critical deviation has occurred on consignment {shipmentId} operated by {carrierName}. Estimated impact: {financialImpact}. Required action: Review forensic telemetry and initiate emergency relief protocols."
            ),
            (
                "EXCEPTION_HIGH",
                "High Severity Operational Disruption",
                "Triggered when a HIGH severity exception (mechanical breakdown, customs hold, delay > 2 hrs) occurs.",
                True,
                json.dumps(["Carrier", "Dispatcher / Planner"]),
                json.dumps([]),
                "⚠️ [HIGH URGENCY] {exceptionTitle} - Action Required for {shipmentId}",
                "Disruption detected on shipment {shipmentId}. Assigned carrier: {carrierName}. Please review the diversion corridor and update estimated time of arrival."
            ),
            (
                "SLA_BREACH",
                "SLA Breach Threshold Activated",
                "Dispatched when grace period expires and financial delay penalties begin accumulating.",
                True,
                json.dumps(["Operations Manager", "Dispatcher / Planner"]),
                json.dumps(["compliance@controltower.corp"]),
                "⏱️ [SLA BREACH] Grace Period Expired for {shipmentId} ({carrierName})",
                "Consignment {shipmentId} has breached the agreed delivery SLA window. Liquidated damages are actively accruing at contractual hourly rate."
            ),
            (
                "CARRIER_CLAIM",
                "Carrier SLA Damage Claim Generated",
                "Dispatched when a formal liquidated damages claim calculation is committed against carrier contract.",
                True,
                json.dumps(["Carrier", "Operations Manager"]),
                json.dumps(["claims-legal@controltower.corp"]),
                "📋 [SLA CLAIM NOTICE] Claim {claimId} filed for Shipment {shipmentId}",
                "Formal SLA breach claim {claimId} has been generated for consignment {shipmentId}. Total calculated claim liability: {financialImpact}. Full forensic root-cause dossier attached."
            ),
            (
                "RECOVERY_TENDER",
                "Emergency Recovery Tender Awarded",
                "Fired when a secondary carrier spot relief tender or vehicle swap is approved.",
                True,
                json.dumps(["Carrier", "Dispatcher / Planner"]),
                json.dumps([]),
                "🚚 [EXPEDITE TENDER] Recovery Tender Awarded for {shipmentId}",
                "Emergency recovery tender has been committed for load {shipmentId}. Secondary carrier dispatch units instructed to rendezvous at designated corridor transfer checkpoint."
            ),
            (
                "APPROVAL_GATE",
                "Human Approval Gate Escalation",
                "Sent to duty supervisors when AI or autonomous diagnostics reach a mandatory human review checkpoint.",
                True,
                json.dumps(["Operations Manager", "Dispatcher / Planner"]),
                json.dumps(["duty-supervisor@controltower.corp"]),
                "🛡️ [APPROVAL REQUIRED] Gate Authorization Pending for {shipmentId}",
                "Autonomous system proposed an operational action ({gateName}) exceeding automated threshold. Manual review and digital sign-off required in AI & Approvals workspace."
            ),
            (
                "POD_CONFIRMATION",
                "Proof of Delivery & Exception Resolution",
                "Dispatched when an exception is successfully resolved and destination e-POD is logged.",
                True,
                json.dumps(["Customer Service", "Operations Manager"]),
                json.dumps([]),
                "✅ [RESOLVED] Consignment {shipmentId} Cleared & e-POD Confirmed",
                "Shipment {shipmentId} exception has been marked RESOLVED. Receiving signature verified and committed to cryptographically chained audit ledger."
            ),
            (
                "USER_INVITED",
                "Operator Profile & Access Invitation",
                "Dispatched when a System Administrator provisions a new user profile.",
                True,
                json.dumps([]),
                json.dumps([]),
                "🔑 [ACCESS INVITATION] Welcome to BRIDGES Control Tower Workspace",
                "An enterprise operator account has been created for you with role {roleName}. Please sign in with your corporate credentials to access the workspace."
            ),
        ]

        for action_event, label, desc, active, roles_json, cc_json, subj, body in rules:
            await conn.execute(text("""
                INSERT INTO action_email_rules (
                    id, action_event, event_label, description, is_active,
                    recipient_roles, custom_emails, subject_template, body_template
                ) VALUES (
                    :id, :action_event, :event_label, :description, :is_active,
                    CAST(:recipient_roles AS JSONB), CAST(:custom_emails AS JSONB), :subject_template, :body_template
                ) ON CONFLICT (action_event) DO UPDATE SET
                    event_label = EXCLUDED.event_label,
                    description = EXCLUDED.description,
                    subject_template = EXCLUDED.subject_template,
                    body_template = EXCLUDED.body_template;
            """), {
                "id": str(uuid.uuid4()),
                "action_event": action_event,
                "event_label": label,
                "description": desc,
                "is_active": active,
                "recipient_roles": roles_json,
                "custom_emails": cc_json,
                "subject_template": subj,
                "body_template": body
            })
        print(f"Seeded/updated {len(rules)} action email rules.")

if __name__ == "__main__":
    asyncio.run(init_email_tables())
