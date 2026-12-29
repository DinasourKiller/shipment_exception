import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import Modal from '../common/Modal';
import api from '../../services/api';
import BrandLogo from '../common/BrandLogo';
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
  Plug,
  Sliders,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Eye,
  EyeOff,
  ShieldAlert,
} from 'lucide-react';

export default function Sidebar({ currentView, onNavigate, isCollapsed, onToggleCollapse }) {
  const { user, role, logout } = useAuth();
  const { showToast } = useToast();
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [configSectionOpen, setConfigSectionOpen] = useState(true);
  const [analyticsSectionOpen, setAnalyticsSectionOpen] = useState(() => (currentView || '').startsWith('analytics'));
  const [openExceptionsCount, setOpenExceptionsCount] = useState(null);
  const [csQueueCount, setCsQueueCount] = useState(null);

  // Change Password + Human Verification (CAPTCHA) Modal State
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [captchaData, setCaptchaData] = useState({ captcha_id: '', svg_data_uri: '' });
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [pwdForm, setPwdForm] = useState({
    captcha_answer: '',
    current_password: '',
    new_password: '',
    confirm_password: '',
  });
  const [pwdError, setPwdError] = useState('');
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [showCurrentPwd, setShowCurrentPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);

  const loadCaptcha = async () => {
    setCaptchaLoading(true);
    try {
      const res = await api.getChangePasswordCaptcha();
      if (res.ok && res.data?.data) {
        setCaptchaData(res.data.data);
      } else {
        setPwdError('Unable to load human verification CAPTCHA.');
      }
    } catch {
      setPwdError('Network error loading CAPTCHA.');
    } finally {
      setCaptchaLoading(false);
    }
  };

  const openChangePasswordModal = () => {
    setProfileDropdownOpen(false);
    setPwdError('');
    setPwdForm({
      captcha_answer: '',
      current_password: '',
      new_password: '',
      confirm_password: '',
    });
    setShowCurrentPwd(false);
    setShowNewPwd(false);
    setPwdModalOpen(true);
    loadCaptcha();
  };

  const handleChangePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwdError('');

    if (!pwdForm.captcha_answer.trim()) {
      setPwdError('Please complete the human verification CAPTCHA first.');
      return;
    }
    if (!pwdForm.current_password) {
      setPwdError('Please enter your current password.');
      return;
    }
    const np = pwdForm.new_password || '';
    if (
      np.length < 8 ||
      !/[A-Z]/.test(np) ||
      !/[a-z]/.test(np) ||
      !/\d/.test(np) ||
      !/[^A-Za-z0-9]/.test(np)
    ) {
      setPwdError('New password must be 8+ characters with uppercase, lowercase, number, and symbol.');
      return;
    }
    if (np !== pwdForm.confirm_password) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    if (np === pwdForm.current_password) {
      setPwdError('New password must be different from your current password.');
      return;
    }

    setPwdSubmitting(true);
    try {
      const res = await api.changePassword({
        current_password: pwdForm.current_password,
        new_password: np,
        captcha_id: captchaData.captcha_id,
        captcha_answer: pwdForm.captcha_answer.trim().toUpperCase(),
      });
      if (res.ok) {
        setPwdModalOpen(false);
        showToast('Password changed successfully! Please sign in with your new password.', 'success');
        logout();
      } else {
        const msg = res.data?.error?.message || res.data?.detail || 'Failed to change password.';
        setPwdError(msg);
        setPwdForm((prev) => ({ ...prev, captcha_answer: '' }));
        loadCaptcha();
      }
    } catch {
      setPwdError('Network error updating password.');
      loadCaptcha();
    } finally {
      setPwdSubmitting(false);
    }
  };

  // Dynamic fetch of live open exceptions / CS queue count from PostgreSQL
  useEffect(() => {
    let isMounted = true;
    const r = (role || '').toLowerCase();
    const isCs = r.includes('customer service') || r.includes('cs') || r.includes('support');

    async function fetchCounts() {
      try {
        if (isCs) {
          const res = await api.getSupportTickets({ limit: 100 });
          if (res.ok && Array.isArray(res.data?.data)) {
            const openTickets = res.data.data.filter(
              (t) => !['completed', 'closed', 'resolved', 'sent'].includes((t.status || '').toLowerCase())
            ).length;
            if (isMounted) setCsQueueCount(openTickets);
          }
        } else {
          const res = await api.getExceptions({ status: 'OPEN', page_size: 1 });
          if (res.ok && res.data) {
            const total = res.data.data?.total !== undefined
              ? res.data.data.total
              : (res.data.data?.items?.length || 0);
            if (isMounted) setOpenExceptionsCount(total);
          }
        }
      } catch (e) {
        console.warn('Sidebar badge count fetch error:', e);
      }
    }

    fetchCounts();

    // Listen to real-time alerts & CS queue updates to keep badge count in sync
    const handleCsQueueUpdated = () => fetchCounts();
    window.addEventListener('cs-queue-updated', handleCsQueueUpdated);

    const unsubscribeWs = api.connectWebSocket((wsEvent) => {
      if (wsEvent?.type === 'ALERT' || wsEvent?.type === 'EXCEPTION_STATUS' || wsEvent?.type === 'WEBHOOK_EVENT' || wsEvent?.type === 'POLL_SYNC') {
        fetchCounts();
      }
    });

    return () => {
      isMounted = false;
      window.removeEventListener('cs-queue-updated', handleCsQueueUpdated);
      if (unsubscribeWs && typeof unsubscribeWs === 'function') {
        unsubscribeWs();
      }
    };
  }, [role]);

  const exceptionsBadge = openExceptionsCount !== null && openExceptionsCount > 0 ? String(openExceptionsCount) : null;
  const csQueueBadge = csQueueCount !== null && csQueueCount > 0 ? String(csQueueCount) : null;

  // Define role-specific navigation menus strictly conforming to SEM Specification
  const getNavItems = () => {
    const r = (role || '').toLowerCase();

    // 1. Control Tower Analyst (Dashboard, Shipments, Exception Queue, Carrier Management, Analytics & Reports)
    if (r.includes('analyst') || r.includes('control tower')) {
      return [
        { id: 'analyst_dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'analyst_shipments', label: 'Shipments', icon: Package },
        { id: 'analyst_queue', label: 'Exception Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
        { id: 'analyst_carriers', label: 'Carrier Management', icon: Truck },
        { id: 'analytics', label: 'Analytics & Reports', icon: TrendingUp },
        { id: 'notification_centre', label: 'Notification Centre', icon: Bell },
      ];
    }

    // 3. Carrier (Dashboard, Assignment Requests, My Shipments, Vehicle Management, Driver Management, Live GPS Tracking, Disruption Reporting, Activity History)
    if (r.includes('carrier')) {
      return [
        { id: 'carrier_dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'carrier_requests', label: 'Assignment Requests', icon: RefreshCw },
        { id: 'carrier_shipments', label: 'My Shipments', icon: Package },
        { id: 'carrier_vehicles', label: 'Vehicle Management', icon: Truck },
        { id: 'carrier_drivers', label: 'Driver Management', icon: Users },
        { id: 'carrier_gps', label: 'Live GPS Tracking', icon: MapPin },
        { id: 'carrier_disruptions', label: 'Disruption Reporting', icon: AlertOctagon },
        { id: 'carrier_history', label: 'Activity History', icon: Clock },
        { id: 'notification_centre', label: 'Notification Centre', icon: Bell },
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
        { id: 'notification_centre', label: 'Notification Centre', icon: Bell },
      ];
    }

    // 5. Customer Service (Dashboard, Shipment Search, Communication Queue, Communication History, AI Support)
    if (r.includes('customer service') || r.includes('cs') || r.includes('support')) {
      return [
        { id: 'cs_dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'cs_shipments', label: 'Shipment Search', icon: Search },
        // { id: 'cs_shipment_detail', label: 'Customer-Facing Detail', icon: FileText }, // Commented out per SEM spec
        { id: 'cs_queue', label: 'Communication Queue', icon: Mail, badge: csQueueBadge, badgeColor: '#EA341F' },
        // { id: 'cs_compose', label: 'Compose Communication', icon: Mail }, // Commented out per SEM spec
        { id: 'cs_history', label: 'Communication History', icon: Clock },
        { id: 'cs_ai_assistant', label: 'AI Support', icon: Bot },
        { id: 'notification_centre', label: 'Notification Centre', icon: Bell },
        // { id: 'cs_escalations', label: 'Escalate to Operations', icon: Flame }, // Commented out per SEM spec
      ];
    }

    // 6. Customer / Enterprise Shipper (Dashboard, Track Shipment, Notifications & Updates, Contact Support, My Support Queries, Delivery History)
    if (r.includes('customer') || r.includes('shipper')) {
      return [
        { id: 'customer_home', label: 'Dashboard', icon: Home },
        { id: 'customer_track', label: 'Track Shipment', icon: Search },
        // { id: 'customer_shipment_detail', label: 'Shipment Detail', icon: Package }, // Commented out per SEM spec
        { id: 'customer_notifications', label: 'Notifications & Updates', icon: Bell },
        { id: 'customer_support', label: 'Contact Support', icon: Mail },
        { id: 'cust_queries', label: 'My Support Queries', icon: FileText },
        { id: 'customer_history', label: 'Delivery History', icon: CheckCircle },
        { id: 'notification_centre', label: 'Notification Centre', icon: Bell },
      ];
    }

    // 7. Admin role (Dashboard, User & Access, Carrier Management, Analytics & Reports, Exception Queue, Audit Log + Configuration section)
    return [
      { id: 'dashboard', label: 'Dashboard', icon: Home },
      { id: 'users', label: 'User & Access', icon: Users },
      { id: 'carriers', label: 'Carrier Management', icon: Truck },
      { id: 'analytics', label: 'Analytics & Reports', icon: TrendingUp },
      { id: 'exceptions', label: 'Exception Queue', icon: AlertTriangle, badge: exceptionsBadge, badgeColor: '#EA341F' },
      { id: 'audit', label: 'Audit Log', icon: FileText },
      { id: 'notification_centre', label: 'Notification Centre', icon: Bell },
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
      { id: 'notifications_config', label: 'Email & Notifications', icon: Mail },
      { id: 'integrations_config', label: 'Integrations & Connectors', icon: Plug },
      { id: 'ai_config', label: 'AI & Approvals', icon: Bot },
      { id: 'database_config', label: 'Database Config', icon: Database },
    ]
    : [];

  const navItems = getNavItems();

  return (
    <aside className="app-sidebar" style={{ width: isCollapsed ? 72 : 236, minWidth: isCollapsed ? 72 : 236 }}>
      {/* Brand Top Header */}
      <div
        className="sidebar-top"
        style={{
          minHeight: 56,
          height: 56,
          padding: isCollapsed ? '0 8px' : '0 14px',
          justifyContent: isCollapsed ? 'center' : 'flex-start',
          position: 'relative',
        }}
      >
        <div
          className="sidebar-brand"
          onClick={() => onNavigate(user?.defaultRoute || 'dashboard')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: isCollapsed ? 'center' : 'flex-start',
            cursor: 'pointer',
            width: isCollapsed ? '100%' : 'auto',
          }}
        >
          <BrandLogo collapsed={isCollapsed} size="sm" />
        </div>
        <button
          type="button"
          className="sidebar-notch-toggle"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!isCollapsed}
          title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <svg
            className="sidebar-notch-svg"
            width="20"
            height="56"
            viewBox="0 0 20 56"
            aria-hidden="true"
            focusable="false"
          >
            <path
              className="sidebar-notch-path"
              d="M 0 0 C 0 11, 18 15, 18 28 C 18 41, 0 45, 0 56 Z"
            />
            <path
              className="sidebar-notch-edge"
              d="M 0 0 C 0 11, 18 15, 18 28 C 18 41, 0 45, 0 56"
              fill="none"
            />
          </svg>
          <span className="sidebar-notch-icon">
            {isCollapsed ? <ChevronRight size={13} strokeWidth={2.6} /> : <ChevronLeft size={13} strokeWidth={2.6} />}
          </span>
        </button>
      </div>

      {/* Navigation Menu */}
      <nav className="sidebar-nav" style={{ paddingBottom: '40px', flex: 1, overflowY: 'auto' }}>
        <ul className="nav-list" style={{ gap: '2px' }}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isAnalyticsParent = item.id === 'analytics';
            const isActive = isAnalyticsParent
              ? (isCollapsed && (currentView === 'analytics' || (currentView || '').startsWith('analytics_')))
              : currentView === item.id;
            const analyticsSubItems = [
              { id: 'analytics_overview', label: 'Charts & Trends', icon: BarChart3 },
              { id: 'analytics_scorecards', label: 'Carrier Scorecards', icon: Truck },
              { id: 'analytics_pareto', label: 'Root Cause Pareto', icon: Activity },
              { id: 'analytics_report', label: 'Exceptions Report', icon: FileText },
            ];
            return (
              <li key={item.id}>
                <div
                  className={`nav-link ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    if (isAnalyticsParent && !isCollapsed) {
                      setAnalyticsSectionOpen((o) => !o);
                      if (!(currentView || '').startsWith('analytics')) {
                        onNavigate('analytics_overview');
                      }
                    } else {
                      onNavigate(item.id);
                    }
                  }}
                  title={item.label}
                  style={
                    isCollapsed
                      ? { width: 42, height: 42, padding: 0, margin: '2px auto', justifyContent: 'center', fontSize: '12px' }
                      : { padding: '7.5px 12px', fontSize: '12px' }
                  }
                >
                  <div className="nav-link-left">
                    <span className="nav-icon">
                      <Icon size={17} />
                    </span>
                    {!isCollapsed && <span className="nav-label">{item.label}</span>}
                  </div>
                  {!isCollapsed && isAnalyticsParent && (
                    <span style={{ opacity: 0.75, display: 'inline-flex', alignItems: 'center' }}>
                      {analyticsSectionOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                  )}
                  {!isCollapsed && !isAnalyticsParent && item.badge && (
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
                {!isCollapsed && isAnalyticsParent && analyticsSectionOpen && (
                  <ul className="nav-list" style={{ gap: '2px', marginTop: 2, paddingLeft: 14 }}>
                    {analyticsSubItems.map((sub) => {
                      const SubIcon = sub.icon;
                      const subActive = currentView === sub.id || (sub.id === 'analytics_overview' && currentView === 'analytics');
                      return (
                        <li key={sub.id}>
                          <div
                            className={`nav-link ${subActive ? 'active' : ''}`}
                            onClick={() => onNavigate(sub.id)}
                            title={sub.label}
                            style={{ padding: '6px 10px', fontSize: '11.5px' }}
                          >
                            <div className="nav-link-left">
                              <span className="nav-icon">
                                <SubIcon size={14} />
                              </span>
                              <span className="nav-label">{sub.label}</span>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>

        {/* Configuration Section */}
        {configNavItems.length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(15, 23, 42, 0.14)' }}>
            {!isCollapsed && (
              <div
                className="sidebar-config-header"
                onClick={() => setConfigSectionOpen((prev) => !prev)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '4px 12px 8px',
                  cursor: 'pointer',
                  userSelect: 'none',
                  color: '#0F172A',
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
                        style={
                    isCollapsed
                      ? { width: 42, height: 42, padding: 0, margin: '2px auto', justifyContent: 'center', fontSize: '12px' }
                      : { padding: '7.5px 12px', fontSize: '12px' }
                  }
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
      {profileDropdownOpen && (
        <div
          className="sidebar-profile-popover"
          style={{
            position: 'absolute',
            bottom: isCollapsed ? 12 : 70,
            left: isCollapsed ? 'calc(100% + 10px)' : 12,
            width: 224,
            background: 'var(--color-white, #FFFFFF)',
            borderRadius: 12,
            boxShadow: '0 12px 30px rgba(15, 23, 42, 0.22)',
            border: '1px solid var(--color-border, #E2E8F0)',
            padding: '12px',
            zIndex: 1300,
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
            onClick={openChangePasswordModal}
            style={{
              width: '100%',
              padding: '7px 0',
              border: '1px solid #CBD5E1',
              backgroundColor: '#F8FAFC',
              color: '#0F172A',
              borderRadius: '6px',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              marginBottom: '8px',
            }}
          >
            <KeyRound size={13} />
            <span>Change Password</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setProfileDropdownOpen(false);
              setLogoutConfirmOpen(true);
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
              setProfileDropdownOpen(false);
              setLogoutConfirmOpen(true);
            }}
            title="Log Out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>

      {/* Logout Confirmation Modal */}
      {logoutConfirmOpen && (
        <Modal
          isOpen={logoutConfirmOpen}
          onClose={() => setLogoutConfirmOpen(false)}
          title="Confirm Sign Out"
          maxWidth={400}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
              Are you sure you want to sign out of <strong>{user?.name || user?.email || 'your account'}</strong>?
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(false)}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogoutConfirmOpen(false);
                  logout();
                }}
                style={{
                  padding: '8px 16px',
                  borderRadius: 6,
                  border: 'none',
                  background: '#DC2626',
                  color: '#FFFFFF',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <LogOut size={13} />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Change Password & Human Verification (CAPTCHA) Modal */}
      {pwdModalOpen && (
        <Modal
          isOpen={pwdModalOpen}
          onClose={() => !pwdSubmitting && setPwdModalOpen(false)}
          title="Change Account Password"
          maxWidth={440}
        >
          <form noValidate onSubmit={handleChangePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ padding: '10px 12px', borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0', fontSize: 12, color: '#475569' }}>
              Signed in as <strong style={{ color: '#0F172A' }}>{user?.email}</strong> ({user?.role || role}). Complete human verification below before updating your password.
            </div>

            {pwdError && (
              <div style={{ padding: '9px 12px', borderRadius: 8, background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C', fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldAlert size={15} style={{ flexShrink: 0 }} />
                <span>{pwdError}</span>
              </div>
            )}

            {/* Step 1: Human Verification CAPTCHA */}
            <div style={{ padding: '12px', borderRadius: 10, background: '#F8FAFC', border: '1px solid #CBD5E1' }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#0F172A', marginBottom: 8 }}>
                1. Human Verification (CAPTCHA) *
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                {captchaData.svg_data_uri ? (
                  <img
                    src={captchaData.svg_data_uri}
                    alt="Human Verification CAPTCHA"
                    style={{ height: 48, borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF' }}
                  />
                ) : (
                  <div style={{ width: 200, height: 48, borderRadius: 8, border: '1px solid #CBD5E1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, color: '#64748B', background: '#FFFFFF' }}>
                    {captchaLoading ? 'Loading CAPTCHA...' : 'Unavailable'}
                  </div>
                )}
                <button
                  type="button"
                  onClick={loadCaptcha}
                  disabled={captchaLoading || pwdSubmitting}
                  title="Refresh CAPTCHA"
                  style={{ height: 36, padding: '0 12px', borderRadius: 9999, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}
                >
                  <RefreshCw size={13} />
                  <span>Refresh</span>
                </button>
              </div>
              <input
                type="text"
                maxLength={10}
                autoComplete="off"
                placeholder="Enter the 6 characters shown above"
                value={pwdForm.captcha_answer}
                onChange={(e) => {
                  setPwdForm((prev) => ({ ...prev, captcha_answer: e.target.value.toUpperCase() }));
                  if (pwdError) setPwdError('');
                }}
                style={{ width: '100%', height: 38, padding: '0 14px', fontSize: 13, fontFamily: 'monospace', letterSpacing: '0.15em', boxSizing: 'border-box' }}
              />
            </div>

            {/* Step 2: Current & New Password */}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                2. Current Password *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showCurrentPwd ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter current password"
                  value={pwdForm.current_password}
                  onChange={(e) => {
                    setPwdForm((prev) => ({ ...prev, current_password: e.target.value }));
                    if (pwdError) setPwdError('');
                  }}
                  style={{ width: '100%', height: 38, padding: '0 38px 0 14px', fontSize: 12.5, boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPwd((v) => !v)}
                  style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', display: 'flex' }}
                >
                  {showCurrentPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                New Password *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showNewPwd ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="8+ chars (uppercase, lowercase, number, symbol)"
                  value={pwdForm.new_password}
                  onChange={(e) => {
                    setPwdForm((prev) => ({ ...prev, new_password: e.target.value }));
                    if (pwdError) setPwdError('');
                  }}
                  style={{ width: '100%', height: 38, padding: '0 38px 0 14px', fontSize: 12.5, boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPwd((v) => !v)}
                  style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', display: 'flex' }}
                >
                  {showNewPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Confirm New Password *
              </label>
              <input
                type={showNewPwd ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Re-enter new password"
                value={pwdForm.confirm_password}
                onChange={(e) => {
                  setPwdForm((prev) => ({ ...prev, confirm_password: e.target.value }));
                  if (pwdError) setPwdError('');
                }}
                style={{ width: '100%', height: 38, padding: '0 14px', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                disabled={pwdSubmitting}
                onClick={() => setPwdModalOpen(false)}
                style={{ padding: '8px 16px', borderRadius: 9999, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 600, color: '#475569', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pwdSubmitting}
                style={{ padding: '8px 18px', borderRadius: 9999, border: 'none', background: pwdSubmitting ? '#64748B' : '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: pwdSubmitting ? 'not-allowed' : 'pointer' }}
              >
                {pwdSubmitting ? 'Updating...' : 'Verify & Change Password'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </aside>
  );
}
