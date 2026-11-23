import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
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
} from 'lucide-react';
import api from '../services/api';

export default function CustomerPortalView() {
  const [trackingInput, setTrackingInput] = useState('BRG-2843');
  const [trackedShipment, setTrackedShipment] = useState(null);
  const [milestones, setMilestones] = useState([]);
  const [chatMessages, setChatMessages] = useState([
    {
      sender: 'ai',
      text: 'Hello! I am your 24/7 Logistics Intelligence Copilot. How may I assist you with your active consignment today?',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [loading, setLoading] = useState(false);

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

  return (
    <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Banner */}
      <div style={{ background: '#FFFFFF', padding: '16px 20px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
            Enterprise Customer &amp; Shipper Visibility Portal
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
            Track confirmed arrival windows, verify cold-chain compliance integrity, and converse with your 24/7 logistics copilot.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', background: '#F8FAFC', padding: '6px 12px', borderRadius: 8, border: '1px solid #CBD5E1', gap: 8 }}>
          <Search size={14} color="#64748B" />
          <input
            type="text"
            value={trackingInput}
            onChange={(e) => setTrackingInput(e.target.value)}
            placeholder="Search tracking #..."
            style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 12, fontWeight: 700, color: '#18217E', width: 110 }}
          />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 20 }}>
        {/* Active Consignment Detail */}
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title">Tracked Consignment: {trackedShipment?.tracking_number || trackingInput}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#166534', background: '#EAF7EE', padding: '2px 8px', borderRadius: 9999 }}>
              {trackedShipment?.status || 'Active Tracking'}
            </span>
          </div>

          {trackedShipment ? (
            <>
              <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, marginBottom: 16 }}>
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
                    <span style={{ color: '#64748B' }}>Approved ETA</span>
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
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>
                    Tracking events synchronized: Carrier {trackedShipment.carrier_name || 'Bridges'} loaded ({trackedShipment.status}).
                  </div>
                ) : (
                  milestones.map((m, idx) => (
                    <div key={m.id || idx} style={{ position: 'relative' }}>
                      <div style={{ position: 'absolute', left: -22, top: 2, width: 10, height: 10, borderRadius: '50%', background: '#10B981' }} />
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>{m.event_name || m.event_code}</div>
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
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', height: '480px' }}>
          <div className="panel-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Bot size={16} color="#18217E" />
              <span className="panel-title">24/7 Shipper AI Copilot</span>
            </div>
            <span style={{ fontSize: 10.5, color: '#10B981', fontWeight: 700 }}>● Online</span>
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
    </div>
  );
}
