import React, { useState, useEffect } from 'react';
import { Database, ShieldCheck, Eye, EyeOff, RefreshCw, Check, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

export default function DatabaseConfigTab() {
  const { showToast } = useToast();
  const [dbConfig, setDbConfig] = useState({
    db_type: 'postgresql',
    host: '',
    port: 5432,
    database: '',
    schema_name: 'public',
    username: '',
    password: '',
    password_configured: false,
    pool_size: 10,
    max_overflow: 20,
    pool_timeout: 30,
    ssl_mode: 'prefer',
    migrate_data: true,
    source: 'env',
    connected: false,
  });
  const [loadingDbConfig, setLoadingDbConfig] = useState(false);
  const [testingDbConfig, setTestingDbConfig] = useState(false);
  const [savingDbConfig, setSavingDbConfig] = useState(false);
  const [showDbPassword, setShowDbPassword] = useState(false);
  const [dbTestResult, setDbTestResult] = useState(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingDbConfig(true);
      try {
        const res = await api.getDatabaseConfig();
        if (active && res.ok && res.data?.data) {
          const d = res.data.data;
          setDbConfig({
            db_type: d.db_type || 'postgresql',
            host: d.host || '',
            port: d.port || 5432,
            database: d.database || '',
            schema_name: d.schema_name || 'public',
            username: d.username || '',
            password: '',
            password_configured: !!d.password_configured,
            pool_size: d.pool_size ?? 10,
            max_overflow: d.max_overflow ?? 20,
            pool_timeout: d.pool_timeout ?? 30,
            ssl_mode: d.ssl_mode || 'prefer',
            migrate_data: true,
            source: d.source || 'env',
            connected: !!d.connected,
          });
        }
      } catch (e) {
        console.warn('Could not load database configuration:', e);
      } finally {
        if (active) setLoadingDbConfig(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const buildDbPayload = () => ({
    db_type: dbConfig.db_type || 'postgresql',
    host: dbConfig.db_type === 'sqlite' ? '' : dbConfig.host.trim(),
    port: parseInt(dbConfig.port, 10) || (dbConfig.db_type === 'mysql' ? 3306 : 5432),
    database: dbConfig.database.trim(),
    schema_name: dbConfig.schema_name.trim() || 'public',
    username: dbConfig.db_type === 'sqlite' ? '' : dbConfig.username.trim(),
    password: dbConfig.password ? dbConfig.password : null,
    pool_size: parseInt(dbConfig.pool_size, 10) || 10,
    max_overflow: parseInt(dbConfig.max_overflow, 10) ?? 20,
    pool_timeout: parseInt(dbConfig.pool_timeout, 10) || 30,
    ssl_mode: dbConfig.ssl_mode || 'prefer',
    migrate_data: !!dbConfig.migrate_data,
  });

  const handleTestDatabaseConfig = async () => {
    setTestingDbConfig(true);
    setDbTestResult(null);
    try {
      const res = await api.testDatabaseConfig(buildDbPayload());
      if (res.ok && res.data?.data) {
        setDbTestResult(res.data.data);
        showToast(res.data.data.message, res.data.data.success ? 'success' : 'error');
      } else {
        const msg = res.data?.error?.message || res.data?.detail || 'Database connection test failed.';
        setDbTestResult({ success: false, latency_ms: 0, message: msg });
        showToast(msg, 'error');
      }
    } catch {
      setDbTestResult({ success: false, latency_ms: 0, message: 'Network error testing database connection.' });
      showToast('Network error testing database connection.', 'error');
    } finally {
      setTestingDbConfig(false);
    }
  };

  const handleSaveDatabaseConfig = async (e) => {
    e.preventDefault();
    setSavingDbConfig(true);
    setDbTestResult(null);
    try {
      const res = await api.updateDatabaseConfig(buildDbPayload());
      if (res.ok && res.data?.data) {
        const d = res.data.data;
        setDbConfig((prev) => ({
          ...prev,
          db_type: d.db_type || prev.db_type,
          host: d.host,
          port: d.port,
          database: d.database,
          schema_name: d.schema_name,
          username: d.username,
          password: '',
          password_configured: !!d.password_configured,
          pool_size: d.pool_size,
          max_overflow: d.max_overflow,
          pool_timeout: d.pool_timeout,
          ssl_mode: d.ssl_mode,
          source: d.source,
          connected: !!d.connected,
        }));
        setDbTestResult({ success: true, latency_ms: 0, message: res.data.message || 'Encrypted configuration saved and applied.' });
        showToast(res.data.message || 'Database configuration encrypted and applied.', 'success');
      } else {
        const msg = res.data?.error?.message || res.data?.detail || 'Failed to save database configuration.';
        setDbTestResult({ success: false, latency_ms: 0, message: msg });
        showToast(msg, 'error');
      }
    } catch {
      setDbTestResult({ success: false, latency_ms: 0, message: 'Network error saving database configuration.' });
      showToast('Network error saving database configuration.', 'error');
    } finally {
      setSavingDbConfig(false);
    }
  };

  return (
    <form onSubmit={handleSaveDatabaseConfig} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="panel" style={{ background: '#FFFFFF', padding: '20px 24px', borderRadius: 14, border: '1px solid #E2E8F0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Database size={16} color="#0F172A" />
              <span>PostgreSQL Database Connection &amp; Pool Settings</span>
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
              Configure PostgreSQL credentials securely from the System Admin console. Passwords are never returned to the browser and are encrypted at rest using Fernet (AES + HMAC).
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '4px 12px',
                borderRadius: 9999,
                background: dbConfig.connected ? '#ECFDF5' : '#FEF2F2',
                color: dbConfig.connected ? '#15803D' : '#B91C1C',
                border: `1px solid ${dbConfig.connected ? '#BBF7D0' : '#FECACA'}`,
              }}
            >
              {dbConfig.connected ? '● Connected' : '○ Disconnected'}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '4px 12px',
                borderRadius: 9999,
                background: dbConfig.source === 'encrypted_store' ? '#EEF2FF' : '#F8FAFC',
                color: '#0F172A',
                border: '1px solid #CBD5E1',
              }}
            >
              {dbConfig.source === 'encrypted_store' ? 'Encrypted Store' : '.env Bootstrap'}
            </span>
          </div>
        </div>

        {loadingDbConfig ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: '#64748B', fontSize: 12.5 }}>
            Loading encrypted database configuration...
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: dbConfig.db_type === 'sqlite' ? '1fr 2fr' : '1.2fr 1.8fr 0.8fr 1.4fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Database Engine *
                </label>
                <select
                  value={dbConfig.db_type}
                  onChange={(e) => {
                    const nextType = e.target.value;
                    setDbConfig((prev) => ({
                      ...prev,
                      db_type: nextType,
                      port: nextType === 'mysql' ? 3306 : 5432,
                      database: nextType === 'sqlite' && (!prev.database || !prev.database.endsWith('.db')) ? 'data/control_tower.db' : prev.database,
                    }));
                  }}
                  style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                >
                  <option value="postgresql">PostgreSQL (asyncpg)</option>
                  <option value="sqlite">SQLite (aiosqlite)</option>
                  <option value="mysql">MySQL / MariaDB (aiomysql)</option>
                </select>
              </div>

              {dbConfig.db_type === 'sqlite' ? (
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    SQLite Database File Path *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. data/control_tower.db"
                    value={dbConfig.database}
                    onChange={(e) => setDbConfig({ ...dbConfig, database: e.target.value })}
                    style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      Database Host *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. localhost or db.internal"
                      value={dbConfig.host}
                      onChange={(e) => setDbConfig({ ...dbConfig, host: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      Port *
                    </label>
                    <input
                      placeholder="e.g. 5432"
                      type="number"
                      required
                      min="1"
                      max="65535"
                      value={dbConfig.port}
                      onChange={(e) => setDbConfig({ ...dbConfig, port: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      Database Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="shipment_control_tower"
                      value={dbConfig.database}
                      onChange={(e) => setDbConfig({ ...dbConfig, database: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      Schema
                    </label>
                    <input
                      type="text"
                      placeholder="public"
                      disabled={dbConfig.db_type !== 'postgresql'}
                      value={dbConfig.schema_name}
                      onChange={(e) => setDbConfig({ ...dbConfig, schema_name: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>
                </>
              )}
            </div>

            {dbConfig.db_type !== 'sqlite' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginTop: 14 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      Database Username *
                    </label>
                    <input
                      placeholder="e.g. postgres"
                      type="text"
                      required
                      autoComplete="off"
                      value={dbConfig.username}
                      onChange={(e) => setDbConfig({ ...dbConfig, username: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      Database Password {dbConfig.password_configured ? '(Configured)' : '*'}
                    </label>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <input
                        type={showDbPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder={dbConfig.password_configured ? '•••••••• (leave blank to keep current)' : 'Enter database password'}
                        value={dbConfig.password}
                        onChange={(e) => setDbConfig({ ...dbConfig, password: e.target.value })}
                        style={{ width: '100%', height: 38, padding: '0 38px 0 12px', fontSize: 12.5 }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowDbPassword((v) => !v)}
                        title={showDbPassword ? 'Hide password' : 'Show password'}
                        style={{
                          position: 'absolute',
                          right: 8,
                          background: 'transparent',
                          border: 'none',
                          color: '#64748B',
                          cursor: 'pointer',
                          padding: 4,
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        {showDbPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      TLS / SSL Mode
                    </label>
                    <select
                      value={dbConfig.ssl_mode}
                      onChange={(e) => setDbConfig({ ...dbConfig, ssl_mode: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    >
                      <option value="disable">disable (Local Dev Only)</option>
                      <option value="prefer">prefer (Opportunistic TLS)</option>
                      <option value="require">require (Encrypted TLS)</option>
                      <option value="verify-ca">verify-ca (Verify Certificate Authority)</option>
                      <option value="verify-full">verify-full (Strict Host + CA)</option>
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginTop: 14 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Pool Size</label>
                    <input
                      placeholder="e.g. 10"
                      type="number"
                      min="1"
                      max="100"
                      value={dbConfig.pool_size}
                      onChange={(e) => setDbConfig({ ...dbConfig, pool_size: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Max Overflow</label>
                    <input
                      placeholder="e.g. 20"
                      type="number"
                      min="0"
                      max="200"
                      value={dbConfig.max_overflow}
                      onChange={(e) => setDbConfig({ ...dbConfig, max_overflow: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Pool Timeout (Seconds)</label>
                    <input
                      placeholder="e.g. 30"
                      type="number"
                      min="5"
                      max="120"
                      value={dbConfig.pool_timeout}
                      onChange={(e) => setDbConfig({ ...dbConfig, pool_timeout: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                    />
                  </div>
                </div>
              </>
            )}

            <label
              style={{
                marginTop: 14,
                padding: '10px 14px',
                borderRadius: 12,
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={!!dbConfig.migrate_data}
                onChange={(e) => setDbConfig({ ...dbConfig, migrate_data: e.target.checked })}
              />
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>
                  Automatically initialize schema &amp; migrate existing data when switching databases
                </div>
                <div style={{ fontSize: 11, color: '#64748B' }}>
                  Creates all application tables in the target database and copies existing records in foreign-key topological order before switching.
                </div>
              </div>
            </label>

            {dbTestResult && (
              <div
                style={{
                  marginTop: 14,
                  padding: '10px 14px',
                  borderRadius: 12,
                  background: dbTestResult.success ? '#ECFDF5' : '#FEF2F2',
                  border: `1px solid ${dbTestResult.success ? '#6EE7B7' : '#FCA5A5'}`,
                  color: dbTestResult.success ? '#065F46' : '#B91C1C',
                  fontSize: 12,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                {dbTestResult.success ? <Check size={15} /> : <X size={15} />}
                <span>{dbTestResult.message}</span>
              </div>
            )}

            <div
              style={{
                marginTop: 16,
                padding: '12px 14px',
                borderRadius: 12,
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
                fontSize: 11.5,
                color: '#475569',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <ShieldCheck size={16} color="#0F172A" />
              <span>
                <strong>Zero-Exposure Security:</strong> Saved configurations are verified live before committing, encrypted with Fernet (AES + HMAC-SHA256) in <code>keys/db_config.enc</code>, hot-reloaded into the SQLAlchemy pool, and audited without logging credentials.
              </span>
            </div>

            <div style={{ marginTop: 18, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={handleTestDatabaseConfig}
                disabled={testingDbConfig || savingDbConfig}
                className="btn-secondary"
                style={{ padding: '9px 18px', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, cursor: testingDbConfig ? 'not-allowed' : 'pointer' }}
              >
                <RefreshCw size={14} className={testingDbConfig ? 'animate-spin' : ''} />
                <span>{testingDbConfig ? 'Testing Handshake...' : 'Test Connection'}</span>
              </button>

              <button
                type="submit"
                disabled={savingDbConfig || testingDbConfig}
                className="btn-primary"
                style={{ padding: '9px 20px', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6, cursor: savingDbConfig ? 'not-allowed' : 'pointer' }}
              >
                <ShieldCheck size={14} />
                <span>{savingDbConfig ? 'Encrypting & Applying...' : 'Save & Apply Configuration'}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </form>
  );
}
