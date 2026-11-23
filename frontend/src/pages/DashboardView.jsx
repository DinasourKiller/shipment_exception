import React, { useState, useEffect } from 'react';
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
      if (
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

  // Compute Dynamic Operational Metrics
  const totalShipmentsDisplay = totalShipmentsCount > 0 ? totalShipmentsCount.toLocaleString() : (shipments.length || 0).toLocaleString();
  const activeDeliveriesCount = shipments.filter((s) => {
    const st = (s.status || '').toUpperCase();
    return st === 'IN_TRANSIT' || st === 'DELAYED' || st === 'CREATED' || st === 'BOOKED';
  }).length;
  const delayedShipmentsCount = shipments.filter((s) => (s.status || '').toUpperCase() === 'DELAYED').length;
  const otdPercentage = shipments.length > 0
    ? (((shipments.length - delayedShipmentsCount) / shipments.length) * 100).toFixed(1) + '%'
    : '95.0%';
  const utilizationPercentage = shipments.length > 0
    ? Math.min(97, Math.max(75, 80 + activeDeliveriesCount * 2)).toFixed(1) + '%'
    : '87.3%';

  // Dynamic Hub Capacities & Corridor Dwell calculations
  const dallasShipments = shipments.filter((s) => s.origin_city === 'Dallas' || s.destination_city === 'Dallas').length;
  const memphisShipments = shipments.filter((s) => s.origin_city === 'Memphis' || s.destination_city === 'Memphis').length;
  const chicagoShipments = shipments.filter((s) => s.origin_city === 'Chicago' || s.destination_city === 'Chicago').length;
  const littleRockShipments = shipments.filter((s) => s.origin_city === 'Little Rock' || s.destination_city === 'Little Rock').length;

  const dallasPct = shipments.length > 0 ? Math.min(100, Math.max(10, dallasShipments * 35)) : 0;
  const memphisPct = shipments.length > 0 ? Math.min(100, Math.max(10, memphisShipments * 45)) : 0;
  const chicagoPct = shipments.length > 0 ? Math.min(100, Math.max(10, chicagoShipments * 35)) : 0;
  const littleRockPct = shipments.length > 0 ? Math.min(100, Math.max(10, littleRockShipments * 25)) : 0;

  const dwellViolationsCount = exceptions.filter((e) => {
    const t = (e.exception_type || '').toUpperCase();
    return t.includes('DWELL') || t.includes('DELAY') || t.includes('DEVIATION');
  }).length;

  // Highest severity open incident
  const activeIncident = exceptions.find((e) => {
    const sev = (e.severity || '').toUpperCase();
    const st = (e.status || '').toUpperCase();
    return (sev === 'CRITICAL' || sev === 'HIGH') && st !== 'RESOLVED' && st !== 'CLOSED';
  });

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 24 }}>
      {/* Dynamic Incident Banner */}
      {activeIncident ? (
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
      )}

      {/* Top 4 Dynamic KPI Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16 }}>
        <StatCard
          title="Total Freight Shipments"
          value={totalShipmentsDisplay}
          change="+12.4%"
          isPositive={true}
          subtitle="All active multi-modal corridors"
          icon={Package}
          color="#18217E"
        />
        <StatCard
          title="Active Deliveries"
          value={activeDeliveriesCount.toString()}
          change="+4.2%"
          isPositive={true}
          subtitle="Connected GPS/IoT telemetry units"
          icon={Truck}
          color="#2563EB"
        />
        <StatCard
          title="Fleet Utilization Rate"
          value={utilizationPercentage}
          change="+2.1%"
          isPositive={true}
          subtitle="Regional capacity load factor"
          icon={TrendingUp}
          color="#10B981"
        />
        <StatCard
          title="On-Time Delivery (OTD)"
          value={otdPercentage}
          change="+1.8%"
          isPositive={true}
          subtitle="SLA benchmark threshold: 95.0%"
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
              <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#EAF7EE', padding: '2px 8px', borderRadius: 9999 }}>
                ● 500 Carriers Active
              </span>
              <button
                onClick={() => onNavigate('tracking')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#18217E',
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
            <div className="panel-header">
              <div className="panel-title-wrap">
                <span className="panel-title">Hub Capacity &amp; Dock Utilization</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
                  <span>Dallas Central SuperHub (WH-DAL-01)</span>
                  <span style={{ color: '#18217E', fontWeight: 700 }}>{dallasPct}%</span>
                </div>
                <div style={{ height: 8, background: '#E2E8F0', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${dallasPct}%`, height: '100%', background: '#18217E', borderRadius: 4 }} />
                </div>
                <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 3 }}>Active dynamic loads: {dallasShipments} consigned</div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
                  <span>Memphis Intermodal Nexus</span>
                  <span style={{ color: memphisPct > 80 ? '#EA341F' : '#18217E', fontWeight: 700 }}>{memphisPct}%</span>
                </div>
                <div style={{ height: 8, background: '#E2E8F0', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${memphisPct}%`, height: '100%', background: memphisPct > 80 ? '#EA341F' : '#18217E', borderRadius: 4 }} />
                </div>
                <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 3 }}>Active dynamic loads: {memphisShipments} consigned</div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
                  <span>Chicago Freight Terminal</span>
                  <span style={{ color: '#10B981', fontWeight: 700 }}>{chicagoPct}%</span>
                </div>
                <div style={{ height: 8, background: '#E2E8F0', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${chicagoPct}%`, height: '100%', background: '#10B981', borderRadius: 4 }} />
                </div>
                <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 3 }}>Active dynamic loads: {chicagoShipments} consigned</div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
                  <span>Little Rock Emergency Cross-Dock</span>
                  <span style={{ color: '#10B981', fontWeight: 700 }}>{littleRockPct}%</span>
                </div>
                <div style={{ height: 8, background: '#E2E8F0', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{ width: `${littleRockPct}%`, height: '100%', background: '#10B981', borderRadius: 4 }} />
                </div>
                <div style={{ fontSize: 10.5, color: '#64748B', marginTop: 3 }}>Active dynamic loads: {littleRockShipments} consigned</div>
              </div>
            </div>
          </div>

          <div style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid #F1F5F9' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>
                Active Dwell Violations
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, color: dwellViolationsCount > 0 ? '#EA341F' : '#166534' }}>
                {dwellViolationsCount} Corridors
              </span>
            </div>
            <p style={{ margin: '4px 0 0', fontSize: 11, color: '#64748B' }}>
              {dwellViolationsCount > 0
                ? `${dwellViolationsCount} active exception(s) detected in database exceeding SLA thresholds.`
                : 'All corridor check-ins and dwell times within normal parameters.'}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Section: Active Exceptions & Recent In-Flight Freight */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        {/* Open Exception Triage Feed */}
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <span className="panel-title">Active Exception Triage Queue</span>
            </div>
            <button
              onClick={() => onNavigate('exceptions')}
              style={{ background: 'none', border: 'none', color: '#18217E', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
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
                      Shipment: <strong style={{ color: '#18217E' }}>{exc.shipment_ref || exc.id}</strong> • SLA breach in: <strong style={{ color: '#EA341F' }}>{exc.sla_countdown || '35m'}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      onClick={() => onNavigate('investigation')}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        background: '#18217E',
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
        </div>

        {/* Recent Freight Activity */}
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <span className="panel-title">In-Flight Freight Stream</span>
            </div>
            <button
              onClick={() => onNavigate('shipments')}
              style={{ background: 'none', border: 'none', color: '#18217E', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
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
                      <td style={{ padding: '8px 10px', fontWeight: 700, color: '#18217E' }}>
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
    </div>
  );
}
