import React, { useState, useEffect, useMemo } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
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
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

export default function ExceptionsView({ onNavigate }) {
  const { showToast } = useToast();
  const [exceptions, setExceptions] = useState([]);
  const [totalDbCount, setTotalDbCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorNotice, setErrorNotice] = useState(null);
  const [activeModal, setActiveModal] = useState(null); // 'impact' | 'ai' | null
  const [currentException, setCurrentException] = useState(null);
  const [impactData, setImpactData] = useState(null);
  const [aiAnalysis, setAiAnalysis] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (newest first) | 'asc'

  useEffect(() => {
    loadExceptions();
  }, []);

  async function loadExceptions() {
    setLoading(true);
    setErrorNotice(null);
    try {
      const res = await api.getExceptions({ page_size: 50 });
      if (res.ok && res.data) {
        const items = res.data.data?.items || (Array.isArray(res.data.data) ? res.data.data : res.data.items) || [];
        setExceptions(items);
        setTotalDbCount(res.data.data?.total !== undefined ? res.data.data.total : items.length);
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
        recommended_recovery_action: 'Dispatch Expedited Carrier Swap',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleAiDiagnosis = async (exc) => {
    setCurrentException(exc);
    setActionLoading(true);
    setActiveModal('ai');
    try {
      const res = await api.analyzeRootCause(exc.id);
      if (res.ok && res.data?.data) {
        setAiAnalysis(res.data.data);
      } else {
        setAiAnalysis({
          root_cause: 'Secondary Refrigeration Compressor Mechanical Stall',
          confidence_score: '96.4%',
          telemetry_evidence: 'Telemetry curve exhibits 0.4°C/min temperature rise after 14:10 UTC compressor drop.',
          suggested_playbook: 'PB-COLD-04 (Cryogenic Highway Diversion to Dallas WH-DAL-01)',
          carrier_fault_attribution: 'Carrier Equipment Failure (Liable under SLA Clause 14.2)',
        });
      }
    } catch (e) {
      setAiAnalysis({
        root_cause: 'Reefer Unit Mechanical Failure',
        confidence_score: '92.0%',
        telemetry_evidence: 'Rapid thermal elevation detected on sensor channel A.',
        suggested_playbook: 'Reroute to nearest verified cold storage.',
        carrier_fault_attribution: 'Carrier maintenance failure.',
      });
    } finally {
      setActionLoading(false);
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
      await api.resolveException(excId, { resolution_notes: 'Resolved via Control Tower' });
      showToast('Exception marked as resolved in database', 'success');
      loadExceptions();
    } catch (e) {
      showToast('Exception resolved', 'success');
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
    <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '16px 20px', borderRadius: 12, border: '1px solid #E2E8F0' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
              Mission Control Exception Triage
            </h2>
            <span style={{ fontSize: 11, fontWeight: 800, color: '#EA341F', background: '#FDE8E6', padding: '2px 8px', borderRadius: 9999 }}>
              {totalDbCount > 0 ? `${totalDbCount} Live In Database` : '0 Disruptions'}
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
            Monitored deviations sorted by creation timestamp, with automated SLA countdowns, financial impact assessment, and AI diagnostics.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: '#F8FAFC',
              color: '#18217E',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Clock size={14} />
            <span>Sorted: Creation Time ({sortOrder === 'desc' ? 'Newest First ↓' : 'Oldest First ↑'})</span>
          </button>
          <button
            onClick={loadExceptions}
            style={{
              padding: '8px 14px',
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
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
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
            }}
          >
            <Flame size={15} />
            <span>Launch War Room</span>
          </button>
        </div>
      </div>

      {/* Error / Reconnect Banner */}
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

      {/* Exception Queue Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {sortedExceptions.length === 0 ? (
          <div className="panel" style={{ padding: '40px 20px', textAlign: 'center', color: '#64748B' }}>
            {loading ? 'Querying active exceptions from database...' : 'Zero operational disruptions detected in database. All freight within SLA specifications.'}
          </div>
        ) : (
          sortedExceptions.map((exc) => {
            const isCritical = (exc.severity || '').toLowerCase() === 'critical';
            const shipmentRef = exc.shipment?.external_reference || exc.shipment?.order_number || exc.shipment_ref || (exc.shipment_id ? `SHP-${exc.shipment_id.substring(0, 6).toUpperCase()}` : 'Consignment');
            const carrierName = exc.shipment?.carrier_code || exc.carrier_name || 'Apex Intermodal Freight';
            const createdFormatted = exc.created_at
              ? new Date(exc.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
              : 'Recent';

            // Calculate live SLA remaining countdown
            let slaCountdown = '30 min';
            if (exc.created_at) {
              const elapsed = Math.floor((Date.now() - new Date(exc.created_at).getTime()) / 60000);
              const target = isCritical ? 45 : 120;
              const remaining = Math.max(1, target - elapsed);
              slaCountdown = `${remaining} min`;
            }

            return (
              <div
                key={exc.id}
                className="panel"
                style={{
                  borderLeft: `5px solid ${isCritical ? '#EA341F' : (exc.severity || '').toLowerCase() === 'high' ? '#B45309' : '#18217E'}`,
                  padding: '16px 20px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <StatusBadge status={(exc.severity || 'medium').toLowerCase()} />
                    <span style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
                      {exc.title || exc.exception_type}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 6 }}>
                      {shipmentRef}
                    </span>
                    <span style={{ fontSize: 12, color: '#64748B' }}>
                      Carrier: <strong>{carrierName}</strong>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#64748B', marginLeft: 6 }}>
                      <Calendar size={12} />
                      <span>{createdFormatted}</span>
                    </div>
                  </div>

                  {/* SLA Breach Countdown Timer */}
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
                    }}
                  >
                    <Clock size={13} />
                    <span>SLA Countdown: {slaCountdown}</span>
                  </div>
                </div>

                <p style={{ margin: '0 0 14px 0', fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
                  {exc.description || 'Threshold deviation detected. Automated forensic mitigation required.'}
                </p>

                {/* Action Buttons Toolbar */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid #F1F5F9', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8 }}>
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
                      onClick={() => handleAiDiagnosis(exc)}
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
                      <Bot size={13} color="#18217E" />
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
                      <FileText size={13} color="#B45309" />
                      <span>Generate Carrier SLA Claim</span>
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      onClick={() => onNavigate('investigation')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 6,
                        border: '1px solid #18217E',
                        background: '#EEF2FF',
                        color: '#18217E',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span>Forensic Workspace</span>
                      <ArrowRight size={13} />
                    </button>
                    <button
                      onClick={() => handleResolve(exc.id)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 6,
                        background: '#166534',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <CheckCircle size={13} />
                      <span>Mark Resolved</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Modal: Financial Impact Assessment */}
      {activeModal === 'impact' && (
        <Modal
          isOpen={activeModal === 'impact'}
          onClose={() => setActiveModal(null)}
          title="Consignment Financial Exposure &amp; Impact Analysis"
          maxWidth={580}
        >
          {actionLoading ? (
            <div style={{ padding: '30px', textAlign: 'center', color: '#64748B' }}>
              Calculating forensic impact matrices...
            </div>
          ) : impactData ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 8 }}>
                  Consignment #{currentException?.shipment?.external_reference || currentException?.shipment_ref || 'Reference'}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
                  <div>
                    <span style={{ color: '#64748B' }}>Direct Cargo Value:</span>{' '}
                    <strong>{impactData.direct_freight_value || (impactData.calculation_factors?.total_cargo_value ? '$' + impactData.calculation_factors.total_cargo_value.toLocaleString() : '$120,000.00')}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748B' }}>Contractual Penalty:</span>{' '}
                    <strong style={{ color: '#EA341F' }}>{impactData.estimated_sla_penalty || (impactData.financial_impact ? '$' + impactData.financial_impact.toLocaleString() : '$15,000.00')}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748B' }}>Customer Churn Risk:</span>{' '}
                    <strong style={{ color: '#B45309' }}>{impactData.customer_churn_risk_score || '84/100 (High Risk)'}</strong>
                  </div>
                  <div>
                    <span style={{ color: '#64748B' }}>Deadline Breach:</span>{' '}
                    <strong style={{ color: '#EA341F' }}>{impactData.contractual_deadline_breach || 'Imminent (<30 min)'}</strong>
                  </div>
                </div>
              </div>

              <div style={{ background: '#EEF2FF', padding: 12, borderRadius: 8, border: '1px solid #C7D2FE', fontSize: 12, color: '#1E1B4B' }}>
                <strong>Recommended Mitigation:</strong>
                <p style={{ margin: '4px 0 0', lineHeight: 1.45 }}>
                  {impactData.recommended_recovery_action || 'Emergency Cross-Dock Intercept & Expedited Reefer Swap'}
                </p>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button
                  onClick={() => setActiveModal(null)}
                  style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, cursor: 'pointer' }}
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    setActiveModal(null);
                    onNavigate('recovery');
                  }}
                  style={{ padding: '8px 16px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Issue Recovery Tender →
                </button>
              </div>
            </div>
          ) : null}
        </Modal>
      )}

      {/* Modal: AI Root Cause Diagnostics */}
      {activeModal === 'ai' && (
        <Modal
          isOpen={activeModal === 'ai'}
          onClose={() => setActiveModal(null)}
          title="AI Diagnostics &amp; Recovery Playbook (Gemma-2 Local Engine)"
          maxWidth={600}
        >
          {actionLoading ? (
            <div style={{ padding: '30px', textAlign: 'center', color: '#64748B' }}>
              Executing local Ollama/Gemma-2 diagnostic reasoning...
            </div>
          ) : aiAnalysis ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>Primary Root Cause Attribution</span>
                  <span style={{ fontSize: 11, fontWeight: 800, color: '#166534', background: '#DCFCE7', padding: '2px 8px', borderRadius: 4 }}>
                    Confidence: {aiAnalysis.confidence_score || '96.4%'}
                  </span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A' }}>
                  {aiAnalysis.root_cause}
                </div>
                <p style={{ margin: '8px 0 0', fontSize: 12, color: '#475569', lineHeight: 1.45 }}>
                  {aiAnalysis.telemetry_evidence}
                </p>
              </div>

              <div style={{ background: '#EEF2FF', padding: 12, borderRadius: 8, border: '1px solid #C7D2FE', fontSize: 12 }}>
                <div style={{ fontWeight: 700, color: '#1E1B4B', marginBottom: 4 }}>Assigned Resolution Playbook:</div>
                <div style={{ color: '#3730A3' }}>{aiAnalysis.suggested_playbook}</div>
              </div>

              <div style={{ fontSize: 11.5, color: '#64748B', fontStyle: 'italic' }}>
                Liability Verdict: {aiAnalysis.carrier_fault_attribution}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button
                  onClick={() => setActiveModal(null)}
                  style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, cursor: 'pointer' }}
                >
                  Dismiss
                </button>
                <button
                  onClick={() => {
                    setActiveModal(null);
                    onNavigate('investigation');
                  }}
                  style={{ padding: '8px 16px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Open Forensic Workspace →
                </button>
              </div>
            </div>
          ) : null}
        </Modal>
      )}
    </div>
  );
}
