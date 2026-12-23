import React, { useState, useEffect, lazy, Suspense } from 'react';
import { FolderOpen, ChevronRight } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { NotificationProvider } from './context/NotificationContext';
import Sidebar from './components/layout/Sidebar';
import Header from './components/layout/Header';
import FullScreenLoader from './components/common/FullScreenLoader';
import api from './services/api';
import Login from './pages/Login';

const DashboardView = lazy(() => import('./pages/DashboardView'));
const ShipmentsView = lazy(() => import('./pages/ShipmentsView'));
const ExceptionsView = lazy(() => import('./pages/ExceptionsView'));
const InvestigationView = lazy(() => import('./pages/InvestigationView'));
const WarRoomView = lazy(() => import('./pages/WarRoomView'));
const RecoveryView = lazy(() => import('./pages/RecoveryView'));
const ClaimsView = lazy(() => import('./pages/ClaimsView'));
const GeofencesView = lazy(() => import('./pages/GeofencesView'));
const DeliveryView = lazy(() => import('./pages/DeliveryView'));
const CarriersView = lazy(() => import('./pages/CarriersView'));
const UsersView = lazy(() => import('./pages/UsersView'));
const AnalyticsView = lazy(() => import('./pages/AnalyticsView'));
const AuditView = lazy(() => import('./pages/AuditView'));
const DiagnosticsView = lazy(() => import('./pages/DiagnosticsView'));
const WarehouseView = lazy(() => import('./pages/WarehouseView'));
const CustomerPortalView = lazy(() => import('./pages/CustomerPortalView'));
const ResourcesView = lazy(() => import('./pages/ResourcesView'));
const SettingsConfigView = lazy(() => import('./pages/SettingsConfigView'));
const TrackingEventsView = lazy(() => import('./pages/TrackingEventsView'));
const DispatcherPlanningView = lazy(() => import('./pages/DispatcherPlanningView'));
const CarrierDashboardView = lazy(() => import('./pages/CarrierDashboardView'));
const CarrierWorkspaceView = lazy(() => import('./pages/CarrierWorkspaceView'));
const NotificationCentreView = lazy(() => import('./pages/NotificationCentreView'));

function RouteLoadingFallback() {
  return (
    <FullScreenLoader
      visible={true}
      message="Loading module..."
      subtitle="Preparing TransitIQ workspace"
      delayMs={0}
    />
  );
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught rendering error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '32px', display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
          <div style={{ maxWidth: '480px', width: '100%', background: 'var(--color-white, #FFFFFF)', padding: '28px', borderRadius: '16px', border: '1px solid var(--color-border, #E2E8F0)', boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.08)', textAlign: 'center' }}>
            <h3 style={{ color: 'var(--color-midnight, #0F172A)', margin: '0 0 8px', fontSize: '18px', fontWeight: 700 }}>
              Module Interface Notice
            </h3>
            <p style={{ color: 'var(--color-muted-sage, #64748B)', fontSize: '13px', lineHeight: 1.5, margin: '0 0 18px' }}>
              {this.state.error?.message || 'An unexpected rendering disruption occurred in this workspace view.'}
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button
                onClick={() => this.setState({ hasError: false, error: null })}
                style={{ padding: '8px 16px', background: '#0F172A', color: '#FFF', border: 'none', borderRadius: '8px', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
              >
                Reload Module
              </button>
              <button
                onClick={() => {
                  this.setState({ hasError: false, error: null });
                  if (this.props.onReset) this.props.onReset();
                }}
                style={{ padding: '8px 16px', background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1', borderRadius: '8px', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
              >
                Return to Overview
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function getAllowedViewsForRole(roleName) {
  const r = (roleName || '').toLowerCase();
  if (r.includes('admin') || r.includes('system')) {
    return new Set([
      'dashboard', 'users', 'carriers', 'analytics', 'analytics_overview', 'analytics_scorecards', 'analytics_pareto', 'analytics_report', 'exceptions',
      'sla_rules', 'notifications_config', 'integrations_config', 'ai_config', 'database_config', 'audit',
      'shipments', 'recovery', 'claims', 'geofences', 'tracking',
      'delivery', 'resources', 'diagnostics', 'investigation', 'war_room', 'notification_centre',
    ]);
  }
  if (r.includes('analyst') || r.includes('control tower')) {
    return new Set([
      'analyst_dashboard', 'analyst_shipments', 'analyst_queue',
      'analytics', 'analytics_overview', 'analytics_scorecards', 'analytics_pareto', 'analytics_report', 'analyst_planning',
      'analyst_tracking', 'analyst_carriers', 'analyst_investigation',
      'analyst_war_room', 'analyst_onboarding', 'analyst_events',
      'investigation', 'war_room', 'delivery', 'notification_centre',
    ]);
  }
  if (r.includes('carrier')) {
    return new Set([
      'carrier_dashboard', 'carrier_requests', 'carrier_shipments',
      'carrier_vehicles', 'carrier_drivers', 'carrier_gps',
      'carrier_disruptions', 'carrier_history', 'carrier_delivery', 'delivery', 'notification_centre',
    ]);
  }
  if (r.includes('warehouse')) {
    return new Set([
      'warehouse_dashboard', 'warehouse_readiness', 'warehouse_docks',
      'warehouse_history', 'warehouse_shipments', 'warehouse_diverted',
      'warehouse_loading', 'warehouse', 'notification_centre',
    ]);
  }
  if (r.includes('customer service') || r.includes('support') || r === 'cs') {
    return new Set([
      'cs_dashboard', 'cs_shipments', 'cs_queue', 'cs_history', 'cs_ai_assistant',
      'cs_escalations', 'cs_shipment_detail', 'cs_compose', 'ai_copilot', 'notification_centre',
    ]);
  }
  if (r.includes('customer') || r.includes('shipper')) {
    return new Set([
      'customer_home', 'customer_track', 'customer_notifications',
      'customer_support', 'cust_queries', 'customer_history', 'cust_ai_assistant',
      'customer_shipment_detail', 'notification_centre',
    ]);
  }
  // Deny by default for unknown roles
  return new Set();
}

function AppContent() {
  const { isAuthenticated, user, role } = useAuth();
  const { showToast } = useToast();
  const [currentView, setCurrentView] = useState('dashboard');
  const [viewHistory, setViewHistory] = useState([]);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [activeLoads, setActiveLoads] = useState(0);

  useEffect(() => {
    return api.onLoadingChange((count) => setActiveLoads(count));
  }, []);

  useEffect(() => {
    if (user?.defaultRoute) {
      setCurrentView(user.defaultRoute);
      setViewHistory([]);
    }
  }, [user]);

  if (!isAuthenticated) {
    return <Login onLoginSuccess={(route) => { setCurrentView(route || 'dashboard'); setViewHistory([]); }} />;
  }

  const allowedViews = getAllowedViewsForRole(role || user?.role);
  const handleGuardedNavigate = (nextView) => {
    if (!nextView) return;
    if (!allowedViews.has(nextView)) {
      showToast(`Your role (${role || user?.role || 'Unknown'}) is not authorized to access "${nextView}".`, 'warning');
      const fallback = user?.defaultRoute && allowedViews.has(user.defaultRoute) ? user.defaultRoute : null;
      if (fallback && fallback !== currentView) {
        setCurrentView(fallback);
      }
      return;
    }
    if (nextView === currentView) return;
    setCurrentView(nextView);
  };

  const renderActiveView = () => {
    // Deny-by-default frontend route guard
    if (!allowedViews.has(currentView)) {
      return (
        <div style={{ padding: '40px 24px', textAlign: 'center' }}>
          <div style={{ maxWidth: 460, margin: '0 auto', background: '#FFFFFF', padding: 28, borderRadius: 12, border: '1px solid #FECACA' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 18, color: '#B91C1C' }}>Access Denied (403)</h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: '#475569' }}>
              Your role ({role || 'Unknown'}) is not authorized to access this page.
            </p>
            <button
              onClick={() => handleGuardedNavigate(user?.defaultRoute || 'dashboard')}
              style={{ padding: '8px 16px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
            >
              Return to Authorized Workspace
            </button>
          </div>
        </div>
      );
    }

    switch (currentView) {
      // 1. Dashboards
      case 'dashboard':
      case 'analyst_dashboard':
        return <DashboardView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 2. Shipments & Onboarding
      case 'shipments':
      case 'analyst_shipments':
      case 'warehouse_shipments':
        return <ShipmentsView onNavigate={handleGuardedNavigate} currentView={currentView} />;
      case 'carrier_shipments':
        return <CarrierWorkspaceView onNavigate={handleGuardedNavigate} currentView="carrier_shipments" />;
      case 'analyst_onboarding':
        return <ShipmentsView onNavigate={handleGuardedNavigate} currentView={currentView} openOnboarding={true} />;

      // 3. Exceptions, Triage & Disruption Queues
      case 'exceptions':
      case 'analyst_queue':
      case 'warehouse_diverted':
        return <ExceptionsView onNavigate={handleGuardedNavigate} currentView={currentView} />;
      case 'analyst_history':
        return <ExceptionsView onNavigate={handleGuardedNavigate} currentView={currentView} filterStatus="CLOSED" />;
      case 'carrier_disruptions':
        return <CarrierWorkspaceView onNavigate={handleGuardedNavigate} currentView="carrier_disruptions" />;

      // 4. Investigation Forensic Workspace
      case 'investigation':
      case 'analyst_investigation':
        return <InvestigationView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 5. War Room & Escalations
      case 'war_room':
      case 'analyst_war_room':
      case 'cs_escalations':
        return <WarRoomView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 6. Recovery Tenders & Dispatch
      case 'recovery':
      case 'analyst_recoveries':
        return <RecoveryView onNavigate={handleGuardedNavigate} currentView={currentView} />;
      case 'carrier_requests':
        return <CarrierWorkspaceView onNavigate={handleGuardedNavigate} currentView="carrier_requests" />;

      // 6b. Carrier Dashboard & Live GPS Tracking
      case 'carrier_dashboard':
        return <CarrierDashboardView onNavigate={handleGuardedNavigate} activeTab="overview" />;
      case 'carrier_gps':
        return <CarrierWorkspaceView onNavigate={handleGuardedNavigate} currentView="carrier_gps" />;

      // 7. Claims, SLA & Rules
      case 'claims':
        return <ClaimsView onNavigate={handleGuardedNavigate} currentView={currentView} mode="claims" />;
      case 'sla_rules':
        return <SettingsConfigView onNavigate={handleGuardedNavigate} activeTab="sla_rules" />;
      case 'notifications_config':
        return <SettingsConfigView onNavigate={handleGuardedNavigate} activeTab="notifications" />;
      case 'integrations_config':
        return <SettingsConfigView onNavigate={handleGuardedNavigate} activeTab="integrations" />;
      case 'ai_config':
        return <SettingsConfigView onNavigate={handleGuardedNavigate} activeTab="ai" />;
      case 'database_config':
        return <SettingsConfigView onNavigate={handleGuardedNavigate} activeTab="database" />;

      // 8. Corridors, Routing & Highway Tracking
      case 'geofences':
      case 'tracking':
      case 'analyst_tracking':
        return <GeofencesView onNavigate={handleGuardedNavigate} currentView={currentView} />;
      case 'analyst_planning':
        return <DispatcherPlanningView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 9. Delivery Confirmation & Handover
      case 'delivery':
      case 'carrier_delivery':
      case 'warehouse_loading':
        return <DeliveryView onNavigate={handleGuardedNavigate} currentView={currentView} mode="delivery" />;

      // 9b. Fleet Resources & Equipment Register
      case 'resources':
      case 'carrier_vehicles':
      case 'carrier_drivers':
        return <ResourcesView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 10. Carriers & Fleet Capacity
      case 'carriers':
      case 'analyst_carriers':
        return <CarriersView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 11. User Directory & RBAC Governance
      case 'users':
        return <UsersView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 12. Operational Intelligence & Analytics
      case 'analytics':
      case 'analytics_overview':
        return <AnalyticsView onNavigate={handleGuardedNavigate} currentView={currentView} initialTab="overview" />;
      case 'analytics_scorecards':
        return <AnalyticsView onNavigate={handleGuardedNavigate} currentView={currentView} initialTab="scorecards" />;
      case 'analytics_pareto':
        return <AnalyticsView onNavigate={handleGuardedNavigate} currentView={currentView} initialTab="pareto" />;
      case 'analytics_report':
        return <AnalyticsView onNavigate={handleGuardedNavigate} currentView={currentView} initialTab="report" />;

      // 13. Audit Trail & IoT Telemetry Events
      case 'audit':
        return <AuditView onNavigate={handleGuardedNavigate} currentView={currentView} mode="audit" />;
      case 'carrier_history':
        return <CarrierWorkspaceView onNavigate={handleGuardedNavigate} currentView="carrier_history" />;
      case 'analyst_events':
        return <TrackingEventsView onNavigate={handleGuardedNavigate} currentView={currentView} />;

      // 14. System Diagnostics
      case 'diagnostics':
        return <DiagnosticsView onNavigate={handleGuardedNavigate} currentView={currentView} mode="diagnostics" />;

      // 15. Warehouse Hub, Readiness, Docks & Staging
      case 'warehouse':
      case 'warehouse_dashboard':
      case 'warehouse_readiness':
      case 'warehouse_docks':
      case 'warehouse_history':
        return <WarehouseView onNavigate={handleGuardedNavigate} currentView={currentView} activeTab={currentView === 'warehouse_history' ? 'history' : currentView.replace('warehouse_', '')} />;

      // 16. Customer Portal, Communications & Copilots
      case 'customer_home':
      case 'customer_track':
      case 'customer_shipment_detail':
      case 'customer_notifications':
      case 'customer_support':
      case 'cust_queries':
      case 'cust_ai_assistant':
      case 'customer_history':
      case 'cs_dashboard':
      case 'cs_shipments':
      case 'cs_queue':
      case 'cs_shipment_detail':
      case 'cs_compose':
      case 'cs_history':
      case 'cs_ai_assistant':
      case 'ai_copilot':
        return <CustomerPortalView onNavigate={handleGuardedNavigate} currentView={currentView} activeTab={currentView} />;

      case 'notification_centre':
        return <NotificationCentreView onNavigate={handleGuardedNavigate} />;

      default:
        return <DashboardView onNavigate={handleGuardedNavigate} currentView={currentView} />;
    }
  };

  const getErrorBoundaryKey = (view) => {
    if (view.startsWith('cs_')) return 'cs_portal';
    if (view.startsWith('analytics')) return 'analytics';
    if (view.startsWith('customer_') || view.startsWith('cust_')) return 'customer_portal';
    if (view.startsWith('warehouse_')) return 'warehouse_hub';
    if (['sla_rules', 'notifications_config', 'integrations_config', 'ai_config', 'database_config'].includes(view)) return 'settings_config';
    if (['carrier_dashboard', 'carrier_execution'].includes(view)) return 'carrier_dashboard';
    if (['carrier_shipments', 'carrier_disruptions', 'carrier_requests', 'carrier_history'].includes(view)) return 'carrier_workspace';
    return view;
  };

  const getPageDirectory = (v) => {
    const view = v || 'dashboard';
    const labels = {
      dashboard: ['Workspace', 'Control Tower Overview'],
      analyst_dashboard: ['Workspace', 'Control Tower Overview'],
      carrier_dashboard: ['Workspace', 'Carrier Overview'],
      warehouse_dashboard: ['Workspace', 'Warehouse Overview'],
      warehouse: ['Workspace', 'Warehouse Hub'],
      cs_dashboard: ['Workspace', 'Customer Service Overview'],
      customer_home: ['Workspace', 'Customer Portal'],
      shipments: ['Operations', 'Shipments'],
      analyst_shipments: ['Operations', 'Shipments'],
      carrier_shipments: ['Operations', 'My Shipments'],
      warehouse_shipments: ['Operations', 'Inbound Shipments'],
      cs_shipments: ['Operations', 'Shipments'],
      exceptions: ['Operations', 'Exception Queue'],
      analyst_queue: ['Operations', 'Exception Queue'],
      cs_queue: ['Operations', 'Communication Queue'],
      recovery: ['Operations', 'Recovery Requests'],
      analyst_recoveries: ['Operations', 'Recovery Requests'],
      carrier_requests: ['Operations', 'Assignment Requests'],
      carrier_disruptions: ['Operations', 'Disruption Reporting'],
      carrier_delivery: ['Operations', 'Delivery Confirmation (e-POD)'],
      exception_history: ['Operations', 'Exception History'],
      investigation: ['Operations', 'Investigation'],
      analyst_investigation: ['Operations', 'Investigation'],
      war_room: ['Operations', 'War Room'],
      analyst_war_room: ['Operations', 'War Room'],
      carriers: ['Governance', 'Carrier Management'],
      analyst_carriers: ['Governance', 'Carrier Management'],
      notification_centre: ['Workspace', 'Notification Centre'],
      users: ['Governance', 'User & Access'],
      audit: ['Governance', 'Audit Log'],
      carrier_history: ['Governance', 'Activity History'],
      warehouse_history: ['Governance', 'Activity History'],
      cs_history: ['Governance', 'Communication History'],
      customer_history: ['Governance', 'Order History'],
      analytics: ['Intelligence', 'Analytics & Reports'],
      analytics_overview: ['Intelligence', 'Charts & Trends'],
      analytics_scorecards: ['Intelligence', 'Carrier Scorecards'],
      analytics_pareto: ['Intelligence', 'Root Cause Pareto'],
      analytics_report: ['Intelligence', 'Exceptions Report'],
      diagnostics: ['System', 'Diagnostics'],
      sla_rules: ['Configuration', 'SLA & Rules'],
      notifications_config: ['Configuration', 'Email & Notifications'],
      integrations_config: ['Configuration', 'Integrations & Connectors'],
      ai_config: ['Configuration', 'AI & Approvals'],
      database_config: ['Configuration', 'Database Config'],
      carrier_vehicles: ['Fleet Resources', 'Vehicle Management'],
      carrier_drivers: ['Fleet Resources', 'Driver Management'],
      resources: ['Fleet Resources', 'Fleet Resources'],
      carrier_gps: ['Telemetry', 'Live GPS Tracking'],
      geofences: ['Telemetry', 'Corridor Geofences'],
      tracking: ['Telemetry', 'Corridor Tracking'],
      analyst_tracking: ['Telemetry', 'Corridor Tracking'],
      analyst_events: ['Telemetry', 'Tracking Events'],
      cust_ai_assistant: ['AI Assistant', 'AI Self-Service Assistant'],
      cs_ai_assistant: ['AI Assistant', 'AI Assistant'],
      customer_track: ['Customer Portal', 'Track Shipment'],
      customer_notifications: ['Customer Portal', 'Notifications'],
      customer_support: ['Customer Portal', 'Contact Support'],
      cust_queries: ['Customer Portal', 'My Support Queries'],
    };
    return labels[view] || ['Operations', view.replace(/_/g, ' ')];
  };

  const [dirSection, dirPage] = getPageDirectory(currentView);
  const sectionCandidates = {
    Workspace: [user?.defaultRoute, 'dashboard', 'analyst_dashboard', 'carrier_dashboard', 'warehouse_dashboard', 'cs_dashboard', 'customer_home'],
    Operations: ['shipments', 'analyst_shipments', 'carrier_shipments', 'warehouse_shipments', 'cs_shipments', 'exceptions', 'analyst_queue', 'carrier_delivery', 'carrier_requests'],
    Governance: ['carriers', 'analyst_carriers', 'users', 'audit', 'carrier_history', 'warehouse_history', 'cs_history', 'customer_history'],
    Intelligence: ['analytics_overview', 'analytics_scorecards', 'analytics_pareto', 'analytics_report', 'analytics'],
    System: ['diagnostics'],
    Configuration: ['notifications_config', 'integrations_config', 'ai_config', 'sla_rules', 'database_config'],
    'Fleet Resources': ['carrier_vehicles', 'carrier_drivers', 'resources'],
    Telemetry: ['carrier_gps', 'tracking', 'analyst_tracking', 'geofences', 'analyst_events'],
    'AI Assistant': ['cust_ai_assistant', 'cs_ai_assistant'],
    'Customer Portal': ['customer_home', 'customer_track', 'customer_notifications', 'customer_support', 'cust_queries'],
  };
  const sectionTarget = (sectionCandidates[dirSection] || []).find((c) => c && allowedViews.has(c))
    || (user?.defaultRoute && allowedViews.has(user.defaultRoute) ? user.defaultRoute : currentView);

  return (
    <div className={`app-layout ${isSidebarCollapsed ? 'sidebar-is-collapsed' : ''}`} style={{ height: '100%', width: '100%', display: 'flex', overflow: 'hidden', boxSizing: 'border-box' }}>
      <Sidebar
        currentView={currentView}
        onNavigate={handleGuardedNavigate}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
      />
      <div className="app-main-wrapper" style={{ flex: 1, minWidth: 0, width: '100%', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', boxSizing: 'border-box' }}>
        <Header currentView={currentView} onNavigate={handleGuardedNavigate} />
        <main className="page-content app-main-content" style={{ flex: 1, minWidth: 0, minHeight: 0, width: '100%', display: 'flex', flexDirection: 'column', overflowY: 'auto', background: 'var(--color-bg-page, #F8F9FA)', boxSizing: 'border-box' }}>
          <nav aria-label="Breadcrumb" style={{ padding: '14px 24px 0', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--color-muted-sage, #64748B)', fontWeight: 600 }}>
            <a
              href={`#${user?.defaultRoute || 'dashboard'}`}
              onClick={(e) => { e.preventDefault(); handleGuardedNavigate(user?.defaultRoute || 'dashboard'); }}
              title="Go to Workspace Home"
              style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--color-muted-sage, #64748B)', textDecoration: 'none' }}
            >
              <FolderOpen size={13} />
            </a>
            <a
              href={`#${sectionTarget}`}
              onClick={(e) => { e.preventDefault(); handleGuardedNavigate(sectionTarget); }}
              style={{ color: 'var(--color-muted-sage, #64748B)', textDecoration: 'none', cursor: 'pointer' }}
              onMouseEnter={(e) => { e.currentTarget.style.textDecoration = 'underline'; e.currentTarget.style.color = '#2563EB'; }}
              onMouseLeave={(e) => { e.currentTarget.style.textDecoration = 'none'; e.currentTarget.style.color = 'var(--color-muted-sage, #64748B)'; }}
            >
              {dirSection}
            </a>
            <ChevronRight size={13} color="#94A3B8" />
            <a
              href={`#${currentView}`}
              onClick={(e) => { e.preventDefault(); handleGuardedNavigate(currentView); }}
              aria-current="page"
              style={{ color: 'var(--color-midnight, #0F172A)', fontWeight: 700, textDecoration: 'none', cursor: 'pointer' }}
              onMouseEnter={(e) => { e.currentTarget.style.textDecoration = 'underline'; e.currentTarget.style.color = '#2563EB'; }}
              onMouseLeave={(e) => { e.currentTarget.style.textDecoration = 'none'; e.currentTarget.style.color = 'var(--color-midnight, #0F172A)'; }}
            >
              {dirPage}
            </a>
          </nav>
          <ErrorBoundary key={getErrorBoundaryKey(currentView)} onReset={() => handleGuardedNavigate(user?.defaultRoute || 'dashboard')}>
            <div className="view-transition-wrap" style={{ flex: 1, minHeight: '100%', width: '100%', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
              <Suspense fallback={<RouteLoadingFallback />}>
                {renderActiveView()}
              </Suspense>
            </div>
          </ErrorBoundary>
        </main>
      </div>
      <FullScreenLoader
        visible={activeLoads > 0}
        delayMs={240}
        message="Loading data..."
        subtitle="Synchronizing live records from TransitIQ"
      />
    </div>
  );
}

export default function App() {
  useEffect(() => {
    const onUnhandledRejection = (event) => {
      console.error('Unhandled async rejection:', event?.reason);
    };
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => window.removeEventListener('unhandledrejection', onUnhandledRejection);
  }, []);

  return (
    <ErrorBoundary onReset={() => { window.location.href = '/'; }}>
      <AuthProvider>
        <ToastProvider>
          <NotificationProvider>
            <AppContent />
          </NotificationProvider>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
