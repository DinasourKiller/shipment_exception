import React, { useState, useEffect } from 'react';
import { Sparkles, Upload, Plus, Trash2, Edit2, Check, FileText } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import ProgressiveLoader from '../common/ProgressiveLoader';

const SLA_EXTRACTION_STEPS = [
  {
    title: 'Reading & Parsing Document',
    description: 'Extracting text from uploaded PDF, DOCX, TXT, MD, or CSV agreement',
  },
  {
    title: 'Chunking Agreement Text',
    description: 'Splitting contract text into overlapping semantic RAG chunks',
  },
  {
    title: 'Generating Embeddings & Indexing',
    description: 'Embedding chunks via qwen3-embedding:0.6b and storing vectors',
  },
  {
    title: 'Retrieving Relevant SLA Clauses',
    description: 'Matching clauses scoped to selected transport modes & priorities',
  },
  {
    title: 'Extracting Structured SLA Rules',
    description: 'Parsing deadlines, grace periods, and penalties via gemma2:2b',
  },
  {
    title: 'Validating & Archiving Document',
    description: 'Checking extracted rules and saving agreement metadata',
  },
];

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
  required = false,
  onDeleteExistingId,
}) {
  const { showToast } = useToast();
  const [extracting, setExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState(0);
  const [extractStep, setExtractStep] = useState(0);
  const [extractSteps, setExtractSteps] = useState(SLA_EXTRACTION_STEPS);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [ragMeta, setRagMeta] = useState(null);
  const [editingIdx, setEditingIdx] = useState(null);
  const [activeModels, setActiveModels] = useState({
    embeddingModel: 'qwen3-embedding:0.6b',
    llmModel: 'Configured LLM',
  });

  useEffect(() => {
    let mounted = true;
    api.getAiConfig().then((res) => {
      if (mounted && res.ok && res.data?.data) {
        const d = res.data.data;
        setActiveModels({
          embeddingModel: d.embedding_model || 'qwen3-embedding:0.6b',
          llmModel: d.ollama_model || d.model_engine || 'Configured LLM',
        });
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!extracting) return undefined;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setElapsedSeconds((Date.now() - startedAt) / 1000);
    }, 100);
    return () => clearInterval(timer);
  }, [extracting]);

  const modes = selectedModes.length > 0 ? selectedModes : ['Ground'];

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtracting(true);
    setExtractProgress(4);
    setExtractStep(0);
    setElapsedSeconds(0);
    setExtractSteps(
      SLA_EXTRACTION_STEPS.map((s, idx) =>
        idx === 0 ? { ...s, description: `Uploading & preparing '${file.name}'...` } : s
      )
    );

    const applyExtractedResult = (d) => {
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
    };

    try {
      let receivedStreamEvent = false;
      let streamDoneData = null;

      const streamRes = await api.extractSlaRagStream(file, modes, carrierCode, {
        onProgress: (evt) => {
          receivedStreamEvent = true;
          if (typeof evt.progress === 'number') setExtractProgress(evt.progress);
          if (typeof evt.step === 'number') {
            setExtractStep(evt.step);
            setExtractSteps((prev) =>
              prev.map((s, idx) =>
                idx === evt.step
                  ? { ...s, title: evt.title || s.title, description: evt.detail || s.description }
                  : s
              )
            );
          }
        },
        onDone: (evt) => {
          receivedStreamEvent = true;
          setExtractProgress(100);
          setExtractStep(SLA_EXTRACTION_STEPS.length - 1);
          streamDoneData = evt?.data || null;
        },
      });

      if (streamRes.ok && streamDoneData) {
        applyExtractedResult(streamDoneData);
      } else if (!receivedStreamEvent) {
        // Fallback to non-streaming extraction if SSE is unavailable
        const res = await api.extractSlaRag(file, modes, carrierCode);
        if (res.ok && res.data?.data) {
          setExtractProgress(100);
          applyExtractedResult(res.data.data);
        } else {
          showToast(res.data?.error?.message || res.data?.detail || 'Failed to extract SLA from document.', 'error');
        }
      } else {
        showToast(streamRes.error || 'Failed to extract SLA from document.', 'error');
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

  const removeRow = async (idx) => {
    const target = rules[idx];
    if (target?.dbId) {
      try {
        const res = await api.deleteSlaRule(target.dbId);
        if (!res?.ok) {
          showToast(res?.data?.detail || res?.data?.error?.message || 'Failed to delete SLA rule.', 'error');
          return;
        }
        showToast(`SLA rule "${target.name || target.rule_code}" deleted.`, 'success');
      } catch {
        showToast('Network error deleting SLA rule.', 'error');
        return;
      }
      if (onDeleteExistingId) {
        onDeleteExistingId(target.dbId);
      }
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
            Uses <code>{activeModels.embeddingModel}</code> + <code>{activeModels.llmModel}</code> scoped to selected modes:{' '}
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

      {extracting && (
        <ProgressiveLoader
          compact
          progress={extractProgress}
          currentStep={extractStep}
          elapsedSeconds={elapsedSeconds}
          steps={extractSteps}
          modelName={`${activeModels.embeddingModel} + ${activeModels.llmModel}`}
          engineLabel="SLA RAG Extraction Pipeline"
          progressLabel="SLA Document Extraction Progress"
          activeBadgeLabel="In Progress..."
          doneBadgeLabel="Done"
          footerNote="Extracting SLA rules locally. You can review and edit every rule before saving."
        />
      )}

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
        <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 280, border: '1px solid #E2E8F0', borderRadius: 8, background: '#FFFFFF' }}>
          <div style={{ padding: '6px 10px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', fontSize: 11, fontWeight: 700, color: '#334155', display: 'flex', justifyContent: 'space-between' }}>
            <span>Carrier SLA Rules ({rules.length})</span>
            {carrierCode && <span style={{ color: '#64748B' }}>Scoped to: {carrierCode}</span>}
          </div>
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
                <th style={{ padding: '6px 6px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r, idx) => {
                const isEditingRow = editingIdx === idx || !r.dbId;
                return (
                <tr key={r.rule_code || idx} style={{ borderTop: '1px solid #F1F5F9', background: editingIdx === idx ? '#F8FAFC' : 'transparent' }}>
                  <td style={{ padding: '4px 5px' }}>
                    <select disabled={!isEditingRow} value={r.priority} onChange={(e) => updateRow(idx, 'priority', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1' }}>
                      {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <select disabled={!isEditingRow} value={r.fleet_type} onChange={(e) => updateRow(idx, 'fleet_type', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1' }}>
                      {modes.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <select disabled={!isEditingRow} value={r.cargo_category} onChange={(e) => updateRow(idx, 'cargo_category', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1', maxWidth: 112 }}>
                      {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <select disabled={!isEditingRow} value={r.customer_tier || 'Standard'} onChange={(e) => updateRow(idx, 'customer_tier', e.target.value)} style={{ height: 24, fontSize: 10.5, borderRadius: 4, border: '1px solid #CBD5E1', maxWidth: 96 }}>
                      {CUSTOMER_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input disabled={!isEditingRow} type="number" step="0.5" min="0" value={r.pickup_deadline_hours} onChange={(e) => updateRow(idx, 'pickup_deadline_hours', parseFloat(e.target.value) || 0)} style={{ width: 42, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input disabled={!isEditingRow} type="number" step="0.5" min="0" value={r.delivery_deadline_hours} onChange={(e) => updateRow(idx, 'delivery_deadline_hours', parseFloat(e.target.value) || 0)} style={{ width: 44, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input disabled={!isEditingRow} type="number" min="0" value={r.grace_period_minutes} onChange={(e) => updateRow(idx, 'grace_period_minutes', parseInt(e.target.value, 10) || 0)} style={{ width: 42, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 5px' }}>
                    <input disabled={!isEditingRow} type="number" min="0" value={r.delay_penalty_per_hour} onChange={(e) => updateRow(idx, 'delay_penalty_per_hour', parseFloat(e.target.value) || 0)} style={{ width: 52, height: 24, fontSize: 10.5, padding: '0 4px', borderRadius: 4, border: '1px solid #CBD5E1' }} />
                  </td>
                  <td style={{ padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {r.dbId && (
                      <button
                        type="button"
                        onClick={() => setEditingIdx(editingIdx === idx ? null : idx)}
                        style={{ background: editingIdx === idx ? '#DCFCE7' : '#EFF6FF', border: '1px solid #CBD5E1', color: editingIdx === idx ? '#15803D' : '#1D4ED8', cursor: 'pointer', padding: '3px 6px', borderRadius: 4, marginRight: 4, fontSize: 10.5, fontWeight: 700 }}
                        title={editingIdx === idx ? 'Done Editing' : 'Edit SLA Rule'}
                      >
                        {editingIdx === idx ? <Check size={11} /> : <Edit2 size={11} />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (editingIdx === idx) setEditingIdx(null);
                        removeRow(idx);
                      }}
                      style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#DC2626', cursor: 'pointer', padding: '3px 6px', borderRadius: 4 }}
                      title="Delete SLA Rule"
                    >
                      <Trash2 size={11} />
                    </button>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
