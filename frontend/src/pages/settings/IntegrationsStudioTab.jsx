import React, { useEffect, useState } from 'react';
import {
  Plug,
  Plus,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Trash2,
  Copy,
  Play,
  ArrowRight,
  ArrowLeft,
  Sliders,
  Shield,
  Send,
} from 'lucide-react';
import Modal from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import api from '../../services/api';

const CANONICAL_SHIPMENT_FIELDS = [
  { key: 'external_reference', label: 'External Reference ID *' },
  { key: 'order_number', label: 'Order Number' },
  { key: 'tracking_number', label: 'Tracking Number' },
  { key: 'status', label: 'Shipment Status' },
  { key: 'transport_mode', label: 'Transport Mode' },
  { key: 'carrier_code', label: 'Carrier Code' },
  { key: 'carrier_name', label: 'Carrier Name' },
  { key: 'origin_city', label: 'Origin City' },
  { key: 'destination_city', label: 'Destination City' },
  { key: 'estimated_delivery', label: 'Estimated Delivery (ISO)' },
];

const CANONICAL_TELEMETRY_FIELDS = [
  { key: 'tracking_number', label: 'Tracking / Device ID *' },
  { key: 'latitude', label: 'Latitude *' },
  { key: 'longitude', label: 'Longitude *' },
  { key: 'temperature', label: 'Temperature' },
  { key: 'speed_kmh', label: 'Speed' },
  { key: 'location_name', label: 'Location Name' },
  { key: 'event_code', label: 'Event Code' },
];

export default function IntegrationsStudioTab() {
  const { showToast } = useToast();
  const [connectors, setConnectors] = useState([]);
  const [presets, setPresets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState(null);

  const [form, setForm] = useState({
    slug: '',
    name: '',
    description: '',
    connector_type: 'ERP_TMS',
    provider_preset: 'MENDIX',
    base_url: '',
    auth_type: 'API_KEY',
    auth_header_name: 'X-API-Key',
    api_key_or_secret: '',
    sync_mode: 'BIDIRECTIONAL',
    pull_endpoint: '/shipments/{ref}',
    batch_endpoint: '/shipments',
    health_endpoint: '/health',
    timeout_seconds: 10,
    max_retries: 3,
    outbound_enabled: false,
    outbound_url: '',
    outbound_events: ['EXCEPTION_CREATED', 'EXCEPTION_RESOLVED'],
    is_active: true,
  });

  const [mappingEntity, setMappingEntity] = useState('SHIPMENT');
  const [fieldMap, setFieldMap] = useState({});
  const [unitConversions, setUnitConversions] = useState({});
  const [sampleJsonText, setSampleJsonText] = useState('{\n  "mendixId": "MDX-SHP-1001",\n  "orderNumber": "ORD-2026-1001",\n  "trackingNumber": "TRK-2026-1001",\n  "statusCode": "IN_TRANSIT"\n}');
  const [discoveredKeys, setDiscoveredKeys] = useState([]);
  const [transformPreview, setTransformPreview] = useState(null);

  // Live Webhook & IoT Telemetry Simulator state
  const [simShipments, setSimShipments] = useState([]);
  const [simTracking, setSimTracking] = useState('');
  const [simType, setSimType] = useState('telemetry');
  const [simLat, setSimLat] = useState('17.7307');
  const [simLng, setSimLng] = useState('83.3044');
  const [simTemp, setSimTemp] = useState('19.5');
  const [simCustomJson, setSimCustomJson] = useState('{\n  "tracking_number": "TRK-2026-7302",\n  "latitude": 17.7307,\n  "longitude": 83.3044,\n  "temperature": -12.4,\n  "speed_kmh": 68.0,\n  "event_code": "TEMPERATURE_BREACH",\n  "notes": "Simulated IoT sensor alert"\n}');
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState(null);
  const [sinkItems, setSinkItems] = useState([]);

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll() {
    setLoading(true);
    try {
      const [cRes, pRes, sRes, sinkRes] = await Promise.allSettled([
        api.getIntegrations(),
        api.getIntegrationPresets(),
        api.getShipments({ limit: 50 }),
        api.getMockWebhookSink(),
      ]);
      if (cRes.status === 'fulfilled' && cRes.value?.ok && cRes.value?.data) {
        setConnectors(cRes.value.data.data || []);
      }
      if (pRes.status === 'fulfilled' && pRes.value?.ok && pRes.value?.data) {
        setPresets(pRes.value.data.data || []);
      }
      if (sRes.status === 'fulfilled' && sRes.value?.ok && sRes.value?.data?.data) {
        const items = sRes.value.data.data.items || sRes.value.data.data || [];
        if (Array.isArray(items)) {
          setSimShipments(items);
          if (items.length > 0) {
            setSimTracking((prev) => prev || items[0].tracking_number || items[0].external_reference || '');
          }
        }
      }
      if (sinkRes.status === 'fulfilled' && sinkRes.value?.ok && Array.isArray(sinkRes.value?.data?.items)) {
        setSinkItems(sinkRes.value.data.items);
      }
    } catch (e) {
      showToast('Failed to load integration connectors.', 'error');
    } finally {
      setLoading(false);
    }
  }

  const handleRunSimulation = async () => {
    setSimRunning(true);
    setSimResult(null);
    try {
      let res;
      if (simType === 'custom_json') {
        let parsed;
        try {
          parsed = JSON.parse(simCustomJson);
        } catch {
          showToast('Invalid JSON payload in simulator.', 'error');
          setSimRunning(false);
          return;
        }
        res = await api.sendWebhookPayload('/webhooks/ingest', {
          source: parsed.mendixId ? 'mendix' : 'iot_telemetry',
          payload: parsed,
        });
      } else {
        const extra = {};
        if (simLat !== '') extra.latitude = Number(simLat);
        if (simLng !== '') extra.longitude = Number(simLng);
        if (simTemp !== '') extra.temperature = Number(simTemp);
        res = await api.simulateWebhook(simType, simTracking || null, extra);
      }
      if (res?.ok) {
        setSimResult(res.data?.data || res.data);
        showToast(res.data?.message || 'Simulated webhook processed successfully!', 'success');
        const sinkRes = await api.getMockWebhookSink();
        if (sinkRes?.ok && Array.isArray(sinkRes.data?.items)) {
          setSinkItems(sinkRes.data.items);
        }
      } else {
        showToast(res?.data?.error?.message || res?.data?.detail || res?.error || 'Simulation failed.', 'error');
      }
    } catch {
      showToast('Network error executing webhook simulation.', 'error');
    } finally {
      setSimRunning(false);
    }
  };

  const openWizardWithPreset = (preset) => {
    const isTelemetry = preset.connector_type === 'IOT_TELEMETRY';
    const sample = isTelemetry ? preset.sample_telemetry : preset.sample_shipment;
    setForm({
      slug: `${preset.preset.toLowerCase()}-${Date.now().toString().slice(-4)}`,
      name: preset.name,
      description: `${preset.name} dynamic connector`,
      connector_type: preset.connector_type,
      provider_preset: preset.preset,
      base_url: preset.preset === 'MENDIX' ? 'http://127.0.0.1:8000/api/v1/mock/mendix' : isTelemetry ? 'http://127.0.0.1:8000/api/v1/mock/iot' : '',
      auth_type: preset.auth_type,
      auth_header_name: preset.auth_header_name || 'X-API-Key',
      api_key_or_secret: '',
      sync_mode: preset.sync_mode,
      pull_endpoint: preset.pull_endpoint || '',
      batch_endpoint: preset.batch_endpoint || '',
      health_endpoint: preset.health_endpoint || '/health',
      timeout_seconds: 10,
      max_retries: 3,
      outbound_enabled: false,
      outbound_url: '',
      outbound_events: ['EXCEPTION_CREATED', 'EXCEPTION_RESOLVED'],
      is_active: true,
    });
    setMappingEntity(isTelemetry ? 'TELEMETRY' : 'SHIPMENT');
    setFieldMap(preset.default_field_map || {});
    setUnitConversions({});
    setSampleJsonText(JSON.stringify(sample || {}, null, 2));
    setTransformPreview(null);
    setDiscoveredKeys([]);
    setWizardStep(2);
    setWizardOpen(true);
  };

  const handleTestTransform = async () => {
    try {
      const parsed = JSON.parse(sampleJsonText);
      const res = await api.testPayloadTransform({
        entity_type: mappingEntity,
        sample_payload: parsed,
        mapping: {
          entity_type: mappingEntity,
          field_map: fieldMap,
          status_map: {},
          transport_map: {},
          unit_conversions: unitConversions,
        },
      });
      if (res.ok && res.data?.data) {
        setDiscoveredKeys(res.data.data.discovered_keys || []);
        setTransformPreview(res.data.data.canonical_preview || {});
        showToast('Payload keys discovered and transform preview updated.', 'success');
      } else {
        showToast(res.error || 'Failed to test payload transform.', 'error');
      }
    } catch (e) {
      showToast('Invalid JSON in sample payload.', 'error');
    }
  };

  const handleCreateConnector = async () => {
    setSaving(true);
    try {
      let parsedSample = null;
      try {
        parsedSample = JSON.parse(sampleJsonText);
      } catch {
        parsedSample = null;
      }
      const payload = {
        ...form,
        base_url: form.base_url?.trim() || null,
        outbound_url: form.outbound_url?.trim() || null,
        api_key_or_secret: form.api_key_or_secret?.trim() || null,
        mappings: [
          {
            entity_type: mappingEntity,
            field_map: fieldMap,
            status_map: {},
            transport_map: {},
            unit_conversions: unitConversions,
            sample_payload: parsedSample,
          },
        ],
      };
      const res = await api.createIntegration(payload);
      if (res.ok) {
        showToast(`Connector "${form.name}" created and ready!`, 'success');
        setWizardOpen(false);
        loadAll();
      } else {
        showToast(res.error || 'Failed to create connector.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async (conn) => {
    setTestingId(conn.id);
    try {
      const res = await api.testIntegrationConnection(conn.id);
      if (res.ok && res.data?.data?.healthy) {
        showToast(`${conn.name}: ${res.data.data.detail}`, 'success');
      } else {
        showToast(`${conn.name}: ${res.data?.data?.detail || res.error || 'Connection failed'}`, 'error');
      }
      loadAll();
    } finally {
      setTestingId(null);
    }
  };

  const handleSendTestWebhook = async (conn) => {
    const sample = conn.mappings?.[0]?.sample_payload || {
      tracking_number: 'TRK-TEST-001',
      latitude: 19.076,
      longitude: 72.8777,
      temperature: -20.0,
      event_code: 'GPS_PING',
    };
    const res = await api.sendDynamicWebhookTest(conn.slug, sample);
    if (res.ok) {
      showToast(`Test webhook ingested via /webhooks/dynamic/${conn.slug}!`, 'success');
      loadAll();
    } else {
      showToast(res.error || 'Webhook test failed.', 'error');
    }
  };

  const handleToggleActive = async (conn) => {
    const res = await api.updateIntegration(conn.id, { is_active: !conn.is_active });
    if (res.ok) {
      showToast(`${conn.name} ${!conn.is_active ? 'enabled' : 'disabled'}.`, 'success');
      loadAll();
    }
  };

  const handleDelete = async (conn) => {
    const res = await api.deleteIntegration(conn.id);
    if (res.ok) {
      showToast(`Deleted connector "${conn.name}".`, 'info');
      loadAll();
    }
  };

  const copyWebhookUrl = (slug) => {
    const url = `${window.location.origin}/api/v1/webhooks/dynamic/${slug}`;
    navigator.clipboard?.writeText(url);
    showToast(`Copied webhook URL: ${url}`, 'success');
  };

  const targetFields = mappingEntity === 'TELEMETRY' ? CANONICAL_TELEMETRY_FIELDS : CANONICAL_SHIPMENT_FIELDS;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header Card */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Plug size={18} color="#2563EB" />
            <span>Dynamic Integrations &amp; Connector Studio</span>
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Connect Mendix, SAP, IoT GPS gateways, or any custom REST/Webhook system with visual no-code field mapping.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={loadAll}
            style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
          <button
            onClick={() => { setWizardStep(1); setWizardOpen(true); }}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Plus size={14} />
            <span>Add Integration</span>
          </button>
        </div>
      </div>

      {/* Connector Cards */}
      {loading ? (
        <div style={{ background: '#FFFFFF', padding: 32, borderRadius: 12, border: '1px solid #E2E8F0', textAlign: 'center', color: '#64748B', fontSize: 13 }}>
          Loading configured integrations...
        </div>
      ) : connectors.length === 0 ? (
        <div style={{ background: '#FFFFFF', padding: 36, borderRadius: 12, border: '1px dashed #CBD5E1', textAlign: 'center' }}>
          <Plug size={28} color="#94A3B8" style={{ marginBottom: 8 }} />
          <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>No Custom Connectors Configured Yet</div>
          <p style={{ fontSize: 12.5, color: '#64748B', margin: '6px auto 16px', maxWidth: 460 }}>
            Click <strong>Add Integration</strong> to connect Mendix, SAP, an IoT GPS stream, or any custom JSON webhook in 3 guided steps.
          </p>
          <button
            onClick={() => { setWizardStep(1); setWizardOpen(true); }}
            style={{ padding: '9px 18px', borderRadius: 8, border: 'none', background: '#2563EB', color: '#FFFFFF', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
          >
            Launch Integration Wizard
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: 16 }}>
          {connectors.map((c) => (
            <div key={c.id} style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E2E8F0', padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 14.5, fontWeight: 800, color: '#0F172A' }}>{c.name}</span>
                    <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 9999, background: '#EFF6FF', color: '#1D4ED8' }}>
                      {c.provider_preset}
                    </span>
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                    Slug: <code>{c.slug}</code> • {c.connector_type} • {c.sync_mode}
                  </div>
                </div>
                <span style={{
                  fontSize: 11, fontWeight: 700, padding: '3px 9px', borderRadius: 9999,
                  background: c.is_active ? '#DCFCE7' : '#F1F5F9',
                  color: c.is_active ? '#166534' : '#64748B',
                }}>
                  {c.is_active ? 'Active' : 'Paused'}
                </span>
              </div>

              <div style={{ background: '#F8FAFC', borderRadius: 8, padding: '8px 10px', fontSize: 11.5, color: '#334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Webhook: <code>/api/v1/webhooks/dynamic/{c.slug}</code>
                </span>
                <button onClick={() => copyWebhookUrl(c.slug)} title="Copy Webhook URL" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#2563EB', padding: 2 }}>
                  <Copy size={13} />
                </button>
              </div>

              <div style={{ fontSize: 11.5, color: '#64748B', display: 'flex', justifyContent: 'space-between' }}>
                <span>Auth: <strong>{c.auth_type}</strong> {c.credentials_configured ? `(${c.masked_credential})` : '(None)'}</span>
                <span>
                  Health:{' '}
                  {c.last_health_status === 'UP' ? (
                    <strong style={{ color: '#166534' }}>UP</strong>
                  ) : c.last_health_status ? (
                    <strong style={{ color: '#DC2626' }}>{c.last_health_status}</strong>
                  ) : (
                    'Untested'
                  )}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 6, borderTop: '1px solid #F1F5F9' }}>
                <button
                  onClick={() => handleTestConnection(c)}
                  disabled={testingId === c.id}
                  style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                >
                  <Play size={12} />
                  <span>{testingId === c.id ? 'Testing...' : 'Test Connection'}</span>
                </button>
                <button
                  onClick={() => handleSendTestWebhook(c)}
                  style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                >
                  <Send size={12} />
                  <span>Send Test Payload</span>
                </button>
                <button
                  onClick={() => handleToggleActive(c)}
                  style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                >
                  {c.is_active ? 'Pause' : 'Enable'}
                </button>
                <button
                  onClick={() => handleDelete(c)}
                  style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', fontSize: 11.5, cursor: 'pointer', marginLeft: 'auto' }}
                  title="Delete Connector"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Live Webhook & IoT Telemetry Simulator (Local Testing Studio) */}
      <div className="panel" style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, borderBottom: '1px solid #F1F5F9', paddingBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 7 }}>
              <Send size={15} color="#2563EB" />
              <span>Live Webhook &amp; IoT Telemetry Simulator</span>
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
              Test Shipment Webhooks and IoT GPS/Thermal pings against your live PostgreSQL shipments without external devices.
            </p>
          </div>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#1D4ED8', background: '#EFF6FF', border: '1px solid #BFDBFE', padding: '3px 9px', borderRadius: 9999 }}>
            Local Sandbox Ready
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, alignItems: 'end' }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Target Shipment</label>
            <select
              value={simTracking}
              onChange={(e) => setSimTracking(e.target.value)}
              style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="">Auto / Generate New Reference</option>
              {simShipments.map((s) => {
                const trk = s.tracking_number || s.external_reference;
                return (
                  <option key={s.id} value={trk}>
                    {trk} ({s.origin_city || '?'} &rarr; {s.destination_city || '?'})
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Simulation Event</label>
            <select
              value={simType}
              onChange={(e) => {
                const v = e.target.value;
                setSimType(v);
                if (v === 'thermal_breach') setSimTemp('-12.4');
                else if (v === 'telemetry') setSimTemp('19.5');
              }}
              style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="telemetry">IoT GPS Telemetry Ping</option>
              <option value="thermal_breach">IoT Thermal Breach (-12.4°C)</option>
              <option value="carrier_scan">Carrier Hub Status Scan</option>
              <option value="mendix_shipment">Mendix ERP Shipment Webhook</option>
              <option value="custom_json">Custom JSON Payload (/webhooks/ingest)</option>
            </select>
          </div>

          {simType !== 'custom_json' && simType !== 'mendix_shipment' && (
            <>
              <div style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Latitude / Longitude</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8 }}>
                  <input value={simLat} onChange={(e) => setSimLat(e.target.value)} placeholder="Lat" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: 36, padding: '0 8px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <input value={simLng} onChange={(e) => setSimLng(e.target.value)} placeholder="Lng" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: 36, padding: '0 8px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
                </div>
              </div>
              <div style={{ minWidth: 0 }}>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Temperature (°C)</label>
                <input value={simTemp} onChange={(e) => setSimTemp(e.target.value)} placeholder="e.g. 19.5" style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12 }} />
              </div>
            </>
          )}

          <div>
            <button
              type="button"
              disabled={simRunning}
              onClick={handleRunSimulation}
              style={{ width: '100%', height: 36, padding: '0 14px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: simRunning ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            >
              <Play size={13} />
              <span>{simRunning ? 'Simulating...' : 'Fire Webhook / IoT Ping'}</span>
            </button>
          </div>
        </div>

        {simType === 'custom_json' && (
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Custom Webhook JSON Payload</label>
            <textarea
              rows={5}
              value={simCustomJson}
              onChange={(e) => setSimCustomJson(e.target.value)}
              style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #CBD5E1', fontFamily: 'monospace', fontSize: 11.5, boxSizing: 'border-box' }}
            />
          </div>
        )}

        {simResult && (
          <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#166534', marginBottom: 4 }}>
              Ingestion Result ({simResult.source_detected || 'webhook'} &rarr; {simResult.event_type || 'processed'})
            </div>
            <pre style={{ margin: 0, fontSize: 11, color: '#1E293B', overflowX: 'auto' }}>{JSON.stringify(simResult, null, 2)}</pre>
          </div>
        )}

        {/* Outbound Webhook Sink Monitor */}
        <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>
              Outbound Webhook Sink ({sinkItems.length} captured) — Endpoint: <code style={{ fontSize: 11 }}>http://127.0.0.1:8000/api/v1/mock/webhook-sink</code>
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={async () => {
                  const r = await api.getMockWebhookSink();
                  if (r?.ok && Array.isArray(r.data?.items)) setSinkItems(r.data.items);
                }}
                style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
              >
                Refresh Sink
              </button>
              {sinkItems.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await api.clearMockWebhookSink();
                    setSinkItems([]);
                  }}
                  style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', color: '#B91C1C', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          {sinkItems.length === 0 ? (
            <div style={{ fontSize: 11.5, color: '#64748B' }}>
              Point any connector&apos;s Outbound URL to <code>http://127.0.0.1:8000/api/v1/mock/webhook-sink</code> to inspect outbound exception webhooks locally.
            </div>
          ) : (
            <pre style={{ margin: 0, fontSize: 11, maxHeight: 160, overflowY: 'auto', color: '#334155' }}>
              {JSON.stringify(sinkItems.slice(0, 5), null, 2)}
            </pre>
          )}
        </div>
      </div>

      {/* 3-Step Guided Wizard Modal */}
      {wizardOpen && (
        <Modal isOpen={wizardOpen} onClose={() => setWizardOpen(false)} title={`Add Dynamic Integration — Step ${wizardStep} of 3`} maxWidth={760}>
          {wizardStep === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
                Choose a pre-configured template or start with a Generic REST / Custom Webhook:
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {presets.map((p) => (
                  <button
                    key={p.preset}
                    type="button"
                    onClick={() => openWizardWithPreset(p)}
                    style={{ textAlign: 'left', padding: 14, borderRadius: 10, border: '1px solid #CBD5E1', background: '#F8FAFC', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 }}
                  >
                    <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0F172A' }}>{p.name}</div>
                    <div style={{ fontSize: 11.5, color: '#64748B' }}>{p.connector_type} • {p.sync_mode} • {p.auth_type}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Connector Name *</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>URL Slug (for dynamic webhook) *</label>
                  <input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Type</label>
                  <select value={form.connector_type} onChange={(e) => setForm({ ...form, connector_type: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                    <option value="ERP_TMS">ERP / TMS</option>
                    <option value="IOT_TELEMETRY">IoT Telemetry / GPS</option>
                    <option value="CARRIER_EDI">Carrier EDI</option>
                    <option value="CUSTOM_WEBHOOK">Custom Webhook</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Sync Mode</label>
                  <select value={form.sync_mode} onChange={(e) => setForm({ ...form, sync_mode: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                    <option value="BIDIRECTIONAL">Bidirectional (Pull + Push)</option>
                    <option value="PUSH">Push Webhook Only</option>
                    <option value="PULL">Pull Polling Only</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Auth Type</label>
                  <select value={form.auth_type} onChange={(e) => setForm({ ...form, auth_type: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                    <option value="API_KEY">API Key Header</option>
                    <option value="BEARER_TOKEN">Bearer Token</option>
                    <option value="HMAC_SHA256">HMAC SHA-256</option>
                    <option value="NONE">None</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Base URL (optional for push-only)</label>
                  <input placeholder="https://api.example.com/v1" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>API Key / Secret (encrypted at rest)</label>
                  <input type="password" placeholder="••••••••" value={form.api_key_or_secret} onChange={(e) => setForm({ ...form, api_key_or_secret: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <input type="checkbox" checked={form.outbound_enabled} onChange={(e) => setForm({ ...form, outbound_enabled: e.target.checked })} />
                <span style={{ fontSize: 12, fontWeight: 600 }}>Send Outbound Exception Callbacks</span>
              </div>
              {form.outbound_enabled && (
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Outbound Callback URL</label>
                  <input placeholder="https://your-system.com/webhooks/exceptions" value={form.outbound_url} onChange={(e) => setForm({ ...form, outbound_url: e.target.value })} style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}>
                <button type="button" onClick={() => setWizardStep(1)} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <ArrowLeft size={13} /> Back
                </button>
                <button type="button" onClick={() => setWizardStep(3)} style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
                  Next: Field Mapping <ArrowRight size={13} />
                </button>
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>Target Entity:</span>
                  <select value={mappingEntity} onChange={(e) => setMappingEntity(e.target.value)} style={{ height: 30, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                    <option value="SHIPMENT">Shipment</option>
                    <option value="TELEMETRY">Real-Time Telemetry</option>
                  </select>
                </div>
                <button type="button" onClick={handleTestTransform} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #2563EB', background: '#EFF6FF', color: '#1D4ED8', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
                  Discover Keys &amp; Test Transform
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Paste Sample External JSON</label>
                  <textarea rows={10} value={sampleJsonText} onChange={(e) => setSampleJsonText(e.target.value)} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontFamily: 'monospace', fontSize: 11 }} />
                </div>
                <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Map to Control Tower Fields</label>
                  {targetFields.map((tf) => (
                    <div key={tf.key} style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 6, alignItems: 'center' }}>
                      <span style={{ fontSize: 11, fontWeight: 600, color: '#334155' }}>{tf.label}</span>
                      <input
                        placeholder="e.g. data.trackingNo"
                        list="discovered-json-keys"
                        value={fieldMap[tf.key] || ''}
                        onChange={(e) => setFieldMap({ ...fieldMap, [tf.key]: e.target.value })}
                        style={{ height: 28, padding: '0 8px', borderRadius: 5, border: '1px solid #CBD5E1', fontSize: 11 }}
                      />
                    </div>
                  ))}
                  <datalist id="discovered-json-keys">
                    {discoveredKeys.map((k) => <option key={k} value={k} />)}
                  </datalist>
                </div>
              </div>

              {transformPreview && (
                <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: 10 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#166534', marginBottom: 4 }}>Canonical Preview Output</div>
                  <pre style={{ margin: 0, fontSize: 11, overflowX: 'auto' }}>{JSON.stringify(transformPreview, null, 2)}</pre>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
                <button type="button" onClick={() => setWizardStep(2)} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <ArrowLeft size={13} /> Back
                </button>
                <button type="button" onClick={handleCreateConnector} disabled={saving} style={{ padding: '8px 18px', borderRadius: 6, border: 'none', background: '#166534', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  {saving ? 'Saving...' : 'Save & Activate Connector'}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
