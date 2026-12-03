import React, { useState, useEffect } from 'react';
import { ShieldCheck, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

export default function AiGovernanceTab() {
  const { showToast } = useToast();
  const [aiConfig, setAiConfig] = useState({
    modelEngine: 'Local Gemma-2 Neural Diagnostic Engine (Ollama 8B FP16)',
    ollama_base_url: 'http://localhost:11434',
    ollama_model: 'gemma2:latest',
    timeout_seconds: 30,
    optimizationStrategy: 'Cold-Chain Integrity First (Biopharmaceutical Safe)',
    predictionHorizon: 4,
    confidenceThreshold: 0.85,
    autonomousReroute: false,
    humanApprovalGates: {
      carrier_swap: true,
      route_diversion_gt_50mi: true,
      delivery_window_reschedule: true,
      split_shipment: true,
      air_charter_dispatch: true,
    },
    api_key: '',
    api_key_configured: false,
    ollama_status: 'unknown',
    installed_models: [],
    source: 'env',
  });
  const [loadingAiConfig, setLoadingAiConfig] = useState(false);
  const [savingAiConfig, setSavingAiConfig] = useState(false);
  const [testingAiConfig, setTestingAiConfig] = useState(false);
  const [aiTestResult, setAiTestResult] = useState(null);
  const [showAiApiKey, setShowAiApiKey] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoadingAiConfig(true);
      try {
        const res = await api.getAiConfig();
        if (active && res.ok && res.data?.data) {
          const d = res.data.data;
          setAiConfig((prev) => ({
            ...prev,
            modelEngine: d.model_engine || prev.modelEngine,
            ollama_base_url: d.ollama_base_url || 'http://localhost:11434',
            ollama_model: d.ollama_model || 'gemma2:latest',
            timeout_seconds: d.timeout_seconds ?? 30,
            optimizationStrategy: d.optimization_strategy || prev.optimizationStrategy,
            confidenceThreshold: d.confidence_threshold ?? prev.confidenceThreshold,
            predictionHorizon: d.prediction_horizon_hours ?? prev.predictionHorizon,
            autonomousReroute: !!d.autonomous_reroute,
            humanApprovalGates: {
              ...prev.humanApprovalGates,
              ...(d.human_approval_gates || {}),
            },
            api_key: '',
            api_key_configured: !!d.api_key_configured,
            ollama_status: d.ollama_status || 'unknown',
            installed_models: Array.isArray(d.installed_models) ? d.installed_models : [],
            source: d.source || 'env',
          }));
        }
      } catch (e) {
        console.warn('Could not load AI configuration:', e);
      } finally {
        if (active) setLoadingAiConfig(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleTestAIConfig = async () => {
    setTestingAiConfig(true);
    setAiTestResult(null);
    try {
      const res = await api.testAiConfig({
        ollama_base_url: (aiConfig.ollama_base_url || '').trim(),
        ollama_model: (aiConfig.ollama_model || '').trim(),
        timeout_seconds: parseInt(aiConfig.timeout_seconds, 10) || 30,
      });
      if (res.ok && res.data?.data) {
        const r = res.data.data;
        setAiTestResult(r);
        setAiConfig((prev) => ({
          ...prev,
          ollama_status: r.status || prev.ollama_status,
          installed_models: Array.isArray(r.installed_models) ? r.installed_models : prev.installed_models,
        }));
        showToast(
          r.status === 'connected'
            ? `AI Engine connected (${r.model_configured}).`
            : r.reason || `AI Engine status: ${r.status}`,
          r.status === 'connected' ? 'success' : 'error'
        );
      } else {
        const msg = res.data?.error?.message || res.data?.detail || 'AI connection test failed.';
        setAiTestResult({ status: 'error', reason: msg });
        showToast(msg, 'error');
      }
    } catch {
      showToast('Network error while testing AI connection.', 'error');
    } finally {
      setTestingAiConfig(false);
    }
  };

  const handleSaveAIConfig = async (e) => {
    e.preventDefault();
    setSavingAiConfig(true);
    try {
      const payload = {
        model_engine: aiConfig.modelEngine,
        ollama_base_url: (aiConfig.ollama_base_url || '').trim(),
        ollama_model: (aiConfig.ollama_model || '').trim(),
        timeout_seconds: parseInt(aiConfig.timeout_seconds, 10) || 30,
        optimization_strategy: aiConfig.optimizationStrategy,
        confidence_threshold: Number(aiConfig.confidenceThreshold),
        prediction_horizon_hours: parseInt(aiConfig.predictionHorizon, 10) || 4,
        autonomous_reroute: !!aiConfig.autonomousReroute,
        human_approval_gates: aiConfig.humanApprovalGates,
      };
      if (aiConfig.api_key && aiConfig.api_key.trim()) {
        payload.api_key = aiConfig.api_key.trim();
      }
      const res = await api.updateAiConfig(payload);
      if (res.ok && res.data?.data) {
        const d = res.data.data;
        setAiConfig((prev) => ({
          ...prev,
          api_key: '',
          api_key_configured: !!d.api_key_configured,
          ollama_status: d.ollama_status || prev.ollama_status,
          source: d.source || 'encrypted_store',
        }));
        showToast('AI diagnostics and approval gates encrypted and saved.', 'success');
      } else {
        const msg = res.data?.error?.message || res.data?.detail || 'Failed to save AI configuration.';
        showToast(msg, 'error');
      }
    } catch {
      showToast('Network error while saving AI configuration.', 'error');
    } finally {
      setSavingAiConfig(false);
    }
  };

  return (
    <form onSubmit={handleSaveAIConfig} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="panel" style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: '0 0 4px 0', fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
              Predictive Diagnostics &amp; Local Gemma-2 Engine Directives
            </h3>
            <p style={{ margin: 0, fontSize: 12, color: '#64748B' }}>
              Configure autonomous root cause telemetry correlation, runtime endpoint security, and mandatory human supervisor review gates.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: aiConfig.ollama_status === 'connected' ? '#DCFCE7' : '#F1F5F9', color: aiConfig.ollama_status === 'connected' ? '#166534' : '#475569' }}>
              Engine: {aiConfig.ollama_status === 'connected' ? 'Connected' : aiConfig.ollama_status}
            </span>
            <span style={{ padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: '#EFF6FF', color: '#1D4ED8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <ShieldCheck size={12} />
              {aiConfig.source === 'encrypted_store' ? 'Encrypted Store' : 'Env Bootstrap'}
            </span>
          </div>
        </div>

        {loadingAiConfig && (
          <div style={{ marginBottom: 12, fontSize: 12, color: '#64748B' }}>Loading encrypted AI configuration...</div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Ollama Runtime Endpoint URL (SSRF-Protected)
            </label>
            <input
              type="url"
              required
              value={aiConfig.ollama_base_url}
              onChange={(e) => setAiConfig({ ...aiConfig, ollama_base_url: e.target.value })}
              placeholder="http://localhost:11434"
              style={{ width: '100%', padding: '9px 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
              Model Tag &amp; Inference Timeout (Seconds)
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 8 }}>
              <input
                type="text"
                required
                value={aiConfig.ollama_model}
                onChange={(e) => setAiConfig({ ...aiConfig, ollama_model: e.target.value })}
                placeholder="gemma2:latest"
                style={{ width: '100%', padding: '9px 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
              <input
                type="number"
                min="5"
                max="300"
                value={aiConfig.timeout_seconds}
                onChange={(e) => setAiConfig({ ...aiConfig, timeout_seconds: parseInt(e.target.value, 10) || 30 })}
                style={{ width: '100%', padding: '9px 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <label style={{ fontSize: 11.5, fontWeight: 700, color: '#334155' }}>
              Optional Provider API Key (Write-Only, AES/Fernet Encrypted at Rest)
            </label>
            {aiConfig.api_key_configured && (
              <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', padding: '2px 8px', borderRadius: 999 }}>
                Key Configured (Leave blank to keep existing)
              </span>
            )}
          </div>
          <div style={{ position: 'relative' }}>
            <input
              type={showAiApiKey ? 'text' : 'password'}
              autoComplete="new-password"
              value={aiConfig.api_key}
              onChange={(e) => setAiConfig({ ...aiConfig, api_key: e.target.value })}
              placeholder={aiConfig.api_key_configured ? '•••••••••••••••• (saved securely)' : 'Enter optional bearer/API key'}
              style={{ width: '100%', padding: '9px 38px 9px 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
            />
            <button
              type="button"
              onClick={() => setShowAiApiKey((s) => !s)}
              aria-label={showAiApiKey ? 'Hide API key' : 'Show API key'}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', cursor: 'pointer', color: '#64748B', padding: 4 }}
            >
              {showAiApiKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        {aiTestResult && (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 14px',
              borderRadius: 8,
              border: `1px solid ${aiTestResult.status === 'connected' ? '#BBF7D0' : '#FECACA'}`,
              background: aiTestResult.status === 'connected' ? '#F0FDF4' : '#FEF2F2',
              color: aiTestResult.status === 'connected' ? '#166534' : '#991B1B',
              fontSize: 12,
            }}
          >
            <strong>Connection Test:</strong> {aiTestResult.status}
            {aiTestResult.model_configured ? ` — Model: ${aiTestResult.model_configured}` : ''}
            {aiTestResult.reason ? ` (${aiTestResult.reason})` : ''}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Inference Model Engine
            </label>
            <select
              value={aiConfig.modelEngine}
              onChange={(e) => setAiConfig({ ...aiConfig, modelEngine: e.target.value })}
              style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="Local Gemma-2 Neural Diagnostic Engine (Ollama 8B FP16)">
                Local Gemma-2 Neural Diagnostic Engine (Ollama 8B FP16)
              </option>
              <option value="Google Gemini 2.5 Flash Enterprise Logistics Model">
                Google Gemini 2.5 Flash Enterprise Logistics Model (Sub-second Ingestion)
              </option>
              <option value="Custom Fine-Tuned Llama-3 Fleet Model (On-Premises)">
                Custom Fine-Tuned Llama-3 Fleet Model (On-Premises)
              </option>
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Optimization Strategy Directive
            </label>
            <select
              value={aiConfig.optimizationStrategy}
              onChange={(e) => setAiConfig({ ...aiConfig, optimizationStrategy: e.target.value })}
              style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="Cold-Chain Integrity First (Biopharmaceutical Safe)">
                Cold-Chain Integrity First (Biopharmaceutical Safe)
              </option>
              <option value="Balanced (Cost vs SLA Risk)">
                Balanced (Cost vs SLA Risk)
              </option>
              <option value="Aggressive (Minimize SLA Breaches at Any Cost)">
                Aggressive (Minimize SLA Breaches at Any Cost)
              </option>
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Confidence Threshold for Automated Classification ({aiConfig.confidenceThreshold})
            </label>
            <input
              type="range"
              min="0.5"
              max="0.99"
              step="0.05"
              value={aiConfig.confidenceThreshold}
              onChange={(e) => setAiConfig({ ...aiConfig, confidenceThreshold: parseFloat(e.target.value) })}
              style={{ width: '100%' }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Prediction Horizon Window (Hours)
            </label>
            <input
              placeholder="e.g. 6"
              type="number"
              min="1"
              max="24"
              value={aiConfig.predictionHorizon}
              onChange={(e) => setAiConfig({ ...aiConfig, predictionHorizon: parseInt(e.target.value, 10) || 4 })}
              style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            />
          </div>
        </div>

        <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid #E2E8F0' }}>
          <h4 style={{ margin: '0 0 10px 0', fontSize: 13, fontWeight: 800, color: '#0F172A' }}>
            Mandatory Human-In-The-Loop Approval Gates
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              { key: 'carrier_swap', label: 'Secondary Carrier Re-assignment / Carrier Swap', desc: 'Mandatory dispatcher review before swapping contract partner.' },
              { key: 'route_diversion_gt_50mi', label: 'Route Diversion Exceeding 50 Miles / 80 Km', desc: 'Long-distance diversions require transport planner confirmation.' },
              { key: 'delivery_window_reschedule', label: 'Customer Delivery Window Rescheduling', desc: 'Changes to promised delivery arrival times require customer care review.' },
              { key: 'split_shipment', label: 'Freight Splitting across Multiple Relief Units', desc: 'Decoupling pallets requires warehouse dock supervisor verification.' },
            ].map((g) => (
              <label key={g.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!!aiConfig.humanApprovalGates[g.key]}
                  onChange={(e) =>
                    setAiConfig({
                      ...aiConfig,
                      humanApprovalGates: { ...aiConfig.humanApprovalGates, [g.key]: e.target.checked },
                    })
                  }
                  style={{ marginTop: 3 }}
                />
                <div>
                  <strong style={{ fontSize: 12.5, color: '#0F172A' }}>{g.label}</strong>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>{g.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            disabled={testingAiConfig || savingAiConfig}
            onClick={handleTestAIConfig}
            style={{ padding: '9px 16px', borderRadius: 8, background: '#F8FAFC', color: '#0F172A', border: '1px solid #CBD5E1', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={14} />
            <span>{testingAiConfig ? 'Testing...' : 'Test AI Connection'}</span>
          </button>
          <button
            type="submit"
            disabled={savingAiConfig || testingAiConfig}
            style={{ padding: '9px 20px', borderRadius: 8, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
          >
            {savingAiConfig ? 'Encrypting & Saving...' : 'Save Engine Configuration'}
          </button>
        </div>
      </div>
    </form>
  );
}
