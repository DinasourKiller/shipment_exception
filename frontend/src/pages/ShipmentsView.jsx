import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import Pagination from '../components/common/Pagination';
import CustomSelect from '../components/common/CustomSelect';
import { getAllowedTransportModes } from '../utils/carrierModes';
import {
  Package,
  Search,
  Filter,
  RefreshCw,
  ExternalLink,
  MapPin,
  Clock,
  Thermometer,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Plus,
  Eye,
  Edit2,
  AlertTriangle,
} from 'lucide-react';
import api from '../services/api';
import { isValidEmail } from '../utils/validators';
import { useToast } from '../context/ToastContext';

export default function ShipmentsView({ onNavigate, openOnboarding = false }) {
  const { showToast } = useToast();
  const [shipments, setShipments] = useState([]);
  const [availableCarriers, setAvailableCarriers] = useState([]);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedShipment, setSelectedShipment] = useState(null);
  const [editingShipment, setEditingShipment] = useState(null);
  const [exceptionModalShipment, setExceptionModalShipment] = useState(null);
  const [allowedExceptionTypes, setAllowedExceptionTypes] = useState(null);
  const [exceptionSubmitting, setExceptionSubmitting] = useState(false);
  const [exceptionForm, setExceptionForm] = useState({
    exception_type: 'DELAY',
    severity: 'HIGH',
    title: '',
    description: '',
  });
  const [timelineEvents, setTimelineEvents] = useState([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [onboardModalOpen, setOnboardModalOpen] = useState(openOnboarding);
  const [onboardSubmitting, setOnboardSubmitting] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (newest first) | 'asc'
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [onboardForm, setOnboardForm] = useState({
    tracking_number: '',
    customer: '',
    customer_email: '',
    commodity: '',
    origin_city: '',
    destination_city: '',
    carrier_code: '',
    carrier_name: '',
    transport_mode: 'ROAD',
    target_temp: -20.0,
  });

  useEffect(() => {
    if (openOnboarding) {
      setOnboardModalOpen(true);
    }
  }, [openOnboarding]);

  useEffect(() => {
    loadShipments();
  }, []);

  async function loadShipments() {
    setLoading(true);
    try {
      const [res, carRes] = await Promise.allSettled([
        api.getShipments({ limit: 50 }),
        api.getResources({ type: 'Carrier' }),
      ]);
      if (res.status === 'fulfilled' && res.value?.ok && res.value.data?.data) {
        setShipments(res.value.data.data.items || res.value.data.data);
      } else {
        setShipments([]);
      }
      if (carRes.status === 'fulfilled' && carRes.value?.ok && Array.isArray(carRes.value.data?.data)) {
        const activeCars = carRes.value.data.data
          .filter((c) => (c.status || 'Active').toLowerCase() === 'active')
          .map((c) => ({
            code: c.resource_code,
            name: c.carrier_name || c.model,
            category: c.category || 'Ground',
          }));
        setAvailableCarriers(activeCars);
        if (activeCars.length > 0) {
          const firstModes = getAllowedTransportModes(activeCars[0].category);
          setOnboardForm((prev) => ({
            ...prev,
            carrier_code: prev.carrier_code || activeCars[0].code,
            carrier_name: prev.carrier_name || activeCars[0].name,
            transport_mode: firstModes[0]?.value || 'ROAD',
          }));
        }
      }
    } catch (e) {
      console.warn('Failed to load shipments:', e);
    } finally {
      setLoading(false);
    }
  }

  const handleOpenMilestones = async (shipment) => {
    setSelectedShipment(shipment);
    setTimelineEvents([]);
    if (!shipment?.id) return;
    setTimelineLoading(true);
    try {
      const res = await api.getTrackingTimeline(shipment.id);
      if (res.ok && res.data?.data) {
        const events = res.data.data.events || res.data.data.items || res.data.data;
        setTimelineEvents(Array.isArray(events) ? events : []);
      }
    } catch (e) {
      console.warn('Failed to fetch shipment tracking timeline:', e);
    } finally {
      setTimelineLoading(false);
    }
  };

  const handleSyncMendix = async (trackingRef) => {
    if (!trackingRef) {
      showToast('No shipment tracking number available to sync.', 'info');
      return;
    }
    setSyncLoading(true);
    try {
      const res = await api.syncMendixShipment(trackingRef);
      if (res.ok) {
        showToast(`Synced ${trackingRef} with external Mendix ERP`, 'success');
        loadShipments();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to sync shipment with Mendix ERP.', 'error');
      }
    } catch (e) {
      showToast('Network error syncing with Mendix ERP.', 'error');
    } finally {
      setSyncLoading(false);
    }
  };

  const filteredShipments = shipments
    .filter((s) => {
      const st = (s.status || '').toUpperCase();
      const prio = (s.priority || '').toUpperCase();
      const matchesFilter =
        filterStatus === 'ALL' ||
        (filterStatus === 'DELAYED' && (st === 'DELAYED' || prio === 'CRITICAL')) ||
        (filterStatus === 'IN_TRANSIT' && st === 'IN_TRANSIT') ||
        (filterStatus === 'DELIVERED' && st === 'DELIVERED');

      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        s.tracking_number?.toLowerCase().includes(q) ||
        (s.carrier_name || s.carrier || '').toLowerCase().includes(q) ||
        (s.customer_name || s.customer || '').toLowerCase().includes(q) ||
        (s.origin_city || s.origin || '').toLowerCase().includes(q) ||
        (s.destination_city || s.destination || '').toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    })
    .sort((a, b) => {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
    });

  const paginatedShipments = filteredShipments.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Top Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* Status Tabs */}
          <div style={{ display: 'flex', background: '#F1F5F9', padding: 3, borderRadius: 8, gap: 2 }}>
            {['ALL', 'IN_TRANSIT', 'DELAYED', 'DELIVERED'].map((st) => (
              <button
                key={st}
                onClick={() => setFilterStatus(st)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: filterStatus === st ? '#FFFFFF' : 'transparent',
                  color: filterStatus === st ? '#0F172A' : '#64748B',
                  boxShadow: filterStatus === st ? '0 1px 3px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>

          {/* Search filter */}
          <div style={{ position: 'relative', width: 260 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: '#94A3B8' }} />
            <input
              type="text"
              placeholder="Filter by ref, carrier, customer..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                height: 34,
                padding: '0 10px 0 32px',
                borderRadius: 8,
                border: '1px solid #CBD5E1',
                fontSize: 12,
                outline: 'none',
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => setOnboardModalOpen(true)}
            style={{
              padding: '8px 14px',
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
            }}
          >
            <Plus size={14} />
            <span>Onboard Manifest</span>
          </button>
          <button
            onClick={() => handleSyncMendix(shipments[0]?.tracking_number || '')}
            disabled={syncLoading || shipments.length === 0}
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
            <RefreshCw size={14} className={syncLoading ? 'spin' : ''} />
            <span>Mendix ERP Sync</span>
          </button>
          <button
            onClick={() => onNavigate('delivery')}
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
            }}
          >
            <CheckCircle2 size={14} />
            <span>Confirm ePOD Delivery</span>
          </button>
        </div>
      </div>

      {/* Shipments Table Panel */}
      <div className="panel" style={{ padding: 0, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div className="table-responsive table-scroll-container" style={{ width: '100%', overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', minWidth: '950px', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: '#F8FAFC' }}>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                <th style={{ padding: '12px 16px' }}>Tracking Ref</th>
                <th style={{ padding: '12px 16px' }}>Customer Account</th>
                <th style={{ padding: '12px 16px' }}>Corridor Route</th>
                <th style={{ padding: '12px 16px' }}>Carrier &amp; Equipment</th>
                <th style={{ padding: '12px 16px' }}>Sensor Temp</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th
                  onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                  style={{ padding: '12px 16px', cursor: 'pointer', userSelect: 'none', color: '#0F172A', fontWeight: 800 }}
                  title="Click to toggle Newest vs Oldest"
                >
                  Creation Time {sortOrder === 'desc' ? '↓' : '↑'}
                </th>
                <th style={{ padding: '12px 16px' }}>Est. Delivery</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredShipments.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: '36px 16px', textAlign: 'center', color: '#64748B' }}>
                    {loading ? 'Loading live shipments from database...' : 'No shipments found in database matching your filter.'}
                  </td>
                </tr>
              ) : (
                paginatedShipments.map((s) => {
                  const originStr = s.origin_city ? (s.origin_country ? `${s.origin_city}, ${s.origin_country}` : s.origin_city) : (s.origin || 'Origin');
                  const destStr = s.destination_city ? (s.destination_country ? `${s.destination_city}, ${s.destination_country}` : s.destination_city) : (s.destination || 'Destination');
                  const carrierStr = s.carrier_name || s.carrier || 'Bridges Logistics';
                  const vehicleStr = s.raw_metadata?.vehicle_plate || s.vehicle_id || s.carrier_code || 'Transit Fleet';
                  const tempVal = s.raw_metadata?.temperature_celsius !== undefined ? `${s.raw_metadata.temperature_celsius}°C` : (s.temperature || 'Ambient');
                  const isBreach = tempVal.includes('BREACH') || (s.raw_metadata?.temperature_celsius > -18 && s.raw_metadata?.temperature_celsius < 0);
                  const etaStr = s.estimated_delivery ? new Date(s.estimated_delivery).toLocaleDateString() : (s.eta || 'Scheduled');

                  return (
                    <tr
                      key={s.id || s.tracking_number}
                      style={{ borderBottom: '1px solid #F1F5F9', transition: 'background 0.15s ease' }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = '#F8FAFC')}
                      onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                    >
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Package size={14} color="#0F172A" />
                          <span>{s.tracking_number || s.external_reference || s.id}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 600, color: '#0F172A' }}>
                        <div>{s.customer_name || s.order_number || s.customer || 'Enterprise Shipper'}</div>
                        {s.customer_email && (
                          <div style={{ fontSize: 11, fontWeight: 500, color: '#64748B', marginTop: 2 }}>
                            {s.customer_email}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px', color: '#334155' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <MapPin size={12} color="#64748B" />
                          <span>{originStr}</span>
                        </div>
                        <div style={{ fontSize: 11, color: '#64748B', marginLeft: 16 }}>
                          → {destStr}
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px', color: '#475569' }}>
                        <div style={{ fontWeight: 600, color: '#0F172A' }}>{carrierStr}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>{vehicleStr}</div>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            fontWeight: 700,
                            color: isBreach ? '#EA341F' : '#0F172A',
                          }}
                        >
                          <Thermometer size={13} color={isBreach ? '#EA341F' : '#3B82F6'} />
                          {tempVal}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <StatusBadge status={s.status} />
                      </td>
                      <td style={{ padding: '12px 16px', color: '#0F172A', fontWeight: 600, fontSize: 11.5 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Calendar size={12} color="#64748B" />
                          <span>{s.created_at ? new Date(s.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px', color: '#475569', fontSize: 11.5 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={12} color={s.revised_eta ? '#DC2626' : '#94A3B8'} />
                          <span style={{ fontWeight: s.revised_eta ? 700 : 500, color: s.revised_eta ? '#B91C1C' : '#475569' }}>
                            {s.revised_eta ? new Date(s.revised_eta).toLocaleDateString() : etaStr}
                          </span>
                        </div>
                        {s.revised_eta && (s.original_estimated_delivery || s.estimated_delivery) && (
                          <div style={{ fontSize: 10, color: '#64748B', marginTop: 2 }}>
                            Orig: {new Date(s.original_estimated_delivery || s.estimated_delivery).toLocaleDateString()} (+{s.total_delay_hours || 0}h)
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            onClick={() => handleOpenMilestones(s)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 6,
                              border: '1px solid #CBD5E1',
                              background: '#FFFFFF',
                              color: '#0F172A',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <Eye size={13} />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingShipment(s);
                              setOnboardForm({
                                tracking_number: s.tracking_number || s.external_reference || '',
                                customer: s.customer_name || s.order_number || '',
                                customer_email: s.customer_email || '',
                                commodity: s.cargo_items?.[0]?.description || s.raw_metadata?.cargo_description || 'Standard Freight Cargo',
                                origin_city: s.origin_city || '',
                                destination_city: s.destination_city || '',
                                carrier_code: s.carrier_code || availableCarriers[0]?.code || '',
                                carrier_name: s.carrier_name || availableCarriers[0]?.name || '',
                                transport_mode: (s.transport_mode || 'ROAD').toUpperCase(),
                                target_temp: -20.0,
                              });
                              setOnboardModalOpen(true);
                            }}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 6,
                              border: '1px solid #CBD5E1',
                              background: '#FFFFFF',
                              color: '#0F172A',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <Edit2 size={13} />
                            <span>Edit</span>
                          </button>
                          {['IN_TRANSIT', 'DELAYED'].includes((s.status || '').toUpperCase()) && (
                            <button
                              type="button"
                              onClick={async () => {
                                setAllowedExceptionTypes(null);
                                setExceptionForm({
                                  exception_type: 'DELAY',
                                  severity: 'HIGH',
                                  title: `In-Transit Delay on ${s.tracking_number || s.external_reference || 'Shipment'}`,
                                  description: `Test exception raised for in-transit shipment (${originStr} -> ${destStr}).`,
                                });
                                setExceptionModalShipment(s);
                                try {
                                  const res = await api.getAllowedExceptionTypes(s.id);
                                  const info = res?.data?.data || res?.data;
                                  if (res?.ok && info?.has_carrier_sla && Array.isArray(info.allowed_types)) {
                                    setAllowedExceptionTypes(info.allowed_types);
                                    if (info.allowed_types.length > 0 && !info.allowed_types.includes('DELAY')) {
                                      setExceptionForm((prev) => ({ ...prev, exception_type: info.allowed_types[0] }));
                                    }
                                  }
                                } catch {
                                  // Fallback to unfiltered options if lookup fails
                                }
                              }}
                              style={{
                                padding: '5px 10px',
                                borderRadius: 6,
                                border: '1px solid #FECACA',
                                background: '#FEF2F2',
                                color: '#B91C1C',
                                fontSize: 11.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              <AlertTriangle size={13} />
                              <span>Add Exception</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filteredShipments.length > 0 && (
          <div style={{ padding: '12px 16px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF', marginTop: 'auto' }}>
            <Pagination
              currentPage={page}
              totalItems={filteredShipments.length}
              pageSize={pageSize}
              pageSizeOptions={[5, 10, 20, 50]}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        )}
      </div>

      {/* Shipment Milestones & Forensics Drawer / Modal */}
      {selectedShipment && (
        <Modal
          isOpen={!!selectedShipment}
          onClose={() => setSelectedShipment(null)}
          title={`Milestones & Sensor Telemetry: ${selectedShipment.tracking_number || selectedShipment.order_number || selectedShipment.id}`}
          maxWidth={680}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Header info */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: 12, background: '#F8FAFC', padding: '14px 16px', borderRadius: 12, border: '1px solid #E2E8F0', alignItems: 'center' }}>
              <div>
                <span style={{ fontSize: 10.5, color: '#64748B', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.03em' }}>Customer / Owner</span>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginTop: 3 }}>
                  {selectedShipment.customer_name || selectedShipment.order_number || selectedShipment.customer || 'N/A'}
                </div>
                {selectedShipment.customer_email && (
                  <div style={{ fontSize: 11, color: '#475569', marginTop: 1 }}>
                    {selectedShipment.customer_email}
                  </div>
                )}
              </div>
              <div>
                <span style={{ fontSize: 10.5, color: '#64748B', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.03em' }}>Carrier</span>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginTop: 3 }}>
                  {selectedShipment.carrier_name || selectedShipment.carrier || selectedShipment.carrier_code || 'Unassigned'}
                </div>
              </div>
              <div>
                <span style={{ fontSize: 10.5, color: '#64748B', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.03em' }}>Driver</span>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginTop: 3 }}>
                  {selectedShipment.raw_metadata?.driver_name || selectedShipment.assigned_driver || selectedShipment.driver || 'Pending Dispatch'}
                </div>
              </div>
              <div>
                <span style={{ fontSize: 10.5, color: '#64748B', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.03em' }}>Current Status</span>
                <div style={{ marginTop: 3 }}><StatusBadge status={selectedShipment.status} /></div>
              </div>
            </div>

            {/* Milestones Flow */}
            <div>
              <h4 style={{ margin: '0 0 12px 0', fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>
                Operational Milestone Progression
              </h4>
              {timelineLoading ? (
                <div style={{ fontSize: 12, color: '#64748B', padding: '12px 0' }}>
                  Loading live milestone telemetry from PostgreSQL...
                </div>
              ) : (() => {
                const steps = timelineEvents.length > 0
                  ? timelineEvents.map((ev) => {
                      const evStatus = String(ev.status || ev.event_type || 'UPDATE').toUpperCase();
                      const isAlert = evStatus.includes('DELAY') || evStatus.includes('FAIL') || evStatus.includes('BREACH') || evStatus.includes('EXCEPTION');
                      const ts = ev.event_timestamp || ev.created_at;
                      const tsText = ts ? new Date(ts).toLocaleString() : 'Recorded';
                      const locText = ev.location_city || ev.location || selectedShipment.origin_city || 'Corridor';
                      return {
                        title: ev.event_type || ev.status || 'Tracking Update',
                        subtitle: `${locText} • ${tsText}${ev.temperature_celsius !== undefined && ev.temperature_celsius !== null ? ` • Temp: ${ev.temperature_celsius}°C` : ''}`,
                        notes: ev.notes,
                        dotColor: isAlert ? '#EA341F' : '#10B981',
                        titleColor: isAlert ? '#EA341F' : '#0F172A',
                      };
                    })
                  : [
                      {
                        title: 'Manifest Created',
                        subtitle: `Origin Hub: ${selectedShipment.origin_city || selectedShipment.origin || 'Origin'} • ${selectedShipment.created_at ? new Date(selectedShipment.created_at).toLocaleString() : 'Recorded'}`,
                        dotColor: '#10B981',
                        titleColor: '#0F172A',
                      },
                      {
                        title: String(selectedShipment.status || '').toUpperCase() === 'CREATED'
                          ? 'Awaiting Carrier Dispatch & Transit Telemetry'
                          : `Current Stage: ${selectedShipment.status}`,
                        subtitle: `Sensor Temp: ${selectedShipment.raw_metadata?.temperature_celsius !== undefined ? `${selectedShipment.raw_metadata.temperature_celsius}°C` : 'Ambient (No IoT breach)'}`,
                        dotColor: String(selectedShipment.status || '').toUpperCase() === 'DELAYED' ? '#EA341F' : '#94A3B8',
                        titleColor: '#475569',
                      },
                      {
                        title: String(selectedShipment.status || '').toUpperCase() === 'DELIVERED' ? 'Delivered at Destination' : 'Scheduled Dock Arrival',
                        subtitle: `Destination Hub: ${selectedShipment.destination_city || selectedShipment.destination || 'Destination'} • ETA ${selectedShipment.estimated_delivery ? new Date(selectedShipment.estimated_delivery).toLocaleDateString() : 'Pending ETA'}`,
                        dotColor: String(selectedShipment.status || '').toUpperCase() === 'DELIVERED' ? '#10B981' : '#94A3B8',
                        titleColor: '#64748B',
                      },
                    ];

                return (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {steps.map((step, idx) => {
                      const isLast = idx === steps.length - 1;
                      return (
                        <div key={idx} style={{ display: 'flex', gap: 14 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 16, flexShrink: 0 }}>
                            <div style={{ width: 10, height: 10, borderRadius: '50%', background: step.dotColor, marginTop: 4, boxShadow: `0 0 0 3px ${step.dotColor}22` }} />
                            {!isLast && <div style={{ width: 2, flex: 1, background: '#E2E8F0', minHeight: 24, marginTop: 4 }} />}
                          </div>
                          <div style={{ paddingBottom: isLast ? 2 : 16 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700, color: step.titleColor }}>{step.title}</div>
                            <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{step.subtitle}</div>
                            {step.notes && <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>{step.notes}</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Quick Actions Footer */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 14, borderTop: '1px solid #E2E8F0' }}>
              <button
                onClick={() => {
                  setSelectedShipment(null);
                  onNavigate('investigation');
                }}
                style={{
                  padding: '8px 18px',
                  borderRadius: 9999,
                  background: '#EA341F',
                  color: '#FFF',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Deep Forensics Triage
              </button>
              <button
                onClick={() => setSelectedShipment(null)}
                style={{
                  padding: '8px 18px',
                  borderRadius: 9999,
                  background: '#FFFFFF',
                  color: '#475569',
                  border: '1px solid #CBD5E1',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal: Onboard Consignment / Manifest */}
      {onboardModalOpen && (
        <Modal
          isOpen={onboardModalOpen}
          onClose={() => { setOnboardModalOpen(false); setEditingShipment(null); }}
          title={editingShipment ? `Edit Shipment (${editingShipment.tracking_number || editingShipment.external_reference})` : 'Shipment Onboarding & Manifest Ingestion'}
          maxWidth={540}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (onboardSubmitting) return;
              if (onboardForm.customer.trim().length < 2 || !isValidEmail(onboardForm.customer_email)) {
                showToast('Valid Customer Name and Customer Email are required.', 'warning');
                return;
              }
              if (onboardForm.origin_city.trim().length < 2 || onboardForm.destination_city.trim().length < 2) {
                showToast('Origin and Destination cities must be at least 2 characters.', 'warning');
                return;
              }
              if (!editingShipment && !onboardForm.tracking_number.trim()) {
                showToast('Tracking number is required for new shipments.', 'warning');
                return;
              }
              setOnboardSubmitting(true);
              try {
              if (editingShipment) {
                const updatePayload = {
                  customer_name: onboardForm.customer.trim(),
                  customer_email: onboardForm.customer_email.trim().toLowerCase(),
                  origin_city: onboardForm.origin_city.trim(),
                  destination_city: onboardForm.destination_city.trim(),
                  transport_mode: onboardForm.transport_mode,
                  cargo_description: onboardForm.commodity.trim(),
                };
                const res = await api.updateShipment(editingShipment.id, updatePayload);
                if (res.ok && res.data?.data) {
                  setShipments((prev) => prev.map((item) => (item.id === editingShipment.id ? res.data.data : item)));
                  showToast(`Shipment ${editingShipment.tracking_number || ''} updated!`, 'success');
                  setOnboardModalOpen(false);
                  setEditingShipment(null);
                } else {
                  showToast(res.data?.error?.message || res.data?.detail || 'Failed to update shipment.', 'error');
                }
                return;
              }
              const selectedCar = availableCarriers.find((c) => c.code === onboardForm.carrier_code) || availableCarriers[0];
              if (!selectedCar) {
                showToast('No active carrier partner available. Register a carrier first.', 'warning');
                return;
              }
              const allowedModes = getAllowedTransportModes(selectedCar.category);
              const mode = allowedModes.some((m) => m.value === onboardForm.transport_mode)
                ? onboardForm.transport_mode
                : allowedModes[0].value;

              const payload = {
                order_number: onboardForm.customer.trim() || onboardForm.tracking_number.trim(),
                tracking_number: onboardForm.tracking_number.trim(),
                shipper_name: onboardForm.customer.trim(),
                customer_email: onboardForm.customer_email.trim().toLowerCase(),
                carrier_code: selectedCar.code,
                carrier_name: selectedCar.name,
                origin_city: onboardForm.origin_city.trim(),
                destination_city: onboardForm.destination_city.trim(),
                cargo_description: onboardForm.commodity.trim(),
                transport_mode: mode,
                total_packages: 1,
                total_weight_kg: 100,
              };

              const res = await api.createShipment(payload);
              if (res.ok && res.data?.data) {
                setShipments((prev) => [res.data.data, ...prev]);
                showToast(`Manifest ${onboardForm.tracking_number} validated and saved to PostgreSQL!`, 'success');
                setOnboardModalOpen(false);
              } else {
                showToast(res.data?.error?.message || res.data?.detail || 'Failed to create shipment.', 'error');
              }
              } catch (err) {
                showToast('Network error saving shipment.', 'error');
              } finally {
                setOnboardSubmitting(false);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              EDI/API order-ingestion tool: validate cargo manifests, confirm consignee addresses, and bind IoT telematics probes.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Tracking Reference *
                </label>
                <input placeholder="e.g. TRK-2026-001"
                  type="text"
                  required
                  value={onboardForm.tracking_number}
                  onChange={(e) => setOnboardForm({ ...onboardForm, tracking_number: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Customer Name *
                </label>
                <input placeholder="e.g. Acme BioPharma Corp"
                  type="text"
                  required
                  value={onboardForm.customer}
                  onChange={(e) => setOnboardForm({ ...onboardForm, customer: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Customer Email *
              </label>
              <input
                placeholder="e.g. customer@company.com"
                type="email"
                required
                value={onboardForm.customer_email}
                onChange={(e) => setOnboardForm({ ...onboardForm, customer_email: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Commodity &amp; Packaging Description
              </label>
              <input placeholder="e.g. Cold-Chain Pharmaceuticals"
                type="text"
                required
                value={onboardForm.commodity}
                onChange={(e) => setOnboardForm({ ...onboardForm, commodity: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Origin Hub / City
                </label>
                <input placeholder="e.g. Jajpur"
                  type="text"
                  required
                  value={onboardForm.origin_city}
                  onChange={(e) => setOnboardForm({ ...onboardForm, origin_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Destination Hub / City
                </label>
                <input placeholder="e.g. Bhubaneswar"
                  type="text"
                  required
                  value={onboardForm.destination_city}
                  onChange={(e) => setOnboardForm({ ...onboardForm, destination_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Assigned Carrier Partner *
                </label>
                <CustomSelect
                  value={onboardForm.carrier_code}
                  placeholder="Select Active Carrier..."
                  onChange={(e) => {
                    const sel = availableCarriers.find((c) => c.code === e.target.value);
                    const allowed = getAllowedTransportModes(sel?.category);
                    const nextMode = allowed.some((m) => m.value === onboardForm.transport_mode)
                      ? onboardForm.transport_mode
                      : allowed[0].value;
                    setOnboardForm({
                      ...onboardForm,
                      carrier_code: e.target.value,
                      carrier_name: sel ? sel.name : '',
                      transport_mode: nextMode,
                    });
                  }}
                  options={availableCarriers.map((c) => ({
                    value: c.code,
                    label: `${c.name} (${c.code})`,
                  }))}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Shipment / Transport Type *
                </label>
                <CustomSelect
                  value={onboardForm.transport_mode}
                  onChange={(e) => setOnboardForm({ ...onboardForm, transport_mode: e.target.value })}
                  options={getAllowedTransportModes(
                    availableCarriers.find((c) => c.code === onboardForm.carrier_code)?.category
                  )}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Cold-Chain Ceiling (°C)
              </label>
              <input placeholder="e.g. -20.0"
                type="number"
                step="0.5"
                required
                value={onboardForm.target_temp}
                onChange={(e) => setOnboardForm({ ...onboardForm, target_temp: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => { setOnboardModalOpen(false); setEditingShipment(null); }}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={onboardSubmitting}
                style={{ padding: '8px 18px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: onboardSubmitting ? 'not-allowed' : 'pointer', opacity: onboardSubmitting ? 0.65 : 1 }}
              >
                {onboardSubmitting ? (editingShipment ? 'Saving...' : 'Ingesting...') : (editingShipment ? 'Save Changes' : 'Confirm & Ingest Manifest')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Add Exception for In-Transit Shipment */}
      {exceptionModalShipment && (
        <Modal
          isOpen={Boolean(exceptionModalShipment)}
          onClose={() => setExceptionModalShipment(null)}
          title={`Add Exception — ${exceptionModalShipment.tracking_number || exceptionModalShipment.external_reference || exceptionModalShipment.id}`}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!exceptionForm.title.trim()) {
                showToast('Please enter an exception title.', 'error');
                return;
              }
              setExceptionSubmitting(true);
              try {
                const res = await api.createException({
                  shipment_id: exceptionModalShipment.id,
                  exception_type: exceptionForm.exception_type,
                  severity: exceptionForm.severity,
                  title: exceptionForm.title.trim(),
                  description: exceptionForm.description.trim() || exceptionForm.title.trim(),
                });
                if (res.ok) {
                  showToast('Exception raised! Redirecting to Exception Queue...', 'success');
                  setExceptionModalShipment(null);
                  loadShipments();
                  if (onNavigate) onNavigate('exceptions');
                } else {
                  showToast(res.error || res.data?.detail || res.data?.message || 'Failed to create exception.', 'error');
                }
              } catch (err) {
                showToast(err.message || 'Network error while creating exception.', 'error');
              } finally {
                setExceptionSubmitting(false);
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px', fontSize: 12, color: '#334155' }}>
              <div><strong>Shipment:</strong> {exceptionModalShipment.tracking_number || exceptionModalShipment.external_reference} ({exceptionModalShipment.status})</div>
              <div><strong>Carrier:</strong> {exceptionModalShipment.carrier_name || exceptionModalShipment.carrier_code || 'Unassigned'}</div>
              <div><strong>Route:</strong> {exceptionModalShipment.origin_city || 'Origin'} → {exceptionModalShipment.destination_city || 'Destination'}</div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Severity *
                </label>
                <CustomSelect
                  value={exceptionForm.severity}
                  onChange={(e) => setExceptionForm({ ...exceptionForm, severity: e.target.value })}
                  options={[
                    { value: 'CRITICAL', label: 'CRITICAL (SLA 2h)' },
                    { value: 'HIGH', label: 'HIGH (SLA 4h)' },
                    { value: 'MEDIUM', label: 'MEDIUM (SLA 12h)' },
                    { value: 'LOW', label: 'LOW (SLA 24h)' },
                  ]}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Exception Type *
                </label>
                <CustomSelect
                  value={exceptionForm.exception_type}
                  onChange={(e) => setExceptionForm({ ...exceptionForm, exception_type: e.target.value })}
                  options={[
                    { value: 'DELAY', label: 'Highway Closure / Transit Delay' },
                    { value: 'VEHICLE_BREAKDOWN', label: 'Mechanical Tractor / Reefer Breakdown' },
                    { value: 'TEMPERATURE_EXCURSION', label: 'Cold-Chain Thermal Excursion' },
                    { value: 'ROUTE_DEVIATION', label: 'Unauthorized Route Deviation' },
                    { value: 'WEATHER_DISRUPTION', label: 'Extreme Weather / Flash Flood' },
                    { value: 'CUSTOMS_HOLD', label: 'Customs / Border Regulatory Hold' },
                    { value: 'COMMUNICATION_LOSS', label: 'GPS / Telemetry Communication Loss' },
                    { value: 'GEOFENCE_BREACH', label: 'Geofence Breach' },
                    { value: 'UNAUTHORIZED_DWELL', label: 'Unauthorized Dwell' },
                    { value: 'LOADING_DELAY', label: 'Loading / Dock Delay' },
                    { value: 'DELIVERY_FAILED', label: 'Delivery Failed' },
                    { value: 'OTHER', label: 'Other Operational Disruption' },
                  ].filter((opt) => !allowedExceptionTypes || allowedExceptionTypes.includes(opt.value))}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
                {allowedExceptionTypes && (
                  <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 4 }}>
                    Filtered to {allowedExceptionTypes.length} category(s) covered by carrier SLA.
                  </div>
                )}
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Exception Title *
              </label>
              <input
                required
                placeholder="e.g. Heavy highway congestion delaying delivery"
                value={exceptionForm.title}
                onChange={(e) => setExceptionForm({ ...exceptionForm, title: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Description
              </label>
              <textarea
                rows={3}
                placeholder="Detailed description of the operational disruption..."
                value={exceptionForm.description}
                onChange={(e) => setExceptionForm({ ...exceptionForm, description: e.target.value })}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setExceptionModalShipment(null)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={exceptionSubmitting}
                style={{ padding: '8px 18px', borderRadius: 6, background: '#DC2626', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: exceptionSubmitting ? 'not-allowed' : 'pointer', opacity: exceptionSubmitting ? 0.7 : 1 }}
              >
                {exceptionSubmitting ? 'Creating Exception...' : 'Raise Exception'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
