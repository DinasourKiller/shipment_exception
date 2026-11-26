-- PostgreSQL Row-Level Security (RLS) & Least-Privilege Role Template
-- Apply in production with a dedicated non-superuser application role (control_tower_app).
-- Application requests set session-local context via:
--   SET LOCAL app.current_role = '<role>';
--   SET LOCAL app.current_carrier_code = '<carrier_code>';

-- 1. Least-privilege application role (never use postgres superuser in production)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'control_tower_app') THEN
        CREATE ROLE control_tower_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
    END IF;
END $$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO control_tower_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO control_tower_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO control_tower_app;

-- 2. Enable RLS on tenant/carrier-scoped operational tables
ALTER TABLE shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE carrier_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_resources ENABLE ROW LEVEL SECURITY;

-- 3. Carrier & Global Operator RLS Policies
DROP POLICY IF EXISTS shipments_carrier_isolation ON shipments;
CREATE POLICY shipments_carrier_isolation ON shipments
    USING (
        current_setting('app.current_role', true) IN ('System Administrator', 'Control Tower Analyst', 'Warehouse Supervisor', 'Customer Service')
        OR carrier_code = current_setting('app.current_carrier_code', true)
    );

DROP POLICY IF EXISTS claims_carrier_isolation ON carrier_claims;
CREATE POLICY claims_carrier_isolation ON carrier_claims
    USING (
        current_setting('app.current_role', true) IN ('System Administrator', 'Control Tower Analyst', 'Compliance Auditor')
        OR carrier_code = current_setting('app.current_carrier_code', true)
    );
