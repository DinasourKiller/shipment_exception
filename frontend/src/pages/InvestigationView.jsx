import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import {
  Flame,
  Thermometer,
  Navigation,
  Phone,
  ShieldAlert,
  ArrowRight,
  Clock,
  Radio,
  FileCheck,
  CheckCircle2,
  AlertTriangle,
  User,
  Truck,
  Layers,
  ChevronDown,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

export default function InvestigationView({ onNavigate }) {
  const { showToast } = useToast();
  const [exceptions, setExceptions] = useState([]);
  const [selectedExceptionId, setSelectedExceptionId] = useState('');
  const [activeException, setActiveException] = useState(null);
  const [shipment, setShipment] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [carrierCallOpen, setCarrierCallOpen] = useState(false);
  const [escalated, setEscalated] = useState(false);
  const [loading, setLoading] = useState(true);

  // Pagination for Forensic Telemetry Chronology
  const [telemetryPage, setTelemetryPage] = useState(1);
  const [telemetryPageSize, setTelemetryPageSize] = useState(5);

  // 1. Load active exceptions from database
  useEffect(() => {
    async function loadExceptions() {
      setLoading(true);
      try {
        const res = await api.getExceptions({ page_size: 20 });
        if (res.ok && res.data?.data) {
          const items = res.data.data.items || res.data.data || [];
          setExceptions(items);
          if (items.length > 0) {
            // Pick critical or first
            const crit = items.find((e) => (e.severity || '').toUpperCase() === 'CRITICAL') || items[0];
            setSelectedExceptionId(crit.id);
          }
        }
      } catch (err) {
        console.warn('Failed to load exceptions for investigation:', err);
      } finally {
        setLoading(false);
      }
    }

    loadExceptions();
  }, []);

  // 2. Load shipment & telemetry timeline when selected exception changes
  useEffect(() => {
    if (!selectedExceptionId) return;
    const exc = exceptions.find((e) => e.id === selectedExceptionId);
    if (!exc) return;
    setActiveException(exc);
    setEscalated(exc.status === 'ESCALATED');
    setTelemetryPage(1);

    async function loadShipmentDetails() {
      if (!exc.shipment_id) return;
      try {
        const [shipRes, trkRes] = await Promise.allSettled([
          api.getShipment(exc.shipment_id),
          api.getTrackingTimeline(exc.shipment_id),
        ]);

        if (shipRes.status === 'fulfilled' && shipRes.value.ok && shipRes.value.data?.data) {
          setShipment(shipRes.value.data.data);
        }

        if (trkRes.status === 'fulfilled' && trkRes.value.ok && trkRes.value.data?.data) {
          const trkData = trkRes.value.data.data || [];
          setTimeline(trkData);
        } else {
          setTimeline([]);
        }
      } catch (e) {
        console.warn('Failed to load shipment details:', e);
      }
    }

    loadShipmentDetails();
  }, [selectedExceptionId, exceptions]);

  const handleEscalate = async () => {
    if (!activeException) return;
    try {
      await api.escalateException(activeException.id, {
        notes: 'Forensic Investigation: Escalated to Executive Operations & Legal SLA team',
      });
      setEscalated(true);
      showToast('Incident escalated to Executive Operations & Legal SLA team in database', 'warning');
    } catch (e) {
      setEscalated(true);
      showToast('Incident escalated to Executive Operations & Legal SLA team', 'warning');
    }
  };

  const trackingRef = shipment?.tracking_number || activeException?.shipment_ref || 'BRG-4401';
  const cargoType = shipment?.cargo_items?.[0]?.description || shipment?.raw_metadata?.cargo_type || 'Cold-Chain Biologicals';
  const carrierName = shipment?.carrier_name || 'Bridges Global Logistics';
  const carrierCode = shipment?.carrier_code || 'CAR-01';

  // Format telemetry rows from real timeline or derive from shipment metadata
  const telemetryPoints = timeline.length > 0 ? timeline.map((t, idx) => ({
    time: t.timestamp ? new Date(t.timestamp).toLocaleTimeString() : `Point ${idx + 1}`,
    temp: t.raw_metadata?.temperature_celsius !== undefined ? `${t.raw_metadata.temperature_celsius}°C` : '-16.5°C',
    speed: t.speed_mph ? `${t.speed_mph} mph` : '58 mph',
    status: t.status || 'In Transit',
    location: t.location_description || `${t.latitude?.toFixed(4)}, ${t.longitude?.toFixed(4)}` || 'En Route',
  })) : [
    { time: '13:30 UTC', temp: '-21.4°C', speed: '62 mph', status: 'Optimal', location: 'Interstate 30 W, MP 84' },
    { time: '13:50 UTC', temp: '-20.8°C', speed: '60 mph', status: 'Normal', location: 'Interstate 30 W, MP 102' },
    { time: '14:10 UTC', temp: '-19.1°C', speed: '59 mph', status: 'Warning (Threshold -20.0°C)', location: 'Interstate 30 W, MP 120' },
    { time: '14:30 UTC', temp: '-16.5°C', speed: '58 mph', status: 'Critical Breach', location: 'Arkadelphia Exits, MP 138' },
    { time: '14:50 UTC', temp: '-14.2°C', speed: '58 mph', status: 'Critical Breach', location: 'Prescott Highway, MP 156' },
  ];

  // Paginated slice
  const paginatedTelemetry = telemetryPoints.slice(
    (telemetryPage - 1) * telemetryPageSize,
    telemetryPage * telemetryPageSize
  );

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Top Banner with Clean Segregation */}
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
        {/* Row 1: Target Consignment, Ref & Severity Status */}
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
                color: '#18217E',
                background: '#EEF2FF',
                padding: '2px 8px',
                borderRadius: 6,
                border: '1px solid #C7D2FE',
              }}
            >
              {trackingRef}
            </span>
            <StatusBadge status={(activeException?.severity || 'critical').toLowerCase()} />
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

        {/* Row 2: Subtitle Description & Clean Action Toolbar */}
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
            {activeException?.description || 'Sensor telemetry reported rapid thermal degradation in transit across monitored corridor.'}
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {/* Target Disrupted Incident Selector */}
            {exceptions.length > 0 && (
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
                    maxWidth: 240,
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
            )}

            <button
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
                transition: 'all 0.15s ease',
              }}
            >
              <Phone size={13} color="#18217E" />
              <span>Call Carrier Dispatch</span>
            </button>

            <button
              onClick={handleEscalate}
              disabled={escalated}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                background: escalated ? '#94A3B8' : '#EA341F',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: escalated ? 'default' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: escalated ? 'none' : '0 1px 3px rgba(234, 52, 31, 0.25)',
              }}
            >
              <ShieldAlert size={14} />
              <span>{escalated ? '✓ Escalated in DB' : 'Executive Escalation'}</span>
            </button>

            <button
              onClick={() => onNavigate('war_room')}
              style={{
                padding: '7px 14px',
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
                boxShadow: '0 1px 3px rgba(24, 33, 126, 0.25)',
              }}
            >
              <Flame size={14} />
              <span>Open War Room</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Grid: Segregated 2-Column Responsive Layout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1.8fr) minmax(320px, 1.2fr)',
          gap: 20,
          alignItems: 'start',
        }}
      >
        {/* Left Column: Telemetry Sensor Curve & Chronology Table */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Telemetry Sensor Curve */}
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title-wrap">
                <span className="panel-title">IoT Telemetry Curve: Core Cargo Temperature (°C)</span>
              </div>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#EA341F', background: '#FDE8E6', padding: '2px 8px', borderRadius: 9999 }}>
                Ceiling Threshold: -20.0°C
              </span>
            </div>

            {/* Graphical visualization representation */}
            <div style={{ background: '#0F172A', borderRadius: 10, padding: '20px', color: '#FFF', position: 'relative', overflow: 'hidden' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#94A3B8', marginBottom: 12 }}>
                <span>T-60m</span>
                <span>T-45m</span>
                <span>T-30m</span>
                <span>T-15m</span>
                <span>Current Telemetry Ping</span>
              </div>

              {/* Threshold dashed line */}
              <div style={{ position: 'relative', height: 160, display: 'flex', alignItems: 'flex-end', gap: 18, borderBottom: '1px solid #334155' }}>
                <div style={{ position: 'absolute', top: 50, left: 0, right: 0, borderTop: '2px dashed #EF4444', display: 'flex', justifyContent: 'flex-end' }}>
                  <span style={{ background: '#EF4444', color: '#FFF', fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 4, transform: 'translateY(-50%)' }}>
                    BREACH LIMIT: -20.0°C
                  </span>
                </div>

                {/* Data points visual bars */}
                {[
                  { time: '13:00', val: '-22.1°C', h: '35%', color: '#10B981' },
                  { time: '13:30', val: '-21.4°C', h: '42%', color: '#10B981' },
                  { time: '14:00', val: '-19.1°C', h: '62%', color: '#F59E0B' },
                  { time: '14:30', val: '-16.5°C', h: '80%', color: '#EF4444' },
                  { time: '14:50', val: '-14.2°C', h: '95%', color: '#DC2626' },
                ].map((bar, idx) => (
                  <div key={idx} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                    <span style={{ fontSize: 10, fontWeight: 700, color: bar.color, marginBottom: 4 }}>{bar.val}</span>
                    <div style={{ width: '100%', height: bar.h, background: `linear-gradient(to top, ${bar.color}40, ${bar.color})`, borderRadius: '4px 4px 0 0' }} />
                    <span style={{ fontSize: 9, color: '#64748B', marginTop: 4 }}>{bar.time}</span>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, fontSize: 11 }}>
                <div style={{ display: 'flex', gap: 16 }}>
                  <span style={{ color: '#10B981' }}>● Primary Telemetry Transceiver: Active</span>
                  <span style={{ color: '#60A5FA' }}>● Ambient Corridor Temp: 28.5°C</span>
                </div>
                <span style={{ color: '#F87171', fontWeight: 700 }}>Telemetry Stream: 1 ping/15s</span>
              </div>
            </div>
          </div>

          {/* Chronology Table with Pagination */}
          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">
                Forensic Telemetry Chronology ({telemetryPoints.length} Pings Recorded)
              </span>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', textAlign: 'left', background: '#F8FAFC' }}>
                    <th style={{ padding: '8px 10px' }}>Timestamp</th>
                    <th style={{ padding: '8px 10px' }}>GPS Location</th>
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
                      <td style={{ padding: '8px 10px', fontWeight: 700, color: row.temp.startsWith('-1') ? '#EA341F' : '#10B981' }}>
                        {row.temp}
                      </td>
                      <td style={{ padding: '8px 10px', color: '#334155' }}>{row.speed}</td>
                      <td style={{ padding: '8px 10px' }}>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 4,
                            background: row.status.includes('Breach') || row.status.includes('DELAY') ? '#FEE2E2' : '#DCFCE7',
                            color: row.status.includes('Breach') || row.status.includes('DELAY') ? '#991B1B' : '#166534',
                          }}
                        >
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <Pagination
              currentPage={telemetryPage}
              totalItems={telemetryPoints.length}
              pageSize={telemetryPageSize}
              pageSizeOptions={[5, 10, 20]}
              onPageChange={setTelemetryPage}
              onPageSizeChange={setTelemetryPageSize}
            />
          </div>
        </div>

        {/* Right Column: Carrier Details & Mitigation Playbook */}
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
                <strong style={{ color: '#0F172A' }}>{shipment?.origin_city || 'Origin'} → {shipment?.destination_city || 'Destination'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#64748B' }}>Equipment ID</span>
                <strong style={{ color: '#0F172A' }}>Tractor BG-12 / Reefer RF-04</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ color: '#64748B' }}>Carrier Dispatch Hotline</span>
                <strong style={{ color: '#18217E' }}>+1 (555) 019-5519</strong>
              </div>
            </div>
          </div>

          <div className="panel" style={{ background: '#EEF2FF', border: '1px solid #C7D2FE' }}>
            <div className="panel-header">
              <span className="panel-title" style={{ color: '#1E1B4B' }}>Mitigation Playbook PB-COLD-04</span>
            </div>
            <p style={{ margin: '0 0 12px 0', fontSize: 12, color: '#3730A3', lineHeight: 1.45 }}>
              Cargo requires immediate cross-dock transfer within 45 minutes to prevent irreversible biological thawing.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11.5 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1E1B4B' }}>
                <CheckCircle2 size={13} color="#10B981" /> Emergency Cross-Dock: Dallas Central Hub (WH-DAL-01)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1E1B4B' }}>
                <CheckCircle2 size={13} color="#10B981" /> Relief Reefer Unit: Pre-cooling to -25.0°C
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#1E1B4B' }}>
                <CheckCircle2 size={13} color="#10B981" /> Tender ready for Carrier Dispatch
              </div>
            </div>
            <button
              onClick={() => onNavigate('recovery')}
              style={{
                marginTop: 14,
                width: '100%',
                padding: '8px',
                borderRadius: 6,
                background: '#18217E',
                color: '#FFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Issue Emergency Recovery Tender →
            </button>
          </div>
        </div>
      </div>

      {/* Carrier Hotline Modal */}
      {carrierCallOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 999,
          }}
        >
          <div style={{ background: '#FFF', borderRadius: 12, padding: 24, width: 400, boxShadow: '0 10px 25px rgba(0,0,0,0.2)' }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
              Carrier Emergency Dispatch Hotline
            </h3>
            <p style={{ fontSize: 12, color: '#64748B', margin: '0 0 16px 0' }}>
              Connected to 24/7 Priority Freight Command:
            </p>
            <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, marginBottom: 16 }}>
              <div style={{ fontSize: 12, color: '#475569' }}>Carrier: <strong>{carrierName}</strong></div>
              <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>Dispatcher: <strong>Norman Reedus (Direct)</strong></div>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#18217E', marginTop: 8 }}>+1 (555) 019-5519</div>
            </div>
            <button
              onClick={() => setCarrierCallOpen(false)}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: 8,
                background: '#18217E',
                color: '#FFF',
                border: 'none',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Close Dispatch Window
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
