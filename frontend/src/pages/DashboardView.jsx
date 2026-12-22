import React, { useState, useEffect, useMemo } from 'react';
import StatCard from '../components/common/StatCard';
import StatusBadge from '../components/common/StatusBadge';
import LiveMap from '../components/common/LiveMap';
import {
  Package,
  Truck,
  TrendingUp,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  ShieldCheck,
  Radio,
  Flame,
} from 'lucide-react';
import api from '../services/api';

export default function DashboardView({ onNavigate }) {
  const [shipments, setShipments] = useState([]);
  const [totalShipmentsCount, setTotalShipmentsCount] = useState(0);
  const [exceptions, setExceptions] = useState([]);
  const [totalExceptionsCount, setTotalExceptionsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isMapExpanded, setIsMapExpanded] = useState(false);

  const loadData = async () => {
    try {
      const [shipRes, excRes] = await Promise.all([
        api.getShipments({ page_size: 10 }),
        api.getExceptions({ page_size: 10 }),
      ]);

      if (shipRes.ok && shipRes.data?.data) {
        const items = shipRes.data.data.items || shipRes.data.data || [];
        setShipments(items);
        setTotalShipmentsCount(shipRes.data.data.total || items.length);
      } else {
        setShipments([]);
        setTotalShipmentsCount(0);
      }

      if (excRes.ok && excRes.data?.data) {
        const items = excRes.data.data.items || excRes.data.data || [];
        setExceptions(items);
        setTotalExceptionsCount(excRes.data.data.total || items.length);
      } else {
        setExceptions([]);
        setTotalExceptionsCount(0);
      }
    } catch (e) {
      console.warn('Dashboard load error:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();

    // Subscribe to live WebSocket updates from webhooks & telemetry pings
    api.connectWebSocket((event) => {
      if (event?.event_type === 'TELEMETRY_RECORDED' && event?.payload?.shipment_id) {
        const p = event.payload;
        if (typeof p.latitude === 'number' && typeof p.longitude === 'number') {
          setShipments((prev) =>
            prev.map((s) =>
              String(s.id) === String(p.shipment_id)
                ? {
                    ...s,
                    raw_metadata: {
                      ...(s.raw_metadata || {}),
                      lat: p.latitude,
                      lng: p.longitude,
                      last_location: p.location_name || s.raw_metadata?.last_location,
                    },
                  }
                : s
            )
          );
          return;
        }
      }
      if (
        event?.event_type === 'TELEMETRY_RECORDED' ||
        event?.type === 'TELEMETRY_UPDATE' ||
        event?.type === 'SHIPMENT_UPDATE' ||
        event?.type === 'ALERT' ||
        event?.type === 'WEBHOOK_EVENT' ||
        event?.action === 'refresh'
      ) {
        loadData();
      }
    });
  }, []);

  // Compute Dynamic Operational Metrics strictly from database
  const totalShipmentsDisplay = totalShipmentsCount > 0
    ? totalShipmentsCount.toLocaleString()
    : (shipments.length > 0 ? shipments.length.toLocaleString() : '0');
  const activeDeliveriesCount = shipments.filter((s) => {
    const st = (s.status || '').toUpperCase();
    return st === 'IN_TRANSIT' || st === 'DELAYED' || st === 'CREATED' || st === 'BOOKED';
  }).length;
  const deliveredShipments = shipments.filter((s) =>
    ['DELIVERED', 'COMPLETED', 'CLOSED'].includes((s.status || '').toUpperCase())
  );
  const onTimeDeliveredCount = deliveredShipments.filter((s) =>
    s.actual_delivery && s.estimated_delivery
      ? new Date(s.actual_delivery) <= new Date(s.estimated_delivery)
      : (s.status || '').toUpperCase() !== 'DELAYED'
  ).length;
  const otdPercentage = deliveredShipments.length > 0
    ? (((onTimeDeliveredCount) / deliveredShipments.length) * 100).toFixed(1) + '%'
    : 'N/A';
  const otdSubtitle = deliveredShipments.length > 0
    ? `${onTimeDeliveredCount} of ${deliveredShipments.length} delivered on time`
    : 'No delivered shipments yet';
  const activeExceptionsCount = totalExceptionsCount > 0 ? totalExceptionsCount : exceptions.length;
  const criticalExceptionsCount = exceptions.filter((e) => {
    const sev = (e.severity || '').toUpperCase();
    const st = (e.status || '').toUpperCase();
    return (sev === 'CRITICAL' || sev === 'HIGH') && !['RESOLVED', 'CLOSED'].includes(st);
  }).length;

  // Group live shipments strictly from PostgreSQL database records
  const hubAggregation = useMemo(() => {
    if (!shipments || shipments.length === 0) return [];

    const map = {};
    shipments.forEach((s) => {
      const o = (s.origin_city || '').trim();
      const d = (s.destination_city || '').trim();
      if (o) {
        if (!map[o]) map[o] = { city: o, inbound: 0, outbound: 0 };
        map[o].outbound += 1;
      }
      if (d) {
        if (!map[d]) map[d] = { city: d, inbound: 0, outbound: 0 };
        map[d].inbound += 1;
      }
    });

    return Object.values(map)
      .map((h) => {
        const totalLoads = h.inbound + h.outbound;
        const pct = Math.min(100, Math.round((totalLoads / shipments.length) * 100));
        const name = `${h.city} Facility`;
        const color = pct > 80 ? '#EA341F' : pct >= 50 ? '#F59E0B' : '#10B981';
        return {
          ...h,
          name,
          totalLoads,
          pct,
          color,
        };
      })
      .sort((a, b) => b.totalLoads - a.totalLoads);
  }, [shipments]);

  const activeCarriersCount = useMemo(() => {
    if (!shipments || shipments.length === 0) return 0;
    const codes = new Set(shipments.map((s) => s.carrier_code).filter(Boolean));
    return codes.size;
  }, [shipments]);

  // Real Active Blockers & Dwell Disruptions strictly from PostgreSQL Exceptions Table
  const activeBlockers = useMemo(() => {
    return exceptions.filter((e) => {
      const st = (e.status || '').toUpperCase();
      const sev = (e.severity || '').toUpperCase();
      const t = (e.exception_type || '').toUpperCase();
      const isUnresolved = st !== 'RESOLVED' && st !== 'CLOSED';
      return isUnresolved && (sev === 'CRITICAL' || sev === 'HIGH' || t.includes('DWELL') || t.includes('DELAY') || t.includes('CORRIDOR'));
    });
  }, [exceptions]);

  const dwellViolationsCount = activeBlockers.length;

  // Highest severity open incident
  const activeIncident = exceptions.find((e) => {
    const sev = (e.severity || '').toUpperCase();
    const st = (e.status || '').toUpperCase();
    return (sev === 'CRITICAL' || sev === 'HIGH') && st !== 'RESOLVED' && st !== 'CLOSED';
  });

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 24 }}>
      {/* Dynamic Incident Banner */}
      {/* {activeIncident ? (
        <div
          style={{
            background: 'linear-gradient(90deg, #FDE8E6 0%, #FEF2F2 100%)',
            border: '1px solid #FCA5A5',
            borderRadius: 12,
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: '#EA341F', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF' }}>
              <Flame size={18} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#991B1B' }}>
                Active Incident: {activeIncident.title || `${activeIncident.exception_type} Breach`}
              </div>
              <div style={{ fontSize: 12, color: '#7F1D1D' }}>
                {activeIncident.description || 'Corridor telemetry alert requiring immediate control tower intervention.'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => onNavigate('investigation')}
              style={{
                padding: '6px 14px',
                borderRadius: 6,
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
              Forensic Triage <ArrowRight size={14} />
            </button>
            <button
              onClick={() => onNavigate('war_room')}
              style={{
                padding: '6px 14px',
                borderRadius: 6,
                background: '#FFFFFF',
                color: '#991B1B',
                border: '1px solid #FCA5A5',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Launch War Room
            </button>
          </div>
        </div>
      ) : (
        <div
          style={{
            background: 'linear-gradient(90deg, #F0FDF4 0%, #DCFCE7 100%)',
            border: '1px solid #86EFAC',
            borderRadius: 12,
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: '#166534', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFF' }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#166534' }}>
                All Corridors Clear: Zero Active Critical Incidents
              </div>
              <div style={{ fontSize: 12, color: '#15803D' }}>
                All active multi-modal freight routes are operating within designated SLA parameters and thermal boundaries.
              </div>
            </div>
          </div>
          <button
            onClick={() => onNavigate('shipments')}
            style={{
              padding: '6px 14px',
              borderRadius: 6,
              background: '#166534',
              color: '#FFFFFF',
              border: 'none',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Review Shipments Ledger
          </button>
        </div>
      )} */}

      {/* Top 4 Dynamic KPI Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
        <StatCard
          title="Total Freight Shipments"
          value={totalShipmentsDisplay}
          subtitle="All active multi-modal corridors in database"
          icon={Package}
          color="#0F172A"
        />
        <StatCard
          title="Active Deliveries"
          value={activeDeliveriesCount.toString()}
          subtitle="Connected GPS/IoT telemetry units"
          icon={Truck}
          color="#2563EB"
        />
        <StatCard
          title="Active Exceptions"
          value={activeExceptionsCount.toString()}
          subtitle={`${criticalExceptionsCount} high/critical open incidents`}
          icon={AlertTriangle}
          color="#EA580C"
        />
        <StatCard
          title="On-Time Delivery (OTD)"
          value={otdPercentage}
          subtitle={otdSubtitle}
          icon={ShieldCheck}
          color="#8C2527"
        />
      </div>

      {/* Center Section: Real-World Map & Hub Capacities */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 20 }}>
        {/* Real-World Map Panel */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="panel-header">
            <div className="panel-title-wrap">
              <span className="panel-title">Real-World Fleet Telemetry (Continental Corridors)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: activeCarriersCount > 0 ? '#166534' : '#64748B', background: activeCarriersCount > 0 ? '#EAF7EE' : '#F1F5F9', padding: '2px 8px', borderRadius: 9999 }}>
                ● {activeCarriersCount > 0 ? `${activeCarriersCount} ${activeCarriersCount === 1 ? 'Carrier' : 'Carriers'} Active` : 'No Active Carriers'}
              </span>
              <button
                onClick={() => setIsMapExpanded(true)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#0F172A',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                Expand <ExternalLink size={13} />
              </button>
            </div>
          </div>
          <LiveMap height="400px" interactive={true} dynamicShipments={shipments} />
        </div>

        {/* Hub Capacity & Active Blockers */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div className="panel-header" style={{ marginBottom: 14 }}>
              <div className="panel-title-wrap">
                <span className="panel-title">Hub Capacity &amp; Dock Utilization</span>
              </div>
              <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: '#EEF2FF', color: '#0F172A' }}>
                PostgreSQL Live
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {hubAggregation.length === 0 ? (
                <div style={{ padding: '36px 16px', textAlign: 'center', color: '#64748B', fontSize: 12.5 }}>
                  No hub capacity data available in database.
                </div>
              ) : (
                hubAggregation.slice(0, 5).map((hub) => (
                  <div key={hub.city}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, color: 'var(--color-midnight, #334155)', marginBottom: 4 }}>
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '240px' }} title={hub.name}>
                        {hub.name}
                      </span>
                      <span style={{ color: hub.color, fontWeight: 700 }}>{hub.pct}%</span>
                    </div>
                    <div style={{ height: 8, background: 'var(--color-border, #E2E8F0)', borderRadius: 4, overflow: 'hidden' }}>
                      <div style={{ width: `${hub.pct}%`, height: '100%', background: hub.color, borderRadius: 4, transition: 'width 0.4s ease' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--color-muted-sage, #64748B)', marginTop: 3 }}>
                      <span>Active loads: <strong style={{ color: 'var(--color-midnight, #0F172A)' }}>{hub.totalLoads}</strong> ({hub.inbound} inbound, {hub.outbound} outbound)</span>
                      <span style={{ color: hub.color, fontWeight: 600 }}>
                        {hub.pct > 80 ? 'Heavy Load' : hub.pct >= 50 ? 'Moderate' : 'Optimal'}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--color-border-subtle, #F1F5F9)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-muted-sage, #64748B)', textTransform: 'uppercase' }}>
                Active Blockers &amp; Dwell Violations
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 4,
                  background: dwellViolationsCount > 0 ? '#FEF2F2' : '#F8FAFC',
                  color: dwellViolationsCount > 0 ? '#EA341F' : '#64748B',
                  border: `1px solid ${dwellViolationsCount > 0 ? '#FECACA' : '#E2E8F0'}`,
                }}
              >
                {dwellViolationsCount > 0 ? `${dwellViolationsCount} ${dwellViolationsCount === 1 ? 'Blocker' : 'Blockers'}` : 'No Blockers'}
              </span>
            </div>

            {dwellViolationsCount > 0 ? (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {activeBlockers.slice(0, 2).map((b) => (
                  <div
                    key={b.id}
                    style={{
                      background: '#FFF5F5',
                      border: '1px solid #FED7D7',
                      borderRadius: 6,
                      padding: '6px 10px',
                      fontSize: 11,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span style={{ color: '#9B2C2C', fontWeight: 600 }}>
                      {b.shipment_ref || b.tracking_number || b.id.slice(0, 8)}: {b.exception_type}
                    </span>
                    <span style={{ color: '#E53E3E', fontWeight: 700 }}>{b.severity}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ margin: '6px 0 0', fontSize: 11, color: '#64748B' }}>
                No active blockers or dwell violations recorded in database.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Section: Active Exceptions & Recent In-Flight Freight */}
      <div>
        {/* Open Exception Triage Feed */}
        {/* <div className="panel">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <span className="panel-title">Active Exception Triage Queue</span>
            </div>
            <button
              onClick={() => onNavigate('exceptions')}
              style={{ background: 'none', border: 'none', color: '#0F172A', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              View All ({exceptions.length})
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {exceptions.length === 0 ? (
              <div style={{ padding: '24px 16px', textAlign: 'center', color: '#64748B', fontSize: 12 }}>
                Zero active exceptions recorded in database. Corridors clear.
              </div>
            ) : (
              exceptions.map((exc) => (
                <div
                  key={exc.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <StatusBadge status={exc.severity} />
                      <strong style={{ fontSize: 12.5, color: '#0F172A' }}>{exc.exception_type}</strong>
                    </div>
                    <div style={{ fontSize: 11, color: '#64748B', marginTop: 3 }}>
                      Shipment: <strong style={{ color: '#0F172A' }}>{exc.shipment_ref || exc.id}</strong> • SLA breach in: <strong style={{ color: '#EA341F' }}>{exc.sla_countdown || '35m'}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => onNavigate('investigation')}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        background: '#0F172A',
                        color: '#FFF',
                        border: 'none',
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Triage
                    </button>
                    <button
                      onClick={() => onNavigate('recovery')}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        background: '#FFF',
                        color: '#334155',
                        border: '1px solid #CBD5E1',
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Tender
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div> */}

        {/* Recent Freight Activity */}
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <span className="panel-title">In-Flight Freight Stream</span>
            </div>
            <button
              onClick={() => onNavigate('shipments')}
              style={{ background: 'none', border: 'none', color: '#0F172A', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              All Shipments
            </button>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11 }}>
                  <th style={{ padding: '8px 10px' }}>Tracking</th>
                  <th style={{ padding: '8px 10px' }}>Corridor</th>
                  <th style={{ padding: '8px 10px' }}>Carrier</th>
                  <th style={{ padding: '8px 10px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {shipments.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ padding: '24px 10px', textAlign: 'center', color: '#64748B' }}>
                      Zero shipments found in database.
                    </td>
                  </tr>
                ) : (
                  shipments.map((s) => (
                    <tr key={s.id || s.tracking_number || s.external_reference} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0F172A' }}>
                        {s.tracking_number || s.external_reference || s.id}
                      </td>
                      <td style={{ padding: '8px 10px', color: '#334155' }}>
                        {s.origin_city || s.origin || 'Origin'} → {s.destination_city || s.destination || 'Destination'}
                      </td>
                      <td style={{ padding: '8px 10px', color: '#64748B' }}>
                        {s.carrier_name || s.carrier || 'Bridges Logistics'}
                      </td>
                      <td style={{ padding: '8px 10px' }}>
                        <StatusBadge status={s.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Expanded Full-Screen Telemetry Map Modal */}
      {isMapExpanded && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            zIndex: 9990,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
            boxSizing: 'border-box',
          }}
          onClick={() => setIsMapExpanded(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '1320px',
              height: '88vh',
              backgroundColor: 'var(--color-white, #FFFFFF)',
              borderRadius: '16px',
              border: '1px solid var(--color-border, #E2E8F0)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                padding: '14px 20px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#F8FAFC',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
                  Real-World Fleet Telemetry (Continental Corridors)
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: activeCarriersCount > 0 ? '#166534' : '#64748B', background: activeCarriersCount > 0 ? '#EAF7EE' : '#F1F5F9', padding: '2px 8px', borderRadius: 9999 }}>
                  ● {activeCarriersCount > 0 ? `${activeCarriersCount} ${activeCarriersCount === 1 ? 'Carrier' : 'Carriers'} Active` : 'No Active Carriers'}
                </span>
              </div>
              <button
                onClick={() => setIsMapExpanded(false)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1',
                  background: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, padding: '16px' }}>
              <LiveMap height="100%" interactive={true} dynamicShipments={shipments} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
