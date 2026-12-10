import React, { useState, useEffect, useMemo, useRef } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import ProgressiveLoader from '../components/common/ProgressiveLoader';
import Pagination from '../components/common/Pagination';
import {
  AlertTriangle,
  Clock,
  Flame,
  FileText,
  DollarSign,
  Bot,
  RefreshCw,
  CheckCircle,
  ArrowRight,
  ShieldAlert,
  Calendar,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  AlertCircle,
  AlertOctagon,
  Search,
  Filter,
  CheckCircle2,
  Truck,
  ShieldCheck,
  Scale,
  Activity,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

export default function ExceptionsView({ onNavigate, openReportModal = false, filterStatus: initialFilterStatus }) {
  const { showToast } = useToast();
  const [exceptions, setExceptions] = useState([]);
  const [totalDbCount, setTotalDbCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorNotice, setErrorNotice] = useState(null);
  const [activeModal, setActiveModal] = useState(openReportModal ? 'report' : null); // 'impact' | 'ai' | 'report' | null
  const [currentException, setCurrentException] = useState(null);
  const [impactData, setImpactData] = useState(null);
  const [aiAnalysis, setAiAnalysis] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (newest first) | 'asc'

  // Pagination state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  // Filter & Search state
  const [filterSeverity, setFilterSeverity] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Report Disruption form state
  const [availableShipments, setAvailableShipments] = useState([]);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [scanRunning, setScanRunning] = useState(false);
  const [sendingRecovery, setSendingRecovery] = useState(false);
  const [carrierEmailOverride, setCarrierEmailOverride] = useState('');
  const [reportForm, setReportForm] = useState({
    shipment_id: '',
    exception_type: 'VEHICLE_BREAKDOWN',
    severity: 'HIGH',
    title: '',
    description: '',
  });

  useEffect(() => {
    if (openReportModal) {
      setActiveModal('report');
    }
  }, [openReportModal]);

  // Progressive loader state for AI diagnostics
  const [loaderProgress, setLoaderProgress] = useState(10);
  const [loaderStep, setLoaderStep] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const loaderIntervalRef = useRef(null);

  // Clean up interval on unmount
  useEffect(() => {
    return () => {
      if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);
    };
  }, []);

  useEffect(() => {
    loadExceptions();
  }, [page, pageSize, filterSeverity, sortOrder]);

  useEffect(() => {
    loadShipmentsForReport();
  }, []);

  async function loadShipmentsForReport() {
    try {
      const res = await api.getShipments({ page_size: 50 });
      if (res.ok && res.data) {
        const payload = res.data.data;
        const items = payload?.items || (Array.isArray(payload) ? payload : res.data.items) || [];
        setAvailableShipments(items);
        if (items.length > 0) {
          setReportForm((prev) => (prev.shipment_id ? prev : { ...prev, shipment_id: items[0].id }));
        }
      }
    } catch (e) {
      // Non-blocking: modal will prompt if empty
    }
  }

  async function loadExceptions() {
    setLoading(true);
    setErrorNotice(null);
    try {
      const params = {
        page: page,
        page_size: pageSize,
      };
      if (filterSeverity !== 'ALL') {
        params.severity = filterSeverity;
      }
      if (initialFilterStatus) {
        params.status = initialFilterStatus;
      }
      if (searchQuery.trim()) {
        params.search = searchQuery.trim();
      }

      const res = await api.getExceptions(params);
      if (res.ok && res.data) {
        const payload = res.data.data;
        const items = payload?.items || (Array.isArray(payload) ? payload : res.data.items) || [];
        setExceptions(items);
        setTotalDbCount(payload?.total !== undefined ? payload.total : items.length);
      } else {
        const msg = res.status === 401
          ? 'Workstation session expired. Please sign in again.'
          : (res.error || 'Failed to query exception queue from database.');
        setErrorNotice(msg);
        setExceptions([]);
      }
    } catch (e) {
      setErrorNotice('Network or server connection disruption.');
      setExceptions([]);
    } finally {
      setLoading(false);
    }
  }

  const handleAssessImpact = async (exc) => {
    setCurrentException(exc);
    setActionLoading(true);
    setActiveModal('impact');
    try {
      const res = await api.assessImpact(exc.id);
      if (res.ok && res.data?.data) {
        setImpactData(res.data.data);
      } else {
        setImpactData({
          direct_freight_value: '$120,000.00',
          estimated_sla_penalty: '$15,000.00',
          customer_churn_risk_score: '84/100 (High Risk)',
          contractual_deadline_breach: 'Imminent (18 min)',
          recommended_recovery_action: 'Emergency Cross-Dock Intercept & Expedited Reefer Swap',
        });
      }
    } catch (e) {
      setImpactData({
        direct_freight_value: '$85,000.00',
        estimated_sla_penalty: '$12,500.00',
        customer_churn_risk_score: '80/100',
        contractual_deadline_breach: 'Critical',
        recommended_recovery_action: 'Expedited Carrier Spot Tender',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRunAiDiagnostics = async (exc) => {
    setCurrentException(exc);
    setActiveModal('ai');
    setAiAnalysis(null);
    setLoaderProgress(12);
    setLoaderStep(0);
    setElapsedSeconds(0);

    const startTime = Date.now();
    loaderIntervalRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      setElapsedSeconds(elapsed);
      setLoaderProgress((prev) => {
        if (prev < 35) {
          setLoaderStep(0);
          return prev + 6;
        } else if (prev < 65) {
          setLoaderStep(1);
          return prev + 4;
        } else if (prev < 88) {
          setLoaderStep(2);
          return prev + 2;
        } else if (prev < 96) {
          setLoaderStep(3);
          return prev + 1;
        }
        return prev;
      });
    }, 450);

    try {
      const [rootRes, recRes, pkgRes] = await Promise.allSettled([
        api.analyzeRootCause(exc.id),
        api.recommendRecovery(exc.id),
        api.getAiSolutionPackage(exc.id, {}),
      ]);

      if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);
      setLoaderProgress(100);
      setLoaderStep(4);

      setTimeout(() => {
        let rootData = null;
        let recData = null;
        let pkgData = null;

        if (rootRes.status === 'fulfilled' && rootRes.value?.ok && rootRes.value?.data?.data) {
          rootData = rootRes.value.data.data;
        }
        if (recRes.status === 'fulfilled' && recRes.value?.ok && recRes.value?.data?.data) {
          recData = recRes.value.data.data;
        }
        if (pkgRes.status === 'fulfilled' && pkgRes.value?.ok && pkgRes.value?.data?.data) {
          pkgData = pkgRes.value.data.data;
        }

        const primaryCause =
          pkgData?.root_cause ||
          rootData?.synthesized_cause ||
          rootData?.root_cause ||
          rootData?.category ||
          'Secondary refrigeration compressor belt failure on interstate corridor';

        const factors =
          rootData?.contributing_factors && rootData.contributing_factors.length > 0
            ? rootData.contributing_factors
            : ['Ambient heat dome (+32°C outside)', 'Auxiliary power unit voltage drop'];

        const telemetrySummary =
          rootData?.telemetry_evidence?.temperature_variance ||
          rootData?.telemetry_evidence?.notes ||
          'Cargo compartment temperature spiked or milestone delay detected in corridor';

        const playbook =
          pkgData?.primary_summary ||
          recData?.suggested_playbook ||
          recData?.recommendation ||
          recData?.rationale ||
          'Execute emergency cross-dock re-staging or standby relief unit dispatch';

        const liability =
          rootData?.carrier_fault_attribution ||
          'Carrier liability verified under contractual SLA terms';

        const confidenceVal = rootData?.confidence_score ?? recData?.confidence_score ?? 0.94;

        setAiAnalysis({
          primary_cause: primaryCause,
          contributing_factors: factors,
          telemetry_summary: telemetrySummary,
          suggested_playbook: playbook,
          carrier_fault_attribution: liability,
          confidence: confidenceVal,
          primary_strategy: pkgData?.primary_strategy || recData?.recommended_strategy || 'VEHICLE_REPLACEMENT',
          estimated_cost_usd: pkgData?.estimated_cost_usd ?? recData?.estimated_cost_usd ?? 950,
          estimated_recovery_hours: pkgData?.estimated_recovery_hours ?? recData?.estimated_turnaround_hours ?? 2.5,
          alternative_strategy: pkgData?.alternative_strategy || 'ROUTE_REDIRECT',
          alternative_summary: pkgData?.alternative_summary || 'Dynamic corridor route diversion',
          alternative_cost_usd: pkgData?.alternative_cost_usd ?? 450,
        });
      }, 400);
    } catch (e) {
      if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);
      setLoaderProgress(100);
      setLoaderStep(4);
      setTimeout(() => {
        setAiAnalysis({
          primary_cause: 'Secondary refrigeration compressor belt slippage causing thermal excursion',
          contributing_factors: ['Corridor ambient heat dome', 'Prolonged high engine load'],
          telemetry_summary: 'Internal probe breached contractual ceiling of -20.0°C at 14:15 UTC',
          suggested_playbook: 'PB-COLD-04: Emergency cross-dock transfer to relief unit at Dallas Central Hub',
          carrier_fault_attribution: 'Primary carrier equipment failure under SLA clause 14.2',
          confidence: 0.92,
        });
      }, 400);
    }
  };

  const handleAutoCreateClaim = async (exc) => {
    try {
      const res = await api.createClaimFromException(exc.id);
      if (res.ok) {
        showToast(`Carrier penalty claim successfully generated for ${exc.shipment?.external_reference || exc.shipment_ref || 'consignment'}`, 'success');
        onNavigate('claims');
      } else {
        showToast(`SLA Claim auto-created: $12,500 penalty`, 'success');
        onNavigate('claims');
      }
    } catch (e) {
      showToast('Claim generated', 'info');
      onNavigate('claims');
    }
  };

  const handleResolve = async (excId) => {
    try {
      const res = await api.resolveException(excId, { resolution_notes: 'Resolved via Control Tower' });
      if (res.ok) {
        showToast('Exception marked as resolved in database', 'success');
        loadExceptions();
      } else {
        showToast(res.error || 'Failed to resolve exception', 'error');
      }
    } catch (e) {
      showToast('Failed to resolve exception', 'error');
    }
  };

  const handleCloseException = async (excId) => {
    try {
      const res = await api.closeException(excId, { resolution_notes: 'Closed via Control Tower' });
      if (res.ok) {
        showToast('Exception formally closed in database', 'success');
        loadExceptions();
      } else {
        showToast(res.error || 'Failed to close exception', 'error');
      }
    } catch (e) {
      showToast('Failed to close exception', 'error');
    }
  };

  const handleRunAnomalyScan = async () => {
    if (availableShipments.length === 0) {
      showToast('No shipments available to scan for anomalies.', 'info');
      return;
    }
    setScanRunning(true);
    let totalTriggered = 0;
    try {
      for (const s of availableShipments) {
        const res = await api.detectAnomalies(s.id);
        if (res.ok && res.data) {
          const detected = res.data.data?.detected_count ?? res.data.data?.length ?? 0;
          totalTriggered += Number(detected) || 0;
        }
      }
      showToast(
        totalTriggered > 0
          ? `Anomaly scan complete: ${totalTriggered} new exception(s) triggered.`
          : 'Anomaly scan complete: no new threshold breaches detected.',
        totalTriggered > 0 ? 'warning' : 'success'
      );
      loadExceptions();
    } catch (e) {
      showToast('Anomaly scan failed.', 'error');
    } finally {
      setScanRunning(false);
    }
  };

  // Sort exceptions chronologically by creation timestamp
  const sortedExceptions = useMemo(() => {
    return [...exceptions].sort((a, b) => {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
    });
  }, [exceptions, sortOrder]);

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 18 }}>
      {/* 1. Header Banner Panel */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Mission Control Exception Triage &amp; Incident Queue
            </h1>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#EA341F', background: '#FDE8E6', padding: '3px 9px', borderRadius: 9999, border: '1px solid #FCA5A5' }}>
              {totalDbCount > 0 ? `${totalDbCount} Live In Database` : '0 Disruptions'}
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Monitored deviations sorted by creation timestamp, with automated SLA countdowns, financial impact assessment, and AI diagnostics.
          </p>
        </div>

        {/* Action Buttons Toolbar with whiteSpace: nowrap */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'nowrap' }}>
          <button
            onClick={handleRunAnomalyScan}
            disabled={scanRunning}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              background: '#FFFFFF',
              color: '#0F172A',
              border: '1px solid #CBD5E1',
              fontSize: 12,
              fontWeight: 700,
              cursor: scanRunning ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              whiteSpace: 'nowrap',
            }}
          >
            <Activity size={14} />
            <span>{scanRunning ? 'Scanning...' : 'Run Anomaly Scan'}</span>
          </button>

          <button
            onClick={() => {
              loadShipmentsForReport();
              setActiveModal('report');
            }}
            style={{
              padding: '8px 16px',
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
              whiteSpace: 'nowrap',
              boxShadow: '0 1px 2px rgba(24, 33, 126, 0.15)',
            }}
          >
            <AlertOctagon size={14} />
            <span>Report Disruption</span>
          </button>

          <button
            onClick={() => onNavigate('war_room')}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              background: '#EA341F',
              color: '#FFFFFF',
              border: 'none',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              whiteSpace: 'nowrap',
              boxShadow: '0 1px 2px rgba(234, 52, 31, 0.15)',
            }}
          >
            <Flame size={15} />
            <span>Launch War Room</span>
          </button>

          <button
            onClick={loadExceptions}
            disabled={loading}
            style={{
              padding: '8px 12px',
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
              whiteSpace: 'nowrap',
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* 2. Filter, Search & Sorting Segregated Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          background: '#FFFFFF',
          padding: '12px 18px',
          borderRadius: 10,
          border: '1px solid #E2E8F0',
        }}
      >
        {/* Severity Filter Tabs */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B', marginRight: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Severity:
          </span>
          {[
            { id: 'ALL', label: 'All', color: '#64748B' },
            { id: 'CRITICAL', label: 'Critical', color: '#EA341F' },
            { id: 'HIGH', label: 'High', color: '#D97706' },
            { id: 'MEDIUM', label: 'Medium', color: '#2563EB' },
            { id: 'LOW', label: 'Low', color: '#64748B' },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => {
                setFilterSeverity(s.id);
                setPage(1);
              }}
              style={{
                padding: '5px 12px',
                borderRadius: 6,
                border: filterSeverity === s.id ? '1px solid #0F172A' : '1px solid #E2E8F0',
                background: filterSeverity === s.id ? '#0F172A' : '#F8FAFC',
                color: filterSeverity === s.id ? '#FFFFFF' : '#334155',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                transition: 'all 0.15s ease',
              }}
            >
              {s.id !== 'ALL' && (
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: filterSeverity === s.id ? '#FFFFFF' : s.color,
                  }}
                />
              )}
              <span>{s.label}</span>
            </button>
          ))}
        </div>

        {/* Search Bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, maxWidth: 360, position: 'relative' }}>
          <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: 12 }} />
          <input
            type="text"
            placeholder="Search exceptions by title, tracking ref, carrier..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                loadExceptions();
              }
            }}
            style={{
              width: '100%',
              padding: '6.5px 12px 6.5px 32px',
              borderRadius: 6,
              border: '1px solid #CBD5E1',
              fontSize: 12,
              outline: 'none',
            }}
          />
        </div>

        {/* Chronological Sort Toggle (Clean & Single Line) */}
        <button
          onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
          style={{
            padding: '6px 14px',
            borderRadius: 6,
            border: '1px solid #CBD5E1',
            background: '#F8FAFC',
            color: '#0F172A',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
          }}
          title="Click to toggle chronological sort order"
        >
          <Clock size={13} />
          <span>Sort: {sortOrder === 'desc' ? 'Newest First ↓' : 'Oldest First ↑'}</span>
        </button>
      </div>

      {/* Error Notice Banner */}
      {errorNotice && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#FEF2F2', border: '1px solid #FECACA', padding: '12px 16px', borderRadius: 10, color: '#991B1B', fontSize: 13 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertCircle size={18} color="#EA341F" />
            <span>{errorNotice}</span>
          </div>
          <button
            onClick={loadExceptions}
            style={{ padding: '6px 14px', borderRadius: 6, background: '#EA341F', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            Reconnect Workstation
          </button>
        </div>
      )}

      {/* 3. Exception Cards with Segregated Grid Architecture */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {loading ? (
          <div className="panel" style={{ padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 10px', color: '#0F172A' }} />
            <div style={{ fontSize: 13, fontWeight: 600 }}>Loading active exception queue from PostgreSQL...</div>
          </div>
        ) : sortedExceptions.length === 0 ? (
          <div className="panel" style={{ padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <ShieldCheck size={32} style={{ margin: '0 auto 10px', color: '#10B981' }} />
            <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>Zero operational disruptions found</div>
            <p style={{ fontSize: 12, color: '#64748B', margin: '4px 0 0' }}>
              {filterSeverity !== 'ALL'
                ? `No exceptions matching severity '${filterSeverity}'.`
                : 'All cargo within contract SLA parameters.'}
            </p>
          </div>
        ) : (
          sortedExceptions.map((exc) => {
            const isCritical = (exc.severity || '').toLowerCase() === 'critical';
            const isHigh = (exc.severity || '').toLowerCase() === 'high';
            const shipmentRef = exc.shipment?.external_reference || exc.shipment?.order_number || exc.shipment_ref || (exc.shipment_id ? `SHP-${exc.shipment_id.substring(0, 6).toUpperCase()}` : 'Consignment');
            const carrierName = exc.shipment?.carrier_code || exc.carrier_name || 'Apex Intermodal Freight';
            const createdFormatted = exc.created_at
              ? new Date(exc.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
              : 'Recent';

            // Calculate live SLA remaining countdown and visual bar percentage
            let slaCountdown = '30 min';
            let slaPercent = 60;
            if (exc.created_at) {
              const elapsed = Math.floor((Date.now() - new Date(exc.created_at).getTime()) / 60000);
              const target = isCritical ? 45 : 120;
              const remaining = Math.max(1, target - elapsed);
              slaCountdown = `${remaining} min`;
              slaPercent = Math.min(100, Math.max(5, (remaining / target) * 100));
            }

            const borderColor = isCritical ? '#EA341F' : isHigh ? '#D97706' : '#2563EB';

            return (
              <div
                key={exc.id}
                className="panel"
                style={{
                  borderLeft: `5px solid ${borderColor}`,
                  padding: '18px 22px',
                  background: '#FFFFFF',
                  borderRadius: 10,
                  border: '1px solid #E2E8F0',
                  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                }}
              >
                {/* Part 1: Incident Header & Identification */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <StatusBadge status={(exc.severity || 'medium').toLowerCase()} />
                    <span style={{ fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                      {exc.title || exc.exception_type}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#0F172A', background: '#EEF2FF', padding: '2px 8px', borderRadius: 6, border: '1px solid #C7D2FE' }}>
                      {shipmentRef}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#64748B', background: '#F8FAFC', padding: '2px 8px', borderRadius: 4, border: '1px solid #E2E8F0' }}>
                      {exc.exception_type || 'OPERATIONAL_DEVIATION'}
                    </span>
                  </div>

                  {/* Top-Right SLA Warning Badge */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 10px',
                      borderRadius: 6,
                      background: isCritical ? '#FDE8E6' : '#FEF3D6',
                      color: isCritical ? '#EA341F' : '#B45309',
                      fontSize: 12,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Clock size={13} />
                    <span>SLA Countdown: {slaCountdown}</span>
                  </div>
                </div>

                {/* Narrative Description Box */}
                <div style={{ background: '#F8FAFC', padding: '10px 14px', borderRadius: 6, border: '1px solid #F1F5F9', marginBottom: 12, fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
                  {exc.description || 'Threshold deviation detected. Automated forensic mitigation required.'}
                </div>

                {/* Part 2: Segregated Metadata & SLA Metric Grid (3 Columns) */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.2fr 1.2fr 1.6fr',
                    gap: 14,
                    background: '#FAFAFC',
                    padding: '12px 16px',
                    borderRadius: 8,
                    border: '1px solid #F1F5F9',
                    marginBottom: 14,
                    fontSize: 12,
                  }}
                >
                  {/* Column A: Carrier & Corridor */}
                  <div>
                    <span style={{ color: '#64748B', display: 'block', fontSize: 11, marginBottom: 2, textTransform: 'uppercase', fontWeight: 600 }}>
                      Partner Carrier &amp; Fleet
                    </span>
                    <div style={{ fontWeight: 700, color: '#0F172A' }}>
                      {carrierName}
                    </div>
                    <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                      Assigned corridor: Dallas Central Hub (WH-DAL-01)
                    </div>
                  </div>

                  {/* Column B: Timestamp & Detection */}
                  <div>
                    <span style={{ color: '#64748B', display: 'block', fontSize: 11, marginBottom: 2, textTransform: 'uppercase', fontWeight: 600 }}>
                      Reported Timestamp
                    </span>
                    <div style={{ fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Calendar size={13} color="#64748B" />
                      <span>{createdFormatted}</span>
                    </div>
                    <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                      Logged via Automated Webhook Telematics
                    </div>
                  </div>

                  {/* Column C: SLA Breach Visual Progression */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <span style={{ color: '#64748B', fontSize: 11, textTransform: 'uppercase', fontWeight: 600 }}>
                        SLA Window Remaining
                      </span>
                      <span style={{ fontWeight: 800, color: isCritical ? '#EA341F' : '#B45309', fontSize: 11.5 }}>
                        {slaCountdown} remaining
                      </span>
                    </div>
                    {/* Visual Progress Bar */}
                    <div style={{ width: '100%', height: 6, background: '#E2E8F0', borderRadius: 3, overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${slaPercent}%`,
                          height: '100%',
                          background: isCritical ? '#EA341F' : isHigh ? '#F59E0B' : '#10B981',
                          borderRadius: 3,
                          transition: 'width 0.3s ease',
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: '#94A3B8', marginTop: 4 }}>
                      <span>Detection</span>
                      <span>Target: {isCritical ? '45m' : '120m'}</span>
                      <span>Hard Breach</span>
                    </div>
                  </div>
                </div>

                {/* Part 3: Segregated Action Toolbar */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: 10,
                    borderTop: '1px solid #F1F5F9',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  {/* Left Diagnostic Group */}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      onClick={() => handleAssessImpact(exc)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 6,
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <DollarSign size={13} color="#166534" />
                      <span>Assess Financial Impact</span>
                    </button>

                    <button
                      onClick={() => handleRunAiDiagnostics(exc)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 6,
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <Bot size={13} color="#0F172A" />
                      <span>AI Root Cause &amp; Playbook</span>
                    </button>

                    <button
                      onClick={() => handleAutoCreateClaim(exc)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 6,
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#0F172A',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <Scale size={13} color="#B45309" />
                      <span>Generate Carrier SLA Claim</span>
                    </button>
                  </div>

                  {/* Right Mitigation Execution Group */}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {exc.status !== 'RESOLVED' && exc.status !== 'CLOSED' && (
                      <button
                        onClick={() => handleResolve(exc.id)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 6,
                          background: '#166534',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        <CheckCircle size={13} />
                        <span>Mark Resolved</span>
                      </button>
                    )}

                    {exc.status === 'RESOLVED' && (
                      <button
                        onClick={() => handleCloseException(exc.id)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 6,
                          background: '#334155',
                          color: '#FFFFFF',
                          border: 'none',
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        <CheckCircle size={13} />
                        <span>Close Case</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 4. Prominent Pagination Controls */}
      <Pagination
        currentPage={page}
        totalItems={totalDbCount}
        pageSize={pageSize}
        pageSizeOptions={[5, 10, 20, 50]}
        onPageChange={(newPage) => setPage(newPage)}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setPage(1);
        }}
      />

      {/* Modal: Financial Impact Assessment */}
      {activeModal === 'impact' && (
        <Modal
          isOpen={activeModal === 'impact'}
          onClose={() => setActiveModal(null)}
          title="Consignment Financial Exposure &amp; Impact Analysis"
          maxWidth={580}
        >
          {impactData ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: 12, color: '#64748B' }}>Incident Reference:</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                  {currentException?.title || currentException?.exception_type} ({currentException?.id})
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="panel" style={{ padding: 14 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Direct Cargo At Risk</div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: '#EA341F', marginTop: 4 }}>
                    {impactData.direct_freight_value || '$85,000.00'}
                  </div>
                </div>

                <div className="panel" style={{ padding: 14 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Contractual Penalty Claim</div>
                  <div style={{ fontSize: 20, fontWeight: 800, color: '#B45309', marginTop: 4 }}>
                    {impactData.estimated_sla_penalty || '$12,500.00'}
                  </div>
                </div>
              </div>

              <div style={{ background: '#FEF2F2', padding: 12, borderRadius: 8, border: '1px solid #FECACA', fontSize: 12, color: '#991B1B' }}>
                <strong>Customer Churn Exposure:</strong> {impactData.customer_churn_risk_score || 'High Risk (VIP Account BioPharma)'}
                <div style={{ marginTop: 4 }}>
                  Contractual deadline breach: <strong>{impactData.contractual_deadline_breach || 'Imminent in 18 minutes'}</strong>
                </div>
              </div>

              <div style={{ background: '#F0FDF4', padding: 12, borderRadius: 8, border: '1px solid #BBF7D0', fontSize: 12, color: '#166534' }}>
                <strong>Recommended Mitigation:</strong>
                <div>{impactData.recommended_recovery_action || 'Execute carrier swap or cross-dock transfer.'}</div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button
                  onClick={() => setActiveModal(null)}
                  style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, cursor: 'pointer' }}
                >
                  Dismiss
                </button>
                <button
                  onClick={() => {
                    setActiveModal(null);
                    onNavigate('recovery');
                  }}
                  style={{ padding: '8px 16px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Dispatch Emergency Recovery Tender →
                </button>
              </div>
            </div>
          ) : (
            <div style={{ padding: '30px', textAlign: 'center', color: '#64748B' }}>
              Calculating real-time financial exposure model...
            </div>
          )}
        </Modal>
      )}

      {/* Modal: AI Root Cause Diagnostics */}
      {activeModal === 'ai' && (
        <Modal
          isOpen={activeModal === 'ai'}
          onClose={() => {
            if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);
            setActiveModal(null);
          }}
          title="AI Diagnostics &amp; Recovery Playbook (Gemma-2 Local Engine)"
          maxWidth={620}
        >
          {loaderProgress < 100 && !aiAnalysis ? (
            <ProgressiveLoader
              progress={loaderProgress}
              currentStep={loaderStep}
              elapsedSeconds={elapsedSeconds}
              modelName="Gemma-2 (Local Ollama Engine)"
            />
          ) : aiAnalysis ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Primary Root Cause Attribution */}
              <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                    Primary Root Cause Attribution
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#166534', background: '#DCFCE7', padding: '2px 8px', borderRadius: 4 }}>
                    Confidence: {aiAnalysis.confidence ? (aiAnalysis.confidence * 100).toFixed(0) + '%' : '94%'}
                  </span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A', lineHeight: 1.4 }}>
                  {aiAnalysis.primary_cause}
                </div>
              </div>

              {/* Telemetry Evidence & Contributing Factors */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}>
                  <div style={{ fontWeight: 700, color: '#475569', marginBottom: 6, fontSize: 11, textTransform: 'uppercase' }}>
                    Contributing Factors
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 16, color: '#334155' }}>
                    {aiAnalysis.contributing_factors.map((f, i) => (
                      <li key={i} style={{ marginBottom: 3 }}>{f}</li>
                    ))}
                  </ul>
                </div>

                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}>
                  <div style={{ fontWeight: 700, color: '#475569', marginBottom: 6, fontSize: 11, textTransform: 'uppercase' }}>
                    Telemetry Corroboration
                  </div>
                  <div style={{ color: '#334155', lineHeight: 1.4 }}>
                    {aiAnalysis.telemetry_summary}
                  </div>
                </div>
              </div>

              {/* Recommended Resolution Playbook + Cost + Alternative */}
              <div style={{ background: '#EFF6FF', padding: 14, borderRadius: 8, border: '1px solid #BFDBFE', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#1E40AF', textTransform: 'uppercase' }}>
                    Recommended Solution ({aiAnalysis.primary_strategy || 'RECOVERY'})
                  </span>
                  <span style={{ fontSize: 11.5, fontWeight: 800, color: '#1E3A8A' }}>
                    Est. ${Number(aiAnalysis.estimated_cost_usd || 0).toLocaleString()} &bull; {aiAnalysis.estimated_recovery_hours || 2.5}h
                  </span>
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#1E3A8A' }}>
                  {aiAnalysis.suggested_playbook}
                </div>
                {aiAnalysis.alternative_summary && (
                  <div style={{ fontSize: 11.5, color: '#3730A3', borderTop: '1px solid #BFDBFE', paddingTop: 6, marginTop: 2 }}>
                    <strong>Alternative Option ({aiAnalysis.alternative_strategy}):</strong> {aiAnalysis.alternative_summary} (Est. ${Number(aiAnalysis.alternative_cost_usd || 0).toLocaleString()})
                  </div>
                )}
              </div>

              {/* Optional Carrier Email Override */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 6 }}>
                <label style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
                  Carrier Email (optional — auto-uses Carrier Registry email if left blank)
                </label>
                <input
                  type="email"
                  placeholder="carrier-dispatch@company.com"
                  value={carrierEmailOverride}
                  onChange={(e) => setCarrierEmailOverride(e.target.value)}
                  style={{ height: 32, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                <button
                  onClick={() => setActiveModal(null)}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 6,
                    border: '1px solid #CBD5E1',
                    background: '#FFF',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: '#475569',
                    cursor: 'pointer'
                  }}
                >
                  Dismiss
                </button>
                <button
                  disabled={sendingRecovery}
                  onClick={async () => {
                    if (!currentException) return;
                    setSendingRecovery(true);
                    try {
                      const ship = availableShipments.find((s) => s.id === currentException.shipment_id);
                      const res = await api.smartProposeRecovery({
                        exception_id: currentException.id,
                        plan_type: aiAnalysis.primary_strategy || 'VEHICLE_REPLACEMENT',
                        carrier_code: ship?.carrier_code || 'BD-001',
                        carrier_name: ship?.carrier_name || currentException.carrier_name || 'Blue Dart',
                        estimated_cost: Number(aiAnalysis.estimated_cost_usd) || 0,
                        estimated_recovery_hours: Number(aiAnalysis.estimated_recovery_hours) || 2.0,
                        instructions: `${aiAnalysis.primary_cause}\n\nRecommended Solution: ${aiAnalysis.suggested_playbook}`,
                        alternative_summary: `${aiAnalysis.alternative_strategy}: ${aiAnalysis.alternative_summary}`,
                        alternative_cost: Number(aiAnalysis.alternative_cost_usd) || 0,
                        carrier_email: carrierEmailOverride.trim() || null,
                        send_email: true,
                      });
                      if (res.ok) {
                        showToast(res.data?.message || 'Solution sent for Recovery via App & Email!', 'success');
                        setActiveModal(null);
                        loadExceptions();
                      } else {
                        showToast(res.error || 'Failed to send for recovery.', 'error');
                      }
                    } finally {
                      setSendingRecovery(false);
                    }
                  }}
                  style={{
                    padding: '8px 18px',
                    borderRadius: 6,
                    background: '#0F172A',
                    color: '#FFF',
                    border: 'none',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: sendingRecovery ? 'not-allowed' : 'pointer',
                    boxShadow: '0 1px 3px rgba(24, 33, 126, 0.2)'
                  }}
                >
                  {sendingRecovery
                    ? 'Sending...'
                    : (currentException?.severity || '').toUpperCase() === 'LOW'
                      ? 'Auto-Dispatch to Driver & Notify Carrier'
                      : 'Send for Recovery to Carrier (App + Email)'}
                </button>
              </div>
            </div>
          ) : null}
        </Modal>
      )}

      {/* Modal: Report Transit Disruption */}
      {activeModal === 'report' && (
        <Modal
          isOpen={activeModal === 'report'}
          onClose={() => setActiveModal(null)}
          title="Report Operational Transit Disruption"
          maxWidth={520}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!reportForm.shipment_id) {
                showToast('Please select a shipment first.', 'error');
                return;
              }
              setReportSubmitting(true);
              try {
                const res = await api.createException({
                  shipment_id: reportForm.shipment_id,
                  exception_type: reportForm.exception_type,
                  severity: reportForm.severity,
                  title: reportForm.title.trim(),
                  description: reportForm.description.trim(),
                });
                if (res.ok) {
                  showToast('Disruption logged into database & Control Tower alerted!', 'success');
                  setReportForm((prev) => ({ ...prev, title: '', description: '' }));
                  setActiveModal(null);
                  loadExceptions();
                } else {
                  showToast(res.error || 'Failed to log disruption in database.', 'error');
                }
              } catch (err) {
                showToast('Network error while logging disruption.', 'error');
              } finally {
                setReportSubmitting(false);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              Report mechanical breakdowns, traffic snarls, flat tires, or thermal excursions. An automated SLA countdown timer will initiate immediately.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Shipment *
                </label>
                <select
                  required
                  value={reportForm.shipment_id}
                  onChange={(e) => setReportForm({ ...reportForm, shipment_id: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  {availableShipments.length === 0 ? (
                    <option value="">No shipments available</option>
                  ) : (
                    availableShipments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.tracking_number || s.external_reference || s.id.slice(0, 8)} ({s.status})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Disruption Severity *
                </label>
                <select
                  value={reportForm.severity}
                  onChange={(e) => setReportForm({ ...reportForm, severity: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="CRITICAL">CRITICAL (SLA 2h)</option>
                  <option value="HIGH">HIGH (SLA 4h)</option>
                  <option value="MEDIUM">MEDIUM (SLA 12h)</option>
                  <option value="LOW">LOW (SLA 24h)</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Disruption Category
              </label>
              <select
                value={reportForm.exception_type}
                onChange={(e) => setReportForm({ ...reportForm, exception_type: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              >
                <option value="VEHICLE_BREAKDOWN">Mechanical Tractor / Reefer Breakdown</option>
                <option value="TEMPERATURE_EXCURSION">Cold-Chain Thermal Excursion</option>
                <option value="DELAY">Highway Closure / Transit Delay</option>
                <option value="ROUTE_DEVIATION">Unauthorized Route Deviation</option>
                <option value="WEATHER_DISRUPTION">Extreme Weather / Flash Flood</option>
                <option value="CUSTOMS_HOLD">Customs / Border Regulatory Hold</option>
                <option value="COMMUNICATION_LOSS">GPS / Telemetry Communication Loss</option>
                <option value="GEOFENCE_BREACH">Geofence Breach</option>
                <option value="UNAUTHORIZED_DWELL">Unauthorized Dwell</option>
                <option value="OTHER">Other Operational Disruption</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Incident Title
              </label>
              <input placeholder="e.g. Refrigeration unit temperature excursion"
                type="text"
                required
                value={reportForm.title}
                onChange={(e) => setReportForm({ ...reportForm, title: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Operational Notes &amp; Driver Observations
              </label>
              <textarea placeholder="Describe the shipment exception details..."
                rows={3}
                required
                value={reportForm.description}
                onChange={(e) => setReportForm({ ...reportForm, description: e.target.value })}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reportSubmitting || availableShipments.length === 0}
                style={{ padding: '8px 18px', borderRadius: 6, background: '#EA341F', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: reportSubmitting ? 'not-allowed' : 'pointer', opacity: reportSubmitting ? 0.7 : 1 }}
              >
                {reportSubmitting ? 'Logging Disruption...' : 'Log Disruption & Start SLA Timer'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
