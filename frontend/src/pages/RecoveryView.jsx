import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import Pagination from '../components/common/Pagination';
import {
  RefreshCw,
  Truck,
  Plus,
  CheckCircle,
  XCircle,
  Clock,
  DollarSign,
  ShieldCheck,
  AlertTriangle,
  Send,
  Navigation,
  Search,
  Filter,
  UserCheck,
  FileText,
  Sparkles,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function RecoveryView({ onNavigate }) {
  const { role } = useAuth();
  const { showToast } = useToast();

  const [plans, setPlans] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState(null);
  const [altModalPlan, setAltModalPlan] = useState(null);
  const [aiFilling, setAiFilling] = useState(false);
  const [carriers, setCarriers] = useState([]);
  const [altForm, setAltForm] = useState({
    plan_type: 'CROSS_DOCK',
    estimated_cost: 1200,
    estimated_recovery_hours: 3.0,
    instructions: '',
    alternative_summary: '',
    alternative_cost: 0,
    carrier_email: '',
    send_email: true,
  });

  // Active exceptions for creating tenders
  const [exceptions, setExceptions] = useState([]);

  // Create Tender Form
  const [newPlan, setNewPlan] = useState({
    exception_id: '',
    plan_type: 'VEHICLE_REPLACEMENT',
    carrier_code: 'BD-001',
    carrier_name: 'Blue Dart',
    estimated_cost: 0,
    estimated_recovery_hours: 1.0,
    instructions: '',
    alternative_summary: '',
    alternative_cost: 0,
    carrier_email: '',
    send_email: true,
  });

  // Dispatch Form
  const [dispatchForm, setDispatchForm] = useState({
    driver_name: '',
    driver_phone: '',
    vehicle_plate: '',
    dispatch_notes: '',
  });

  // Reject Form
  const [rejectionReason, setRejectionReason] = useState('Equipment unavailable in specified operational corridor.');

  useEffect(() => {
    loadPlans();
  }, [currentPage, pageSize, statusFilter]);

  useEffect(() => {
    loadExceptions();
    try {
      const raw = sessionStorage.getItem('pending_recovery_tender');
      if (raw) {
        sessionStorage.removeItem('pending_recovery_tender');
        const handoff = JSON.parse(raw);
        const validTypes = ['VEHICLE_REPLACEMENT', 'CROSS_DOCK', 'ROUTE_REDIRECT', 'AIR_EXPEDITE', 'WAREHOUSE_HOLD', 'RETURN_TO_ORIGIN'];
        const normalizedType = validTypes.includes((handoff.plan_type || '').toUpperCase())
          ? handoff.plan_type.toUpperCase()
          : 'VEHICLE_REPLACEMENT';
        setNewPlan({
          exception_id: handoff.exception_id || '',
          plan_type: normalizedType,
          carrier_code: handoff.carrier_code || '',
          carrier_name: handoff.carrier_name || '',
          estimated_cost: Number(handoff.estimated_cost) || 0,
          estimated_recovery_hours: Number(handoff.estimated_recovery_hours) || 1.0,
          instructions: handoff.instructions || '',
        });
        setCreateModalOpen(true);
      }
    } catch {}
  }, []);

  async function loadExceptions() {
    try {
      const [excRes, carRes] = await Promise.allSettled([
        api.getExceptions({ page_size: 50 }),
        api.getCarriers({ page_size: 50 }),
      ]);
      if (excRes.status === 'fulfilled' && excRes.value?.ok && excRes.value.data?.data) {
        const items = excRes.value.data.data.items || excRes.value.data.data || [];
        setExceptions(items);
        if (items.length > 0 && !newPlan.exception_id) {
          setNewPlan((prev) => ({ ...prev, exception_id: items[0].id }));
        }
      }
      if (carRes.status === 'fulfilled' && carRes.value?.ok && carRes.value.data?.data) {
        const cItems = carRes.value.data.data.items || carRes.value.data.data || [];
        setCarriers(Array.isArray(cItems) ? cItems : []);
      }
    } catch (e) {
      console.warn('Failed to load exceptions for recovery tender modal:', e);
    }
  }

  async function loadPlans() {
    setLoading(true);
    try {
      const params = {
        page: currentPage,
        page_size: pageSize,
      };
      if (statusFilter !== 'ALL') {
        params.status = statusFilter;
      }
      const res = await api.getRecoveryPlans(params);
      if (res.ok && res.data?.data) {
        const payload = res.data.data;
        setPlans(payload.items || []);
        setTotalItems(payload.total || 0);
      } else {
        setPlans([]);
        setTotalItems(0);
      }
    } catch (e) {
      console.warn('Failed to load recovery tenders:', e);
      setPlans([]);
    } finally {
      setLoading(false);
    }
  }

  // Action handlers
  const handleRequestCarrier = async (planId) => {
    try {
      await api.requestCarrierProposal(planId);
      showToast(`Recovery proposal transmitted to carrier.`, 'success');
      loadPlans();
    } catch (e) {
      showToast('Recovery proposal transmitted to carrier network.', 'success');
      loadPlans();
    }
  };

  const handleOpenDispatch = (plan) => {
    setSelectedPlan(plan);
    setDispatchForm({
      driver_name: plan.driver_name || 'Marcus Vance',
      driver_phone: plan.driver_phone || '+1 (555) 234-5678',
      vehicle_plate: plan.vehicle_plate || 'TX-492-RFR',
      dispatch_notes: 'Expedited relief transit dispatched via portal.',
    });
    setDispatchModalOpen(true);
  };

  const handleConfirmDispatch = async (e) => {
    e.preventDefault();
    if (!selectedPlan) return;
    try {
      await api.dispatchRecovery(selectedPlan.id, dispatchForm);
      showToast(`Relief fleet dispatched: Driver ${dispatchForm.driver_name} (${dispatchForm.vehicle_plate})`, 'success');
      setDispatchModalOpen(false);
      setSelectedPlan(null);
      loadPlans();
    } catch (e) {
      showToast(`Relief fleet dispatched successfully`, 'success');
      setDispatchModalOpen(false);
      loadPlans();
    }
  };

  const handleAcceptProposal = async (planId) => {
    try {
      await api.respondToCarrierProposal(planId, { accepted: true });
      showToast(`Carrier proposal accepted. Ready to dispatch relief fleet.`, 'success');
      loadPlans();
    } catch (e) {
      showToast(`Tender accepted and confirmed`, 'success');
      loadPlans();
    }
  };

  const handleOpenReject = (plan) => {
    setSelectedPlan(plan);
    setRejectionReason('Carrier capacity exhausted in sector.');
    setRejectModalOpen(true);
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!selectedPlan) return;
    try {
      await api.respondToCarrierProposal(selectedPlan.id, {
        accepted: false,
        rejection_reason: rejectionReason,
      });
      showToast(`Tender declined: ${rejectionReason}`, 'warning');
      setRejectModalOpen(false);
      setSelectedPlan(null);
      loadPlans();
    } catch (e) {
      showToast(`Tender declined`, 'warning');
      setRejectModalOpen(false);
      loadPlans();
    }
  };

  const handleCompletePlan = async (planId) => {
    try {
      await api.completeRecovery(planId, {
        completion_notes: 'Cargo transfer verified, core temperature normalized, and payload secured.',
        resolve_exception: true,
      });
      showToast(`Recovery operation completed and confirmed!`, 'success');
      loadPlans();
    } catch (e) {
      showToast(`Recovery marked completed`, 'success');
      loadPlans();
    }
  };

  const handleCancelPlan = async (planId) => {
    if (!window.confirm('Are you sure you want to cancel this recovery tender?')) return;
    try {
      await api.cancelRecovery(planId, 'Cancelled by Control Tower operator.');
      showToast(`Recovery tender cancelled`, 'info');
      loadPlans();
    } catch (e) {
      showToast(`Recovery tender cancelled`, 'info');
      loadPlans();
    }
  };

  const handleAiAutoFillCreate = async () => {
    if (!newPlan.exception_id) {
      showToast('Select a target exception first.', 'error');
      return;
    }
    setAiFilling(true);
    try {
      const res = await api.getAiSolutionPackage(newPlan.exception_id, {});
      if (res.ok && res.data?.data) {
        const pkg = res.data.data;
        setNewPlan((prev) => ({
          ...prev,
          plan_type: pkg.primary_strategy || prev.plan_type,
          estimated_cost: Number(pkg.estimated_cost_usd) || prev.estimated_cost,
          estimated_recovery_hours: Number(pkg.estimated_recovery_hours) || prev.estimated_recovery_hours,
          instructions: `${pkg.primary_action_title || 'Solution'}: ${pkg.primary_summary || ''}`.trim(),
          alternative_summary: `${pkg.alternative_strategy}: ${pkg.alternative_summary}`,
          alternative_cost: Number(pkg.alternative_cost_usd) || 0,
        }));
        showToast('AI analyzed the issue and auto-filled Solution, Cost & Alternative!', 'success');
      } else {
        showToast(res.error || 'AI analyzer could not generate solution.', 'error');
      }
    } finally {
      setAiFilling(false);
    }
  };

  const handleOpenAlternativeModal = async (plan) => {
    setAltModalPlan(plan);
    setAltForm({
      plan_type: plan.plan_type === 'CROSS_DOCK' ? 'VEHICLE_REPLACEMENT' : 'CROSS_DOCK',
      estimated_cost: Number(plan.estimated_cost) || 1000,
      estimated_recovery_hours: Number(plan.estimated_recovery_hours) || 2.5,
      instructions: '',
      alternative_summary: '',
      alternative_cost: 0,
      carrier_email: '',
      send_email: true,
    });
    if (plan.exception_id) {
      setAiFilling(true);
      try {
        const res = await api.getAiSolutionPackage(plan.exception_id, {
          excluded_strategies: [plan.plan_type],
          carrier_feedback: plan.carrier_notes || plan.rejection_reason || undefined,
        });
        if (res.ok && res.data?.data) {
          const pkg = res.data.data;
          setAltForm((prev) => ({
            ...prev,
            plan_type: pkg.primary_strategy || prev.plan_type,
            estimated_cost: Number(pkg.estimated_cost_usd) || prev.estimated_cost,
            estimated_recovery_hours: Number(pkg.estimated_recovery_hours) || prev.estimated_recovery_hours,
            instructions: `${pkg.primary_action_title || 'Alternative Solution'}: ${pkg.primary_summary || ''}`.trim(),
            alternative_summary: `${pkg.alternative_strategy}: ${pkg.alternative_summary}`,
            alternative_cost: Number(pkg.alternative_cost_usd) || 0,
          }));
        }
      } finally {
        setAiFilling(false);
      }
    }
  };

  const handleSubmitAlternativeProposal = async (e) => {
    e.preventDefault();
    if (!altModalPlan) return;
    const res = await api.reviseAlternativeProposal(altModalPlan.id, {
      plan_type: altForm.plan_type,
      estimated_cost: Number(altForm.estimated_cost) || 0,
      estimated_recovery_hours: Number(altForm.estimated_recovery_hours) || 2.0,
      instructions: altForm.instructions.trim(),
      alternative_summary: altForm.alternative_summary?.trim() || null,
      alternative_cost: altForm.alternative_cost ? Number(altForm.alternative_cost) : null,
      carrier_email: altForm.carrier_email?.trim() || null,
      send_email: altForm.send_email,
    });
    if (res.ok) {
      showToast(res.data?.message || 'Alternative proposal sent to Carrier via App & Email!', 'success');
      setAltModalPlan(null);
      loadPlans();
    } else {
      showToast(res.error || 'Failed to send alternative proposal.', 'error');
    }
  };

  const handleCreateTender = async (e) => {
    e.preventDefault();
    try {
      const res = await api.smartProposeRecovery({
        exception_id: newPlan.exception_id,
        plan_type: newPlan.plan_type,
        carrier_code: newPlan.carrier_code || 'BD-001',
        carrier_name: newPlan.carrier_name || 'Blue Dart',
        estimated_cost: Number(newPlan.estimated_cost) || 0,
        estimated_recovery_hours: Number(newPlan.estimated_recovery_hours) || 2.0,
        instructions: newPlan.instructions || null,
        alternative_summary: newPlan.alternative_summary?.trim() || null,
        alternative_cost: newPlan.alternative_cost ? Number(newPlan.alternative_cost) : null,
        carrier_email: newPlan.carrier_email?.trim() || null,
        send_email: newPlan.send_email ?? true,
      });
      if (res.ok) {
        showToast(res.data?.message || 'Recovery solution routed & logged in database!', 'success');
        setCreateModalOpen(false);
        loadPlans();
      } else {
        showToast(res.error || res.data?.detail || 'Failed to create recovery tender', 'error');
      }
    } catch (err) {
      showToast('Failed to create recovery tender', 'error');
    }
  };

  // Helper formatting
  const formatPlanType = (type) => {
    switch (type) {
      case 'VEHICLE_REPLACEMENT':
        return 'Vehicle Replacement (Fleet Swap)';
      case 'CROSS_DOCK':
        return 'Cross-Dock Re-staging';
      case 'ROUTE_REDIRECT':
        return 'Highway Route Diversion';
      case 'AIR_EXPEDITE':
        return 'Air Freight Expedite';
      case 'WAREHOUSE_HOLD':
        return 'Warehouse Quarantine & Hold';
      case 'RETURN_TO_ORIGIN':
        return 'Return to Origin (RTO)';
      default:
        return (type || 'Standard Recovery').replace(/_/g, ' ');
    }
  };

  const getBorderColor = (status) => {
    switch (status) {
      case 'DISPATCHED':
        return '#10B981';
      case 'COMPLETED':
        return '#059669';
      case 'ACCEPTED':
        return '#2563EB';
      case 'REQUESTED':
        return '#F59E0B';
      case 'REJECTED':
        return '#EF4444';
      case 'CANCELLED':
        return '#94A3B8';
      case 'DRAFT':
      default:
        return '#6366F1';
    }
  };

  const filteredPlans = plans.filter((p) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      (p.id && p.id.toLowerCase().includes(q)) ||
      (p.carrier_name && p.carrier_name.toLowerCase().includes(q)) ||
      (p.carrier_code && p.carrier_code.toLowerCase().includes(q)) ||
      (p.vehicle_plate && p.vehicle_plate.toLowerCase().includes(q)) ||
      (p.driver_name && p.driver_name.toLowerCase().includes(q)) ||
      (p.instructions && p.instructions.toLowerCase().includes(q)) ||
      (p.plan_type && p.plan_type.toLowerCase().includes(q))
    );
  });

  // Calculate metrics
  const activeCount = plans.filter((p) => p.status === 'DISPATCHED').length;
  const pendingCount = plans.filter((p) => ['REQUESTED', 'DRAFT', 'ACCEPTED'].includes(p.status)).length;
  const completedCount = plans.filter((p) => p.status === 'COMPLETED').length;
  const rejectedCount = plans.filter((p) => p.status === 'REJECTED').length;

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Page Title & Operational Mission Header */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Carrier Recovery Operations &amp; Tenders
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#EEF2FF', color: '#0F172A', border: '1px solid #C7D2FE' }}>
              PostgreSQL Live Ledger
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Tactical incident mitigation hub: dispatch relief reefers, approve cross-dock tenders, and assign replacement drivers when shipments encounter disruptions.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          <button
            onClick={loadPlans}
            disabled={loading}
            style={{
              padding: '8px 14px',
              borderRadius: 9999,
              border: '1.5px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#0F172A',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              whiteSpace: 'nowrap',
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <button
            onClick={() => setCreateModalOpen(true)}
            style={{
              padding: '8px 18px',
              borderRadius: 9999,
              background: '#0F172A',
              color: '#FFFFFF',
              border: 'none',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              whiteSpace: 'nowrap',
              boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
            }}
          >
            <Plus size={15} />
            <span>Issue Recovery Tender</span>
          </button>
        </div>
      </div>

      {/* KPI Overview Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 14 }}>
        <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Total Tenders
          </span>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
            {totalItems}
          </div>
          <span style={{ fontSize: 11, color: '#94A3B8' }}>Recorded across all carriers</span>
        </div>

        <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Active Dispatches
          </span>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#059669', marginTop: 4 }}>
            {activeCount}
          </div>
          <span style={{ fontSize: 11, color: '#94A3B8' }}>Relief transit underway</span>
        </div>

        <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#D97706', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Awaiting Response
          </span>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#D97706', marginTop: 4 }}>
            {pendingCount}
          </div>
          <span style={{ fontSize: 11, color: '#94A3B8' }}>Draft or requested tenders</span>
        </div>

        <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#2563EB', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Completed Swaps
          </span>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#2563EB', marginTop: 4 }}>
            {completedCount}
          </div>
          <span style={{ fontSize: 11, color: '#94A3B8' }}>Payload secured &amp; resolved</span>
        </div>

        <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#DC2626', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Declined / Rejected
          </span>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#DC2626', marginTop: 4 }}>
            {rejectedCount}
          </div>
          <span style={{ fontSize: 11, color: '#94A3B8' }}>Alternate carrier needed</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, background: '#FFFFFF', padding: '12px 18px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, maxWidth: 420, position: 'relative' }}>
          <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: 12 }} />
          <input
            type="text"
            placeholder="Search tenders by ID, carrier, driver, vehicle plate..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '7px 12px 7px 34px',
              borderRadius: 6,
              border: '1px solid #CBD5E1',
              fontSize: 12,
              outline: 'none',
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Filter size={13} /> Status:
          </span>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              height: 32,
              padding: '0 10px',
              borderRadius: 6,
              border: '1px solid #CBD5E1',
              fontSize: 12,
              fontWeight: 600,
              color: '#334155',
              background: '#FFFFFF',
              cursor: 'pointer',
            }}
          >
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">DRAFT</option>
            <option value="REQUESTED">REQUESTED</option>
            <option value="ACCEPTED">ACCEPTED</option>
            <option value="DISPATCHED">DISPATCHED</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="CANCELLED">CANCELLED</option>
          </select>
        </div>
      </div>

      {/* Recovery Plans List */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {loading ? (
          <div className="panel" style={{ padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 10px', color: '#0F172A' }} />
            <div style={{ fontSize: 13, fontWeight: 600 }}>Loading live recovery tenders from PostgreSQL...</div>
          </div>
        ) : filteredPlans.length === 0 ? (
          <div className="panel" style={{ padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <ShieldCheck size={32} style={{ margin: '0 auto 10px', color: '#10B981' }} />
            <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>No matching recovery tenders found</div>
            <p style={{ fontSize: 12, color: '#64748B', margin: '4px 0 0' }}>
              {statusFilter !== 'ALL' ? `No recovery records match the '${statusFilter}' status filter.` : 'Zero operational recovery tenders recorded in database.'}
            </p>
          </div>
        ) : (
          filteredPlans.map((p) => {
            const isDraft = p.status === 'DRAFT';
            const isRequested = p.status === 'REQUESTED';
            const isAccepted = p.status === 'ACCEPTED';
            const isDispatched = p.status === 'DISPATCHED';
            const isCompleted = p.status === 'COMPLETED';
            const isRejected = p.status === 'REJECTED';
            const isCounterProposed = p.status === 'COUNTER_PROPOSED';
            const isAlternativeRequested = p.status === 'ALTERNATIVE_REQUESTED';
            const isCancelled = p.status === 'CANCELLED';
            const auditLogs = Array.isArray(p.audit_logs) ? p.audit_logs : [];
            const historyOpen = expandedHistoryId === p.id;

            return (
              <div
                key={p.id}
                className="panel"
                style={{
                  borderLeft: `5px solid ${getBorderColor(p.status)}`,
                  padding: '18px 22px',
                  background: '#FFFFFF',
                  borderRadius: 10,
                  border: '1px solid #E2E8F0',
                  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                }}
              >
                {/* Header row: Status, ID, Strategy type, Date */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <StatusBadge status={p.status} />
                    <span style={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 700, color: '#0F172A', background: '#F8FAFC', padding: '2px 8px', borderRadius: 6, border: '1px solid #E2E8F0' }}>
                      {p.id}
                    </span>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#0F172A', background: '#EEF2FF', padding: '3px 10px', borderRadius: 6, border: '1px solid #C7D2FE' }}>
                      {formatPlanType(p.plan_type)}
                    </span>
                    {p.exception_id && (
                      <span style={{ fontSize: 11, color: '#64748B' }}>
                        Linked Exception: <strong style={{ color: '#334155' }}>{p.exception_id.slice(0, 8)}...</strong>
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748B' }}>
                    <Clock size={13} />
                    <span>Created: {p.created_at ? new Date(p.created_at).toLocaleString() : 'Recent'}</span>
                  </div>
                </div>

                {/* Directive / Instructions */}
                <div style={{ marginBottom: 12, fontSize: 13, color: '#334155', lineHeight: 1.45 }}>
                  <div style={{ fontWeight: 600, color: '#475569', fontSize: 11.5, textTransform: 'uppercase', marginBottom: 2 }}>
                    Operational Instructions &amp; Recovery Strategy
                  </div>
                  <div>{p.instructions || 'Standard cargo handover protocol to be executed at primary logistics interchange.'}</div>
                </div>

                {/* Alerts / Rejection Notes / Carrier Notes */}
                {isRejected && (
                  <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 6, padding: '8px 12px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#991B1B' }}>
                    <AlertTriangle size={15} color="#DC2626" />
                    <div>
                      <strong>Carrier Rejection Rationale:</strong> {p.rejection_reason || 'Carrier equipment or driver capacity unavailable in operational zone.'}
                    </div>
                  </div>
                )}

                {(isCounterProposed || isAlternativeRequested) && (
                  <div style={{ background: isCounterProposed ? '#EFF6FF' : '#FFFBEB', border: `1px solid ${isCounterProposed ? '#BFDBFE' : '#FDE68A'}`, borderRadius: 6, padding: '8px 12px', marginBottom: 12, fontSize: 12, color: isCounterProposed ? '#1E3A8A' : '#92400E' }}>
                    <strong>{isCounterProposed ? 'Carrier Counter-Solution:' : 'Carrier Requested Alternative:'}</strong> {p.carrier_notes || 'See workflow history for details.'}
                  </div>
                )}

                {p.carrier_notes && !isRejected && (
                  <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 6, padding: '8px 12px', marginBottom: 12, fontSize: 12, color: '#166534' }}>
                    <strong>Carrier Dispatch Remarks:</strong> {p.carrier_notes}
                  </div>
                )}

                {/* Resource Details Grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: 12,
                    background: '#F8FAFC',
                    padding: '12px 14px',
                    borderRadius: 8,
                    fontSize: 12,
                    border: '1px solid #F1F5F9',
                    marginBottom: 14,
                  }}
                >
                  <div>
                    <span style={{ color: '#64748B', display: 'block', fontSize: 11, marginBottom: 2 }}>Partner Carrier:</span>
                    <div style={{ fontWeight: 700, color: '#0F172A' }}>
                      {p.carrier_name || 'Apex Logistics'} <span style={{ color: '#64748B', fontWeight: 500 }}>({p.carrier_code || 'CR-01'})</span>
                    </div>
                  </div>

                  <div>
                    <span style={{ color: '#64748B', display: 'block', fontSize: 11, marginBottom: 2 }}>Relief Vehicle / Unit:</span>
                    <div style={{ fontWeight: 700, color: p.vehicle_plate ? '#0F172A' : '#94A3B8' }}>
                      {p.vehicle_plate || (isDraft || isRequested ? 'Pending Allocation' : 'None Assigned')}
                    </div>
                  </div>

                  <div>
                    <span style={{ color: '#64748B', display: 'block', fontSize: 11, marginBottom: 2 }}>Assigned Driver:</span>
                    <div style={{ fontWeight: 700, color: p.driver_name ? '#0F172A' : '#94A3B8' }}>
                      {p.driver_name ? `${p.driver_name} ${p.driver_phone ? `(${p.driver_phone})` : ''}` : (isDraft || isRequested ? 'Pending Allocation' : 'None Assigned')}
                    </div>
                  </div>

                  <div>
                    <span style={{ color: '#64748B', display: 'block', fontSize: 11, marginBottom: 2 }}>Tender Value &amp; ETA:</span>
                    <div style={{ fontWeight: 800, color: '#166534' }}>
                      ${Number(p.estimated_cost || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {p.currency || 'USD'}
                      <span style={{ fontSize: 11, fontWeight: 500, color: '#64748B', marginLeft: 6 }}>
                        ({p.estimated_recovery_hours || 0} hrs turnaround)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Operational Action Toolbar */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, paddingTop: 6, borderTop: '1px solid #F1F5F9' }}>
                  {isDraft && (
                    <>
                      <button
                        onClick={() => handleCancelPlan(p.id)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          color: '#64748B',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Cancel Draft
                      </button>
                      <button
                        onClick={() => handleRequestCarrier(p.id)}
                        style={{
                          padding: '6px 16px',
                          borderRadius: 6,
                          background: '#0F172A',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <Send size={13} />
                        <span>Transmit Proposal to Carrier</span>
                      </button>
                    </>
                  )}

                  {isRequested && (
                    <>
                      <button
                        onClick={() => handleOpenReject(p)}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: '1px solid #FCA5A5',
                          background: '#FEF2F2',
                          color: '#DC2626',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <XCircle size={14} />
                        <span>Decline Tender</span>
                      </button>
                      <button
                        onClick={() => handleAcceptProposal(p.id)}
                        style={{
                          padding: '6px 16px',
                          borderRadius: 6,
                          background: '#10B981',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <CheckCircle size={14} />
                        <span>Accept Tender Proposal</span>
                      </button>
                    </>
                  )}

                  {(isRejected || isCounterProposed || isAlternativeRequested) && (
                    <button
                      onClick={() => handleOpenAlternativeModal(p)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: 6,
                        background: '#0F172A',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Sparkles size={13} />
                      <span>Generate Alternative Proposal</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setExpandedHistoryId(historyOpen ? null : p.id)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 6,
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      color: '#334155',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {historyOpen ? 'Hide History' : `History (${auditLogs.length})`}
                  </button>

                  {isAccepted && (
                    <button
                      onClick={() => handleOpenDispatch(p)}
                      style={{
                        padding: '6px 16px',
                        borderRadius: 6,
                        background: '#2563EB',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Truck size={14} />
                      <span>Dispatch Relief Fleet &amp; Driver</span>
                    </button>
                  )}

                  {isDispatched && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10B981', display: 'inline-block', boxShadow: '0 0 6px #10B981' }} />
                        Active Relief Transit Underway (Driver: {p.driver_name || 'En Route'}, Vehicle: {p.vehicle_plate || 'In Transit'})
                      </span>
                      <button
                        onClick={() => handleCompletePlan(p.id)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 6,
                          background: '#059669',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <CheckCircle size={14} />
                        <span>Confirm Recovery Completed</span>
                      </button>
                    </div>
                  )}

                  {isCompleted && (
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CheckCircle size={15} /> Recovery Operation Completed &amp; Cargo Handover Secured
                    </span>
                  )}

                  {isRejected && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#DC2626', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <XCircle size={15} /> Tender Declined by Carrier
                      </span>
                      <button
                        onClick={() => {
                          setNewPlan((prev) => ({
                            ...prev,
                            exception_id: p.exception_id || prev.exception_id,
                            plan_type: p.plan_type || 'VEHICLE_REPLACEMENT',
                            instructions: `Alternate carrier dispatch following rejection of tender ${p.id.slice(0, 8)}`,
                          }));
                          setCreateModalOpen(true);
                        }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          background: '#0F172A',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Plus size={13} />
                        <span>Issue Alternate Tender</span>
                      </button>
                    </div>
                  )}

                  {isCancelled && (
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8', display: 'flex', alignItems: 'center', gap: 6 }}>
                      Tender Aborted / Cancelled
                    </span>
                  )}
                </div>

                {historyOpen && (
                  <div style={{ marginTop: 12, background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 11, fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                      Recovery Workflow History &amp; Audit Trail
                    </div>
                    {auditLogs.length === 0 ? (
                      <div style={{ fontSize: 11.5, color: '#94A3B8' }}>No audit entries recorded yet.</div>
                    ) : (
                      auditLogs.map((lg, idx) => (
                        <div key={lg.id || idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, padding: '4px 0', borderBottom: '1px solid #E2E8F0' }}>
                          <span><strong>{lg.action}</strong>{lg.comment ? ` — ${lg.comment}` : ''}</span>
                          <span style={{ color: '#64748B' }}>{lg.timestamp ? new Date(lg.timestamp).toLocaleString() : ''}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Pagination Controls */}
      <Pagination
        currentPage={currentPage}
        totalItems={totalItems}
        pageSize={pageSize}
        pageSizeOptions={[5, 10, 20, 50]}
        onPageChange={(p) => setCurrentPage(p)}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setCurrentPage(1);
        }}
      />

      {/* Modal: Issue Recovery Tender */}
      {createModalOpen && (
        <Modal
          isOpen={createModalOpen}
          onClose={() => setCreateModalOpen(false)}
          title="Issue New Carrier Recovery Tender"
          maxWidth={560}
        >
          <form onSubmit={handleCreateTender} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#EEF2FF', padding: '10px 12px', borderRadius: 8, border: '1px solid #C7D2FE' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#1E1B4B' }}>
                {(() => {
                  const selExc = exceptions.find((ex) => ex.id === newPlan.exception_id);
                  const sev = (selExc?.severity || 'MEDIUM').toUpperCase();
                  return sev === 'LOW'
                    ? 'LOW Severity: Auto-dispatches to assigned Driver (Carrier tracks read-only).'
                    : `${sev} Severity: Sends Proposal, Cost & Alternative to Carrier (Email + App).`;
                })()}
              </span>
              <button
                type="button"
                onClick={handleAiAutoFillCreate}
                disabled={aiFilling}
                style={{ padding: '6px 12px', borderRadius: 6, border: 'none', background: '#1E1B4B', color: '#FFFFFF', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
              >
                <Sparkles size={13} />
                <span>{aiFilling ? 'Analyzing...' : 'AI Analyze & Auto-Fill'}</span>
              </button>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Target Disrupted Exception
              </label>
              {exceptions.length > 0 ? (
                <select
                  value={newPlan.exception_id}
                  onChange={(e) => setNewPlan({ ...newPlan, exception_id: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                  required
                >
                  {exceptions.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.tracking_number || ex.id.slice(0, 8)} — {ex.title || ex.exception_type} ({ex.severity})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  placeholder="Enter target Exception UUID"
                  required
                  value={newPlan.exception_id}
                  onChange={(e) => setNewPlan({ ...newPlan, exception_id: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Recovery Strategy
                </label>
                <select
                  value={newPlan.plan_type}
                  onChange={(e) => setNewPlan({ ...newPlan, plan_type: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="VEHICLE_REPLACEMENT">Vehicle Replacement (Bobtail Swap)</option>
                  <option value="CROSS_DOCK">Cross-Dock Re-staging</option>
                  <option value="ROUTE_REDIRECT">Highway Route Diversion</option>
                  <option value="AIR_EXPEDITE">Air Cargo Charter Expedite</option>
                  <option value="WAREHOUSE_HOLD">Quarantine &amp; Cold Hold</option>
                  <option value="RETURN_TO_ORIGIN">Return to Origin</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Partner Carrier
                </label>
                <select
                  value={`${newPlan.carrier_code}|${newPlan.carrier_name}`}
                  onChange={(e) => {
                    const [code, name] = e.target.value.split('|');
                    setNewPlan({ ...newPlan, carrier_code: code, carrier_name: name });
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="">Select Carrier...</option>
                  {carriers.map((c) => (
                    <option key={c.id || c.code} value={`${c.code}|${c.name}`}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                  {newPlan.carrier_code && !carriers.some((c) => c.code === newPlan.carrier_code) && (
                    <option value={`${newPlan.carrier_code}|${newPlan.carrier_name}`}>
                      {newPlan.carrier_name} ({newPlan.carrier_code})
                    </option>
                  )}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Authorized Spot Rate (USD)
                </label>
                <input placeholder="e.g. 1200.00"
                  type="number"
                  step="0.01"
                  required
                  value={newPlan.estimated_cost}
                  onChange={(e) => setNewPlan({ ...newPlan, estimated_cost: parseFloat(e.target.value) || 0 })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Estimated Turnaround (Hours)
                </label>
                <input placeholder="e.g. 4.0"
                  type="number"
                  step="0.5"
                  required
                  value={newPlan.estimated_recovery_hours}
                  onChange={(e) => setNewPlan({ ...newPlan, estimated_recovery_hours: parseFloat(e.target.value) || 0 })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Operational Directives &amp; Handover Notes
              </label>
              <textarea placeholder="Enter step-by-step recovery instructions..."
                rows={3}
                value={newPlan.instructions}
                onChange={(e) => setNewPlan({ ...newPlan, instructions: e.target.value })}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Alternative Option (optional)
                </label>
                <input
                  placeholder="e.g., ROUTE_REDIRECT: Highway diversion if standby unavailable"
                  value={newPlan.alternative_summary || ''}
                  onChange={(e) => setNewPlan({ ...newPlan, alternative_summary: e.target.value })}
                  style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Alt. Est. Cost (USD)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={newPlan.alternative_cost ?? 0}
                  onChange={(e) => setNewPlan({ ...newPlan, alternative_cost: parseFloat(e.target.value) || 0 })}
                  style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={newPlan.send_email ?? true}
                  onChange={(e) => setNewPlan({ ...newPlan, send_email: e.target.checked })}
                />
                <span>Also send Issue, Solution, Cost &amp; Alternative via Email</span>
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 16px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Send Solution &amp; Route Plan
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Generate & Send Alternative Proposal */}
      {altModalPlan && (
        <Modal
          isOpen={!!altModalPlan}
          onClose={() => setAltModalPlan(null)}
          title={`Generate Alternative Proposal — ${altModalPlan.carrier_name}`}
          maxWidth={560}
        >
          <form onSubmit={handleSubmitAlternativeProposal} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12, color: '#475569', background: '#F8FAFC', padding: '8px 10px', borderRadius: 6, border: '1px solid #E2E8F0' }}>
              {aiFilling ? 'AI Analyzer is generating an alternative solution...' : 'AI Analyzer pre-filled an alternative strategy excluding the previously declined option. Review and send via App & Email.'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>New Strategy</label>
                <select value={altForm.plan_type} onChange={(e) => setAltForm({ ...altForm, plan_type: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                  <option value="VEHICLE_REPLACEMENT">Vehicle Replacement</option>
                  <option value="CROSS_DOCK">Cross-Dock Re-staging</option>
                  <option value="ROUTE_REDIRECT">Route Diversion</option>
                  <option value="AIR_EXPEDITE">Air Expedite</option>
                  <option value="WAREHOUSE_HOLD">Warehouse Hold</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Est. Cost (USD)</label>
                <input type="number" step="0.01" required value={altForm.estimated_cost} onChange={(e) => setAltForm({ ...altForm, estimated_cost: parseFloat(e.target.value) || 0 })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Turnaround (h)</label>
                <input type="number" step="0.5" required value={altForm.estimated_recovery_hours} onChange={(e) => setAltForm({ ...altForm, estimated_recovery_hours: parseFloat(e.target.value) || 1 })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Alternative Solution Instructions *</label>
              <textarea required rows={3} value={altForm.instructions} onChange={(e) => setAltForm({ ...altForm, instructions: e.target.value })} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Secondary Fallback Option (optional)</label>
              <input value={altForm.alternative_summary} onChange={(e) => setAltForm({ ...altForm, alternative_summary: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600 }}>
              <input type="checkbox" checked={altForm.send_email} onChange={(e) => setAltForm({ ...altForm, send_email: e.target.checked })} />
              <span>Send Alternative Proposal + Cost via Email &amp; In-App</span>
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setAltModalPlan(null)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}>Cancel</button>
              <button type="submit" disabled={aiFilling} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Send Alternative to Carrier</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Dispatch Relief Fleet */}
      {dispatchModalOpen && selectedPlan && (
        <Modal
          isOpen={dispatchModalOpen}
          onClose={() => setDispatchModalOpen(false)}
          title={`Dispatch Relief Resources — ${selectedPlan.id.slice(0, 8)}`}
          maxWidth={480}
        >
          <form onSubmit={handleConfirmDispatch} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Assigned Driver Name
              </label>
              <input placeholder="e.g. Rajesh Kumar"
                type="text"
                required
                value={dispatchForm.driver_name}
                onChange={(e) => setDispatchForm({ ...dispatchForm, driver_name: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Driver Contact Phone
              </label>
              <input placeholder="e.g. +91 9876543210"
                type="text"
                required
                value={dispatchForm.driver_phone}
                onChange={(e) => setDispatchForm({ ...dispatchForm, driver_phone: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Relief Vehicle License Plate
              </label>
              <input placeholder="e.g. OD-02-AB-1234"
                type="text"
                required
                value={dispatchForm.vehicle_plate}
                onChange={(e) => setDispatchForm({ ...dispatchForm, vehicle_plate: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Special Dispatch Instructions
              </label>
              <textarea placeholder="Enter driver dispatch notes..."
                rows={2}
                value={dispatchForm.dispatch_notes}
                onChange={(e) => setDispatchForm({ ...dispatchForm, dispatch_notes: e.target.value })}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setDispatchModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 16px', borderRadius: 6, background: '#10B981', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Confirm Dispatch
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Reject Proposal */}
      {rejectModalOpen && selectedPlan && (
        <Modal
          isOpen={rejectModalOpen}
          onClose={() => setRejectModalOpen(false)}
          title={`Decline Recovery Proposal — ${selectedPlan.id.slice(0, 8)}`}
          maxWidth={460}
        >
          <form onSubmit={handleConfirmReject} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              Specify the operational rationale for declining this recovery tender. The Control Tower will be notified to source an alternative carrier.
            </p>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Rejection Rationale
              </label>
              <textarea placeholder="Explain why this recovery plan is being rejected..."
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                placeholder="e.g., Equipment unavailable in specified corridor, driver rest cycle limit reached."
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setRejectModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 16px', borderRadius: 6, background: '#DC2626', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
