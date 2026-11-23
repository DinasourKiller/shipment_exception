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
} from 'lucide-react';

export default function Sidebar({ currentView, onNavigate, isCollapsed, onToggleCollapse }) {
  const { user, role, logout } = useAuth();
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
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

  // Define role-specific navigation menus strictly conforming to Document 2.4.0 Section 3
  const getNavItems = () => {
    const r = (role || '').toLowerCase();

    // 3.2 Control Tower Analyst
    if (r.includes('analyst') || r.includes('control tower')) {
      return [
        { id: 'analyst_dashboard', label: 'Control Tower Dashboard', icon: LayoutDashboard },
        { id: 'analyst_shipments', label: 'Shipments', icon: Package },
        { id: 'analyst_queue', label: 'Exception Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
        { id: 'analyst_investigation', label: 'Investigation Workspace', icon: Search },
        { id: 'analyst_war_room', label: 'War Room', icon: Flame, badge: 'LIVE', badgeColor: '#EA341F' },
        { id: 'analyst_recoveries', label: 'Recovery Requests', icon: RefreshCw },
        { id: 'analyst_onboarding', label: 'Shipment Onboarding', icon: Plus },
        { id: 'analyst_events', label: 'Telemetry & Events Log', icon: Activity },
        { id: 'analyst_history', label: 'Exception History', icon: Clock },
      ];
    }

    // 3.3 Dispatcher / Transport Planner
    if (r.includes('dispatcher') || r.includes('planner')) {
      return [
        { id: 'dispatcher_dashboard', label: 'Dispatcher Dashboard', icon: LayoutDashboard },
        { id: 'dispatcher_queue', label: 'Triage Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#B45309' },
        { id: 'dispatcher_planning', label: 'Planning & Routing', icon: Navigation },
        { id: 'dispatcher_recoveries', label: 'Carrier Recovery Ops', icon: RefreshCw },
        { id: 'dispatcher_tracking', label: 'Live Fleet Tracking', icon: MapPin },
        { id: 'dispatcher_carriers', label: 'Carrier Capacity', icon: Truck },
        { id: 'dispatcher_approvals', label: 'Approvals & Escalations', icon: CheckCircle },
        { id: 'dispatcher_escalations', label: 'Emergency Escalations', icon: Flame },
      ];
    }

    // 3.4 Carrier Operations User
    if (r.includes('carrier')) {
      return [
        { id: 'carrier_dashboard', label: 'Carrier Dashboard', icon: LayoutDashboard },
        { id: 'carrier_requests', label: 'Recovery Requests', icon: RefreshCw, badge: '1 Action', badgeColor: '#10B981' },
        { id: 'carrier_shipments', label: 'Active Shipments', icon: Package },
        { id: 'carrier_vehicles', label: 'Vehicles & Drivers', icon: Truck },
        { id: 'carrier_execution', label: 'Dispatch Execution', icon: Navigation },
        { id: 'carrier_disruptions', label: 'Report Disruption', icon: AlertOctagon },
        { id: 'carrier_delivery', label: 'Delivery Confirmation', icon: CheckCircle },
      ];
    }

    // 3.5 Warehouse Supervisor
    if (r.includes('warehouse')) {
      return [
        { id: 'warehouse_dashboard', label: 'Warehouse Dashboard', icon: Home },
        { id: 'warehouse_shipments', label: 'Inbound & Outbound', icon: Package },
        { id: 'warehouse_readiness', label: 'Shipment Readiness', icon: Thermometer },
        { id: 'warehouse_docks', label: 'Dock Scheduling & Bays', icon: Truck },
        { id: 'warehouse_picking', label: 'Picking & Staging', icon: Layers },
        { id: 'warehouse_loading', label: 'Loading & Handover', icon: CheckCircle },
        { id: 'warehouse_diverted', label: 'Diverted Freight', icon: AlertTriangle },
      ];
    }

    // 3.6 Customer Service
    if (r.includes('customer service') || r.includes('cs') || r.includes('support')) {
      return [
        { id: 'cs_dashboard', label: 'CS Dashboard', icon: LayoutDashboard },
        { id: 'cs_shipments', label: 'Monitored Shipments', icon: Package },
        { id: 'cs_shipment_detail', label: 'Customer-Facing Detail', icon: FileText },
        { id: 'cs_queue', label: 'Customer Service Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
        { id: 'cs_compose', label: 'Compose Communication', icon: Mail },
        { id: 'cs_ai_assistant', label: 'CS AI Copilot', icon: Bot },
        { id: 'cs_escalations', label: 'Escalate to Operations', icon: Flame },
      ];
    }

    // 3.7 Customer / Enterprise Shipper
    if (r.includes('customer') || r.includes('shipper')) {
      return [
        { id: 'customer_home', label: 'Customer Home', icon: Home },
        { id: 'customer_track', label: 'Track Shipment', icon: Search },
        { id: 'customer_shipment_detail', label: 'Shipment Detail', icon: Package },
        { id: 'customer_notifications', label: 'Notifications', icon: Bell },
        { id: 'cust_queries', label: 'Support Queries', icon: FileText },
        { id: 'cust_ai_assistant', label: 'Customer AI Assistant', icon: Bot },
      ];
    }

    // 3.1 Administrator (Default Governance Scope)
    return [
      { id: 'dashboard', label: 'Dashboard', icon: Home },
      { id: 'users', label: 'User & Access', icon: Users },
      { id: 'carriers', label: 'Carrier Management', icon: Truck },
      { id: 'resources', label: 'Resource Overview', icon: Layers },
      { id: 'analytics', label: 'Analytics & Reports', icon: TrendingUp },
      { id: 'exceptions', label: 'Exception History', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
      { id: 'sla_rules', label: 'SLA & Rules', icon: Clock },
      { id: 'notifications_config', label: 'Notification Templates', icon: Mail },
      { id: 'ai_config', label: 'AI & Approvals', icon: Bot },
      { id: 'audit', label: 'Audit Log', icon: FileText },
    ];
  };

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
                        background: item.badgeColor || '#18217E',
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
            <div style={{ fontWeight: 700, color: '#0D5CE5', marginTop: '2px' }}>{user?.role || role}</div>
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
