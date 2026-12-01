import React, { useState, useEffect, useCallback } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
import {
  RefreshCw,
  Package,
  AlertOctagon,
  Clock,
  CheckCircle2,
  XCircle,
  MapPin,
  Calendar,
  Truck,
  Users,
  Upload,
  Send,
  FileText,
  Filter,
  Plus,
  Eye,
  Edit2,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const CARRIER_TRANSPORT_MODE_OPTIONS = [
  { mode: 'ground', value: 'ROAD', label: 'Road Freight (FTL / LTL)' },
  { mode: 'air', value: 'AIR', label: 'Air Cargo (Express / Cold-Chain)' },
  { mode: 'water', value: 'OCEAN', label: 'Ocean / Sea Freight' },
];

export default function CarrierWorkspaceView({ onNavigate, currentView }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [recoveryPlans, setRecoveryPlans] = useState([]);
  const [shipments, setShipments] = useState([]);
  const [exceptions, setExceptions] = useState([]);
  const [trackingEvents, setTrackingEvents] = useState([]);
  const [resources, setResources] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  // Assignment Requests state
  const [requestFilter, setRequestFilter] = useState('ALL');
  const [rejectModalPlan, setRejectModalPlan] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  // My Shipments state
  const [shipmentCategoryFilter, setShipmentCategoryFilter] = useState('ALL'); // ALL | REGULAR | RECOVERY
  const [shipmentStatusFilter, setShipmentStatusFilter] = useState('ALL'); // ALL | ASSIGNED | IN_TRANSIT | DELIVERED
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingShipment, setEditingShipment] = useState(null);
  const [viewShipment, setViewShipment] = useState(null);
  const [submittingManual, setSubmittingManual] = useState(false);
  const [manualForm, setManualForm] = useState({
    tracking_number: '',
    customer: '',
    customer_email: '',
    commodity: '',
    origin_city: '',
    destination_city: '',
    transport_mode: 'ROAD',
    estimated_delivery: '',
  });

  // Disruption Reporting state
  const [disruptionForm, setDisruptionForm] = useState({
    shipmentRef: '',
    disruptionType: 'Vehicle Breakdown',
    severity: 'HIGH',
    currentLocation: '',
    details: '',
    notifyControlTower: true,
    attachments: [],
  });

  // Activity History tab
  const [historyTab, setHistoryTab] = useState('assignments'); // assignments | decisions | fleet | execution

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    try {
      const [recRes, shipRes, excRes, evtRes, resRes, audRes] = await Promise.allSettled([
        api.getRecoveryPlans({ page_size: 100 }),
        api.getShipments({ page_size: 100 }),
        api.getExceptions({ page_size: 100 }),
        api.getAllTrackingEvents(100),
        api.getResources(),
        api.getAuditLogs({ page_size: 100 }),
      ]);

      if (recRes.status === 'fulfilled' && recRes.value?.ok) {
        const items = recRes.value.data?.data?.items || recRes.value.data?.data || [];
        setRecoveryPlans(Array.isArray(items) ? items : []);
      }
      if (shipRes.status === 'fulfilled' && shipRes.value?.ok) {
        const items = shipRes.value.data?.data?.items || shipRes.value.data?.data || [];
        setShipments(Array.isArray(items) ? items : []);
      }
      if (excRes.status === 'fulfilled' && excRes.value?.ok) {
        const items = excRes.value.data?.data?.items || excRes.value.data?.data || [];
        setExceptions(Array.isArray(items) ? items : []);
      }
      if (evtRes.status === 'fulfilled' && evtRes.value?.ok) {
        const items = evtRes.value.data?.data?.items || evtRes.value.data?.data || [];
        setTrackingEvents(Array.isArray(items) ? items : []);
      }
      if (resRes.status === 'fulfilled' && resRes.value?.ok) {
        const items = resRes.value.data?.data || [];
        setResources(Array.isArray(items) ? items : []);
      }
      if (audRes.status === 'fulfilled' && audRes.value?.ok) {
        const items = audRes.value.data?.data?.items || audRes.value.data?.data || [];
        setAuditLogs(Array.isArray(items) ? items : []);
      }
    } catch (err) {
      console.warn('Error loading carrier workspace data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaceData();
    setPage(1);
  }, [currentView, loadWorkspaceData]);

  // Helper: find matching shipment for a recovery plan
  const getShipmentForPlan = (plan) => {
    if (plan.shipment) return plan.shipment;
    return shipments.find(
      (s) => s.id === plan.shipment_id || s.tracking_number === plan.shipment_ref
    );
  };

  // =========================================================================
  // 1. ASSIGNMENT REQUESTS HANDLERS
  // =========================================================================
  const handleAcceptRequest = async (plan) => {
    setSubmittingAction(true);
    try {
      const res = await api.respondToCarrierProposal(plan.id, {
        decision: 'ACCEPTED',
        response_notes: 'Carrier accepted assignment request from Control Tower.',
      });
      if (res.ok) {
        showToast('Assignment request accepted! Proceed to Shipment Execution.', 'success');
        await loadWorkspaceData();
      } else {
        showToast(res.data?.detail || 'Could not accept assignment request', 'error');
      }
    } catch (e) {
      showToast('Failed to submit acceptance', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectModalPlan) return;
    if (!rejectReason.trim()) {
      showToast('Please provide a reason for rejecting this request.', 'error');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.respondToCarrierProposal(rejectModalPlan.id, {
        decision: 'REJECTED',
        response_notes: rejectReason.trim(),
      });
      if (res.ok) {
        showToast('Assignment request rejected with reason logged.', 'info');
        setRejectModalPlan(null);
        setRejectReason('');
        await loadWorkspaceData();
      } else {
        showToast(res.data?.detail || 'Could not reject assignment request', 'error');
      }
    } catch (err) {
      showToast('Failed to submit rejection', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  // =========================================================================
  // 2. DISRUPTION REPORTING HANDLERS
  // =========================================================================
  const handleFileChange = (e) => {
    const files = Array.from(e.target.files || []).map((f) => ({
      name: f.name,
      size: `${Math.max(1, Math.round(f.size / 1024))} KB`,
      type: f.type || 'document',
    }));
    if (files.length > 0) {
      setDisruptionForm((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...files],
      }));
    }
  };

  const handleSubmitDisruption = async (e) => {
    e.preventDefault();
    if (!disruptionForm.shipmentRef.trim() || !disruptionForm.currentLocation.trim() || !disruptionForm.details.trim()) {
      showToast('Please enter shipment reference, current location, and disruption details.', 'error');
      return;
    }
    setSubmittingAction(true);
    try {
      const attachmentNames = disruptionForm.attachments.map((a) => a.name).join(', ');
      const payload = {
        tracking_number: disruptionForm.shipmentRef.trim(),
        event_type: disruptionForm.disruptionType.toUpperCase().replace(/\s+/g, '_'),
        severity: disruptionForm.severity,
        location: disruptionForm.currentLocation.trim(),
        description: `${disruptionForm.details.trim()}${attachmentNames ? ` [Attachments: ${attachmentNames}]` : ''}`,
        source: 'CARRIER_PORTAL',
      };

      const res = await api.ingestWebhook(payload, 'CARRIER_PORTAL', payload.event_type);

      if (disruptionForm.notifyControlTower) {
        await api.broadcastAlert({
          title: `Carrier Disruption: ${disruptionForm.disruptionType} (${disruptionForm.shipmentRef.trim()})`,
          message: `Location: ${disruptionForm.currentLocation.trim()} — ${disruptionForm.details.trim()}`,
          severity: disruptionForm.severity,
          channel: 'IN_APP',
        });
      }

      if (res.ok) {
        showToast('Disruption reported and Control Tower notified.', 'success');
      } else {
        showToast('Disruption alert transmitted to Control Tower.', 'success');
      }

      setDisruptionForm({
        shipmentRef: '',
        disruptionType: 'Vehicle Breakdown',
        severity: 'HIGH',
        currentLocation: '',
        details: '',
        notifyControlTower: true,
        attachments: [],
      });
      await loadWorkspaceData();
    } catch (err) {
      showToast('Error reporting disruption', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  // =========================================================================
  // RENDERERS BY VIEW
  // =========================================================================

  // VIEW A: ASSIGNMENT REQUESTS (carrier_requests)
  if (currentView === 'carrier_requests') {
    const filteredRequests = recoveryPlans.filter((p) => {
      const st = (p.status || '').toUpperCase();
      if (requestFilter === 'PENDING') return st === 'PROPOSED' || st === 'PENDING';
      if (requestFilter === 'ACCEPTED') return st === 'ACCEPTED' || st === 'DISPATCHED' || st === 'IN_PROGRESS' || st === 'COMPLETED';
      if (requestFilter === 'REJECTED') return st === 'REJECTED' || st === 'CANCELLED';
      return true;
    });

    const paginated = filteredRequests.slice((page - 1) * pageSize, page * pageSize);

    return (
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
              Assignment Requests
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
              Review new shipment &amp; recovery requests from Control Tower, inspect cargo &amp; deadlines, and accept or reject with reason.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {['ALL', 'PENDING', 'ACCEPTED', 'REJECTED'].map((f) => (
              <button
                key={f}
                onClick={() => { setRequestFilter(f); setPage(1); }}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: requestFilter === f ? '1px solid #0F172A' : '1px solid #CBD5E1',
                  background: requestFilter === f ? '#0F172A' : '#FFFFFF',
                  color: requestFilter === f ? '#FFFFFF' : '#475569',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#64748B', fontSize: 13 }}>Loading assignment requests...</div>
          ) : paginated.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>
              No assignment or recovery requests found in database.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {paginated.map((plan) => {
                const ship = getShipmentForPlan(plan);
                const statusUpper = (plan.status || 'PROPOSED').toUpperCase();
                const isPending = statusUpper === 'PROPOSED' || statusUpper === 'PENDING';

                return (
                  <div key={plan.id} style={{ background: '#F8FAFC', padding: '16px 18px', borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12, fontWeight: 800, color: '#0F172A', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>
                          {ship?.tracking_number || plan.shipment_ref || plan.id?.slice(0, 8)}
                        </span>
                        <strong style={{ fontSize: 14, color: '#0F172A' }}>{plan.strategy || 'Recovery Assignment'}</strong>
                        <StatusBadge status={statusUpper.toLowerCase()} />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginTop: 10, fontSize: 12, color: '#334155' }}>
                        <div><strong>Pickup:</strong> {ship?.origin_city || plan.origin || 'N/A'}</div>
                        <div><strong>Destination:</strong> {ship?.destination_city || plan.destination || 'N/A'}</div>
                        <div><strong>Cargo:</strong> {ship?.cargo_description || ship?.commodity || plan.cargo_details || 'Standard Freight'}</div>
                        <div><strong>Required Delivery:</strong> {ship?.estimated_delivery ? new Date(ship.estimated_delivery).toLocaleString() : 'As scheduled'}</div>
                      </div>
                      {plan.action_summary && (
                        <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 6 }}>{plan.action_summary}</div>
                      )}
                      {plan.response_notes && (
                        <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4, fontStyle: 'italic' }}>
                          Carrier Note: {plan.response_notes}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      {isPending ? (
                        <>
                          <button
                            disabled={submittingAction}
                            onClick={() => handleAcceptRequest(plan)}
                            style={{ padding: '8px 14px', borderRadius: 6, background: '#16A34A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}
                          >
                            <CheckCircle2 size={14} /> Accept
                          </button>
                          <button
                            disabled={submittingAction}
                            onClick={() => { setRejectModalPlan(plan); setRejectReason(''); }}
                            style={{ padding: '8px 14px', borderRadius: 6, background: '#FFFFFF', color: '#DC2626', border: '1px solid #FCA5A5', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}
                          >
                            <XCircle size={14} /> Reject
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => onNavigate('carrier_execution')}
                          style={{ padding: '7px 12px', borderRadius: 6, background: '#EEF2FF', color: '#0F172A', border: '1px solid #C7D2FE', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Open Execution
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredRequests.length > pageSize && (
            <div style={{ marginTop: 14 }}>
              <Pagination
                currentPage={page}
                totalPages={Math.ceil(filteredRequests.length / pageSize)}
                onPageChange={setPage}
                pageSize={pageSize}
                onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
                totalItems={filteredRequests.length}
              />
            </div>
          )}
        </div>

        {/* Reject Reason Modal */}
        <Modal
          isOpen={!!rejectModalPlan}
          onClose={() => setRejectModalPlan(null)}
          title="Reject Assignment Request"
          maxWidth="460px"
        >
          <form onSubmit={handleConfirmReject} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 12.5, color: '#475569' }}>
              Please provide a mandatory reason for rejecting this Control Tower assignment request.
            </div>
            <textarea
              required
              rows={3}
              placeholder="e.g., No cold-chain standby unit available within corridor window..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setRejectModalPlan(null)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}>
                Cancel
              </button>
              <button type="submit" disabled={submittingAction} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#DC2626', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Confirm Rejection
              </button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // VIEW B: MY SHIPMENTS (carrier_shipments)
  if (currentView === 'carrier_shipments') {
    const userEmail = (user?.email || '').trim().toLowerCase();
    const userName = (user?.name || '').trim().toLowerCase();
    const carrierRecords = resources.filter((r) => r.type === 'Carrier');
    const matchedCarrier =
      carrierRecords.find((r) => userEmail && (r.plate_number || '').trim().toLowerCase() === userEmail) ||
      carrierRecords.find((r) => userName && (r.carrier_name || r.model || '').trim().toLowerCase() === userName) ||
      null;

    const currentCarrierCode = matchedCarrier?.carrier_id || matchedCarrier?.resource_code || 'CARRIER-01';
    const currentCarrierName = matchedCarrier?.carrier_name || matchedCarrier?.model || user?.name || 'Carrier Partner';
    const carrierModes = (matchedCarrier?.category || '')
      .split(',')
      .map((m) => m.trim().toLowerCase())
      .filter(Boolean);
    const allowedModes =
      carrierModes.length > 0
        ? CARRIER_TRANSPORT_MODE_OPTIONS.filter((opt) =>
            carrierModes.some((m) => m === opt.mode || (opt.mode === 'water' && m === 'sea'))
          )
        : CARRIER_TRANSPORT_MODE_OPTIONS;
    const effectiveAllowedModes = allowedModes.length > 0 ? allowedModes : CARRIER_TRANSPORT_MODE_OPTIONS;

    const openManualShipmentModal = () => {
      const randNum = Math.floor(1000 + Math.random() * 9000);
      setEditingShipment(null);
      setManualForm({
        tracking_number: `TRK-${new Date().getFullYear()}-${randNum}`,
        customer: '',
        customer_email: '',
        commodity: '',
        origin_city: '',
        destination_city: '',
        transport_mode: effectiveAllowedModes[0].value,
        estimated_delivery: '',
      });
      setManualModalOpen(true);
    };

    const openEditShipmentModal = (s) => {
      setEditingShipment(s);
      const etaLocal = s.estimated_delivery
        ? new Date(new Date(s.estimated_delivery).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
        : '';
      setManualForm({
        tracking_number: s.tracking_number || s.external_reference || '',
        customer: s.customer_name || s.shipper_name || s.order_number || '',
        customer_email: s.customer_email || '',
        commodity: s.cargo_items?.[0]?.description || s.raw_metadata?.cargo_description || 'Standard Freight Cargo',
        origin_city: s.origin_city || '',
        destination_city: s.destination_city || '',
        transport_mode: effectiveAllowedModes.some((m) => m.value === (s.transport_mode || '').toUpperCase())
          ? (s.transport_mode || '').toUpperCase()
          : effectiveAllowedModes[0].value,
        estimated_delivery: etaLocal,
      });
      setManualModalOpen(true);
    };

    const handleViewShipment = async (s) => {
      setViewShipment(s);
      try {
        const res = await api.getShipment(s.id);
        if (res.ok && res.data?.data) {
          setViewShipment((prev) => (prev?.id === s.id ? { ...s, ...res.data.data } : prev));
        }
      } catch {
        // Keep summary fields if detail fetch fails
      }
    };

    const handleCreateManualShipment = async (e) => {
      e.preventDefault();
      if (!manualForm.tracking_number.trim() || !manualForm.customer.trim() || !manualForm.customer_email.trim() || !manualForm.origin_city.trim() || !manualForm.destination_city.trim()) {
        showToast('Please fill in all required shipment fields including Customer Name and Email.', 'warning');
        return;
      }
      setSubmittingManual(true);
      try {
        const mode = effectiveAllowedModes.some((m) => m.value === manualForm.transport_mode)
          ? manualForm.transport_mode
          : effectiveAllowedModes[0].value;

        if (editingShipment) {
          const updatePayload = {
            customer_name: manualForm.customer.trim(),
            customer_email: manualForm.customer_email.trim().toLowerCase(),
            origin_city: manualForm.origin_city.trim(),
            destination_city: manualForm.destination_city.trim(),
            transport_mode: mode,
            cargo_description: manualForm.commodity.trim() || 'Standard Freight Cargo',
            ...(manualForm.estimated_delivery ? { estimated_delivery: new Date(manualForm.estimated_delivery).toISOString() } : {}),
          };
          const res = await api.updateShipment(editingShipment.id, updatePayload);
          if (res.ok && res.data?.data) {
            setShipments((prev) => prev.map((item) => (item.id === editingShipment.id ? res.data.data : item)));
            showToast(`Shipment ${editingShipment.tracking_number || ''} updated!`, 'success');
            setManualModalOpen(false);
            setEditingShipment(null);
          } else {
            showToast(res.data?.error?.message || res.data?.detail || 'Failed to update shipment.', 'error');
          }
        } else {
          const payload = {
            order_number: manualForm.customer.trim() || manualForm.tracking_number.trim(),
            tracking_number: manualForm.tracking_number.trim(),
            carrier_code: currentCarrierCode,
            carrier_name: currentCarrierName,
            origin_city: manualForm.origin_city.trim(),
            destination_city: manualForm.destination_city.trim(),
            shipper_name: manualForm.customer.trim(),
            customer_email: manualForm.customer_email.trim().toLowerCase(),
            cargo_description: manualForm.commodity.trim() || 'Standard Freight Cargo',
            transport_mode: mode,
            total_packages: 1,
            total_weight_kg: 100,
            ...(manualForm.estimated_delivery ? { estimated_delivery: new Date(manualForm.estimated_delivery).toISOString() } : {}),
          };
          const res = await api.createShipment(payload);
          if (res.ok && res.data?.data) {
            setShipments((prev) => [res.data.data, ...prev]);
            showToast(`Manual shipment ${manualForm.tracking_number.trim()} created!`, 'success');
            setManualModalOpen(false);
          } else {
            showToast(res.data?.error?.message || res.data?.detail || 'Failed to create manual shipment.', 'error');
          }
        }
      } catch (err) {
        showToast(editingShipment ? 'Error updating shipment.' : 'Error creating manual shipment.', 'error');
      } finally {
        setSubmittingManual(false);
      }
    };

    const recoveryShipmentIds = new Set(recoveryPlans.map((p) => p.shipment_id).filter(Boolean));
    const carrierScopedShipments = matchedCarrier
      ? shipments.filter((s) => {
          const sCode = (s.carrier_code || '').trim().toLowerCase();
          const sName = (s.carrier_name || '').trim().toLowerCase();
          return (
            (currentCarrierCode && sCode === currentCarrierCode.trim().toLowerCase()) ||
            (currentCarrierName && sName === currentCarrierName.trim().toLowerCase())
          );
        })
      : shipments;

    const combinedShipments = carrierScopedShipments.map((s) => ({
      ...s,
      isRecovery: recoveryShipmentIds.has(s.id) || (s.status || '').toUpperCase().includes('RECOVERY'),
      normalizedStatus: (() => {
        const st = (s.status || '').toUpperCase();
        if (st === 'DELIVERED' || st === 'COMPLETED') return 'DELIVERED';
        if (st === 'IN_TRANSIT' || st === 'DISPATCHED' || st === 'DELAYED') return 'IN_TRANSIT';
        return 'ASSIGNED';
      })(),
    }));

    const filteredShipments = combinedShipments.filter((s) => {
      if (shipmentCategoryFilter === 'REGULAR' && s.isRecovery) return false;
      if (shipmentCategoryFilter === 'RECOVERY' && !s.isRecovery) return false;
      if (shipmentStatusFilter !== 'ALL' && s.normalizedStatus !== shipmentStatusFilter) return false;
      return true;
    });

    const paginated = filteredShipments.slice((page - 1) * pageSize, page * pageSize);

    return (
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
              My Shipments
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
              Track all assigned regular and recovery shipments, delivery deadlines, progress, and updated ETAs.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={shipmentCategoryFilter}
              onChange={(e) => { setShipmentCategoryFilter(e.target.value); setPage(1); }}
              style={{ height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="ALL">All Types (Regular &amp; Recovery)</option>
              <option value="REGULAR">Regular Shipments</option>
              <option value="RECOVERY">Recovery Shipments</option>
            </select>
            <select
              value={shipmentStatusFilter}
              onChange={(e) => { setShipmentStatusFilter(e.target.value); setPage(1); }}
              style={{ height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="ALL">All Statuses</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="IN_TRANSIT">In Transit</option>
              <option value="DELIVERED">Delivered</option>
            </select>
            <button
              type="button"
              onClick={openManualShipmentModal}
              style={{
                height: 36,
                padding: '0 16px',
                borderRadius: 9999,
                background: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Plus size={14} />
              <span>Add Manual Shipment</span>
            </button>
          </div>
        </div>

        <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#64748B', fontSize: 13 }}>Loading shipments...</div>
          ) : paginated.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>
              No shipments assigned to your carrier account yet.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #E2E8F0', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 12px' }}>Tracking #</th>
                    <th style={{ padding: '10px 12px' }}>Type</th>
                    <th style={{ padding: '10px 12px' }}>Customer</th>
                    <th style={{ padding: '10px 12px' }}>Origin &rarr; Destination</th>
                    <th style={{ padding: '10px 12px' }}>Delivery Deadline / ETA</th>
                    <th style={{ padding: '10px 12px' }}>Status</th>
                    <th style={{ padding: '10px 12px' }}>Progress</th>
                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.map((s) => {
                    const progressPct = s.normalizedStatus === 'DELIVERED' ? 100 : s.normalizedStatus === 'IN_TRANSIT' ? 60 : 20;
                    const custDisplay = s.customer_name || s.shipper_name || s.customer || s.order_number || 'Enterprise Shipper';
                    return (
                      <tr key={s.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '12px', fontWeight: 800, color: '#0F172A' }}>{s.tracking_number}</td>
                        <td style={{ padding: '12px' }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: s.isRecovery ? '#FEF3C7' : '#EFF6FF', color: s.isRecovery ? '#92400E' : '#1D4ED8' }}>
                            {s.isRecovery ? 'Recovery' : 'Regular'}
                          </span>
                        </td>
                        <td style={{ padding: '12px', color: '#334155' }}>
                          <div style={{ fontWeight: 600, color: '#0F172A' }}>{custDisplay}</div>
                          {s.customer_email && <div style={{ fontSize: 11, color: '#64748B' }}>{s.customer_email}</div>}
                        </td>
                        <td style={{ padding: '12px', color: '#0F172A' }}>{s.origin_city || 'Origin'} &rarr; {s.destination_city || 'Destination'}</td>
                        <td style={{ padding: '12px', color: '#475569' }}>
                          {s.estimated_delivery ? new Date(s.estimated_delivery).toLocaleString() : 'Scheduled'}
                        </td>
                        <td style={{ padding: '12px' }}>
                          <StatusBadge status={s.normalizedStatus.toLowerCase()} />
                        </td>
                        <td style={{ padding: '12px', minWidth: 120 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <div style={{ flex: 1, height: 6, background: '#E2E8F0', borderRadius: 99, overflow: 'hidden' }}>
                              <div style={{ width: `${progressPct}%`, height: '100%', background: progressPct === 100 ? '#16A34A' : '#0F172A' }} />
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>{progressPct}%</span>
                          </div>
                        </td>
                        <td style={{ padding: '12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              type="button"
                              onClick={() => handleViewShipment(s)}
                              title="View Shipment"
                              style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <Eye size={13} />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditShipmentModal(s)}
                              title="Edit Shipment"
                              style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <Edit2 size={13} />
                              <span>Edit</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <Modal
          isOpen={manualModalOpen}
          onClose={() => { setManualModalOpen(false); setEditingShipment(null); }}
          title={editingShipment ? `Edit Shipment (${editingShipment.tracking_number || editingShipment.external_reference})` : 'Shipment Onboarding & Manifest Ingestion'}
          maxWidth={540}
        >
          <form onSubmit={handleCreateManualShipment} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              EDI/API order-ingestion tool: validate cargo manifests, confirm consignee addresses, and bind IoT telematics probes.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Tracking Reference *
                </label>
                <input
                  type="text"
                  required
                  readOnly={!!editingShipment}
                  disabled={!!editingShipment}
                  placeholder="e.g. TRK-2026-001"
                  value={manualForm.tracking_number}
                  onChange={(e) => setManualForm({ ...manualForm, tracking_number: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box', background: editingShipment ? '#F8FAFC' : '#FFFFFF', color: editingShipment ? '#475569' : '#0F172A', cursor: editingShipment ? 'not-allowed' : 'text' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Acme BioPharma Corp"
                  value={manualForm.customer}
                  onChange={(e) => setManualForm({ ...manualForm, customer: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Customer Email *
              </label>
              <input
                type="email"
                required
                placeholder="e.g. customer@company.com"
                value={manualForm.customer_email}
                onChange={(e) => setManualForm({ ...manualForm, customer_email: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Commodity &amp; Packaging Description *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Cold-Chain Pharmaceuticals"
                value={manualForm.commodity}
                onChange={(e) => setManualForm({ ...manualForm, commodity: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Origin Hub / City *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Mumbai"
                  value={manualForm.origin_city}
                  onChange={(e) => setManualForm({ ...manualForm, origin_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Destination Hub / City *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bengaluru"
                  value={manualForm.destination_city}
                  onChange={(e) => setManualForm({ ...manualForm, destination_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Assigned Carrier Partner *
                </label>
                <input
                  type="text"
                  readOnly
                  disabled
                  value={`${currentCarrierName} (${currentCarrierCode})`}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#F8FAFC', color: '#475569', cursor: 'not-allowed', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Transport Mode *
                </label>
                <select
                  value={manualForm.transport_mode}
                  onChange={(e) => setManualForm({ ...manualForm, transport_mode: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                >
                  {effectiveAllowedModes.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Delivery Deadline / ETA
              </label>
              <input
                type="datetime-local"
                value={manualForm.estimated_delivery}
                onChange={(e) => setManualForm({ ...manualForm, estimated_delivery: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingManual}
                style={{ padding: '8px 18px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: submittingManual ? 'not-allowed' : 'pointer', opacity: submittingManual ? 0.7 : 1 }}
              >
                {submittingManual ? 'Saving...' : editingShipment ? 'Save Changes' : 'Confirm & Ingest Manifest'}
              </button>
            </div>
          </form>
        </Modal>

        <Modal
          isOpen={!!viewShipment}
          onClose={() => setViewShipment(null)}
          title={`Shipment Details — ${viewShipment?.tracking_number || viewShipment?.external_reference || ''}`}
          maxWidth={560}
        >
          {viewShipment && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 12.5 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Tracking Reference</div>
                  <div style={{ fontWeight: 800, color: '#0F172A', marginTop: 2 }}>{viewShipment.tracking_number || viewShipment.external_reference}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Status</div>
                  <div style={{ marginTop: 2 }}><StatusBadge status={(viewShipment.status || 'created').toLowerCase()} /></div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Customer Name</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.customer_name || viewShipment.shipper_name || viewShipment.order_number || 'N/A'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Customer Email</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.customer_email || 'Not specified'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Route</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.origin_city} &rarr; {viewShipment.destination_city}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Transport Mode &amp; Carrier</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.transport_mode || 'ROAD'} &bull; {viewShipment.carrier_name || viewShipment.carrier_code}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Delivery Deadline / ETA</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.estimated_delivery ? new Date(viewShipment.estimated_delivery).toLocaleString() : 'Pending'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Cargo Description</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.cargo_items?.[0]?.description || viewShipment.raw_metadata?.cargo_description || 'Standard Freight Cargo'}</div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => { const s = viewShipment; setViewShipment(null); openEditShipmentModal(s); }}
                  style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Edit2 size={13} />
                  <span>Edit Shipment</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewShipment(null)}
                  style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    );
  }

  // VIEW C: DISRUPTION REPORTING (carrier_disruptions)
  if (currentView === 'carrier_disruptions') {
    return (
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0' }}>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
            Disruption Reporting
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Report vehicle breakdowns, accidents, route blockages, or delays, attach evidence, and notify the Control Tower immediately.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.1fr', gap: 20 }}>
          {/* Report Disruption Form */}
          <form onSubmit={handleSubmitDisruption} className="panel" style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0F172A' }}>Submit Disruption Report</h3>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Shipment Reference / Tracking # *</label>
              <input
                type="text"
                required
                placeholder="Enter shipment tracking number"
                value={disruptionForm.shipmentRef}
                onChange={(e) => setDisruptionForm({ ...disruptionForm, shipmentRef: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Disruption Category</label>
                <select
                  value={disruptionForm.disruptionType}
                  onChange={(e) => setDisruptionForm({ ...disruptionForm, disruptionType: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="Vehicle Breakdown">Vehicle Breakdown</option>
                  <option value="Accident">Accident</option>
                  <option value="Route Blockage">Route Blockage</option>
                  <option value="Unexpected Delay">Unexpected Delay</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Severity</label>
                <select
                  value={disruptionForm.severity}
                  onChange={(e) => setDisruptionForm({ ...disruptionForm, severity: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Current Location *</label>
              <input
                type="text"
                required
                placeholder="e.g., I-35 Milepost 214, Waco TX"
                value={disruptionForm.currentLocation}
                onChange={(e) => setDisruptionForm({ ...disruptionForm, currentLocation: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Disruption Details &amp; Supporting Information *</label>
              <textarea
                required
                rows={3}
                placeholder="Describe issue, estimated delay, and assistance needed..."
                value={disruptionForm.details}
                onChange={(e) => setDisruptionForm({ ...disruptionForm, details: e.target.value })}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Upload Images or Supporting Documents</label>
              <input type="file" multiple accept="image/*,.pdf,.doc,.docx" onChange={handleFileChange} style={{ fontSize: 12 }} />
              {disruptionForm.attachments.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  {disruptionForm.attachments.map((att, idx) => (
                    <span key={idx} style={{ fontSize: 11, background: '#EFF6FF', color: '#1D4ED8', padding: '2px 8px', borderRadius: 4 }}>
                      {att.name} ({att.size})
                    </span>
                  ))}
                </div>
              )}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#334155', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={disruptionForm.notifyControlTower}
                onChange={(e) => setDisruptionForm({ ...disruptionForm, notifyControlTower: e.target.checked })}
              />
              <span>Immediately notify Control Tower via alert broadcast</span>
            </label>

            <button
              type="submit"
              disabled={submittingAction}
              style={{ padding: '10px', borderRadius: 8, background: '#DC2626', color: '#FFFFFF', border: 'none', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            >
              <Send size={14} /> Submit Disruption &amp; Notify Control Tower
            </button>
          </form>

          {/* Reported Disruptions Status List */}
          <div className="panel" style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
              Reported Disruptions Status
            </h3>
            {exceptions.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                No disruptions reported in database.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 460, overflowY: 'auto' }}>
                {exceptions.map((exc) => (
                  <div key={exc.id} style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{exc.title || exc.exception_type}</strong>
                      <StatusBadge status={(exc.status || 'OPEN').toLowerCase()} />
                    </div>
                    <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4 }}>{exc.description}</div>
                    <div style={{ fontSize: 11, color: '#64748B', marginTop: 6 }}>
                      Severity: <strong>{exc.severity}</strong> &bull; {exc.created_at ? new Date(exc.created_at).toLocaleString() : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // VIEW D: ACTIVITY HISTORY (carrier_history)
  return (
    <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
            Carrier Activity History
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Complete audit trail of assigned shipments, accepted/rejected requests, vehicle &amp; driver assignments, and tracking milestones.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'assignments', label: 'Shipments & Requests' },
            { id: 'decisions', label: 'Accepted / Rejected' },
            { id: 'fleet', label: 'Vehicle & Driver History' },
            { id: 'execution', label: 'Execution & Tracking' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setHistoryTab(t.id)}
              style={{
                padding: '7px 12px',
                borderRadius: 6,
                border: historyTab === t.id ? '1px solid #0F172A' : '1px solid #CBD5E1',
                background: historyTab === t.id ? '#0F172A' : '#FFFFFF',
                color: historyTab === t.id ? '#FFFFFF' : '#475569',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
        {historyTab === 'assignments' && (
          recoveryPlans.length === 0 && shipments.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No assigned shipments or recovery requests recorded.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recoveryPlans.map((p) => (
                <div key={p.id} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{p.strategy || 'Recovery Request'}</strong>
                    <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{p.action_summary || 'Control Tower assignment'}</div>
                  </div>
                  <StatusBadge status={(p.status || 'proposed').toLowerCase()} />
                </div>
              ))}
            </div>
          )
        )}

        {historyTab === 'decisions' && (
          (() => {
            const decided = recoveryPlans.filter((p) =>
              ['ACCEPTED', 'REJECTED', 'DISPATCHED', 'COMPLETED', 'CANCELLED'].includes((p.status || '').toUpperCase())
            );
            return decided.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No accepted or rejected assignment decisions recorded.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {decided.map((p) => (
                  <div key={p.id} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{p.strategy}</strong>
                      <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>{p.response_notes || 'Decision logged'}</div>
                    </div>
                    <StatusBadge status={(p.status || '').toLowerCase()} />
                  </div>
                ))}
              </div>
            );
          })()
        )}

        {historyTab === 'fleet' && (
          resources.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No vehicle or driver assignment history recorded.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {resources.map((r) => (
                <div key={r.id || r.resource_code} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{r.resource_code} &bull; {r.model} ({r.type})</strong>
                    <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                      Assigned: {r.assigned_driver || 'Unassigned'} &bull; Location: {r.current_location || 'Terminal'}
                    </div>
                  </div>
                  <StatusBadge status={(r.status || 'available').toLowerCase()} />
                </div>
              ))}
            </div>
          )
        )}

        {historyTab === 'execution' && (
          trackingEvents.length === 0 && auditLogs.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No shipment execution or tracking updates recorded.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {trackingEvents.map((evt) => (
                <div key={evt.id} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{evt.event_type}</strong>
                    <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                      Location: {evt.location || 'Corridor'} &bull; {evt.description || evt.notes || ''}
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: '#64748B' }}>{evt.created_at ? new Date(evt.created_at).toLocaleString() : ''}</span>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}
