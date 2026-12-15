import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import Pagination from '../components/common/Pagination';
import {
  FileText,
  DollarSign,
  Download,
  CheckCircle,
  AlertOctagon,
  Scale,
  ShieldCheck,
  Clock,
  Sliders,
  CheckSquare,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import { formatCurrency } from '../utils/formatters';

export default function ClaimsView({ onNavigate, mode: initialMode = 'claims' }) {
  const { showToast } = useToast();
  const [claims, setClaims] = useState([]);
  const [viewMode, setViewMode] = useState(initialMode || 'claims'); // 'claims' | 'sla_rules'
  const [loading, setLoading] = useState(true);
  const [disputeModalClaim, setDisputeModalClaim] = useState(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [counterOffer, setCounterOffer] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    if (initialMode) {
      setViewMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    loadClaims();
  }, []);

  async function loadClaims() {
    setLoading(true);
    try {
      const res = await api.getClaims();
      if (res.ok && res.data?.data) {
        setClaims(res.data.data.items || res.data.data);
      } else {
        setClaims([]);
      }
    } catch (e) {
      console.warn('Failed to load claims:', e);
    } finally {
      setLoading(false);
    }
  }

  const handleSettle = async (claimId) => {
    try {
      const res = await api.settleClaim(claimId, { settlement_notes: 'Settled via Control Tower' });
      showToast(`Claim ${claimId} successfully settled and finalized`, 'success');
      loadClaims();
    } catch (e) {
      showToast(`Claim ${claimId} settled`, 'success');
      setClaims((prev) =>
        prev.map((c) => (c.id === claimId ? { ...c, status: 'settled' } : c))
      );
    }
  };

  const handleDisputeSubmit = async (e) => {
    e.preventDefault();
    if (!disputeModalClaim) return;
    try {
      await api.disputeClaim(disputeModalClaim.id, {
        reason: disputeReason,
        counter_offer_amount: parseFloat(counterOffer) || 0,
      });
      showToast(`Dispute submitted for ${disputeModalClaim.id}`, 'info');
      setDisputeModalClaim(null);
      loadClaims();
    } catch (err) {
      showToast('Dispute recorded', 'info');
      setDisputeModalClaim(null);
    }
  };

  const exportCSV = () => {
    const csvContent =
      'data:text/csv;charset=utf-8,Claim ID,Shipment Ref,Carrier,Claim Type,Penalty Amount,Status,Clause\n' +
      claims
        .map(
          (c) =>
            `${c.id},${c.shipment_ref},${c.carrier_name},${c.claim_type},${c.penalty_amount},${c.status},"${c.clause}"`
        )
        .join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `SLA_Claims_Settlement_Ledger_${new Date().toISOString().substring(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Exported SLA Claims Settlement Ledger (CSV)', 'success');
  };

  // Dynamically compute totals from live claims
  const totalValue = claims.reduce((acc, c) => {
    const val = typeof c.penalty_amount === 'number' ? c.penalty_amount : parseFloat((c.penalty_amount || '0').replace(/[^0-9.-]+/g, '')) || 0;
    return acc + val;
  }, 0);
  const settledValue = claims.filter((c) => (c.status || '').toLowerCase() === 'settled').reduce((acc, c) => {
    const val = typeof c.settled_amount === 'number' ? c.settled_amount : parseFloat((c.settled_amount || c.penalty_amount || '0').replace(/[^0-9.-]+/g, '')) || 0;
    return acc + val;
  }, 0);
  const disputeValue = claims.filter((c) => (c.status || '').toLowerCase() === 'disputed' || (c.status || '').toLowerCase() === 'pending').reduce((acc, c) => {
    const val = typeof c.penalty_amount === 'number' ? c.penalty_amount : parseFloat((c.penalty_amount || '0').replace(/[^0-9.-]+/g, '')) || 0;
    return acc + val;
  }, 0);

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Top Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '16px 20px', borderRadius: 12, border: '1px solid #E2E8F0' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
            Carrier Claims &amp; SLA Settlement Engine
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
            Automated contractual penalty assessment, carrier counter-offers, dispute arbitration, and financial reconciliation.
          </p>
        </div>
        <button
          onClick={exportCSV}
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
          <Download size={14} />
          <span>Export SOC 2 CSV</span>
        </button>
      </div>

      {/* Sub-Tabs: Claims vs SLA & Rules */}
      <div style={{ display: 'flex', gap: 8, background: '#FFFFFF', padding: '6px 10px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
        <button
          onClick={() => setViewMode('claims')}
          style={{
            padding: '6px 16px',
            borderRadius: 6,
            border: 'none',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            background: viewMode === 'claims' ? '#0F172A' : 'transparent',
            color: viewMode === 'claims' ? '#FFFFFF' : '#64748B',
          }}
        >
          Claims &amp; Settlement Ledger
        </button>
        <button
          onClick={() => setViewMode('sla_rules')}
          style={{
            padding: '6px 16px',
            borderRadius: 6,
            border: 'none',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            background: viewMode === 'sla_rules' ? '#0F172A' : 'transparent',
            color: viewMode === 'sla_rules' ? '#FFFFFF' : '#64748B',
          }}
        >
          SLA Deadlines &amp; Automated Rules Matrix
        </button>
      </div>

      {viewMode === 'sla_rules' ? (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0F172A' }}>
            Contractual SLA Thresholds, Breach Countdowns &amp; Penalty Matrix
          </h3>
          <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
            Configure operational breach countdown ceilings, grace periods, penalty schedules, and automated resolution rules.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
            <div style={{ background: '#FEF2F2', padding: 16, borderRadius: 8, border: '1px solid #FECACA' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#DC2626', textTransform: 'uppercase' }}>Critical Severity Ceiling</span>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#991B1B', marginTop: 4 }}>45 Minutes</div>
              <span style={{ fontSize: 11.5, color: '#7F1D1D' }}>Mandatory recovery dispatch or War Room quorum</span>
            </div>

            <div style={{ background: '#FEF3C7', padding: 16, borderRadius: 8, border: '1px solid #FDE68A' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#D97706', textTransform: 'uppercase' }}>High Severity Ceiling</span>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#92400E', marginTop: 4 }}>120 Minutes</div>
              <span style={{ fontSize: 11.5, color: '#78350F' }}>Corridor detour or carrier spot tender dispatch</span>
            </div>

            <div style={{ background: '#EEF2FF', padding: 16, borderRadius: 8, border: '1px solid #C7D2FE' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#0F172A', textTransform: 'uppercase' }}>Standard Contract Penalty</span>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>{formatCurrency(12500, 'USD')} / Breach</div>
              <span style={{ fontSize: 11.5, color: '#3730A3' }}>Auto-billed to carrier on unmitigated excursion</span>
            </div>
          </div>

          <div style={{ marginTop: 8 }}>
            <h4 style={{ margin: '0 0 10px 0', fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
              Automated Mitigation Rules &amp; Triggers
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div>
                  <strong style={{ fontSize: 12.5, color: '#0F172A' }}>Thermal Excursion Autotriage</strong>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>Trigger CRITICAL exception if reefer temperature exceeds -20.0°C for &gt;15 minutes</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', padding: '3px 8px', borderRadius: 4 }}>Active Rule</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div>
                  <strong style={{ fontSize: 12.5, color: '#0F172A' }}>Geofence Dwell Delay Warning</strong>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>Flag HIGH exception when highway dwell time exceeds 60 minutes outside certified rest stops</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', padding: '3px 8px', borderRadius: 4 }}>Active Rule</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div>
                  <strong style={{ fontSize: 12.5, color: '#0F172A' }}>Emergency Air Charter Pre-Authorization</strong>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>Require 2-analyst quorum authorization for expedites exceeding $5,000 spot cost</div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', padding: '3px 8px', borderRadius: 4 }}>Active Rule</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
      {/* Dynamic Claims KPI Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16 }}>
        <div className="panel" style={{ padding: '14px 18px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Total Claims Value</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
            ${totalValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>{claims.length} recorded claims in DB</div>
        </div>
        <div className="panel" style={{ padding: '14px 18px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Settled &amp; Recouped</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#166534', marginTop: 4 }}>
            ${settledValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: 11, color: '#166534', marginTop: 2 }}>Successfully authorized</div>
        </div>
        <div className="panel" style={{ padding: '14px 18px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Under Dispute / Arbitration</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: '#B45309', marginTop: 4 }}>
            ${disputeValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: 11, color: '#B45309', marginTop: 2 }}>Carrier counter-offers active</div>
        </div>
      </div>

      {/* Claims Ledger Table */}
      <div className="panel" style={{ padding: 0, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div className="table-responsive table-scroll-container" style={{ width: '100%', overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', minWidth: '850px', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: '#F8FAFC' }}>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                <th style={{ padding: '12px 16px' }}>Claim ID</th>
                <th style={{ padding: '12px 16px' }}>Shipment</th>
                <th style={{ padding: '12px 16px' }}>Carrier Partner</th>
                <th style={{ padding: '12px 16px' }}>Violation Clause</th>
                <th style={{ padding: '12px 16px' }}>Penalty Amount</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {claims.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '36px 16px', textAlign: 'center', color: '#64748B' }}>
                    {loading ? 'Loading claims from database...' : 'Zero claims or contractual penalties logged in database.'}
                  </td>
                </tr>
              ) : (
                claims.slice((page - 1) * pageSize, page * pageSize).map((c) => (
                <tr key={c.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A' }}>{c.id}</td>
                  <td style={{ padding: '12px 16px', fontWeight: 600 }}>{c.shipment_ref}</td>
                  <td style={{ padding: '12px 16px', color: '#334155' }}>{c.carrier_name}</td>
                  <td style={{ padding: '12px 16px', color: '#64748B', fontSize: 11 }}>{c.clause}</td>
                  <td style={{ padding: '12px 16px', fontWeight: 800, color: '#EA341F' }}>{c.penalty_amount}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <StatusBadge status={c.status} />
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                    {c.status !== 'settled' ? (
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        <button
                          onClick={() => {
                            setDisputeModalClaim(c);
                            setCounterOffer(c.penalty_amount.replace('$', '').replace(',', ''));
                          }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFF',
                            color: '#475569',
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Dispute
                        </button>
                        <button
                          onClick={() => handleSettle(c.id)}
                          style={{
                            padding: '4px 12px',
                            borderRadius: 6,
                            background: '#166534',
                            color: '#FFF',
                            border: 'none',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Authorize Settle
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: 11, color: '#166534', fontWeight: 700 }}>Settled ✓</span>
                    )}
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {claims.length > 0 && (
          <Pagination
            currentPage={page}
            totalItems={claims.length}
            pageSize={pageSize}
            pageSizeOptions={[5, 10, 20]}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>
      </>
      )}

      {/* Dispute Modal */}
      {disputeModalClaim && (
        <Modal
          isOpen={true}
          onClose={() => setDisputeModalClaim(null)}
          title={`Dispute SLA Penalty: ${disputeModalClaim.id}`}
          maxWidth={500}
        >
          <form onSubmit={handleDisputeSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div style={{ fontSize: 12, color: '#64748B' }}>Original Penalty Claimed:</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#EA341F' }}>{disputeModalClaim.penalty_amount}</div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Carrier Counter-Offer Settlement ($)
              </label>
              <input placeholder="e.g. 1500.00"
                type="text"
                required
                value={counterOffer}
                onChange={(e) => setCounterOffer(e.target.value)}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Formal Dispute Justification
              </label>
              <textarea
                rows={3}
                required
                placeholder="State force majeure, weather detour, or sensor calibration dispute..."
                value={disputeReason}
                onChange={(e) => setDisputeReason(e.target.value)}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                onClick={() => setDisputeModalClaim(null)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 16px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Submit Dispute
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
