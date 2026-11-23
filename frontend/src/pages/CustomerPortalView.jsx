import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import {
  Package,
  Thermometer,
  ShieldCheck,
  Send,
  Bot,
  User,
  Clock,
  MapPin,
  Search,
  Bell,
  Mail,
  FileText,
  AlertCircle,
  CheckCircle2,
  HelpCircle,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

export default function CustomerPortalView({ onNavigate, activeTab: initialTab = 'home' }) {
  const { showToast } = useToast();
  const [tab, setTab] = useState(initialTab || 'home');
  const [trackingInput, setTrackingInput] = useState('BRG-2843');
  const [trackedShipment, setTrackedShipment] = useState(null);
  const [milestones, setMilestones] = useState([]);
  const [loading, setLoading] = useState(false);

  // AI Chat state
  const [chatMessages, setChatMessages] = useState([
    {
      sender: 'ai',
      text: 'Hello! I am your 24/7 Logistics Intelligence Copilot. How may I assist you with your active consignment today?',
    },
  ]);
  const [chatInput, setChatInput] = useState('');

  // Compose Communication State
  const [composeForm, setComposeForm] = useState({
    recipient: 'BioPharma Health Alliance (VIP Account)',
    orderRef: 'BRG-2843',
    approvedETA: 'Nov 24, 2026 - 02:30 PM CST',
    carrierName: 'Bridges Global Logistics',
    channel: 'Email & SMS',
    message: 'Dear Shipper, consignment BRG-2843 is advancing along the Dallas corridor. All biological cold-chain temperature thresholds remain intact and verified (-20.0°C). Delivery is scheduled for {approvedETA}.',
  });

  // Support queries tickets state
  const [tickets, setTickets] = useState([
    { id: 'TKT-1082', topic: 'Cryo-Vaccine Pre-Cooling Verification', status: 'Resolved', date: 'Today, 11:20 AM' },
    { id: 'TKT-1049', topic: 'Delivery Window Reschedule Confirmation', status: 'In Progress', date: 'Yesterday' },
  ]);
  const [ticketPage, setTicketPage] = useState(1);
  const [ticketPageSize, setTicketPageSize] = useState(5);

  useEffect(() => {
    if (initialTab) {
      if (initialTab.includes('compose') || initialTab.includes('notifications_config')) {
        setTab('compose');
      } else if (initialTab.includes('ai') || initialTab.includes('copilot')) {
        setTab('ai');
      } else if (initialTab.includes('track') || initialTab.includes('shipment')) {
        setTab('track');
      } else if (initialTab.includes('detail')) {
        setTab('detail');
      } else if (initialTab.includes('notification')) {
        setTab('notifications');
      } else if (initialTab.includes('query') || initialTab.includes('support') || initialTab.includes('contact')) {
        setTab('support');
      } else {
        setTab('home');
      }
    }
  }, [initialTab]);

  useEffect(() => {
    async function fetchConsignment() {
      setLoading(true);
      try {
        const res = await api.getShipments({ search: trackingInput, page_size: 1 });
        if (res.ok && res.data?.data) {
          const items = res.data.data.items || res.data.data || [];
          const s = items[0];
          if (s) {
            setTrackedShipment(s);
            const trkRes = await api.getTrackingTimeline(s.id);
            if (trkRes.ok && trkRes.data?.data) {
              setMilestones(trkRes.data.data || []);
            }
          } else {
            setTrackedShipment(null);
            setMilestones([]);
          }
        }
      } catch (e) {
        console.warn('Consignment query error:', e);
      } finally {
        setLoading(false);
      }
    }
    fetchConsignment();
  }, [trackingInput]);

  const handleSendChat = async (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const query = chatInput.trim();
    const userMsg = { sender: 'user', text: query };
    setChatMessages((prev) => [...prev, userMsg]);
    setChatInput('');

    setTimeout(() => {
      let reply = `Consignment ${trackedShipment?.tracking_number || trackingInput} is monitored live in our database.`;
      if (trackedShipment) {
        if (query.toLowerCase().includes('eta') || query.toLowerCase().includes('when')) {
          reply = `Scheduled delivery window: ${trackedShipment.estimated_delivery ? new Date(trackedShipment.estimated_delivery).toLocaleString() : 'Pending confirmation'}.`;
        } else if (query.toLowerCase().includes('temp') || query.toLowerCase().includes('condition')) {
          const tempVal = trackedShipment.raw_metadata?.temperature_celsius;
          reply = `Latest recorded telemetry temperature: ${tempVal !== undefined ? `${tempVal}°C` : 'Normal Ambient'}. Compliance status: ${trackedShipment.status}.`;
        } else if (query.toLowerCase().includes('where') || query.toLowerCase().includes('location')) {
          reply = `Current corridor routing: ${trackedShipment.origin_city || 'Origin'} to ${trackedShipment.destination_city || 'Destination'} via carrier ${trackedShipment.carrier_name || 'Bridges'}.`;
        }
      }
      setChatMessages((prev) => [...prev, { sender: 'ai', text: reply }]);
    }, 400);
  };

  const handleSendAdvisory = (e) => {
    e.preventDefault();
    showToast(`Customer advisory broadcast transmitted to ${composeForm.recipient} via ${composeForm.channel}!`, 'success');
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Banner */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Customer Care &amp; Enterprise Shipper Portal
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#EEF2FF', color: '#18217E', border: '1px solid #C7D2FE' }}>
              Client View
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Track confirmed arrival windows, verify cold-chain compliance integrity, and compose customer-safe advisories.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', background: '#F8FAFC', padding: '6px 14px', borderRadius: 8, border: '1px solid #CBD5E1', gap: 8 }}>
          <Search size={14} color="#64748B" />
          <input
            type="text"
            value={trackingInput}
            onChange={(e) => setTrackingInput(e.target.value)}
            placeholder="Search tracking #..."
            style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 12, fontWeight: 700, color: '#18217E', width: 120 }}
          />
        </div>
      </div>

      {/* Sub-Tabs Navigation */}
      <div style={{ display: 'flex', gap: 8, background: '#FFFFFF', padding: '6px 10px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
        {[
          { id: 'home', label: 'Executive Overview' },
          { id: 'track', label: 'Interactive Tracker & Milestones' },
          { id: 'detail', label: 'Consignment Manifest Detail' },
          { id: 'compose', label: 'Compose Customer Advisory' },
          { id: 'ai', label: '24/7 AI Copilot & Chat' },
          { id: 'support', label: 'Support Queries' },
          { id: 'notifications', label: 'Milestone Alerts' },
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

      {/* Tab: Executive Overview / KPI Cards */}
      {tab === 'home' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Active Account Orders</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>14 Consignments</div>
              <span style={{ fontSize: 11, color: '#059669', fontWeight: 600 }}>100% Cold-Chain Compliant</span>
            </div>
            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>On-Time Delivery (OTD)</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#059669', marginTop: 4 }}>98.2%</div>
              <span style={{ fontSize: 11, color: '#64748B' }}>SLA Benchmark: 95.0%</span>
            </div>
            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Core Temperature Avg</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#18217E', marginTop: 4 }}>-20.4°C</div>
              <span style={{ fontSize: 11, color: '#166534' }}>Safe within -20.0°C ceiling</span>
            </div>
            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Verified ePODs Ready</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#7C3AED', marginTop: 4 }}>48 Archived</div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Cryptographic Proofs</span>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Interactive Tracker & Milestones */}
      {(tab === 'home' || tab === 'track') && (
        <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 20 }}>
          {/* Active Consignment Detail */}
          <div className="panel" style={{ padding: 20, background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <span style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>
                Tracked Consignment: {trackedShipment?.tracking_number || trackingInput}
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#EAF7EE', padding: '3px 10px', borderRadius: 9999 }}>
                {trackedShipment?.status || 'Active Tracking'}
              </span>
            </div>

            {trackedShipment ? (
              <>
                <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, marginBottom: 16, border: '1px solid #F1F5F9' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, fontSize: 11.5 }}>
                    <div>
                      <span style={{ color: '#64748B' }}>Origin Hub</span>
                      <div style={{ fontWeight: 700, color: '#0F172A' }}>{trackedShipment.origin_city}, {trackedShipment.origin_country || 'US'}</div>
                    </div>
                    <div>
                      <span style={{ color: '#64748B' }}>Destination</span>
                      <div style={{ fontWeight: 700, color: '#0F172A' }}>{trackedShipment.destination_city}, {trackedShipment.destination_country || 'US'}</div>
                    </div>
                    <div>
                      <span style={{ color: '#64748B' }}>Approved Delivery Window</span>
                      <div style={{ fontWeight: 800, color: '#18217E' }}>
                        {trackedShipment.estimated_delivery ? new Date(trackedShipment.estimated_delivery).toLocaleDateString() : 'Active Transit'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Verified Transit Progression */}
                <h4 style={{ margin: '0 0 12px 0', fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
                  Verified Transit Progression from PostgreSQL
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, borderLeft: '2px solid #CBD5E1', paddingLeft: 16, marginLeft: 8 }}>
                  {milestones.length === 0 ? (
                    <div style={{ fontSize: 12, color: '#64748B' }}>
                      Tracking events synchronized: Carrier {trackedShipment.carrier_name || 'Bridges Global Logistics'} in transit ({trackedShipment.status}).
                    </div>
                  ) : (
                    milestones.map((m, idx) => (
                      <div key={m.id || idx} style={{ position: 'relative' }}>
                        <div style={{ position: 'absolute', left: -22, top: 2, width: 10, height: 10, borderRadius: '50%', background: '#10B981' }} />
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0F172A' }}>{m.event_name || m.event_code}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>
                          {m.location_name || 'Corridor waypoint'} • {new Date(m.event_timestamp || Date.now()).toLocaleTimeString()}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div style={{ padding: '36px 16px', textAlign: 'center', color: '#64748B' }}>
                {loading ? 'Searching database for consignment...' : `Zero active shipments match tracking code "${trackingInput}".`}
              </div>
            )}
          </div>

          {/* 24/7 AI Logistics Copilot */}
          <div className="panel" style={{ display: 'flex', flexDirection: 'column', height: '480px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, borderBottom: '1px solid #E2E8F0', paddingBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Bot size={16} color="#18217E" />
                <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>24/7 Shipper AI Copilot</span>
              </div>
              <span style={{ fontSize: 11, color: '#10B981', fontWeight: 700 }}>● Online</span>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
              {chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  style={{
                    alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: msg.sender === 'user' ? '#18217E' : '#F1F5F9',
                    color: msg.sender === 'user' ? '#FFFFFF' : '#0F172A',
                    padding: '10px 14px',
                    borderRadius: msg.sender === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                    fontSize: 12,
                    lineHeight: 1.45,
                  }}
                >
                  {msg.text}
                </div>
              ))}
            </div>

            <form onSubmit={handleSendChat} style={{ display: 'flex', gap: 8, marginTop: 12, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
              <input
                type="text"
                placeholder="Ask copilot about ETA, temperature, or routing..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                style={{
                  flex: 1,
                  height: 36,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: '1px solid #CBD5E1',
                  fontSize: 12,
                  outline: 'none',
                }}
              />
              <button
                type="submit"
                style={{
                  padding: '0 14px',
                  borderRadius: 8,
                  background: '#18217E',
                  color: '#FFF',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Send size={14} />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Tab: Consignment Manifest Detail */}
      {tab === 'detail' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
            Consignment Manifest &amp; Carton Breakdown — {trackedShipment?.tracking_number || 'BRG-2843'}
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, background: '#F8FAFC', padding: 16, borderRadius: 8, border: '1px solid #E2E8F0', marginBottom: 16 }}>
            <div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Consignee Entity:</span>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>BioPharma Health Alliance</div>
            </div>
            <div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Total Pallet Count:</span>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>4 Pallets (48 Cartons)</div>
            </div>
            <div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Cargo Value:</span>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#166534' }}>$85,000.00 USD</div>
            </div>
            <div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Thermal Protocol:</span>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0284C7' }}>Ultra-Cold (-20.0°C Max)</div>
            </div>
          </div>
          <p style={{ margin: 0, fontSize: 12.5, color: '#475569' }}>
            Consignment is sealed with ISO 17712 High Security Seal #HSS-90412. All temperature data logger breadcrumbs are synchronized to PostgreSQL cryptographic audit logs.
          </p>
        </div>
      )}

      {/* Tab: Compose Customer Advisory / Notification Templates */}
      {tab === 'compose' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
            Compose Customer Advisory &amp; Notification Template Dispatch
          </h3>
          <form onSubmit={handleSendAdvisory} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Target Customer Account
                </label>
                <input
                  type="text"
                  value={composeForm.recipient}
                  onChange={(e) => setComposeForm({ ...composeForm, recipient: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Dispatch Channel
                </label>
                <select
                  value={composeForm.channel}
                  onChange={(e) => setComposeForm({ ...composeForm, channel: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="Email &amp; SMS">Email &amp; SMS Direct Broadcast</option>
                  <option value="In-App Notification">In-App Customer Portal Notice</option>
                  <option value="Executive SLA PDF">Executive PDF Advisory Brief</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Advisory Message Content (Dynamic Variables: {'{orderRef}'}, {'{approvedETA}'}, {'{carrierName}'})
              </label>
              <textarea
                rows={4}
                value={composeForm.message}
                onChange={(e) => setComposeForm({ ...composeForm, message: e.target.value })}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="submit"
                style={{
                  padding: '8px 18px',
                  borderRadius: 6,
                  background: '#18217E',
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
                <Send size={13} />
                <span>Transmit Customer Advisory</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tab: Support Queries */}
      {tab === 'support' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
            Active Support Queries &amp; Customer Care Tickets
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {tickets.slice((ticketPage - 1) * ticketPageSize, ticketPage * ticketPageSize).map((t) => (
              <div
                key={t.id}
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
                      {t.id}
                    </span>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{t.topic}</strong>
                  </div>
                  <span style={{ fontSize: 11.5, color: '#64748B', marginTop: 4, display: 'block' }}>Submitted: {t.date}</span>
                </div>
                <StatusBadge status={t.status} />
              </div>
            ))}
          </div>
          {tickets.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
              <Pagination
                current={ticketPage}
                pageSize={ticketPageSize}
                total={tickets.length}
                onPageChange={setTicketPage}
                onPageSizeChange={setTicketPageSize}
                pageSizeOptions={[5, 10, 20]}
              />
            </div>
          )}
        </div>
      )}

      {/* Tab: Milestone Alerts */}
      {tab === 'notifications' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
            Recent Milestone &amp; Corridor Alerts
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#059669' }}>Consignment Departure Confirmed</div>
              <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                Relief reefer unit BG-12 departed Dallas Central Hub (WH-DAL-01) en route to Mountain Knot.
              </div>
            </div>
            <div style={{ background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0284C7' }}>Corridor Waypoint Geofence Passed</div>
              <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                Tractor BG-12 verified within I-35 North corridor boundary. Speed: 62.4 MPH. Temperature: -21.0°C.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
