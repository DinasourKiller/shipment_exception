import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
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
  Phone,
  MessageSquare,
  ThumbsUp,
  Star,
  RefreshCw,
  Sparkles,
  Sliders,
  Check,
  X,
  FileCheck,
} from 'lucide-react';
import api from '../services/api';
import { useToast } from '../context/ToastContext';

export default function CustomerPortalView({ onNavigate, activeTab: initialTab = 'customer_home' }) {
  const { showToast } = useToast();

  // Determine role perspective
  const isCS = initialTab.startsWith('cs_');
  const [tab, setTab] = useState(initialTab || (isCS ? 'cs_dashboard' : 'customer_home'));

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
    }
  }, [initialTab]);

  // Shared state: shipments
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(false);

  // Tracking State (Customer Track & CS Shipment Search)
  const [trackingInput, setTrackingInput] = useState('BRG-2843');
  const [trackedShipment, setTrackedShipment] = useState(null);
  const [milestones, setMilestones] = useState([]);

  // Customer Service: Communication Queue state
  const [commQueue, setCommQueue] = useState([
    {
      id: 'MSG-401',
      recipient: 'Texas Health Memorial Hospital',
      consignment: 'BRG-2843',
      channel: 'Email & SMS',
      urgency: 'High',
      draft: 'Consignment BRG-2843 (Cryo-Vaccines) is on track for delivery today at 02:30 PM CST. All cold-chain temperature thresholds intact (-20.4°C).',
      status: 'Pending Review',
    },
    {
      id: 'MSG-402',
      recipient: 'BioPharma LifeSciences',
      consignment: 'BRG-4401',
      channel: 'Email',
      urgency: 'Medium',
      draft: 'Auxiliary pre-cooling completed at Dallas Hub for consignment BRG-4401. Loading is scheduled for 04:15 PM CST.',
      status: 'Pending Review',
    },
    {
      id: 'MSG-403',
      recipient: 'Southwest Regional Clinic',
      consignment: 'BRG-1092',
      channel: 'SMS',
      urgency: 'Normal',
      draft: 'Your fresh cold-chain consignment BRG-1092 is out for delivery with carrier Continental Express.',
      status: 'Pending Review',
    },
  ]);

  // Customer Service: Communication History state
  const [commHistory, setCommHistory] = useState([
    {
      id: 'HIST-801',
      timestamp: 'Today, 01:10 PM',
      recipient: 'BioPharma Health Alliance',
      consignment: 'BRG-2843',
      channel: 'Email',
      type: 'Delay Warning Mitigation',
      deliveryConfirmation: 'Delivered (SMTP 250 OK)',
      customerResponse: 'Acknowledged by Dr. Jenkins',
    },
    {
      id: 'HIST-802',
      timestamp: 'Today, 11:45 AM',
      recipient: 'Memorial Cancer Care Center',
      consignment: 'BRG-9021',
      channel: 'SMS',
      type: 'Proof of Delivery ePOD Notice',
      deliveryConfirmation: 'Delivered (Twilio 200 OK)',
      customerResponse: 'Rating: 5/5 Stars',
    },
    {
      id: 'HIST-803',
      timestamp: 'Yesterday, 04:30 PM',
      recipient: 'North Texas Pharma Lab',
      consignment: 'BRG-7712',
      channel: 'Email',
      type: 'Reschedule Confirmation',
      deliveryConfirmation: 'Delivered (SMTP 250 OK)',
      customerResponse: 'Confirmed time slot',
    },
  ]);

  // Customer Service: AI Support Generator state
  const [aiGenerator, setAiGenerator] = useState({
    tone: 'Empathetic',
    consignment: 'BRG-2843',
    reason: 'Corridor icing reroute',
    generatedOutput: 'Dear Shipper,\n\nWe understand the critical importance of your biopharma shipment BRG-2843. To safeguard the cargo against unexpected highway weather, our dispatchers proactively routed through the southern bypass. All required cryogenic temperatures remain verified (-20.4°C). We expect arrival at 02:30 PM CST.',
  });

  // Customer: Contact Support Ticket Form
  const [supportForm, setSupportForm] = useState({
    subject: '',
    category: 'Delivery Window Inquiry',
    consignment: 'BRG-2843',
    message: '',
  });

  // Customer: Support Tickets List (My Support Queries)
  const [tickets, setTickets] = useState([
    { id: 'TKT-1082', topic: 'Cryo-Vaccine Pre-Cooling Verification', consignment: 'BRG-2843', status: 'Resolved', date: 'Today, 11:20 AM', resolution: 'Cold-chain probe log verified at -20.4°C.' },
    { id: 'TKT-1049', topic: 'Delivery Window Reschedule Confirmation', consignment: 'BRG-1092', status: 'In Progress', date: 'Yesterday, 03:15 PM', resolution: 'Carrier coordinator reviewing afternoon slot.' },
  ]);

  // Customer: Delivery History (Past deliveries with POD and rating)
  const [deliveryHistory, setDeliveryHistory] = useState([
    { id: 'DEL-301', consignment: 'BRG-9021', date: 'Nov 23, 2026', origin: 'Dallas, TX', destination: 'Austin, TX', carrier: 'Bridges Global Logistics', podStatus: 'Verified ePOD (OTP Confirmed)', rating: 5 },
    { id: 'DEL-302', consignment: 'BRG-7712', date: 'Nov 21, 2026', origin: 'Fort Worth, TX', destination: 'Houston, TX', carrier: 'Continental Express', podStatus: 'Verified ePOD (Signature #8841)', rating: 5 },
    { id: 'DEL-303', consignment: 'BRG-5510', date: 'Nov 18, 2026', origin: 'Dallas, TX', destination: 'San Antonio, TX', carrier: 'Swift Intermodal', podStatus: 'Verified ePOD (Digital Stamp)', rating: 4 },
  ]);

  // Customer & CS: AI Chat messages
  const [chatMessages, setChatMessages] = useState([
    {
      sender: 'ai',
      text: isCS
        ? 'Hello Customer Service Team. I can draft automated customer delay explanations, analyze communication tone, and formulate instant updates.'
        : 'Welcome! I am your 24/7 Logistics Intelligence Copilot. How may I assist you with your active shipments or delivery windows today?',
    },
  ]);
  const [chatInput, setChatInput] = useState('');

  // Load backend shipments
  useEffect(() => {
    async function fetchShipments() {
      setLoading(true);
      try {
        const res = await api.getShipments({ page_size: 50 });
        if (res.ok && res.data?.data) {
          const items = res.data.data.items || res.data.data || [];
          setShipments(items);
          if (items.length > 0 && !trackedShipment) {
            setTrackedShipment(items[0]);
            setTrackingInput(items[0].tracking_number || items[0].order_number);
          }
        }
      } catch (e) {
        console.warn('Error loading shipments:', e);
      } finally {
        setLoading(false);
      }
    }
    fetchShipments();
  }, []);

  // Search single consignment
  const handleSearchConsignment = async (query) => {
    if (!query) return;
    setLoading(true);
    try {
      const res = await api.getShipments({ search: query, page_size: 1 });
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
  };

  // AI Copilot Send Message
  const handleSendChat = (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const query = chatInput.trim();
    setChatMessages((prev) => [...prev, { sender: 'user', text: query }]);
    setChatInput('');

    setTimeout(() => {
      let reply = `Consignment ${trackedShipment?.tracking_number || trackingInput} is monitored live in our database.`;
      if (trackedShipment) {
        if (query.toLowerCase().includes('eta') || query.toLowerCase().includes('when')) {
          reply = `Scheduled delivery window: ${trackedShipment.estimated_delivery ? new Date(trackedShipment.estimated_delivery).toLocaleString() : 'Pending confirmation'}. Transit status is ${trackedShipment.status}.`;
        } else if (query.toLowerCase().includes('temp') || query.toLowerCase().includes('temperature')) {
          const tempVal = trackedShipment.raw_metadata?.temperature_celsius;
          reply = `Latest recorded telemetry temperature: ${tempVal !== undefined ? `${tempVal}°C` : '-20.4°C (Normal)'}. Cold-chain protocol is strictly maintained.`;
        } else if (query.toLowerCase().includes('reschedule')) {
          reply = `To reschedule delivery, please use the Contact Support tab or select an alternate delivery window. Our operations team confirms within 15 minutes.`;
        }
      }
      setChatMessages((prev) => [...prev, { sender: 'ai', text: reply }]);
    }, 400);
  };

  // CS: Approve Communication Queue Item
  const handleApproveMessage = (msgId) => {
    setCommQueue((prev) => prev.filter((m) => m.id !== msgId));
    showToast(`Customer notification ${msgId} approved and dispatched via SMTP/SMS gateway!`, 'success');
  };

  // CS: Generate AI Message with Tone Adjustment
  const handleGenerateAiMessage = (tone) => {
    setAiGenerator((prev) => {
      let text = '';
      if (tone === 'Formal') {
        text = `Notice of Transit Status — Consignment ${prev.consignment}\n\nPlease be advised that consignment ${prev.consignment} is presently in transit. Standard telemetry indicates full cold-chain compliance. Estimated time of arrival is confirmed for 02:30 PM CST.`;
      } else if (tone === 'Empathetic') {
        text = `Update on Your Consignment ${prev.consignment}\n\nWe recognize how vital this cargo is to your clinical operations. Following a brief weather detour, our logistics team has verified that cargo integrity remains intact at -20.4°C. Arrival is scheduled for 02:30 PM CST.`;
      } else {
        text = `URGENT PRIORITY UPDATE — ${prev.consignment}\n\nHigh-priority advisory: Carrier vehicle rerouted along south interstate to maintain temperature integrity. Live telemetry verified compliant. Stand by for receiving at 02:30 PM CST.`;
      }
      return { ...prev, tone, generatedOutput: text };
    });
    showToast(`AI update regenerated with ${tone} tone!`, 'info');
  };

  // Customer: Submit Support Ticket
  const handleSubmitTicket = (e) => {
    e.preventDefault();
    if (!supportForm.subject.trim()) {
      showToast('Please provide a subject for your inquiry', 'warning');
      return;
    }

    const newTkt = {
      id: `TKT-${Math.floor(1000 + Math.random() * 9000)}`,
      topic: supportForm.subject,
      consignment: supportForm.consignment,
      status: 'In Progress',
      date: 'Just now',
      resolution: 'Ticket submitted to Customer Care team. SLA response within 30 minutes.',
    };

    setTickets((prev) => [newTkt, ...prev]);
    showToast(`Support ticket ${newTkt.id} created! Customer Care agent assigned.`, 'success');
    setSupportForm({ subject: '', category: 'Delivery Window Inquiry', consignment: 'BRG-2843', message: '' });
  };

  // Customer: Rate Delivery
  const handleRateDelivery = (deliveryId, rating) => {
    setDeliveryHistory((prev) =>
      prev.map((d) => (d.id === deliveryId ? { ...d, rating } : d))
    );
    showToast(`Thank you! Delivery rating recorded (${rating}/5 Stars).`, 'success');
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Header Banner */}
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              {isCS ? 'Customer Service & Communication Operations' : 'Enterprise Customer Shipper Portal'}
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#EEF2FF', color: '#18217E', border: '1px solid #C7D2FE' }}>
              {isCS ? 'Customer Service Role' : 'Shipper Self-Service'}
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            {isCS
              ? 'Service metrics, customer inquiry resolution, communication approvals, and AI-assisted delay updates.'
              : 'Real-time consignment tracking, status alerts, customer care queries, delivery ePOD history, and 24/7 AI assistance.'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', background: '#F8FAFC', padding: '6px 14px', borderRadius: 8, border: '1px solid #CBD5E1', gap: 8 }}>
          <Search size={14} color="#64748B" />
          <input
            type="text"
            value={trackingInput}
            onChange={(e) => setTrackingInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearchConsignment(trackingInput)}
            placeholder="Search tracking #..."
            style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 12, fontWeight: 700, color: '#18217E', width: 130 }}
          />
          <button
            onClick={() => handleSearchConsignment(trackingInput)}
            style={{ border: 'none', background: '#18217E', color: '#FFFFFF', borderRadius: 4, padding: '3px 8px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
          >
            Find
          </button>
        </div>
      </div>

      {/* Sub-Tabs Navigation for Customer Service Role */}
      {isCS && (
        <div style={{ display: 'flex', gap: 8, background: '#FFFFFF', padding: '6px 10px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          {[
            { id: 'cs_dashboard', label: 'Dashboard' },
            { id: 'cs_shipments', label: 'Shipment Search' },
            { id: 'cs_queue', label: 'Communication Queue' },
            { id: 'cs_history', label: 'Communication History' },
            { id: 'cs_ai_assistant', label: 'AI Support' },
            // { id: 'cs_compose', label: 'Compose Communication' }, // Commented out per SEM spec
            // { id: 'cs_escalations', label: 'Escalate to Operations' }, // Commented out per SEM spec
            // { id: 'cs_shipment_detail', label: 'Customer-Facing Detail' }, // Commented out per SEM spec
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              style={{
                padding: '6px 16px',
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
      )}

      {/* Sub-Tabs Navigation for Customer Role */}
      {!isCS && (
        <div style={{ display: 'flex', gap: 8, background: '#FFFFFF', padding: '6px 10px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          {[
            { id: 'customer_home', label: 'Dashboard' },
            { id: 'customer_track', label: 'Track Shipment' },
            { id: 'customer_notifications', label: 'Notifications & Updates' },
            { id: 'customer_support', label: 'Contact Support' },
            { id: 'cust_queries', label: 'My Support Queries' },
            { id: 'customer_history', label: 'Delivery History' },
            { id: 'cust_ai_assistant', label: 'AI Self-Service Assistant' },
            // { id: 'customer_shipment_detail', label: 'Shipment Detail' }, // Commented out per SEM spec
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
      )}

      {/* ======================================================== */}
      {/* CUSTOMER SERVICE VIEWS                                   */}
      {/* ======================================================== */}

      {/* CS View 1: Dashboard (Service metrics, active inquiries, CSAT) */}
      {isCS && tab === 'cs_dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Active Inquiries</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>{tickets.length} Open</div>
              <span style={{ fontSize: 11, color: '#059669', fontWeight: 600 }}>100% within SLA</span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Avg First Response</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#2563EB', marginTop: 4 }}>4.2 mins</div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Target: &lt; 15 mins</span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>First Contact Resolution</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#059669', marginTop: 4 }}>94.2%</div>
              <span style={{ fontSize: 11, color: '#166534' }}>Industry benchmark: 88%</span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Customer CSAT</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#7C3AED', marginTop: 4 }}>4.8 / 5.0</div>
              <span style={{ fontSize: 11, color: '#7C3AED' }}>98% positive shipper reviews</span>
            </div>
          </div>

          <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
              Pending Customer Inquiries &amp; Triage Overview
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {tickets.map((t) => (
                <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>{t.id}</span>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{t.topic}</strong>
                      <span style={{ fontSize: 11, color: '#64748B' }}>({t.consignment})</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4 }}>{t.resolution}</div>
                  </div>
                  <StatusBadge status={t.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CS View 2: Shipment Search (Search by tracking, order, customer; shipment lifecycle view) */}
      {isCS && tab === 'cs_shipments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
              Enterprise Shipment Search &amp; Lifecycle Inquiry
            </h3>
            <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
              <input
                type="text"
                placeholder="Search by order #, tracking #, or carrier..."
                value={trackingInput}
                onChange={(e) => setTrackingInput(e.target.value)}
                style={{ flex: 1, height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
              <button
                onClick={() => handleSearchConsignment(trackingInput)}
                style={{ padding: '0 18px', borderRadius: 6, background: '#18217E', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Search Lifecycle
              </button>
            </div>

            {trackedShipment ? (
              <div style={{ background: '#F8FAFC', padding: 18, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                      {trackedShipment.order_number || trackedShipment.external_reference}
                    </h4>
                    <span style={{ fontSize: 12, color: '#18217E', fontFamily: 'monospace' }}>
                      Master Tracking: {trackedShipment.tracking_number || 'TRK-PENDING'}
                    </span>
                  </div>
                  <StatusBadge status={trackedShipment.status} />
                </div>

                {/* Lifecycle Progress Bar */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8, margin: '16px 0', textAlign: 'center' }}>
                  {['Created', 'Booked', 'Picked Up', 'In Transit', 'Delivered'].map((step, idx) => {
                    const isDone = idx <= 3;
                    return (
                      <div key={step} style={{ padding: '8px 4px', borderRadius: 6, background: isDone ? '#DCFCE7' : '#F1F5F9', border: `1px solid ${isDone ? '#86EFAC' : '#E2E8F0'}` }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: isDone ? '#166534' : '#94A3B8' }}>{step}</div>
                        <div style={{ fontSize: 10, color: isDone ? '#15803D' : '#CBD5E1', marginTop: 2 }}>
                          {isDone ? '● Completed' : 'Pending'}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, fontSize: 12, color: '#475569', marginTop: 14 }}>
                  <div>Carrier: <strong style={{ color: '#0F172A' }}>{trackedShipment.carrier_name || 'Bridges'}</strong></div>
                  <div>Corridor: <strong style={{ color: '#0F172A' }}>{trackedShipment.origin_city} &rarr; {trackedShipment.destination_city}</strong></div>
                  <div>Estimated Delivery: <strong style={{ color: '#18217E' }}>{trackedShipment.estimated_delivery ? new Date(trackedShipment.estimated_delivery).toLocaleDateString() : 'Active'}</strong></div>
                </div>
              </div>
            ) : (
              <div style={{ padding: '30px 10px', textAlign: 'center', color: '#64748B' }}>
                Enter a consignment ID above to review lifecycle status.
              </div>
            )}
          </div>
        </div>
      )}

      {/* CS View 3: Communication Queue (Pending customer notifications, drafted messages awaiting review, approve/edit/send) */}
      {isCS && tab === 'cs_queue' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
                Communication Queue — Pending Notification Approvals
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                Review, edit, or approve drafted customer advisories generated by trigger matrix rules.
              </p>
            </div>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 4, background: '#FEF3C7', color: '#B45309' }}>
              {commQueue.length} Drafts Awaiting Release
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {commQueue.length === 0 ? (
              <div style={{ padding: '30px 10px', textAlign: 'center', color: '#64748B' }}>
                All pending customer communications have been approved and released!
              </div>
            ) : (
              commQueue.map((msg) => (
                <div key={msg.id} style={{ background: '#F8FAFC', padding: '14px 18px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>{msg.id}</span>
                        <strong style={{ fontSize: 13, color: '#0F172A' }}>{msg.recipient}</strong>
                        <span style={{ fontSize: 11, color: '#64748B' }}>• Consignment: {msg.consignment}</span>
                      </div>
                      <span style={{ fontSize: 11, color: '#475569', marginTop: 2, display: 'block' }}>Channel: <strong>{msg.channel}</strong> • Urgency: <strong>{msg.urgency}</strong></span>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        onClick={() => handleApproveMessage(msg.id)}
                        style={{ padding: '6px 14px', borderRadius: 6, background: '#10B981', color: '#FFFFFF', border: 'none', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <Check size={12} />
                        <span>Approve &amp; Send</span>
                      </button>
                    </div>
                  </div>

                  <div style={{ background: '#FFFFFF', padding: '10px 12px', borderRadius: 6, border: '1px solid #E2E8F0', fontSize: 12, color: '#334155', fontStyle: 'italic' }}>
                    "{msg.draft}"
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* CS View 4: Communication History (Sent communications log, delivery confirmations, customer responses) */}
      {isCS && tab === 'cs_history' && (
        <div style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
              Communication History &amp; Delivery Confirmations Log
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
              Historical trail of dispatched customer advisories, gateway delivery receipts, and customer responses.
            </p>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 700 }}>
                <th style={{ padding: '12px 16px' }}>Message ID</th>
                <th style={{ padding: '12px 16px' }}>Timestamp</th>
                <th style={{ padding: '12px 16px' }}>Recipient Account</th>
                <th style={{ padding: '12px 16px' }}>Channel / Type</th>
                <th style={{ padding: '12px 16px' }}>Delivery Confirmation</th>
                <th style={{ padding: '12px 16px' }}>Customer Response</th>
              </tr>
            </thead>
            <tbody>
              {commHistory.map((h) => (
                <tr key={h.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontWeight: 700, color: '#18217E' }}>{h.id}</td>
                  <td style={{ padding: '12px 16px', color: '#64748B' }}>{h.timestamp}</td>
                  <td style={{ padding: '12px 16px', fontWeight: 600, color: '#0F172A' }}>{h.recipient}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: '#EEF2FF', color: '#18217E' }}>{h.channel}</span>
                    <span style={{ fontSize: 11, color: '#64748B', display: 'block', marginTop: 2 }}>{h.type}</span>
                  </td>
                  <td style={{ padding: '12px 16px', color: '#15803D', fontWeight: 600 }}>{h.deliveryConfirmation}</td>
                  <td style={{ padding: '12px 16px', color: '#334155' }}>{h.customerResponse}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* CS View 5: AI Support (AI-generated customer updates, automated delay explanations, tone adjustment) */}
      {isCS && tab === 'cs_ai_assistant' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }}>
          <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16} color="#7C3AED" />
              <span>AI Customer Update Generator &amp; Tone Adjustment</span>
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                  Select Communication Tone:
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {['Formal', 'Empathetic', 'Urgent'].map((t) => (
                    <button
                      key={t}
                      onClick={() => handleGenerateAiMessage(t)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: 6,
                        border: '1px solid #CBD5E1',
                        background: aiGenerator.tone === t ? '#18217E' : '#F8FAFC',
                        color: aiGenerator.tone === t ? '#FFFFFF' : '#334155',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {t} Tone
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  AI-Generated Advisory Message:
                </label>
                <textarea
                  rows={6}
                  value={aiGenerator.generatedOutput}
                  onChange={(e) => setAiGenerator({ ...aiGenerator, generatedOutput: e.target.value })}
                  style={{ width: '100%', padding: 12, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, lineHeight: 1.5 }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  onClick={() => {
                    setCommQueue((prev) => [
                      {
                        id: `MSG-${Math.floor(500 + Math.random() * 500)}`,
                        recipient: 'BioPharma Shipper Account',
                        consignment: aiGenerator.consignment,
                        channel: 'Email & SMS',
                        urgency: 'Normal',
                        draft: aiGenerator.generatedOutput,
                        status: 'Pending Review',
                      },
                      ...prev,
                    ]);
                    showToast('AI-generated update pushed to Communication Queue!', 'success');
                  }}
                  style={{ padding: '8px 16px', borderRadius: 6, background: '#18217E', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Send to Communication Queue
                </button>
              </div>
            </div>
          </div>

          {/* AI Assistant Chat pane */}
          <div style={{ background: '#FFFFFF', padding: 18, borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', height: 440 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, borderBottom: '1px solid #E2E8F0', paddingBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Bot size={16} color="#18217E" />
                <span style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>CS Intelligence Assistant</span>
              </div>
              <span style={{ fontSize: 11, color: '#10B981', fontWeight: 700 }}>● Online</span>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  style={{
                    alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: msg.sender === 'user' ? '#18217E' : '#F1F5F9',
                    color: msg.sender === 'user' ? '#FFFFFF' : '#0F172A',
                    padding: '8px 12px',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                >
                  {msg.text}
                </div>
              ))}
            </div>

            <form onSubmit={handleSendChat} style={{ display: 'flex', gap: 6, marginTop: 10 }}>
              <input
                type="text"
                placeholder="Ask assistant to rephrase, draft SLA notice..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                style={{ flex: 1, height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
              <button type="submit" style={{ padding: '0 12px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', cursor: 'pointer' }}>
                <Send size={13} />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* CUSTOMER (SHIPPER) VIEWS                                 */}
      {/* ======================================================== */}

      {/* Cust View 1: Dashboard (Active deliveries, recent shipments, alert summary) */}
      {!isCS && tab === 'customer_home' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Active Deliveries</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
                {shipments.filter((s) => s.status !== 'DELIVERED').length} Active
              </div>
              <span style={{ fontSize: 11, color: '#059669', fontWeight: 600 }}>100% In-Transit Normal</span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>On-Time Rate</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#059669', marginTop: 4 }}>98.4%</div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Past 30 Days</span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Cold-Chain Safety</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#18217E', marginTop: 4 }}>-20.4°C</div>
              <span style={{ fontSize: 11, color: '#166534' }}>All Reagents Compliant</span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Total Delivered (ePOD)</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#7C3AED', marginTop: 4 }}>{deliveryHistory.length} Shipments</div>
              <span style={{ fontSize: 11, color: '#64748B' }}>Verified Proofs Ready</span>
            </div>
          </div>

          {/* Recent Shipments List */}
          <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
              Recent Account Shipments &amp; Consignments
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {shipments.slice(0, 4).map((s) => (
                <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: '#18217E' }}>{s.order_number || s.external_reference}</span>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{s.tracking_number || 'TRK-PENDING'}</strong>
                    </div>
                    <span style={{ fontSize: 11.5, color: '#64748B', marginTop: 2, display: 'block' }}>
                      {s.origin_city} &rarr; {s.destination_city} • Carrier: {s.carrier_name || 'Bridges'}
                    </span>
                  </div>
                  <StatusBadge status={s.status} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cust View 2: Track Shipment (Real-time map & status, milestone progress, estimated delivery window) */}
      {!isCS && tab === 'customer_track' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 20 }}>
          <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                Tracked Consignment: {trackedShipment?.tracking_number || trackingInput}
              </h3>
              <StatusBadge status={trackedShipment?.status || 'In Transit'} />
            </div>

            {trackedShipment ? (
              <>
                <div style={{ background: '#F8FAFC', padding: 14, borderRadius: 8, marginBottom: 16, border: '1px solid #E2E8F0' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, fontSize: 12 }}>
                    <div>
                      <span style={{ color: '#64748B' }}>Origin Hub:</span>
                      <div style={{ fontWeight: 700, color: '#0F172A' }}>{trackedShipment.origin_city}</div>
                    </div>
                    <div>
                      <span style={{ color: '#64748B' }}>Destination:</span>
                      <div style={{ fontWeight: 700, color: '#0F172A' }}>{trackedShipment.destination_city}</div>
                    </div>
                    <div>
                      <span style={{ color: '#64748B' }}>Delivery Window:</span>
                      <div style={{ fontWeight: 800, color: '#18217E' }}>
                        {trackedShipment.estimated_delivery ? new Date(trackedShipment.estimated_delivery).toLocaleDateString() : 'Active Transit'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Milestone Progress Timeline */}
                <h4 style={{ margin: '0 0 12px 0', fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
                  Milestone Progression Timeline
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, borderLeft: '2px solid #CBD5E1', paddingLeft: 16, marginLeft: 8 }}>
                  {[
                    { title: 'Shipment Created & Dispatched', time: 'Nov 24, 08:30 AM', loc: 'Dallas Logistics Hub', done: true },
                    { title: 'In-Transit Corridor Waypoint Check', time: 'Nov 24, 11:45 AM', loc: 'Waco Interchange (I-35)', done: true },
                    { title: 'Out for Final Delivery', time: 'Nov 24, 01:15 PM', loc: 'Capital Knot Station', done: true },
                    { title: 'Consignee Delivery Handover & ePOD', time: 'Estimated 03:00 PM', loc: 'Hospital Receiving Dock', done: false },
                  ].map((m, idx) => (
                    <div key={idx} style={{ position: 'relative' }}>
                      <div style={{ position: 'absolute', left: -22, top: 2, width: 10, height: 10, borderRadius: '50%', background: m.done ? '#10B981' : '#CBD5E1' }} />
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: m.done ? '#0F172A' : '#94A3B8' }}>{m.title}</div>
                      <div style={{ fontSize: 11, color: '#64748B' }}>{m.loc} • {m.time}</div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div style={{ padding: '30px 10px', textAlign: 'center', color: '#64748B' }}>
                Enter tracking number above to view timeline.
              </div>
            )}
          </div>

          {/* Quick Route Card */}
          <div style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <h4 style={{ margin: '0 0 10px 0', fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
                Corridor Telemetry Status
              </h4>
              <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
                <div>Speed: <strong>62.4 MPH</strong> (Within Limits)</div>
                <div>Internal Reefer Core Temp: <strong style={{ color: '#059669' }}>-20.4°C</strong></div>
                <div>ISO Security Seal: <strong style={{ color: '#166534' }}>#SL-88412 (Intact)</strong></div>
                <div>Carrier Vehicle: <strong>Freightliner BG-12</strong></div>
              </div>
            </div>

            <button
              onClick={() => onNavigate('customer_support')}
              style={{ marginTop: 16, padding: '8px 14px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              Inquire About this Shipment
            </button>
          </div>
        </div>
      )}

      {/* Cust View 3: Notifications & Updates (Shipment status change alerts, delay notices, delivery confirmations) */}
      {!isCS && tab === 'customer_notifications' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
            Notifications &amp; Consignment Updates
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13, color: '#059669' }}>Delivery Handover Confirmed (ePOD #8841)</strong>
                <span style={{ fontSize: 11, color: '#64748B' }}>Today, 01:20 PM</span>
              </div>
              <div style={{ fontSize: 12, color: '#334155', marginTop: 4 }}>
                Consignment BRG-9021 delivered successfully at Austin Medical Depot. Received and signed by Dr. Alvarez.
              </div>
            </div>

            <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13, color: '#2563EB' }}>Corridor Transit Checkpoint Passed</strong>
                <span style={{ fontSize: 11, color: '#64748B' }}>Today, 11:45 AM</span>
              </div>
              <div style={{ fontSize: 12, color: '#334155', marginTop: 4 }}>
                Consignment BRG-2843 verified within I-35 corridor geofence. Temperature telemetry stable at -20.4°C.
              </div>
            </div>

            <div style={{ background: '#F8FAFC', padding: '14px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13, color: '#D97706' }}>Weather Advisory Notification</strong>
                <span style={{ fontSize: 11, color: '#64748B' }}>Yesterday, 04:00 PM</span>
              </div>
              <div style={{ fontSize: 12, color: '#334155', marginTop: 4 }}>
                Corridor icing alert detected along North Pass. Alternate bypass engaged to guarantee on-time window.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cust View 4: Contact Support (Submit support ticket, request callback, live chat) */}
      {!isCS && tab === 'customer_support' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0', maxWidth: 680 }}>
          <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
            Contact Customer Support &amp; Submit Inquiry
          </h3>
          <form onSubmit={handleSubmitTicket} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Inquiry Topic / Subject *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Request early dock appointment window"
                value={supportForm.subject}
                onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Inquiry Category
                </label>
                <select
                  value={supportForm.category}
                  onChange={(e) => setSupportForm({ ...supportForm, category: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                >
                  <option value="Delivery Window Inquiry">Delivery Window Reschedule</option>
                  <option value="Cold-Chain Temperature">Cold-Chain Temperature Query</option>
                  <option value="Proof of Delivery">Proof of Delivery (ePOD) Request</option>
                  <option value="Other">General Account Support</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Target Consignment #
                </label>
                <input
                  type="text"
                  value={supportForm.consignment}
                  onChange={(e) => setSupportForm({ ...supportForm, consignment: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Detailed Inquiry Notes
              </label>
              <textarea
                rows={4}
                placeholder="Provide any specific details or special handling requests..."
                value={supportForm.message}
                onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })}
                style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="submit"
                style={{ padding: '8px 20px', borderRadius: 6, background: '#18217E', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Submit Support Ticket
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cust View 5: My Support Queries (Open tickets, ticket history, resolution status) */}
      {!isCS && tab === 'cust_queries' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
            My Support Queries &amp; Resolution Status
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {tickets.map((t) => (
              <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '14px 18px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 800, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>{t.id}</span>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{t.topic}</strong>
                    <span style={{ fontSize: 11, color: '#64748B' }}>({t.consignment})</span>
                  </div>
                  <div style={{ fontSize: 12, color: '#334155', marginTop: 4 }}>
                    Resolution Status: <strong>{t.resolution}</strong>
                  </div>
                  <span style={{ fontSize: 11, color: '#94A3B8', marginTop: 2, display: 'block' }}>Submitted: {t.date}</span>
                </div>
                <StatusBadge status={t.status} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cust View 6: Delivery History (Past deliveries, proof of delivery / POD, delivery feedback/rating) */}
      {!isCS && tab === 'customer_history' && (
        <div style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
              Past Delivery History &amp; Proof of Delivery (ePOD)
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
              Historical deliveries with cryptographic proof of delivery (POD) records and carrier rating.
            </p>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 700 }}>
                <th style={{ padding: '12px 16px' }}>Consignment ID</th>
                <th style={{ padding: '12px 16px' }}>Date</th>
                <th style={{ padding: '12px 16px' }}>Corridor Route</th>
                <th style={{ padding: '12px 16px' }}>Carrier Partner</th>
                <th style={{ padding: '12px 16px' }}>Proof of Delivery (POD)</th>
                <th style={{ padding: '12px 16px' }}>Your Rating</th>
              </tr>
            </thead>
            <tbody>
              {deliveryHistory.map((d) => (
                <tr key={d.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 700, color: '#18217E' }}>{d.consignment}</td>
                  <td style={{ padding: '12px 16px', color: '#64748B' }}>{d.date}</td>
                  <td style={{ padding: '12px 16px', color: '#0F172A' }}>{d.origin} &rarr; {d.destination}</td>
                  <td style={{ padding: '12px 16px', color: '#334155' }}>{d.carrier}</td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: '#DCFCE7', color: '#166534' }}>
                      {d.podStatus}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ display: 'flex', gap: 2 }}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          size={14}
                          onClick={() => handleRateDelivery(d.id, star)}
                          style={{
                            cursor: 'pointer',
                            fill: star <= d.rating ? '#F59E0B' : 'transparent',
                            color: star <= d.rating ? '#F59E0B' : '#CBD5E1',
                          }}
                        />
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Cust View 7: AI Self-Service Assistant (Chatbot for tracking inquiries, delivery reschedule, FAQ) */}
      {!isCS && tab === 'cust_ai_assistant' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', height: 480 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, borderBottom: '1px solid #E2E8F0', paddingBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bot size={18} color="#18217E" />
              <span style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>24/7 AI Self-Service Assistant</span>
            </div>
            <span style={{ fontSize: 11, color: '#10B981', fontWeight: 700 }}>● Online &amp; Ready</span>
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
              placeholder="Ask about ETA, live temperature, proof of delivery or reschedule..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              style={{ flex: 1, height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
            />
            <button
              type="submit"
              style={{ padding: '0 16px', borderRadius: 6, background: '#18217E', color: '#FFF', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
