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

  // Define role-specific navigation menus
  const getNavItems = () => {
    switch (role) {
      case 'Control Tower Analyst':
        return [
          { id: 'analyst_dashboard', label: 'Analyst Overview', icon: LayoutDashboard },
          { id: 'shipments', label: 'Active Shipments', icon: Package },
          { id: 'exceptions', label: 'Exception Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
          { id: 'investigation', label: 'Investigation Workspace', icon: Search },
          { id: 'war_room', label: 'War Room Command', icon: Flame, badge: 'LIVE', badgeColor: '#EA341F' },
          { id: 'recovery', label: 'Recovery Requests', icon: RefreshCw },
          { id: 'geofences', label: 'Geofence Corridors', icon: MapPin },
          { id: 'claims', label: 'Claims Ledger', icon: FileText },
        ];
      case 'Dispatcher / Transport Planner':
        return [
          { id: 'dispatcher_dashboard', label: 'Dispatcher Hub', icon: LayoutDashboard },
          { id: 'shipments', label: 'Corridor Shipments', icon: Package },
          { id: 'exceptions', label: 'Triage Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#B45309' },
          { id: 'recovery', label: 'Carrier Recovery Tenders', icon: RefreshCw },
          { id: 'geofences', label: 'Corridor & Geofences', icon: MapPin },
          { id: 'tracking', label: 'Live Highway Map', icon: Navigation },
        ];
      case 'Carrier Operations User':
        return [
          { id: 'carrier_dashboard', label: 'Carrier Hub (CAR-01)', icon: LayoutDashboard },
          { id: 'recovery', label: 'Recovery Tenders', icon: RefreshCw, badge: '1 Action', badgeColor: '#10B981' },
          { id: 'shipments', label: 'Assigned Shipments', icon: Package },
          { id: 'delivery', label: 'Delivery & ePOD', icon: CheckCircle },
          { id: 'exceptions', label: 'Report Disruption', icon: AlertOctagon },
        ];
      case 'Warehouse Supervisor':
        return [
          { id: 'warehouse_dashboard', label: 'Warehouse Hub', icon: LayoutDashboard },
          { id: 'warehouse', label: 'Dock Bays & Staging', icon: Home },
          { id: 'shipments', label: 'Inbound / Outbound', icon: Package },
          { id: 'delivery', label: 'Security Gate Handover', icon: CheckCircle },
          { id: 'exceptions', label: 'Dock Exceptions', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
        ];
      case 'Customer Service':
        return [
          { id: 'cs_dashboard', label: 'CS Overview', icon: LayoutDashboard },
          { id: 'shipments', label: 'Monitored Accounts', icon: Package },
          { id: 'exceptions', label: 'Customer Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
          { id: 'ai_copilot', label: 'CS AI Copilot', icon: Bot },
        ];
      case 'Customer':
        return [
          { id: 'customer_home', label: 'Shipper Home', icon: LayoutDashboard },
          { id: 'shipments', label: 'Track My Orders', icon: Search },
          { id: 'ai_copilot', label: '24/7 AI Assistant', icon: Bot },
        ];
      case 'Administrator':
      default:
        return [
          { id: 'dashboard', label: 'Control Tower', icon: LayoutDashboard },
          { id: 'shipments', label: 'Shipments Ledger', icon: Package },
          { id: 'exceptions', label: 'Exceptions & SLA', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
          { id: 'recovery', label: 'Carrier Recovery', icon: RefreshCw },
          { id: 'claims', label: 'Claims & Settlement', icon: FileText, badge: 'SLA', badgeColor: '#424989' },
          { id: 'geofences', label: 'Geofences & Dwell', icon: MapPin },
          { id: 'delivery', label: 'e-POD Delivery', icon: CheckCircle },
          { id: 'carriers', label: 'Carrier Network', icon: Truck },
          { id: 'users', label: 'Users & RBAC', icon: Users },
          { id: 'analytics', label: 'Analytics & KPIs', icon: BarChart3 },
          { id: 'audit', label: 'Cryptographic Audit', icon: ShieldCheck },
          { id: 'diagnostics', label: 'System Health', icon: Activity, badge: '100%', badgeColor: '#10B981' },
        ];
    }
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
