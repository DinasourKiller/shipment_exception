import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  Eye,
  FileCode2,
  Megaphone,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';

const SUB_TABS = [
  { id: 'overview', label: 'Operations Dashboard', icon: BarChart3 },
  { id: 'deliveries', label: 'Deliveries & Dead Letters', icon: Activity },
  { id: 'templates', label: 'Versioned Templates', icon: FileCode2 },
  { id: 'broadcast', label: 'Broadcasts', icon: Megaphone },
  { id: 'escalations', label: 'SLA Escalation Policies', icon: ShieldCheck },
];

export default function NotificationAdminSuite({ emailConfig }) {
  const { showToast } = useToast();
  const [subTab, setSubTab] = useState('overview');
  const [stats, setStats] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [deadLetters, setDeadLetters] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(false);

  // Template Draft Form
  const [tplForm, setTplForm] = useState({
    template_key: 'EXCEPTION_ALERT',
    channel: 'EMAIL',
    role_scope: 'ALL',
    locale: 'en',
    subject_template: '[{{severity}}] Exception on {{shipment_number}}',
    body_template: 'Exception {{exception_reference}} ({{exception_type}}) requires {{required_action}}.',
  });
  const [tplPreview, setTplPreview] = useState(null);

  // Broadcast Form
  const [bcForm, setBcForm] = useState({
    title: '',
    message: '',
    priority: 'MEDIUM',
    audience_type: 'GLOBAL',
    target_roles: 'Control Tower Analyst',
    carrier_code: '',
    customer_email: '',
    scheduled_at: '',
    expires_at: '',
  });
  const [bcPreview, setBcPreview] = useState(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAdminNotificationStats();
      if (res.ok && res.data) setStats(res.data?.data || res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDeliveriesAndDL = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, dlRes] = await Promise.all([api.getAdminDeliveries(1, 25), api.getDeadLetters()]);
      if (dRes.ok && dRes.data) setDeliveries((dRes.data?.data || dRes.data)?.items || []);
      if (dlRes.ok && dlRes.data) setDeadLetters(dlRes.data?.data || dlRes.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getNotificationTemplates();
      if (res.ok && res.data) setTemplates(res.data?.data || res.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getEscalationPolicies();
      if (res.ok && res.data) setPolicies(res.data?.data || res.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === 'overview') loadOverview();
    else if (subTab === 'deliveries') loadDeliveriesAndDL();
    else if (subTab === 'templates') loadTemplates();
    else if (subTab === 'escalations') loadPolicies();
  }, [subTab, loadOverview, loadDeliveriesAndDL, loadTemplates, loadPolicies]);

  const handleCreateTemplate = async () => {
    const res = await api.createNotificationTemplate(tplForm);
    if (res.ok) {
      showToast('Draft template version created.', 'success');
      loadTemplates();
    } else {
      showToast(res.error || 'Failed to create template.', 'error');
    }
  };

  const handlePreviewTemplate = async () => {
    const res = await api.previewNotificationTemplate({
      subject_template: tplForm.subject_template,
      body_template: tplForm.body_template,
      channel: tplForm.channel,
      variables: {
        shipment_number: 'TRK-2026-001',
        exception_reference: 'EXC-8812',
        exception_type: 'WEATHER_DISRUPTION',
        severity: 'HIGH',
        required_action: 'Review recovery proposal',
      },
    });
    if (res.ok && res.data) {
      setTplPreview(res.data?.data || res.data);
    } else {
      showToast(res.error || 'Template validation failed.', 'error');
    }
  };

  const handlePreviewBroadcast = async () => {
    const res = await api.previewBroadcastAudience({
      audience_type: bcForm.audience_type,
      target_roles: bcForm.target_roles.split(',').map((s) => s.trim()).filter(Boolean),
      carrier_code: bcForm.carrier_code || null,
      customer_email: bcForm.customer_email || null,
    });
    if (res.ok && res.data) {
      setBcPreview(res.data?.data || res.data);
    } else {
      showToast(res.error || 'Audience preview failed.', 'error');
    }
  };

  const handleSendBroadcast = async () => {
    if (!bcForm.title.trim() || !bcForm.message.trim()) {
      showToast('Broadcast title and message are required.', 'error');
      return;
    }
    const res = await api.sendAdminBroadcast({
      title: bcForm.title,
      message: bcForm.message,
      priority: bcForm.priority,
      audience_type: bcForm.audience_type,
      target_roles: bcForm.target_roles.split(',').map((s) => s.trim()).filter(Boolean),
      carrier_code: bcForm.carrier_code || null,
      customer_email: bcForm.customer_email || null,
      scheduled_at: bcForm.scheduled_at ? new Date(bcForm.scheduled_at).toISOString() : null,
      expires_at: bcForm.expires_at ? new Date(bcForm.expires_at).toISOString() : null,
    });
    if (res.ok) {
      showToast('Broadcast announcement processed.', 'success');
      setBcForm({ ...bcForm, title: '', message: '' });
      setBcPreview(null);
    } else {
      showToast(res.error || 'Broadcast failed.', 'error');
    }
  };

  return (
    <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
            Notification Operations, Failover &amp; Governance Suite
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
            Gateway Health: <strong>{emailConfig?.provider_health_status || 'HEALTHY'}</strong>
            {emailConfig?.last_success_at ? ` • Last Success: ${new Date(emailConfig.last_success_at).toLocaleString()}` : ''}
            {emailConfig?.last_failure_reason ? ` • Last Error: ${emailConfig.last_failure_reason}` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {SUB_TABS.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 11px',
                  borderRadius: 8,
                  border: active ? '1px solid #0F172A' : '1px solid #E2E8F0',
                  background: active ? '#0F172A' : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#475569',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Icon size={13} /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. Operations Dashboard */}
      {subTab === 'overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
          {loading || !stats ? (
            <div style={{ fontSize: 12.5, color: '#64748B' }}>Loading delivery statistics...</div>
          ) : (
            [
              ['Total Notifications', stats.total_notifications, '#0F172A'],
              ['Pending Jobs', stats.pending_delivery_jobs, '#2563EB'],
              ['Accepted by Provider', stats.accepted_deliveries, '#0284C7'],
              ['Confirmed Inbox', stats.confirmed_deliveries, '#16A34A'],
              ['Failed / Bounced', stats.failed_deliveries, '#DC2626'],
              ['Suppressed', stats.suppressed_deliveries, '#64748B'],
              ['Retry Queue', stats.retry_queue_count, '#D97706'],
              ['Dead Letters', stats.dead_letter_count, '#B91C1C'],
              ['Delivery Success Rate', `${stats.delivery_success_rate_pct}%`, '#0F172A'],
            ].map(([lbl, val, col]) => (
              <div key={lbl} style={{ padding: 14, borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>{lbl}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: col, marginTop: 4 }}>{val}</div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 2. Deliveries & Dead Letters */}
      {subTab === 'deliveries' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <strong style={{ fontSize: 13, color: '#0F172A' }}>Recent Delivery Jobs &amp; Provider Responses</strong>
              <button onClick={loadDeliveriesAndDL} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 11.5, cursor: 'pointer' }}>
                <RefreshCw size={12} /> Refresh
              </button>
            </div>
            <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead style={{ background: '#F8FAFC' }}>
                  <tr>
                    <th style={{ padding: 8, textAlign: 'left' }}>Channel / Provider</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Destination</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Status</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Attempts</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Provider Msg ID</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Failure Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.length === 0 ? (
                    <tr><td colSpan={6} style={{ padding: 16, textAlign: 'center', color: '#94A3B8' }}>No delivery records found.</td></tr>
                  ) : deliveries.map((d) => (
                    <tr key={d.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                      <td style={{ padding: 8 }}>{d.channel} / {d.provider || 'N/A'}</td>
                      <td style={{ padding: 8 }}>{d.external_destination || 'In-App User'}</td>
                      <td style={{ padding: 8, fontWeight: 700 }}>{d.delivery_status}</td>
                      <td style={{ padding: 8 }}>{d.attempt_count}</td>
                      <td style={{ padding: 8, fontFamily: 'monospace', fontSize: 11 }}>{d.provider_message_id || '—'}</td>
                      <td style={{ padding: 8, color: '#B91C1C' }}>{d.failure_reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <strong style={{ fontSize: 13, color: '#B91C1C', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <AlertOctagon size={14} /> Dead Letter Queue
            </strong>
            <div style={{ overflowX: 'auto', border: '1px solid #FECACA', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead style={{ background: '#FEF2F2' }}>
                  <tr>
                    <th style={{ padding: 8, textAlign: 'left' }}>Source / Event</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Classification</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Attempts</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Failure Reason</th>
                    <th style={{ padding: 8, textAlign: 'left' }}>Replay Status</th>
                    <th style={{ padding: 8, textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {deadLetters.length === 0 ? (
                    <tr><td colSpan={6} style={{ padding: 16, textAlign: 'center', color: '#94A3B8' }}>No dead letter records.</td></tr>
                  ) : deadLetters.map((dl) => (
                    <tr key={dl.id} style={{ borderTop: '1px solid #FEE2E2' }}>
                      <td style={{ padding: 8 }}>{dl.source_type} / {dl.event_type || 'N/A'}</td>
                      <td style={{ padding: 8 }}>{dl.error_classification || 'EXHAUSTED'}</td>
                      <td style={{ padding: 8 }}>{dl.attempt_count}</td>
                      <td style={{ padding: 8 }}>{dl.failure_reason}</td>
                      <td style={{ padding: 8, fontWeight: 700 }}>{dl.replay_status}</td>
                      <td style={{ padding: 8, textAlign: 'right' }}>
                        {dl.replay_status === 'PENDING_REVIEW' && (
                          <button
                            onClick={async () => {
                              const res = await api.replayDeadLetter(dl.id, 'Admin UI Replay');
                              if (res.ok) {
                                showToast('Dead letter replay processed.', 'success');
                                loadDeliveriesAndDL();
                              } else {
                                showToast(res.error || 'Replay failed.', 'error');
                              }
                            }}
                            style={{ padding: '4px 10px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFF', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                          >
                            Replay
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. Versioned Templates */}
      {subTab === 'templates' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <input value={tplForm.template_key} onChange={(e) => setTplForm({ ...tplForm, template_key: e.target.value })} placeholder="Template Key" style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
            <select value={tplForm.channel} onChange={(e) => setTplForm({ ...tplForm, channel: e.target.value })} style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}>
              <option value="EMAIL">EMAIL</option>
              <option value="IN_APP">IN_APP</option>
            </select>
            <input value={tplForm.role_scope} onChange={(e) => setTplForm({ ...tplForm, role_scope: e.target.value })} placeholder="Role Scope (ALL, Carrier, Customer)" style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
            <input value={tplForm.locale} onChange={(e) => setTplForm({ ...tplForm, locale: e.target.value })} placeholder="Locale (en)" style={{ padding: '7px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
          </div>
          <input value={tplForm.subject_template} onChange={(e) => setTplForm({ ...tplForm, subject_template: e.target.value })} placeholder="Subject template ({{variable}})" style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
          <textarea rows={3} value={tplForm.body_template} onChange={(e) => setTplForm({ ...tplForm, body_template: e.target.value })} placeholder="Body template ({{variable}})" style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={handlePreviewTemplate} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <Eye size={13} /> Safe Preview
            </button>
            <button onClick={handleCreateTemplate} style={{ padding: '7px 14px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              Save Draft Version
            </button>
          </div>
          {tplPreview && (
            <div style={{ padding: 12, borderRadius: 8, background: '#F8FAFC', border: '1px solid #CBD5E1', fontSize: 12 }}>
              <div><strong>Preview Subject:</strong> {tplPreview.subject}</div>
              <div style={{ marginTop: 4 }}><strong>Preview Body:</strong> {tplPreview.body}</div>
            </div>
          )}

          <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: 8 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead style={{ background: '#F8FAFC' }}>
                <tr>
                  <th style={{ padding: 8, textAlign: 'left' }}>Key / Channel</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Role / Locale</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Version</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Status</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id} style={{ borderTop: '1px solid #F1F5F9' }}>
                    <td style={{ padding: 8 }}>{t.template_key} ({t.channel})</td>
                    <td style={{ padding: 8 }}>{t.role_scope} / {t.locale}</td>
                    <td style={{ padding: 8 }}>v{t.version}</td>
                    <td style={{ padding: 8, fontWeight: 700 }}>{t.status}</td>
                    <td style={{ padding: 8, textAlign: 'right', display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                      {t.status === 'DRAFT' && (
                        <button onClick={async () => { await api.publishNotificationTemplate(t.id); showToast('Template published.', 'success'); loadTemplates(); }} style={{ padding: '4px 9px', borderRadius: 6, border: 'none', background: '#16A34A', color: '#FFF', fontSize: 11, cursor: 'pointer' }}>
                          Publish
                        </button>
                      )}
                      {t.status === 'ARCHIVED' && (
                        <button onClick={async () => { await api.restoreNotificationTemplate(t.id); showToast('Version restored & published.', 'success'); loadTemplates(); }} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 11, cursor: 'pointer' }}>
                          <RotateCcw size={11} /> Restore
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Broadcasts */}
      {subTab === 'broadcast' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 740 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <select value={bcForm.audience_type} onChange={(e) => setBcForm({ ...bcForm, audience_type: e.target.value })} style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}>
              <option value="GLOBAL">Global Announcement</option>
              <option value="ROLE">Role-Specific</option>
              <option value="CARRIER">Carrier-Specific</option>
              <option value="CUSTOMER">Customer-Specific</option>
            </select>
            <select value={bcForm.priority} onChange={(e) => setBcForm({ ...bcForm, priority: e.target.value })} style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}>
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </select>
            {bcForm.audience_type === 'ROLE' && (
              <input value={bcForm.target_roles} onChange={(e) => setBcForm({ ...bcForm, target_roles: e.target.value })} placeholder="Roles (comma separated)" style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
            )}
            {bcForm.audience_type === 'CARRIER' && (
              <input value={bcForm.carrier_code} onChange={(e) => setBcForm({ ...bcForm, carrier_code: e.target.value })} placeholder="Carrier Code" style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
            )}
            {bcForm.audience_type === 'CUSTOMER' && (
              <input value={bcForm.customer_email} onChange={(e) => setBcForm({ ...bcForm, customer_email: e.target.value })} placeholder="Customer Email" style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
            )}
          </div>
          <input value={bcForm.title} onChange={(e) => setBcForm({ ...bcForm, title: e.target.value })} placeholder="Announcement Title" style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
          <textarea rows={3} value={bcForm.message} onChange={(e) => setBcForm({ ...bcForm, message: e.target.value })} placeholder="Announcement Message" style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11, color: '#64748B', marginBottom: 3 }}>Scheduled At (Optional)</label>
              <input type="datetime-local" value={bcForm.scheduled_at} onChange={(e) => setBcForm({ ...bcForm, scheduled_at: e.target.value })} style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, color: '#64748B', marginBottom: 3 }}>Expires At (Optional)</label>
              <input type="datetime-local" value={bcForm.expires_at} onChange={(e) => setBcForm({ ...bcForm, expires_at: e.target.value })} style={{ width: '100%', padding: '7px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={handlePreviewBroadcast} style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              Preview Audience
            </button>
            <button onClick={handleSendBroadcast} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFF', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              <Send size={13} /> Dispatch Announcement
            </button>
          </div>
          {bcPreview && (
            <div style={{ padding: 10, borderRadius: 8, background: '#EFF6FF', border: '1px solid #BFDBFE', fontSize: 12, color: '#1E3A8A' }}>
              Resolves to <strong>{bcPreview.recipient_count}</strong> active recipient(s){bcPreview.sample_emails?.length ? `: ${bcPreview.sample_emails.join(', ')}` : ''}.
            </div>
          )}
        </div>
      )}

      {/* 5. SLA Escalation Policies */}
      {subTab === 'escalations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {policies.map((pol) => (
            <div key={pol.id} style={{ padding: 14, borderRadius: 8, border: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>{pol.name} ({pol.policy_code})</div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                  Thresholds: {(pol.warning_thresholds || []).join('%, ')}% • Roles: {(pol.escalation_roles || []).join(', ')} • Interval: {pol.reminder_interval_minutes}m
                </div>
              </div>
              <button
                onClick={async () => {
                  const res = await api.updateEscalationPolicy(pol.id, { is_active: !pol.is_active });
                  if (res.ok) {
                    showToast(`Escalation policy ${!pol.is_active ? 'enabled' : 'paused'}.`, 'success');
                    loadPolicies();
                  }
                }}
                style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #CBD5E1', background: pol.is_active ? '#DCFCE7' : '#F1F5F9', color: pol.is_active ? '#15803D' : '#475569', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                {pol.is_active ? 'Active' : 'Paused'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
