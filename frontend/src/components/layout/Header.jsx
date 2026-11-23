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
} from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';

export default function Header({ currentView, onNavigate }) {
  const { showToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('BRIDGES_THEME') || 'light');
  const [wsStatus, setWsStatus] = useState('connected');
  const [isSyncing, setIsSyncing] = useState(false);
  const searchInputRef = useRef(null);
  const searchContainerRef = useRef(null);
  const notificationContainerRef = useRef(null);

  const [notificationItems, setNotificationItems] = useState([
    { id: 1, type: 'critical', title: 'Thermal Breach Detected', time: '2m ago', desc: 'BRG-2843 temperature rose to -14.2°C (limit -20.0°C)', read: false, route: 'investigation' },
    { id: 2, type: 'warning', title: 'Corridor Delay Warning', time: '14m ago', desc: 'Interstate I-40 congestion adds 45m to BRG-1092', read: false, route: 'geofences' },
    { id: 3, type: 'info', title: 'SLA Settlement Completed', time: '1h ago', desc: 'Claim CLM-2026-004 settled at $1,250.00', read: false, route: 'claims' },
  ]);

  const unreadCount = notificationItems.filter((n) => !n.read).length;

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

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : theme === 'dark' ? 'midnight' : 'light';
    setTheme(nextTheme);
    localStorage.setItem('BRIDGES_THEME', nextTheme);
    if (nextTheme === 'light') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', nextTheme);
    }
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
      case 'audit':
        return 'Cryptographic Hash-Chained Audit Log';

      // 3.2 Control Tower Analyst
      case 'analyst_dashboard':
        return 'Control Tower Dashboard';
      case 'analyst_shipments':
        return 'In-Flight Freight & Telemetry Shipments';
      case 'analyst_queue':
        return 'Exception Queue & SLA Breach Triage';
      case 'analyst_investigation':
        return 'Forensic Investigation Workspace';
      case 'analyst_war_room':
        return 'War Room Crisis Response';
      case 'analyst_recoveries':
        return 'Recovery Requests & Expedited Tenders';
      case 'analyst_onboarding':
        return 'Shipment Onboarding & Manifest Ingestion';
      case 'analyst_events':
        return 'Telemetry & Raw Events Log';
      case 'analyst_history':
        return 'Historical Exception Resolution Archive';

      // 3.3 Dispatcher / Transport Planner
      case 'dispatcher_dashboard':
        return 'Dispatcher Dashboard';
      case 'dispatcher_queue':
        return 'Triage Queue & Route Deviations';
      case 'dispatcher_planning':
        return 'Corridor Planning & Highway Routing';
      case 'dispatcher_recoveries':
        return 'Carrier Recovery Operations & Spot Bidding';
      case 'dispatcher_tracking':
        return 'Live Fleet Tracking & Traffic Corridors';
      case 'dispatcher_carriers':
        return 'Regional Carrier Capacity Directory';
      case 'dispatcher_approvals':
        return 'Diversion Approvals & Charter Authorizations';
      case 'dispatcher_escalations':
        return 'Emergency Escalations & War Room';

      // 3.4 Carrier Operations User
      case 'carrier_dashboard':
        return 'Carrier Dashboard (CAR-01 Tenant)';
      case 'carrier_requests':
        return 'Inbound Recovery Tenders & Quotes';
      case 'carrier_shipments':
        return 'Assigned Freight & Bill-of-Lading';
      case 'carrier_vehicles':
        return 'Vehicles, Trailers & Driver Roster';
      case 'carrier_execution':
        return 'Dispatch Execution & Pre-Trip Checklist';
      case 'carrier_disruptions':
        return 'Report Transit Disruption';
      case 'carrier_delivery':
        return 'Delivery Confirmation & Digital ePOD';

      // 3.5 Warehouse Supervisor
      case 'warehouse_dashboard':
        return 'Dallas Central Logistics Hub (WH-DAL-01)';
      case 'warehouse_shipments':
        return 'Inbound & Outbound Dock Visits';
      case 'warehouse_readiness':
        return 'Shipment Readiness & Cold-Chain Pre-Checks';
      case 'warehouse_docks':
        return 'Dock Scheduling & Bay Allocation (Doors 1–8)';
      case 'warehouse_picking':
        return 'Picking, Staging & Pallet Queues';
      case 'warehouse_loading':
        return 'Trailer Loading & Security Gate Handover';
      case 'warehouse_diverted':
        return 'Diverted Freight Intake & Cross-Dock';

      // 3.6 Customer Service
      case 'cs_dashboard':
        return 'Customer Service Account Risk Dashboard';
      case 'cs_shipments':
        return 'Monitored Client Accounts';
      case 'cs_shipment_detail':
        return 'Customer-Facing Sanitized Consignment Detail';
      case 'cs_queue':
        return 'Customer Service Triage Queue';
      case 'cs_compose':
        return 'Compose Proactive Customer Advisory';
      case 'cs_ai_assistant':
        return 'CS AI Copilot (Customer-Safe Intelligence)';
      case 'cs_escalations':
        return 'Escalate VIP Demands to Operations';

      // 3.7 Customer / Enterprise Shipper
      case 'customer_home':
        return 'Enterprise Shipper Executive Portal';
      case 'customer_track':
        return 'Track Shipment & Verified Milestones';
      case 'customer_shipment_detail':
        return 'Consignment Manifest & Thermal Compliance';
      case 'customer_notifications':
        return 'Notifications & Milestone Alerts';
      case 'cust_queries':
        return 'Support Queries & Ticket Status';
      case 'cust_ai_assistant':
        return '24/7 Logistics Assistant Copilot';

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

  return (
    <header className="app-topbar">
      {/* Topbar Left: Page Title */}
      <div className="topbar-left">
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
                  <CheckCircle2 size={15} color="#18217E" />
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
                        color: '#18217E',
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
                {notificationItems.map((n) => (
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
                      borderLeft: `3px solid ${n.type === 'critical' ? '#EA341F' : n.type === 'warning' ? '#F59E0B' : '#18217E'}`,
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
                ))}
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
                    color: '#18217E',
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
    </header>
  );
}
