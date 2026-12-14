import React, { useState } from 'react';
import { Sparkles, Upload, Plus, Trash2, FileText } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';

const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const CATEGORIES = ['Cooling Chamber', 'Normal', 'Cold-Chain', 'Hazardous', 'Fragile'];
const CUSTOMER_TIERS = ['Tier 1 Strategic', 'Enterprise', 'Standard'];

export default function CarrierSlaRagBuilder({
  selectedModes = ['Ground'],
  carrierCode = '',
  rules = [],
  onChangeRules,
  docName = '',
  onChangeDocName,
  onChangeDocId,
  loading = false,
  onDeleteExistingId,
}) {
  const { showToast } = useToast();
  const [extracting, setExtracting] = useState(false);
  const [ragMeta, setRagMeta] = useState(null);

  const modes = selectedModes.length > 0 ? selectedModes : ['Ground'];

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    try {
      const res = await api.extractSlaRag(file, modes, carrierCode);
      if (res.ok && res.data?.data) {
        const d = res.data.data;
        onChangeDocName(d.document_name || file.name);
        if (onChangeDocId && d.document_id) {
          onChangeDocId(d.document_id);
        }
        onChangeRules(Array.isArray(d.rules) ? d.rules : []);
        setRagMeta({
          provider: d.provider,
          chunks: d.chunks_indexed,
          modes: d.selected_modes,
        });
        showToast(
          `Extracted ${(d.rules || []).length} SLA rule(s) via ${d.embedding_model} + ${d.llm_model} for ${modes.join(', ')}.`,
          'success'
        );
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to extract SLA from document.', 'error');
      }
    } catch {
      showToast('Network error during RAG SLA extraction.', 'error');
    } finally {
      setExtracting(false);
      e.target.value = '';
    }
  };

  const handleAddManualRow = () => {
    const nextCode = `${(carrierCode || 'SLA').toUpperCase().slice(0, 8)}-${modes[0].slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-4)}`;
    onChangeRules([
      ...rules,
      {
        rule_code: nextCode,
        name: `${modes[0]} Normal (MEDIUM Priority)`,
        priority: 'MEDIUM',
        fleet_type: modes[0],
        cargo_category: 'Normal',
        customer_tier: 'Standard',
        customer_expectations: '',
        pickup_deadline_hours: 2,
        delivery_deadline_hours: 24,
        grace_period_minutes: 30,
        delay_penalty_per_hour: 500,
        max_penalty_cap: 10000,
        target_compliance_pct: 98,
      },
    ]);
  };

  const updateRow = (idx, field, value) => {
    const next = rules.map((r, i) => (i === idx ? { ...r, [field]: value } : r));
    onChangeRules(next);
  };

  const removeRow = (idx) => {
    const target = rules[idx];
    if (target?.dbId && onDeleteExistingId) {
      onDeleteExistingId(target.dbId);
    }
    onChangeRules(rules.filter((_, i) => i !== idx));
  };

  return (
    <div style={{ padding: '12px 14px', borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 800, color: '#0F172A' }}>
            <Sparkles size={14} color="#4F46E5" />
            <span>Carrier SLA Agreement &amp; RAG Auto-Configuration</span>
          </div>
          <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
            Uses <code>qwen3-embedding:0.6b</code> + <code>gemma2:2b</code> scoped to selected modes:{' '}
            <strong style={{ color: '#0F172A' }}>{modes.join(', ')}</strong>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <label
            style={{
              height: 30,
              padding: '0 12px',
              borderRadius: 9999,
              background: extracting ? '#CBD5E1' : '#0F172A',
              color: '#FFFFFF',
              fontSize: 11,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: extracting ? 'not-allowed' : 'pointer',
            }}
          >
            <Upload size={12} />
            <span>{extracting ? 'Extracting via RAG...' : 'Upload SLA Doc (RAG)'}</span>
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md,.csv"
              disabled={extracting}
              onChange={handleFileUpload}
              style={{ display: 'none' }}
            />
          </label>
          <button
            type="button"
            onClick={handleAddManualRow}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 9999,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#334155',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Plus size={12} />
            <span>Add SLA Rule</span>
          </button>
        </div>
      </div>

      {loading && (
        <div style={{ fontSize: 11.5, color: '#64748B', padding: '4px 0' }}>
          Loading SLA rules associated with this carrier...
        </div>
      )}

      {ragMeta && (
        <div style={{ fontSize: 11, color: '#166534', background: '#ECFDF5', border: '1px solid #BBF7D0', borderRadius: 8, padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 6 }}>
          <FileText size={13} />
          <span>
            <strong>{docName}</strong> — {ragMeta.chunks} chunks indexed ({ragMeta.provider}) for modes: {ragMeta.modes.join(', ')}
          </span>
        </div>
      )}

      {rules.length > 0 && (
        <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: 8, background: '#FFFFFF' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10.5 }}>
            <thead>
              <tr style={{ background: '#F1F5F9', color: '#475569', textAlign: 'left' }}>
                <th style={{ padding: '6px 6px' }}>Priority</th>
                <th style={{ padding: '6px 6px' }}>Mode</th>
                <th style={{ padding: '6px 6px' }}>Category</th>
                <th style={{ padding: '6px 6px' }}>Tier</th>
                <th style={{ padding: '6px 6px' }}>Pick(h)</th>
                <th style={{ padding: '6px 6px' }}>Del(h)</th>
                <th style={{ padding: '6px 6px' }}>Grace(m)</th>
                <th style={{ padding: '6px 6px' }}>$/hr</th>
                <th style={{ padding: '6px 4px' }}></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r, idx) => (
                <tr key={r.rule_code || idx} style={{ borderTop: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '4px 5px' }}>
                    <select value={r.priority} onChange={(e) => updateRow(idx, 'priority', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1' }}>
                      {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <select value={r.fleet_type} onChange={(e) => updateRow(idx, 'fleet_type', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1' }}>
                      {modes.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <select value={r.cargo_category} onChange={(e) => updateRow(idx, 'cargo_category', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1', maxWidth: 112 }}>
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <select value={r.customer_tier || 'Standard'} onChange={(e) => updateRow(idx, 'customer_tier', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1', maxWidth: 96 }}>
                      {CUSTOMER_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input type="number" step="0.5" min="0" value={r.pickup_deadline_hours} onChange={(e) => updateRow(idx, 'pickup_deadline_hours', parseFloat(e.target.value) || 0)} style={{ width: 42, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input type="number" step="0.5" min="0" value={r.delivery_deadline_hours} onChange={(e) => updateRow(idx, 'delivery_deadline_hours', parseFloat(e.target.value) || 0)} style={{ width: 44, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input type="number" min="0" value={r.grace_period_minutes} onChange={(e) => updateRow(idx, 'grace_period_minutes', parseInt(e.target.value, 10) || 0)} style={{ width: 42, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input type="number" min="0" value={r.delay_penalty_per_hour} onChange={(e) => updateRow(idx, 'delay_penalty_per_hour', parseFloat(e.target.value) || 0)} style={{ width: 52, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 4px' }}>
                    <button type="button" onClick={() => removeRow(idx)} style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 2 }} title="Remove SLA row">
                      <Trash2 size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
