import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
import SLACountdownTimer from '../components/common/SLACountdownTimer';
import {
  Flame,
  Phone,
  ShieldAlert,
  CheckCircle2,
  Sparkles,
  RefreshCw,
  AlertTriangle,
  Mail,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function InvestigationView({ onNavigate, currentView }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAnalyst = currentView === 'analyst_investigation' || (user?.role || '').toLowerCase().includes('analyst');

  const [exceptions, setExceptions] = useState([]);
  const [fleetResources, setFleetResources] = useState([]);
  const [selectedExceptionId, setSelectedExceptionId] = useState('');
  const [activeException, setActiveException] = useState(null);
  const [shipment, setShipment] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [carrierCallOpen, setCarrierCallOpen] = useState(false);
  const [escalated, setEscalated] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [loading, setLoading] = useState(true);

  // AI Forensic Diagnosis & Mitigation state
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosisResult, setDiagnosisResult] = useState(null);
  const [recoveryResult, setRecoveryResult] = useState(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailSending, setEmailSending] = useState(false);
  const [emailForm, setEmailForm] = useState({
    recipient_email: '',
    subject: '',
    root_cause: '',
    recommended_solution: '',
    additional_notes: '',
  });

  // Pagination for Forensic Telemetry Chronology
  const [telemetryPage, setTelemetryPage] = useState(1);
  const [telemetryPageSize, setTelemetryPageSize] = useState(5);

  // 1. Load active exceptions & fleet resources from PostgreSQL
  useEffect(() => {
    async function loadInitialData() {
      setLoading(true);
      try {
        const [excRes, resRes] = await Promise.allSettled([
          api.getExceptions({ page_size: 50 }),
          api.getResources(),
        ]);

        if (excRes.status === 'fulfilled' && excRes.value?.ok && excRes.value.data?.data) {
          const items = excRes.value.data.data.items || excRes.value.data.data || [];
          const list = Array.isArray(items) ? items : [];
          setExceptions(list);
          if (list.length > 0) {
            let preferredId = null;
            try {
              preferredId = sessionStorage.getItem('forensic_exception_id');
              if (preferredId) sessionStorage.removeItem('forensic_exception_id');
            } catch {}
            const matched = preferredId && list.find((e) => e.id === preferredId);
            const crit = matched || list.find((e) => (e.severity || '').toUpperCase() === 'CRITICAL') || list[0];
            setSelectedExceptionId(crit.id);
          }
        }

        if (resRes.status === 'fulfilled' && resRes.value?.ok && resRes.value.data?.data) {
          const rItems = Array.isArray(resRes.value.data.data) ? resRes.value.data.data : [];
          setFleetResources(rItems);
        }
      } catch (err) {
        console.warn('Failed to load exceptions for investigation:', err);
      } finally {
        setLoading(false);
      }
    }

    loadInitialData();
  }, []);

  // 2. Load shipment & telemetry timeline when selected exception changes
  useEffect(() => {
    if (!selectedExceptionId) return;
    const exc = exceptions.find((e) => e.id === selectedExceptionId);
    if (!exc) return;

    setActiveException(exc);
    setEscalated((exc.status || '').toUpperCase() === 'ESCALATED');
    setTelemetryPage(1);
    setDiagnosisResult(null);
    setRecoveryResult(null);

    async function loadShipmentDetails() {
      try {
        const detailRes = await api.getException(selectedExceptionId);
        if (detailRes?.ok && detailRes.data?.data) {
          setActiveException(detailRes.data.data);
        }
      } catch {}

      if (!exc.shipment_id) {
        setShipment(null);
        setTimeline([]);
        return;
      }
      try {
        const [shipRes, trkRes] = await Promise.allSettled([
          api.getShipment(exc.shipment_id),
          api.getTrackingTimeline(exc.shipment_id),
        ]);

        if (shipRes.status === 'fulfilled' && shipRes.value?.ok && shipRes.value.data?.data) {
          setShipment(shipRes.value.data.data);
        } else {
          setShipment(null);
        }

        if (trkRes.status === 'fulfilled' && trkRes.value?.ok && trkRes.value.data?.data) {
          const raw = trkRes.value.data.data;
          const events = Array.isArray(raw) ? raw : (Array.isArray(raw?.events) ? raw.events : []);
          setTimeline(events);
        } else {
          setTimeline([]);
        }
      } catch (e) {
        console.warn('Failed to load shipment details:', e);
        setTimeline([]);
      }
    }

    loadShipmentDetails();
  }, [selectedExceptionId, exceptions]);

  const handleEscalate = async () => {
    if (!activeException || escalating) return;
    setEscalating(true);
    try {
      const res = await api.escalateException(activeException.id, {
        reason: 'Forensic Investigation: Escalated to Executive Operations & SLA team',
        severity: 'CRITICAL',
      });
      if (res.ok) {
        setEscalated(true);
        setExceptions((prev) =>
          prev.map((item) => (item.id === activeException.id ? { ...item, status: 'ESCALATED', severity: 'CRITICAL' } : item))
        );
        setActiveException((prev) => (prev ? { ...prev, status: 'ESCALATED', severity: 'CRITICAL' } : prev));
        showToast('Incident escalated to Executive Operations & SLA team in database.', 'warning');
      } else {
        showToast(res.error || res.data?.error?.message || res.data?.detail || 'Failed to escalate incident.', 'error');
      }
    } catch {
      showToast('Error escalating incident.', 'error');
    } finally {
      setEscalating(false);
    }
  };

  const handleResolveHere = async () => {
    if (!activeException) return;
    const res = await api.resolveException(activeException.id, {
      resolution_notes: diagnosisResult?.root_cause
        ? `Resolved after forensic diagnosis: ${diagnosisResult.root_cause}`
        : 'Resolved via Forensic Investigation Workspace',
    });
    if (res.ok) {
      setExceptions((prev) =>
        prev.map((item) => (item.id === activeException.id ? { ...item, status: 'RESOLVED' } : item))
      );
      setActiveException((prev) => (prev ? { ...prev, status: 'RESOLVED' } : prev));
      showToast('Exception marked as RESOLVED in database.', 'success');
    } else {
      showToast(res.error || 'Failed to resolve exception.', 'error');
    }
  };

  const handleOpenEmailModal = () => {
    const defaultEmail = dispatchEmail && dispatchEmail !== 'Not recorded' ? dispatchEmail : '';
    setEmailForm({
      recipient_email: defaultEmail,
      subject: `[Control Tower Solution] ${trackingRef}: ${activeException?.title || 'Exception Action'}`,
      root_cause:
        diagnosisResult?.synthesized_cause ||
        diagnosisResult?.root_cause ||
        activeException?.description ||
        activeException?.title ||
        '',
      recommended_solution:
        recoveryResult?.recommended_strategy ||
        recoveryResult?.primary_recommendation ||
        recoveryResult?.rationale ||
        'Execute immediate cold-chain inspection and standby relief dispatch.',
      additional_notes: '',
    });
    setEmailModalOpen(true);
  };

  const handleSendSolutionEmail = async (e) => {
    e.preventDefault();
    if (!activeException || emailSending) return;
    setEmailSending(true);
    try {
      const res = await api.sendDiagnosisSolutionEmail(activeException.id, {
        recipient_email: emailForm.recipient_email.trim(),
        subject: emailForm.subject.trim() || undefined,
        root_cause: emailForm.root_cause.trim() || undefined,
        recommended_solution: emailForm.recommended_solution.trim(),
        additional_notes: emailForm.additional_notes.trim() || undefined,
      });
      if (res.ok) {
        showToast(res.data?.message || 'Solution emailed to carrier & logged in history!', 'success');
        setEmailModalOpen(false);
      } else {
        showToast(res.error || 'Failed to send solution email.', 'error');
      }
    } finally {
      setEmailSending(false);
    }
  };

  const handleRunDiagnosis = async () => {
    if (!activeException || diagnosing) return;
    setDiagnosing(true);
    try {
      const [diagRes, recRes] = await Promise.allSettled([
        api.analyzeRootCause(activeException.id),
        api.recommendRecovery(activeException.id),
      ]);
      const diagOk = diagRes.status === 'fulfilled' && diagRes.value?.ok && diagRes.value.data?.data;
      const recOk = recRes.status === 'fulfilled' && recRes.value?.ok && recRes.value.data?.data;

      if (diagOk) {
        setDiagnosisResult(diagRes.value.data.data);
      }
      if (recOk) {
        setRecoveryResult(recRes.value.data.data);
      }

      if (diagOk || recOk) {
        showToast('AI Forensic Diagnosis & Mitigation Playbook updated.', 'success');
      } else {
        const errMsg =
          (diagRes.status === 'fulfilled' && diagRes.value?.error) ||
          (recRes.status === 'fulfilled' && recRes.value?.error) ||
          'AI diagnosis service returned no data.';
        showToast(errMsg, 'error');
      }
    } catch {
      showToast('Could not run AI diagnosis.', 'error');
    } finally {
      setDiagnosing(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '40px 24px', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
        Loading Forensic Investigation workspace...
      </div>
    );
  }

  if (exceptions.length === 0) {
    return (
      <div style={{ padding: '40px 24px', display: 'flex', justifyContent: 'center' }}>
        <div style={{ maxWidth: 480, width: '100%', background: '#FFFFFF', padding: 28, borderRadius: 12, border: '1px solid #E2E8F0', textAlign: 'center' }}>
          <AlertTriangle size={28} color="#64748B" style={{ marginBottom: 10 }} />
          <h3 style={{ margin: '0 0 6px 0', fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
            No Active Exceptions for Forensic Triage
          </h3>
          <p style={{ margin: '0 0 18px 0', fontSize: 12.5, color: '#64748B', lineHeight: 1.5 }}>
            There are currently no exception incidents recorded in the database. Once an exception is reported or detected, it will appear here for deep forensic analysis.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => onNavigate(isAnalyst ? 'analyst_queue' : 'exceptions')}
              style={{ padding: '8px 16px', borderRadius: 8, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              View Exceptions Queue
            </button>
            <button
              type="button"
              onClick={() => onNavigate(isAnalyst ? 'analyst_shipments' : 'shipments')}
              style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              View Shipments
            </button>
          </div>
        </div>
      </div>
    );
  }

  const trackingRef = shipment?.tracking_number || activeException?.shipment_ref || 'N/A';
  const cargoType = shipment?.cargo_items?.[0]?.description || shipment?.raw_metadata?.cargo_description || shipment?.raw_metadata?.cargo_type || 'Standard Freight';
  const carrierName = shipment?.carrier_name || 'Unassigned';
  const carrierCode = shipment?.carrier_code || 'N/A';

  // Match real Carrier, Vehicle & Driver from PostgreSQL fleet_resources
  const carrierCodeLower = (shipment?.carrier_code || '').trim().toLowerCase();
  const carrierNameLower = (shipment?.carrier_name || '').trim().toLowerCase();
  const matchedFleet = fleetResources.filter((r) => {
    const rCid = (r.carrier_id || '').trim().toLowerCase();
    const rCname = (r.carrier_name || '').trim().toLowerCase();
    return (carrierCodeLower && rCid === carrierCodeLower) || (carrierNameLower && rCname === carrierNameLower);
  });
  const carrierRecord = matchedFleet.find((r) => r.type === 'Carrier');
  const vehicleRecord = matchedFleet.find((r) => r.type === 'Vehicle');
  const driverRecord = matchedFleet.find((r) => r.type === 'Driver');

  // Parse "Name | Phone" stored in Carrier's assigned_driver
  const dispatchParts = (carrierRecord?.assigned_driver || '').split('|').map((s) => s.trim()).filter(Boolean);
  const dispatchContactName = dispatchParts[0] || 'Carrier Dispatch Desk';
  const dispatchPhone = dispatchParts[1] || dispatchParts[0] || 'Not recorded';
  const dispatchEmail = carrierRecord?.plate_number || 'Not recorded';

  // Format telemetry rows from real timeline (supports webhook raw_payload & direct tracking fields)
  const telemetryPoints = timeline.map((t, idx) => {
    const ts = t.event_timestamp || t.timestamp || t.created_at;
    const raw = t.raw_payload || t.raw_metadata || {};
    const tempRaw = raw.temperature ?? raw.temp_c ?? raw.temperature_celsius;
    const tempNum = tempRaw !== undefined && tempRaw !== null && !Number.isNaN(Number(tempRaw)) ? Number(tempRaw) : null;
    const speedKmh = raw.speed_kmh ?? raw.speed;
    const speedLabel = speedKmh !== undefined && speedKmh !== null
      ? `${speedKmh} km/h`
      : (t.speed_mph ? `${t.speed_mph} mph` : 'N/A');
    const eventCode = t.event_code || t.status || t.event_type || 'GPS_PING';
    return {
      time: ts ? new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : `Ping ${idx + 1}`,
      tempNum,
      temp: tempNum !== null ? `${tempNum}°C` : 'N/A',
      speed: speedLabel,
      status: eventCode,
      notes: t.notes || '',
      location: t.location_name || t.location_description || (t.latitude ? `${Number(t.latitude).toFixed(4)}, ${Number(t.longitude).toFixed(4)}` : 'En Route'),
    };
  });

  const paginatedTelemetry = telemetryPoints.slice(
    (telemetryPage - 1) * telemetryPageSize,
    telemetryPage * telemetryPageSize
  );

  const chartPoints = telemetryPoints.slice(-6);

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Top Banner */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 12,
          border: '1px solid #E2E8F0',
          padding: '16px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            borderBottom: '1px solid #F1F5F9',
            paddingBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 18, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.3px' }}>
              Forensic Investigation:
            </span>
            <span
              style={{
                fontFamily: 'monospace',
                fontSize: 15,
                fontWeight: 800,
                color: '#0F172A',
                background: '#EEF2FF',
                padding: '2px 8px',
                borderRadius: 6,
                border: '1px solid #C7D2FE',
              }}
            >
              {trackingRef}
            </span>
            <StatusBadge status={(activeException?.severity || 'high').toLowerCase()} />
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: '#475569',
                background: '#F1F5F9',
                padding: '3px 10px',
                borderRadius: 6,
                border: '1px solid #E2E8F0',
              }}
            >
              Consignment: <strong>{cargoType}</strong>
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11.5, color: '#64748B' }}>Incident ID:</span>
            <span style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700, color: '#0F172A', background: '#F8FAFC', padding: '2px 6px', borderRadius: 4, border: '1px solid #E2E8F0' }}>
              {activeException?.id ? `${activeException.id.substring(0, 13)}...` : 'N/A'}
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 14,
          }}
        >
          <p style={{ margin: 0, fontSize: 12.5, color: '#475569', maxWidth: 640, lineHeight: 1.45 }}>
            {activeException?.description || activeException?.title || 'Exception incident recorded for forensic investigation.'}
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11.5, fontWeight: 600, color: '#64748B' }}>Target Incident:</span>
              <select
                value={selectedExceptionId}
                onChange={(e) => setSelectedExceptionId(e.target.value)}
                style={{
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#0F172A',
                  background: '#F8FAFC',
                  cursor: 'pointer',
                  maxWidth: 260,
                  outline: 'none',
                }}
              >
                {exceptions.map((e) => (
                  <option key={e.id} value={e.id}>
                    {(e.severity || 'ALERT').toUpperCase()}: {e.title || e.exception_type} ({(e.id || '').substring(0, 6)})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setCarrierCallOpen(true)}
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#334155',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Phone size={13} color="#0F172A" />
              <span>Call Carrier Dispatch</span>
            </button>

            <button
              type="button"
              onClick={handleEscalate}
              disabled={escalated || escalating}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                background: escalated ? '#94A3B8' : '#EA341F',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: escalated || escalating ? 'default' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <ShieldAlert size={14} />
              <span>{escalated ? '✓ Escalated' : escalating ? 'Escalating...' : 'Executive Escalation'}</span>
            </button>

            <button
              type="button"
              onClick={handleResolveHere}
              disabled={['RESOLVED', 'CLOSED'].includes((activeException?.status || '').toUpperCase())}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                background: ['RESOLVED', 'CLOSED'].includes((activeException?.status || '').toUpperCase()) ? '#94A3B8' : '#166534',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: ['RESOLVED', 'CLOSED'].includes((activeException?.status || '').toUpperCase()) ? 'default' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <CheckCircle2 size={14} />
              <span>{(activeException?.status || '').toUpperCase() === 'RESOLVED' ? '✓ Resolved' : (activeException?.status || '').toUpperCase() === 'CLOSED' ? '✓ Closed' : 'Mark Resolved'}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate(isAnalyst ? 'analyst_war_room' : 'war_room')}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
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
              <Flame size={14} />
              <span>Open War Room</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.8fr) minmax(320px, 1.2fr)',
          gap: 20,
          alignItems: 'start',
        }}
      >
        {/* Left Column: Telemetry Curve & Chronology Table */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title-wrap">
                <span className="panel-title">Telemetry &amp; Corridor Event Progression</span>
              </div>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#0F172A', background: '#F1F5F9', padding: '2px 8px', borderRadius: 9999 }}>
                {timeline.length} Live Events
              </span>
            </div>

            {chartPoints.length === 0 ? (
              <div style={{ background: '#F8FAFC', borderRadius: 10, padding: '28px 20px', textAlign: 'center', color: '#64748B', fontSize: 12.5, border: '1px dashed #CBD5E1' }}>
                No IoT telemetry pings or tracking events recorded yet for <strong>{trackingRef}</strong>.
              </div>
            ) : (
              <div style={{ background: '#0F172A', borderRadius: 10, padding: '18px 20px', color: '#FFF', position: 'relative', overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94A3B8', marginBottom: 12 }}>
                  <span>Earliest: {chartPoints[0]?.time}</span>
                  <span>Incident Status: <strong style={{ color: '#FBBF24' }}>{activeException?.status || 'OPEN'}</strong></span>
                  <span>Latest: {chartPoints[chartPoints.length - 1]?.time}</span>
                </div>
                <div style={{ position: 'relative', height: 140, display: 'flex', alignItems: 'flex-end', gap: 14, borderBottom: '1px solid #334155', paddingBottom: 4 }}>
                  {chartPoints.map((pt, idx) => {
                    const hasTemp = pt.tempNum !== null;
                    const isAlert = (pt.status || '').toUpperCase().includes('BREACH') || (pt.status || '').toUpperCase().includes('DELAY') || (pt.status || '').toUpperCase().includes('EXCEPTION') || (hasTemp && pt.tempNum > -18.0);
                    const color = isAlert ? '#EF4444' : '#10B981';
                    const heightPct = hasTemp ? `${Math.min(95, Math.max(25, Math.abs(pt.tempNum) * 3))}%` : '45%';
                    return (
                      <div key={idx} style={{ flex: 1, maxWidth: chartPoints.length === 1 ? 140 : 'none', margin: chartPoints.length === 1 ? '0 auto' : 0, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color, marginBottom: 4 }}>
                          {hasTemp ? `${pt.temp} (${pt.status})` : pt.status}
                        </span>
                        <div style={{ width: '100%', height: heightPct, background: `linear-gradient(to top, ${color}40, ${color})`, borderRadius: '4px 4px 0 0' }} />
                        <span style={{ fontSize: 9.5, color: '#94A3B8', marginTop: 4 }}>{pt.time}</span>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, fontSize: 11, color: '#CBD5E1', flexWrap: 'wrap', gap: 8 }}>
                  <span>Shipment Status: <strong style={{ color: '#FFFFFF' }}>{shipment?.status || 'N/A'}</strong></span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    SLA Deadline: <strong style={{ color: '#FCA5A5' }}>{activeException?.sla_breach_at ? new Date(activeException.sla_breach_at).toLocaleString() : 'N/A'}</strong>
                    {activeException && (
                      <SLACountdownTimer
                        inline
                        deadline={activeException.sla_breach_at}
                        createdAt={activeException.created_at}
                        severity={activeException.severity}
                        status={activeException.status}
                        isBreached={activeException.is_sla_breached}
                        resolvedAt={activeException.resolved_at}
                      />
                    )}
                  </span>
                  <span>Latest Location: <strong style={{ color: '#60A5FA' }}>{chartPoints[chartPoints.length - 1]?.location}</strong></span>
                </div>
              </div>
            )}
          </div>

          {/* Chronology Table */}
          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">
                Forensic Telemetry Chronology ({telemetryPoints.length} Pings Recorded)
              </span>
            </div>
            {telemetryPoints.length === 0 ? (
              <div style={{ padding: '24px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                No telemetry chronology events recorded in PostgreSQL for this shipment.
              </div>
            ) : (
              <>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', textAlign: 'left', background: '#F8FAFC' }}>
                        <th style={{ padding: '8px 10px' }}>Timestamp</th>
                        <th style={{ padding: '8px 10px' }}>Location</th>
                        <th style={{ padding: '8px 10px' }}>Core Temp</th>
                        <th style={{ padding: '8px 10px' }}>Speed</th>
                        <th style={{ padding: '8px 10px' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedTelemetry.map((row, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '8px 10px', fontWeight: 600, color: '#0F172A' }}>{row.time}</td>
                          <td style={{ padding: '8px 10px', color: '#475569' }}>{row.location}</td>
                          <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0F172A' }}>{row.temp}</td>
                          <td style={{ padding: '8px 10px', color: '#334155' }}>{row.speed}</td>
                          <td style={{ padding: '8px 10px' }}>
                            <StatusBadge status={row.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <Pagination
                  currentPage={telemetryPage}
                  totalItems={telemetryPoints.length}
                  pageSize={telemetryPageSize}
                  pageSizeOptions={[5, 10, 20]}
                  onPageChange={setTelemetryPage}
                  onPageSizeChange={setTelemetryPageSize}
                />
              </>
            )}
          </div>
          {/* Audit Trail Panel */}
          {Array.isArray(activeException?.audit_logs) && activeException.audit_logs.length > 0 && (
            <div className="panel">
              <div className="panel-header">
                <span className="panel-title">Incident Forensic Audit Trail ({activeException.audit_logs.length})</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {activeException.audit_logs.map((log, idx) => (
                  <div key={log.id || idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, padding: '8px 10px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div>
                      <strong style={{ color: '#0F172A' }}>{log.action}</strong>
                      {log.comment && <span style={{ color: '#475569', marginLeft: 8 }}>{log.comment}</span>}
                    </div>
                    <span style={{ color: '#64748B', fontSize: 11 }}>
                      {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Real Carrier Details & AI Mitigation Playbook */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">Assigned Carrier &amp; Vehicle</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#64748B' }}>Carrier Organization</span>
                <strong style={{ color: '#0F172A' }}>{carrierName} ({carrierCode})</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#64748B' }}>Assigned Corridor</span>
                <strong style={{ color: '#0F172A' }}>{shipment?.origin_city || 'Origin'} &rarr; {shipment?.destination_city || 'Destination'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#64748B' }}>Assigned Vehicle</span>
                <strong style={{ color: '#0F172A' }}>
                  {vehicleRecord ? `${vehicleRecord.model} (${vehicleRecord.resource_code})` : 'Not assigned'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#64748B' }}>Assigned Driver</span>
                <strong style={{ color: '#0F172A' }}>
                  {driverRecord ? `${driverRecord.model} (${driverRecord.resource_code})` : 'Not assigned'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#64748B' }}>Carrier Dispatch Contact</span>
                <strong style={{ color: '#0F172A' }}>{dispatchPhone}</strong>
              </div>
            </div>
          </div>

          <div className="panel" style={{ background: '#EEF2FF', border: '1px solid #C7D2FE' }}>
            <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="panel-title" style={{ color: '#1E1B4B' }}>
                AI Forensic Diagnosis &amp; Playbook
              </span>
              <button
                type="button"
                onClick={handleRunDiagnosis}
                disabled={diagnosing}
                style={{
                  padding: '4px 10px',
                  borderRadius: 9999,
                  border: '1px solid #A5B4FC',
                  background: '#FFFFFF',
                  color: '#1E1B4B',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: diagnosing ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                {diagnosing ? <RefreshCw size={12} className="spin" /> : <Sparkles size={12} />}
                <span>{diagnosing ? 'Analyzing...' : 'Run AI Diagnosis'}</span>
              </button>
            </div>

            {diagnosisResult || recoveryResult ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12, color: '#1E1B4B' }}>
                {(diagnosisResult?.synthesized_cause || diagnosisResult?.root_cause || diagnosisResult?.category) && (
                  <div>
                    <strong>Root Cause:</strong> {diagnosisResult.synthesized_cause || diagnosisResult.root_cause || diagnosisResult.category}
                  </div>
                )}
                {(diagnosisResult?.summary || diagnosisResult?.analysis) && (
                  <div style={{ color: '#3730A3', lineHeight: 1.45 }}>{diagnosisResult.summary || diagnosisResult.analysis}</div>
                )}
                {(recoveryResult?.recommended_strategy || recoveryResult?.primary_recommendation || recoveryResult?.playbook_name) && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                    <CheckCircle2 size={14} color="#10B981" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span><strong>Recommended Action:</strong> {recoveryResult.recommended_strategy || recoveryResult.primary_recommendation || recoveryResult.playbook_name}</span>
                  </div>
                )}
                {(Array.isArray(recoveryResult?.action_steps) ? recoveryResult.action_steps : Array.isArray(recoveryResult?.steps) ? recoveryResult.steps : []).slice(0, 4).map((step, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                    <CheckCircle2 size={13} color="#10B981" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{typeof step === 'string' ? step : (step?.description || step?.action || JSON.stringify(step))}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ margin: '0 0 12px 0', fontSize: 12, color: '#3730A3', lineHeight: 1.45 }}>
                Type: <strong>{activeException?.exception_type || 'Exception'}</strong> &bull; Status: <strong>{activeException?.status || 'OPEN'}</strong>. Click <strong>Run AI Diagnosis</strong> to generate root-cause analysis and a live recovery playbook.
              </p>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                onClick={handleOpenEmailModal}
                style={{
                  width: '100%',
                  padding: '8px',
                  borderRadius: 6,
                  background: '#FFFFFF',
                  color: '#1E1B4B',
                  border: '1px solid #A5B4FC',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Mail size={14} />
                <span>Send Solution to Carrier (Email)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  try {
                    sessionStorage.setItem(
                      'pending_recovery_tender',
                      JSON.stringify({
                        exception_id: activeException?.id || '',
                        plan_type: recoveryResult?.recommended_strategy || 'VEHICLE_REPLACEMENT',
                        carrier_code: shipment?.carrier_code || '',
                        carrier_name: shipment?.carrier_name || '',
                        estimated_cost: recoveryResult?.estimated_cost_usd ?? 1500,
                        estimated_recovery_hours: recoveryResult?.estimated_turnaround_hours ?? 2.0,
                        instructions:
                          recoveryResult?.rationale ||
                          diagnosisResult?.synthesized_cause ||
                          activeException?.description ||
                          activeException?.title ||
                          '',
                      })
                    );
                  } catch {}
                  onNavigate(isAnalyst ? 'analyst_recoveries' : 'recovery');
                }}
                style={{
                  width: '100%',
                  padding: '8px',
                  borderRadius: 6,
                  background: '#0F172A',
                  color: '#FFF',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Issue Emergency Recovery Tender &rarr;
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Carrier Hotline Modal */}
      <Modal
        isOpen={carrierCallOpen}
        onClose={() => setCarrierCallOpen(false)}
        title="Carrier Emergency Dispatch Contact"
        maxWidth={420}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 12.5, color: '#64748B', margin: 0 }}>
            Live dispatch contact details from the Carrier Registry:
          </p>
          <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div>Carrier: <strong>{carrierName} ({carrierCode})</strong></div>
            <div>Dispatcher: <strong>{dispatchContactName}</strong></div>
            <div>Phone: <strong>{dispatchPhone}</strong></div>
            <div>Email: <strong>{dispatchEmail}</strong></div>
          </div>
          <button
            type="button"
            onClick={() => setCarrierCallOpen(false)}
            style={{
              width: '100%',
              padding: '10px',
              borderRadius: 8,
              background: '#0F172A',
              color: '#FFF',
              border: 'none',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Close Dispatch Window
          </button>
        </div>
      </Modal>

      {/* Email Diagnosis Solution to Carrier Modal */}
      <Modal
        isOpen={emailModalOpen}
        onClose={() => setEmailModalOpen(false)}
        title="Send AI Diagnosis Solution to Carrier (Email)"
        maxWidth={540}
      >
        <form onSubmit={handleSendSolutionEmail} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Carrier Email *</label>
            <input type="email" required placeholder="dispatch@carrier.com" value={emailForm.recipient_email} onChange={(e) => setEmailForm({ ...emailForm, recipient_email: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Email Subject</label>
            <input value={emailForm.subject} onChange={(e) => setEmailForm({ ...emailForm, subject: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Diagnosed Root Cause</label>
            <textarea rows={2} value={emailForm.root_cause} onChange={(e) => setEmailForm({ ...emailForm, root_cause: e.target.value })} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Recommended Solution *</label>
            <textarea required rows={3} value={emailForm.recommended_solution} onChange={(e) => setEmailForm({ ...emailForm, recommended_solution: e.target.value })} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Additional Notes (optional)</label>
            <input value={emailForm.additional_notes} onChange={(e) => setEmailForm({ ...emailForm, additional_notes: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
            <button type="button" onClick={() => setEmailModalOpen(false)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}>Cancel</button>
            <button type="submit" disabled={emailSending} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              {emailSending ? 'Sending...' : 'Send Email to Carrier'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
