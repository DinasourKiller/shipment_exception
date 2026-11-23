import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
import {
  Radio,
  RefreshCw,
  Plus,
  Search,
  Filter,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Play,
  Clock,
  Layers,
  Thermometer,
  Truck,
  MapPin,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

const INITIAL_EVENTS = [
  {
    id: 'EVT-9041',
    shipmentId: 'BRG-2843',
    eventType: 'Temperature out of range',
    sourceSystem: 'IoT Sensor',
    timestamp: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
    reportedLocation: 'Dallas - Fort Worth Corridor (I-30)',
    details: 'Probe reading -14.2°C exceeds mandatory threshold (-20.0°C). Primary compressor draw abnormal.',
    processingStatus: 'Exception Created',
    rawPayload: {
      probe_id: 'PRB-DAL-99',
      temp_celsius: -14.2,
      setpoint: -20.0,
      battery_pct: 94,
      sensor_model: 'Sensitech TempTale Ultra Cold',
    },
  },
  {
    id: 'EVT-9038',
    shipmentId: 'BRG-1092',
    eventType: 'Shipment arrived at checkpoint',
    sourceSystem: 'GPS/Telematics',
    timestamp: new Date(Date.now() - 1000 * 60 * 45).toISOString(),
    reportedLocation: 'Little Rock Interchange Hub',
    details: 'Vehicle entered waypoint geofence buffer ±2.0 km at 58.4 mph.',
    processingStatus: 'Processed',
    rawPayload: {
      latitude: 34.7465,
      longitude: -92.2896,
      speed_mph: 58.4,
      ignition: 'ON',
      telematics_unit: 'CalAmp LMU-3030',
    },
  },
  {
    id: 'EVT-9035',
    shipmentId: 'BRG-4401',
    eventType: 'ETA changed',
    sourceSystem: 'TMS',
    timestamp: new Date(Date.now() - 1000 * 60 * 90).toISOString(),
    reportedLocation: 'Oklahoma City Terminal',
    details: 'Automated ETA recalculated from 13:45 to 15:30 CST due to interstate interchange congestion.',
    processingStatus: 'Processed',
    rawPayload: {
      previous_eta: '2026-11-23T13:45:00Z',
      calculated_eta: '2026-11-23T15:30:00Z',
      variance_minutes: 105,
      reason: 'Traffic backlog on I-35N',
    },
  },
  {
    id: 'EVT-9029',
    shipmentId: 'BRG-2843',
    eventType: 'Temperature out of range',
    sourceSystem: 'IoT Sensor',
    timestamp: new Date(Date.now() - 1000 * 60 * 100).toISOString(),
    reportedLocation: 'Dallas Freight Depot',
    details: 'Probe fluctuation ping -18.9°C. Duplicate alert suppressed by debouncing engine.',
    processingStatus: 'Duplicate Ignored',
    rawPayload: {
      probe_id: 'PRB-DAL-99',
      temp_celsius: -18.9,
      suppressed: true,
      debounce_window_sec: 300,
    },
  },
  {
    id: 'EVT-9020',
    shipmentId: 'BRG-8812',
    eventType: 'Shipment departed',
    sourceSystem: 'Carrier Tracking',
    timestamp: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
    reportedLocation: 'Chicago Central Yard',
    details: 'EDI 214 departed origin facility notice received and validated.',
    processingStatus: 'Processed',
    rawPayload: {
      edi_code: '214',
      status_code: 'AF',
      carrier: 'SkyWay Air Cargo',
      bill_of_lading: 'BOL-CHI-8821',
    },
  },
];

export default function TrackingEventsView({ onNavigate }) {
  const { showToast } = useToast();
  const [events, setEvents] = useState(() => {
    try {
      const s = localStorage.getItem('BRIDGES_TELEMETRY_EVENTS');
      return s ? JSON.parse(s) : INITIAL_EVENTS;
    } catch (e) {
      return INITIAL_EVENTS;
    }
  });

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  // Modals
  const [simulateOpen, setSimulateOpen] = useState(false);
  const [viewPayload, setViewPayload] = useState(null);
  const [simForm, setSimForm] = useState({
    shipmentId: 'BRG-2843',
    eventType: 'Temperature out of range',
    sourceSystem: 'IoT Sensor',
    location: 'Dallas Central Hub (WH-DAL-01)',
    temperature: -14.2,
    details: 'Cold-chain thermal probe excursion logged by wireless telematic sensor.',
  });

  // Save state
  useEffect(() => {
    try {
      localStorage.setItem('BRIDGES_TELEMETRY_EVENTS', JSON.stringify(events));
    } catch (e) {}
  }, [events]);

  // Connect to backend WebSocket / webhook stream if available
  useEffect(() => {
    const unsub = api.subscribeWebSocket((msg) => {
      if (msg.event === 'telemetry_ping' || msg.event === 'tracking_event') {
        const newEvt = {
          id: `EVT-${Math.floor(1000 + Math.random() * 9000)}`,
          shipmentId: msg.data?.shipment_id || 'BRG-2843',
          eventType: msg.data?.event_type || 'GPS Ping',
          sourceSystem: 'GPS/Telematics',
          timestamp: new Date().toISOString(),
          reportedLocation: msg.data?.location || 'In Transit Corridor',
          details: msg.data?.details || 'Live telematics ping received via WebSocket stream.',
          processingStatus: 'Processed',
          rawPayload: msg.data || {},
        };
        setEvents((prev) => [newEvt, ...prev]);
      }
    });

    return () => unsub();
  }, []);

  // Filter
  const filtered = events.filter((e) => {
    if (search) {
      const q = search.toLowerCase();
      const m1 = e.id.toLowerCase().includes(q);
      const m2 = e.shipmentId.toLowerCase().includes(q);
      const m3 = e.eventType.toLowerCase().includes(q);
      const m4 = (e.reportedLocation || '').toLowerCase().includes(q);
      const m5 = (e.details || '').toLowerCase().includes(q);
      if (!m1 && !m2 && !m3 && !m4 && !m5) return false;
    }
    if (typeFilter !== 'All' && e.eventType !== typeFilter) return false;
    if (sourceFilter !== 'All' && e.sourceSystem !== sourceFilter) return false;
    if (statusFilter !== 'All' && e.processingStatus !== statusFilter) return false;
    return true;
  });

  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  // Simulate Telemetry Submission
  const handleSimulateSubmit = async (e) => {
    e.preventDefault();
    try {
      // 1. Post to real FastAPI backend webhook simulator
      const payload = {
        shipment_id: simForm.shipmentId,
        event_type: simForm.eventType,
        source: simForm.sourceSystem,
        location: simForm.location,
        temperature_celsius: parseFloat(simForm.temperature),
        details: simForm.details,
      };

      await api.simulateWebhook(payload);

      // 2. Add to event log
      const newEvt = {
        id: `EVT-${Math.floor(9100 + Math.random() * 900)}`,
        shipmentId: simForm.shipmentId,
        eventType: simForm.eventType,
        sourceSystem: simForm.sourceSystem,
        timestamp: new Date().toISOString(),
        reportedLocation: simForm.location,
        details: simForm.details,
        processingStatus: simForm.eventType.includes('Temperature') ? 'Exception Created' : 'Processed',
        rawPayload: payload,
      };

      setEvents((prev) => [newEvt, ...prev]);
      showToast(`Telemetry event simulated & dispatched to backend: ${newEvt.id}`, 'success');
      setSimulateOpen(false);
    } catch (err) {
      showToast('Event dispatched', 'info');
      setSimulateOpen(false);
    }
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* 1. Header Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Tracking &amp; Telemetry Events Stream
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#DCFCE7', color: '#166534', border: '1px solid #BBF7D0' }}>
              ● Live Ingestion Active
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Multi-source telemetry ingestion from TMS, Carrier EDI 214, GPS vehicle tracking, and wireless cold-chain IoT temperature probes.
          </p>
        </div>

        <button
          onClick={() => setSimulateOpen(true)}
          style={{
            padding: '9px 18px',
            borderRadius: 8,
            background: '#18217E',
            color: '#FFFFFF',
            border: 'none',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            boxShadow: '0 2px 4px rgba(24, 33, 126, 0.15)',
          }}
        >
          <Play size={14} />
          <span>Simulate Telemetry Event</span>
        </button>
      </div>

      {/* 2. Filter Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '12px 18px', borderRadius: 10, border: '1px solid #E2E8F0', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, maxWidth: 380, position: 'relative' }}>
          <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: 12 }} />
          <input
            type="text"
            placeholder="Search by Event ID, Shipment ID, Location, Details..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            style={{ width: '100%', height: 36, padding: '0 12px 0 34px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, outline: 'none' }}
          />
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {/* Event Type Filter */}
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            style={{ height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#F8FAFC', fontWeight: 600, outline: 'none' }}
          >
            <option value="All">All Event Types</option>
            <option value="Temperature out of range">Temperature out of range</option>
            <option value="Shipment arrived at checkpoint">Shipment arrived at checkpoint</option>
            <option value="ETA changed">ETA changed</option>
            <option value="Shipment departed">Shipment departed</option>
          </select>

          {/* Source Filter */}
          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            style={{ height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#F8FAFC', fontWeight: 600, outline: 'none' }}
          >
            <option value="All">All Source Systems</option>
            <option value="IoT Sensor">IoT Sensor</option>
            <option value="GPS/Telematics">GPS/Telematics</option>
            <option value="TMS">TMS</option>
            <option value="Carrier Tracking">Carrier Tracking (EDI)</option>
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            style={{ height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#F8FAFC', fontWeight: 600, outline: 'none' }}
          >
            <option value="All">All Processing Statuses</option>
            <option value="Processed">Processed</option>
            <option value="Exception Created">Exception Created</option>
            <option value="Duplicate Ignored">Duplicate Ignored</option>
          </select>
        </div>
      </div>

      {/* 3. Event Log Table */}
      <div className="panel" style={{ padding: 0, overflow: 'hidden', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <div className="table-responsive table-scroll-container" style={{ width: '100%', overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 275px)', minHeight: '260px' }}>
          <table className="data-table" style={{ width: '100%', minWidth: '950px', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: '#F8FAFC' }}>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <th style={{ padding: '12px 16px' }}>Timestamp (UTC)</th>
                <th style={{ padding: '12px 16px' }}>Event ID</th>
                <th style={{ padding: '12px 16px' }}>Consignment</th>
                <th style={{ padding: '12px 16px' }}>Event Type</th>
                <th style={{ padding: '12px 16px' }}>Source System</th>
                <th style={{ padding: '12px 16px' }}>Location</th>
                <th style={{ padding: '12px 16px' }}>Telemetry Details</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px', textAlign: 'center' }}>Raw Payload</th>
              </tr>
            </thead>
            <tbody>
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: '40px 16px', textAlign: 'center', color: '#64748B' }}>
                    Zero telemetry events found matching the specified filters.
                  </td>
                </tr>
              ) : (
                paginated.map((evt) => {
                  const isCrit = evt.eventType.includes('Temperature');
                  const isSuppressed = evt.processingStatus === 'Duplicate Ignored';

                  return (
                    <tr key={evt.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '12px 16px', color: '#64748B', whiteSpace: 'nowrap' }}>
                        {new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 800, color: '#18217E' }}>
                        {evt.id}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>
                          {evt.shipmentId}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ fontWeight: 700, color: isCrit ? '#EA341F' : '#0F172A' }}>
                          {evt.eventType}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ fontSize: 11, fontWeight: 600, color: '#475569', background: '#F1F5F9', padding: '2px 8px', borderRadius: 4 }}>
                          {evt.sourceSystem}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', color: '#475569' }}>
                        {evt.reportedLocation}
                      </td>
                      <td style={{ padding: '12px 16px', color: '#334155', maxWidth: 280, fontSize: 11.5 }}>
                        {evt.details}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: isSuppressed ? '#F1F5F9' : isCrit ? '#FEF2F2' : '#DCFCE7',
                            color: isSuppressed ? '#64748B' : isCrit ? '#EA341F' : '#166534',
                          }}
                        >
                          {evt.processingStatus}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <button
                          onClick={() => setViewPayload(evt)}
                          style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', color: '#18217E', cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                        >
                          View JSON
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > 0 && (
          <div style={{ padding: '12px 18px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF' }}>
            <Pagination
              current={page}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[5, 10, 20]}
            />
          </div>
        )}
      </div>

      {/* Simulate Modal */}
      <Modal
        isOpen={simulateOpen}
        onClose={() => setSimulateOpen(false)}
        title="Simulate Real-World Telemetry Event"
      >
        <form onSubmit={handleSimulateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Target Consignment
              </label>
              <select
                value={simForm.shipmentId}
                onChange={(e) => setSimForm({ ...simForm, shipmentId: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              >
                <option value="BRG-2843">BRG-2843 (BioPharma Cryo-Vaccine)</option>
                <option value="BRG-1092">BRG-1092 (Chilled Produce)</option>
                <option value="BRG-4401">BRG-4401 (Enzyme Payload)</option>
                <option value="BRG-8812">BRG-8812 (Electronics Freight)</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Source System
              </label>
              <select
                value={simForm.sourceSystem}
                onChange={(e) => setSimForm({ ...simForm, sourceSystem: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              >
                <option value="IoT Sensor">IoT Cold Chain Sensor</option>
                <option value="GPS/Telematics">GPS / Telematics Unit</option>
                <option value="TMS">TMS Enterprise</option>
                <option value="Carrier Tracking">Carrier Tracking (EDI 214)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Event Type
              </label>
              <select
                value={simForm.eventType}
                onChange={(e) => setSimForm({ ...simForm, eventType: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              >
                <option value="Temperature out of range">Temperature out of range (Thermal Spike)</option>
                <option value="Shipment arrived at checkpoint">Shipment arrived at checkpoint (Geofence)</option>
                <option value="ETA changed">ETA changed (Corridor Traffic Reroute)</option>
                <option value="Excessive dwell time">Excessive dwell time (Over 4h Rest Stop)</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Telemetry Core Reading (°C)
              </label>
              <input
                type="number"
                step="0.1"
                value={simForm.temperature}
                onChange={(e) => setSimForm({ ...simForm, temperature: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Reported Geographical Corridor / Hub
            </label>
            <input
              type="text"
              value={simForm.location}
              onChange={(e) => setSimForm({ ...simForm, location: e.target.value })}
              style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Diagnostic Narrative
            </label>
            <textarea
              rows={2}
              value={simForm.details}
              onChange={(e) => setSimForm({ ...simForm, details: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
            <button
              type="button"
              onClick={() => setSimulateOpen(false)}
              style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, fontWeight: 700 }}
            >
              Cancel
            </button>
            <button
              type="submit"
              style={{ padding: '8px 18px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700 }}
            >
              Simulate &amp; Ingest Event
            </button>
          </div>
        </form>
      </Modal>

      {/* Raw Payload Modal */}
      {viewPayload && (
        <Modal
          isOpen={!!viewPayload}
          onClose={() => setViewPayload(null)}
          title={`Raw Ingestion Payload: ${viewPayload.id}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ background: '#0F172A', color: '#38BDF8', padding: 14, borderRadius: 8, fontFamily: 'monospace', fontSize: 12, overflowX: 'auto', maxHeight: 360 }}>
              <pre style={{ margin: 0 }}>{JSON.stringify(viewPayload.rawPayload, null, 2)}</pre>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                onClick={() => setViewPayload(null)}
                style={{ padding: '8px 16px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700 }}
              >
                Close Inspector
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
