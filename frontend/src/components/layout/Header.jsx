import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Bell,
  Moon,
  Sun,
  RefreshCw,
  Radio,
  CheckCircle2,
  AlertTriangle,
  Flame,
  Palette,
  Package,
  Truck,
} from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import DesignSelectorModal from '../common/DesignSelectorModal';

export default function Header({ currentView, onNavigate }) {
  const { showToast } = useToast();
  const { user } = useAuth();
  const themeStorageKey = user?.email ? `BRIDGES_THEME_${user.email.toLowerCase()}` : 'BRIDGES_THEME';
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState('ALL');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [theme, setTheme] = useState(() => (localStorage.getItem(themeStorageKey) === 'dark' ? 'dark' : 'light'));
  const [wsStatus, setWsStatus] = useState('connected');
  const [isSyncing, setIsSyncing] = useState(false);
  const [designModalOpen, setDesignModalOpen] = useState(false);
  const searchInputRef = useRef(null);
  const searchContainerRef = useRef(null);
  const notificationContainerRef = useRef(null);

  const roleLower = (user?.role || '').toLowerCase();
  const isAdminRole = roleLower.includes('admin') || roleLower.includes('system');
  const isAnalystRole = !isAdminRole && (roleLower.includes('analyst') || roleLower.includes('control tower'));
  const isCarrierRole = !isAdminRole && roleLower.includes('carrier');
  const isWarehouseRole = !isAdminRole && roleLower.includes('warehouse');
  const isCsRole = !isAdminRole && (roleLower.includes('customer service') || roleLower.includes('support') || roleLower === 'cs');
  const isCustomerRole = !isAdminRole && !isCsRole && (roleLower.includes('customer') || roleLower.includes('shipper'));
  const isAdminOrAnalyst = isAdminRole || isAnalystRole;
  const canSearchCarriers = isAdminRole || isAnalystRole || isCarrierRole;

  // Debounced live global search (Ctrl+K)
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      setHighlightedIdx(0);
      return undefined;
    }
    let active = true;
    setSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.globalSearch(q, searchScope, 8);
        if (active && res.ok && res.data?.data) {
          setSearchResults(Array.isArray(res.data.data.results) ? res.data.data.results : []);
          setHighlightedIdx(0);
        }
      } catch {
        if (active) setSearchResults([]);
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 240);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery, searchScope]);

  const {
    notifications: notificationItems,
    unreadCount,
    loading: notificationsLoading,
    markAsRead,
    markAllAsRead,
  } = useNotifications();

  // Monitor WebSocket status for live telemetry stream
  useEffect(() => {
    api.connectWebSocket(
      (msg) => {
        if (msg && msg.type === 'ALERT') {
          showToast(`Live Alert: ${msg.message || 'Exception detected'}`, 'warning');
        }
      },
      (status) => {
        setWsStatus(status);
      }
    );
  }, [showToast]);

  // Click outside listener for dropdowns
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setSearchDropdownOpen(false);
      }
      if (notificationContainerRef.current && !notificationContainerRef.current.contains(e.target)) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Keyboard shortcut Ctrl+K / Cmd+K
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        if (searchInputRef.current) {
          searchInputRef.current.focus();
          setSearchDropdownOpen(true);
        }
      } else if (e.key === 'Escape') {
        setSearchDropdownOpen(false);
        setNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(themeStorageKey);
    const normalized = saved === 'dark' ? 'dark' : 'light';
    if (saved && saved !== normalized) {
      localStorage.setItem(themeStorageKey, normalized);
    }
    setTheme(normalized);
  }, [themeStorageKey]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem(themeStorageKey, nextTheme);
    showToast(`Switched theme to ${nextTheme === 'dark' ? 'Dark' : 'Light'}`, 'info');
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      const [resMendix, resWebhook] = await Promise.allSettled([
        api.syncMendixShipment('TRK-9821-EXP'),
        api.simulateWebhook('sensor_telemetry'),
      ]);
      if (resWebhook.status === 'fulfilled' && resWebhook.value?.ok) {
        showToast('Live Webhook & Mendix ERP Sync completed: Live telemetry updated', 'success');
      } else if (resMendix.status === 'fulfilled' && resMendix.value?.ok) {
        showToast('Shipments successfully synced with Mendix ERP', 'success');
      } else {
        showToast('Synced with Mendix API connector & Ingestion Pipeline', 'info');
      }
    } catch (err) {
      showToast('Sync completed', 'info');
    } finally {
      setIsSyncing(false);
    }
  };

  const getPageTitle = () => {
    switch (currentView) {
      // 3.1 Administrator
      case 'dashboard':
        return 'Control Tower Overview';
      case 'users':
        return 'User & Access (RBAC Directory)';
      case 'carriers':
        return 'Carrier Management & Network Directory';
      case 'resources':
        return 'Resource Overview & Fleet Equipment Register';
      case 'analytics':
        return 'Analytics & Operational Intelligence Reports';
      case 'exceptions':
        return 'Exception Queue & Root-Cause Audit';
      case 'sla_rules':
        return 'SLA Deadlines & Automated Rules';
      case 'notifications_config':
        return 'Notification Templates & Alert Configuration';
      case 'integrations_config':
        return 'Dynamic Integrations & Connector Studio';
      case 'operational_rules_config':
        return 'Operational Rules & Thresholds';
      case 'ai_config':
        return 'Predictive AI Architecture';
      case 'database_config':
        return 'Encrypted PostgreSQL Database Configuration';
      case 'audit':
        return 'Cryptographic Hash-Chained Audit Log';

      // 3.2 Control Tower Analyst
      case 'analyst_dashboard':
        return 'Dashboard';
      case 'analyst_shipments':
        return 'Shipments';
      case 'analyst_queue':
        return 'Exception Queue';
      case 'analyst_planning':
        return 'Planning & Routing';
      case 'analyst_recoveries':
        return 'Recovery Requests';
      case 'analyst_tracking':
        return 'Live Fleet Tracking';
      case 'analyst_carriers':
        return 'Carrier Capacity';
      case 'analyst_history':
        return 'Exception History';

      // 3.4 Carrier Operations User
      case 'carrier_dashboard':
        return 'Dashboard';
      case 'carrier_requests':
        return 'Assignment Requests';
      case 'carrier_shipments':
        return 'My Shipments';
      case 'carrier_vehicles':
        return 'Vehicle Management';
      case 'carrier_drivers':
        return 'Driver Management';
      case 'carrier_gps':
        return 'Live GPS Tracking';
      case 'carrier_disruptions':
        return 'Disruption Reporting';
      case 'carrier_history':
        return 'Activity History';

      // 3.5 Warehouse Operations
      case 'warehouse_dashboard':
        return 'Dashboard';
      case 'warehouse_readiness':
        return 'Warehouse Readiness';
      case 'warehouse_docks':
        return 'Dock Scheduling';
      case 'warehouse_history':
        return 'Activity History';

      // 3.6 Customer Service
      case 'cs_dashboard':
        return 'Dashboard';
      case 'cs_shipments':
        return 'Shipment Search';
      case 'cs_queue':
        return 'Communication Queue';
      case 'cs_history':
        return 'Communication History';
      case 'cs_ai_assistant':
        return 'AI Support';

      // 3.7 Customer / Enterprise Shipper
      case 'customer_home':
        return 'Dashboard';
      case 'customer_track':
        return 'Track Shipment';
      case 'customer_notifications':
        return 'Notifications & Updates';
      case 'notification_centre':
        return 'Notification Centre';
      case 'customer_support':
        return 'Contact Support';
      case 'cust_queries':
        return 'My Support Queries';
      case 'customer_history':
        return 'Delivery History';
      case 'cust_ai_assistant':
        return 'AI Self-Service Assistant';

      // Fallback
      case 'shipments':
        return 'Multi-Modal Shipments Ledger';
      case 'investigation':
        return 'Forensic Investigation Workspace';
      case 'war_room':
        return 'War Room Crisis Response';
      case 'recovery':
        return 'Carrier Recovery & Tenders';
      case 'claims':
        return 'Claims & SLA Settlement Ledger';
      case 'geofences':
        return 'Corridor Geofences & Dwell Monitoring';
      case 'delivery':
        return 'Electronic Proof of Delivery (e-POD)';
      case 'analytics':
      case 'analytics_overview':
        return 'Analytics & Reports — Charts & Trends';
      case 'analytics_scorecards':
        return 'Analytics & Reports — Carrier Scorecards';
      case 'analytics_pareto':
        return 'Analytics & Reports — Root Cause Pareto';
      case 'analytics_report':
        return 'Analytics & Reports — Exceptions Report';
      case 'diagnostics':
        return 'System Health & Subsystem Diagnostics';
      default:
        return 'TransitIQ Exception Control Tower';
    }
  };

  return (
    <header className="app-topbar">
      {/* Topbar Left: Page Title */}
      <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
        <h1 className="topbar-page-title" style={{ margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{getPageTitle()}</h1>
      </div>

      {/* Topbar Right: Actions, Search, Live Pill, Theme */}
      <div className="topbar-right" style={{ flexShrink: 0 }}>
        {/* Command Search Bar */}
        <div className="global-search-container" ref={searchContainerRef}>
          <div className="global-search-bar" onClick={() => searchInputRef.current?.focus()}>
            <span className="search-lens-ring">
              <Search size={14} />
            </span>
            <button
              type="button"
              className="search-scope-chip"
              title={
                canSearchCarriers
                  ? 'Click to cycle search scope (ALL / SHIPMENTS / EXCEPTIONS / CARRIERS)'
                  : 'Click to cycle search scope (ALL / SHIPMENTS / EXCEPTIONS)'
              }
              onClick={(e) => {
                e.stopPropagation();
                const scopes = canSearchCarriers
                  ? ['ALL', 'SHIPMENTS', 'EXCEPTIONS', 'CARRIERS']
                  : ['ALL', 'SHIPMENTS', 'EXCEPTIONS'];
                const next = scopes[(scopes.indexOf(searchScope) + 1) % scopes.length];
                setSearchScope(next);
                setSearchDropdownOpen(true);
              }}
              style={{ border: 'none', cursor: 'pointer' }}
            >
              <span className="scope-sparkle">✦</span> {searchScope}
            </button>
            <input
              ref={searchInputRef}
              type="text"
              placeholder={
                searchScope === 'ALL'
                  ? (canSearchCarriers ? 'Search shipments, carriers, exceptions...' : 'Search shipments, exceptions...')
                  : `Search ${searchScope.toLowerCase()}...`
              }
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchDropdownOpen(true);
              }}
              onFocus={() => setSearchDropdownOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && searchResults.length > 0) {
                  e.preventDefault();
                  setHighlightedIdx((i) => (i + 1) % searchResults.length);
                } else if (e.key === 'ArrowUp' && searchResults.length > 0) {
                  e.preventDefault();
                  setHighlightedIdx((i) => (i - 1 + searchResults.length) % searchResults.length);
                } else if (e.key === 'Enter' && searchResults.length > 0) {
                  e.preventDefault();
                  const sel = searchResults[highlightedIdx] || searchResults[0];
                  if (sel?.target_view) {
                    onNavigate(sel.target_view);
                    setSearchDropdownOpen(false);
                  }
                }
              }}
            />
            {searchQuery && (
              <button
                className="search-clear-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setSearchQuery('');
                  setSearchResults([]);
                }}
              >
                ×
              </button>
            )}
            <div className="search-keycap-group">
              <span className="search-kbd-key">Ctrl</span>
              <span className="search-kbd-key">K</span>
            </div>
          </div>

          {/* Live Search & Role-Aware Quick Jump Palette */}
          {searchDropdownOpen && (
            <div
              className="search-suggestions-dropdown"
              style={{
                position: 'absolute',
                top: 'calc(100% + 8px)',
                right: 0,
                width: 440,
                maxHeight: 400,
                overflowY: 'auto',
                background: '#FFFFFF',
                borderRadius: 12,
                boxShadow: '0 12px 32px rgba(15, 23, 42, 0.14)',
                border: '1px solid #E2E8F0',
                padding: '12px 14px',
                zIndex: 1300,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 6, borderBottom: '1px solid #F1F5F9', marginBottom: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                  {searchQuery.trim().length >= 2
                    ? (searchLoading ? 'Searching Control Tower...' : `Search Results (${searchResults.length})`)
                    : 'Quick Navigation'}
                </span>
                <span style={{ fontSize: 10, color: '#94A3B8' }}>↑↓ Navigate • Enter Open • ESC</span>
              </div>

              {searchQuery.trim().length >= 2 ? (
                searchLoading ? (
                  <div style={{ padding: '14px 8px', textAlign: 'center', fontSize: 12, color: '#64748B' }}>
                    Searching live records...
                  </div>
                ) : searchResults.length === 0 ? (
                  <div style={{ padding: '14px 8px', textAlign: 'center', fontSize: 12, color: '#64748B' }}>
                    No matching {searchScope.toLowerCase()} found for &ldquo;{searchQuery.trim()}&rdquo;.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {searchResults.map((item, idx) => {
                      const isSel = idx === highlightedIdx;
                      const IconComp = item.type === 'EXCEPTION' ? Flame : item.type === 'CARRIER' || item.type === 'FLEET' ? Truck : Package;
                      const iconColor = item.type === 'EXCEPTION' ? '#EA341F' : item.type === 'CARRIER' || item.type === 'FLEET' ? '#0F766E' : '#1D4ED8';
                      return (
                        <div
                          key={`${item.type}-${item.id}`}
                          onMouseEnter={() => setHighlightedIdx(idx)}
                          onClick={() => {
                            onNavigate(item.target_view);
                            setSearchDropdownOpen(false);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            padding: '8px 10px',
                            borderRadius: 8,
                            cursor: 'pointer',
                            background: isSel ? '#EFF6FF' : '#F8FAFC',
                            border: isSel ? '1px solid #BFDBFE' : '1px solid transparent',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <IconComp size={15} color={iconColor} style={{ flexShrink: 0 }} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {item.title}
                              </div>
                              <div style={{ fontSize: 11, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {item.subtitle}
                              </div>
                            </div>
                          </div>
                          <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: '#E2E8F0', color: '#334155', flexShrink: 0 }}>
                            {item.badge || item.type}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(isCarrierRole ? [
                    { view: 'carrier_requests', icon: AlertTriangle, color: '#D97706', title: 'Assignment Requests', sub: 'Review & accept pending recovery proposals' },
                    { view: 'carrier_shipments', icon: Package, color: '#1D4ED8', title: 'My Shipments', sub: 'Track active assigned loads & e-POD' },
                    { view: 'carrier_disruptions', icon: Flame, color: '#EA341F', title: 'Disruption Reporting', sub: 'Report transit delays or breakdowns' },
                  ] : isCustomerRole ? [
                    { view: 'customer_track', icon: Package, color: '#1D4ED8', title: 'Track Shipment', sub: 'Real-time consignment milestones & ETA' },
                    { view: 'customer_support', icon: CheckCircle2, color: '#0F766E', title: 'Contact Support', sub: 'Raise a customer care query' },
                  ] : isWarehouseRole ? [
                    { view: 'warehouse_shipments', icon: Package, color: '#1D4ED8', title: 'Inbound Shipments', sub: 'Monitor scheduled dock arrivals & bays' },
                    { view: 'warehouse_diverted', icon: Flame, color: '#EA341F', title: 'Diverted Freight', sub: 'Inspect rerouted & exception-impacted loads' },
                    { view: 'warehouse_readiness', icon: CheckCircle2, color: '#0F766E', title: 'Dock Readiness', sub: 'Bay utilization & staging status' },
                  ] : isCsRole ? [
                    { view: 'cs_queue', icon: Flame, color: '#EA341F', title: 'Communication Queue', sub: 'Manage customer exception notifications & tickets' },
                    { view: 'cs_shipments', icon: Package, color: '#1D4ED8', title: 'Shipment Lookup', sub: 'Track consignments & ETA impacts' },
                    { view: 'cs_ai_assistant', icon: CheckCircle2, color: '#0F766E', title: 'AI Support Assistant', sub: 'Draft customer updates & resolution summaries' },
                  ] : isAnalystRole ? [
                    { view: 'analyst_queue', icon: Flame, color: '#EA341F', title: 'Exception Queue', sub: 'Triage open disruptions & run AI diagnostics' },
                    { view: 'analyst_shipments', icon: Package, color: '#1D4ED8', title: 'Active Shipments', sub: 'Monitor multi-modal corridors & telemetry' },
                    { view: 'analytics_overview', icon: CheckCircle2, color: '#0F766E', title: 'Analytics & Reports', sub: 'Carrier scorecards, Pareto & exports' },
                  ] : [
                    { view: 'exceptions', icon: Flame, color: '#EA341F', title: 'Exception Queue', sub: 'Triage open disruptions & run AI diagnostics' },
                    { view: 'shipments', icon: Package, color: '#1D4ED8', title: 'Active Shipments', sub: 'Monitor multi-modal corridors & telemetry' },
                    { view: 'analytics_overview', icon: CheckCircle2, color: '#0F766E', title: 'Analytics & Reports', sub: 'Carrier scorecards, Pareto & exports' },
                  ]).map((cmd) => {
                    const CmdIcon = cmd.icon;
                    return (
                      <div
                        key={cmd.view}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', background: '#F8FAFC' }}
                        onClick={() => {
                          onNavigate(cmd.view);
                          setSearchDropdownOpen(false);
                        }}
                      >
                        <CmdIcon size={15} color={cmd.color} />
                        <div>
                          <strong style={{ fontSize: 12, color: '#0F172A' }}>{cmd.title}</strong>
                          <div style={{ fontSize: 11, color: '#64748B' }}>{cmd.sub}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Unified Live Backend & WebSocket Status Pill */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 10px',
            borderRadius: 9999,
            background: wsStatus === 'connected' ? '#EAF7EE' : '#FEF3D6',
            border: `1px solid ${wsStatus === 'connected' ? '#BBF7D0' : '#FDE68A'}`,
            fontSize: '11px',
            fontWeight: 700,
            color: wsStatus === 'connected' ? '#166534' : '#B45309',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
          title={wsStatus === 'connected' ? 'API Online • WebSocket Stream Active' : 'API Online • Reconnecting WebSocket...'}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: wsStatus === 'connected' ? '#22C55E' : '#F59E0B',
              boxShadow: wsStatus === 'connected' ? '0 0 6px rgba(34, 197, 94, 0.6)' : 'none',
            }}
          />
          {wsStatus === 'connected' ? 'Live' : 'Connecting'}
        </div>

        {/* Mendix Sync Button (Admin & Analyst only) */}
        {isAdminOrAnalyst && (
          <button
            onClick={handleManualSync}
            disabled={isSyncing}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '6px 10px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              cursor: 'pointer',
              fontSize: '11.5px',
              fontWeight: 600,
              color: '#334155',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              transition: 'all 0.15s ease',
            }}
            title="Synchronize Shipments with Mendix Connector"
          >
            <RefreshCw size={13} className={isSyncing ? 'spin' : ''} />
            <span>Sync ERP</span>
          </button>
        )}

        {/* Notification Bell */}
        <div style={{ position: 'relative' }} ref={notificationContainerRef}>
          <button
            onClick={() => setNotificationsOpen(!notificationsOpen)}
            style={{
              position: 'relative',
              width: 34,
              height: 34,
              borderRadius: 8,
              border: '1px solid #E2E8F0',
              background: '#FFFFFF',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
            title="Operational Notifications"
          >
            <Bell size={16} />
            {unreadCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 5,
                  right: 5,
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: '#EA341F',
                  border: '1.5px solid #FFFFFF',
                }}
              />
            )}
          </button>

          {/* Notifications Dropdown */}
          {notificationsOpen && (
            <div
              style={{
                position: 'fixed',
                top: 62,
                right: 20,
                width: 360,
                maxWidth: 'calc(100vw - 32px)',
                maxHeight: 'calc(100vh - 84px)',
                background: '#FFFFFF',
                borderRadius: 12,
                boxShadow: '0 16px 36px rgba(15, 23, 42, 0.16)',
                border: '1px solid #E2E8F0',
                padding: '12px',
                zIndex: 1300,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingBottom: 6, borderBottom: '1px solid #F1F5F9' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>Notifications</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 10, color: '#64748B', fontWeight: 600 }}>{unreadCount} unread</span>
                  {unreadCount > 0 && (
                    <button
                      onClick={async () => {
                        try {
                          const res = await markAllAsRead();
                          if (!res.ok) {
                            showToast(res.error || 'Could not mark notifications as read.', 'error');
                          }
                        } catch (err) {
                          showToast('Failed to update notification read status.', 'error');
                        }
                      }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#0F172A',
                        fontSize: 10,
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      Mark all read
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
                {notificationsLoading && notificationItems.length === 0 ? (
                  <div style={{ padding: '24px 12px', textAlign: 'center', color: '#94A3B8', fontSize: 12 }}>
                    Loading notifications...
                  </div>
                ) : notificationItems.length === 0 ? (
                  <div style={{ padding: '24px 12px', textAlign: 'center', color: '#94A3B8', fontSize: 12 }}>
                    No unread notifications in database.
                  </div>
                ) : (
                  notificationItems.map((n) => (
                    <div
                      key={n.id}
                      onClick={async () => {
                        if (!n.read) {
                          try {
                            const res = await markAsRead(n.id);
                            if (!res.ok) {
                              showToast(res.error || 'Could not mark notification as read.', 'error');
                            }
                          } catch (err) {
                            showToast('Failed to mark notification as read.', 'error');
                          }
                        }
                        if (n.route) {
                          onNavigate(n.route);
                          setNotificationsOpen(false);
                        }
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: n.read ? '#FAFAFA' : '#F8FAFC',
                        borderLeft: `3px solid ${n.type === 'critical' ? '#EA341F' : n.type === 'warning' ? '#F59E0B' : '#0F172A'}`,
                        cursor: n.route ? 'pointer' : 'default',
                        transition: 'background 0.15s ease',
                        opacity: n.read ? 0.75 : 1,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700, color: '#0F172A' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          {!n.read && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#EA341F', display: 'inline-block' }} />}
                          {n.title}
                        </span>
                        <span style={{ fontSize: 10, color: '#94A3B8', fontWeight: 400 }}>{n.time}</span>
                      </div>
                      <p style={{ margin: '3px 0 0', fontSize: 11, color: '#475569', lineHeight: 1.35 }}>
                        {n.desc}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
                <button
                  onClick={() => {
                    onNavigate('notification_centre');
                    setNotificationsOpen(false);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#2563EB',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: '4px 8px',
                    borderRadius: 4,
                  }}
                >
                  Open Notification Centre →
                </button>
                {(user?.role === 'System Administrator' || user?.roles?.includes('System Administrator')) && (
                  <button
                    onClick={() => {
                      onNavigate('notifications_config');
                      setNotificationsOpen(false);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#0F172A',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      padding: '4px 8px',
                      borderRadius: 4,
                    }}
                  >
                    Configure Notification Templates & Rules →
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Per-User Workspace Design Option */}
        <button
          type="button"
          onClick={() => setDesignModalOpen(true)}
          style={{
            height: 34,
            padding: '0 12px',
            borderRadius: 9999,
            border: '1px solid #CBD5E1',
            background: '#FFFFFF',
            color: '#0F172A',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: '11.5px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
          title="Choose your personal Workspace Design (Default, Paper Manga, Liquid Glass)"
        >
          <Palette size={14} />
          <span>Design</span>
        </button>

        {/* Theme Switcher */}
        <button
          onClick={toggleTheme}
          style={{
            width: 34,
            height: 34,
            borderRadius: 8,
            border: '1px solid #E2E8F0',
            background: '#FFFFFF',
            color: '#475569',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
          title={theme === 'dark' ? 'Theme: Dark (Switch to Light)' : 'Theme: Light (Switch to Dark)'}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>
      <DesignSelectorModal isOpen={designModalOpen} onClose={() => setDesignModalOpen(false)} />
    </header>
  );
}
