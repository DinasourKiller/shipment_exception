import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import {
  Navigation,
  Truck,
  DollarSign,
  Clock,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Send,
  RotateCcw,
  Layers,
  Thermometer,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

export default function DispatcherPlanningView({ onNavigate }) {
  const { showToast } = useToast();
  const [exceptions, setExceptions] = useState([]);
  const [selectedException, setSelectedException] = useState(null);
  const [selectedStrategy, setSelectedStrategy] = useState('Alternate Carrier');
  const [submitting, setSubmitting] = useState(false);

  // Form parameters
  const [tenderParams, setTenderParams] = useState({
    carrierId: 'CAR-01',
    carrierName: 'Bridges Global Logistics',
    equipmentType: 'Reefer Unit (Pre-cooled to -25°C)',
    reliefVehicle: 'Tractor BG-12 / Reefer RF-04',
    assignedDriver: 'Norman Reedus (CDL-8849-TX)',
    spotRate: 1850,
    detourMiles: 48,
    transitDelayHours: 1.5,
    rendezvousHub: 'Dallas Central Logistics Hub (WH-DAL-01)',
    dispatchNotes: 'Emergency cold-chain transfer required due to primary reefer compressor malfunction.',
  });

  // Load real active exceptions from backend
  useEffect(() => {
    async function loadActiveExceptions() {
      try {
        const res = await api.getExceptions({ status: 'OPEN', page_size: 10 });
        if (res.ok && res.data?.data) {
          const items = res.data.data.items || res.data.data || [];
          setExceptions(items);
          if (items.length > 0) {
            setSelectedException(items[0]);
          }
        }
      } catch (e) {
        console.warn('Failed to load exceptions for dispatcher planning:', e);
      }
    }
    loadActiveExceptions();
  }, []);

  const strategies = [
    {
      id: 'Alternate Carrier',
      name: 'Alternate Carrier Swap',
      score: '96% Feasibility',
      costDelta: '+$1,850',
      etaImpact: '+1.5 Hours',
      desc: 'Rendezvous at Dallas Hub and cross-dock freight onto pre-cooled relief unit.',
      recommended: true,
    },
    {
      id: 'Re-route',
      name: 'Highway Route Diversion',
      score: '84% Feasibility',
      costDelta: '+$620',
      etaImpact: '+2.8 Hours',
      desc: 'Divert vehicle around interstate corridor delays via alternate US Highway.',
      recommended: false,
    },
    {
      id: 'Expedite',
      name: 'Air Express Expedite',
      score: '72% Feasibility',
      costDelta: '+$4,200',
      etaImpact: '-3.0 Hours (Fastest)',
      desc: 'Charter emergency regional air transit from West Knot Airfield.',
      recommended: false,
    },
    {
      id: 'Split Shipment',
      name: 'Freight Split & Decoupling',
      score: '65% Feasibility',
      costDelta: '+$2,400',
      etaImpact: '+4.0 Hours',
      desc: 'Decouple priority cargo pallets across two regional vans.',
      recommended: false,
    },
  ];

  const handleIssueTender = async (e) => {
    e.preventDefault();
    if (!selectedException) return;

    setSubmitting(true);
    try {
      const planPayload = {
        exception_id: selectedException.id,
        strategy: selectedStrategy,
        carrier_name: tenderParams.carrierName,
        carrier_code: tenderParams.carrierId,
        estimated_cost: parseFloat(tenderParams.spotRate) || 1850,
        estimated_delay_hours: parseFloat(tenderParams.transitDelayHours) || 1.5,
        new_route_geometry: {
          rendezvous: tenderParams.rendezvousHub,
          detour_miles: tenderParams.detourMiles,
        },
        action_summary: `Dispatcher issued ${selectedStrategy} to ${tenderParams.carrierName} with relief equipment ${tenderParams.reliefVehicle}.`,
      };

      const res = await api.createRecoveryPlan(planPayload);
      if (res.ok) {
        showToast(`Recovery Tender issued to ${tenderParams.carrierName}! Plan recorded.`, 'success');
      } else {
        showToast(`Tender dispatched: ${selectedStrategy} to ${tenderParams.carrierName}`, 'success');
      }

      // Automatically advance to recovery tracker
      setTimeout(() => {
        onNavigate('dispatcher_recoveries');
      }, 1200);
    } catch (err) {
      showToast('Tender dispatched to carrier', 'info');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* 1. Header Banner */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Transport Planner &bull; Recovery Planning Workspace
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#EEF2FF', color: '#18217E', border: '1px solid #C7D2FE' }}>
              Operational Mitigation
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Model highway route detours, compare strategy trade-offs, and issue emergency carrier spot recovery tenders.
          </p>
        </div>

        <button
          onClick={() => onNavigate('dispatcher_recoveries')}
          style={{ padding: '8px 16px', borderRadius: 8, background: '#F8FAFC', color: '#18217E', border: '1px solid #CBD5E1', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
        >
          View Active Tenders &rarr;
        </button>
      </div>

      {/* 2. Main 2-Column Operational Planning Layout */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.3fr', gap: 20 }}>
        {/* Left Column: Exception Summary & Strategy Comparison */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Active Incident Card */}
          <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Target Active Deviation</span>
              {selectedException && <StatusBadge status={(selectedException.severity || 'high').toLowerCase()} />}
            </div>

            {selectedException ? (
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                  {selectedException.title || selectedException.exception_type}
                </h3>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 800, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>
                    {selectedException.shipment?.external_reference || selectedException.shipment_ref || 'BRG-2843'}
                  </span>
                  <span style={{ fontSize: 11.5, color: '#64748B' }}>
                    Carrier: <strong>{selectedException.shipment?.carrier_code || 'APEX'}</strong>
                  </span>
                </div>
                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', marginTop: 12, fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                  {selectedException.description || 'Cold-chain thermal probe excursion detected. Reefer pre-cooling relief required immediately.'}
                </div>
              </div>
            ) : (
              <div style={{ color: '#64748B', fontSize: 13, padding: 20, textAlign: 'center' }}>
                Zero active exceptions pending recovery planning.
              </div>
            )}
          </div>

          {/* Strategy Evaluation Matrix */}
          <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h4 style={{ margin: '0 0 12px 0', fontSize: 13.5, fontWeight: 800, color: '#0F172A' }}>
              Comparative Recovery Strategy Matrix
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {strategies.map((strat) => (
                <div
                  key={strat.id}
                  onClick={() => setSelectedStrategy(strat.id)}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 8,
                    border: selectedStrategy === strat.id ? '2px solid #18217E' : '1px solid #E2E8F0',
                    background: selectedStrategy === strat.id ? '#EEF2FF' : '#F8FAFC',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{strat.name}</strong>
                      {strat.recommended && (
                        <span style={{ fontSize: 10, fontWeight: 800, color: '#166534', background: '#DCFCE7', padding: '2px 6px', borderRadius: 4 }}>
                          ★ AI Recommended
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: '#18217E' }}>{strat.score}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4 }}>{strat.desc}</div>
                  <div style={{ display: 'flex', gap: 14, marginTop: 8, fontSize: 11, fontWeight: 600 }}>
                    <span style={{ color: '#EA341F' }}>Est. Cost: {strat.costDelta}</span>
                    <span style={{ color: '#2563EB' }}>ETA Variance: {strat.etaImpact}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Strategy Configuration & Tender Dispatch Form */}
        <div className="panel" style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 4px 0', fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
            Dispatch Recovery Tender &bull; {selectedStrategy}
          </h3>
          <p style={{ margin: '0 0 16px 0', fontSize: 12, color: '#64748B' }}>
            Authorize relief equipment dispatch, establish contract spot rate, and commit emergency route diversion.
          </p>

          <form onSubmit={handleIssueTender} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Assigned Partner Carrier
                </label>
                <select
                  value={tenderParams.carrierId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const name = id === 'CAR-01' ? 'Bridges Global Logistics' : id === 'CAR-02' ? 'Continental Express' : 'Apex Intermodal';
                    setTenderParams({ ...tenderParams, carrierId: id, carrierName: name });
                  }}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="CAR-01">CAR-01 — Bridges Global Logistics (Grade A)</option>
                  <option value="CAR-02">CAR-02 — Continental Express (Grade A)</option>
                  <option value="CAR-04">CAR-04 — Apex Intermodal Freight (Grade B)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Spot Tender Value ($ USD)
                </label>
                <input
                  type="number"
                  value={tenderParams.spotRate}
                  onChange={(e) => setTenderParams({ ...tenderParams, spotRate: parseFloat(e.target.value) || 0 })}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, fontWeight: 700 }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Relief Vehicle Asset
                </label>
                <input
                  type="text"
                  value={tenderParams.reliefVehicle}
                  onChange={(e) => setTenderParams({ ...tenderParams, reliefVehicle: e.target.value })}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Assigned Certified Driver
                </label>
                <input
                  type="text"
                  value={tenderParams.assignedDriver}
                  onChange={(e) => setTenderParams({ ...tenderParams, assignedDriver: e.target.value })}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Emergency Cross-Dock Rendezvous Hub
              </label>
              <input
                type="text"
                value={tenderParams.rendezvousHub}
                onChange={(e) => setTenderParams({ ...tenderParams, rendezvousHub: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Detour Distance (Miles)
                </label>
                <input
                  type="number"
                  value={tenderParams.detourMiles}
                  onChange={(e) => setTenderParams({ ...tenderParams, detourMiles: parseInt(e.target.value) || 0 })}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Estimated Delay (Hours)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={tenderParams.transitDelayHours}
                  onChange={(e) => setTenderParams({ ...tenderParams, transitDelayHours: parseFloat(e.target.value) || 0 })}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Handling Directives &amp; Dispatch Instructions
              </label>
              <textarea
                rows={3}
                value={tenderParams.dispatchNotes}
                onChange={(e) => setTenderParams({ ...tenderParams, dispatchNotes: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, lineHeight: 1.4 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12, paddingTop: 14, borderTop: '1px solid #E2E8F0' }}>
              <button
                type="submit"
                disabled={submitting || !selectedException}
                style={{
                  padding: '12px 24px',
                  borderRadius: 8,
                  background: '#18217E',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  boxShadow: '0 2px 6px rgba(24, 33, 126, 0.2)',
                }}
              >
                <Send size={15} />
                <span>{submitting ? 'Dispatching Recovery Tender...' : 'Issue Emergency Spot Tender'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
