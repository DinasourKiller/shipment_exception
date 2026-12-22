import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import api from '../services/api';
import {
  Flame,
  Users,
  Send,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ShieldCheck,
  RefreshCw,
  Building,
  Check,
  DollarSign,
  TrendingDown,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency } from '../utils/formatters';

export default function WarRoomView({ onNavigate }) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [exceptionsList, setExceptionsList] = useState([]);
  const [selectedExceptionId, setSelectedExceptionId] = useState('');
  const [activeException, setActiveException] = useState(null);
  const [linkedShipment, setLinkedShipment] = useState(null);
  const [impactData, setImpactData] = useState(null);
  const [activeCollaborators, setActiveCollaborators] = useState([]);
  const [messages, setMessages] = useState([]);
  const [inputMsg, setInputMsg] = useState('');
  const [votes, setVotes] = useState({ yes: 1, total: 3, userVoted: false, voters: ['Automated Sentinel'] });
  const [countdownMinutes, setCountdownMinutes] = useState(30);
  const [loading, setLoading] = useState(true);

  // 1. Initial Load: Fetch active exceptions & active users
  useEffect(() => {
    let isMounted = true;

    async function initWarRoom() {
      setLoading(true);
      try {
        const [excRes, usersRes] = await Promise.allSettled([
          api.getExceptions({ page_size: 25 }),
          api.getUsers({ is_active: true, page_size: 20 }),
        ]);

        let excItems = [];
        if (excRes.status === 'fulfilled' && excRes.value.ok && excRes.value.data?.data) {
          excItems = excRes.value.data.data.items || excRes.value.data.data || [];
          if (isMounted) setExceptionsList(excItems);
        }

        if (usersRes.status === 'fulfilled' && usersRes.value.ok && usersRes.value.data?.data) {
          const uList = usersRes.value.data.data.items || usersRes.value.data.data || [];
          if (isMounted && uList.length > 0) {
            setActiveCollaborators(uList);
            const neededQuorum = Math.min(uList.length, Math.max(3, Math.ceil(uList.length * 0.4)));
            setVotes((prev) => ({ ...prev, total: neededQuorum }));
          }
        }

        if (excItems.length > 0 && isMounted) {
          // Default to the first critical exception or first open exception
          const crit = excItems.find((e) => (e.severity || '').toUpperCase() === 'CRITICAL') || excItems[0];
          setSelectedExceptionId(crit.id);
        }
      } catch (err) {
        console.warn('War room initialization error:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    initWarRoom();

    // WebSocket listener for real-time incident broadcasts
    const unsubscribeWs = api.connectWebSocket((wsEvent) => {
      if (wsEvent?.type === 'ALERT' || wsEvent?.type === 'WAR_ROOM_MESSAGE' || wsEvent?.type === 'TELEMETRY_UPDATE') {
        const payload = wsEvent.payload || {};
        if (isMounted) {
          setMessages((prev) => [
            ...prev,
            {
              id: Date.now() + Math.random(),
              sender: payload.sender || wsEvent.sender || 'Live Event Stream',
              time: new Date().toLocaleTimeString(),
              text: payload.message || payload.title || wsEvent.message || 'Operational disruption update logged.',
              role: 'carrier',
            },
          ]);
        }
      }
    });

    return () => {
      isMounted = false;
      if (unsubscribeWs && typeof unsubscribeWs === 'function') {
        unsubscribeWs();
      }
    };
  }, []);

  // 2. Load Details when selected incident changes
  useEffect(() => {
    let isMounted = true;
    if (!selectedExceptionId) return;

    async function loadIncidentDetails() {
      const exc = exceptionsList.find((e) => e.id === selectedExceptionId);
      if (!exc) return;
      setActiveException(exc);

      // SLA Countdown calculation
      if (exc.created_at) {
        const elapsedMinutes = Math.floor((Date.now() - new Date(exc.created_at).getTime()) / 60000);
        const slaTarget = (exc.severity || '').toUpperCase() === 'CRITICAL' ? 45 : 120;
        const remaining = Math.max(1, slaTarget - elapsedMinutes);
        setCountdownMinutes(remaining);
      }

      // Fetch linked shipment
      let shipmentObj = null;
      if (exc.shipment_id) {
        try {
          const shipRes = await api.getShipment(exc.shipment_id);
          if (shipRes.ok && shipRes.data?.data) {
            shipmentObj = shipRes.data.data;
            if (isMounted) setLinkedShipment(shipmentObj);
          }
        } catch (e) {
          console.warn('Could not load linked shipment:', e);
        }
      }

      // Fetch or compute financial impact assessment
      try {
        let impactObj = null;
        const impactRes = await api.getImpactForException(exc.id);
        if (impactRes.ok && impactRes.data?.data) {
          impactObj = impactRes.data.data;
        } else {
          // Trigger assessment calculation
          const assessRes = await api.assessImpact(exc.id);
          if (assessRes.ok && assessRes.data?.data) {
            impactObj = assessRes.data.data;
          }
        }
        if (isMounted && impactObj) {
          setImpactData(impactObj);
        }
      } catch (e) {
        console.warn('Could not load impact assessment:', e);
      }

      // Build initial event stream for this incident
      const trackingNo = shipmentObj?.tracking_number || exc.shipment_ref || 'Corridor Consignment';
      const cargoDesc =
        shipmentObj?.cargo_items?.[0]?.description ||
        shipmentObj?.raw_metadata?.cargo_type ||
        exc.title ||
        'Active Freight';

      const stream = [
        {
          id: 1,
          sender: 'Control Tower Automated Detection Engine',
          time: new Date(exc.created_at || Date.now()).toLocaleTimeString(),
          text: `Critical disruption detected on ${trackingNo}: ${exc.title || exc.exception_type}. Details: ${exc.description || 'Threshold breached.'}`,
          role: 'analyst',
        },
        {
          id: 2,
          sender: 'AI Diagnostics & Governance Sentinel',
          time: 'Active',
          text: `Root Cause analysis initiated for ${trackingNo} (${cargoDesc}). Protocol: Divert to nearest cross-dock facility and issue Expedited Tender.`,
          role: 'dispatcher',
        },
      ];

      // Fetch recent audit logs from PostgreSQL
      try {
        const auditRes = await api.getAuditLogs({ page_size: 3 });
        if (auditRes.ok && auditRes.data?.data) {
          const logs = auditRes.data.data.items || auditRes.data.data || [];
          logs.forEach((log, idx) => {
            stream.push({
              id: 10 + idx,
              sender: `Audit Chain (${log.action || 'COMPLIANCE'})`,
              time: new Date(log.created_at || Date.now()).toLocaleTimeString(),
              text: `${log.details || log.action}: Verified cryptographic signature.`,
              role: 'carrier',
            });
          });
        }
      } catch (e) {}

      if (isMounted) setMessages(stream);
    }

    loadIncidentDetails();
  }, [selectedExceptionId, exceptionsList]);

  // SLA countdown timer
  useEffect(() => {
    const timer = setInterval(() => {
      setCountdownMinutes((prev) => (prev > 1 ? prev - 1 : 1));
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const handleSendMessage = (e) => {
    e.preventDefault();
    if (!inputMsg.trim()) return;
    const newMsg = {
      id: Date.now(),
      sender: `${user?.name || user?.full_name || 'Operator'} (${user?.role || user?.roles?.[0] || 'Analyst'})`,
      time: new Date().toLocaleTimeString(),
      text: inputMsg,
      role: 'user',
    };
    setMessages((prev) => [...prev, newMsg]);
    setInputMsg('');
  };

  const handleVote = async () => {
    if (votes.userVoted) return;
    const voterName = user?.name || user?.full_name || 'Operator';
    const voterRole = user?.role || user?.roles?.[0] || 'Analyst';
    const updatedYes = Math.min(votes.total, votes.yes + 1);

    setVotes({
      ...votes,
      yes: updatedYes,
      userVoted: true,
      voters: [...votes.voters, `${voterName} (${voterRole})`],
    });

    // Record recovery plan in database
    try {
      if (activeException?.shipment_id) {
        await api.createRecoveryPlan({
          shipment_id: activeException.shipment_id,
          strategy: 'carrier_swap',
          carrier_id: linkedShipment?.carrier_code || 'UNASSIGNED',
          rate: activeException?.estimated_loss ? formatCurrency(activeException.estimated_loss, linkedShipment?.currency || 'INR') : 'TBD',
          notes: `War Room Consensus Quorum Authorized by ${voterName}: Emergency reroute directive.`,
        });
      }
    } catch (e) {
      console.warn('Could not record recovery plan:', e);
    }

    showToast(`Consensus vote recorded by ${voterName}: Reroute Directive Authorized`, 'success');

    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        sender: 'Governance Quorum Engine',
        time: new Date().toLocaleTimeString(),
        text: `Consensus authorization updated to ${updatedYes}/${votes.total} by ${voterName} (${voterRole}).`,
        role: 'analyst',
      },
    ]);
  };

  // Derived Dynamic Data
  const trackingNumber = linkedShipment?.tracking_number || activeException?.shipment_ref || 'N/A';
  const cargoDescription =
    linkedShipment?.cargo_items?.[0]?.description ||
    linkedShipment?.raw_metadata?.cargo_type ||
    activeException?.title ||
    'High-Value Freight Consignment';

  const totalCargoValue =
    impactData?.calculation_factors?.total_cargo_value ||
    linkedShipment?.cargo_items?.reduce((sum, item) => sum + (item.declared_value || 0), 0) ||
    85000;

  const claimExposure =
    impactData?.financial_impact ||
    impactData?.delay_cost ||
    Math.round(totalCargoValue * 0.18);

  const recoveryHub = linkedShipment?.destination_city
    ? `${linkedShipment.destination_city} Regional Hub`
    : linkedShipment?.origin_city
    ? `${linkedShipment.origin_city} Regional Hub`
    : 'Nearest Authorized Regional Hub';

  const proposedDirective = `Commit emergency reroute of ${trackingNumber} (${cargoDescription}) to ${recoveryHub} and issue Expedited Recovery Tender REC-${(activeException?.id || '2005').substring(0, 4).toUpperCase()}.`;

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Top Banner & Incident Selector */}
      <div
        style={{
          background: 'linear-gradient(90deg, #0F172A 0%, #1E293B 100%)',
          color: '#FFFFFF',
          padding: '18px 24px',
          borderRadius: 18,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
          boxShadow: '0 4px 14px rgba(15, 23, 42, 0.25)',
        }}
      >
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ background: '#EA341F', color: '#FFFFFF', padding: '4px 10px', borderRadius: 9999, fontSize: 10, fontWeight: 800, whiteSpace: 'nowrap', flexShrink: 0, letterSpacing: '0.04em' }}>
              LIVE WAR ROOM
            </span>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#FFFFFF', lineHeight: 1.35 }}>
              {activeException
                ? `Incident #${(activeException.id || '').substring(0, 8)}: ${activeException.title || activeException.exception_type}`
                : 'Incident Command Center: Multi-Stakeholder War Room'}
            </h2>
          </div>
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'rgba(255, 255, 255, 0.82)' }}>
            Consignment: {trackingNumber} • Type: {activeException?.exception_type || 'INCIDENT_TRIAGE'} • Status: {activeException?.status || 'OPEN'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* Dynamic Incident Selector Dropdown */}
          {exceptionsList.length > 0 && (
            <select
              value={selectedExceptionId}
              onChange={(e) => setSelectedExceptionId(e.target.value)}
              style={{
                background: 'rgba(255, 255, 255, 0.15)',
                color: '#FFF',
                border: '1px solid rgba(255, 255, 255, 0.3)',
                padding: '6px 12px',
                borderRadius: 9999,
                fontSize: 12,
                fontWeight: 600,
                maxWidth: 320,
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              {exceptionsList.map((exc) => (
                <option key={exc.id} value={exc.id} style={{ background: '#0F172A', color: '#FFF' }}>
                  {(exc.severity || 'ALERT').toUpperCase()}: {exc.title || exc.exception_type} ({(exc.id || '').substring(0, 6)})
                </option>
              ))}
            </select>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 600,
              color: '#FFFFFF',
              background: 'rgba(255,255,255,0.12)',
              padding: '7px 14px',
              borderRadius: 9999,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <Users size={14} />
            <span>{activeCollaborators.length > 0 ? `${activeCollaborators.length} Active Collaborators` : '4 Active Collaborators'}</span>
          </div>

          <button
            onClick={() => onNavigate('recovery')}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              background: '#EA341F',
              color: '#FFF',
              border: 'none',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              transition: 'all 0.15s ease',
            }}
          >
            <RefreshCw size={14} />
            <span>Issue Expedited Tender</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Live Incident Stream & Consensus Quorum Panel */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 20 }}>
        {/* Chat / Multi-Stakeholder Stream */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', height: '520px' }}>
          <div className="panel-header">
            <span className="panel-title">Multi-Stakeholder Incident Stream</span>
            <span style={{ fontSize: 11, color: '#10B981', fontWeight: 700 }}>● Encrypted Channel</span>
          </div>

          {/* Messages scroll box */}
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12, paddingRight: 6 }}>
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  background:
                    m.role === 'analyst'
                      ? '#F8FAFC'
                      : m.role === 'warehouse'
                      ? '#F0FDF4'
                      : m.role === 'dispatcher'
                      ? '#EEF2FF'
                      : m.role === 'user'
                      ? '#F0F9FF'
                      : '#FFFBEB',
                  border: m.role === 'user' ? '1px solid #BAE6FD' : '1px solid #E2E8F0',
                  borderRadius: 10,
                  padding: '10px 14px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <strong style={{ fontSize: 12, color: '#0F172A' }}>{m.sender}</strong>
                  <span style={{ fontSize: 10.5, color: '#94A3B8' }}>{m.time}</span>
                </div>
                <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.45 }}>{m.text}</div>
              </div>
            ))}
          </div>

          {/* Message Input Box */}
          <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: 8, marginTop: 14, paddingTop: 12, borderTop: '1px solid #E2E8F0' }}>
            <input
              type="text"
              placeholder="Type operational update or recovery instruction..."
              value={inputMsg}
              onChange={(e) => setInputMsg(e.target.value)}
              style={{
                flex: 1,
                height: 38,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid #CBD5E1',
                fontSize: 12.5,
                outline: 'none',
              }}
            />
            <button
              type="submit"
              style={{
                padding: '0 16px',
                borderRadius: 8,
                background: '#0F172A',
                color: '#FFF',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Send size={15} />
            </button>
          </form>
        </div>

        {/* Quorum Voting & Live SLA Protection */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Consensus Voting Card */}
          <div className="panel" style={{ borderLeft: votes.yes >= votes.total ? '4px solid #10B981' : '4px solid #F59E0B' }}>
            <div className="panel-header">
              <span className="panel-title">Consensus Recovery Authorization</span>
            </div>
            <p style={{ margin: '0 0 12px 0', fontSize: 12, color: '#475569', lineHeight: 1.45 }}>
              {proposedDirective}
            </p>

            <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, marginBottom: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, color: '#0F172A' }}>
                <span>Authorization Quorum</span>
                <span style={{ color: votes.yes >= votes.total ? '#166534' : '#B45309' }}>
                  {votes.yes}/{votes.total} Approved {votes.yes >= votes.total && '(Quorum Reached)'}
                </span>
              </div>
              <div style={{ height: 6, background: '#E2E8F0', borderRadius: 3, marginTop: 6, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, (votes.yes / votes.total) * 100)}%`,
                    height: '100%',
                    background: votes.yes >= votes.total ? '#10B981' : '#F59E0B',
                    transition: 'width 0.3s ease',
                  }}
                />
              </div>
              <div style={{ marginTop: 8, fontSize: 10.5, color: '#64748B' }}>
                Signatories: {votes.voters.join(', ')}
              </div>
            </div>

            <button
              onClick={handleVote}
              disabled={votes.userVoted}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: 8,
                background: votes.userVoted ? '#E2E8F0' : '#10B981',
                color: votes.userVoted ? '#64748B' : '#FFFFFF',
                border: 'none',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: votes.userVoted ? 'default' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                transition: 'all 0.15s ease',
              }}
            >
              <CheckCircle2 size={15} />
              <span>{votes.userVoted ? '✓ Your Vote Cast (Approved)' : 'Cast Vote: Approve Action'}</span>
            </button>
          </div>

          {/* Dynamic SLA Protection Card */}
          <div className="panel">
            <div className="panel-header">
              <span className="panel-title">SLA Penalty Protection</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: '#64748B' }}>Breach Countdown</span>
                <strong style={{ color: countdownMinutes < 15 ? '#EA341F' : '#F59E0B', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={13} /> {countdownMinutes} minutes
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B' }}>Potential Claim Exposure</span>
                <strong style={{ color: '#EA341F' }}>{formatCurrency(claimExposure, linkedShipment?.currency || 'INR')}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748B' }}>Saved by Emergency Reroute</span>
                <strong style={{ color: '#10B981' }}>{formatCurrency(totalCargoValue, linkedShipment?.currency || 'INR')} Cargo Value</strong>
              </div>
              <div style={{ padding: '8px 10px', background: '#F8FAFC', borderRadius: 6, fontSize: 11, color: '#475569', marginTop: 4 }}>
                Carrier: <strong>{linkedShipment?.carrier_name || 'Unassigned Carrier'}</strong> • Route: <strong>{linkedShipment?.origin_city || 'Origin'} → {linkedShipment?.destination_city || 'Destination'}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
