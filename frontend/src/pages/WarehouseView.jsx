import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
import {
  Home,
  Thermometer,
  Truck,
  CheckCircle2,
  Clock,
  ArrowRight,
  ShieldCheck,
  Package,
  RefreshCw,
  Layers,
  AlertTriangle,
  FileCheck,
  CheckSquare,
  Calendar,
  History,
  DoorOpen,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import api from '../services/api';

const INITIAL_BAYS = [
  { id: 1, type: 'Refrigerated Cold Bay', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '14:00 - Door 1' },
  { id: 2, type: 'Refrigerated Bay', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '15:30 - Door 2' },
  { id: 3, type: 'Standard Dry Bay', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '16:00 - Door 3' },
  { id: 4, type: 'Heavy Cargo Bay', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '16:30 - Door 4' },
  { id: 5, type: 'Cross-Dock Express', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '17:00 - Door 5' },
  { id: 6, type: 'Standard Dry Bay', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '17:30 - Door 6' },
  { id: 7, type: 'Standard Dry Bay', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '18:00 - Door 7' },
  { id: 8, type: 'Inspection & Quarantine', truck: 'Empty', temp: 'N/A', status: 'Available', appointment: '18:30 - Door 8' },
];

const INITIAL_HISTORY = [
  { id: 'ACT-901', timestamp: 'Today, 02:15 PM', type: 'Arrival Milestone', consignment: 'BRG-2843', dock: 'Door #1', actor: 'Gate Scanner #2', details: 'Inbound tractor BG-12 checked in at gate. Arrival milestone timestamped.' },
  { id: 'ACT-902', timestamp: 'Today, 01:45 PM', type: 'Readiness Change', consignment: 'BRG-4401', dock: 'Door #8', actor: 'Cold-Chain Lead', details: 'Auxiliary pre-cooling completed. Temperature verified at -20.2°C (Ready for Loading).' },
  { id: 'ACT-903', timestamp: 'Today, 12:30 PM', type: 'Dock Assignment', consignment: 'BRG-1092', dock: 'Door #3', actor: 'Dock Supervisor', details: 'Door #3 allocated to Continental Express for produce loading.' },
  { id: 'ACT-904', timestamp: 'Today, 11:10 AM', type: 'Departure Milestone', consignment: 'BRG-9021', dock: 'Door #5', actor: 'Dispatch Operator', details: 'Trailer sealed (Seal #SL-88412). Departure handover signed and released.' },
  { id: 'ACT-905', timestamp: 'Today, 10:00 AM', type: 'Reschedule', consignment: 'BRG-7712', dock: 'Door #2', actor: 'Warehouse Coordinator', details: 'Inbound slot rescheduled from 10:30 AM to 03:00 PM due to highway congestion.' },
];

export default function WarehouseView({ onNavigate, activeTab: initialTab = 'overview' }) {
  const { showToast } = useToast();
  const [docks, setDocks] = useState(INITIAL_BAYS);
  const [tab, setTab] = useState(initialTab || 'overview');
  const [historyList, setHistoryList] = useState(INITIAL_HISTORY);
  const [loading, setLoading] = useState(false);

  // Reschedule Dock Appointment Modal
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [selectedDock, setSelectedDock] = useState(null);
  const [rescheduleForm, setRescheduleForm] = useState({
    new_time: '16:30',
    reason: 'Delayed carrier inbound corridor transit',
  });

  // Loading Readiness Verification Modal
  const [verifyModalOpen, setVerifyModalOpen] = useState(false);
  const [verifyingItem, setVerifyingItem] = useState(null);

  useEffect(() => {
    if (initialTab) {
      if (initialTab.includes('readiness')) setTab('readiness');
      else if (initialTab.includes('dock')) setTab('docks');
      else if (initialTab.includes('history')) setTab('history');
      else setTab('overview');
    }
  }, [initialTab]);

  useEffect(() => {
    async function loadWarehouseData() {
      setLoading(true);
      try {
        const res = await api.getShipments({ page_size: 20 });
        if (res.ok && res.data?.data) {
          const items = res.data.data.items || res.data.data || [];
          if (items.length > 0) {
            setDocks((prev) =>
              prev.map((d, idx) => {
                const s = items[idx];
                if (!s) return { ...d, truck: 'Empty', status: 'Available', temp: 'N/A' };
                const meta = s.raw_metadata || {};
                const tempStr = meta.temperature_celsius !== undefined ? `${meta.temperature_celsius}°C` : 'Ambient';
                const isCrit = (s.status || '').toUpperCase() === 'DELAYED' || (meta.temperature_celsius !== undefined && meta.temperature_celsius > -18 && meta.temperature_celsius < 0);
                return {
                  ...d,
                  truck: `${s.tracking_number || s.external_reference} (${s.origin_city || 'Inbound'})`,
                  temp: tempStr,
                  status: isCrit ? 'Emergency Triage Intercept' : (s.status || 'Active Bay Transfer'),
                  consignmentRef: s.tracking_number || s.external_reference,
                };
              })
            );
          }
        }
      } catch (e) {
        console.warn('Error loading dynamic warehouse data:', e);
      } finally {
        setLoading(false);
      }
    }
    loadWarehouseData();
  }, []);

  const handleOpenReschedule = (dock) => {
    setSelectedDock(dock);
    setRescheduleModalOpen(true);
  };

  const handleRescheduleSubmit = (e) => {
    e.preventDefault();
    if (!selectedDock) return;

    setDocks((prev) =>
      prev.map((d) =>
        d.id === selectedDock.id
          ? { ...d, appointment: `${rescheduleForm.new_time} - Door ${d.id}` }
          : d
      )
    );

    // Record in history audit log
    const newEntry = {
      id: `ACT-${Date.now().toString().slice(-3)}`,
      timestamp: 'Just now',
      type: 'Reschedule',
      consignment: selectedDock.truck !== 'Empty' ? selectedDock.truck : 'Reserved Inbound',
      dock: `Door #${selectedDock.id}`,
      actor: 'Warehouse Supervisor',
      details: `Dock appointment moved to ${rescheduleForm.new_time}. Reason: ${rescheduleForm.reason}.`,
    };
    setHistoryList((prev) => [newEntry, ...prev]);

    showToast(`Dock #${selectedDock.id} appointment rescheduled to ${rescheduleForm.new_time}!`, 'success');
    setRescheduleModalOpen(false);
  };

  const handleOpenVerify = (item) => {
    setVerifyingItem(item);
    setVerifyModalOpen(true);
  };

  const handleConfirmReadiness = () => {
    if (!verifyingItem) return;

    const newEntry = {
      id: `ACT-${Date.now().toString().slice(-3)}`,
      timestamp: 'Just now',
      type: 'Readiness Verification',
      consignment: verifyingItem.ref,
      dock: 'Inspection Bay',
      actor: 'Cold-Chain QA Lead',
      details: `Loading readiness verified: Cargo pre-cooling and tamper seal integrity certified.`,
    };
    setHistoryList((prev) => [newEntry, ...prev]);

    showToast(`Loading readiness certified for ${verifyingItem.ref}! Shipment authorized for tractor loading.`, 'success');
    setVerifyModalOpen(false);
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Banner */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Dallas Central Logistics Hub (WH-DAL-01)
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#EEF2FF', color: '#18217E', border: '1px solid #C7D2FE' }}>
              Facility Active
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Facility capacity, dock doors, arrival/loading/departure milestones, shipment loading readiness, and activity history.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={() => setVerifyModalOpen(true)}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              background: '#18217E',
              color: '#FFFFFF',
              border: 'none',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              boxShadow: '0 1px 2px rgba(24, 33, 126, 0.15)',
            }}
          >
            <CheckCircle2 size={15} />
            <span>Verify Shipment Readiness</span>
          </button>
        </div>
      </div>

      {/* Sub-Tabs Navigation (Strictly: Dashboard, Warehouse Readiness, Dock Scheduling, Activity History) */}
      <div style={{ display: 'flex', gap: 8, background: '#FFFFFF', padding: '6px 10px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
        {[
          { id: 'overview', label: 'Dashboard' },
          { id: 'readiness', label: 'Warehouse Readiness' },
          { id: 'docks', label: 'Dock Scheduling' },
          { id: 'history', label: 'Activity History' },
          // { id: 'picking', label: 'Picking & Pallet Staging' }, // Commented out per SEM spec
          // { id: 'diverted', label: 'Diverted Freight Intake' }, // Commented out per SEM spec
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              padding: '6px 16px',
              borderRadius: 6,
              border: 'none',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              background: tab === t.id ? '#18217E' : 'transparent',
              color: tab === t.id ? '#FFFFFF' : '#64748B',
              transition: 'all 0.15s ease',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: DASHBOARD (Facility capacity, dock doors, inbound/outbound) */}
      {tab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Facility Capacity</span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>84.2% Occupied</div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>2,450 / 3,000 pallet slots</span>
            </div>

            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#059669', textTransform: 'uppercase' }}>Active Dock Doors</span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#059669', marginTop: 4 }}>
                {docks.filter((d) => d.truck !== 'Empty').length} / {docks.length} Bays Active
              </div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>Turnaround: 38 mins avg</span>
            </div>

            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#2563EB', textTransform: 'uppercase' }}>Inbound Freight Today</span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#2563EB', marginTop: 4 }}>18 Trailers</div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>14 completed • 4 pending gate</span>
            </div>

            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#7C3AED', textTransform: 'uppercase' }}>Outbound Dispatches</span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#7C3AED', marginTop: 4 }}>12 Trailers</div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>100% cold-chain compliant</span>
            </div>
          </div>

          {/* Quick summary of bays */}
          <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
              Dock Door Status &amp; Bay Operations (Doors 1–8)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
              {docks.map((d) => (
                <div key={d.id} style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <strong>Door #{d.id}</strong>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: d.truck !== 'Empty' ? '#18217E' : '#166534' }}>
                      {d.truck !== 'Empty' ? 'Occupied' : 'Available'}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 4 }}>{d.type}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A', marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {d.truck}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WAREHOUSE READINESS (Arrival, loading, departure milestones; verify shipment loading readiness) */}
      {tab === 'readiness' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Thermometer size={17} color="#0284C7" />
              <span>Milestone Monitoring &amp; Loading Readiness Ledger</span>
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
              {[
                { ref: 'BRG-2843', cargo: 'Cryo-Vaccine Biopharma', target: '-20.0°C', actual: '-21.4°C', arrival: '11:15 AM (Done)', loading: 'In Progress (85%)', departure: 'Planned 14:30', status: 'Passed' },
                { ref: 'BRG-1092', cargo: 'Fresh Chilled Produce', target: '+3.0°C', actual: '+3.1°C', arrival: '12:00 PM (Done)', loading: 'Ready for Staging', departure: 'Planned 15:00', status: 'Passed' },
                { ref: 'BRG-4401', cargo: 'Specialty Enzyme Payload', target: '-15.0°C', actual: '-12.0°C', arrival: '12:45 PM (Done)', loading: 'Pre-Cool Required', departure: 'Planned 16:15', status: 'Action Needed' },
              ].map((item, idx) => (
                <div key={idx} style={{ background: '#F8FAFC', padding: '16px', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 12, fontWeight: 800, color: '#18217E' }}>{item.ref}</span>
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: item.status === 'Passed' ? '#DCFCE7' : '#FEF3C7', color: item.status === 'Passed' ? '#15803D' : '#B45309' }}>
                        {item.status}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginTop: 4 }}>{item.cargo}</div>

                    <div style={{ marginTop: 10, fontSize: 12, color: '#475569', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div>&bull; Arrival Milestone: <strong>{item.arrival}</strong></div>
                      <div>&bull; Loading Milestone: <strong>{item.loading}</strong></div>
                      <div>&bull; Departure Milestone: <strong>{item.departure}</strong></div>
                      <div>&bull; Temp Core: <strong>{item.actual}</strong> (Spec: {item.target})</div>
                    </div>
                  </div>

                  <button
                    onClick={() => handleOpenVerify(item)}
                    style={{
                      marginTop: 14,
                      padding: '7px 12px',
                      borderRadius: 6,
                      background: '#18217E',
                      color: '#FFFFFF',
                      border: 'none',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Verify Loading Readiness &amp; Seals
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DOCK SCHEDULING (Availability, utilization, reschedule dock appointments) */}
      {tab === 'docks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '14px 20px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
                Dock Door Schedule &amp; Bay Utilization (Doors 1–8)
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                Real-time appointment schedule, occupied tractors, and reschedule controls.
              </p>
            </div>
            <div style={{ fontSize: 12, color: '#166534', fontWeight: 700 }}>
              Utilization Rate: 62.5% Optimal
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
            {docks.map((d) => {
              const isOccupied = d.truck !== 'Empty';
              return (
                <div
                  key={d.id}
                  className="panel"
                  style={{
                    borderTop: `4px solid ${isOccupied ? '#18217E' : '#10B981'}`,
                    padding: '16px 18px',
                    background: '#FFFFFF',
                    borderRadius: 10,
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span style={{ fontSize: 14, fontWeight: 800, color: '#0F172A' }}>Door #{d.id}</span>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: isOccupied ? '#18217E' : '#166534', background: isOccupied ? '#EEF2FF' : '#EAF7EE', padding: '2px 8px', borderRadius: 4 }}>
                        {isOccupied ? 'Occupied' : 'Available'}
                      </span>
                    </div>

                    <div style={{ fontSize: 11.5, color: '#64748B', marginBottom: 6 }}>{d.type}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {d.truck}
                    </div>

                    <div style={{ fontSize: 11.5, color: '#1E40AF', background: '#EFF6FF', padding: '4px 8px', borderRadius: 4, marginBottom: 10 }}>
                      <Calendar size={12} style={{ display: 'inline', marginRight: 4 }} />
                      <span>Appt: <strong>{d.appointment || 'Open'}</strong></span>
                    </div>
                  </div>

                  <button
                    onClick={() => handleOpenReschedule(d)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 6,
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      color: '#18217E',
                      width: '100%',
                    }}
                  >
                    Reschedule Appointment
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: ACTIVITY HISTORY (Readiness status changes, Dock assignment history, Arrival/loading/departure audit log) */}
      {tab === 'history' && (
        <div style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
                <History size={16} color="#18217E" />
                <span>Facility Activity History &amp; Audit Log</span>
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                Chronological ledger of readiness status changes, dock assignments, and arrival/loading/departure milestone verifications.
              </p>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 700 }}>
                  <th style={{ padding: '12px 16px' }}>Event ID</th>
                  <th style={{ padding: '12px 16px' }}>Timestamp</th>
                  <th style={{ padding: '12px 16px' }}>Event Type</th>
                  <th style={{ padding: '12px 16px' }}>Consignment</th>
                  <th style={{ padding: '12px 16px' }}>Dock Bay</th>
                  <th style={{ padding: '12px 16px' }}>Actor / System</th>
                  <th style={{ padding: '12px 16px' }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {historyList.map((h) => (
                  <tr key={h.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontWeight: 700, color: '#18217E' }}>
                      {h.id}
                    </td>
                    <td style={{ padding: '12px 16px', color: '#64748B' }}>{h.timestamp}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: '#EEF2FF', color: '#18217E' }}>
                        {h.type}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 600, color: '#0F172A' }}>{h.consignment}</td>
                    <td style={{ padding: '12px 16px', color: '#334155' }}>{h.dock}</td>
                    <td style={{ padding: '12px 16px', color: '#475569' }}>{h.actor}</td>
                    <td style={{ padding: '12px 16px', color: '#334155', maxWidth: 300 }}>{h.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: Reschedule Dock Appointment */}
      {rescheduleModalOpen && selectedDock && (
        <Modal
          isOpen={rescheduleModalOpen}
          onClose={() => setRescheduleModalOpen(false)}
          title={`Reschedule Dock #${selectedDock.id} Appointment`}
          maxWidth={460}
        >
          <form onSubmit={handleRescheduleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: '#F8FAFC', padding: '10px 14px', borderRadius: 6, border: '1px solid #E2E8F0', fontSize: 12 }}>
              <div>Current Assignment: <strong>{selectedDock.truck}</strong></div>
              <div style={{ marginTop: 2 }}>Current Slot: <strong>{selectedDock.appointment}</strong></div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                New Appointment Window *
              </label>
              <select
                value={rescheduleForm.new_time}
                onChange={(e) => setRescheduleForm({ ...rescheduleForm, new_time: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              >
                <option value="15:00">15:00 CST</option>
                <option value="16:00">16:00 CST</option>
                <option value="16:30">16:30 CST</option>
                <option value="17:00">17:00 CST</option>
                <option value="18:00">18:00 CST</option>
                <option value="19:30">19:30 CST</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Reason for Rescheduling
              </label>
              <input
                type="text"
                required
                value={rescheduleForm.reason}
                onChange={(e) => setRescheduleForm({ ...rescheduleForm, reason: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setRescheduleModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 18px', borderRadius: 6, background: '#18217E', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Confirm Reschedule
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: Verify Loading Readiness */}
      {verifyModalOpen && (
        <Modal
          isOpen={verifyModalOpen}
          onClose={() => setVerifyModalOpen(false)}
          title="Verify Consignment Loading Readiness"
          maxWidth={500}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              Confirm milestone completion, tamper-evident security seal integrity, and thermal pre-conditioning before trailer loading.
            </p>

            <div style={{ background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckSquare size={16} color="#15803D" />
                <span>Arrival Milestone Logged &amp; Verified</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckSquare size={16} color="#15803D" />
                <span>Pre-Cooling Target Reached (-20°C Reefer Spec)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckSquare size={16} color="#15803D" />
                <span>Security Seal Verified (#SL-88412 Intact)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckSquare size={16} color="#15803D" />
                <span>Hazmat / Biopharma Compliance Signed Off</span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setVerifyModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReadiness}
                style={{ padding: '8px 18px', borderRadius: 6, background: '#10B981', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Authorize &amp; Sign Readiness
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
