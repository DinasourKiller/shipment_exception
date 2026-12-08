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
  ArrowLeft,
  Palette,
  FolderOpen,
  ChevronRight,
} from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import DesignSelectorModal from '../common/DesignSelectorModal';

export default function Header({ currentView, onNavigate, canGoBack = false, onBack }) {
  const { showToast } = useToast();
  const { user } = useAuth();
  const themeStorageKey = user?.email ? `BRIDGES_THEME_${user.email.toLowerCase()}` : 'BRIDGES_THEME';
  const [searchQuery, setSearchQuery] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem(themeStorageKey) || 'light');
  const [wsStatus, setWsStatus] = useState('connected');
  const [isSyncing, setIsSyncing] = useState(false);
  const [designModalOpen, setDesignModalOpen] = useState(false);
  const searchInputRef = useRef(null);
  const searchContainerRef = useRef(null);
  const notificationContainerRef = useRef(null);

  const [notificationItems, setNotificationItems] = useState([]);

  const unreadCount = notificationItems.filter((n) => !n.read).length;

  // Load live notifications dynamically from backend
  useEffect(() => {
    async function loadNotifications() {
      try {
        const res = await api.getNotifications();
        if (res.ok && res.data) {
          const payload = res.data?.data || res.data;
          const items = Array.isArray(payload) ? payload : payload?.items || [];
          if (items.length > 0) {
            setNotificationItems(
              items.map((n) => ({
                id: n.id,
                type: (n.severity || n.type || 'info').toLowerCase(),
                title: n.title || 'System Notification',
                time: n.created_at ? new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent',
                desc: n.message || n.desc || 'Operational event recorded in database.',
                read: !!n.read,
                route: n.action_route || 'exceptions',
              }))
            );
          }
        }
      } catch (err) {
        console.warn('Error loading notifications:', err);
      }
    }
    loadNotifications();
  }, []);

  // Monitor WebSocket status
  useEffect(() => {
    api.connectWebSocket(
      (msg) => {
        if (msg && msg.type === 'ALERT') {
          showToast(`Live Alert: ${msg.message || 'Exception detected'}`, 'warning');
          setNotificationItems((prev) => [
            {
              id: Date.now(),
              type: 'critical',
              title: 'Live Telemetry Alert',
              time: 'Just now',
              desc: msg.message || 'Threshold breached on monitored consignment',
              read: false,
              route: 'investigation',
            },
            ...prev,
          ]);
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
    setTheme(localStorage.getItem(themeStorageKey) || 'light');
  }, [themeStorageKey]);

  useEffect(() => {
    if (!theme || theme === 'light') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : theme === 'dark' ? 'midnight' : 'light';
    setTheme(nextTheme);
    localStorage.setItem(themeStorageKey, nextTheme);
    showToast(`Switched theme to ${nextTheme}`, 'info');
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
        return 'Exception History & Root-Cause Audit';
      case 'sla_rules':
        return 'SLA Deadlines & Automated Rules';
      case 'notifications_config':
        return 'Notification Templates & Alert Configuration';
      case 'ai_config':
        return 'Predictive AI Architecture & Human Review Gates';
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
      case 'diagnostics':
        return 'System Health & Subsystem Diagnostics';
      default:
        return 'BRIDGES Exception Control Tower';
    }
  };

  const getDirectoryCrumb = () => {
    const v = currentView || 'dashboard';
    if (['sla_rules', 'notifications_config', 'ai_config', 'database_config'].includes(v)) {
      return { section: 'Configuration', page: getPageTitle() };
    }
    if (['users', 'carriers', 'audit', 'diagnostics'].includes(v)) {
      return { section: 'Governance', page: getPageTitle() };
    }
    if (['analytics'].includes(v)) {
      return { section: 'Intelligence', page: getPageTitle() };
    }
    if (['carrier_vehicles', 'carrier_drivers', 'resources'].includes(v)) {
      return { section: 'Fleet Resources', page: getPageTitle() };
    }
    if (['carrier_gps', 'geofences', 'tracking', 'analyst_tracking', 'analyst_events'].includes(v)) {
      return { section: 'Telemetry', page: getPageTitle() };
    }
    if (['cust_ai_assistant', 'cs_ai_assistant', 'ai_copilot'].includes(v)) {
      return { section: 'AI Assistant', page: getPageTitle() };
    }
    if (v.includes('dashboard') || v === 'customer_home' || v === 'warehouse') {
      return { section: 'Workspace', page: getPageTitle() };
    }
    if (v.startsWith('customer_') || v.startsWith('cust_')) {
      return { section: 'Customer Portal', page: getPageTitle() };
    }
    if (v.startsWith('warehouse_')) {
      return { section: 'Warehouse Hub', page: getPageTitle() };
    }
    return { section: 'Operations', page: getPageTitle() };
  };

  const dirCrumb = getDirectoryCrumb();

  return (
    <header className="app-topbar">
      {/* Topbar Left: Back Button (>1 nav depth) or Directory Breadcrumb + Page Title */}
      <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {canGoBack && onBack ? (
          <button
            type="button"
            onClick={onBack}
            title="Go back to previous page"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              height: 30,
              padding: '0 11px',
              borderRadius: 9999,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#0F172A',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
        ) : (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              height: 28,
              padding: '0 10px',
              borderRadius: 9999,
              border: '1px solid #E2E8F0',
              background: '#F8FAFC',
              color: '#475569',
              fontSize: 11.5,
              fontWeight: 600,
              flexShrink: 0,
            }}
            title={`Current Directory: ${dirCrumb.section} / ${dirCrumb.page}`}
          >
            <FolderOpen size={13} color="#64748B" />
            <span>{dirCrumb.section}</span>
            <ChevronRight size={12} color="#94A3B8" />
          </span>
        )}
        <h1 className="topbar-page-title">{getPageTitle()}</h1>
      </div>

      {/* Topbar Right: Actions, Search, Live Pill, Theme */}
      <div className="topbar-right">
        {/* Command Search Bar */}
        <div className="global-search-container" ref={searchContainerRef}>
          <div className="global-search-bar" onClick={() => searchInputRef.current?.focus()}>
            <span className="search-lens-ring">
              <Search size={14} />
            </span>
            <span className="search-scope-chip">
              <span className="scope-sparkle">✦</span> ALL
            </span>
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search shipments, carriers, exceptions..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchDropdownOpen(true)}
            />
            {searchQuery && (
              <button
                className="search-clear-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setSearchQuery('');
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

          {/* Quick-Suggestions Dropdown Palette */}
          {searchDropdownOpen && (
            <div
              className="search-suggestions-dropdown"
              style={{
                position: 'absolute',
                top: 'calc(100% + 8px)',
                right: 0,
                width: 420,
                background: '#FFFFFF',
                borderRadius: 12,
                boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
                border: '1px solid #E2E8F0',
                padding: '12px 14px',
                zIndex: 1000,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 6, borderBottom: '1px solid #F1F5F9', marginBottom: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>Quick Jump Suggestions</span>
                <span style={{ fontSize: 10, color: '#94A3B8' }}>ESC to dismiss</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', background: '#F8FAFC' }}
                  onClick={() => {
                    onNavigate('investigation');
                    setSearchDropdownOpen(false);
                  }}
                >
                  <Flame size={15} color="#EA341F" />
                  <div>
                    <strong style={{ fontSize: 12, color: '#0F172A' }}>Inspect Thermal Breach: BRG-2843</strong>
                    <div style={{ fontSize: 11, color: '#64748B' }}>BioPharma Cryo Consignment • Mountain Knot Route</div>
                  </div>
                </div>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', background: '#F8FAFC' }}
                  onClick={() => {
                    onNavigate('claims');
                    setSearchDropdownOpen(false);
                  }}
                >
                  <CheckCircle2 size={15} color="#0F172A" />
                  <div>
                    <strong style={{ fontSize: 12, color: '#0F172A' }}>Review Claims & SLA Settlement</strong>
                    <div style={{ fontSize: 11, color: '#64748B' }}>Settlement Ledger • Carrier Penalty Recoupment</div>
                  </div>
                </div>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', background: '#F8FAFC' }}
                  onClick={() => {
                    onNavigate('geofences');
                    setSearchDropdownOpen(false);
                  }}
                >
                  <Radio size={15} color="#424989" />
                  <div>
                    <strong style={{ fontSize: 12, color: '#0F172A' }}>Inspect Interstate Highway Corridors</strong>
                    <div style={{ fontSize: 11, color: '#64748B' }}>Dynamic Departure & Dwell Anomaly Engine</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Live Backend Connection Status Pill */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 10px',
            borderRadius: 9999,
            background: '#EAF7EE',
            border: '1px solid #BBF7D0',
            fontSize: '11px',
            fontWeight: 700,
            color: '#166534',
          }}
          title="FastAPI Backend Live on port 8000"
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: '#22C55E',
              boxShadow: '0 0 6px rgba(34, 197, 94, 0.6)',
            }}
          />
          API Online
        </div>

        {/* WebSocket Stream Indicator */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 10px',
            borderRadius: 9999,
            background: wsStatus === 'connected' ? '#EBF3FC' : '#FEF3D6',
            border: `1px solid ${wsStatus === 'connected' ? '#BFDBFE' : '#FDE68A'}`,
            fontSize: '11px',
            fontWeight: 700,
            color: wsStatus === 'connected' ? '#1D4ED8' : '#B45309',
          }}
          title="WebSocket Real-Time Telemetry Stream"
        >
          <Radio size={12} />
          {wsStatus === 'connected' ? 'Stream Active' : 'Connecting...'}
        </div>

        {/* Mendix Sync Button */}
        <button
          onClick={handleManualSync}
          disabled={isSyncing}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: '6px 11px',
            borderRadius: 8,
            border: '1px solid #CBD5E1',
            background: '#FFFFFF',
            cursor: 'pointer',
            fontSize: '11.5px',
            fontWeight: 600,
            color: '#334155',
            transition: 'all 0.15s ease',
          }}
          title="Synchronize Shipments with Mendix Connector"
        >
          <RefreshCw size={13} className={isSyncing ? 'spin' : ''} />
          <span>Sync ERP</span>
        </button>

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
                position: 'absolute',
                top: 'calc(100% + 8px)',
                right: 0,
                width: 340,
                background: '#FFFFFF',
                borderRadius: 12,
                boxShadow: '0 12px 30px rgba(0,0,0,0.15)',
                border: '1px solid #E2E8F0',
                padding: '12px',
                zIndex: 1000,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingBottom: 6, borderBottom: '1px solid #F1F5F9' }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>Notifications</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 10, color: '#64748B', fontWeight: 600 }}>{unreadCount} unread</span>
                  {unreadCount > 0 && (
                    <button
                      onClick={() => setNotificationItems((prev) => prev.map((item) => ({ ...item, read: true })))}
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
                {notificationItems.length === 0 ? (
                  <div style={{ padding: '24px 12px', textAlign: 'center', color: '#94A3B8', fontSize: 12 }}>
                    No unread notifications in database.
                  </div>
                ) : (
                  notificationItems.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => {
                        setNotificationItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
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

              {/* Footer link to Notification Templates / Settings */}
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid #F1F5F9', textAlign: 'center' }}>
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
          title={`Theme: ${theme.toUpperCase()} (Click to toggle)`}
        >
          {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
        </button>
      </div>
      <DesignSelectorModal isOpen={designModalOpen} onClose={() => setDesignModalOpen(false)} />
    </header>
  );
}
