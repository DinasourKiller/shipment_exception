import React, { useState, useEffect } from 'react';
import Modal from '../components/common/Modal';
import AiGovernanceTab from './settings/AiGovernanceTab';
import DatabaseConfigTab from './settings/DatabaseConfigTab';
import IntegrationsStudioTab from './settings/IntegrationsStudioTab';
import OperationalRulesTab from './settings/OperationalRulesTab';
import NotificationAdminSuite from '../components/notifications/NotificationAdminSuite';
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
  Mail,
  Server,
  Check,
  X,
  Eye,
  EyeOff,
  RefreshCw,
  ExternalLink,
  ShieldAlert,
  Sparkles,
  Database,
  Plug,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { formatCurrency } from '../utils/formatters';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { isValidEmail } from '../utils/validators';

const SMTP_PRESETS = [
  {
    name: 'SendGrid',
    host: 'smtp.sendgrid.net',
    port: 587,
    security: 'STARTTLS',
    username: 'apikey',
  },
  {
    name: 'AWS SES',
    host: 'email-smtp.us-east-1.amazonaws.com',
    port: 587,
    security: 'STARTTLS',
    username: '',
  },
  {
    name: 'Google Gmail',
    host: 'smtp.gmail.com',
    port: 587,
    security: 'STARTTLS',
    username: 'your-email@gmail.com',
  },
  {
    name: 'Microsoft 365',
    host: 'smtp.office365.com',
    port: 587,
    security: 'STARTTLS',
    username: '',
  },
  {
    name: 'Custom Relay',
    host: 'localhost',
    port: 25,
    security: 'NONE',
    username: '',
  },
];

const AVAILABLE_ROLES = [
  'System Administrator',
  'Control Tower Analyst',
  'Carrier',
  'Warehouse Supervisor',
  'Customer Service',
];

export default function SettingsConfigView({ onNavigate, activeTab: initialTab = 'sla_rules' }) {
  const { showToast } = useToast();
  const { user, role } = useAuth();
  const effectiveRole = (role || user?.role || user?.role_code || user?.role_name || '').toLowerCase();
  const isSystemAdmin =
    effectiveRole.includes('admin') ||
    effectiveRole.includes('system') ||
    (Array.isArray(user?.roles) && user.roles.some((r) => String(r).toLowerCase().includes('admin')));
  const [tab, setTab] = useState(initialTab || 'sla_rules');

  useEffect(() => {
    if (initialTab) {
      if (initialTab.includes('sla')) setTab('sla_rules');
      else if (initialTab.includes('notif') || initialTab.includes('email')) setTab('notifications');
      else if (initialTab.includes('integration') && isSystemAdmin) setTab('integrations');
      else if ((initialTab.includes('dynamic_rules') || initialTab.includes('operational')) && isSystemAdmin) setTab('dynamic_rules');
      else if (initialTab.includes('ai') && isSystemAdmin) setTab('ai');
      else if ((initialTab.includes('db') || initialTab.includes('database')) && isSystemAdmin) setTab('database');
    }
  }, [initialTab, isSystemAdmin]);

  // SLA Rules State (100% PostgreSQL-backed)
  const [slaRules, setSlaRules] = useState([]);
  const [slaCarrierFilter, setSlaCarrierFilter] = useState('ALL');

  const loadSlaRules = async () => {
    try {
      const res = await api.getSlaRules();
      if (res.ok && Array.isArray(res.data?.data)) {
        setSlaRules(
          res.data.data.map((r) => ({
            dbId: r.id,
            id: r.rule_code,
            name: r.name,
            tier: r.tier,
            modality: r.modality,
            priority: r.priority || 'MEDIUM',
            fleetType: r.fleet_type || r.modality || 'All',
            cargoCategory: r.cargo_category || 'Normal',
            carrierCode: r.carrier_code || '',
            carrierName: r.carrier_name || '',
            customerTier: r.customer_tier || 'Standard',
            customerExpectations: r.customer_expectations || '',
            ragExtracted: !!r.rag_extracted,
            sourceDocument: r.source_document || '',
            pickupDeadlineHours: r.pickup_deadline_hours,
            deliveryDeadlineHours: r.delivery_deadline_hours,
            gracePeriodMinutes: r.grace_period_minutes,
            delayPenaltyPerHour: r.delay_penalty_per_hour,
            maxPenaltyCap: r.max_penalty_cap,
            targetCompliancePct: r.target_compliance_pct,
            description: r.description || '',
            contractualCurrency: r.contractual_currency || 'USD',
            approvalStatus: r.approval_status || 'APPROVED',
          }))
        );
      } else {
        setSlaRules([]);
      }
    } catch (e) {
      console.warn('Could not load SLA rules:', e);
      setSlaRules([]);
    }
  };

  useEffect(() => {
    loadSlaRules();
  }, []);

  const [slaPriorityFilter, setSlaPriorityFilter] = useState('ALL');
  const [slaRagQuestion, setSlaRagQuestion] = useState('');
  const [slaRagAnswer, setSlaRagAnswer] = useState(null);
  const [askingSlaRag, setAskingSlaRag] = useState(false);

  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [ruleFormData, setRuleFormData] = useState({
    id: '',
    name: '',
    modality: 'Ground',
    priority: 'MEDIUM',
    fleetType: 'Ground',
    cargoCategory: 'Normal',
    carrierCode: '',
    customerTier: 'Standard',
    customerExpectations: '',
    tier: 'Tier 1 Strategic',
    pickupDeadlineHours: 2.0,
    deliveryDeadlineHours: 24.0,
    gracePeriodMinutes: 30,
    delayPenaltyPerHour: 500,
    maxPenaltyCap: 10000,
    targetCompliancePct: 98.0,
    description: '',
  });

  // =========================================================================
  // EMAIL GATEWAY & ACTION-BASED EMAIL RULES STATE
  // =========================================================================
  const [emailConfig, setEmailConfig] = useState({
    id: null,
    is_enabled: false,
    delivery_mode: 'SMTP_GATEWAY',
    api_provider: 'RESEND',
    api_endpoint: '',
    api_key: '',
    api_key_configured: false,
    fallback_to_in_app: true,
    smtp_host: 'smtp.sendgrid.net',
    smtp_port: 587,
    security_protocol: 'STARTTLS',
    smtp_username: 'apikey',
    smtp_password: '',
    smtp_password_configured: false,
    sender_name: 'BRIDGES Control Tower Alert',
    sender_email: 'alerts@controltower.corp',
    reply_to_email: 'support@controltower.corp',
  });
  const [loadingEmailConfig, setLoadingEmailConfig] = useState(true);
  const [savingEmailConfig, setSavingEmailConfig] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Action Email Rules State (PostgreSQL)
  const [actionRules, setActionRules] = useState([]);
  const [loadingActionRules, setLoadingActionRules] = useState(true);

  // Modals for Email Features
  const [editRuleModalOpen, setEditRuleModalOpen] = useState(false);
  const [editingActionRule, setEditingActionRule] = useState(null);
  const [ruleFormState, setRuleFormState] = useState({
    is_active: true,
    recipient_roles: [],
    custom_emails: '',
    subject_template: '',
    body_template: '',
  });

  const [testEmailModalOpen, setTestEmailModalOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState(user?.email || '');
  const [testingEmail, setTestingEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState(null);

  const [previewRule, setPreviewRule] = useState(null);

  // Load Email Config and Action Rules on Mount
  useEffect(() => {
    loadEmailData();
  }, []);

  async function loadEmailData() {
    setLoadingEmailConfig(true);
    setLoadingActionRules(true);
    try {
      const [configRes, rulesRes] = await Promise.all([
        api.getEmailConfig(),
        api.getActionEmailRules(),
      ]);

      if (configRes.ok && configRes.data?.data) {
        const d = configRes.data.data;
        setEmailConfig({
          id: d.id,
          is_enabled: !!d.is_enabled,
          delivery_mode: d.delivery_mode || 'SMTP_GATEWAY',
          api_provider: d.api_provider || 'RESEND',
          api_endpoint: d.api_endpoint || '',
          api_key: '',
          api_key_configured: !!d.api_key_configured,
          fallback_to_in_app: d.fallback_to_in_app !== undefined ? !!d.fallback_to_in_app : true,
          smtp_host: d.smtp_host || 'smtp.sendgrid.net',
          smtp_port: d.smtp_port || 587,
          security_protocol: d.security_protocol || 'STARTTLS',
          smtp_username: d.smtp_username || '',
          smtp_password: '',
          smtp_password_configured: !!d.smtp_password_configured,
          sender_name: d.sender_name || 'BRIDGES Control Tower Alert',
          sender_email: d.sender_email || 'alerts@controltower.corp',
          reply_to_email: d.reply_to_email || '',
        });
      }

      if (rulesRes.ok && rulesRes.data?.data && Array.isArray(rulesRes.data.data)) {
        setActionRules(rulesRes.data.data);
      }
    } catch (e) {
      console.warn('Could not load email configuration or action rules:', e);
    } finally {
      setLoadingEmailConfig(false);
      setLoadingActionRules(false);
    }
  }

  // Handle Preset Selection
  const applyPreset = (preset) => {
    setEmailConfig((prev) => ({
      ...prev,
      smtp_host: preset.host,
      smtp_port: preset.port,
      security_protocol: preset.security,
      smtp_username: preset.username || prev.smtp_username,
    }));
    showToast(`Applied ${preset.name} configuration preset`, 'info');
  };

  // Save Email Configuration
  const handleSaveEmailConfig = async (e) => {
    e.preventDefault();
    if (emailConfig.delivery_mode === 'SMTP_GATEWAY') {
      const portNum = parseInt(emailConfig.smtp_port, 10);
      if (!emailConfig.smtp_host?.trim() || !Number.isFinite(portNum) || portNum < 1 || portNum > 65535) {
        showToast('Please enter a valid SMTP host and port (1 - 65535).', 'warning');
        return;
      }
    } else if (emailConfig.api_provider === 'WEBHOOK') {
      const urlVal = (emailConfig.api_endpoint || '').trim();
      if (!urlVal.startsWith('http://') && !urlVal.startsWith('https://')) {
        showToast('Webhook Endpoint URL must start with http:// or https://.', 'warning');
        return;
      }
    } else if (emailConfig.is_enabled && !emailConfig.api_key?.trim() && !emailConfig.api_key_configured) {
      showToast(`Please enter an API Key for ${emailConfig.api_provider || 'HTTP API'}.`, 'warning');
      return;
    }
    if (!isValidEmail(emailConfig.sender_email) || (emailConfig.reply_to_email?.trim() && !isValidEmail(emailConfig.reply_to_email))) {
      showToast('Please enter valid sender and reply-to email addresses.', 'warning');
      return;
    }
    setSavingEmailConfig(true);
    try {
      const payload = {
        is_enabled: emailConfig.is_enabled,
        delivery_mode: emailConfig.delivery_mode || 'SMTP_GATEWAY',
        api_provider: emailConfig.api_provider || 'RESEND',
        api_endpoint: emailConfig.api_endpoint?.trim() || null,
        api_key: emailConfig.api_key ? emailConfig.api_key : null,
        fallback_to_in_app: !!emailConfig.fallback_to_in_app,
        smtp_host: emailConfig.smtp_host || 'smtp.sendgrid.net',
        smtp_port: parseInt(emailConfig.smtp_port) || 587,
        security_protocol: emailConfig.security_protocol,
        smtp_username: emailConfig.smtp_username || null,
        smtp_password: emailConfig.smtp_password ? emailConfig.smtp_password : null,
        sender_name: emailConfig.sender_name,
        sender_email: emailConfig.sender_email,
        reply_to_email: emailConfig.reply_to_email || null,
      };

      const res = await api.updateEmailConfig(payload);
      if (res.ok) {
        showToast(`Email & Notification delivery (${payload.delivery_mode === 'HTTP_API' ? 'HTTPS Email API' : 'SMTP Gateway'}) saved!`, 'success');
        if (emailConfig.smtp_password || emailConfig.api_key) {
          setEmailConfig((prev) => ({
            ...prev,
            smtp_password: '',
            smtp_password_configured: prev.smtp_password_configured || !!prev.smtp_password,
            api_key: '',
            api_key_configured: prev.api_key_configured || !!prev.api_key,
          }));
        }
      } else {
        showToast(res.data?.error?.message || 'Failed to save email configuration', 'error');
      }
    } catch (err) {
      showToast('Error saving email configuration: ' + err.message, 'error');
    } finally {
      setSavingEmailConfig(false);
    }
  };

  // Quick Toggle Action Rule Active State
  const handleToggleActionRule = async (rule) => {
    try {
      const updatedState = !rule.is_active;
      // Optimistic UI update
      setActionRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, is_active: updatedState } : r))
      );

      const res = await api.updateActionEmailRule(rule.id, { is_active: updatedState });
      if (res.ok) {
        showToast(
          `Action trigger '${rule.event_label}' ${updatedState ? 'enabled' : 'disabled'}.`,
          'info'
        );
      } else {
        // Revert
        setActionRules((prev) =>
          prev.map((r) => (r.id === rule.id ? { ...r, is_active: rule.is_active } : r))
        );
        showToast('Failed to update action rule state', 'error');
      }
    } catch (err) {
      showToast('Error updating action rule: ' + err.message, 'error');
    }
  };

  // Open Edit Action Rule Modal
  const handleOpenEditRule = (rule) => {
    setEditingActionRule(rule);
    setRuleFormState({
      is_active: rule.is_active,
      recipient_roles: rule.recipient_roles || [],
      custom_emails: (rule.custom_emails || []).join(', '),
      subject_template: rule.subject_template || '',
      body_template: rule.body_template || '',
    });
    setEditRuleModalOpen(true);
  };

  // Save Action Rule
  const handleSaveActionRule = async (e) => {
    e.preventDefault();
    if (!editingActionRule) return;

    try {
      const parsedEmails = ruleFormState.custom_emails
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s.includes('@'));

      const payload = {
        is_active: ruleFormState.is_active,
        recipient_roles: ruleFormState.recipient_roles,
        custom_emails: parsedEmails,
        subject_template: ruleFormState.subject_template.trim(),
        body_template: ruleFormState.body_template.trim(),
      };

      const res = await api.updateActionEmailRule(editingActionRule.id, payload);
      if (res.ok && res.data?.data) {
        const updated = res.data.data;
        setActionRules((prev) =>
          prev.map((r) => (r.id === updated.id ? updated : r))
        );
        showToast(`Action trigger rule '${updated.event_label}' updated successfully!`, 'success');
        setEditRuleModalOpen(false);
      } else {
        showToast(res.data?.error?.message || 'Failed to update action rule', 'error');
      }
    } catch (err) {
      showToast('Error updating action rule: ' + err.message, 'error');
    }
  };

  // Send Test Email Handshake
  const handleSendTestEmail = async (e) => {
    e.preventDefault();
    if (!testRecipient.trim() || !testRecipient.includes('@')) {
      showToast('Please provide a valid recipient email address', 'error');
      return;
    }

    setTestingEmail(true);
    setTestEmailResult(null);

    try {
      const payload = {
        recipient_email: testRecipient.trim(),
        delivery_mode: emailConfig.delivery_mode || 'SMTP_GATEWAY',
        api_provider: emailConfig.api_provider || 'RESEND',
        api_endpoint: emailConfig.api_endpoint?.trim() || null,
        api_key: emailConfig.api_key ? emailConfig.api_key : null,
        smtp_host: emailConfig.smtp_host,
        smtp_port: parseInt(emailConfig.smtp_port) || 587,
        security_protocol: emailConfig.security_protocol,
        smtp_username: emailConfig.smtp_username || null,
        smtp_password: emailConfig.smtp_password ? emailConfig.smtp_password : null,
        sender_name: emailConfig.sender_name,
        sender_email: emailConfig.sender_email,
      };

      const res = await api.sendTestEmail(payload);
      if (res.ok && res.data?.data) {
        setTestEmailResult(res.data.data);
        if (res.data.data.success) {
          showToast(`Test probe delivered successfully (${res.data.data.latency_ms}ms)!`, 'success');
        } else {
          showToast(`SMTP test failed: ${res.data.data.message}`, 'error');
        }
      } else {
        const errMessage = res.data?.error?.message || res.data?.message || 'SMTP diagnostic test failed';
        setTestEmailResult({ success: false, message: errMessage });
        showToast(errMessage, 'error');
      }
    } catch (err) {
      setTestEmailResult({ success: false, message: err.message });
      showToast('Error sending test email: ' + err.message, 'error');
    } finally {
      setTestingEmail(false);
    }
  };

  // SLA handlers
  const handleOpenAddSlaRule = () => {
    setEditingRule(null);
    setRuleFormData({
      id: `SLA-RULE-0${slaRules.length + 1}`,
      name: '',
      modality: 'Ground',
      priority: 'MEDIUM',
      fleetType: 'Ground',
      cargoCategory: 'Normal',
      carrierCode: '',
      customerTier: 'Standard',
      customerExpectations: '',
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

  const handleOpenEditSlaRule = (rule) => {
    setEditingRule(rule.dbId || rule.id);
    setRuleFormData({ ...rule });
    setRuleModalOpen(true);
  };

  const handleDeleteSlaRule = async (id) => {
    const target = slaRules.find((r) => r.id === id || r.dbId === id);
    if (!target?.dbId) return;
    try {
      const res = await api.deleteSlaRule(target.dbId);
      if (res.ok) {
        setSlaRules((prev) => prev.filter((r) => r.dbId !== target.dbId));
        showToast(`SLA Rule ${target.id} deleted from PostgreSQL.`, 'info');
      } else {
        showToast(res.data?.detail || 'Failed to delete SLA rule.', 'error');
      }
    } catch (e) {
      showToast('Error deleting SLA rule.', 'error');
    }
  };

  const handleSlaRuleSubmit = async (e) => {
    e.preventDefault();
    if (!ruleFormData.id.trim() || !ruleFormData.name.trim()) {
      showToast('Please enter both an SLA rule code and name.', 'warning');
      return;
    }
    const pickupH = Number(ruleFormData.pickupDeadlineHours);
    const deliveryH = Number(ruleFormData.deliveryDeadlineHours);
    const compPct = Number(ruleFormData.targetCompliancePct);
    if (!Number.isFinite(pickupH) || pickupH <= 0 || !Number.isFinite(deliveryH) || deliveryH < pickupH) {
      showToast('Delivery deadline must be greater than or equal to pickup deadline (> 0 hrs).', 'warning');
      return;
    }
    if (!Number.isFinite(compPct) || compPct < 0 || compPct > 100) {
      showToast('Target compliance percentage must be between 0 and 100.', 'warning');
      return;
    }
    const payload = {
      rule_code: ruleFormData.id.trim(),
      name: ruleFormData.name.trim(),
      tier: ruleFormData.tier,
      modality: ruleFormData.fleetType || ruleFormData.modality,
      priority: ruleFormData.priority || 'MEDIUM',
      fleet_type: ruleFormData.fleetType || ruleFormData.modality || 'All',
      cargo_category: ruleFormData.cargoCategory || 'Normal',
      carrier_code: ruleFormData.carrierCode ? ruleFormData.carrierCode.trim() : null,
      customer_tier: ruleFormData.customerTier || 'Standard',
      customer_expectations: ruleFormData.customerExpectations || null,
      pickup_deadline_hours: Number(ruleFormData.pickupDeadlineHours) || 2.0,
      delivery_deadline_hours: Number(ruleFormData.deliveryDeadlineHours) || 24.0,
      grace_period_minutes: Number(ruleFormData.gracePeriodMinutes) || 30,
      delay_penalty_per_hour: Number(ruleFormData.delayPenaltyPerHour) || 500,
      max_penalty_cap: Number(ruleFormData.maxPenaltyCap) || 10000,
      target_compliance_pct: Number(ruleFormData.targetCompliancePct) || 98.0,
      description: ruleFormData.description || null,
    };

    try {
      if (editingRule && ruleFormData.dbId) {
        const res = await api.updateSlaRule(ruleFormData.dbId, payload);
        if (res.ok) {
          await loadSlaRules();
          showToast(`SLA Rule ${ruleFormData.id} updated in PostgreSQL.`, 'success');
          setRuleModalOpen(false);
        } else {
          showToast(res.data?.detail || 'Failed to update SLA rule.', 'error');
        }
      } else {
        const res = await api.createSlaRule(payload);
        if (res.ok) {
          await loadSlaRules();
          showToast(`SLA Rule ${ruleFormData.id} created in PostgreSQL.`, 'success');
          setRuleModalOpen(false);
        } else {
          showToast(res.data?.detail || 'Failed to create SLA rule.', 'error');
        }
      }
    } catch (err) {
      showToast('Error saving SLA rule.', 'error');
    }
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
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 9999, background: '#EEF2FF', color: '#0F172A', border: '1px solid #C7D2FE' }}>
              Enterprise Configuration
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Configure contractual breach penalties, enterprise SMTP email gateways, automated action triggers, and neural AI approval gates.
          </p>
        </div>
      </div>

      {/* 3. TAB: SLA RULES */}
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
                onClick={handleOpenAddSlaRule}
                style={{ padding: '7px 14px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Plus size={14} />
                <span>Add SLA Rule</span>
              </button>
            </div>

            <div style={{ padding: '12px 20px', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  value={slaCarrierFilter}
                  onChange={(e) => setSlaCarrierFilter(e.target.value)}
                  aria-label="Filter SLA rules by Carrier"
                  style={{
                    height: 28,
                    padding: '0 10px',
                    borderRadius: 9999,
                    border: '1px solid #CBD5E1',
                    background: '#FFFFFF',
                    color: '#0F172A',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <option value="ALL">All Carriers ({slaRules.length})</option>
                  {Array.from(
                    new Set(
                      slaRules
                        .map((r) => (r.carrierName || r.carrierCode || 'Global Baseline').trim())
                        .filter(Boolean)
                    )
                  )
                    .sort()
                    .map((carrierLabel) => {
                      const count = slaRules.filter(
                        (r) => (r.carrierName || r.carrierCode || 'Global Baseline').trim() === carrierLabel
                      ).length;
                      return (
                        <option key={carrierLabel} value={carrierLabel}>
                          {carrierLabel} ({count})
                        </option>
                      );
                    })}
                </select>
                {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setSlaPriorityFilter(p)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 9999,
                      border: slaPriorityFilter === p ? '1px solid #0F172A' : '1px solid #CBD5E1',
                      background: slaPriorityFilter === p ? '#0F172A' : '#FFFFFF',
                      color: slaPriorityFilter === p ? '#FFFFFF' : '#475569',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {p === 'ALL' ? 'All Priorities' : p}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flex: '1 1 320px', maxWidth: 460 }}>
                <input
                  type="text"
                  placeholder="Ask Carrier SLA agreement via RAG (qwen3 + gemma2)..."
                  value={slaRagQuestion}
                  onChange={(e) => setSlaRagQuestion(e.target.value)}
                  style={{ flex: 1, height: 32, padding: '0 10px', borderRadius: 9999, border: '1px solid #CBD5E1', fontSize: 11.5 }}
                />
                <button
                  type="button"
                  disabled={askingSlaRag || !slaRagQuestion.trim()}
                  onClick={async () => {
                    setAskingSlaRag(true);
                    try {
                      const res = await api.askSlaRag({ question: slaRagQuestion.trim() });
                      if (res.ok && res.data?.data) setSlaRagAnswer(res.data.data);
                      else showToast('Could not query SLA RAG.', 'error');
                    } finally {
                      setAskingSlaRag(false);
                    }
                  }}
                  style={{ height: 32, padding: '0 12px', borderRadius: 9999, border: 'none', background: '#4F46E5', color: '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  {askingSlaRag ? 'Querying...' : 'Ask RAG'}
                </button>
              </div>
            </div>

            {slaRagAnswer && (
              <div style={{ margin: '12px 20px 0', padding: '10px 14px', borderRadius: 8, background: '#EEF2FF', border: '1px solid #C7D2FE', fontSize: 12, color: '#1E1B4B' }}>
                <div style={{ fontWeight: 800, marginBottom: 4 }}>
                  SLA RAG Answer ({slaRagAnswer.embedding_model} + {slaRagAnswer.llm_model}):
                </div>
                <div style={{ whiteSpace: 'pre-wrap' }}>{slaRagAnswer.answer}</div>
              </div>
            )}

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '12px 16px' }}>Rule / Commitment</th>
                    <th style={{ padding: '12px 16px' }}>Carrier</th>
                    <th style={{ padding: '12px 16px' }}>Priority</th>
                    <th style={{ padding: '12px 16px' }}>Fleet Mode</th>
                    <th style={{ padding: '12px 16px' }}>Category</th>
                    <th style={{ padding: '12px 16px' }}>Pickup / Delivery</th>
                    <th style={{ padding: '12px 16px' }}>Grace Buffer</th>
                    <th style={{ padding: '12px 16px' }}>Delay Penalty</th>
                    <th style={{ padding: '12px 16px' }}>Compliance</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {slaRules.filter((r) => {
                    const pOk = slaPriorityFilter === 'ALL' || (r.priority || 'MEDIUM').toUpperCase() === slaPriorityFilter;
                    const cLabel = (r.carrierName || r.carrierCode || 'Global Baseline').trim();
                    const cOk = slaCarrierFilter === 'ALL' || cLabel === slaCarrierFilter;
                    return pOk && cOk;
                  }).length === 0 ? (
                    <tr>
                      <td colSpan={10} style={{ padding: '40px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                        No SLA policy rules match this filter. Click "+ Add SLA Rule" or onboard a Carrier with an SLA document.
                      </td>
                    </tr>
                  ) : (
                    slaRules
                      .filter((r) => {
                        const pOk = slaPriorityFilter === 'ALL' || (r.priority || 'MEDIUM').toUpperCase() === slaPriorityFilter;
                        const cLabel = (r.carrierName || r.carrierCode || 'Global Baseline').trim();
                        const cOk = slaCarrierFilter === 'ALL' || cLabel === slaCarrierFilter;
                        return pOk && cOk;
                      })
                      .map((r) => (
                      <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ fontWeight: 800, color: '#0F172A' }}>{r.name}</div>
                          <span style={{ fontSize: 11, color: '#64748B' }}>
                            {r.id} • {r.customerTier || r.tier}
                            {r.ragExtracted ? ' • RAG' : ''}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{ padding: '3px 9px', borderRadius: 9999, background: '#F1F5F9', color: '#0F172A', fontWeight: 700, fontSize: 11, whiteSpace: 'nowrap' }}>
                            {r.carrierName || r.carrierCode || 'Global Baseline'}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{
                            padding: '3px 8px',
                            borderRadius: 9999,
                            fontSize: 10.5,
                            fontWeight: 700,
                            background: r.priority === 'CRITICAL' ? '#FEF2F2' : r.priority === 'HIGH' ? '#FFFBEB' : '#F1F5F9',
                            color: r.priority === 'CRITICAL' ? '#B91C1C' : r.priority === 'HIGH' ? '#B45309' : '#334155',
                          }}>
                            {r.priority || 'MEDIUM'}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{ padding: '3px 8px', borderRadius: 9999, background: '#EFF6FF', fontWeight: 700, fontSize: 11, color: '#1D4ED8' }}>
                            {r.fleetType || r.modality}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{ padding: '3px 8px', borderRadius: 9999, background: r.cargoCategory === 'Cooling Chamber' ? '#ECFEFF' : '#F8FAFC', fontWeight: 600, fontSize: 11, color: r.cargoCategory === 'Cooling Chamber' ? '#0E7490' : '#334155' }}>
                            {r.cargoCategory || 'Normal'}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px', fontWeight: 600 }}>{r.pickupDeadlineHours}h / {r.deliveryDeadlineHours}h</td>
                        <td style={{ padding: '14px 16px', color: '#059669', fontWeight: 600 }}>+{r.gracePeriodMinutes} mins</td>
                        <td style={{ padding: '14px 16px', fontWeight: 700, color: '#DC2626' }}>
                          {formatCurrency(r.delayPenaltyPerHour, r.contractualCurrency || 'USD')}/hr
                          {r.approvalStatus === 'DRAFT' && (
                            <span style={{ marginLeft: 6, padding: '2px 6px', borderRadius: 4, background: '#FEF3C7', color: '#92400E', fontSize: 10, fontWeight: 700 }}>
                              DRAFT
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '14px 16px', fontWeight: 700, color: '#0F172A' }}>{r.targetCompliancePct}%</td>
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            {r.approvalStatus === 'DRAFT' && (
                              <button
                                onClick={async () => {
                                  const res = await api.approveSlaRule(r.dbId);
                                  if (res?.ok) {
                                    showToast(`SLA Rule ${r.id} approved and activated`, 'success');
                                    loadSlaRules();
                                  } else {
                                    showToast('Failed to approve SLA rule', 'error');
                                  }
                                }}
                                style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid #16A34A', background: '#F0FDF4', color: '#15803D', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                                title="Approve Draft SLA Rule (UC-05)"
                              >
                                Approve
                              </button>
                            )}
                            <button
                              onClick={() => handleOpenEditSlaRule(r)}
                              style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid #CBD5E1', background: '#FFF', cursor: 'pointer', color: '#0F172A' }}
                              title="Edit Rule"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              onClick={() => handleDeleteSlaRule(r.id)}
                              style={{ padding: '4px 8px', borderRadius: 4, border: 'none', background: '#FEE2E2', color: '#DC2626', cursor: 'pointer' }}
                              title="Delete Rule"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. TAB: EMAIL GATEWAY & ACTION TRIGGERS */}
      {tab === 'notifications' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <NotificationAdminSuite emailConfig={emailConfig} />
          {/* SECTION A: SMTP GATEWAY CONFIGURATION */}
          <div className="panel" style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                    Enterprise SMTP Email Gateway Configuration
                  </h3>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: '3px 8px',
                      borderRadius: 6,
                      background: emailConfig.is_enabled ? '#DCFCE7' : '#F1F5F9',
                      color: emailConfig.is_enabled ? '#15803D' : '#64748B',
                      border: emailConfig.is_enabled ? '1px solid #86EFAC' : '1px solid #CBD5E1',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>{emailConfig.is_enabled ? '● Gateway Active' : '○ Gateway Disabled'}</span>
                  </span>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
                  Connect your corporate SMTP relay (SendGrid, AWS SES, Office 365, Gmail) for real-time operational alerts and stakeholder notices.
                </p>
              </div>

              {/* Provider Quick-Fill Presets (Option 1 SMTP only) */}
              {emailConfig.delivery_mode !== 'HTTP_API' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', marginRight: 2 }}>Quick Presets:</span>
                  {SMTP_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        border: '1px solid #CBD5E1',
                        background: '#F8FAFC',
                        color: '#0F172A',
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.borderColor = '#0F172A')}
                      onMouseLeave={(e) => (e.currentTarget.style.borderColor = '#CBD5E1')}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleSaveEmailConfig}>
              {/* 2-Option Delivery Mode Selector */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                <button
                  type="button"
                  onClick={() => setEmailConfig({ ...emailConfig, delivery_mode: 'SMTP_GATEWAY' })}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: `2px solid ${emailConfig.delivery_mode === 'SMTP_GATEWAY' ? '#0F172A' : '#E2E8F0'}`,
                    background: emailConfig.delivery_mode === 'SMTP_GATEWAY' ? '#F8FAFC' : '#FFFFFF',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0F172A' }}>
                    Option 1: SMTP Gateway (Gmail / Custom SMTP)
                  </div>
                  <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                    Classic STARTTLS / SSL SMTP relay using host, port, username, and app password.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setEmailConfig({ ...emailConfig, delivery_mode: 'HTTP_API' })}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: `2px solid ${emailConfig.delivery_mode === 'HTTP_API' ? '#0F172A' : '#E2E8F0'}`,
                    background: emailConfig.delivery_mode === 'HTTP_API' ? '#F8FAFC' : '#FFFFFF',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: '#0F172A' }}>
                    Option 2: HTTPS Email API / Webhook (No Gmail Limit)
                  </div>
                  <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                    Send via Resend, Brevo, SendGrid REST API, or a Custom Webhook over HTTPS.
                  </div>
                </button>
              </div>

              {/* Automatic In-App Fallback Toggle */}
              <div style={{ padding: '10px 14px', background: '#EFF6FF', borderRadius: 8, border: '1px solid #BFDBFE', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#1E3A8A' }}>
                    Automatic In-App Notification Fallback
                  </div>
                  <div style={{ fontSize: 11, color: '#1E40AF' }}>
                    If external email delivery fails (e.g. Gmail 550 daily limit), automatically record an In-App Notification so alerts are never lost.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={!!emailConfig.fallback_to_in_app}
                  onChange={(e) => setEmailConfig({ ...emailConfig, fallback_to_in_app: e.target.checked })}
                  style={{ width: 18, height: 18, cursor: 'pointer' }}
                />
              </div>

              {/* Option 2: HTTPS Email API / Webhook Fields */}
              {emailConfig.delivery_mode === 'HTTP_API' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.5fr 1.5fr', gap: 14, marginBottom: 14, padding: 14, background: '#F8FAFC', borderRadius: 8, border: '1px solid #CBD5E1' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      API Provider *
                    </label>
                    <select
                      value={emailConfig.api_provider || 'RESEND'}
                      onChange={(e) => setEmailConfig({ ...emailConfig, api_provider: e.target.value })}
                      style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box', cursor: 'pointer' }}
                    >
                      <option value="RESEND">Resend (api.resend.com)</option>
                      <option value="BREVO">Brevo (api.brevo.com)</option>
                      <option value="SENDGRID">SendGrid REST API</option>
                      <option value="WEBHOOK">Custom HTTPS Webhook</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      {emailConfig.api_provider === 'WEBHOOK' ? 'Webhook URL *' : 'Custom Endpoint URL (Optional)'}
                    </label>
                    <input
                      type="url"
                      required={emailConfig.api_provider === 'WEBHOOK'}
                      value={emailConfig.api_endpoint || ''}
                      onChange={(e) => setEmailConfig({ ...emailConfig, api_endpoint: e.target.value })}
                      placeholder={emailConfig.api_provider === 'WEBHOOK' ? 'https://hooks.example.com/email' : 'Leave blank for default provider URL'}
                      style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      API Key / Bearer Token {emailConfig.api_key_configured ? '(Saved)' : ''}
                    </label>
                    <input
                      type="password"
                      value={emailConfig.api_key || ''}
                      onChange={(e) => setEmailConfig({ ...emailConfig, api_key: e.target.value })}
                      placeholder={emailConfig.api_key_configured ? '•••••••• (leave blank to keep)' : 're_xxxx / xkeysib-xxxx / SG.xxxx'}
                      style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                    />
                  </div>
                </div>
              )}

              {/* Master Gateway Toggle Switch */}
              <div style={{ padding: '12px 16px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A' }}>
                    Enable Automated Outbound Email Dispatching
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>
                    When enabled, operational disruptions, SLA breaches, and carrier claims automatically transmit real emails to designated roles.
                  </div>
                </div>
                <label style={{ position: 'relative', display: 'inline-block', width: 44, height: 24, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={emailConfig.is_enabled}
                    onChange={(e) => setEmailConfig({ ...emailConfig, is_enabled: e.target.checked })}
                    style={{ opacity: 0, width: 0, height: 0 }}
                  />
                  <span
                    style={{
                      position: 'absolute',
                      cursor: 'pointer',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      backgroundColor: emailConfig.is_enabled ? '#0F172A' : '#CBD5E1',
                      borderRadius: 24,
                      transition: '.2s',
                    }}
                  >
                    <span
                      style={{
                        position: 'absolute',
                        content: '',
                        height: 18,
                        width: 18,
                        left: emailConfig.is_enabled ? 23 : 3,
                        bottom: 3,
                        backgroundColor: '#FFFFFF',
                        borderRadius: '50%',
                        transition: '.2s',
                      }}
                    />
                  </span>
                </label>
              </div>

              {/* Option 1: SMTP Host, Port, Protocol & Credentials (hidden in HTTP_API mode) */}
              {emailConfig.delivery_mode !== 'HTTP_API' && (
                <>
                  {/* Grid 1: Host, Port, Protocol */}
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1.5fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    SMTP Host *
                  </label>
                  <input placeholder="e.g. smtp.gmail.com"
                    type="text"
                    required
                    value={emailConfig.smtp_host}
                    onChange={(e) => setEmailConfig({ ...emailConfig, smtp_host: e.target.value })}
                    placeholder="e.g. smtp.sendgrid.net"
                    style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Port *
                  </label>
                  <input placeholder="e.g. 587"
                    type="number"
                    required
                    value={emailConfig.smtp_port}
                    onChange={(e) => setEmailConfig({ ...emailConfig, smtp_port: parseInt(e.target.value) || 587 })}
                    placeholder="587"
                    style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Security Protocol *
                  </label>
                  <select
                    value={emailConfig.security_protocol}
                    onChange={(e) => setEmailConfig({ ...emailConfig, security_protocol: e.target.value })}
                    style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box', cursor: 'pointer' }}
                  >
                    <option value="STARTTLS">STARTTLS (Recommended - Port 587)</option>
                    <option value="SSL_TLS">SSL / TLS (Port 465)</option>
                    <option value="NONE">Plain / None (Local Relay - Port 25)</option>
                  </select>
                </div>
              </div>

              {/* Grid 2: Username & Password */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    SMTP Username / API Key
                  </label>
                  <input placeholder="e.g. alerts@company.com"
                    type="text"
                    value={emailConfig.smtp_username}
                    onChange={(e) => setEmailConfig({ ...emailConfig, smtp_username: e.target.value })}
                    placeholder="e.g. apikey or corporate username"
                    style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <label style={{ fontSize: 11.5, fontWeight: 700, color: '#334155' }}>
                      SMTP Password / Secret
                    </label>
                    {emailConfig.smtp_password_configured && (
                      <span style={{ fontSize: 10.5, color: '#16A34A', fontWeight: 600 }}>
                        ✓ Password stored in database
                      </span>
                    )}
                  </div>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <input placeholder="Enter SMTP password or app password"
                      type={showPassword ? 'text' : 'password'}
                      value={emailConfig.smtp_password}
                      onChange={(e) => setEmailConfig({ ...emailConfig, smtp_password: e.target.value })}
                      placeholder={emailConfig.smtp_password_configured ? '•••••••••••• (Leave blank to keep existing)' : 'Enter SMTP password or API token'}
                      style={{ width: '100%', height: 38, padding: '0 36px 0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{ position: 'absolute', right: 10, background: 'none', border: 'none', cursor: 'pointer', color: '#94A3B8' }}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>
              </div>
                </>
              )}

              {/* Grid 3: Sender Display Name, Sender Email, Reply-To */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 1fr', gap: 14, marginBottom: 18 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Sender Display Name *
                  </label>
                  <input placeholder="e.g. BRIDGES Control Tower"
                    type="text"
                    required
                    value={emailConfig.sender_name}
                    onChange={(e) => setEmailConfig({ ...emailConfig, sender_name: e.target.value })}
                    placeholder="BRIDGES Control Tower Alert"
                    style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Sender From Email *
                  </label>
                  <input placeholder="e.g. noreply@company.com"
                    type="email"
                    required
                    value={emailConfig.sender_email}
                    onChange={(e) => setEmailConfig({ ...emailConfig, sender_email: e.target.value })}
                    placeholder="alerts@controltower.corp"
                    style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Reply-To Address
                  </label>
                  <input placeholder="e.g. support@company.com (optional)"
                    type="email"
                    value={emailConfig.reply_to_email}
                    onChange={(e) => setEmailConfig({ ...emailConfig, reply_to_email: e.target.value })}
                    placeholder="support@controltower.corp"
                    style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              {/* Footer Actions */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 14, borderTop: '1px solid #E2E8F0' }}>
                <button
                  type="button"
                  onClick={() => {
                    setTestEmailResult(null);
                    setTestEmailModalOpen(true);
                  }}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 8,
                    border: '1px solid #0F172A',
                    background: '#EFF6FF',
                    color: '#0F172A',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Send size={14} />
                  <span>Send Test Email Probe</span>
                </button>

                <button
                  type="submit"
                  disabled={savingEmailConfig}
                  style={{
                    padding: '9px 22px',
                    borderRadius: 8,
                    border: 'none',
                    background: '#0F172A',
                    color: '#FFFFFF',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: savingEmailConfig ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    boxShadow: '0 2px 8px rgba(24, 33, 126, 0.2)',
                  }}
                >
                  <Server size={14} />
                  <span>{savingEmailConfig ? 'Saving Gateway...' : 'Save Gateway Configuration'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* SECTION B: ACTION-BASED EMAIL TRIGGERS MATRIX */}
          <div className="panel" style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                  Operational Action-Based Email Trigger Rules
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                  Targeted email dispatches bound to system disruptions, SLA breaches, and recovery tenders.
                </p>
              </div>
              <button
                type="button"
                onClick={loadEmailData}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: '1px solid #CBD5E1',
                  background: '#F8FAFC',
                  color: '#475569',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <RefreshCw size={13} />
                <span>Refresh Rules</span>
              </button>
            </div>

            {loadingActionRules ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                Loading action rules from PostgreSQL...
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {actionRules.map((rule) => {
                  const isCritical = rule.action_event.includes('CRITICAL');
                  const isWarning = rule.action_event.includes('HIGH') || rule.action_event.includes('BREACH') || rule.action_event.includes('CLAIM');
                  const isSuccess = rule.action_event.includes('POD') || rule.action_event.includes('RESOLVED');

                  const accentColor = isCritical ? '#DC2626' : isWarning ? '#D97706' : isSuccess ? '#16A34A' : '#0F172A';
                  const bgBadge = isCritical ? '#FEF2F2' : isWarning ? '#FEF3C7' : isSuccess ? '#DCFCE7' : '#EFF6FF';
                  const textBadge = isCritical ? '#B91C1C' : isWarning ? '#92400E' : isSuccess ? '#15803D' : '#1D4ED8';

                  return (
                    <div
                      key={rule.id}
                      style={{
                        padding: '14px 18px',
                        borderRadius: 10,
                        border: '1px solid #E2E8F0',
                        borderLeft: `4px solid ${accentColor}`,
                        background: rule.is_active ? '#FFFFFF' : '#F8FAFC',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 12,
                        opacity: rule.is_active ? 1 : 0.75,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 280 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 800,
                              padding: '2px 6px',
                              borderRadius: 4,
                              background: bgBadge,
                              color: textBadge,
                              letterSpacing: '0.4px',
                            }}
                          >
                            {rule.action_event}
                          </span>
                          <span style={{ fontSize: 14, fontWeight: 800, color: '#0F172A' }}>
                            {rule.event_label}
                          </span>
                        </div>
                        <p style={{ margin: '0 0 8px', fontSize: 11.5, color: '#64748B', lineHeight: 1.4 }}>
                          {rule.description}
                        </p>

                        {/* Recipient Roles Pills */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, color: '#475569' }}>Target Stakeholders:</span>
                          {(rule.recipient_roles || []).length > 0 ? (
                            rule.recipient_roles.map((role) => (
                              <span
                                key={role}
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  color: '#0F172A',
                                  background: '#EEF2FF',
                                  padding: '2px 7px',
                                  borderRadius: 4,
                                  border: '1px solid #C7D2FE',
                                }}
                              >
                                {role}
                              </span>
                            ))
                          ) : (
                            <span style={{ fontSize: 10.5, color: '#94A3B8', fontStyle: 'italic' }}>
                              Dynamic context recipient only
                            </span>
                          )}

                          {/* Custom CC */}
                          {(rule.custom_emails || []).length > 0 && (
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 600,
                                color: '#047857',
                                background: '#ECFDF5',
                                padding: '2px 7px',
                                borderRadius: 4,
                              }}
                            >
                              CC: {rule.custom_emails.join(', ')}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right Action Controls */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                          type="button"
                          onClick={() => setPreviewRule(rule)}
                          style={{
                            padding: '6px 12px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#334155',
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Preview Sample
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenEditRule(rule)}
                          style={{
                            padding: '6px 12px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#F8FAFC',
                            color: '#0F172A',
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <Edit2 size={12} />
                          <span>Configure</span>
                        </button>

                        {/* Toggle Active Button */}
                        <button
                          type="button"
                          onClick={() => handleToggleActionRule(rule)}
                          style={{
                            padding: '5px 12px',
                            borderRadius: 6,
                            border: 'none',
                            fontSize: 11,
                            fontWeight: 800,
                            cursor: 'pointer',
                            background: rule.is_active ? '#DCFCE7' : '#F1F5F9',
                            color: rule.is_active ? '#15803D' : '#64748B',
                            border: rule.is_active ? '1px solid #86EFAC' : '1px solid #CBD5E1',
                            minWidth: 72,
                            textAlign: 'center',
                          }}
                        >
                          {rule.is_active ? '● Active' : '○ Inactive'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'integrations' && isSystemAdmin && <IntegrationsStudioTab />}
      {tab === 'dynamic_rules' && isSystemAdmin && <OperationalRulesTab />}
      {tab === 'ai' && isSystemAdmin && <AiGovernanceTab />}
      {tab === 'database' && isSystemAdmin && <DatabaseConfigTab />}


      {/* =====================================================================
          MODAL: SEND TEST EMAIL PROBE
          ===================================================================== */}
      {testEmailModalOpen && (
        <Modal
          isOpen={testEmailModalOpen}
          onClose={() => setTestEmailModalOpen(false)}
          title="Diagnostic SMTP Connection & Test Email Probe"
        >
          <form onSubmit={handleSendTestEmail} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12, color: '#64748B', lineHeight: 1.5 }}>
              Executes an immediate live socket connection, TLS/SSL handshake, authentication challenge, and MIME dispatch to test your configuration parameters.
            </p>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Target Test Recipient Email Address *
              </label>
              <input placeholder="e.g. admin@company.com"
                type="email"
                required
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="operator@controltower.corp"
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ background: '#F8FAFC', padding: 10, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 11.5, color: '#475569' }}>
              <div>
                <strong>Delivery Target:</strong>{' '}
                {emailConfig.delivery_mode === 'HTTP_API'
                  ? `HTTPS Email API (${emailConfig.api_provider || 'RESEND'})${emailConfig.api_endpoint ? ` — ${emailConfig.api_endpoint}` : ''}`
                  : `${emailConfig.smtp_host}:${emailConfig.smtp_port} (${emailConfig.security_protocol})`}
              </div>
              <div><strong>Sender Identity:</strong> {emailConfig.sender_name} &lt;{emailConfig.sender_email}&gt;</div>
            </div>

            {testEmailResult && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  backgroundColor: testEmailResult.success ? '#ECFDF5' : '#FEF2F2',
                  border: testEmailResult.success ? '1px solid #6EE7B7' : '1px solid #FCA5A5',
                  color: testEmailResult.success ? '#065F46' : '#B91C1C',
                  fontSize: 12,
                  lineHeight: 1.45,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 2 }}>
                  {testEmailResult.success ? <Check size={14} /> : <X size={14} />}
                  <span>{testEmailResult.success ? 'Handshake Succeeded' : 'Handshake Failed'}</span>
                  {testEmailResult.latency_ms && (
                    <span style={{ fontSize: 10.5, opacity: 0.85 }}>({testEmailResult.latency_ms}ms)</span>
                  )}
                </div>
                <div>{testEmailResult.message}</div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setTestEmailModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                Close
              </button>
              <button
                type="submit"
                disabled={testingEmail}
                style={{
                  padding: '8px 18px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#0F172A',
                  color: '#FFFFFF',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: testingEmail ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Send size={13} />
                <span>{testingEmail ? 'Executing Socket Probe...' : 'Execute Test Probe'}</span>
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: EDIT ACTION-BASED EMAIL RULE
          ===================================================================== */}
      {editRuleModalOpen && editingActionRule && (
        <Modal
          isOpen={editRuleModalOpen}
          onClose={() => setEditRuleModalOpen(false)}
          title={`Configure Trigger: ${editingActionRule.event_label}`}
        >
          <form onSubmit={handleSaveActionRule} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ padding: '10px 12px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong style={{ fontSize: 12, color: '#0F172A' }}>Action Trigger Active</strong>
                <div style={{ fontSize: 11, color: '#64748B' }}>When unchecked, emails will not be sent for this event.</div>
              </div>
              <input
                type="checkbox"
                checked={ruleFormState.is_active}
                onChange={(e) => setRuleFormState({ ...ruleFormState, is_active: e.target.checked })}
                style={{ width: 18, height: 18, accentColor: '#0F172A', cursor: 'pointer' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                Target Recipient Enterprise Roles
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, background: '#F8FAFC', padding: 10, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                {AVAILABLE_ROLES.map((role) => {
                  const isChecked = ruleFormState.recipient_roles.includes(role);
                  return (
                    <label key={role} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          const updated = e.target.checked
                            ? [...ruleFormState.recipient_roles, role]
                            : ruleFormState.recipient_roles.filter((r) => r !== role);
                          setRuleFormState({ ...ruleFormState, recipient_roles: updated });
                        }}
                        style={{ accentColor: '#0F172A' }}
                      />
                      <span>{role}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Static Custom Carbon-Copy (CC) Emails (Comma-separated)
              </label>
              <input placeholder="e.g. ops@company.com, lead@company.com"
                type="text"
                value={ruleFormState.custom_emails}
                onChange={(e) => setRuleFormState({ ...ruleFormState, custom_emails: e.target.value })}
                placeholder="ops-desk@controltower.corp, duty-lead@partner.com"
                style={{ width: '100%', height: 36, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: '#334155' }}>
                  Subject Template *
                </label>
                <span style={{ fontSize: 10.5, color: '#64748B' }}>
                  Supported: {'{shipmentId}'}, {'{carrierName}'}, {'{exceptionTitle}'}
                </span>
              </div>
              <input placeholder="e.g. [ALERT] Exception on {{shipment_ref}}"
                type="text"
                required
                value={ruleFormState.subject_template}
                onChange={(e) => setRuleFormState({ ...ruleFormState, subject_template: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12, fontFamily: 'monospace', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Body Excerpt Template *
              </label>
              <textarea placeholder="Enter email notification body template..."
                rows={4}
                required
                value={ruleFormState.body_template}
                onChange={(e) => setRuleFormState({ ...ruleFormState, body_template: e.target.value })}
                style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12, resize: 'vertical', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setEditRuleModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 18px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Save Action Rule
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* =====================================================================
          MODAL: PREVIEW SAMPLE INTERPOLATED EMAIL
          ===================================================================== */}
      {previewRule && (
        <Modal
          isOpen={!!previewRule}
          onClose={() => setPreviewRule(null)}
          title={`Email Preview: ${previewRule.event_label}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Mock Email Client Window */}
            <div style={{ border: '1px solid #CBD5E1', borderRadius: 10, overflow: 'hidden', background: '#FFFFFF', boxShadow: '0 4px 12px rgba(0,0,0,0.06)' }}>
              {/* Email Envelope Bar */}
              <div style={{ background: '#F1F5F9', padding: '10px 14px', borderBottom: '1px solid #E2E8F0', fontSize: 11.5 }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 3 }}>
                  <strong style={{ color: '#64748B', width: 45 }}>From:</strong>
                  <span style={{ color: '#0F172A' }}>{emailConfig.sender_name} &lt;{emailConfig.sender_email}&gt;</span>
                </div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 3 }}>
                  <strong style={{ color: '#64748B', width: 45 }}>To:</strong>
                  <span style={{ color: '#0F172A' }}>
                    {(previewRule.recipient_roles || []).length > 0
                      ? previewRule.recipient_roles.map((r) => `${r.toLowerCase()}@partner.com`).join(', ')
                      : 'carrier.dispatch@apex.com'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <strong style={{ color: '#64748B', width: 45 }}>Subject:</strong>
                  <span style={{ color: '#0F172A', fontWeight: 700 }}>
                    {previewRule.subject_template
                      .replace('{shipmentId}', 'MDX-SHP-1001')
                      .replace('{carrierName}', 'Apex Intermodal Freight')
                      .replace('{exceptionTitle}', 'Critical Cold-Chain Thermal Alert')
                      .replace('{claimId}', 'CLM-2026-089')}
                  </span>
                </div>
              </div>

              {/* Rendered Body Preview */}
              <div style={{ padding: 20, background: '#FFFFFF' }}>
                <div style={{ background: '#0F172A', padding: '12px 18px', borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <div style={{ color: '#FFF', fontWeight: 800, fontSize: 14 }}>BRIDGES <span style={{ fontSize: 10, color: '#94A3B8' }}>Shipment Exception Control Tower</span></div>
                  <span style={{ padding: '2px 8px', borderRadius: 4, background: '#FEF2F2', color: '#B91C1C', fontSize: 10, fontWeight: 800 }}>
                    {previewRule.action_event}
                  </span>
                </div>

                <div style={{ fontSize: 13, lineHeight: 1.5, color: '#334155', marginBottom: 16 }}>
                  {previewRule.body_template
                    .replace('{shipmentId}', 'MDX-SHP-1001')
                    .replace('{carrierName}', 'Apex Intermodal Freight')
                    .replace('{financialImpact}', '$125,000.00')
                    .replace('{approvedETA}', 'Nov 24, 2026 - 02:30 PM CST')
                    .replace('{claimId}', 'CLM-2026-089')
                    .replace('{roleName}', 'Dispatcher / Planner')}
                </div>

                <div style={{ background: '#F8FAFC', padding: 10, borderRadius: 6, border: '1px solid #E2E8F0', marginBottom: 16, fontSize: 11.5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                    <span style={{ color: '#64748B' }}>Shipment Identifier:</span>
                    <strong>MDX-SHP-1001</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                    <span style={{ color: '#64748B' }}>Carrier Partner:</span>
                    <strong>Apex Intermodal Freight</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}>
                    <span style={{ color: '#64748B' }}>Transit Corridor:</span>
                    <strong>Chicago DC &rarr; Dallas Hub (I-55 / I-30)</strong>
                  </div>
                </div>

                <div style={{ textAlign: 'center', marginBottom: 12 }}>
                  <span style={{ display: 'inline-block', padding: '9px 20px', background: '#0F172A', color: '#FFF', fontSize: 12, fontWeight: 700, borderRadius: 6 }}>
                    Launch Operational Workspace &rarr;
                  </span>
                </div>

                <div style={{ fontSize: 9.5, color: '#94A3B8', borderTop: '1px solid #F1F5F9', paddingTop: 8, textAlign: 'center' }}>
                  Tamper-evident regulatory ledger adhering to SOC 2 Type II and HIPAA cold-chain compliance standards.
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setPreviewRule(null)}
                style={{ padding: '8px 16px', borderRadius: 8, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Add / Edit SLA Rule Modal */}
      <Modal
        isOpen={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title={editingRule ? `Edit SLA Rule (${editingRule})` : 'Add New SLA Rule'}
      >
        <form onSubmit={handleSlaRuleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Rule Name *</label>
            <input placeholder="e.g. Cold-Chain Critical SLA"
              type="text"
              required
              value={ruleFormData.name}
              onChange={(e) => setRuleFormData({ ...ruleFormData, name: e.target.value })}
              placeholder="e.g. Critical Cold-Chain Biopharma"
              style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Priority</label>
              <select
                value={ruleFormData.priority || 'MEDIUM'}
                onChange={(e) => setRuleFormData({ ...ruleFormData, priority: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              >
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Fleet Mode</label>
              <select
                value={ruleFormData.fleetType || ruleFormData.modality || 'Ground'}
                onChange={(e) => setRuleFormData({ ...ruleFormData, fleetType: e.target.value, modality: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              >
                <option value="Ground">Ground (Road &amp; Rail)</option>
                <option value="Air">Air (Air Cargo)</option>
                <option value="Water">Water (Ocean / Sea)</option>
                <option value="All">All Modes</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Cargo Category</label>
              <select
                value={ruleFormData.cargoCategory || 'Normal'}
                onChange={(e) => setRuleFormData({ ...ruleFormData, cargoCategory: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              >
                <option value="Cooling Chamber">Cooling Chamber</option>
                <option value="Normal">Normal</option>
                <option value="Cold-Chain">Cold-Chain</option>
                <option value="Hazardous">Hazardous</option>
                <option value="Fragile">Fragile</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Pickup SLA (Hours)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={ruleFormData.pickupDeadlineHours}
                onChange={(e) => setRuleFormData({ ...ruleFormData, pickupDeadlineHours: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Delivery SLA (Hours)</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={ruleFormData.deliveryDeadlineHours}
                onChange={(e) => setRuleFormData({ ...ruleFormData, deliveryDeadlineHours: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Grace Buffer (Min)</label>
              <input placeholder="e.g. 30"
                type="number"
                value={ruleFormData.gracePeriodMinutes}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setRuleFormData({ ...ruleFormData, gracePeriodMinutes: Number.isNaN(val) ? 0 : Math.max(0, val) });
                }}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Customer Tier / Expectation</label>
              <select
                value={ruleFormData.customerTier || 'Standard'}
                onChange={(e) => setRuleFormData({ ...ruleFormData, customerTier: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              >
                <option value="Tier 1 Strategic">Tier 1 Strategic</option>
                <option value="Enterprise">Enterprise</option>
                <option value="Standard">Standard</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Carrier Code (Optional)</label>
              <input
                type="text"
                placeholder="e.g. BD-001 (leave blank for global)"
                value={ruleFormData.carrierCode || ''}
                onChange={(e) => setRuleFormData({ ...ruleFormData, carrierCode: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Penalty Rate ($/hr)</label>
              <input placeholder="e.g. 150"
                type="number"
                value={ruleFormData.delayPenaltyPerHour}
                onChange={(e) => setRuleFormData({ ...ruleFormData, delayPenaltyPerHour: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Compliance Target (%)</label>
              <input placeholder="e.g. 98.5"
                type="number"
                step="0.1"
                value={ruleFormData.targetCompliancePct}
                onChange={(e) => setRuleFormData({ ...ruleFormData, targetCompliancePct: parseFloat(e.target.value) || 98.0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Description</label>
            <textarea placeholder="Describe the SLA threshold and escalation policy..."
              rows={2}
              value={ruleFormData.description}
              onChange={(e) => setRuleFormData({ ...ruleFormData, description: e.target.value })}
              style={{ width: '100%', padding: '6px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button
              type="button"
              onClick={() => setRuleModalOpen(false)}
              style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#F1F5F9', color: '#334155', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              {editingRule ? 'Save Rule' : 'Create Rule'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
