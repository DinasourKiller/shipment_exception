import React, { useEffect, useState } from 'react';
import { Sliders, RotateCcw, Save } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

export default function OperationalRulesTab() {
  const { showToast } = useToast();
  const [rules, setRules] = useState([]);
  const [values, setValues] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadRules();
  }, []);

  async function loadRules() {
    setLoading(true);
    try {
      const res = await api.getOperationalRules();
      if (res.ok && res.data?.data) {
        const list = res.data.data;
        setRules(list);
        const map = {};
        list.forEach((r) => {
          map[r.rule_key] = r.value_json;
        });
        setValues(map);
      }
    } catch (e) {
      showToast('Failed to load operational rules.', 'error');
    } finally {
      setLoading(false);
    }
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {};
      rules.forEach((r) => {
        const raw = values[r.rule_key];
        payload[r.rule_key] = r.value_type === 'NUMBER' ? Number(raw) : raw;
      });
      const res = await api.updateOperationalRules(payload);
      if (res.ok) {
        showToast('Operational rules & thresholds saved live!', 'success');
        loadRules();
      } else {
        showToast(res.error || 'Failed to save rules.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    const res = await api.resetOperationalRules();
    if (res.ok) {
      showToast('All operational rules reset to factory defaults.', 'info');
      loadRules();
    }
  };

  const categories = ['TELEMETRY', 'ANOMALY', 'SLA'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sliders size={18} color="#2563EB" />
            <span>Dynamic Operational Rules &amp; Thresholds</span>
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Configure live telemetry thermal limits, anomaly detection windows, and exception SLA deadlines without code changes or restarts.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={handleReset} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
            <RotateCcw size={14} />
            <span>Reset Defaults</span>
          </button>
          <button onClick={handleSave} disabled={saving} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Save size={14} />
            <span>{saving ? 'Saving...' : 'Save All Rules'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ background: '#FFFFFF', padding: 32, borderRadius: 12, border: '1px solid #E2E8F0', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
          Loading live operational rules...
        </div>
      ) : (
        categories.map((cat) => {
          const catRules = rules.filter((r) => r.category === cat);
          if (catRules.length === 0) return null;
          return (
            <div key={cat} style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 20 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#2563EB', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 14 }}>
                {cat === 'TELEMETRY' ? 'Telemetry & Cold-Chain Limits' : cat === 'ANOMALY' ? 'Automated Anomaly Detection' : 'Exception SLA Windows'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
                {catRules.map((r) => (
                  <div key={r.rule_key} style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>{r.label}</div>
                    <div style={{ fontSize: 11.5, color: '#64748B', lineHeight: 1.4 }}>{r.description}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 'auto' }}>
                      <input
                        type="number"
                        step="any"
                        value={values[r.rule_key] ?? ''}
                        onChange={(e) => setValues({ ...values, [r.rule_key]: e.target.value })}
                        style={{ flex: 1, height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 13, fontWeight: 700 }}
                      />
                      {r.unit && <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>{r.unit}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
