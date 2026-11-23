import React, { useState, useEffect } from 'react';
import Modal from '../components/common/Modal';
import {
  Clock,
  ShieldCheck,
  Bell,
  Bot,
  Sliders,
  DollarSign,
  AlertTriangle,
  Send,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  Cpu,
  Layers,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import api from '../services/api';

const INITIAL_SLA_RULES = [
  {
    id: 'SLA-RULE-01',
    name: 'Critical Cold-Chain Biopharma',
    tier: 'Tier 1 Strategic',
    modality: 'All',
    pickupDeadlineHours: 1.0,
    deliveryDeadlineHours: 12.0,
    gracePeriodMinutes: 15,
    delayPenaltyPerHour: 1200,
    maxPenaltyCap: 25000,
    targetCompliancePct: 99.5,
    description: 'Strict temperature-controlled biologics requiring urgent dispatch within 1 hour.',
  },
  {
    id: 'SLA-RULE-02',
    name: 'Express Priority Next-Flight-Out',
    tier: 'Tier 1 Strategic',
    modality: 'Air',
    pickupDeadlineHours: 2.0,
    deliveryDeadlineHours: 8.0,
    gracePeriodMinutes: 20,
    delayPenaltyPerHour: 850,
    maxPenaltyCap: 15000,
    targetCompliancePct: 98.0,
    description: 'Emergency manufacturing components and critical mission air express.',
  },
  {
    id: 'SLA-RULE-03',
    name: 'Standard Cross-Border Interstate Freight',
    tier: 'Tier 2 Commercial',
    modality: 'Ground',
    pickupDeadlineHours: 4.0,
    deliveryDeadlineHours: 48.0,
    gracePeriodMinutes: 45,
    delayPenaltyPerHour: 350,
    maxPenaltyCap: 7500,
    targetCompliancePct: 95.0,
    description: 'Standard long-haul dry and ambient pallet shipments.',
  },
];

const INITIAL_TEMPLATES = [
  {
    id: 'TMPL-01',
    name: 'Critical Exception Disruption Advisory',
    triggerEvent: 'Critical Exception Logged',
    audience: 'Shipper & Logistics Team',
    channels: ['Email', 'SMS', 'In-App'],
    active: true,
    subjectTemplate: 'URGENT: Disruption detected for Consignment {shipmentId}',
    bodyTemplate: 'Dear Customer, our Control Tower detected an operational deviation on shipment {shipmentId} operated by {carrierName}. Relief procedures are activated. Revised estimated arrival: {approvedETA}.',
  },
  {
    id: 'TMPL-02',
    name: 'Carrier Recovery Tender Dispatch',
    triggerEvent: 'Emergency Tender Issued',
    audience: 'Partner Carrier Dispatchers',
    channels: ['Email', 'SMS'],
    active: true,
    subjectTemplate: 'Spot Recovery Tender {tenderId} issued for {shipmentId}',
    bodyTemplate: 'Bridges Control Tower has assigned emergency expedite tender {tenderId} to your fleet. Please review cargo requirements and confirm vehicle BG-12 dispatch within 30 minutes.',
  },
  {
    id: 'TMPL-03',
    name: 'Electronic Proof of Delivery Handover',
    triggerEvent: 'e-POD Confirmed',
    audience: 'Receiving Officer & Shipper',
    channels: ['Email', 'In-App'],
    active: true,
    subjectTemplate: 'Delivery Completed: Proof of Delivery for {shipmentId}',
    bodyTemplate: 'Consignment {shipmentId} has successfully cleared destination gate inspection. Recipient signature verified and stored in immutable cryptographic audit chain.',
  },
];

export default function SettingsConfigView({ onNavigate, activeTab: initialTab = 'sla_rules' }) {
  const { showToast } = useToast();
  const [tab, setTab] = useState(initialTab || 'sla_rules');

  useEffect(() => {
    if (initialTab) {
      if (initialTab.includes('sla')) setTab('sla_rules');
      else if (initialTab.includes('notif')) setTab('notifications');
      else if (initialTab.includes('ai')) setTab('ai');
    }
  }, [initialTab]);

  // SLA Rules State
  const [slaRules, setSlaRules] = useState(() => {
    try {
      const s = localStorage.getItem('BRIDGES_SLA_RULES');
      return s ? JSON.parse(s) : INITIAL_SLA_RULES;
    } catch (e) {
      return INITIAL_SLA_RULES;
    }
  });

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [ruleFormData, setRuleFormData] = useState({
    id: '',
    name: '',
    modality: 'Ground',
    tier: 'Tier 1 Strategic',
    pickupDeadlineHours: 2.0,
    deliveryDeadlineHours: 24.0,
    gracePeriodMinutes: 30,
    delayPenaltyPerHour: 500,
    maxPenaltyCap: 10000,
    targetCompliancePct: 98.0,
    description: '',
  });

  // Notifications State
  const [templates, setTemplates] = useState(() => {
    try {
      const s = localStorage.getItem('BRIDGES_NOTIF_TEMPLATES');
      return s ? JSON.parse(s) : INITIAL_TEMPLATES;
    } catch (e) {
      return INITIAL_TEMPLATES;
    }
  });

  const [previewTemplate, setPreviewTemplate] = useState(null);

  // AI Configuration State
  const [aiConfig, setAiConfig] = useState({
    modelEngine: 'Local Gemma-2 Neural Diagnostic Engine (Ollama 8B FP16)',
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
  });

  // Save states
  useEffect(() => {
    try {
      localStorage.setItem('BRIDGES_SLA_RULES', JSON.stringify(slaRules));
    } catch (e) {}
  }, [slaRules]);

  useEffect(() => {
    try {
      localStorage.setItem('BRIDGES_NOTIF_TEMPLATES', JSON.stringify(templates));
    } catch (e) {}
  }, [templates]);

  // Handlers for SLA
  const handleOpenAddRule = () => {
    setEditingRule(null);
    setRuleFormData({
      id: `SLA-RULE-0${slaRules.length + 1}`,
      name: '',
      modality: 'Ground',
      tier: 'Tier 1 Strategic',
      pickupDeadlineHours: 2.0,
      deliveryDeadlineHours: 24.0,
      gracePeriodMinutes: 30,
      delayPenaltyPerHour: 500,
      maxPenaltyCap: 10000,
      targetCompliancePct: 98.0,
      description: '',
    });
    setRuleModalOpen(true);
  };

  const handleOpenEditRule = (rule) => {
    setEditingRule(rule.id);
    setRuleFormData({ ...rule });
    setRuleModalOpen(true);
  };

  const handleDeleteRule = (id) => {
    setSlaRules((prev) => prev.filter((r) => r.id !== id));
    showToast(`SLA Rule ${id} deleted.`, 'info');
  };

  const handleRuleSubmit = (e) => {
    e.preventDefault();
    if (!ruleFormData.name.trim()) {
      showToast('Please enter an SLA rule name.', 'error');
      return;
    }
    if (editingRule) {
      setSlaRules((prev) => prev.map((r) => (r.id === editingRule ? { ...ruleFormData } : r)));
      showToast(`SLA Rule ${ruleFormData.id} updated.`, 'success');
    } else {
      setSlaRules((prev) => [...prev, ruleFormData]);
      showToast(`SLA Rule ${ruleFormData.id} created successfully.`, 'success');
    }
    setRuleModalOpen(false);
  };

  // Handlers for Templates
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState(null);
  const [templateFormData, setTemplateFormData] = useState({
    id: '',
    name: '',
    triggerEvent: 'Thermal Excursion',
    audience: 'Carrier Dispatch',
    channels: ['Email', 'SMS'],
    subjectTemplate: '',
    bodyTemplate: '',
    active: true,
  });

  const handleOpenAddTemplate = () => {
    setEditingTemplateId(null);
    setTemplateFormData({
      id: `TPL-0${templates.length + 1}`,
      name: '',
      triggerEvent: 'Thermal Excursion',
      audience: 'Carrier Dispatch',
      channels: ['Email', 'SMS'],
      subjectTemplate: '[CRITICAL ALERT] {exceptionType} on Shipment {shipmentId}',
      bodyTemplate: 'Attention {carrierName},\n\nA critical deviation has been flagged on Consignment {shipmentId}.\nApproved ETA: {approvedETA}.\nAction Required: Immediate operational verification.',
      active: true,
    });
    setTemplateModalOpen(true);
  };

  const handleOpenEditTemplate = (tmpl) => {
    setEditingTemplateId(tmpl.id);
    setTemplateFormData({ ...tmpl });
    setTemplateModalOpen(true);
  };

  const handleDeleteTemplate = (id) => {
    setTemplates((prev) => prev.filter((t) => t.id !== id));
    showToast(`Notification template ${id} removed.`, 'info');
  };

  const handleTemplateSubmit = (e) => {
    e.preventDefault();
    if (!templateFormData.name.trim()) {
      showToast('Please enter a template name.', 'error');
      return;
    }
    if (editingTemplateId) {
      setTemplates((prev) => prev.map((t) => (t.id === editingTemplateId ? { ...templateFormData } : t)));
      showToast(`Notification template '${templateFormData.name}' updated successfully.`, 'success');
    } else {
      setTemplates((prev) => [...prev, templateFormData]);
      showToast(`Notification template '${templateFormData.name}' created successfully.`, 'success');
    }
    setTemplateModalOpen(false);
  };

  const handleToggleTemplate = (id) => {
    setTemplates((prev) =>
      prev.map((t) => (t.id === id ? { ...t, active: !t.active } : t))
    );
    showToast('Notification template status updated', 'info');
  };

  const handleTestSend = (tmpl) => {
    showToast(`Test notification simulated for '${tmpl.name}' via Email/SMS!`, 'success');
  };

  // Handlers for AI
  const handleSaveAIConfig = (e) => {
    e.preventDefault();
    showToast('AI diagnostics and approval gates saved successfully.', 'success');
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* 1. Header Banner */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Governance, SLA &amp; Automated Rules Matrix
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#EEF2FF', color: '#18217E', border: '1px solid #C7D2FE' }}>
              Enterprise Configuration
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Configure contractual breach penalties, multi-channel notification interpolation templates, and neural AI approval gates.
          </p>
        </div>
      </div>

      {/* 2. Sub-Tabs */}
      <div style={{ display: 'flex', gap: 8, background: '#FFFFFF', padding: '6px 10px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
        {[
          { id: 'sla_rules', label: 'SLA Rules & Breach Tariffs', icon: <Clock size={14} /> },
          { id: 'notifications', label: 'Notification Templates', icon: <Bell size={14} /> },
          { id: 'ai', label: 'AI Engine & Human Approval Gates', icon: <Bot size={14} /> },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              padding: '8px 16px',
              borderRadius: 6,
              border: 'none',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              background: tab === t.id ? '#18217E' : 'transparent',
              color: tab === t.id ? '#FFFFFF' : '#64748B',
              transition: 'all 0.15s ease',
            }}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* 3. Tab: SLA Rules */}
      {tab === 'sla_rules' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel" style={{ background: '#FFFFFF', padding: 0, overflow: 'hidden', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
                  Contractual SLA Rules &amp; Service Delivery Deadlines
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                  Define pickup and delivery deadlines, grace tolerances, hourly liquidated damage rates, and compliance targets.
                </p>
              </div>
              <button
                onClick={handleOpenAddRule}
                style={{ padding: '7px 14px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Plus size={14} />
                <span>Add SLA Rule</span>
              </button>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '12px 16px' }}>Rule ID &amp; Name</th>
                    <th style={{ padding: '12px 16px' }}>Modality</th>
                    <th style={{ padding: '12px 16px' }}>Pickup Deadline</th>
                    <th style={{ padding: '12px 16px' }}>Delivery Deadline</th>
                    <th style={{ padding: '12px 16px' }}>Grace Buffer</th>
                    <th style={{ padding: '12px 16px' }}>Penalty Rate</th>
                    <th style={{ padding: '12px 16px' }}>Target SLA</th>
                    <th style={{ padding: '12px 16px', textAlign: 'center' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {slaRules.map((rule) => (
                    <tr key={rule.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 800, color: '#0F172A' }}>{rule.name}</div>
                        <span style={{ fontSize: 11, color: '#64748B' }}>{rule.id} • {rule.description}</span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: '#F1F5F9', color: '#334155' }}>
                          {rule.modality}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A' }}>
                        {rule.pickupDeadlineHours} hr{rule.pickupDeadlineHours === 1 ? '' : 's'}
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A' }}>
                        {rule.deliveryDeadlineHours} hrs
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', padding: '2px 8px', borderRadius: 4 }}>
                          +{rule.gracePeriodMinutes} mins
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 800, color: '#EA341F' }}>${rule.delayPenaltyPerHour.toLocaleString()}/hr</div>
                        <span style={{ fontSize: 10.5, color: '#64748B' }}>Cap: ${rule.maxPenaltyCap.toLocaleString()}</span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ fontSize: 11.5, fontWeight: 800, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>
                          {rule.targetCompliancePct}%
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            onClick={() => handleOpenEditRule(rule)}
                            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', cursor: 'pointer', color: '#18217E' }}
                          >
                            <Edit2 size={13} />
                          </button>
                          <button
                            onClick={() => handleDeleteRule(rule.id)}
                            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', cursor: 'pointer', color: '#DC2626' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. Tab: Notification Templates */}
      {tab === 'notifications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
                  Multi-Channel Notification Templates
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                  Dynamic variable tags supported: <code style={{ color: '#18217E', background: '#EEF2FF', padding: '1px 5px', borderRadius: 4 }}>{'{shipmentId}'}</code>, <code style={{ color: '#18217E', background: '#EEF2FF', padding: '1px 5px', borderRadius: 4 }}>{'{carrierName}'}</code>, <code style={{ color: '#18217E', background: '#EEF2FF', padding: '1px 5px', borderRadius: 4 }}>{'{approvedETA}'}</code>, <code style={{ color: '#18217E', background: '#EEF2FF', padding: '1px 5px', borderRadius: 4 }}>{'{tenderId}'}</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenAddTemplate}
                style={{
                  padding: '8px 14px',
                  borderRadius: 8,
                  background: '#18217E',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Plus size={14} />
                <span>Add Notification Template</span>
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 16 }}>
              {templates.map((tmpl) => (
                <div key={tmpl.id} style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 16, background: '#FFFFFF', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 14, color: '#0F172A' }}>{tmpl.name}</div>
                        <span style={{ fontSize: 11, color: '#64748B' }}>Trigger: <strong>{tmpl.triggerEvent}</strong></span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          onClick={() => handleToggleTemplate(tmpl.id)}
                          style={{
                            padding: '3px 8px',
                            borderRadius: 4,
                            fontSize: 10.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: tmpl.active ? '#166534' : '#E2E8F0',
                            color: tmpl.active ? '#FFF' : '#64748B',
                            border: 'none',
                          }}
                        >
                          {tmpl.active ? '● Active' : '○ Inactive'}
                        </button>
                        <button
                          onClick={() => handleDeleteTemplate(tmpl.id)}
                          style={{
                            padding: '3px 6px',
                            borderRadius: 4,
                            fontSize: 10.5,
                            cursor: 'pointer',
                            background: '#FEE2E2',
                            color: '#DC2626',
                            border: 'none',
                          }}
                          title="Delete Template"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: '#18217E', background: '#EEF2FF', padding: '2px 6px', borderRadius: 4 }}>
                        {tmpl.audience}
                      </span>
                      {tmpl.channels.map((ch) => (
                        <span key={ch} style={{ fontSize: 10.5, fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '2px 6px', borderRadius: 4 }}>
                          {ch}
                        </span>
                      ))}
                    </div>

                    <div style={{ background: '#F8FAFC', padding: 10, borderRadius: 6, border: '1px solid #E2E8F0', marginBottom: 10 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 2 }}>Subject Template:</span>
                      <div style={{ fontSize: 11.5, fontFamily: 'monospace', color: '#0F172A' }}>{tmpl.subjectTemplate}</div>
                    </div>

                    <div style={{ background: '#F8FAFC', padding: 10, borderRadius: 6, border: '1px solid #E2E8F0', marginBottom: 12 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 2 }}>Body Excerpt:</span>
                      <div style={{ fontSize: 11.5, color: '#475569', lineHeight: 1.4 }}>{tmpl.bodyTemplate}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, borderTop: '1px solid #F1F5F9', paddingTop: 10 }}>
                    <button
                      type="button"
                      onClick={() => handleOpenEditTemplate(tmpl)}
                      style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#0F172A', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                    >
                      Edit Template
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTemplate(tmpl)}
                      style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                    >
                      Preview Interpolated
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTestSend(tmpl)}
                      style={{ padding: '5px 10px', borderRadius: 6, border: 'none', background: '#18217E', color: '#FFF', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Test Send
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. Tab: AI Approval & Governance */}
      {tab === 'ai' && (
        <form onSubmit={handleSaveAIConfig} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel" style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 4px 0', fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
              Predictive Diagnostics &amp; Local Gemma-2 Engine Directives
            </h3>
            <p style={{ margin: '0 0 16px 0', fontSize: 12, color: '#64748B' }}>
              Configure autonomous root cause telemetry correlation, neural weights, and mandatory human supervisor review gates.
            </p>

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
                  type="number"
                  min="1"
                  max="24"
                  value={aiConfig.predictionHorizon}
                  onChange={(e) => setAiConfig({ ...aiConfig, predictionHorizon: parseInt(e.target.value) || 4 })}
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

            <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="submit"
                style={{ padding: '9px 20px', borderRadius: 8, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
              >
                Save Engine Configuration
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Add / Edit SLA Rule Modal */}
      <Modal
        isOpen={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title={editingRule ? `Edit SLA Rule (${editingRule})` : 'Add New SLA Rule'}
      >
        <form onSubmit={handleRuleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Rule Name *</label>
            <input
              type="text"
              required
              value={ruleFormData.name}
              onChange={(e) => setRuleFormData({ ...ruleFormData, name: e.target.value })}
              placeholder="e.g. Critical Cold-Chain Biopharma"
              style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Modality</label>
              <select
                value={ruleFormData.modality}
                onChange={(e) => setRuleFormData({ ...ruleFormData, modality: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              >
                <option value="All">All Modalities</option>
                <option value="Ground">Ground Freight</option>
                <option value="Air">Air Express</option>
                <option value="Ocean">Ocean Vessel</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Grace Buffer (Minutes)</label>
              <input
                type="number"
                value={ruleFormData.gracePeriodMinutes}
                onChange={(e) => setRuleFormData({ ...ruleFormData, gracePeriodMinutes: parseInt(e.target.value) || 15 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Penalty Rate ($/hr)</label>
              <input
                type="number"
                value={ruleFormData.delayPenaltyPerHour}
                onChange={(e) => setRuleFormData({ ...ruleFormData, delayPenaltyPerHour: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Max Penalty Cap ($)</label>
              <input
                type="number"
                value={ruleFormData.maxPenaltyCap}
                onChange={(e) => setRuleFormData({ ...ruleFormData, maxPenaltyCap: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Description / Scope</label>
            <textarea
              rows={3}
              value={ruleFormData.description}
              onChange={(e) => setRuleFormData({ ...ruleFormData, description: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <button
              type="button"
              onClick={() => setRuleModalOpen(false)}
              style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, fontWeight: 700 }}
            >
              Cancel
            </button>
            <button
              type="submit"
              style={{ padding: '8px 18px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700 }}
            >
              Save Rule
            </button>
          </div>
        </form>
      </Modal>

      {/* Add / Edit Notification Template Modal */}
      {templateModalOpen && (
        <Modal
          isOpen={templateModalOpen}
          onClose={() => setTemplateModalOpen(false)}
          title={editingTemplateId ? `Edit Template: ${templateFormData.name || editingTemplateId}` : 'Create Notification Template'}
        >
          <form onSubmit={handleTemplateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Template Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Critical Thermal Excursion"
                  value={templateFormData.name}
                  onChange={(e) => setTemplateFormData({ ...templateFormData, name: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Trigger Event *
                </label>
                <select
                  value={templateFormData.triggerEvent}
                  onChange={(e) => setTemplateFormData({ ...templateFormData, triggerEvent: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="Thermal Excursion">Thermal Excursion</option>
                  <option value="Corridor Dwell Exceeded">Corridor Dwell Exceeded</option>
                  <option value="Route Diversion">Route Diversion</option>
                  <option value="SLA Breach Imminent">SLA Breach Imminent</option>
                  <option value="e-POD Completed">e-POD Completed</option>
                  <option value="Driver Disruption">Driver Disruption</option>
                  <option value="Spot Tender Awarded">Spot Tender Awarded</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Target Audience *
                </label>
                <select
                  value={templateFormData.audience}
                  onChange={(e) => setTemplateFormData({ ...templateFormData, audience: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="Carrier Dispatch">Carrier Dispatch</option>
                  <option value="Enterprise Shipper">Enterprise Shipper</option>
                  <option value="Control Tower Analyst">Control Tower Analyst</option>
                  <option value="Warehouse Lead">Warehouse Lead</option>
                  <option value="Executive Operations">Executive Operations</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Active Channels
                </label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', height: 36, fontSize: 11.5 }}>
                  {['Email', 'SMS', 'In-App', 'Webhook'].map((ch) => (
                    <label key={ch} style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={templateFormData.channels?.includes(ch)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setTemplateFormData((prev) => ({
                            ...prev,
                            channels: checked
                              ? [...(prev.channels || []), ch]
                              : (prev.channels || []).filter((c) => c !== ch),
                          }));
                        }}
                      />
                      <span>{ch}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Subject Template *
              </label>
              <input
                type="text"
                required
                placeholder="[CRITICAL] {exceptionType} on Shipment {shipmentId}"
                value={templateFormData.subjectTemplate}
                onChange={(e) => setTemplateFormData({ ...templateFormData, subjectTemplate: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, fontFamily: 'monospace' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Body Excerpt Template *
              </label>
              <textarea
                rows={4}
                required
                placeholder="Attention {carrierName}, a deviation has been flagged on Consignment {shipmentId}..."
                value={templateFormData.bodyTemplate}
                onChange={(e) => setTemplateFormData({ ...templateFormData, bodyTemplate: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, resize: 'vertical' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 16px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                {editingTemplateId ? 'Save Changes' : 'Create Template'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Preview Template Modal */}
      {previewTemplate && (
        <Modal
          isOpen={!!previewTemplate}
          onClose={() => setPreviewTemplate(null)}
          title={`Interpolation Preview: ${previewTemplate.name}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>Sample Rendered Subject:</span>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginTop: 4 }}>
                {previewTemplate.subjectTemplate.replace('{shipmentId}', 'BRG-2843').replace('{carrierName}', 'Bridges Global Logistics')}
              </div>
            </div>

            <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>Sample Rendered Message Body:</span>
              <div style={{ fontSize: 12.5, color: '#334155', marginTop: 4, lineHeight: 1.5 }}>
                {previewTemplate.bodyTemplate
                  .replace('{shipmentId}', 'BRG-2843')
                  .replace('{carrierName}', 'Bridges Global Logistics')
                  .replace('{approvedETA}', 'Nov 24, 2026 - 02:30 PM CST')
                  .replace('{tenderId}', 'REC-2005')}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
              <button
                onClick={() => setPreviewTemplate(null)}
                style={{ padding: '8px 16px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700 }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
