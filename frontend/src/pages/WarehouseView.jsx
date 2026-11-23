import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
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
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import api from '../services/api';

const INITIAL_BAYS = [
  { id: 1, type: 'Refrigerated Cold Bay', truck: 'Empty', temp: 'N/A', status: 'Available' },
  { id: 2, type: 'Refrigerated Bay', truck: 'Empty', temp: 'N/A', status: 'Available' },
  { id: 3, type: 'Standard Dry Bay', truck: 'Empty', temp: 'N/A', status: 'Available' },
  { id: 4, type: 'Heavy Cargo Bay', truck: 'Empty', temp: 'N/A', status: 'Available' },
  { id: 5, type: 'Cross-Dock Express', truck: 'Empty', temp: 'N/A', status: 'Available' },
  { id: 6, type: 'Standard Dry Bay', truck: 'Empty', temp: 'N/A', status: 'Available' },
  { id: 7, type: 'Standard Dry Bay', truck: 'Empty', temp: 'N/A', status: 'Available' },
  { id: 8, type: 'Inspection & Quarantine', truck: 'Empty', temp: 'N/A', status: 'Available' },
];

export default function WarehouseView({ onNavigate, activeTab: initialTab = 'overview' }) {
  const { showToast } = useToast();
  const [docks, setDocks] = useState(INITIAL_BAYS);
  const [tab, setTab] = useState(initialTab || 'overview');
  const [divertedLoads, setDivertedLoads] = useState([]);
  const [divertedPage, setDivertedPage] = useState(1);
  const [divertedPageSize, setDivertedPageSize] = useState(5);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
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
                };
              })
            );

            // Filter shipments that are delayed or diverted
            const diverted = items.filter(
              (s) => (s.status || '').toUpperCase() === 'DELAYED' || s.destination_city?.includes('Dallas')
            );
            setDivertedLoads(diverted.length > 0 ? diverted : items.slice(0, 3));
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

  const handleAllocate = (dockId) => {
    showToast(`Dock #${dockId} allocated to emergency relief unit`, 'success');
  };

  const handleVerifySeal = (itemRef) => {
    showToast(`Security seal and thermal pre-check verified for ${itemRef}`, 'success');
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
            Real-time dock scheduling, pharmaceutical pre-cooling validation, cross-dock staging, and driver security gate handovers.
          </p>
        </div>
        <button
          onClick={() => onNavigate('delivery')}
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
          <span>Security Gate Handover</span>
        </button>
      </div>

      {/* Sub-Tabs Navigation */}
      <div style={{ display: 'flex', gap: 8, background: '#FFFFFF', padding: '6px 10px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
        {[
          { id: 'overview', label: 'All Docks & Overview' },
          { id: 'docks', label: 'Dock Scheduling & Bays (Doors 1–8)' },
          { id: 'readiness', label: 'Shipment Readiness & Cold-Chain Checks' },
          { id: 'picking', label: 'Picking & Pallet Staging' },
          { id: 'diverted', label: 'Diverted Freight Intake' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              padding: '6px 14px',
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

      {/* Section 1: Dock Doors Grid (1-8) */}
      {(tab === 'overview' || tab === 'docks') && (
        <div>
          <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
            Live Dock Bay Allocation &amp; Turn-Around Status (Doors 1–8)
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
            {docks.map((d) => {
              const isEmergency = d.id === 1 || d.status.includes('Emergency') || d.temp.includes('Alert');
              const isOccupied = d.truck !== 'Empty';
              return (
                <div
                  key={d.id}
                  className="panel"
                  style={{
                    borderTop: `4px solid ${isEmergency ? '#EA341F' : isOccupied ? '#18217E' : '#10B981'}`,
                    padding: '16px 18px',
                    background: '#FFFFFF',
                    borderRadius: 10,
                    border: '1px solid #E2E8F0',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 14, fontWeight: 800, color: '#0F172A' }}>Door #{d.id}</span>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: isEmergency ? '#EA341F' : isOccupied ? '#18217E' : '#166534', background: isEmergency ? '#FEF2F2' : isOccupied ? '#EEF2FF' : '#EAF7EE', padding: '2px 8px', borderRadius: 4 }}>
                      {isEmergency ? 'Critical' : isOccupied ? 'Occupied' : 'Ready'}
                    </span>
                  </div>

                  <div style={{ fontSize: 11.5, color: '#64748B', marginBottom: 6 }}>{d.type}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: isEmergency ? '#EA341F' : '#0F172A', marginBottom: 8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {d.truck}
                  </div>

                  <div style={{ fontSize: 11.5, color: '#475569', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
                    <Thermometer size={14} color="#3B82F6" />
                    <span>{d.temp}</span>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: '1px solid #F1F5F9' }}>
                    <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>{d.status}</span>
                    {isOccupied && (
                      <button
                        onClick={() => handleAllocate(d.id)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 6,
                          border: '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                          color: '#18217E',
                        }}
                      >
                        Allocate Relief
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Section 2: Shipment Readiness & Cold-Chain Pre-Checks */}
      {(tab === 'overview' || tab === 'readiness') && (
        <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Thermometer size={16} color="#0284C7" />
            <span>Shipment Readiness: Pharmaceutical Pre-Cooling &amp; Packaging Verification</span>
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
            <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Consignment BRG-2843</div>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>BioPharma Cryo-Vaccine</div>
              <div style={{ marginTop: 8, fontSize: 12, color: '#334155' }}>
                Pre-Cool Target: <strong>-20.0°C</strong> • Probe Reading: <strong style={{ color: '#059669' }}>-21.4°C (Pass)</strong>
              </div>
              <div style={{ marginTop: 8, display: 'flex', gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', padding: '2px 8px', borderRadius: 4 }}>
                  Tamper Seal Intact
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>
                  HAZMAT Class 9 Valid
                </span>
              </div>
            </div>

            <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Consignment BRG-1092</div>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>Fresh Chilled Produce</div>
              <div style={{ marginTop: 8, fontSize: 12, color: '#334155' }}>
                Target: <strong>+2.0°C to +4.0°C</strong> • Reading: <strong style={{ color: '#059669' }}>+3.1°C (Pass)</strong>
              </div>
              <div style={{ marginTop: 8, display: 'flex', gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#DCFCE7', padding: '2px 8px', borderRadius: 4 }}>
                  Food-Safe Certified
                </span>
              </div>
            </div>

            <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Consignment BRG-4401</div>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>Specialty Enzyme Payload</div>
              <div style={{ marginTop: 8, fontSize: 12, color: '#334155' }}>
                Target: <strong>-15.0°C</strong> • Reading: <strong style={{ color: '#DC2626' }}>-12.0°C (Pre-Cool Req)</strong>
              </div>
              <button
                onClick={() => handleVerifySeal('BRG-4401')}
                style={{
                  marginTop: 8,
                  padding: '4px 10px',
                  borderRadius: 6,
                  border: 'none',
                  background: '#18217E',
                  color: '#FFFFFF',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Trigger Auxiliary Pre-Cool
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Picking & Staging Queues */}
      {(tab === 'overview' || tab === 'picking') && (
        <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Layers size={16} color="#7C3AED" />
            <span>Forklift Pick Queues &amp; Staged Pallets (Departure Staging)</span>
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
            <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>Zone A1 — Cold Staging</span>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>12 Pallets Ready</div>
              <div style={{ fontSize: 11, color: '#166534', marginTop: 2 }}>Staged for Truck BG-12</div>
            </div>
            <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>Zone B2 — Cross-Dock Staging</span>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>8 Pallets In-Transit</div>
              <div style={{ fontSize: 11, color: '#2563EB', marginTop: 2 }}>Handover Door #5</div>
            </div>
            <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>Zone C3 — Dry Freight</span>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>24 Pallets Staged</div>
              <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>Awaiting Trailer Spot</div>
            </div>
            <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B' }}>Zone D4 — Quarantine Bay</span>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#DC2626', marginTop: 4 }}>2 Pallets Hold</div>
              <div style={{ fontSize: 11, color: '#DC2626', marginTop: 2 }}>Thermal Excursion Triage</div>
            </div>
          </div>
        </div>
      )}

      {/* Section 4: Diverted Freight Intake */}
      {(tab === 'overview' || tab === 'diverted') && (
        <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} color="#DC2626" />
            <span>Diverted Freight Intake (Emergency Highway Intercepts to WH-DAL-01)</span>
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {divertedLoads.slice((divertedPage - 1) * divertedPageSize, divertedPage * divertedPageSize).map((dl, idx) => (
              <div
                key={dl.id || idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: '#F8FAFC',
                  padding: '12px 16px',
                  borderRadius: 8,
                  border: '1px solid #E2E8F0',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 800, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>
                      {dl.tracking_number || dl.external_reference}
                    </span>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{dl.commodity || 'General Freight'}</strong>
                    <span style={{ fontSize: 11, color: '#DC2626', fontWeight: 600 }}>Rerouted to Dallas Hub due to corridor weather</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 4 }}>
                    Carrier: <strong>{dl.carrier_name || 'Apex Intermodal'}</strong> • Route: {dl.origin_city} to {dl.destination_city}
                  </div>
                </div>

                <button
                  onClick={() => handleAllocate(2)}
                  style={{
                    padding: '6px 14px',
                    borderRadius: 6,
                    background: '#18217E',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Assign Intake Bay #2
                </button>
              </div>
            ))}
          </div>
          {divertedLoads.length > 0 && (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
              <Pagination
                current={divertedPage}
                pageSize={divertedPageSize}
                total={divertedLoads.length}
                onPageChange={setDivertedPage}
                onPageSizeChange={setDivertedPageSize}
                pageSizeOptions={[3, 5, 10]}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
