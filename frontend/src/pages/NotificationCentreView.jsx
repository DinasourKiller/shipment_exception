import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Bell,
  CheckCheck,
  Clock,
  ExternalLink,
  Filter,
  Mail,
  MailOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sliders,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useNotifications } from '../context/NotificationContext';
import Pagination from '../components/common/Pagination';

const CENTRE_VIEWS = [
  { id: 'all', label: 'All Notifications' },
  { id: 'unread', label: 'Unread' },
  { id: 'action_required', label: 'Action Required' },
  { id: 'critical', label: 'Critical Alerts' },
  { id: 'shipments', label: 'Shipment Updates' },
  { id: 'exceptions', label: 'Exception Alerts' },
  { id: 'recovery', label: 'Recovery Updates' },
  { id: 'sla', label: 'SLA Alerts' },
  { id: 'announcements', label: 'System Announcements' },
  { id: 'archived', label: 'Archived' },
  { id: 'preferences', label: 'Preferences' },
];

const CATEGORIES = ['OPERATIONAL', 'EXCEPTION', 'RECOVERY', 'SLA', 'AI_INTELLIGENCE', 'BROADCAST'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

function formatRelativeTime(iso) {
  if (!iso) return 'Recent';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function resolveContextualAction(item, userRole, onNavigate) {
  const rLower = (userRole || '').toLowerCase();
  const isAdmin = rLower.includes('admin');
  const isCustomer = rLower.includes('customer') || rLower.includes('shipper');
  const isCarrier = rLower.includes('carrier');

  if (item.category === 'SLA') {
    return { label: 'View SLA Timeline', route: isCarrier ? 'carrier_disruptions' : 'exceptions' };
  }
  if (item.entity_type === 'RECOVERY' || item.category === 'RECOVERY') {
    return { label: 'Review Recovery Plan', route: isCarrier ? 'carrier_requests' : 'recovery' };
  }
  if (item.entity_type === 'EXCEPTION' || item.category === 'EXCEPTION') {
    return { label: 'View Exception', route: isCarrier ? 'carrier_disruptions' : 'exceptions' };
  }
  if (item.entity_type === 'SHIPMENT' || item.category === 'OPERATIONAL') {
    if (isCustomer) return { label: 'Track Shipment', route: 'customer_track' };
    if (isCarrier) return { label: 'Review Shipment Assignment', route: 'carrier_shipments' };
    return { label: 'Review Shipment Assignment', route: 'shipments' };
  }
  if (isAdmin && (item.source_event_ref || '').includes('EMAIL')) {
    return { label: 'Open Email Configuration', route: 'notifications_config' };
  }
  return null;
}

export default function NotificationCentreView({ onNavigate }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    unreadCount,
    wsConnected,
    markAsRead,
    markAsUnread,
    archiveItem,
    markAllAsRead,
    refreshNotifications,
  } = useNotifications();

  const [activeView, setActiveView] = useState('all');
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Search & filters
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [readFilter, setReadFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Preferences state
  const [prefs, setPrefs] = useState(null);
  const [prefsLoading, setPrefsLoading] = useState(false);
  const [prefsSaving, setPrefsSaving] = useState(false);

  const loadFeed = useCallback(async (targetPage = 1) => {
    if (activeView === 'preferences') return;
    setLoading(true);
    setError('');
    try {
      const params = { page: targetPage, pageSize: 15 };
      if (search.trim()) params.search = search.trim();
      if (priorityFilter) params.priority = priorityFilter;
      if (categoryFilter) params.category = categoryFilter;
      if (readFilter) params.readState = readFilter;
      if (dateFrom) params.dateFrom = new Date(`${dateFrom}T00:00:00Z`).toISOString();
      if (dateTo) params.dateTo = new Date(`${dateTo}T23:59:59Z`).toISOString();

      if (activeView === 'unread') params.readState = 'UNREAD';
      else if (activeView === 'archived') params.readState = 'ARCHIVED';
      else if (activeView === 'action_required') params.actionRequired = true;
      else if (activeView === 'critical') params.priority = 'URGENT';
      else if (activeView === 'shipments') params.category = 'OPERATIONAL';
      else if (activeView === 'exceptions') params.category = 'EXCEPTION';
      else if (activeView === 'recovery') params.category = 'RECOVERY';
      else if (activeView === 'sla') params.category = 'SLA';
      else if (activeView === 'announcements') params.category = 'BROADCAST';

      const res = await api.getNotifications(params);
      if (res.ok && res.data) {
        const data = res.data?.data || res.data;
        setItems(data?.items || []);
        setPage(data?.page || targetPage);
        setTotalPages(data?.total_pages || 1);
        setTotalItems(data?.total || 0);
      } else {
        setError(res.error || 'Failed to load notifications.');
      }
    } catch (err) {
      setError('Unable to reach notification service.');
    } finally {
      setLoading(false);
    }
  }, [activeView, search, priorityFilter, categoryFilter, readFilter, dateFrom, dateTo]);

  useEffect(() => {
    loadFeed(1);
  }, [loadFeed, unreadCount]);

  const loadPreferences = useCallback(async () => {
    setPrefsLoading(true);
    try {
      const res = await api.getNotificationPreferences();
      if (res.ok && res.data) {
        const p = res.data?.data || res.data;
        setPrefs(p);
      }
    } catch {
      showToast('Failed to load notification preferences.', 'error');
    } finally {
      setPrefsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (activeView === 'preferences' && !prefs) {
      loadPreferences();
    }
  }, [activeView, prefs, loadPreferences]);

  const handleSavePrefs = async () => {
    if (!prefs) return;
    setPrefsSaving(true);
    try {
      const res = await api.updateNotificationPreferences({
        in_app_enabled: prefs.in_app_enabled,
        email_enabled: prefs.email_enabled,
        webhook_enabled: prefs.webhook_enabled,
        min_priority: prefs.min_priority,
        category_preferences: prefs.category_preferences || {},
        quiet_hours_enabled: !!prefs.quiet_hours_enabled,
        quiet_hours_start: prefs.quiet_hours_start || '22:00',
        quiet_hours_end: prefs.quiet_hours_end || '07:00',
        timezone: prefs.timezone || 'UTC',
        delivery_frequency: prefs.delivery_frequency || 'IMMEDIATE',
      });
      if (res.ok) {
        showToast('Notification preferences saved.', 'success');
      } else {
        showToast(res.error || 'Failed to save preferences.', 'error');
      }
    } catch {
      showToast('Error saving preferences.', 'error');
    } finally {
      setPrefsSaving(false);
    }
  };

  const priorityBadgeStyle = (prio) => {
    const p = (prio || 'MEDIUM').toUpperCase();
    if (p === 'URGENT') return { bg: '#FEF2F2', color: '#B91C1C', border: '#FECACA' };
    if (p === 'HIGH') return { bg: '#FEF3C7', color: '#92400E', border: '#FDE68A' };
    if (p === 'MEDIUM') return { bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' };
    return { bg: '#F1F5F9', color: '#475569', border: '#CBD5E1' };
  };

  return (
    <div style={{ padding: '16px 24px 32px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bell size={20} /> Notification Centre
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: wsConnected ? '#DCFCE7' : '#FEF3C7', color: wsConnected ? '#15803D' : '#92400E' }}>
              {wsConnected ? 'Live Stream Active' : 'Polling Fallback'}
            </span>
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            {unreadCount} unread notification{unreadCount === 1 ? '' : 's'} • Real-time synchronized across sessions
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            onClick={() => { refreshNotifications(); loadFeed(page); }}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
          {unreadCount > 0 && (
            <button
              onClick={async () => {
                const res = await markAllAsRead();
                if (res.ok) {
                  showToast('All notifications marked as read.', 'success');
                  loadFeed(page);
                }
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
            >
              <CheckCheck size={14} /> Mark All Read
            </button>
          )}
        </div>
      </div>

      {/* Category & View Tabs */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid #E2E8F0', paddingBottom: 10 }}>
        {CENTRE_VIEWS.map((v) => {
          const active = activeView === v.id;
          return (
            <button
              key={v.id}
              onClick={() => setActiveView(v.id)}
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                border: active ? '1px solid #0F172A' : '1px solid #E2E8F0',
                background: active ? '#0F172A' : '#FFFFFF',
                color: active ? '#FFFFFF' : '#475569',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {v.id === 'preferences' && <Sliders size={13} />}
              {v.label}
            </button>
          );
        })}
      </div>

      {activeView === 'preferences' ? (
        <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 22, maxWidth: 820 }}>
          <h3 style={{ margin: '0 0 14px', fontSize: 16, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={17} /> User Notification Preferences
          </h3>
          {prefsLoading || !prefs ? (
            <div style={{ padding: 24, color: '#64748B', fontSize: 13 }}>Loading preferences...</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* Channels */}
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', marginBottom: 8 }}>Delivery Channels</div>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  {[
                    ['in_app_enabled', 'In-App Notifications'],
                    ['email_enabled', 'Email Notifications'],
                    ['webhook_enabled', 'Webhook Notifications'],
                  ].map(([key, label]) => (
                    <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#0F172A', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={!!prefs[key]}
                        onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>

              {/* Event Categories */}
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#334155', marginBottom: 8 }}>Event Categories</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
                  {CATEGORIES.map((cat) => {
                    const checked = (prefs.category_preferences || {})[cat] !== false;
                    return (
                      <label key={cat} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#0F172A', padding: '8px 10px', border: '1px solid #E2E8F0', borderRadius: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setPrefs({
                              ...prefs,
                              category_preferences: { ...(prefs.category_preferences || {}), [cat]: e.target.checked },
                            })
                          }
                        />
                        {cat.replace(/_/g, ' ')}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Minimum Priority & Delivery Frequency */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Minimum Priority</label>
                  <select
                    value={prefs.min_priority || 'LOW'}
                    onChange={(e) => setPrefs({ ...prefs, min_priority: e.target.value })}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Email Delivery Frequency</label>
                  <select
                    value={prefs.delivery_frequency || 'IMMEDIATE'}
                    onChange={(e) => setPrefs({ ...prefs, delivery_frequency: e.target.value })}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
                  >
                    <option value="IMMEDIATE">Immediate Delivery</option>
                    <option value="HOURLY_DIGEST">Hourly Digest (Non-Critical)</option>
                    <option value="DAILY_DIGEST">Daily Digest (Non-Critical)</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Timezone (IANA)</label>
                  <input
                    type="text"
                    value={prefs.timezone || 'UTC'}
                    onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}
                    placeholder="e.g. UTC, Asia/Kolkata, America/New_York"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              {/* Quiet Hours */}
              <div style={{ padding: 14, borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: '#0F172A', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={!!prefs.quiet_hours_enabled}
                    onChange={(e) => setPrefs({ ...prefs, quiet_hours_enabled: e.target.checked })}
                  />
                  Enable Quiet Hours (defers non-mandatory emails)
                </label>
                {prefs.quiet_hours_enabled && (
                  <div style={{ display: 'flex', gap: 14, marginTop: 10, flexWrap: 'wrap' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11.5, color: '#475569', marginBottom: 3 }}>Start (HH:MM)</label>
                      <input
                        type="time"
                        value={prefs.quiet_hours_start || '22:00'}
                        onChange={(e) => setPrefs({ ...prefs, quiet_hours_start: e.target.value })}
                        style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #CBD5E1' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 11.5, color: '#475569', marginBottom: 3 }}>End (HH:MM)</label>
                      <input
                        type="time"
                        value={prefs.quiet_hours_end || '07:00'}
                        onChange={(e) => setPrefs({ ...prefs, quiet_hours_end: e.target.value })}
                        style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #CBD5E1' }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <button
                  disabled={prefsSaving}
                  onClick={handleSavePrefs}
                  style={{ padding: '10px 18px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                >
                  {prefsSaving ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Search & Filters */}
          <div style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, alignItems: 'center' }}>
            <div style={{ position: 'relative', gridColumn: 'span 2' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: '#94A3B8' }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, shipment ID, or exception ID..."
                style={{ width: '100%', padding: '8px 10px 8px 30px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5 }}
            >
              <option value="">All Priorities</option>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5 }}
            >
              <option value="">All Categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={readFilter}
              onChange={(e) => setReadFilter(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5 }}
            >
              <option value="">Any Read Status</option>
              <option value="UNREAD">Unread</option>
              <option value="READ">Read</option>
              <option value="ARCHIVED">Archived</option>
            </select>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} title="From Date" style={{ padding: '7px 8px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} title="To Date" style={{ padding: '7px 8px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>

          {/* Notification Feed */}
          <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
            {error && (
              <div style={{ padding: 14, background: '#FEF2F2', color: '#B91C1C', fontSize: 12.5, borderBottom: '1px solid #FECACA' }}>
                {error}
              </div>
            )}
            {loading ? (
              <div style={{ padding: 36, textAlign: 'center', color: '#64748B', fontSize: 13 }}>Loading notifications...</div>
            ) : items.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>
                <Filter size={22} style={{ marginBottom: 8, opacity: 0.6 }} />
                <div>No notifications match the selected view and filters.</div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {items.map((item) => {
                  const isRead = item.read_state === 'READ' || item.status === 'READ' || !!item.read_at;
                  const isArchived = item.read_state === 'ARCHIVED';
                  const pStyle = priorityBadgeStyle(item.priority);
                  const ctxAction = resolveContextualAction(item, user?.role, onNavigate);
                  const ts = item.sent_at || item.created_at;

                  return (
                    <div
                      key={item.id}
                      style={{
                        padding: '14px 18px',
                        borderBottom: '1px solid #F1F5F9',
                        background: isRead ? '#FFFFFF' : '#F8FAFC',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 14,
                        flexWrap: 'wrap',
                        alignItems: 'flex-start',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 260 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: pStyle.bg, color: pStyle.color, border: `1px solid ${pStyle.border}` }}>
                            {item.priority}
                          </span>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: '#F1F5F9', color: '#334155' }}>
                            {item.category || 'OPERATIONAL'}
                          </span>
                          {item.action_required && (
                            <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: '#FEF2F2', color: '#DC2626', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <ShieldAlert size={11} /> Action Required
                            </span>
                          )}
                          {!isRead && !isArchived && (
                            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#2563EB' }} title="Unread" />
                          )}
                        </div>
                        <div style={{ fontSize: 14, fontWeight: isRead ? 600 : 700, color: '#0F172A' }}>{item.title}</div>
                        <div style={{ fontSize: 12.5, color: '#475569', marginTop: 4, lineHeight: 1.45 }}>{item.message}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8, fontSize: 11.5, color: '#64748B', flexWrap: 'wrap' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} title={ts ? new Date(ts).toLocaleString() : ''}>
                            <Clock size={12} /> {formatRelativeTime(ts)} ({ts ? new Date(ts).toLocaleString() : ''})
                          </span>
                          {item.entity_id && <span>Ref: {String(item.entity_id).slice(0, 8)}</span>}
                        </div>
                      </div>

                      {/* Actions */}
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        {ctxAction && onNavigate && (
                          <button
                            onClick={() => onNavigate(ctxAction.route)}
                            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 7, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                          >
                            <ExternalLink size={12} /> {ctxAction.label}
                          </button>
                        )}
                        {!isArchived && (
                          <button
                            onClick={async () => {
                              const res = isRead ? await markAsUnread(item.id) : await markAsRead(item.id);
                              if (res.ok) loadFeed(page);
                            }}
                            title={isRead ? 'Mark as unread' : 'Mark as read'}
                            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 7, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                          >
                            {isRead ? <Mail size={12} /> : <MailOpen size={12} />}
                            {isRead ? 'Unread' : 'Read'}
                          </button>
                        )}
                        {!isArchived && (
                          <button
                            onClick={async () => {
                              const res = await archiveItem(item.id);
                              if (res.ok) {
                                showToast('Notification archived.', 'info');
                                loadFeed(page);
                              }
                            }}
                            title="Archive notification"
                            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 7, border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#475569', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                          >
                            <Archive size={12} /> Archive
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {totalPages > 1 && (
              <div style={{ padding: '12px 16px', borderTop: '1px solid #E2E8F0' }}>
                <Pagination
                  currentPage={page}
                  totalPages={totalPages}
                  totalItems={totalItems}
                  onPageChange={(p) => loadFeed(p)}
                />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
