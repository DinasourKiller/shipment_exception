import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import {
  LayoutDashboard,
  Package,
  AlertTriangle,
  FileText,
  MapPin,
  Truck,
  Users,
  BarChart3,
  TrendingUp,
  Clock,
  ShieldCheck,
  Activity,
  Search,
  Flame,
  RefreshCw,
  Navigation,
  CheckCircle,
  AlertOctagon,
  Home,
  Thermometer,
  Bot,
  LogOut,
  ChevronUp,
  Layers,
  Plus,
  Mail,
  Bell,
  Settings,
  Database,
  ChevronDown,
} from 'lucide-react';

export default function Sidebar({ currentView, onNavigate, isCollapsed, onToggleCollapse }) {
  const { user, role, logout } = useAuth();
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [configSectionOpen, setConfigSectionOpen] = useState(true);
  const [openExceptionsCount, setOpenExceptionsCount] = useState(null);

  // Dynamic fetch of live open exceptions count from PostgreSQL
  useEffect(() => {
    let isMounted = true;
    async function fetchExceptionCount() {
      try {
        const res = await api.getExceptions({ status: 'OPEN', page_size: 1 });
        if (res.ok && res.data) {
          const total = res.data.data?.total !== undefined
            ? res.data.data.total
            : (res.data.data?.items?.length || 0);
          if (isMounted) setOpenExceptionsCount(total);
        }
      } catch (e) {
        console.warn('Sidebar exception count fetch error:', e);
      }
    }

    fetchExceptionCount();

    // Listen to real-time alerts to keep badge count in sync
    const unsubscribeWs = api.connectWebSocket((wsEvent) => {
      if (wsEvent?.type === 'ALERT' || wsEvent?.type === 'EXCEPTION_STATUS' || wsEvent?.type === 'WEBHOOK_EVENT') {
        fetchExceptionCount();
      }
    });

    return () => {
      isMounted = false;
      if (unsubscribeWs && typeof unsubscribeWs === 'function') {
        unsubscribeWs();
      }
    };
  }, []);

  const exceptionsBadge = openExceptionsCount !== null && openExceptionsCount > 0 ? String(openExceptionsCount) : null;

  // Define role-specific navigation menus strictly conforming to SEM Specification
  const getNavItems = () => {
    const r = (role || '').toLowerCase();

    // 1. Control Tower Analyst (Dashboard, Shipments, Exception Queue, Recovery Requests, Exception History)
    if (r.includes('analyst') || r.includes('control tower')) {
      return [
        { id: 'analyst_dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'analyst_shipments', label: 'Shipments', icon: Package },
        { id: 'analyst_queue', label: 'Exception Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
        // { id: 'analyst_planning', label: 'Planning & Routing', icon: Navigation },
        { id: 'analyst_recoveries', label: 'Recovery Requests', icon: RefreshCw },
        // { id: 'analyst_tracking', label: 'Live Fleet Tracking', icon: MapPin },
        // { id: 'analyst_carriers', label: 'Carrier Capacity', icon: Truck },
        { id: 'analyst_history', label: 'Exception History', icon: Clock },
      ];
    }

    // 3. Carrier (Dashboard, Assignment Requests, My Shipments, Vehicle Management, Driver Management, Shipment Execution, Disruption Reporting, Activity History)
    if (r.includes('carrier')) {
      return [
        { id: 'carrier_dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'carrier_requests', label: 'Assignment Requests', icon: RefreshCw },
        { id: 'carrier_shipments', label: 'My Shipments', icon: Package },
        { id: 'carrier_vehicles', label: 'Vehicle Management', icon: Truck },
        { id: 'carrier_drivers', label: 'Driver Management', icon: Users },
        { id: 'carrier_execution', label: 'Shipment Execution', icon: Navigation },
        { id: 'carrier_disruptions', label: 'Disruption Reporting', icon: AlertOctagon },
        { id: 'carrier_history', label: 'Activity History', icon: Clock },
        // { id: 'carrier_delivery', label: 'Delivery Confirmation', icon: CheckCircle }, // Commented out per SEM spec (handled inside Shipment Execution)
      ];
    }

    // 4. Warehouse (Dashboard, Warehouse Readiness, Dock Scheduling, Activity History)
    if (r.includes('warehouse')) {
      return [
        { id: 'warehouse_dashboard', label: 'Dashboard', icon: Home },
        // { id: 'warehouse_shipments', label: 'Inbound & Outbound', icon: Package }, // Commented out per SEM spec
        { id: 'warehouse_readiness', label: 'Warehouse Readiness', icon: Thermometer },
        { id: 'warehouse_docks', label: 'Dock Scheduling', icon: Truck },
        // { id: 'warehouse_picking', label: 'Picking & Staging', icon: Layers }, // Commented out per SEM spec
        // { id: 'warehouse_loading', label: 'Loading & Handover', icon: CheckCircle }, // Commented out per SEM spec
        // { id: 'warehouse_diverted', label: 'Diverted Freight', icon: AlertTriangle }, // Commented out per SEM spec
        { id: 'warehouse_history', label: 'Activity History', icon: Clock },
      ];
    }

    // 5. Customer Service (Dashboard, Shipment Search, Communication Queue, Communication History, AI Support)
    if (r.includes('customer service') || r.includes('cs') || r.includes('support')) {
      return [
        { id: 'cs_dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'cs_shipments', label: 'Shipment Search', icon: Search },
        // { id: 'cs_shipment_detail', label: 'Customer-Facing Detail', icon: FileText }, // Commented out per SEM spec
        { id: 'cs_queue', label: 'Communication Queue', icon: Mail, badge: exceptionsBadge, badgeColor: '#EA341F' },
        // { id: 'cs_compose', label: 'Compose Communication', icon: Mail }, // Commented out per SEM spec
        { id: 'cs_history', label: 'Communication History', icon: Clock },
        { id: 'cs_ai_assistant', label: 'AI Support', icon: Bot },
        // { id: 'cs_escalations', label: 'Escalate to Operations', icon: Flame }, // Commented out per SEM spec
      ];
    }

    // 6. Customer / Enterprise Shipper (Dashboard, Track Shipment, Notifications & Updates, Contact Support, My Support Queries, Delivery History, AI Self-Service Assistant)
    if (r.includes('customer') || r.includes('shipper')) {
      return [
        { id: 'customer_home', label: 'Dashboard', icon: Home },
        { id: 'customer_track', label: 'Track Shipment', icon: Search },
        // { id: 'customer_shipment_detail', label: 'Shipment Detail', icon: Package }, // Commented out per SEM spec
        { id: 'customer_notifications', label: 'Notifications & Updates', icon: Bell },
        { id: 'customer_support', label: 'Contact Support', icon: Mail },
        { id: 'cust_queries', label: 'My Support Queries', icon: FileText },
        { id: 'customer_history', label: 'Delivery History', icon: CheckCircle },
        { id: 'cust_ai_assistant', label: 'AI Self-Service Assistant', icon: Bot },
      ];
    }

    // 7. Admin role (Dashboard, User & Access, Carrier Management, Analytics & Reports, Exception History, Audit Log + Configuration section)
    return [
      { id: 'dashboard', label: 'Dashboard', icon: Home },
      { id: 'users', label: 'User & Access', icon: Users },
      { id: 'carriers', label: 'Carrier Management', icon: Truck },
      { id: 'analytics', label: 'Analytics & Reports', icon: TrendingUp },
      { id: 'exceptions', label: 'Exception History', icon: Clock, badge: exceptionsBadge, badgeColor: '#EA341F' },
      { id: 'audit', label: 'Audit Log', icon: FileText },
    ];
  };

  const rLower = (role || '').toLowerCase();
  const isAdminRole =
    !rLower.includes('analyst') &&
    !rLower.includes('control tower') &&
    !rLower.includes('carrier') &&
    !rLower.includes('warehouse') &&
    !rLower.includes('customer') &&
    !rLower.includes('shipper') &&
    !rLower.includes('support') &&
    !rLower.includes('cs');

  const configNavItems = isAdminRole
    ? [
        { id: 'sla_rules', label: 'SLA & Rules', icon: ShieldCheck },
        { id: 'notifications_config', label: 'Email & Notifications', icon: Mail },
        { id: 'ai_config', label: 'AI & Approvals', icon: Bot },
        { id: 'database_config', label: 'Database Config', icon: Database },
      ]
    : [];

  const navItems = getNavItems();

  return (
    <aside className="app-sidebar" style={{ width: isCollapsed ? 68 : 236, minWidth: isCollapsed ? 68 : 236 }}>
      {/* Brand Top Header */}
      <div className="sidebar-top">
        <div className="sidebar-brand" onClick={() => onNavigate(user?.defaultRoute || 'dashboard')}>
          <div className="brand-logo-icon">
            <Layers size={18} color="#FFFFFF" />
          </div>
          {!isCollapsed && <span className="brand-name">BRIDGES</span>}
        </div>
        <button className="sidebar-collapse-btn" onClick={onToggleCollapse} title="Toggle Sidebar">
          {isCollapsed ? '→' : '←'}
        </button>
      </div>

      {/* Navigation Menu */}
      <nav className="sidebar-nav" style={{ paddingBottom: '40px', flex: 1, overflowY: 'auto' }}>
        <ul className="nav-list" style={{ gap: '2px' }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            return (
              <li key={item.id}>
                <div
                  className={`nav-link ${isActive ? 'active' : ''}`}
                  onClick={() => onNavigate(item.id)}
                  title={item.label}
                  style={{ padding: '7.5px 12px', fontSize: '12px' }}
                >
                  <div className="nav-link-left">
                    <span className="nav-icon">
                      <Icon size={17} />
                    </span>
                    {!isCollapsed && <span className="nav-label">{item.label}</span>}
                  </div>
                  {!isCollapsed && item.badge && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: 9999,
                        background: item.badgeColor || '#0F172A',
                        color: '#FFFFFF',
                      }}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        {/* Configuration Section */}
        {configNavItems.length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #E2E8F0' }}>
            {!isCollapsed && (
              <div
                onClick={() => setConfigSectionOpen((prev) => !prev)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '4px 12px 8px',
                  cursor: 'pointer',
                  userSelect: 'none',
                  color: '#64748B',
                  fontSize: 10.5,
                  fontWeight: 800,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Settings size={13} />
                  <span>Configuration</span>
                </span>
                {configSectionOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </div>
            )}

            {(isCollapsed || configSectionOpen) && (
              <ul className="nav-list" style={{ gap: '2px' }}>
                {configNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentView === item.id;
                  return (
                    <li key={item.id}>
                      <div
                        className={`nav-link ${isActive ? 'active' : ''}`}
                        onClick={() => onNavigate(item.id)}
                        title={item.label}
                        style={{ padding: '7.5px 12px', fontSize: '12px' }}
                      >
                        <div className="nav-link-left">
                          <span className="nav-icon">
                            <Icon size={17} />
                          </span>
                          {!isCollapsed && <span className="nav-label">{item.label}</span>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </nav>

      {/* User Profile Popover */}
      {profileDropdownOpen && !isCollapsed && (
        <div
          style={{
            position: 'absolute',
            bottom: 70,
            left: 12,
            width: 224,
            background: '#FFFFFF',
            borderRadius: 12,
            boxShadow: '0 12px 30px rgba(15, 23, 42, 0.15)',
            border: '1px solid #E2E8F0',
            padding: '12px',
            zIndex: 100,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
            <img
              src={user?.avatar}
              alt={user?.name}
              style={{ width: '32px', height: '32px', borderRadius: '50%' }}
            />
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                {user?.name || 'Operator'}
              </div>
              <div style={{ fontSize: '11px', color: '#64748B', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                {user?.email}
              </div>
            </div>
          </div>
          <div style={{ padding: '6px 8px', background: '#F8FAFC', borderRadius: '6px', fontSize: '11px', color: '#334155', marginBottom: '10px' }}>
            <div style={{ fontSize: '10px', color: '#94A3B8', fontWeight: 600, textTransform: 'uppercase' }}>Assigned RBAC Role</div>
            <div style={{ fontWeight: 700, color: '#0F172A', marginTop: '2px' }}>{user?.role || role}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              setProfileDropdownOpen(false);
              logout();
            }}
            style={{
              width: '100%',
              padding: '7px 0',
              border: '1px solid #FCA5A5',
              backgroundColor: '#FEF2F2',
              color: '#B91C1C',
              borderRadius: '6px',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <LogOut size={13} />
            <span>Sign Out Workstation</span>
          </button>
        </div>
      )}

      {/* Sidebar Footer: Profile Card */}
      <div className="sidebar-footer">
        <div
          className="user-profile-card"
          onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
          title="Click to Switch Role Workspace"
        >
          <div className="profile-avatar-wrap">
            <img src={user?.avatar} alt={user?.name} className="profile-avatar-img" />
          </div>
          {!isCollapsed && (
            <>
              <div className="profile-info-wrap">
                <span className="profile-name">{user?.name}</span>
                <span className="profile-sub">{user?.title || role}</span>
              </div>
              <ChevronUp size={14} className="profile-chevron" />
            </>
          )}
          <button
            className="profile-logout-icon-btn"
            onClick={(e) => {
              e.stopPropagation();
              logout();
            }}
            title="Log Out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
