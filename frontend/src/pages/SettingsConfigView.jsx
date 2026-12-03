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
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';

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
      else if (initialTab.includes('ai') && isSystemAdmin) setTab('ai');
      else if ((initialTab.includes('db') || initialTab.includes('database')) && isSystemAdmin) setTab('database');
    }
  }, [initialTab, isSystemAdmin]);

  // SLA Rules State (100% PostgreSQL-backed)
  const [slaRules, setSlaRules] = useState([]);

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
            pickupDeadlineHours: r.pickup_deadline_hours,
            deliveryDeadlineHours: r.delivery_deadline_hours,
            gracePeriodMinutes: r.grace_period_minutes,
            delayPenaltyPerHour: r.delay_penalty_per_hour,
            maxPenaltyCap: r.max_penalty_cap,
            targetCompliancePct: r.target_compliance_pct,
            description: r.description || '',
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

  // AI Configuration State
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

  // =========================================================================
  // EMAIL GATEWAY & ACTION-BASED EMAIL RULES STATE
  // =========================================================================
  const [emailConfig, setEmailConfig] = useState({
    id: null,
    is_enabled: false,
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
    setSavingEmailConfig(true);
    try {
      const payload = {
        is_enabled: emailConfig.is_enabled,
        smtp_host: emailConfig.smtp_host,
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
        showToast('SMTP Gateway configuration saved successfully!', 'success');
        if (emailConfig.smtp_password) {
          setEmailConfig((prev) => ({ ...prev, smtp_password: '', smtp_password_configured: true }));
        }
      } else {
        showToast(res.data?.error?.message || 'Failed to save SMTP configuration', 'error');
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
    if (!ruleFormData.name.trim()) {
      showToast('Please enter an SLA rule name.', 'error');
      return;
    }
    const payload = {
      rule_code: ruleFormData.id.trim(),
      name: ruleFormData.name.trim(),
      tier: ruleFormData.tier,
      modality: ruleFormData.modality,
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

  // AI handlers
  const loadAiConfig = async () => {
    if (!isSystemAdmin) return;
    setLoadingAiConfig(true);
    try {
      const res = await api.getAiConfig();
      if (res.ok && res.data?.data) {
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
      setLoadingAiConfig(false);
    }
  };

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

  // DATABASE CONFIGURATION STATE (System Admin Only - Encrypted at Rest)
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

  const loadDatabaseConfig = async () => {
    if (!isSystemAdmin) return;
    setLoadingDbConfig(true);
    try {
      const res = await api.getDatabaseConfig();
      if (res.ok && res.data?.data) {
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
      setLoadingDbConfig(false);
    }
  };

  useEffect(() => {
    if (isSystemAdmin) {
      loadDatabaseConfig();
      loadAiConfig();
    }
  }, [isSystemAdmin]);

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
    } catch (e) {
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
    } catch (e) {
      showToast('Network error saving database configuration.', 'error');
    } finally {
      setSavingDbConfig(false);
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

      {/* 2. Sub-Tabs */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', background: '#FFFFFF', padding: '6px 10px', borderRadius: 16, border: '1px solid #E2E8F0' }}>
        {[
          { id: 'sla_rules', label: 'SLA Rules & Breach Tariffs', icon: <Clock size={14} /> },
          { id: 'notifications', label: 'Email Gateway & Action Triggers', icon: <Mail size={14} /> },
          ...(isSystemAdmin
            ? [
                { id: 'ai', label: 'AI Engine & Human Approval Gates', icon: <Bot size={14} /> },
                { id: 'database', label: 'Database Configuration', icon: <Database size={14} /> },
              ]
            : []),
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
              background: tab === t.id ? '#0F172A' : 'transparent',
              color: tab === t.id ? '#FFFFFF' : '#64748B',
              transition: 'all 0.15s ease',
            }}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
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

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '12px 16px' }}>Rule Identifier</th>
                    <th style={{ padding: '12px 16px' }}>Modality</th>
                    <th style={{ padding: '12px 16px' }}>Pickup SLA</th>
                    <th style={{ padding: '12px 16px' }}>Delivery SLA</th>
                    <th style={{ padding: '12px 16px' }}>Grace Buffer</th>
                    <th style={{ padding: '12px 16px' }}>Delay Penalty</th>
                    <th style={{ padding: '12px 16px' }}>Compliance Target</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {slaRules.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ padding: '40px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                        No SLA policy rules configured in database. Click "+ Add SLA Rule" to create a policy.
                      </td>
                    </tr>
                  ) : (
                    slaRules.map((r) => (
                      <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '14px 16px' }}>
                          <div style={{ fontWeight: 800, color: '#0F172A' }}>{r.name}</div>
                          <span style={{ fontSize: 11, color: '#64748B' }}>{r.id} • {r.tier}</span>
                        </td>
                        <td style={{ padding: '14px 16px' }}>
                          <span style={{ padding: '3px 8px', borderRadius: 4, background: '#F1F5F9', fontWeight: 600, color: '#334155' }}>
                            {r.modality}
                          </span>
                        </td>
                        <td style={{ padding: '14px 16px', fontWeight: 600 }}>{r.pickupDeadlineHours}h</td>
                        <td style={{ padding: '14px 16px', fontWeight: 600 }}>{r.deliveryDeadlineHours}h</td>
                        <td style={{ padding: '14px 16px', color: '#059669', fontWeight: 600 }}>+{r.gracePeriodMinutes} mins</td>
                        <td style={{ padding: '14px 16px', fontWeight: 700, color: '#DC2626' }}>${r.delayPenaltyPerHour}/hr</td>
                        <td style={{ padding: '14px 16px', fontWeight: 700, color: '#0F172A' }}>{r.targetCompliancePct}%</td>
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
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

              {/* Provider Quick-Fill Presets */}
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
            </div>

            <form onSubmit={handleSaveEmailConfig}>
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

      {/* 5. TAB: AI APPROVAL & GOVERNANCE */}
      {tab === 'ai' && isSystemAdmin && (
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
                <input placeholder="e.g. 6"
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
      )}

      {/* =====================================================================
          6. TAB: SYSTEM ADMIN DATABASE CONFIGURATION (ENCRYPTED AT REST)
          ===================================================================== */}
      {tab === 'database' && isSystemAdmin && (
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
                        <input placeholder="e.g. 5432"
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
                        <input placeholder="e.g. postgres"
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
                        <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                          Pool Size
                        </label>
                        <input placeholder="e.g. 10"
                          type="number"
                          min="1"
                          max="100"
                          value={dbConfig.pool_size}
                          onChange={(e) => setDbConfig({ ...dbConfig, pool_size: e.target.value })}
                          style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                          Max Overflow
                        </label>
                        <input placeholder="e.g. 20"
                          type="number"
                          min="0"
                          max="200"
                          value={dbConfig.max_overflow}
                          onChange={(e) => setDbConfig({ ...dbConfig, max_overflow: e.target.value })}
                          style={{ width: '100%', height: 38, padding: '0 12px', fontSize: 12.5 }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                          Pool Timeout (Seconds)
                        </label>
                        <input placeholder="e.g. 30"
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
      )}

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
              <div><strong>Gateway Target:</strong> {emailConfig.smtp_host}:{emailConfig.smtp_port} ({emailConfig.security_protocol})</div>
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
              <input placeholder="e.g. 30"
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
