import React, { useState, useEffect, useMemo, useRef } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import CustomSelect from '../components/common/CustomSelect';
import ProgressiveLoader from '../components/common/ProgressiveLoader';
import Pagination from '../components/common/Pagination';
import SLACountdownTimer from '../components/common/SLACountdownTimer';
import { formatCurrency } from '../utils/formatters';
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
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export default function ExceptionsView({ onNavigate, openReportModal = false, filterStatus: initialFilterStatus }) {
  const { user, role } = useAuth();
  const { showToast } = useToast();
  const roleLower = (role || user?.role || '').toLowerCase();
  const isAnalystOnly = roleLower.includes('analyst') && !roleLower.includes('admin') && !roleLower.includes('carrier');
  const [historyExc, setHistoryExc] = useState(null);
  const [recommendExc, setRecommendExc] = useState(null);
  const [recommendForm, setRecommendForm] = useState({ root_cause: '', recommended_action: '', notes: '' });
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
  const [allowedExceptionOptions, setAllowedExceptionOptions] = useState([]);
  const [allowedSlaMeta, setAllowedSlaMeta] = useState({ has_carrier_sla: false, carrier_name: '', sla_categories: [] });
  const [activeAiConfig, setActiveAiConfig] = useState({
    provider: 'ollama',
    model_engine: 'Configured AI Engine',
    ollama_model: '',
  });
  const [reportForm, setReportForm] = useState({
    shipment_id: '',
    exception_type: 'VEHICLE_BREAKDOWN',
    severity: 'HIGH',
    title: '',
    description: '',
  });

  useEffect(() => {
    let active = true;
    async function loadAllowed() {
      if (!reportForm.shipment_id) return;
      try {
        const res = await api.getAllowedExceptionTypes(reportForm.shipment_id);
        if (active && res.ok && res.data?.data) {
          const d = res.data.data;
          const opts = Array.isArray(d.options) ? d.options : [];
          setAllowedExceptionOptions(opts);
          setAllowedSlaMeta({
            has_carrier_sla: Boolean(d.has_carrier_sla),
            carrier_name: d.carrier_name || '',
            sla_categories: d.sla_categories || [],
          });
          if (opts.length > 0 && !opts.some((o) => o.value === reportForm.exception_type)) {
            setReportForm((prev) => ({ ...prev, exception_type: opts[0].value }));
          }
        }
      } catch {
        // Fallback handled by existing options if API fails
      }
    }
    loadAllowed();
    return () => { active = false; };
  }, [reportForm.shipment_id]);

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
    api.getAiConfig().then((res) => {
      if (res.ok && res.data?.data) {
        setActiveAiConfig(res.data.data);
      }
    }).catch(() => {});
  }, []);

  async function loadShipmentsForReport() {
    try {
      const res = await api.getShipments({ page_size: 50 });
      if (res.ok && res.data) {
        const payload = res.data.data;
        const rawItems = payload?.items || (Array.isArray(payload) ? payload : res.data.items) || [];
        const items = [...rawItems].sort((a, b) => {
          const aIn = (a.status || '').toUpperCase() === 'IN_TRANSIT' ? 0 : 1;
          const bIn = (b.status || '').toUpperCase() === 'IN_TRANSIT' ? 0 : 1;
          return aIn - bIn;
        });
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

  const handleRunAiDiagnostics = async (exc, forceRegenerate = false) => {
    const statusUpper = (exc?.status || '').toUpperCase();
    if (statusUpper === 'CLOSED' || statusUpper === 'RESOLVED') {
      showToast('AI analysis is disabled for closed or resolved exceptions.', 'info');
      return;
    }
    setCurrentException(exc);
    setActiveModal('ai');

    // Enforce single persisted detailed analysis per exception unless Carrier/Admin reopened, requested an alternative, or explicitly clicked Reanalyze
    if (!forceRegenerate && exc.ai_analysis_report && !['UNDER_ANALYSIS', 'REOPENED'].includes(statusUpper)) {
      const rpt = exc.ai_analysis_report;
      setAiAnalysis({
        primary_cause: rpt.root_cause || exc.root_cause || 'Analyzed by Control Tower AI',
        contributing_factors: rpt.contributing_factors || [],
        telemetry_summary: rpt.telemetry_summary || 'Telemetry & milestone data analyzed.',
        suggested_playbook: rpt.primary_summary || exc.recommended_action || '',
        carrier_fault_attribution: rpt.carrier_fault_attribution || 'Carrier SLA accountability under active corridor agreement',
        confidence: rpt.confidence_score ?? 0.94,
        primary_strategy: rpt.primary_strategy || 'VEHICLE_REPLACEMENT',
        estimated_cost_usd: rpt.estimated_cost ?? rpt.estimated_cost_usd ?? 0,
        estimated_recovery_hours: rpt.estimated_recovery_hours ?? 2.5,
        alternative_strategy: rpt.alternative_strategy || 'ROUTE_REDIRECT',
        alternative_summary: rpt.alternative_summary || '',
        alternative_cost_usd: rpt.alternative_cost ?? rpt.alternative_cost_usd ?? 0,
        cost_breakdown: rpt.cost_breakdown || null,
        compliance_checks: rpt.compliance_checks || rpt.cost_breakdown?.compliance_checks || [],
        route_distance_km: rpt.route_distance_km ?? rpt.cost_breakdown?.distance_km ?? null,
        fuel_rate_per_liter: rpt.fuel_rate_per_liter ?? null,
        shipment_parameters: rpt.shipment_parameters || null,
        exception_parameters: rpt.exception_parameters || null,
        financial_impact: rpt.financial_impact || null,
        regional_context: rpt.regional_context || null,
        currency: rpt.currency || rpt.regional_context?.operational_currency || rpt.financial_impact?.currency || 'INR',
        cost_source_type: rpt.cost_source_type || rpt.financial_impact?.cost_source_type || null,
        is_verified: Boolean(rpt.is_verified ?? rpt.financial_impact?.is_verified),
        data_limitations: rpt.data_limitations || rpt.financial_impact?.data_limitations || [],
        sla_claim: rpt.sla_claim || null,
        route_plan: rpt.route_plan || null,
        generated_at: rpt.generated_at || null,
        cached: true,
      });
      return;
    }

    setAiAnalysis(null);
    setLoaderStep(0);
    setLoaderProgress(8);
    setElapsedSeconds(0);
    if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);

    loaderIntervalRef.current = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setLoaderProgress((prev) => {
        const next = Math.min(prev + 12, 92);
        if (next > 25 && next <= 50) setLoaderStep(1);
        else if (next > 50 && next <= 75) setLoaderStep(2);
        else if (next > 75) setLoaderStep(3);
        return next;
      });
    }, 450);

    try {
      const [pkgRes, intelRes] = await Promise.all([
        api.getAiSolutionPackage(exc.id, {
          force_regenerate: forceRegenerate || ['UNDER_ANALYSIS', 'REOPENED'].includes(statusUpper),
        }),
        api.runIntelligenceAnalysis(exc.id).catch(() => null),
      ]);

      if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);
      setLoaderProgress(100);
      setLoaderStep(4);

      setTimeout(() => {
        const pkgData = pkgRes?.ok && pkgRes.data?.data ? pkgRes.data.data : null;
        const intelData = intelRes?.ok && intelRes.data?.data ? intelRes.data.data : null;
        setAiAnalysis({
          primary_cause: pkgData?.root_cause || exc.root_cause || 'Transit corridor disruption detected',
          contributing_factors: pkgData?.contributing_factors || ['Corridor congestion / telemetry anomaly'],
          telemetry_summary: pkgData?.shipment_parameters?.recent_telemetry?.[0]
            ? `${pkgData.shipment_parameters.recent_telemetry[0].event_code} at ${pkgData.shipment_parameters.recent_telemetry[0].location || 'Corridor'}`
            : 'Live shipment & telemetry parameters evaluated',
          suggested_playbook: pkgData?.primary_summary || 'Execute primary recovery strategy',
          carrier_fault_attribution: pkgData?.carrier_fault_attribution || 'Carrier SLA accountability under active corridor agreement',
          confidence: pkgData?.confidence_score ?? 0.94,
          primary_strategy: pkgData?.primary_strategy || 'VEHICLE_REPLACEMENT',
          estimated_cost_usd: pkgData?.estimated_cost ?? pkgData?.estimated_cost_usd ?? 0,
          estimated_recovery_hours: pkgData?.estimated_recovery_hours ?? 2.5,
          alternative_strategy: pkgData?.alternative_strategy || 'ROUTE_REDIRECT',
          alternative_summary: pkgData?.alternative_summary || 'Dynamic corridor route diversion',
          alternative_cost_usd: pkgData?.alternative_cost ?? pkgData?.alternative_cost_usd ?? 0,
          cost_breakdown: pkgData?.cost_breakdown || null,
          compliance_checks: pkgData?.compliance_checks || pkgData?.cost_breakdown?.compliance_checks || [],
          route_distance_km: pkgData?.route_distance_km ?? pkgData?.cost_breakdown?.distance_km ?? null,
          fuel_rate_per_liter: pkgData?.fuel_rate_per_liter ?? null,
          currency: pkgData?.currency || pkgData?.regional_context?.operational_currency || pkgData?.financial_impact?.currency || 'INR',
          shipment_parameters: pkgData?.shipment_parameters || null,
          exception_parameters: pkgData?.exception_parameters || null,
          financial_impact: pkgData?.financial_impact || null,
          regional_context: pkgData?.regional_context || null,
          currency: pkgData?.currency || pkgData?.financial_impact?.currency || 'USD',
          cost_source_type: pkgData?.cost_source_type || pkgData?.financial_impact?.cost_source_type || null,
          is_verified: Boolean(pkgData?.is_verified ?? pkgData?.financial_impact?.is_verified),
          data_limitations: pkgData?.data_limitations || pkgData?.financial_impact?.data_limitations || [],
          sla_claim: pkgData?.sla_claim || null,
          route_plan: pkgData?.route_plan || null,
          intelligence: intelData,
          generated_at: pkgData?.generated_at || null,
          cached: Boolean(pkgData?.cached),
        });
        loadExceptions();
      }, 300);
    } catch (e) {
      if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);
      setLoaderProgress(100);
      setLoaderStep(4);
      showToast('Failed to run AI Analysis Agent.', 'error');
    }
  };

  const handleAutoCreateClaim = async (exc) => {
    try {
      const res = await api.createClaimFromException(exc.id);
      if (res.ok) {
        const claimData = res.data?.data || {};
        setAiAnalysis((prev) =>
          prev
            ? {
                ...prev,
                sla_claim: {
                  claim_filed: true,
                  eligible: true,
                  claim_id: claimData.id,
                  claim_number: claimData.claim_number || 'SUBMITTED',
                  status: claimData.status || 'SUBMITTED',
                  claimed_amount_usd: claimData.claimed_amount_usd ?? prev.financial_impact?.sla_penalty_exposure_usd ?? 0,
                },
              }
            : prev
        );
        loadExceptions();
        showToast(
          `Carrier penalty claim ${claimData.claim_number || ''} successfully generated for ${exc.shipment?.external_reference || exc.shipment_ref || 'consignment'}`.trim(),
          'success'
        );
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to generate carrier SLA claim.', 'error');
      }
    } catch (e) {
      showToast('Network error generating carrier SLA claim.', 'error');
    }
  };

  const handleResolve = async (excId) => {
    const targetExc = exceptions.find((x) => x.id === excId);
    try {
      const res = await api.resolveException(excId, {
        root_cause: targetExc?.root_cause || 'Verified operational root cause via Control Tower',
        resolution_notes: 'Recovery outcome verified and exception resolved via Control Tower',
      });
      if (res.ok) {
        showToast('Exception marked as resolved in database', 'success');
        loadExceptions();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || res.error || 'Failed to resolve exception', 'error');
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
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
        <div style={{ flex: '1 1 380px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: 18.5, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Mission Control Exception Triage &amp; Incident Queue
            </h1>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#EA341F', background: '#FDE8E6', padding: '3px 10px', borderRadius: 9999, border: '1px solid #FCA5A5', whiteSpace: 'nowrap', flexShrink: 0 }}>
              {totalDbCount > 0 ? `${totalDbCount} Live In Database` : '0 Disruptions'}
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Monitored deviations sorted by creation timestamp, with automated SLA countdowns, financial impact assessment, and AI diagnostics.
          </p>
        </div>

        {/* Action Buttons Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
            <span>Add Exception</span>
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 480px), 1fr))', gap: 16, alignItems: 'stretch' }}>
        {loading ? (
          <div className="panel" style={{ gridColumn: '1 / -1', padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 10px', color: '#0F172A' }} />
            <div style={{ fontSize: 13, fontWeight: 600 }}>Loading active exception queue from PostgreSQL...</div>
          </div>
        ) : sortedExceptions.length === 0 ? (
          <div className="panel" style={{ gridColumn: '1 / -1', padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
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
            const excStatusUpper = (exc.status || 'OPEN').toUpperCase();
            const isClosedOrResolved = excStatusUpper === 'CLOSED' || excStatusUpper === 'RESOLVED';
            const isCritical = (exc.severity || '').toLowerCase() === 'critical';
            const isHigh = (exc.severity || '').toLowerCase() === 'high';
            const shipmentRef = exc.shipment?.external_reference || exc.shipment?.order_number || exc.shipment_ref || (exc.shipment_id ? `SHP-${exc.shipment_id.substring(0, 6).toUpperCase()}` : 'Consignment');
            const carrierName = exc.shipment?.carrier_name || exc.shipment?.carrier_code || exc.carrier_name || 'Unassigned Carrier';
            const createdFormatted = exc.created_at
              ? new Date(exc.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
              : 'Recent';

            const borderColor = isClosedOrResolved ? '#94A3B8' : isCritical ? '#EA341F' : isHigh ? '#D97706' : '#2563EB';

            return (
              <div
                key={exc.id}
                className="panel"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  padding: '18px 20px',
                  background: '#FFFFFF',
                  borderRadius: 10,
                  border: '1px solid #E2E8F0',
                  borderLeft: `5px solid ${borderColor}`,
                  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                  minWidth: 0,
                }}
              >
                <div>
                {/* Part 1: Incident Header & Identification */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                    <StatusBadge status={(exc.severity || 'medium').toLowerCase()} />
                    <StatusBadge status={excStatusUpper.toLowerCase()} />
                    <span style={{ fontSize: 15, fontWeight: 800, color: '#0F172A', wordBreak: 'break-word' }}>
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
                      background: isClosedOrResolved ? '#F1F5F9' : isCritical ? '#FDE8E6' : '#FEF3D6',
                      color: isClosedOrResolved ? '#475569' : isCritical ? '#EA341F' : '#B45309',
                      fontSize: 12,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                    }}
                  >
                    {isClosedOrResolved ? (
                      <>
                        <Clock size={13} />
                        <span>{`Status: ${excStatusUpper}`}</span>
                      </>
                    ) : (
                      <SLACountdownTimer
                        inline
                        deadline={exc.sla_breach_at}
                        createdAt={exc.created_at}
                        severity={exc.severity}
                        status={exc.status}
                        isBreached={exc.is_sla_breached}
                        resolvedAt={exc.resolved_at}
                      />
                    )}
                  </div>
                </div>

                {/* Narrative Description Box */}
                <div style={{ background: '#F8FAFC', padding: '10px 14px', borderRadius: 6, border: '1px solid #F1F5F9', marginBottom: 12, fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
                  {exc.description || 'Threshold deviation detected. Automated forensic mitigation required.'}
                </div>

                {(excStatusUpper === 'UNDER_ANALYSIS' || excStatusUpper === 'REOPENED' || exc.metadata_payload?.carrier_alternative_reason || exc.reopen_reason) && (
                  <div style={{ background: '#FFFBEB', padding: '8px 12px', borderRadius: 6, border: '1px solid #FDE68A', marginBottom: 12, fontSize: 12, color: '#92400E', lineHeight: 1.45 }}>
                    <strong>{excStatusUpper === 'REOPENED' ? 'Reopened Expectation:' : 'Alternative Requested by Carrier:'}</strong>{' '}
                    {exc.metadata_payload?.carrier_alternative_reason || exc.metadata_payload?.carrier_reopen_expectation || exc.reopen_reason || 'Carrier requested a new AI analysis and alternative solution.'}
                  </div>
                )}

                {/* Part 2: Segregated Metadata & SLA Metric Card */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    background: 'var(--color-bg-page, #FAFAFC)',
                    padding: '12px 14px',
                    borderRadius: 8,
                    border: '1px solid var(--color-border-subtle, #F1F5F9)',
                    marginBottom: 14,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    {/* Column A: Carrier & Corridor */}
                    <div style={{ minWidth: 0 }}>
                      <span style={{ color: 'var(--color-muted-sage, #64748B)', display: 'block', fontSize: 10.5, marginBottom: 2, textTransform: 'uppercase', fontWeight: 700 }}>
                        Partner Carrier &amp; Fleet
                      </span>
                      <div style={{ fontWeight: 700, color: 'var(--color-midnight, #0F172A)' }}>
                        {carrierName}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--color-muted-sage, #64748B)', marginTop: 2 }}>
                        Corridor: {exc.shipment?.origin_city && exc.shipment?.destination_city ? `${exc.shipment.origin_city} → ${exc.shipment.destination_city}` : 'Pending Corridor'}
                      </div>
                    </div>

                    {/* Column B: Timestamp & Detection */}
                    <div style={{ minWidth: 0 }}>
                      <span style={{ color: 'var(--color-muted-sage, #64748B)', display: 'block', fontSize: 10.5, marginBottom: 2, textTransform: 'uppercase', fontWeight: 700 }}>
                        Reported Timestamp
                      </span>
                      <div style={{ fontWeight: 700, color: 'var(--color-midnight, #0F172A)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <Calendar size={13} color="var(--color-muted-sage, #64748B)" />
                        <span>{createdFormatted}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--color-muted-sage, #64748B)', marginTop: 2 }}>
                        Automated Webhook Telematics
                      </div>
                    </div>
                  </div>

                  {/* Full-width Real-Time SLA Countdown & Progress */}
                  <div style={{ paddingTop: 10, borderTop: '1px solid var(--color-border, #E2E8F0)' }}>
                    <SLACountdownTimer
                      deadline={exc.sla_breach_at}
                      createdAt={exc.created_at}
                      severity={exc.severity}
                      status={exc.status}
                      isBreached={exc.is_sla_breached}
                      resolvedAt={exc.resolved_at}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 10.5, color: 'var(--color-muted-sage, #64748B)', marginTop: 5 }}>
                      <span>Detection</span>
                      <span>
                        {exc.sla_breach_at
                          ? `Due: ${new Date(exc.sla_breach_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                          : `Target: ${isCritical ? '1h' : '4h'}`}
                      </span>
                      <span>Hard Breach</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, flexWrap: 'wrap', gap: 4 }}>
                      {exc.resolution_sla_status && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
                            padding: '2px 7px',
                            borderRadius: 9999,
                            background: ['RESOLVED_EARLY', 'RESOLVED_ON_TIME', 'ON_TRACK'].includes(exc.resolution_sla_status)
                              ? '#DCFCE7'
                              : exc.resolution_sla_status === 'RESOLVED_WITHIN_GRACE'
                                ? '#FEF9C3'
                                : '#FEE2E2',
                            color: ['RESOLVED_EARLY', 'RESOLVED_ON_TIME', 'ON_TRACK'].includes(exc.resolution_sla_status)
                              ? '#166534'
                              : exc.resolution_sla_status === 'RESOLVED_WITHIN_GRACE'
                                ? '#854D0E'
                                : '#991B1B',
                          }}
                        >
                          {exc.resolution_sla_status.replace(/_/g, ' ')}
                          {typeof exc.sla_variance_hours === 'number' ? ` (${exc.sla_variance_hours > 0 ? '+' : ''}${exc.sla_variance_hours}h)` : ''}
                        </span>
                      )}
                      {exc.estimated_resolve_at && (
                        <span style={{ fontSize: 10.5, color: 'var(--color-charcoal, #475569)' }}>
                          Est. Resolve: {new Date(exc.estimated_resolve_at).toLocaleString()}
                        </span>
                      )}
                    </div>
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
                    borderTop: '1px solid var(--color-border-subtle, #F1F5F9)',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  {/* Left Diagnostic Group — Single Unified AI Analysis Agent */}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      disabled={isClosedOrResolved}
                      title={isClosedOrResolved ? 'AI analysis is disabled for closed or resolved exceptions' : 'Run or view AI analysis'}
                      onClick={() => !isClosedOrResolved && handleRunAiDiagnostics(exc)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: 6,
                        border: isClosedOrResolved ? '1px solid #E2E8F0' : '1px solid #0F172A',
                        background: isClosedOrResolved
                          ? '#F1F5F9'
                          : exc.ai_analysis_report && !['UNDER_ANALYSIS', 'REOPENED'].includes(excStatusUpper)
                            ? '#F8FAFC'
                            : '#0F172A',
                        color: isClosedOrResolved
                          ? '#94A3B8'
                          : exc.ai_analysis_report && !['UNDER_ANALYSIS', 'REOPENED'].includes(excStatusUpper)
                            ? '#0F172A'
                            : '#FFFFFF',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: isClosedOrResolved ? 'not-allowed' : 'pointer',
                        opacity: isClosedOrResolved ? 0.65 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Bot size={13} />
                      <span>
                        {isClosedOrResolved
                          ? 'AI Analysis Disabled'
                          : excStatusUpper === 'REOPENED'
                            ? 'Run New AI Analysis (Reopened)'
                            : excStatusUpper === 'UNDER_ANALYSIS'
                              ? 'Regenerate Alternative AI Analysis'
                              : exc.ai_analysis_report
                                ? 'View AI Analysis Report'
                                : 'Run AI Analysis Agent'}
                      </span>
                    </button>
                  </div>

                  {/* Right Mitigation Execution Group — CTA sees History only; Admin/Carrier can Reopen closed exceptions */}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      onClick={() => setHistoryExc(exc)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 6,
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#334155',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      History ({Array.isArray(exc.audit_logs) ? exc.audit_logs.length : 0})
                    </button>

                    {!isAnalystOnly && (exc.status === 'RESOLVED' || exc.status === 'CLOSED') && (
                      <button
                        onClick={async () => {
                          const expectation = window.prompt('Enter your expectation to reopen this exception for new AI analysis:');
                          if (!expectation || !expectation.trim()) return;
                          const res = await api.reopenException(exc.id, expectation.trim());
                          if (res.ok) {
                            showToast('Exception reopened with expectation; CTA & Admin can now run fresh AI analysis.', 'info');
                            loadExceptions();
                          } else {
                            showToast(res.data?.detail || 'Failed to reopen exception.', 'error');
                          }
                        }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: '1px solid #FCA5A5',
                          background: '#FEF2F2',
                          color: '#991B1B',
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Reopen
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
      {activeModal === 'ai' && (() => {
        const dynamicModelLabel = activeAiConfig?.ollama_model
          ? `${activeAiConfig.ollama_model}${activeAiConfig.model_engine ? ` (${activeAiConfig.model_engine})` : ''}`
          : (activeAiConfig?.model_engine || 'Configured AI Engine');
        const isLocal = (activeAiConfig?.provider || 'ollama') === 'ollama';
        return (
        <Modal
          isOpen={activeModal === 'ai'}
          onClose={() => {
            if (loaderIntervalRef.current) clearInterval(loaderIntervalRef.current);
            setActiveModal(null);
          }}
          title={`AI Diagnostics & Recovery Playbook (${dynamicModelLabel})`}
          maxWidth={840}
        >
          {loaderProgress < 100 && !aiAnalysis ? (
            <ProgressiveLoader
              progress={loaderProgress}
              currentStep={loaderStep}
              elapsedSeconds={elapsedSeconds}
              modelName={dynamicModelLabel}
              footerNote={
                isLocal
                  ? 'Running offline neural inference locally. No proprietary shipment telematics leave your network boundary.'
                  : `Running cloud neural inference via ${activeAiConfig?.model_engine || activeAiConfig?.provider || 'configured LLM provider'}.`
              }
            />
          ) : aiAnalysis ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Carrier Alternative Requirement Banner (when re-analyzed per carrier request) */}
              {aiAnalysis.carrier_reopen_expectation && (
                <div style={{ background: '#FFFBEB', padding: '10px 14px', borderRadius: 8, border: '1px solid #FDE68A', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 800, color: '#92400E', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Tailored to Carrier Alternative Requirement
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: '#78350F', marginTop: 2 }}>
                      &ldquo;{aiAnalysis.carrier_reopen_expectation}&rdquo;
                    </div>
                  </div>
                  <span style={{ fontSize: 10.5, fontWeight: 800, color: '#92400E', background: '#FEF3C7', padding: '3px 8px', borderRadius: 999, border: '1px solid #FCD34D', whiteSpace: 'nowrap' }}>
                    Carrier Constraint Active
                  </span>
                </div>
              )}

              {/* 2-Column Executive Summary: Root Cause (Left) + Recommended Solution (Right) */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 10.5, fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Root Cause Attribution
                    </span>
                    <span style={{ fontSize: 10.5, fontWeight: 800, color: '#166534', background: '#DCFCE7', padding: '2px 8px', borderRadius: 999 }}>
                      {aiAnalysis.confidence ? (aiAnalysis.confidence * 100).toFixed(0) + '% Conf.' : '94% Conf.'}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', lineHeight: 1.45 }}>
                    {aiAnalysis.primary_cause}
                  </div>
                  {Array.isArray(aiAnalysis.contributing_factors) && aiAnalysis.contributing_factors.length > 0 && (
                    <ul style={{ margin: '2px 0 0', paddingLeft: 16, fontSize: 11.5, color: '#475569', borderTop: '1px solid #E2E8F0', paddingTop: 6 }}>
                      {aiAnalysis.contributing_factors.map((f, i) => (
                        <li key={i} style={{ marginBottom: 2 }}>{f}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div style={{ background: 'linear-gradient(135deg, #EFF6FF 0%, #F8FAFC 100%)', padding: '14px 16px', borderRadius: 10, border: '1px solid #BFDBFE', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10.5, fontWeight: 800, color: '#1E40AF', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Recommended: {aiAnalysis.primary_strategy || 'RECOVERY'}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#1E3A8A', background: '#DBEAFE', padding: '2px 8px', borderRadius: 999 }}>
                        {formatCurrency(aiAnalysis.estimated_cost_usd || 0, aiAnalysis.currency || 'INR')}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#1E40AF', background: '#FFFFFF', padding: '2px 8px', borderRadius: 999, border: '1px solid #BFDBFE' }}>
                        {aiAnalysis.estimated_recovery_hours || 2.5}h{aiAnalysis.route_distance_km ? ` • ${aiAnalysis.route_distance_km} km` : ''}
                      </span>
                    </div>
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1E3A8A', lineHeight: 1.45 }}>
                    {aiAnalysis.suggested_playbook}
                  </div>
                  {aiAnalysis.alternative_summary && (
                    <div style={{ fontSize: 11.5, color: '#3730A3', borderTop: '1px solid #BFDBFE', paddingTop: 6, marginTop: 'auto' }}>
                      <strong>Secondary Option ({aiAnalysis.alternative_strategy}):</strong> {aiAnalysis.alternative_summary} ({formatCurrency(aiAnalysis.alternative_cost_usd || 0, aiAnalysis.currency || 'INR')})
                    </div>
                  )}
                </div>
              </div>

              {/* Telemetry Corroboration Strip */}
              {aiAnalysis.telemetry_summary && (
                <div style={{ background: '#F8FAFC', padding: '8px 12px', borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 11.5, color: '#334155', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ color: '#475569', fontSize: 10.5, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Telemetry Corroboration:</strong>
                  <span>{aiAnalysis.telemetry_summary}</span>
                </div>
              )}

              {/* Dynamic Route, Fuel & Statutory Cost Breakdown */}
              {aiAnalysis.cost_breakdown?.breakdown?.length > 0 && (
                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase' }}>
                      Dynamic Cost Breakdown ({aiAnalysis.currency || 'INR'})
                    </span>
                    <span style={{ fontSize: 11, color: '#475569' }}>
                      {aiAnalysis.route_distance_km ? `${aiAnalysis.route_distance_km} km` : ''}
                      {aiAnalysis.fuel_rate_per_liter ? ` • Diesel ${formatCurrency(aiAnalysis.fuel_rate_per_liter, aiAnalysis.currency || 'INR')}/L` : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {aiAnalysis.cost_breakdown.breakdown.map((item, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: '#334155', borderBottom: '1px dashed #E2E8F0', paddingBottom: 3 }}>
                        <span>
                          {item.label}
                          {item.assumption_note ? <span style={{ color: '#64748B', marginLeft: 6 }}>({item.assumption_note})</span> : null}
                        </span>
                        <span style={{ fontWeight: 700 }}>
                          {item.amount != null ? formatCurrency(item.amount, item.currency || aiAnalysis.currency || 'INR') : 'Rate Required'}
                        </span>
                      </div>
                    ))}
                  </div>
                  {aiAnalysis.compliance_checks?.length > 0 && (
                    <div style={{ marginTop: 4, paddingTop: 6, borderTop: '1px solid #CBD5E1', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 800, color: '#0F766E', textTransform: 'uppercase' }}>
                        Regional Statutory &amp; Legal Compliance
                      </span>
                      {aiAnalysis.compliance_checks.map((chk, i) => (
                        <div key={i} style={{ fontSize: 11, color: '#115E59' }}>• {chk}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Current Route vs. Alternative Route Options */}
              {aiAnalysis.route_plan && (
                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #CBD5E1', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase' }}>
                      Route Comparison (Current vs. Alternative Corridors for Carrier)
                    </span>
                  </div>

                  {/* Current Route */}
                  {aiAnalysis.route_plan.current_route && (
                    <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 8, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 10, fontWeight: 800, background: '#DC2626', color: '#FFFFFF', padding: '2px 7px', borderRadius: 9999 }}>
                            CURRENT ROUTE
                          </span>
                          <strong style={{ fontSize: 12, color: '#7F1D1D' }}>
                            {aiAnalysis.route_plan.current_route.origin} &rarr; {aiAnalysis.route_plan.current_route.destination}
                          </strong>
                        </div>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: '#B91C1C' }}>
                          {aiAnalysis.route_plan.current_route.status || 'DISRUPTED'} &bull; At: {aiAnalysis.route_plan.current_route.current_location}
                        </span>
                      </div>
                      {Array.isArray(aiAnalysis.route_plan.current_route.checkpoints) && aiAnalysis.route_plan.current_route.checkpoints.length > 0 && (
                        <div style={{ fontSize: 11, color: '#991B1B' }}>
                          Checkpoints: {aiAnalysis.route_plan.current_route.checkpoints.map((cp) => `${cp.event_code}${cp.location ? ` (${cp.location})` : ''}`).join(' → ')}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Alternative Routes */}
                  {Array.isArray(aiAnalysis.route_plan.alternative_routes) && aiAnalysis.route_plan.alternative_routes.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#334155' }}>
                        Alternative Routes Available for Carrier Selection:
                      </div>
                      {aiAnalysis.route_plan.alternative_routes.map((rt) => (
                        <div
                          key={rt.id}
                          style={{
                            background: rt.recommended ? '#F0FDF4' : '#FFFFFF',
                            border: `1px solid ${rt.recommended ? '#86EFAC' : '#E2E8F0'}`,
                            borderRadius: 8,
                            padding: '8px 12px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 3,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <strong style={{ fontSize: 12, color: '#0F172A' }}>{rt.route_name}</strong>
                              {rt.recommended && (
                                <span style={{ fontSize: 9.5, fontWeight: 800, background: '#16A34A', color: '#FFFFFF', padding: '1px 6px', borderRadius: 9999 }}>
                                  RECOMMENDED
                                </span>
                              )}
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 700, color: '#1E3A8A' }}>
                              +{rt.estimated_additional_hours}h &bull; Est. {formatCurrency(rt.estimated_cost_usd || 0, aiAnalysis.currency || aiAnalysis.regional_context?.operational_currency || 'INR')}
                            </span>
                          </div>
                          <div style={{ fontSize: 11.5, color: '#334155' }}>
                            <strong>Corridor:</strong> {rt.origin} &rarr; {rt.destination} ({rt.via})
                          </div>
                          {rt.notes && <div style={{ fontSize: 11, color: '#64748B' }}>{rt.notes}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Shipment, Driver, Vehicle, Delay & Route Parameters */}
              {aiAnalysis.shipment_parameters && (
                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                    <div><strong>Tracking #:</strong> {aiAnalysis.shipment_parameters.tracking_number || 'N/A'}</div>
                    <div><strong>Carrier:</strong> {aiAnalysis.shipment_parameters.carrier_name || 'N/A'} ({aiAnalysis.shipment_parameters.carrier_code || '-'})</div>
                    <div><strong>Mode:</strong> {aiAnalysis.shipment_parameters.transport_mode || 'ROAD'}</div>
                    <div><strong>Route:</strong> {aiAnalysis.shipment_parameters.origin_city || 'Origin'} &rarr; {aiAnalysis.shipment_parameters.destination_city || 'Dest'}</div>
                    <div><strong>Cargo:</strong> {aiAnalysis.shipment_parameters.total_packages || 1} pkg &bull; {aiAnalysis.shipment_parameters.total_weight_kg || 0} kg</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong>SLA Breach At:</strong>{' '}
                      <span>{aiAnalysis.exception_parameters?.sla_breach_at ? new Date(aiAnalysis.exception_parameters.sla_breach_at).toLocaleString() : 'N/A'}</span>
                      <SLACountdownTimer
                        inline
                        deadline={aiAnalysis.exception_parameters?.sla_breach_at || currentException?.sla_breach_at}
                        createdAt={currentException?.created_at}
                        severity={currentException?.severity}
                        status={currentException?.status}
                        isBreached={currentException?.is_sla_breached}
                        resolvedAt={currentException?.resolved_at}
                      />
                    </div>
                    <div><strong>Assigned Driver:</strong> {aiAnalysis.shipment_parameters.driver_details ? `${aiAnalysis.shipment_parameters.driver_details.name}${aiAnalysis.shipment_parameters.driver_details.contact ? ` (${aiAnalysis.shipment_parameters.driver_details.contact})` : ''}` : 'Not Assigned'}</div>
                    <div><strong>Assigned Vehicle:</strong> {aiAnalysis.shipment_parameters.vehicle_details ? `${aiAnalysis.shipment_parameters.vehicle_details.model || 'Unit'}${aiAnalysis.shipment_parameters.vehicle_details.plate_number ? ` (${aiAnalysis.shipment_parameters.vehicle_details.plate_number})` : ''}` : 'Not Assigned'}</div>
                    <div><strong>Est. Delay:</strong> {aiAnalysis.shipment_parameters.delay_hours || aiAnalysis.estimated_recovery_hours || 2} hr(s)</div>
                  </div>
                  {aiAnalysis.shipment_parameters.delay_reason && (
                    <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 6, color: '#334155' }}>
                      <strong>Delay Reason:</strong> {aiAnalysis.shipment_parameters.delay_reason}
                    </div>
                  )}
                  {Array.isArray(aiAnalysis.shipment_parameters.route_history) && aiAnalysis.shipment_parameters.route_history.length > 0 && (
                    <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 6 }}>
                      <strong>Transit Route Checkpoints ({aiAnalysis.shipment_parameters.route_history.length}):</strong>{' '}
                      <span style={{ color: '#475569' }}>
                        {aiAnalysis.shipment_parameters.route_history.map((ev) => `${ev.event_code}${ev.location ? ` (${ev.location})` : ''}`).join(' → ')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Integrated Financial Impact Assessment */}
              {aiAnalysis.financial_impact && (
                <div style={{ background: '#F0FDF4', padding: 12, borderRadius: 8, border: '1px solid #BBF7D0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 10.5 }}>
                    <span style={{ color: '#166534', fontWeight: 700 }}>
                      REGIONAL CONTEXT: {aiAnalysis.regional_context?.exception_country || 'IN'} ({aiAnalysis.currency || aiAnalysis.regional_context?.operational_currency || 'INR'}) &bull; {aiAnalysis.cost_source_type || 'ESTIMATE'}
                    </span>
                    <span style={{ padding: '2px 8px', borderRadius: 999, fontWeight: 700, background: aiAnalysis.is_verified ? '#DCFCE7' : '#FEF3C7', color: aiAnalysis.is_verified ? '#166534' : '#92400E' }}>
                      {aiAnalysis.is_verified ? 'Verified Rate' : 'Unverified / Pending Regional Rate'}
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 11.5 }}>
                    <div>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: 10, textTransform: 'uppercase' }}>Cargo at Risk</div>
                      <div style={{ fontWeight: 800, color: '#0F172A', fontSize: 13 }}>{formatCurrency(aiAnalysis.financial_impact.cargo_at_risk_usd || 0, aiAnalysis.currency || aiAnalysis.regional_context?.operational_currency || 'INR')}</div>
                    </div>
                    <div>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: 10, textTransform: 'uppercase' }}>SLA Penalty</div>
                      <div style={{ fontWeight: 800, color: '#B45309', fontSize: 13 }}>{formatCurrency(aiAnalysis.financial_impact.sla_penalty_exposure_usd || 0, aiAnalysis.currency || aiAnalysis.regional_context?.operational_currency || 'INR')}</div>
                    </div>
                    <div>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: 10, textTransform: 'uppercase' }}>Recovery Cost</div>
                      <div style={{ fontWeight: 800, color: '#1D4ED8', fontSize: 13 }}>{formatCurrency(aiAnalysis.financial_impact.estimated_recovery_cost_usd || 0, aiAnalysis.currency || aiAnalysis.regional_context?.operational_currency || 'INR')}</div>
                    </div>
                    <div>
                      <div style={{ color: '#166534', fontWeight: 700, fontSize: 10, textTransform: 'uppercase' }}>Total Exposure</div>
                      <div style={{ fontWeight: 800, color: '#DC2626', fontSize: 13 }}>{formatCurrency(aiAnalysis.financial_impact.total_financial_exposure_usd || 0, aiAnalysis.currency || aiAnalysis.regional_context?.operational_currency || 'INR')}</div>
                    </div>
                  </div>
                  {Array.isArray(aiAnalysis.data_limitations) && aiAnalysis.data_limitations.length > 0 && (
                    <div style={{ fontSize: 10.5, color: '#92400E', borderTop: '1px solid #BBF7D0', paddingTop: 4 }}>
                      {aiAnalysis.data_limitations[0]}
                    </div>
                  )}
                </div>
              )}

              {/* UC-03 Mandatory Quality Clearance Gate */}
              {currentException?.exception_type === 'TEMPERATURE_EXCURSION' && !currentException?.quality_cleared_at && (
                <div style={{ background: '#FEF2F2', padding: '10px 12px', borderRadius: 8, border: '1px solid #FECACA', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 11.5, color: '#991B1B' }}>
                    <strong>UC-03 Quality Clearance Required:</strong> Cold-chain excursion cannot be closed until authorized cargo disposition is recorded.
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.recordQualityClearance(currentException.id, { cargo_disposition: 'RELEASED', notes: 'Quality clearance approved via Control Tower' });
                      if (res?.ok) {
                        setCurrentException((prev) => ({ ...prev, quality_cleared_at: new Date().toISOString(), cargo_disposition: 'RELEASED' }));
                        loadExceptions();
                      }
                    }}
                    style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #DC2626', background: '#FFFFFF', color: '#DC2626', fontWeight: 700, fontSize: 11.5, cursor: 'pointer' }}
                  >
                    Record Quality Clearance
                  </button>
                </div>
              )}

              {/* TOPSIS Decision Ranking, Predictive & CBR Intelligence */}
              {aiAnalysis.intelligence && (
                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #CBD5E1', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 11.5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    <span style={{ fontWeight: 800, color: '#0F172A', fontSize: 11, textTransform: 'uppercase' }}>
                      Decision Intelligence (TOPSIS &bull; CBR &bull; Predictive)
                    </span>
                    <span style={{ color: '#475569', fontSize: 10.5 }}>
                      Delay Risk: {aiAnalysis.intelligence.risk_assessment?.delay_probability !== null && aiAnalysis.intelligence.risk_assessment?.delay_probability !== undefined ? `${Math.round(aiAnalysis.intelligence.risk_assessment.delay_probability * 100)}%` : 'N/A'} ({aiAnalysis.intelligence.risk_assessment?.probability_source}) &bull; Historical Cases: {aiAnalysis.intelligence.historical_cases?.length || 0}
                    </span>
                  </div>
                  {Array.isArray(aiAnalysis.intelligence.recovery_options) && aiAnalysis.intelligence.recovery_options.length > 0 && (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#475569', textAlign: 'left' }}>
                            <th style={{ padding: '4px 6px' }}>Rank</th>
                            <th style={{ padding: '4px 6px' }}>Recovery Option</th>
                            <th style={{ padding: '4px 6px' }}>Feasibility</th>
                            <th style={{ padding: '4px 6px' }}>Est. Cost</th>
                            <th style={{ padding: '4px 6px' }}>Duration</th>
                            <th style={{ padding: '4px 6px' }}>TOPSIS Score</th>
                          </tr>
                        </thead>
                        <tbody>
                          {aiAnalysis.intelligence.recovery_options
                            .slice()
                            .sort((a, b) => (a.rank || 99) - (b.rank || 99))
                            .map((opt) => (
                              <tr key={opt.option_id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                <td style={{ padding: '4px 6px', fontWeight: 700 }}>#{opt.rank || '-'}</td>
                                <td style={{ padding: '4px 6px', fontWeight: 600 }}>{opt.title}</td>
                                <td style={{ padding: '4px 6px' }}>{opt.feasibility?.status || 'FEASIBLE'}</td>
                                <td style={{ padding: '4px 6px' }}>{opt.estimated_cost !== null && opt.estimated_cost !== undefined ? formatCurrency(opt.estimated_cost, opt.currency || aiAnalysis.currency || aiAnalysis.regional_context?.operational_currency || 'INR') : 'Rate Required'}</td>
                                <td style={{ padding: '4px 6px' }}>{opt.estimated_duration_hours ?? '-'}h</td>
                                <td style={{ padding: '4px 6px', fontWeight: 700, color: '#1D4ED8' }}>{opt.topsis_score !== null && opt.topsis_score !== undefined ? opt.topsis_score.toFixed(3) : '-'}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!currentException?.id) return;
                        await api.submitAnalysisFeedback(currentException.id, {
                          confirmed_root_cause: aiAnalysis.primary_cause,
                          selected_option_id: aiAnalysis.intelligence?.topsis_ranking?.ranked_options?.[0]?.option_id || 'OPT-1',
                          outcome_verified: false,
                        });
                        showToast('Root cause confirmation & decision feedback saved.', 'success');
                      }}
                      style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #2563EB', background: '#EFF6FF', color: '#1D4ED8', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Confirm Root Cause &amp; Log Feedback
                    </button>
                  </div>
                </div>
              )}

              {/* Integrated Carrier SLA Claim */}
              <div style={{ background: '#FFFBEB', padding: '10px 12px', borderRadius: 8, border: '1px solid #FDE68A', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ fontSize: 12, color: '#92400E' }}>
                  <strong>Carrier SLA Claim:</strong>{' '}
                  {aiAnalysis.sla_claim?.claim_filed
                    ? `Filed (${aiAnalysis.sla_claim.claim_number} — ${aiAnalysis.sla_claim.status}, $${Number(aiAnalysis.sla_claim.claimed_amount_usd || 0).toLocaleString()})`
                    : 'Eligible under active SLA policy'}
                </div>
                {!aiAnalysis.sla_claim?.claim_filed && currentException && (
                  <button
                    type="button"
                    onClick={() => handleAutoCreateClaim(currentException)}
                    style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid #D97706', background: '#FFFFFF', color: '#92400E', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <Scale size={12} />
                    <span>Generate Carrier SLA Claim</span>
                  </button>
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
              {(() => {
                const st = (currentException?.status || '').toUpperCase();
                const canProposeOrReanalyze = ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'UNDER_ANALYSIS', 'REOPENED', 'ESCALATED'].includes(st);
                const isAwaitingCarrier = ['AWAITING_CARRIER_RESPONSE', 'AWAITING_CARRIER_ACTION', 'SOLUTION_PROPOSED'].includes(st);
                return (
              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                {isAwaitingCarrier && (
                  <span style={{ marginRight: 'auto', fontSize: 11.5, fontWeight: 600, color: '#B45309', background: '#FEF3C7', padding: '5px 10px', borderRadius: 6, border: '1px solid #FDE68A' }}>
                    Awaiting Carrier Response — Reanalysis &amp; re-dispatch unlock if the carrier requests an alternative solution.
                  </span>
                )}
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
                {currentException && canProposeOrReanalyze && (
                  <button
                    type="button"
                    disabled={sendingRecovery}
                    onClick={() => handleRunAiDiagnostics(currentException, true)}
                    style={{
                      padding: '8px 16px',
                      borderRadius: 6,
                      border: '1px solid #C7D2FE',
                      background: '#EEF2FF',
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: '#1E40AF',
                      cursor: sendingRecovery ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <RefreshCw size={13} />
                    <span>Reanalyze</span>
                  </button>
                )}
                {currentException && canProposeOrReanalyze && (
                <button
                  disabled={sendingRecovery}
                  onClick={async () => {
                    if (!currentException) return;
                    setSendingRecovery(true);
                    try {
                      const ship = availableShipments.find((s) => s.id === currentException.shipment_id);
                      const routeLines = aiAnalysis.route_plan
                        ? `\n\nCurrent Route: ${aiAnalysis.route_plan.current_route?.origin} -> ${aiAnalysis.route_plan.current_route?.destination} (Status: ${aiAnalysis.route_plan.current_route?.status})\nAlternative Routes:\n${(aiAnalysis.route_plan.alternative_routes || []).map((r, i) => `${i + 1}. ${r.route_name}: ${r.origin} -> ${r.destination} via ${r.via} (+${r.estimated_additional_hours}h)`).join('\n')}`
                        : '';
                      const res = await api.smartProposeRecovery({
                        exception_id: currentException.id,
                        plan_type: aiAnalysis.primary_strategy || 'VEHICLE_REPLACEMENT',
                        carrier_code: ship?.carrier_code || 'BD-001',
                        carrier_name: ship?.carrier_name || currentException.carrier_name || 'Blue Dart',
                        estimated_cost: Number(aiAnalysis.estimated_cost_usd) || 0,
                        estimated_recovery_hours: Number(aiAnalysis.estimated_recovery_hours) || 2.0,
                        instructions: `${aiAnalysis.primary_cause}\n\nRecommended Solution: ${aiAnalysis.suggested_playbook}${routeLines}`,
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
                )}
              </div>
                );
              })()}
            </div>
          ) : null}
        </Modal>
        );
      })()}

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
                <CustomSelect
                  value={reportForm.shipment_id}
                  onChange={(e) => setReportForm({ ...reportForm, shipment_id: e.target.value })}
                  placeholder="No shipments available"
                  options={availableShipments.map((s) => ({
                    value: s.id,
                    label: `${s.tracking_number || s.external_reference || s.id.slice(0, 8)} (${s.status})`,
                  }))}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Disruption Severity *
                </label>
                <CustomSelect
                  value={reportForm.severity}
                  onChange={(e) => setReportForm({ ...reportForm, severity: e.target.value })}
                  options={[
                    { value: 'CRITICAL', label: 'CRITICAL (SLA 2h)' },
                    { value: 'HIGH', label: 'HIGH (SLA 4h)' },
                    { value: 'MEDIUM', label: 'MEDIUM (SLA 12h)' },
                    { value: 'LOW', label: 'LOW (SLA 24h)' },
                  ]}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Disruption Category
                {allowedSlaMeta.has_carrier_sla && (
                  <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 600, color: '#0369A1' }}>
                    (Scoped to {allowedSlaMeta.carrier_name} SLA)
                  </span>
                )}
              </label>
              <CustomSelect
                value={reportForm.exception_type}
                onChange={(e) => setReportForm({ ...reportForm, exception_type: e.target.value })}
                options={
                  allowedExceptionOptions.length > 0
                    ? allowedExceptionOptions
                    : [
                        { value: 'VEHICLE_BREAKDOWN', label: 'Mechanical Tractor / Reefer Breakdown' },
                        { value: 'DELAY', label: 'Highway Closure / Transit Delay' },
                        { value: 'ROUTE_DEVIATION', label: 'Unauthorized Route Deviation' },
                        { value: 'WEATHER_DISRUPTION', label: 'Extreme Weather / Flash Flood' },
                      ]
                }
                style={{ width: '100%', height: 36, fontSize: 12 }}
              />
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

      {/* Modal: Analyst Recommend Action */}
      <Modal
        isOpen={!!recommendExc}
        onClose={() => setRecommendExc(null)}
        title={`Recommend Corrective Action — ${recommendExc?.title || ''}`}
        maxWidth={540}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!recommendExc) return;
            const res = await api.recommendExceptionAction(recommendExc.id, {
              root_cause: recommendForm.root_cause.trim(),
              recommended_action: recommendForm.recommended_action.trim(),
              notes: recommendForm.notes.trim() || null,
              move_to_awaiting_carrier: true,
            });
            if (res.ok) {
              showToast('Corrective action recommended & sent to Carrier!', 'success');
              setRecommendExc(null);
              loadExceptions();
            } else {
              showToast(res.error || 'Failed to recommend action.', 'error');
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Root Cause *</label>
            <textarea required rows={2} value={recommendForm.root_cause} onChange={(e) => setRecommendForm({ ...recommendForm, root_cause: e.target.value })} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Recommended Corrective Action *</label>
            <textarea required rows={3} value={recommendForm.recommended_action} onChange={(e) => setRecommendForm({ ...recommendForm, recommended_action: e.target.value })} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Additional Instructions</label>
            <input value={recommendForm.notes} onChange={(e) => setRecommendForm({ ...recommendForm, notes: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={() => setRecommendExc(null)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}>Cancel</button>
            <button type="submit" style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1D4ED8', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Send Recommendation to Carrier</button>
          </div>
        </form>
      </Modal>

      {/* Modal: Exception Full Audit History */}
      <Modal
        isOpen={!!historyExc}
        onClose={() => setHistoryExc(null)}
        title={`Exception Activity History — ${historyExc?.title || ''}`}
        maxWidth={680}
      >
        {historyExc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {historyExc.recommended_action && (() => {
              const raw = String(historyExc.recommended_action);
              const tokens = raw
                .replace(/\s+(Recommended Solution:|Current Route:|Alternative Routes:|Alternative Option\s*\([^)]*\):|Carrier Dispatch Notes:|Selected Route:)/g, '\n$1')
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);

              return (
                <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderLeft: '4px solid #2563EB', borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                  <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#1E40AF' }}>
                    Recommended Action &amp; Dispatch Summary
                  </div>
                  {tokens.map((line, i) => {
                    const isSelected = line.startsWith('Selected Route:');
                    const isCurrent = line.startsWith('Current Route:');
                    const isAltRoutes = line.startsWith('Alternative Routes:');
                    const isAltOpt = line.startsWith('Alternative Option');
                    const isNotes = line.startsWith('Carrier Dispatch Notes:');
                    const isSolution = line.startsWith('Recommended Solution:');

                    if (isSelected) {
                      return (
                        <div key={i} style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: 6, padding: '6px 10px', fontSize: 12, color: '#065F46' }}>
                          <strong>Selected Route:</strong> {line.replace(/^Selected Route:\s*/, '')}
                        </div>
                      );
                    }
                    if (isCurrent) {
                      return (
                        <div key={i} style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 6, padding: '6px 10px', fontSize: 12, color: '#991B1B' }}>
                          <strong>Current Route:</strong> {line.replace(/^Current Route:\s*/, '')}
                        </div>
                      );
                    }
                    if (isAltRoutes) {
                      const items = line.replace(/^Alternative Routes:\s*/, '').split(/\s+(?=\d+\.\s+)/).filter(Boolean);
                      return (
                        <div key={i} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 6, padding: '8px 10px', fontSize: 11.5, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <strong style={{ color: '#0F172A' }}>Alternative Routes:</strong>
                          {items.map((rt, rIdx) => (
                            <div key={rIdx} style={{ paddingLeft: 8, borderLeft: '2px solid #CBD5E1' }}>{rt}</div>
                          ))}
                        </div>
                      );
                    }
                    if (isAltOpt || isNotes || isSolution) {
                      const idx = line.indexOf(':');
                      const lbl = idx > 0 ? line.slice(0, idx + 1) : '';
                      const val = idx > 0 ? line.slice(idx + 1).trim() : line;
                      return (
                        <div key={i} style={{ fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                          {lbl && <strong style={{ color: '#0F172A' }}>{lbl} </strong>}
                          <span>{val}</span>
                        </div>
                      );
                    }
                    return (
                      <div key={i} style={{ fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                        {line}
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#64748B' }}>
                Audit Timeline ({(historyExc.audit_logs || []).length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                {(historyExc.audit_logs || []).length === 0 ? (
                  <div style={{ fontSize: 12, color: '#94A3B8', padding: '16px 0', textAlign: 'center' }}>No audit entries recorded yet.</div>
                ) : (
                  (historyExc.audit_logs || []).map((lg, idx) => {
                    const act = String(lg.action || '').toUpperCase();
                    const borderAccent = act.includes('ACCEPT') || act.includes('RESOLV') || act.includes('EARLY')
                      ? '#10B981'
                      : act.includes('BREACH') || act.includes('FAIL') || act.includes('REJECT')
                        ? '#EF4444'
                        : '#3B82F6';
                    return (
                      <div key={lg.id || idx} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderLeft: `3px solid ${borderAccent}`, borderRadius: 8, padding: '10px 12px', fontSize: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                          <span>
                            <strong style={{ color: '#0F172A' }}>{(lg.action || '').replace(/_/g, ' ')}</strong>
                            {lg.actor_name && <span style={{ color: '#64748B' }}> &bull; {lg.actor_name} ({lg.actor_role || 'User'})</span>}
                          </span>
                          <span style={{ color: '#64748B', fontSize: 11, whiteSpace: 'nowrap' }}>
                            {lg.created_at ? new Date(lg.created_at).toLocaleString() : ''}
                          </span>
                        </div>
                        {lg.comment && <div style={{ color: '#475569', lineHeight: 1.45 }}>{lg.comment}</div>}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 6, borderTop: '1px solid #F1F5F9' }}>
              <button type="button" onClick={() => setHistoryExc(null)} style={{ padding: '8px 18px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Close</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
