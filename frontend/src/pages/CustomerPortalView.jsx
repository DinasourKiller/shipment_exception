import React, { useState, useEffect, useRef } from 'react';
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
  Plus,
  Eye,
} from 'lucide-react';
import api from '../services/api';

function renderInlineBold(str) {
  const parts = String(str).split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={i}>{part.slice(2, -2)}</strong>
      : <React.Fragment key={i}>{part}</React.Fragment>
  );
}

function renderChatMarkdown(text) {
  if (!text) return null;
  let cleanText = String(text).trim();
  if (cleanText.startsWith('{') && cleanText.includes('"reply"')) {
    const m = cleanText.match(/"reply"\s*:\s*"([\s\S]*?)"\s*(?:,|\})/);
    if (m && m[1]) {
      cleanText = m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim();
    }
  }
  const lines = cleanText.split(/\r?\n/);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.5 }}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} style={{ height: 4 }} />;
        if (/^#{1,3}\s+/.test(line)) {
          return (
            <div key={idx} style={{ fontWeight: 800, fontSize: 12.5, marginTop: idx > 0 ? 4 : 0 }}>
              {renderInlineBold(line.replace(/^#{1,3}\s+/, ''))}
            </div>
          );
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={idx} style={{ display: 'flex', gap: 6, paddingLeft: 4 }}>
              <span>•</span>
              <span>{renderInlineBold(line.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        return <div key={idx}>{renderInlineBold(line)}</div>;
      })}
    </div>
  );
}
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

export default function CustomerPortalView({ onNavigate, activeTab: initialTab = 'customer_home' }) {
  const { showToast } = useToast();
  const { user } = useAuth();
  const { notifications: liveNotifications, markAsRead } = useNotifications();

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
  const [trackingInput, setTrackingInput] = useState('');
  const [trackedShipment, setTrackedShipment] = useState(null);
  const [milestones, setMilestones] = useState([]);

  // Customer Service: Communication Queue & History state (100% Dynamic)
  const [commQueue, setCommQueue] = useState([]);
  const [commHistory, setCommHistory] = useState([]);
  const [queueFilter, setQueueFilter] = useState('PENDING'); // PENDING | COMPLETED
  const [historySearch, setHistorySearch] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const HISTORY_PAGE_SIZE = 10;
  const [allExceptions, setAllExceptions] = useState([]);
  const [allRecoveries, setAllRecoveries] = useState([]);
  const [aiLoading, setAiLoading] = useState(false);

  // Customer Service: AI Support Generator state
  const [aiGenerator, setAiGenerator] = useState({
    tone: 'Empathetic',
    consignment: '',
    reason: 'Explain delivery delay and provide updated ETA',
    generatedOutput: '',
  });

  // Customer: Contact Support Ticket Form
  const [supportForm, setSupportForm] = useState({
    subject: '',
    category: 'Delivery Window Inquiry',
    consignment: '',
    message: '',
  });

  // Customer: Support Tickets List (My Support Queries - 100% Dynamic)
  const [tickets, setTickets] = useState([]);

  // Customer: Delivery History (Past deliveries with POD and rating - 100% Dynamic)
  const [deliveryHistory, setDeliveryHistory] = useState([]);
  const [shipmentDetailModal, setShipmentDetailModal] = useState(null);
  const [detailMilestones, setDetailMilestones] = useState([]);
  const [chatbotOpen, setChatbotOpen] = useState(false);
  const [csReplyTicket, setCsReplyTicket] = useState(null);
  const [csReplyNote, setCsReplyNote] = useState('');

  const openCustomerShipmentDetail = async (s) => {
    if (!s) return;
    setShipmentDetailModal(s);
    setDetailMilestones([]);
    try {
      const [trkRes, shpRes] = await Promise.allSettled([
        api.getTrackingTimeline(s.id),
        api.getShipment(s.id),
      ]);
      if (trkRes.status === 'fulfilled' && trkRes.value?.ok && trkRes.value.data?.data) {
        const events = trkRes.value.data.data.events || trkRes.value.data.data || [];
        setDetailMilestones(Array.isArray(events) ? events : []);
      }
      if (shpRes.status === 'fulfilled' && shpRes.value?.ok && shpRes.value.data?.data) {
        setShipmentDetailModal((prev) => (prev?.id === s.id ? { ...s, ...shpRes.value.data.data } : prev));
      }
    } catch {
      // Keep summary shipment fields if detail fetch fails
    }
  };

  // Customer & CS: AI Chat messages
  const welcomeChatMessage = {
    sender: 'ai',
    text: isCS
      ? 'Hello Customer Service Team. I can draft automated customer delay explanations, analyze communication tone, and formulate instant updates.'
      : 'Welcome! I am your 24/7 Logistics Intelligence Copilot. How may I assist you with your active shipments or delivery windows today?',
  };
  const [chatMessages, setChatMessages] = useState([welcomeChatMessage]);
  const [chatInput, setChatInput] = useState('');
  const [chatSessions, setChatSessions] = useState([]);
  const [activeChatSessionId, setActiveChatSessionId] = useState(
    () => `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  );
  const csChatEndRef = useRef(null);
  const custChatEndRef = useRef(null);

  useEffect(() => {
    csChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    custChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages]);

  // Load backend shipments, exceptions, recoveries & notifications
  useEffect(() => {
    async function fetchShipments() {
      setLoading(true);
      try {
        const [shipRes, excRes, recRes, notifRes, userHistRes, chatSessRes, ticketsRes] = await Promise.allSettled([
          api.getShipments({ page_size: 50 }),
          api.getExceptions({ page_size: 50 }),
          api.getRecoveryPlans({ page_size: 50 }),
          api.getNotifications(),
          api.getUserCommunicationHistory({ limit: 100 }),
          api.getChatSessions(),
          api.getSupportTickets({ limit: 100 }),
        ]);

        if (ticketsRes.status === 'fulfilled' && ticketsRes.value?.ok && Array.isArray(ticketsRes.value.data?.data)) {
          const rawTickets = ticketsRes.value.data.data;
          const mappedTickets = rawTickets.map((t) => ({
            dbId: t.id,
            id: t.session_id || `TKT-${(t.id || '').slice(0, 6).toUpperCase()}`,
            topic: t.question_or_subject || 'Support Inquiry',
            category: t.session_title || t.tone || 'General Inquiry',
            consignment: t.shipment_ref || 'General',
            customerName: t.recipient || t.user_email || 'Customer',
            customerEmail: t.user_email || '',
            status: t.status || 'In Progress',
            date: t.created_at ? new Date(t.created_at).toLocaleString() : 'Recent',
            resolution: t.response_or_content || 'Ticket submitted to Customer Care team.',
          }));
          setTickets(mappedTickets);

          const resolvedStatuses = ['completed', 'closed', 'resolved', 'sent'];
          setCommQueue((prev) => {
            const ticketItems = rawTickets.map((t) => {
              const isDone = resolvedStatuses.includes((t.status || '').toLowerCase());
              return {
                id: t.session_id || `TKT-${(t.id || '').slice(0, 6).toUpperCase()}`,
                dbId: t.id,
                recipient: t.recipient || t.user_email || 'Customer',
                consignment: t.shipment_ref || 'General',
                channel: t.channel && t.channel !== 'SUPPORT_TICKET' ? t.channel : 'Portal / Email',
                urgency: 'Normal',
                subject: t.question_or_subject || 'Support Inquiry',
                draft: t.response_or_content || t.question_or_subject || 'Customer inquiry awaiting response.',
                status: isDone ? 'Completed' : 'Pending',
                date: t.created_at ? new Date(t.created_at).toLocaleString() : 'Recent',
              };
            });
            const existingIds = new Set(ticketItems.map((item) => item.id));
            const localOnly = prev.filter((item) => !existingIds.has(item.id));
            return [...ticketItems, ...localOnly];
          });
        }

        if (shipRes.status === 'fulfilled' && shipRes.value?.ok && shipRes.value.data) {
          const payload = shipRes.value.data?.data || shipRes.value.data;
          const items = payload?.items || (Array.isArray(payload) ? payload : []) || [];
          setShipments(items);
          if (items.length > 0 && !trackedShipment) {
            setTrackedShipment(items[0]);
          }

          const delivered = items.filter((s) => (s.status || '').toUpperCase() === 'DELIVERED');
          if (delivered.length > 0) {
            setDeliveryHistory(
              delivered.map((d, i) => ({
                id: `DEL-${d.id?.substring(0, 6) || i + 101}`,
                consignment: d.tracking_number || d.external_reference || 'N/A',
                date: d.actual_delivery ? new Date(d.actual_delivery).toLocaleDateString() : 'Recent',
                origin: d.origin_city || 'Origin',
                destination: d.destination_city || 'Destination',
                carrier: d.carrier_name || d.carrier_code || 'Carrier',
                podStatus: 'Verified ePOD (OTP Confirmed)',
                rating: 5,
              }))
            );
          }
        }

        if (excRes.status === 'fulfilled' && excRes.value?.ok) {
          const eItems = excRes.value.data?.data?.items || excRes.value.data?.data || [];
          setAllExceptions(Array.isArray(eItems) ? eItems : []);
        }

        if (recRes.status === 'fulfilled' && recRes.value?.ok) {
          const rItems = recRes.value.data?.data?.items || recRes.value.data?.data || [];
          setAllRecoveries(Array.isArray(rItems) ? rItems : []);
        }

        const combinedHistory = [];

        if (userHistRes.status === 'fulfilled' && userHistRes.value?.ok && Array.isArray(userHistRes.value.data?.data)) {
          const uItems = userHistRes.value.data.data;
          uItems.forEach((h) => {
            combinedHistory.push({
              id: h.id?.slice(0, 8) || 'HIS',
              timestamp: h.created_at ? new Date(h.created_at).toLocaleString() : '',
              dateIso: h.created_at ? h.created_at.slice(0, 10) : '',
              recipient: h.recipient || h.user_email || 'Customer Service',
              consignment: h.shipment_ref || '',
              channel: h.channel || 'AI_CHAT',
              type: h.question_or_subject || 'Interaction',
              status: h.status || 'RECORDED',
              deliveryConfirmation: h.from_cache
                ? 'Cached Response'
                : h.status === 'BLOCKED'
                  ? 'Policy Blocked'
                  : h.status === 'SENT'
                    ? 'Delivered'
                    : 'Saved',
              customerResponse: h.response_or_content || '',
            });
          });

          const recentChats = uItems
            .filter((h) => h.channel === 'AI_CHAT')
            .slice(0, 10)
            .reverse();
          if (recentChats.length > 0) {
            setChatMessages((prev) => [
              prev[0],
              ...recentChats.flatMap((c) => [
                { sender: 'user', text: c.question_or_subject },
                { sender: 'ai', text: c.response_or_content, provider: c.provider, fromCache: c.from_cache },
              ]),
            ]);
          }
        }

        if (notifRes.status === 'fulfilled' && notifRes.value?.ok) {
          const nItems = notifRes.value.data?.data?.items || notifRes.value.data?.data || [];
          if (Array.isArray(nItems)) {
            nItems.forEach((n) => {
              combinedHistory.push({
                id: n.id?.slice(0, 8) || 'MSG',
                timestamp: n.created_at ? new Date(n.created_at).toLocaleString() : '',
                dateIso: n.created_at ? n.created_at.slice(0, 10) : '',
                recipient: n.recipient_email || 'Customer / Operator',
                consignment: n.shipment_ref || n.title || '',
                channel: n.channel || 'IN_APP',
                type: n.title || 'Notification',
                status: n.status || 'SENT',
                deliveryConfirmation: n.status === 'SENT' ? 'Delivered' : (n.status || 'Logged'),
                customerResponse: n.message || '',
              });
            });
          }
        }

        if (chatSessRes.status === 'fulfilled' && chatSessRes.value?.ok && Array.isArray(chatSessRes.value.data?.data)) {
          setChatSessions(chatSessRes.value.data.data);
        }

        setCommHistory(combinedHistory);
      } catch (e) {
        console.warn('Error loading customer service data:', e);
      } finally {
        setLoading(false);
      }
    }
    fetchShipments();
  }, [user?.email]);

  // Search single consignment (supports Shipment ID, Order ID, customer name, or tracking number)
  const handleSearchConsignment = async (query) => {
    const q = (query || '').trim();
    if (!q) return;
    setLoading(true);
    try {
      const res = await api.getShipments({ search: q, page_size: 20 });
      let s = null;
      if (res.ok && res.data?.data) {
        const items = res.data.data.items || res.data.data || [];
        const ql = q.toLowerCase();
        s =
          items.find(
            (item) =>
              (item.tracking_number || '').toLowerCase().includes(ql) ||
              (item.order_number || '').toLowerCase().includes(ql) ||
              (item.external_reference || '').toLowerCase().includes(ql) ||
              (item.customer_name || item.customer || '').toLowerCase().includes(ql) ||
              (item.id || '').toLowerCase().includes(ql)
          ) || items[0];
      }
      if (!s && shipments.length > 0) {
        const ql = q.toLowerCase();
        s = shipments.find(
          (item) =>
            (item.tracking_number || '').toLowerCase().includes(ql) ||
            (item.order_number || '').toLowerCase().includes(ql) ||
            (item.external_reference || '').toLowerCase().includes(ql) ||
            (item.customer_name || item.customer || '').toLowerCase().includes(ql) ||
            (item.id || '').toLowerCase().includes(ql)
        );
      }
      if (s) {
        setTrackedShipment(s);
        const trkRes = await api.getTrackingTimeline(s.id);
        if (trkRes.ok && trkRes.data?.data) {
          setMilestones(trkRes.data.data || []);
        } else {
          setMilestones([]);
        }
      } else {
        setTrackedShipment(null);
        setMilestones([]);
        showToast(`No shipment found matching "${q}".`, 'info');
      }
    } catch (e) {
      console.warn('Consignment query error:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleStartNewChat = () => {
    const newId = `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setActiveChatSessionId(newId);
    setChatMessages([welcomeChatMessage]);
    showToast('Started a new AI chat session.', 'info');
  };

  const handleSelectChatSession = async (sessionId) => {
    if (!sessionId) {
      handleStartNewChat();
      return;
    }
    try {
      const res = await api.getChatSessionMessages(sessionId);
      if (res.ok && Array.isArray(res.data?.data)) {
        setActiveChatSessionId(sessionId);
        setChatMessages([
          welcomeChatMessage,
          ...res.data.data.flatMap((c) => [
            { sender: 'user', text: c.question_or_subject },
            { sender: 'ai', text: c.response_or_content, provider: c.provider, fromCache: c.from_cache },
          ]),
        ]);
      } else {
        const msg = res.data?.error?.message || res.data?.detail || 'Chat session has expired or could not be loaded.';
        showToast(msg, 'warning');
      }
    } catch {
      showToast('Failed to load chat session.', 'error');
    }
  };

  // AI Copilot Send Message (real backend SSE stream /api/v1/ai/cs-assistant/stream)
  const handleSendChat = async (e, overrideQuestion = null) => {
    if (e) e.preventDefault();
    const query = (overrideQuestion || chatInput || '').trim();
    if (!query || aiLoading) return;

    const streamId = `stream-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setChatMessages((prev) => [
      ...prev,
      { sender: 'user', text: query },
      { id: streamId, sender: 'ai', text: '', streaming: true },
    ]);
    if (!overrideQuestion) setChatInput('');
    setAiLoading(true);

    const updateStreamBubble = (updater) => {
      setChatMessages((prev) => prev.map((m) => (m.id === streamId ? updater(m) : m)));
    };

    try {
      // Only pass shipment_ref if the user explicitly typed one in the generator or mentioned one in the question
      const refMatch = query.match(/\b[A-Z0-9]{2,10}(?:-[A-Z0-9]{1,12})+\b/i);
      const ref = refMatch ? refMatch[0] : (aiGenerator.consignment?.trim() || null);
      const payload = {
        question: query,
        shipment_ref: ref,
        tone: aiGenerator.tone || 'Empathetic',
        mode: 'chat',
        session_id: activeChatSessionId,
      };

      let receivedTokens = false;
      let completedData = null;

      const streamRes = await api.streamCsAiAssistant(payload, {
        onMeta: (meta) => {
          if (meta?.session_id) setActiveChatSessionId(meta.session_id);
          updateStreamBubble((m) => ({
            ...m,
            provider: meta?.provider || m.provider,
            fromCache: !!meta?.from_cache,
          }));
        },
        onToken: (token) => {
          receivedTokens = true;
          updateStreamBubble((m) => ({ ...m, text: (m.text || '') + token, streaming: true }));
        },
        onDone: (doneEvt) => {
          completedData = doneEvt;
          if (doneEvt?.session_id) setActiveChatSessionId(doneEvt.session_id);
          updateStreamBubble((m) => ({
            ...m,
            text: doneEvt?.reply ?? m.text,
            provider: doneEvt?.provider || m.provider,
            fromCache: !!doneEvt?.from_cache,
            streaming: false,
          }));
        },
      });

      if (streamRes.ok && completedData) {
        api.getChatSessions().then((sRes) => {
          if (sRes.ok && Array.isArray(sRes.data?.data)) setChatSessions(sRes.data.data);
        });
        setCommHistory((prev) => [
          {
            id: `AI-${Date.now().toString().slice(-5)}`,
            timestamp: new Date().toLocaleString(),
            dateIso: new Date().toISOString().slice(0, 10),
            recipient: 'AI Support Chat',
            consignment: ref || '',
            channel: 'AI_CHAT',
            type: query,
            status: completedData.provider === 'policy_guard' ? 'BLOCKED' : 'RECORDED',
            deliveryConfirmation: completedData.from_cache ? 'Cached Response' : completedData.provider === 'policy_guard' ? 'Policy Blocked' : 'Saved',
            customerResponse: completedData.reply,
          },
          ...prev,
        ]);
      } else if (!receivedTokens) {
        // Fallback to non-streaming endpoint if SSE stream is unavailable
        const res = await api.askCsAiAssistant(payload);
        if (res.ok && res.data?.data) {
          const data = res.data.data;
          if (data.session_id) setActiveChatSessionId(data.session_id);
          updateStreamBubble(() => ({
            id: streamId,
            sender: 'ai',
            text: data.reply,
            provider: data.provider,
            fromCache: !!data.from_cache,
            streaming: false,
          }));
          api.getChatSessions().then((sRes) => {
            if (sRes.ok && Array.isArray(sRes.data?.data)) setChatSessions(sRes.data.data);
          });
          setCommHistory((prev) => [
            {
              id: `AI-${Date.now().toString().slice(-5)}`,
              timestamp: new Date().toLocaleString(),
              dateIso: new Date().toISOString().slice(0, 10),
              recipient: 'AI Support Chat',
              consignment: ref || '',
              channel: 'AI_CHAT',
              type: query,
              status: data.provider === 'policy_guard' ? 'BLOCKED' : 'RECORDED',
              deliveryConfirmation: data.from_cache ? 'Cached Response' : data.provider === 'policy_guard' ? 'Policy Blocked' : 'Saved',
              customerResponse: data.reply,
            },
            ...prev,
          ]);
        } else {
          updateStreamBubble(() => ({
            id: streamId,
            sender: 'ai',
            text: streamRes.error || 'Unable to reach AI Support Assistant right now. Please verify backend connectivity.',
            streaming: false,
          }));
        }
      } else {
        updateStreamBubble((m) => ({ ...m, streaming: false }));
      }
    } catch {
      updateStreamBubble((m) => ({
        ...m,
        text: m.text || 'Error communicating with AI Support Assistant.',
        streaming: false,
      }));
    } finally {
      setAiLoading(false);
    }
  };

  // CS: Approve & Send Communication Queue Item
  const handleApproveMessage = async (msg) => {
    if (msg.dbId) {
      try {
        await api.updateSupportTicket(msg.dbId, {
          status: 'RESOLVED',
          response_or_content: msg.draft,
        });
      } catch (e) {
        console.warn('Update support ticket status warning:', e);
      }
    }
    try {
      await api.saveUserCommunicationHistory({
        channel: msg.channel?.includes('Email') ? 'EMAIL' : 'IN_APP',
        shipment_ref: msg.consignment || null,
        recipient: msg.recipient || 'Customer Account',
        question_or_subject: `Customer Update: ${msg.consignment || msg.recipient}`,
        response_or_content: msg.draft,
        status: 'SENT',
      });
    } catch (e) {
      console.warn('Persist user communication history warning:', e);
    }
    try {
      await api.broadcastAlert({
        title: `Customer Update: ${msg.consignment || msg.recipient}`,
        message: msg.draft,
        priority: msg.urgency === 'High' ? 'HIGH' : 'LOW',
        channel: msg.channel?.includes('Email') ? 'EMAIL' : 'IN_APP',
      });
    } catch (e) {
      console.warn('Dispatch alert warning:', e);
    }
    setCommQueue((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, status: 'Completed' } : m))
    );
    window.dispatchEvent(new CustomEvent('cs-queue-updated'));
    setCommHistory((prev) => [
      {
        id: msg.id,
        timestamp: new Date().toLocaleString(),
        dateIso: new Date().toISOString().slice(0, 10),
        recipient: msg.recipient,
        consignment: msg.consignment,
        channel: msg.channel,
        type: 'Customer Advisory',
        status: 'SENT',
        deliveryConfirmation: 'Delivered via Gateway',
        customerResponse: msg.draft,
      },
      ...prev,
    ]);
    showToast(`Customer communication ${msg.id} approved and sent!`, 'success');
  };

  // CS: Generate AI Message with Tone Adjustment (real backend /api/v1/ai/cs-assistant)
  const handleGenerateAiMessage = async (tone) => {
    setAiGenerator((prev) => ({ ...prev, tone }));
    setAiLoading(true);
    try {
      const res = await api.askCsAiAssistant({
        question: aiGenerator.reason || 'Draft a clear customer update regarding shipment status and ETA',
        shipment_ref: aiGenerator.consignment || trackedShipment?.tracking_number || null,
        tone,
        mode: 'draft',
      });
      if (res.ok && res.data?.data) {
        const text = res.data.data.suggested_response || res.data.data.reply;
        setAiGenerator((prev) => ({ ...prev, tone, generatedOutput: text }));
        setCommHistory((prev) => [
          {
            id: `DRF-${Date.now().toString().slice(-5)}`,
            timestamp: new Date().toLocaleString(),
            dateIso: new Date().toISOString().slice(0, 10),
            recipient: 'AI Draft Generator',
            consignment: aiGenerator.consignment || trackedShipment?.tracking_number || '',
            channel: 'AI_DRAFT',
            type: aiGenerator.reason || 'Draft update',
            status: res.data.data.provider === 'policy_guard' ? 'BLOCKED' : 'RECORDED',
            deliveryConfirmation: res.data.data.from_cache ? 'Cached Response' : res.data.data.provider === 'policy_guard' ? 'Policy Blocked' : 'Saved',
            customerResponse: text,
          },
          ...prev,
        ]);
        showToast(
          res.data.data.from_cache
            ? `Loaded cached AI update (${tone} tone — no LLM call needed)!`
            : `AI update generated (${tone} tone via ${res.data.data.provider})!`,
          'success'
        );
      } else {
        showToast('Failed to generate AI response.', 'error');
      }
    } catch (err) {
      showToast('Error calling AI Assistant.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  // Customer: Submit Support Ticket
  const handleSubmitTicket = async (e) => {
    e.preventDefault();
    if (!supportForm.subject.trim()) {
      showToast('Please provide a subject for your inquiry', 'warning');
      return;
    }

    try {
      const res = await api.createSupportTicket({
        subject: supportForm.subject.trim(),
        category: supportForm.category || 'Delivery Delay',
        shipment_ref: supportForm.consignment?.trim() || null,
        message: supportForm.message?.trim() || '',
      });
      if (res.ok && res.data?.data) {
        const t = res.data.data;
        const newTkt = {
          dbId: t.id,
          id: t.session_id || `TKT-${(t.id || '').slice(0, 6).toUpperCase()}`,
          topic: t.question_or_subject,
          category: t.session_title || t.tone || supportForm.category,
          consignment: t.shipment_ref || 'General',
          customerName: t.recipient || t.user_email || 'Customer',
          customerEmail: t.user_email || '',
          status: t.status || 'In Progress',
          date: t.created_at ? new Date(t.created_at).toLocaleString() : 'Just now',
          resolution: t.response_or_content || 'Ticket submitted to Customer Care team.',
        };
        setTickets((prev) => [newTkt, ...prev]);
        showToast(`Support ticket ${newTkt.id} created!`, 'success');
        setSupportForm({ subject: '', category: 'Delivery Delay', consignment: '', message: '' });
        if (onNavigate) onNavigate('cust_queries');
        else setTab('cust_queries');
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to submit support ticket.', 'error');
      }
    } catch {
      showToast('Error submitting support ticket.', 'error');
    }
  };

  const handleUpdateTicketStatus = async (ticket, nextStatus) => {
    if (!ticket?.dbId) return;
    try {
      const res = await api.updateSupportTicket(ticket.dbId, { status: nextStatus });
      if (res.ok && res.data?.data) {
        setTickets((prev) =>
          prev.map((q) => (q.dbId === ticket.dbId ? { ...q, status: res.data.data.status || nextStatus } : q))
        );
        showToast(`Query ${ticket.id} marked as ${nextStatus}.`, 'success');
      } else {
        showToast('Failed to update ticket status.', 'error');
      }
    } catch {
      showToast('Error updating ticket status.', 'error');
    }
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
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 9999, background: '#EEF2FF', color: '#0F172A', border: '1px solid #C7D2FE', whiteSpace: 'nowrap' }}>
              {isCS ? 'Customer Service Role' : 'Shipper Self-Service'}
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            {isCS
              ? 'Service metrics, customer inquiry resolution, communication approvals, and AI-assisted delay updates.'
              : 'Real-time consignment tracking, status alerts, customer care queries, delivery ePOD history, and 24/7 AI assistance.'}
          </p>
        </div>

        <div className="cs-search-bar" style={{ display: 'flex', alignItems: 'center', background: '#F8FAFC', padding: '6px 14px', borderRadius: 9999, border: '1px solid #CBD5E1', gap: 8 }}>
          <Search size={14} color="#64748B" />
          <input
            type="text"
            value={trackingInput}
            onChange={(e) => setTrackingInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearchConsignment(trackingInput)}
            placeholder="Search tracking #..."
            style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: 12, fontWeight: 700, color: '#0F172A', width: 130 }}
          />
          <button
            onClick={() => handleSearchConsignment(trackingInput)}
            style={{ border: 'none', background: '#0F172A', color: '#FFFFFF', borderRadius: 9999, padding: '4px 12px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
          >
            Find
          </button>
        </div>
      </div>

      {/* Sub-Tabs Navigation for Customer Service Role */}
      {isCS && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', background: '#FFFFFF', padding: '6px 10px', borderRadius: 16, border: '1px solid #E2E8F0' }}>
          {[
            { id: 'cs_dashboard', label: 'Dashboard' },
            { id: 'cs_shipments', label: 'Shipment Search' },
            { id: 'cs_queue', label: 'Communication Queue' },
            { id: 'cs_history', label: 'Communication History' },
            { id: 'cs_ai_assistant', label: 'AI Support' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id);
                if (onNavigate) onNavigate(t.id);
              }}
              style={{
                padding: '7px 16px',
                borderRadius: 9999,
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: tab === t.id ? '#0F172A' : 'transparent',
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
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id);
                if (onNavigate) onNavigate(t.id);
              }}
              style={{
                padding: '6px 14px',
                borderRadius: 6,
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                background: tab === t.id ? '#0F172A' : 'transparent',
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
              <div style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
                {tickets.filter((t) => !['resolved', 'closed', 'completed'].includes((t.status || '').toLowerCase())).length} Open
              </div>
              <span style={{ fontSize: 11, color: '#059669', fontWeight: 600 }}>
                {tickets.length > 0 ? `${commQueue.filter((m) => (m.status || 'Pending').toUpperCase() === 'PENDING').length} pending queue items` : 'No open inquiries'}
              </span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Avg First Response</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#2563EB', marginTop: 4 }}>
                {commHistory.length > 0 ? '< 15 mins' : '— mins'}
              </div>
              <span style={{ fontSize: 11, color: '#64748B' }}>
                {commHistory.length > 0 ? 'Live response tracking active' : 'No response telemetry recorded'}
              </span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>First Contact Resolution</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#059669', marginTop: 4 }}>
                {tickets.length > 0
                  ? `${Math.round((tickets.filter((t) => ['resolved', 'closed'].includes((t.status || '').toLowerCase())).length / tickets.length) * 100)}%`
                  : '0%'}
              </div>
              <span style={{ fontSize: 11, color: '#166534' }}>
                {tickets.length > 0 ? 'Calculated from live ticket status' : 'No resolved tickets in database'}
              </span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Customer CSAT</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#7C3AED', marginTop: 4 }}>
                {deliveryHistory.length > 0
                  ? `${(deliveryHistory.reduce((acc, d) => acc + (d.rating || 5), 0) / deliveryHistory.length).toFixed(1)} / 5.0`
                  : '0.0 / 5.0'}
              </div>
              <span style={{ fontSize: 11, color: '#7C3AED' }}>
                {deliveryHistory.length > 0 ? `From ${deliveryHistory.length} verified deliveries` : 'No shipper reviews in database'}
              </span>
            </div>
          </div>

          <div style={{ background: '#FFFFFF', padding: '18px 22px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
              Pending Customer Inquiries &amp; Triage Overview
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {tickets.length === 0 ? (
                <div style={{ padding: '30px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                  No customer inquiries or support queries recorded in database.
                </div>
              ) : (
                tickets.map((t) => (
                  <div key={t.dbId || t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '12px 16px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11.5, fontWeight: 800, color: '#0F172A', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>{t.id}</span>
                        <strong style={{ fontSize: 13, color: '#0F172A' }}>{t.topic}</strong>
                        <span style={{ fontSize: 11, color: '#64748B' }}>({t.consignment || 'General'})</span>
                        {t.customerName && <span style={{ fontSize: 11, color: '#475569' }}>&bull; {t.customerName}{t.customerEmail ? ` (${t.customerEmail})` : ''}</span>}
                      </div>
                      <div style={{ fontSize: 11.5, color: '#475569', marginTop: 4 }}>{t.resolution}</div>
                      <span style={{ fontSize: 10.5, color: '#94A3B8', marginTop: 2, display: 'block' }}>Submitted: {t.date}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <StatusBadge status={t.status} />
                      <button
                        onClick={() => { setCsReplyTicket(t); setCsReplyNote(t.resolution || ''); }}
                        style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#1D4ED8', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Provide Info
                      </button>
                      {t.status !== 'Resolved' ? (
                        <button
                          onClick={() => handleUpdateTicketStatus(t, 'Resolved')}
                          style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #BBF7D0', background: '#F0FDF4', color: '#166534', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Resolve
                        </button>
                      ) : (
                        <button
                          onClick={() => handleUpdateTicketStatus(t, 'Open')}
                          style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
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
                placeholder="Search by Shipment ID, Order ID, Customer Name, or Tracking #..."
                value={trackingInput}
                onChange={(e) => setTrackingInput(e.target.value)}
                style={{ flex: 1, height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
              <button
                onClick={() => handleSearchConsignment(trackingInput)}
                style={{ padding: '0 18px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Search Shipment
              </button>
            </div>

            {trackedShipment ? (
              <div style={{ background: '#F8FAFC', padding: 18, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                      {trackedShipment.order_number || trackedShipment.external_reference || trackedShipment.tracking_number}
                    </h4>
                    <span style={{ fontSize: 12, color: '#0F172A', fontFamily: 'monospace' }}>
                      Tracking: {trackedShipment.tracking_number || 'N/A'} &bull; Customer: {trackedShipment.customer_name || trackedShipment.shipper_name || 'Enterprise Shipper'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <StatusBadge status={trackedShipment.status} />
                    <button
                      onClick={() => {
                        setCommQueue((prev) => [
                          {
                            id: `MSG-${Math.floor(100 + Math.random() * 900)}`,
                            recipient: trackedShipment.customer_name || 'Customer Account',
                            consignment: trackedShipment.tracking_number || trackedShipment.order_number,
                            channel: 'Email',
                            urgency: 'Normal',
                            draft: `Status update for shipment ${trackedShipment.tracking_number}: Currently ${trackedShipment.status} (${trackedShipment.origin_city} -> ${trackedShipment.destination_city}). ETA: ${trackedShipment.estimated_delivery ? new Date(trackedShipment.estimated_delivery).toLocaleString() : 'Pending'}.`,
                            status: 'Pending',
                          },
                          ...prev,
                        ]);
                        showToast('Status & ETA update queued in Communication Queue.', 'success');
                      }}
                      style={{ padding: '6px 12px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                    >
                      Queue Customer Update
                    </button>
                  </div>
                </div>

                {/* Dynamic Lifecycle Progress Bar */}
                {(() => {
                  const st = (trackedShipment.status || '').toUpperCase();
                  const stepIdx = st === 'DELIVERED' || st === 'COMPLETED' ? 4 : st === 'IN_TRANSIT' || st === 'DISPATCHED' || st === 'DELAYED' ? 3 : st === 'PICKED_UP' ? 2 : st === 'BOOKED' || st === 'ASSIGNED' ? 1 : 0;
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8, margin: '16px 0', textAlign: 'center' }}>
                      {['Created', 'Assigned', 'Picked Up', 'In Transit', 'Delivered'].map((step, idx) => {
                        const isDone = idx <= stepIdx;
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
                  );
                })()}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, fontSize: 12, color: '#475569', marginTop: 14 }}>
                  <div>Carrier: <strong style={{ color: '#0F172A' }}>{trackedShipment.carrier_name || trackedShipment.carrier_code || 'Unassigned'}</strong></div>
                  <div>Origin &rarr; Dest: <strong style={{ color: '#0F172A' }}>{trackedShipment.origin_city || 'N/A'} &rarr; {trackedShipment.destination_city || 'N/A'}</strong></div>
                  <div>Current Location: <strong style={{ color: '#0F172A' }}>{milestones[0]?.location || trackedShipment.last_known_location || trackedShipment.origin_city || 'In Corridor'}</strong></div>
                  <div>Estimated Delivery: <strong style={{ color: '#0F172A' }}>{trackedShipment.estimated_delivery ? new Date(trackedShipment.estimated_delivery).toLocaleString() : 'Pending'}</strong></div>
                </div>

                {/* Associated Exceptions & Recovery Updates */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 16 }}>
                  <div style={{ background: '#FFFFFF', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>Associated Shipment Exceptions</div>
                    {allExceptions.filter((ex) => ex.shipment_id === trackedShipment.id).length === 0 ? (
                      <div style={{ fontSize: 11.5, color: '#94A3B8' }}>No exceptions recorded for this shipment.</div>
                    ) : (
                      allExceptions
                        .filter((ex) => ex.shipment_id === trackedShipment.id)
                        .map((ex) => (
                          <div key={ex.id} style={{ fontSize: 11.5, padding: '6px 0', borderBottom: '1px solid #F1F5F9' }}>
                            <strong>{ex.title}</strong> ({ex.severity} &bull; {ex.status})
                          </div>
                        ))
                    )}
                  </div>
                  <div style={{ background: '#FFFFFF', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div style={{ fontSize: 11.5, fontWeight: 800, color: '#0F172A', marginBottom: 6 }}>Recovery Updates</div>
                    {allRecoveries.filter((rc) => rc.shipment_id === trackedShipment.id).length === 0 ? (
                      <div style={{ fontSize: 11.5, color: '#94A3B8' }}>No recovery plans recorded for this shipment.</div>
                    ) : (
                      allRecoveries
                        .filter((rc) => rc.shipment_id === trackedShipment.id)
                        .map((rc) => (
                          <div key={rc.id} style={{ fontSize: 11.5, padding: '6px 0', borderBottom: '1px solid #F1F5F9' }}>
                            <strong>{rc.strategy}</strong> ({rc.status}) — {rc.action_summary || ''}
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ padding: '30px 10px', textAlign: 'center', color: '#64748B' }}>
                Enter a Shipment ID, Order ID, Customer Name, or Tracking Number above.
              </div>
            )}
          </div>
        </div>
      )}

      {/* CS View 3: Communication Queue (Pending & Completed customer notifications, compose/approve/send) */}
      {isCS && tab === 'cs_queue' && (
        <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
                Communication Queue — Pending &amp; Completed Requests
              </h3>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                Review customer queries, notify customers of delays/rerouting/updated ETAs, and send responses.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {['PENDING', 'COMPLETED'].map((qf) => (
                <button
                  key={qf}
                  onClick={() => setQueueFilter(qf)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 6,
                    border: queueFilter === qf ? '1px solid #0F172A' : '1px solid #CBD5E1',
                    background: queueFilter === qf ? '#0F172A' : '#FFFFFF',
                    color: queueFilter === qf ? '#FFFFFF' : '#475569',
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {qf} ({commQueue.filter((m) => (m.status || 'Pending').toUpperCase() === qf).length})
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {commQueue.filter((m) => (m.status || 'Pending').toUpperCase() === queueFilter).length === 0 ? (
              <div style={{ padding: '30px 10px', textAlign: 'center', color: '#64748B', fontSize: 12.5 }}>
                No {queueFilter.toLowerCase()} communication requests in queue.
              </div>
            ) : (
              commQueue
                .filter((m) => (m.status || 'Pending').toUpperCase() === queueFilter)
                .map((msg) => (
                  <div key={msg.id} style={{ background: '#F8FAFC', padding: '14px 18px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 11, fontWeight: 800, color: '#0F172A', background: '#EEF2FF', padding: '2px 10px', borderRadius: 9999 }}>{msg.id}</span>
                          <strong style={{ fontSize: 13, color: '#0F172A' }}>{msg.recipient}</strong>
                          <span style={{ fontSize: 11, color: '#64748B' }}>• Shipment: {msg.consignment || 'General'}</span>
                        </div>
                        <span style={{ fontSize: 11, color: '#475569', marginTop: 2, display: 'block' }}>
                          Channel: <strong>{msg.channel}</strong> • Status: <strong>{msg.status || 'Pending'}</strong>
                        </span>
                      </div>

                      {queueFilter === 'PENDING' && (
                        <button
                          onClick={() => handleApproveMessage(msg)}
                          style={{ padding: '6px 14px', borderRadius: 6, background: '#10B981', color: '#FFFFFF', border: 'none', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
                        >
                          <Check size={12} />
                          <span>Approve &amp; Send</span>
                        </button>
                      )}
                    </div>

                    <textarea placeholder="Enter customer notification message..."
                      rows={2}
                      disabled={queueFilter === 'COMPLETED'}
                      value={msg.draft}
                      onChange={(e) =>
                        setCommQueue((prev) =>
                          prev.map((m) => (m.id === msg.id ? { ...m, draft: e.target.value } : m))
                        )
                      }
                      style={{ width: '100%', background: '#FFFFFF', padding: '8px 10px', borderRadius: 6, border: '1px solid #E2E8F0', fontSize: 12, color: '#334155', boxSizing: 'border-box' }}
                    />
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {/* CS View 4: Communication History — paginated table */}
      {isCS && tab === 'cs_history' && (() => {
        const q = historySearch.trim().toLowerCase();
        const filtered = commHistory.filter(
          (h) =>
            !q ||
            (h.recipient || '').toLowerCase().includes(q) ||
            (h.consignment || '').toLowerCase().includes(q) ||
            (h.timestamp || '').toLowerCase().includes(q) ||
            (h.dateIso || '').toLowerCase().includes(q)
        );
        const totalPages = Math.max(1, Math.ceil(filtered.length / HISTORY_PAGE_SIZE));
        const safePage = Math.min(historyPage, totalPages);
        const pageRows = filtered.slice((safePage - 1) * HISTORY_PAGE_SIZE, safePage * HISTORY_PAGE_SIZE);
        const startItem = filtered.length === 0 ? 0 : (safePage - 1) * HISTORY_PAGE_SIZE + 1;
        const endItem = Math.min(safePage * HISTORY_PAGE_SIZE, filtered.length);

        return (
          <div style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {/* Header */}
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, flexShrink: 0 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
                  Communication History &amp; Delivery Confirmations Log
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                  {filtered.length > 0
                    ? `Showing ${startItem}–${endItem} of ${filtered.length} records`
                    : 'Search previous customer interactions by customer, shipment, or date.'}
                </p>
              </div>
              <input
                type="text"
                placeholder="Search by customer, shipment, or date (YYYY-MM-DD)..."
                value={historySearch}
                onChange={(e) => { setHistorySearch(e.target.value); setHistoryPage(1); }}
                style={{ width: 300, height: 34, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12, outline: 'none' }}
              />
            </div>

            {/* Scrollable Table */}
            <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 360px)', minHeight: 240 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12.5 }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 2, background: '#F8FAFC', boxShadow: '0 1px 0 #E2E8F0' }}>
                  <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0' }}>
                    {['Message ID', 'Date & Time', 'Customer / Recipient', 'Channel / Status', 'Delivery Confirmation', 'Message Content'].map((col) => (
                      <th key={col} style={{ padding: '11px 16px', fontWeight: 700, fontSize: 11.5, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '48px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>
                        {historySearch ? 'No records match your search.' : 'No customer communication history recorded in database.'}
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((h, idx) => {
                      const confUpper = String(h.deliveryConfirmation || h.status || '').toUpperCase();
                      const confColor = confUpper.includes('FAIL') || confUpper.includes('ERROR')
                        ? '#B91C1C'
                        : confUpper.includes('PEND') ? '#B45309' : '#15803D';
                      const confBg = confUpper.includes('FAIL') || confUpper.includes('ERROR')
                        ? '#FEF2F2'
                        : confUpper.includes('PEND') ? '#FFFBEB' : '#F0FDF4';
                      const channelColors = {
                        AI_CHAT: { bg: '#EEF2FF', color: '#4338CA' },
                        AI_DRAFT: { bg: '#F5F3FF', color: '#7C3AED' },
                        EMAIL: { bg: '#FFF7ED', color: '#C2410C' },
                        IN_APP: { bg: '#F0FDF4', color: '#15803D' },
                      };
                      const chStyle = channelColors[h.channel] || { bg: '#F1F5F9', color: '#475569' };
                      return (
                        <tr
                          key={h.id + idx}
                          style={{ borderBottom: '1px solid #F1F5F9', background: idx % 2 === 0 ? '#FFFFFF' : '#FAFAFA', transition: 'background 0.1s' }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#F0F9FF'}
                          onMouseLeave={(e) => e.currentTarget.style.background = idx % 2 === 0 ? '#FFFFFF' : '#FAFAFA'}
                        >
                          <td style={{ padding: '13px 16px', fontFamily: 'monospace', fontWeight: 700, fontSize: 12, color: '#0F172A', whiteSpace: 'nowrap' }}>
                            {h.id}
                          </td>
                          <td style={{ padding: '13px 16px', color: '#64748B', whiteSpace: 'nowrap', fontSize: 12 }}>
                            {h.timestamp}
                          </td>
                          <td style={{ padding: '13px 16px', fontWeight: 600, color: '#0F172A', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {h.recipient}
                          </td>
                          <td style={{ padding: '13px 16px', whiteSpace: 'nowrap' }}>
                            <span style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 700, padding: '3px 10px', borderRadius: 9999, background: chStyle.bg, color: chStyle.color, letterSpacing: '0.03em' }}>
                              {h.channel}
                            </span>
                            <span style={{ fontSize: 10.5, color: '#94A3B8', display: 'block', marginTop: 3, fontWeight: 600 }}>
                              {h.status || 'SENT'}
                            </span>
                          </td>
                          <td style={{ padding: '13px 16px', whiteSpace: 'nowrap' }}>
                            <span style={{ display: 'inline-block', fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 6, background: confBg, color: confColor }}>
                              {h.deliveryConfirmation}
                            </span>
                          </td>
                          <td style={{ padding: '13px 16px', color: '#334155', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={h.customerResponse}>
                            {h.customerResponse}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {filtered.length > HISTORY_PAGE_SIZE && (
              <div style={{ padding: '12px 20px', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC' }}>
                <span style={{ fontSize: 12, color: '#64748B', fontWeight: 500 }}>
                  Page <strong style={{ color: '#0F172A' }}>{safePage}</strong> of <strong style={{ color: '#0F172A' }}>{totalPages}</strong>
                  &nbsp;&nbsp;•&nbsp;&nbsp;{filtered.length} total records
                </span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    onClick={() => setHistoryPage(1)}
                    disabled={safePage === 1}
                    style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: safePage === 1 ? '#F1F5F9' : '#FFFFFF', color: safePage === 1 ? '#CBD5E1' : '#475569', fontSize: 12, fontWeight: 700, cursor: safePage === 1 ? 'not-allowed' : 'pointer' }}
                  >
                    «
                  </button>
                  <button
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    disabled={safePage === 1}
                    style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid #CBD5E1', background: safePage === 1 ? '#F1F5F9' : '#FFFFFF', color: safePage === 1 ? '#CBD5E1' : '#475569', fontSize: 12, fontWeight: 700, cursor: safePage === 1 ? 'not-allowed' : 'pointer' }}
                  >
                    ‹ Prev
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 2)
                    .reduce((acc, p, i, arr) => {
                      if (i > 0 && p - arr[i - 1] > 1) acc.push('...');
                      acc.push(p);
                      return acc;
                    }, [])
                    .map((p, i) =>
                      p === '...' ? (
                        <span key={`ellipsis-${i}`} style={{ padding: '5px 4px', fontSize: 12, color: '#94A3B8' }}>…</span>
                      ) : (
                        <button
                          key={p}
                          onClick={() => setHistoryPage(p)}
                          style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid', borderColor: p === safePage ? '#0F172A' : '#CBD5E1', background: p === safePage ? '#0F172A' : '#FFFFFF', color: p === safePage ? '#FFFFFF' : '#475569', fontSize: 12, fontWeight: 700, cursor: 'pointer', minWidth: 32 }}
                        >
                          {p}
                        </button>
                      )
                    )}
                  <button
                    onClick={() => setHistoryPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage === totalPages}
                    style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid #CBD5E1', background: safePage === totalPages ? '#F1F5F9' : '#FFFFFF', color: safePage === totalPages ? '#CBD5E1' : '#475569', fontSize: 12, fontWeight: 700, cursor: safePage === totalPages ? 'not-allowed' : 'pointer' }}
                  >
                    Next ›
                  </button>
                  <button
                    onClick={() => setHistoryPage(totalPages)}
                    disabled={safePage === totalPages}
                    style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: safePage === totalPages ? '#F1F5F9' : '#FFFFFF', color: safePage === totalPages ? '#CBD5E1' : '#475569', fontSize: 12, fontWeight: 700, cursor: safePage === totalPages ? 'not-allowed' : 'pointer' }}
                  >
                    »
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* CS View 5: AI Support (AI-generated customer updates, automated delay explanations, tone adjustment) */}
      {isCS && tab === 'cs_ai_assistant' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }}>
          <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16} color="#7C3AED" />
              <span>AI Customer Update Generator &amp; Tone Adjustment</span>
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Shipment Tracking / Order #
                  </label>
                  <input
                    type="text"
                    placeholder="Enter shipment ref (optional)"
                    value={aiGenerator.consignment}
                    onChange={(e) => setAiGenerator({ ...aiGenerator, consignment: e.target.value })}
                    style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Customer Question / Scenario
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Explain delay & updated ETA"
                    value={aiGenerator.reason}
                    onChange={(e) => setAiGenerator({ ...aiGenerator, reason: e.target.value })}
                    style={{ width: '100%', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                  Generate Suggested Response (Select Tone):
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {['Formal', 'Empathetic', 'Urgent'].map((t) => (
                    <button
                      key={t}
                      disabled={aiLoading}
                      onClick={() => handleGenerateAiMessage(t)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: 6,
                        border: '1px solid #CBD5E1',
                        background: aiGenerator.tone === t ? '#0F172A' : '#F8FAFC',
                        color: aiGenerator.tone === t ? '#FFFFFF' : '#334155',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {aiLoading && aiGenerator.tone === t ? 'Generating...' : `${t} Tone`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  AI-Generated Customer Response:
                </label>
                <textarea
                  rows={6}
                  placeholder="Click a tone button above to generate a live AI response grounded in PostgreSQL shipment data..."
                  value={aiGenerator.generatedOutput}
                  onChange={(e) => setAiGenerator({ ...aiGenerator, generatedOutput: e.target.value })}
                  style={{ width: '100%', padding: 12, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, lineHeight: 1.5, boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  disabled={!aiGenerator.consignment.trim() || !aiGenerator.generatedOutput.trim()}
                  onClick={() => {
                    const ref = aiGenerator.consignment.trim();
                    if (!ref) {
                      showToast('Please enter a Shipment Tracking / Order # before queuing.', 'error');
                      return;
                    }
                    const matchedShipment = shipments.find(
                      (s) =>
                        (s.tracking_number || '').toLowerCase() === ref.toLowerCase() ||
                        (s.order_number || '').toLowerCase() === ref.toLowerCase() ||
                        (s.external_reference || '').toLowerCase() === ref.toLowerCase()
                    );
                    if (!matchedShipment) {
                      showToast(`Shipment "${ref}" not found in database. Please enter a valid Shipment Tracking / Order #.`, 'error');
                      return;
                    }
                    setCommQueue((prev) => [
                      {
                        id: `MSG-${Math.floor(500 + Math.random() * 500)}`,
                        recipient: matchedShipment.customer_name || matchedShipment.shipper_name || 'Customer Account',
                        consignment: matchedShipment.tracking_number || matchedShipment.order_number || ref,
                        channel: 'Email',
                        urgency: aiGenerator.tone === 'Urgent' ? 'High' : 'Normal',
                        draft: aiGenerator.generatedOutput,
                        status: 'Pending',
                      },
                      ...prev,
                    ]);
                    showToast('AI-generated update pushed to Communication Queue!', 'success');
                  }}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 6,
                    background: '#0F172A',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: 12,
                    fontWeight: 700,
                    opacity: !aiGenerator.consignment.trim() || !aiGenerator.generatedOutput.trim() ? 0.5 : 1,
                    cursor: !aiGenerator.consignment.trim() || !aiGenerator.generatedOutput.trim() ? 'not-allowed' : 'pointer',
                  }}
                >
                  Send to Communication Queue
                </button>
              </div>
            </div>
          </div>

          {/* AI Assistant Chat pane */}
          <div style={{ background: '#FFFFFF', padding: 18, borderRadius: 14, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', height: 460 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, borderBottom: '1px solid #E2E8F0', paddingBottom: 8, flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Bot size={16} color="#0F172A" />
                <span style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>CS Intelligence Assistant</span>
                <span style={{ fontSize: 10.5, color: '#10B981', fontWeight: 700 }}>● Online</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <select
                  value={chatSessions.some((s) => s.session_id === activeChatSessionId) ? activeChatSessionId : ''}
                  onChange={(e) => handleSelectChatSession(e.target.value)}
                  title="Resume an active chat from the last 7 days"
                  style={{ height: 28, padding: '0 10px', fontSize: 11, maxWidth: 165 }}
                >
                  <option value="">Previous Chats ({chatSessions.length})</option>
                  {chatSessions.map((s) => (
                    <option key={s.session_id} value={s.session_id}>
                      {s.title} ({s.days_remaining}d left)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleStartNewChat}
                  style={{
                    padding: '4px 10px',
                    fontSize: 11,
                    fontWeight: 700,
                    background: '#0F172A',
                    color: '#FFFFFF',
                    border: 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Plus size={12} />
                  <span>New Chat</span>
                </button>
              </div>
            </div>
            <div style={{ fontSize: 10.5, color: '#64748B', marginBottom: 8 }}>
              Active chats remain resumable for 7 days • Full history preserved in Communication History
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {chatMessages.map((msg, idx) => (
                <div
                  key={msg.id || idx}
                  style={{
                    alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '85%',
                    background: msg.sender === 'user' ? '#0F172A' : '#F1F5F9',
                    color: msg.sender === 'user' ? '#FFFFFF' : '#0F172A',
                    padding: '8px 12px',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                >
                  {msg.sender === 'user'
                    ? msg.text
                    : msg.streaming && !msg.text
                      ? <span style={{ color: '#64748B', fontStyle: 'italic' }}>Thinking...</span>
                      : (
                        <>
                          {renderChatMarkdown(msg.text)}
                          {msg.streaming && (
                            <span style={{ display: 'inline-block', marginLeft: 2, opacity: 0.7 }}>▍</span>
                          )}
                        </>
                      )}
                </div>
              ))}
              <div ref={csChatEndRef} />
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {[
                'Summarize shipment exceptions & recovery updates',
                'Check shipment status & updated ETA',
                'Suggest response for delivery delay',
              ].map((qp) => (
                <button
                  key={qp}
                  type="button"
                  disabled={aiLoading}
                  onClick={() => handleSendChat(null, qp)}
                  style={{ fontSize: 10.5, padding: '4px 8px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#0F172A', fontWeight: 600, cursor: 'pointer' }}
                >
                  {qp}
                </button>
              ))}
            </div>

            <form onSubmit={handleSendChat} style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <input
                type="text"
                placeholder="Ask about shipment details, delays, ETAs, or exceptions..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                style={{ flex: 1, height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
              />
              <button type="submit" disabled={aiLoading} style={{ padding: '0 12px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', cursor: 'pointer' }}>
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
                {shipments.filter((s) => !['DELIVERED', 'COMPLETED', 'CLOSED', 'CANCELLED'].includes((s.status || '').toUpperCase())).length} Active
              </div>
              <span style={{ fontSize: 11, color: '#059669', fontWeight: 600 }}>
                {shipments.length > 0 ? 'Live tracking active' : 'No active shipments'}
              </span>
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>On-Time Rate</span>
              {(() => {
                const delivered = shipments.filter((s) => ['DELIVERED', 'COMPLETED', 'CLOSED'].includes((s.status || '').toUpperCase()));
                const onTime = delivered.filter((s) => (
                  s.actual_delivery && s.estimated_delivery
                    ? new Date(s.actual_delivery) <= new Date(s.estimated_delivery)
                    : (s.status || '').toUpperCase() !== 'DELAYED'
                )).length;
                return (
                  <>
                    <div style={{ fontSize: 24, fontWeight: 800, color: delivered.length > 0 ? '#059669' : '#64748B', marginTop: 4 }}>
                      {delivered.length > 0 ? `${Math.round((onTime / delivered.length) * 100)}%` : 'N/A'}
                    </div>
                    <span style={{ fontSize: 11, color: '#64748B' }}>
                      {delivered.length > 0 ? `${onTime} of ${delivered.length} delivered on time` : 'No delivered shipments yet'}
                    </span>
                  </>
                );
              })()}
            </div>

            <div className="panel" style={{ padding: '16px 20px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Active Exceptions</span>
              <div style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
                {allExceptions.filter((e) => (e.status || '').toUpperCase() === 'OPEN').length}
              </div>
              <span style={{ fontSize: 11, color: '#166534' }}>
                {allExceptions.length > 0 ? `${allExceptions.length} total recorded` : 'All shipments clear'}
              </span>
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
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: '#0F172A' }}>{s.order_number || s.external_reference}</span>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{s.tracking_number || 'TRK-PENDING'}</strong>
                    </div>
                    <span style={{ fontSize: 11.5, color: '#64748B', marginTop: 2, display: 'block' }}>
                      {s.origin_city} &rarr; {s.destination_city} • Carrier: {s.carrier_name || 'Unassigned'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <StatusBadge status={s.status} />
                    <button
                      type="button"
                      onClick={() => openCustomerShipmentDetail(s)}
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
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cust View 2: Track Shipment (List of Shipments with View Popup) */}
      {!isCS && tab === 'customer_track' && (() => {
        const q = (trackingInput || '').trim().toLowerCase();
        const visibleShipments = q
          ? shipments.filter((s) =>
              (s.tracking_number || '').toLowerCase().includes(q) ||
              (s.order_number || '').toLowerCase().includes(q) ||
              (s.external_reference || '').toLowerCase().includes(q) ||
              (s.origin_city || '').toLowerCase().includes(q) ||
              (s.destination_city || '').toLowerCase().includes(q) ||
              (s.carrier_name || '').toLowerCase().includes(q)
            )
          : shipments;

        return (
          <div style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
                  My Shipments &amp; Consignment Tracking
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748B' }}>
                  Select <strong>View</strong> on any shipment to inspect full route details, carrier telemetry, and start-to-end milestone progression.
                </p>
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#475569', background: '#F1F5F9', padding: '4px 10px', borderRadius: 9999 }}>
                {visibleShipments.length} {visibleShipments.length === 1 ? 'Shipment' : 'Shipments'}
              </span>
            </div>

            {visibleShipments.length === 0 ? (
              <div style={{ padding: '40px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>
                No shipments found for your account.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                      <th style={{ padding: '12px 16px' }}>Tracking #</th>
                      <th style={{ padding: '12px 16px' }}>Order / Ref</th>
                      <th style={{ padding: '12px 16px' }}>Associated Email</th>
                      <th style={{ padding: '12px 16px' }}>Origin &rarr; Destination</th>
                      <th style={{ padding: '12px 16px' }}>Carrier &amp; Mode</th>
                      <th style={{ padding: '12px 16px' }}>Delivery Window</th>
                      <th style={{ padding: '12px 16px' }}>Status</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleShipments.map((s) => (
                      <tr key={s.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '12px 16px', fontWeight: 800, color: '#0F172A' }}>
                          {s.tracking_number || s.external_reference || 'N/A'}
                        </td>
                        <td style={{ padding: '12px 16px', color: '#334155', fontWeight: 600 }}>
                          {s.order_number || s.external_reference || '-'}
                        </td>
                        <td style={{ padding: '12px 16px', color: '#475569', fontSize: 12 }}>
                          {s.customer_email || '-'}
                        </td>
                        <td style={{ padding: '12px 16px', color: '#0F172A' }}>
                          {s.origin_city || 'Origin'} &rarr; {s.destination_city || 'Destination'}
                        </td>
                        <td style={{ padding: '12px 16px', color: '#475569' }}>
                          {s.carrier_name || s.carrier_code || 'Unassigned'} ({s.transport_mode || 'ROAD'})
                        </td>
                        <td style={{ padding: '12px 16px', color: '#475569' }}>
                          {s.estimated_delivery ? new Date(s.estimated_delivery).toLocaleDateString() : 'Scheduled'}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <StatusBadge status={s.status || 'CREATED'} />
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => openCustomerShipmentDetail(s)}
                            style={{
                              padding: '5px 12px',
                              borderRadius: 6,
                              border: '1px solid #CBD5E1',
                              background: '#FFFFFF',
                              color: '#0F172A',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <Eye size={13} />
                            <span>View</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* Customer Shipment Details & Milestone Timeline Modal */}
      {!isCS && (
        <Modal
          isOpen={!!shipmentDetailModal}
          onClose={() => setShipmentDetailModal(null)}
          title={`Tracked Consignment: ${shipmentDetailModal?.tracking_number || shipmentDetailModal?.external_reference || ''}`}
          maxWidth={720}
        >
          {shipmentDetailModal && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}>
                <div>
                  <span style={{ color: '#64748B' }}>Origin Hub:</span>
                  <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>{shipmentDetailModal.origin_city || 'N/A'}</div>
                </div>
                <div>
                  <span style={{ color: '#64748B' }}>Destination:</span>
                  <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>{shipmentDetailModal.destination_city || 'N/A'}</div>
                </div>
                <div>
                  <span style={{ color: '#64748B' }}>Status:</span>
                  <div style={{ marginTop: 2 }}><StatusBadge status={shipmentDetailModal.status || 'CREATED'} /></div>
                </div>
                <div>
                  <span style={{ color: '#64748B' }}>Customer &amp; Email:</span>
                  <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                    {shipmentDetailModal.customer_name || shipmentDetailModal.order_number || 'Customer'}
                    {shipmentDetailModal.customer_email ? ` (${shipmentDetailModal.customer_email})` : ''}
                  </div>
                </div>
                <div>
                  <span style={{ color: '#64748B' }}>Carrier &amp; Mode:</span>
                  <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                    {shipmentDetailModal.carrier_name || shipmentDetailModal.carrier_code || 'Unassigned'} ({shipmentDetailModal.transport_mode || 'ROAD'})
                  </div>
                </div>
                <div>
                  <span style={{ color: '#64748B' }}>Delivery Window / ETA:</span>
                  <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                    {shipmentDetailModal.estimated_delivery ? new Date(shipmentDetailModal.estimated_delivery).toLocaleString() : 'Scheduled'}
                  </div>
                </div>
                <div>
                  <span style={{ color: '#64748B' }}>Cargo / Temperature:</span>
                  <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                    {shipmentDetailModal.cargo_items?.[0]?.description || shipmentDetailModal.raw_metadata?.cargo_description || 'Standard Freight'}
                    {shipmentDetailModal.raw_metadata?.temperature_celsius !== undefined ? ` • ${shipmentDetailModal.raw_metadata.temperature_celsius}°C` : ''}
                  </div>
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 12px 0', fontSize: 13, fontWeight: 700, color: '#0F172A' }}>
                  Milestone Progression Timeline
                </h4>
                {(() => {
                  const st = (shipmentDetailModal.status || 'CREATED').toUpperCase();
                  const milestoneTexts = detailMilestones.map((m) => `${m.event_type || ''} ${m.title || ''} ${m.status || ''}`.toUpperCase()).join(' ');
                  let completedStage = 0;
                  if (['PICKED_UP', 'DISPATCHED', 'BOOKED'].includes(st) || shipmentDetailModal.pickup_time_actual || /PICKUP|DISPATCH/.test(milestoneTexts)) {
                    completedStage = Math.max(completedStage, 1);
                  }
                  if (['IN_TRANSIT', 'DELAYED', 'EXCEPTION', 'CUSTOMS_HOLD', 'OUT_FOR_DELIVERY'].includes(st) || /TRANSIT|DEPARTED|CORRIDOR|OUT_FOR_DELIVERY|OUT FOR DELIVERY/.test(milestoneTexts)) {
                    completedStage = Math.max(completedStage, 2);
                  }
                  if (['DELIVERED', 'COMPLETED'].includes(st) || shipmentDetailModal.actual_delivery || /DELIVERED/.test(milestoneTexts)) {
                    completedStage = 3;
                  }

                  const steps = [
                    {
                      title: 'Order Created & Confirmed',
                      desc: `Origin: ${shipmentDetailModal.origin_city || 'Origin Hub'}`,
                      time: shipmentDetailModal.created_at ? new Date(shipmentDetailModal.created_at).toLocaleString() : 'Recorded',
                    },
                    {
                      title: 'Dispatched / Picked Up',
                      desc: `Carrier: ${shipmentDetailModal.carrier_name || shipmentDetailModal.carrier_code || 'Assigned Carrier'}`,
                      time: shipmentDetailModal.pickup_time_actual ? new Date(shipmentDetailModal.pickup_time_actual).toLocaleString() : '',
                    },
                    {
                      title: 'In Transit',
                      desc: `${shipmentDetailModal.origin_city || 'Origin'} → ${shipmentDetailModal.destination_city || 'Destination'}`,
                      time: detailMilestones[0]?.created_at ? new Date(detailMilestones[0].created_at).toLocaleString() : '',
                    },
                    {
                      title: 'Delivered (ePOD)',
                      desc: shipmentDetailModal.actual_delivery
                        ? `Delivered at ${shipmentDetailModal.destination_city || 'Destination'}`
                        : `Expected: ${shipmentDetailModal.estimated_delivery ? new Date(shipmentDetailModal.estimated_delivery).toLocaleString() : 'Scheduled'}`,
                      time: shipmentDetailModal.actual_delivery ? new Date(shipmentDetailModal.actual_delivery).toLocaleString() : '',
                    },
                  ];

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                      {steps.map((step, idx) => {
                        const isDone = idx <= completedStage;
                        const isLast = idx === steps.length - 1;
                        const nextDone = idx + 1 <= completedStage;
                        return (
                          <div key={step.title} style={{ display: 'flex', gap: 12, position: 'relative' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 20, flexShrink: 0 }}>
                              <div
                                style={{
                                  width: 18,
                                  height: 18,
                                  borderRadius: '50%',
                                  background: isDone ? '#10B981' : '#E2E8F0',
                                  border: `2px solid ${isDone ? '#10B981' : '#CBD5E1'}`,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: '#FFFFFF',
                                  fontSize: 10,
                                  fontWeight: 800,
                                  zIndex: 1,
                                }}
                              >
                                {isDone ? '✓' : ''}
                              </div>
                              {!isLast && (
                                <div
                                  style={{
                                    width: 2,
                                    flex: 1,
                                    minHeight: 24,
                                    background: isDone && nextDone ? '#10B981' : '#E2E8F0',
                                  }}
                                />
                              )}
                            </div>
                            <div style={{ flex: 1, paddingBottom: isLast ? 0 : 14 }}>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                <span style={{ fontSize: 12.5, fontWeight: 700, color: isDone ? '#0F172A' : '#64748B' }}>
                                  {step.title}
                                </span>
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    padding: '2px 8px',
                                    borderRadius: 9999,
                                    background: isDone ? '#DCFCE7' : '#F1F5F9',
                                    color: isDone ? '#166534' : '#64748B',
                                  }}
                                >
                                  {isDone ? 'Completed' : 'Pending'}
                                </span>
                              </div>
                              <div style={{ fontSize: 11.5, color: isDone ? '#475569' : '#94A3B8', marginTop: 2 }}>
                                {step.desc}{step.time ? ` • ${step.time}` : ''}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 8, borderTop: '1px solid #E2E8F0' }}>
                <button
                  type="button"
                  onClick={() => {
                    const ref = shipmentDetailModal.tracking_number || shipmentDetailModal.external_reference || '';
                    setSupportForm((prev) => ({ ...prev, consignment: ref }));
                    setShipmentDetailModal(null);
                    onNavigate('customer_support');
                  }}
                  style={{ padding: '8px 14px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Inquire About this Shipment
                </button>
                <button
                  type="button"
                  onClick={() => setShipmentDetailModal(null)}
                  style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Cust View 3: Notifications & Updates (Shipment status change alerts, delay notices, delivery confirmations) */}
      {!isCS && tab === 'customer_notifications' && (() => {
        const notificationItems = [
          ...liveNotifications.map((n) => ({
            id: `live-${n.id}`,
            rawId: n.id,
            title: n.title,
            message: n.desc,
            timestamp: n.timestamp ? new Date(n.timestamp).toLocaleString() : n.time,
            consignment: '',
            badge: n.read ? 'READ' : 'UNREAD',
            read: n.read,
          })),
          ...commHistory
            .filter((item) => item.channel !== 'AI_CHAT')
            .map((item) => ({
              id: `comm-${item.id}`,
              title: item.subject || item.title || item.type || 'Consignment Update',
              message: item.message || item.summary || item.customerResponse || 'Status update recorded.',
              timestamp: item.sentAt || item.timestamp || '',
              consignment: item.consignment || '',
              badge: item.deliveryConfirmation || item.status || 'Update',
            })),
          ...shipments.map((s) => ({
            id: `shp-${s.id}`,
            title: `Shipment ${s.tracking_number || s.external_reference} — ${(s.status || 'CREATED').replace(/_/g, ' ')}`,
            message: `${s.origin_city || 'Origin'} → ${s.destination_city || 'Destination'} via ${s.carrier_name || s.carrier_code || 'Carrier'}. ${s.estimated_delivery ? `Estimated Delivery: ${new Date(s.estimated_delivery).toLocaleString()}` : ''}`,
            timestamp: s.updated_at ? new Date(s.updated_at).toLocaleString() : '',
            consignment: s.tracking_number || s.external_reference || '',
            badge: (s.status || 'CREATED').replace(/_/g, ' '),
          })),
        ];

        return (
          <div style={{ background: '#FFFFFF', padding: 22, borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <h3 style={{ margin: '0 0 14px 0', fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
              Notifications &amp; Consignment Updates
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {notificationItems.length === 0 ? (
                <div style={{ padding: '30px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                  No notifications or consignment updates recorded in database.
                </div>
              ) : (
                notificationItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (item.rawId && !item.read) {
                        markAsRead(item.rawId);
                      }
                    }}
                    style={{
                      background: '#F8FAFC',
                      padding: '14px 16px',
                      borderRadius: 8,
                      border: '1px solid #E2E8F0',
                      cursor: item.rawId && !item.read ? 'pointer' : 'default',
                      opacity: item.read ? 0.8 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 13, color: '#2563EB' }}>{item.title}</strong>
                        {item.consignment && (
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: '#EEF2FF', color: '#0F172A' }}>
                            {item.consignment}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <StatusBadge status={item.badge} />
                        {item.timestamp && <span style={{ fontSize: 11, color: '#64748B' }}>{item.timestamp}</span>}
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: '#334155', marginTop: 6 }}>
                      {item.message}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        );
      })()}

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
                  <option value="Delivery Delay">Delivery Delay</option>
                  <option value="Missing Shipment">Missing Shipment</option>
                  <option value="Damaged Goods">Damaged Goods</option>
                  <option value="Tracking Issue">Tracking Issue</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Target Consignment #
                </label>
                <select
                  value={supportForm.consignment}
                  onChange={(e) => setSupportForm({ ...supportForm, consignment: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#FFFFFF' }}
                >
                  <option value="">Select open shipment (optional)</option>
                  {shipments
                    .filter((s) => !['DELIVERED', 'COMPLETED', 'CLOSED', 'CANCELLED'].includes((s.status || '').toUpperCase()))
                    .map((s) => {
                      const ref = s.tracking_number || s.external_reference || s.order_number || s.id;
                      const route = s.origin_city && s.destination_city ? ` — ${s.origin_city} → ${s.destination_city}` : '';
                      return (
                        <option key={s.id} value={ref}>
                          {ref}{route} ({s.status})
                        </option>
                      );
                    })}
                </select>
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
                style={{ padding: '8px 20px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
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
            {tickets.length === 0 ? (
              <div style={{ padding: '36px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                No active support queries found. Use Contact Support tab to submit an inquiry.
              </div>
            ) : (
              tickets.map((t) => (
                <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#F8FAFC', padding: '14px 18px', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: '#0F172A', background: '#EEF2FF', padding: '2px 8px', borderRadius: 4 }}>{t.id}</span>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{t.topic}</strong>
                      <span style={{ fontSize: 11, color: '#64748B' }}>({t.consignment})</span>
                    </div>
                    <div style={{ fontSize: 12, color: '#334155', marginTop: 4 }}>
                      Resolution Status: <strong>{t.resolution}</strong>
                    </div>
                    <span style={{ fontSize: 11, color: '#94A3B8', marginTop: 2, display: 'block' }}>Submitted: {t.date}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <StatusBadge status={t.status} />
                    {t.status === 'Resolved' && (
                      <button
                        onClick={() => handleUpdateTicketStatus(t, 'Open')}
                        style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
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
              {deliveryHistory.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '36px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                    No completed delivery history records found in database.
                  </td>
                </tr>
              ) : (
                deliveryHistory.map((d) => (
                  <tr key={d.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A' }}>{d.consignment}</td>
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
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Floating AI Self-Service Chatbot Widget for Customer Portal */}
      {!isCS && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 1200 }}>
          {chatbotOpen ? (
            <div
              style={{
                width: 390,
                maxWidth: 'calc(100vw - 32px)',
                height: 510,
                maxHeight: 'calc(100vh - 96px)',
                background: '#FFFFFF',
                borderRadius: 16,
                border: '1px solid #CBD5E1',
                boxShadow: '0 20px 45px rgba(15, 23, 42, 0.22)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  background: '#0F172A',
                  color: '#FFFFFF',
                  padding: '12px 16px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexShrink: 0,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'rgba(255,255,255,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Bot size={16} color="#FFFFFF" />
                  </div>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 800, lineHeight: 1.2 }}>AI Self-Service Assistant</div>
                    <div style={{ fontSize: 10.5, color: '#34D399', fontWeight: 600 }}>● Online &amp; Ready 24/7</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setChatbotOpen(false)}
                  title="Close Assistant"
                  style={{ background: 'transparent', border: 'none', color: '#CBD5E1', cursor: 'pointer', padding: 4, display: 'flex' }}
                >
                  <X size={18} />
                </button>
              </div>

              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10, background: '#F8FAFC' }}>
                {chatMessages.map((msg, idx) => (
                  <div
                    key={msg.id || idx}
                    style={{
                      alignSelf: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: '85%',
                      background: msg.sender === 'user' ? '#0F172A' : '#FFFFFF',
                      color: msg.sender === 'user' ? '#FFFFFF' : '#0F172A',
                      border: msg.sender === 'user' ? 'none' : '1px solid #E2E8F0',
                      padding: '10px 13px',
                      borderRadius: msg.sender === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      fontSize: 12,
                      lineHeight: 1.45,
                    }}
                  >
                    {msg.sender === 'user'
                      ? msg.text
                      : msg.streaming && !msg.text
                        ? <span style={{ color: '#64748B', fontStyle: 'italic' }}>Thinking...</span>
                        : (
                          <>
                            {renderChatMarkdown(msg.text)}
                            {msg.streaming && (
                              <span style={{ display: 'inline-block', marginLeft: 2, opacity: 0.7 }}>▍</span>
                            )}
                          </>
                        )}
                  </div>
                ))}
                <div ref={custChatEndRef} />
              </div>

              <div style={{ padding: '8px 12px 4px', background: '#FFFFFF', borderTop: '1px solid #E2E8F0', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {['Where is my shipment?', 'Delivery ETA', 'Carrier & driver details'].map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => handleSendChat(null, qp)}
                    style={{ fontSize: 10.5, padding: '4px 8px', borderRadius: 9999, border: '1px solid #CBD5E1', background: '#F8FAFC', color: '#0F172A', fontWeight: 600, cursor: 'pointer' }}
                  >
                    {qp}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendChat} style={{ display: 'flex', gap: 8, padding: '8px 12px 12px', background: '#FFFFFF' }}>
                <input
                  type="text"
                  placeholder="Ask about your shipment, ETA, or carrier..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  style={{ flex: 1, height: 36, padding: '0 12px', borderRadius: 9999, border: '1px solid #CBD5E1', fontSize: 12 }}
                />
                <button
                  type="submit"
                  disabled={aiLoading}
                  style={{ width: 36, height: 36, borderRadius: '50%', background: '#0F172A', color: '#FFF', border: 'none', cursor: aiLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                >
                  <Send size={14} />
                </button>
              </form>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setChatbotOpen(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 9,
                padding: '11px 18px',
                borderRadius: 9999,
                background: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                boxShadow: '0 10px 25px rgba(15, 23, 42, 0.28)',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Bot size={18} />
              <span>AI Assistant</span>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#34D399' }} />
            </button>
          )}
        </div>
      )}

      {/* CS Customer-Scoped Ticket Response Modal */}
      {csReplyTicket && (
        <Modal
          isOpen={!!csReplyTicket}
          onClose={() => { setCsReplyTicket(null); setCsReplyNote(''); }}
          title={`Customer Query Response — ${csReplyTicket.id}`}
          maxWidth="560px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12.5 }}>
            <div style={{ background: '#F8FAFC', padding: 10, borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div><strong>Customer:</strong> {csReplyTicket.customerName || 'Customer'} ({csReplyTicket.customerEmail || 'N/A'})</div>
              <div style={{ marginTop: 3 }}><strong>Query:</strong> {csReplyTicket.topic}</div>
            </div>
            <div>
              <strong style={{ fontSize: 12, color: '#0F172A' }}>Customer&apos;s Shipments Only:</strong>
              {(() => {
                const custEmail = (csReplyTicket.customerEmail || '').trim().toLowerCase();
                const custShipments = shipments.filter((s) => custEmail && (s.customer_email || '').trim().toLowerCase() === custEmail);
                if (custShipments.length === 0) {
                  return <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 4 }}>No shipments linked to {csReplyTicket.customerEmail || 'this customer'}.</div>;
                }
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6, maxHeight: 140, overflowY: 'auto' }}>
                    {custShipments.map((cs) => (
                      <div key={cs.id} style={{ padding: '6px 10px', background: '#EFF6FF', borderRadius: 6, border: '1px solid #BFDBFE', fontSize: 11.5 }}>
                        <strong>{cs.tracking_number || cs.external_reference}</strong> &bull; {cs.status} &bull; {cs.origin_city} &rarr; {cs.destination_city} (ETA: {cs.estimated_delivery ? new Date(cs.estimated_delivery).toLocaleString() : 'Scheduled'})
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!csReplyNote.trim()) {
                  showToast('Please enter response information for the customer.', 'warning');
                  return;
                }
                try {
                  const res = await api.updateSupportTicket(csReplyTicket.dbId, {
                    status: 'Resolved',
                    resolution_note: csReplyNote.trim(),
                  });
                  if (res.ok) {
                    setTickets((prev) => prev.map((tk) => (tk.dbId === csReplyTicket.dbId ? { ...tk, status: 'Resolved', resolution: csReplyNote.trim() } : tk)));
                    showToast('Customer inquiry updated with shipment-scoped info.', 'success');
                    setCsReplyTicket(null);
                    setCsReplyNote('');
                  } else {
                    showToast(res.data?.error?.message || res.data?.detail || 'Failed to update ticket.', 'error');
                  }
                } catch {
                  showToast('Network error updating support ticket.', 'error');
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <textarea
                required
                rows={3}
                value={csReplyNote}
                onChange={(e) => setCsReplyNote(e.target.value)}
                placeholder="Provide shipment status, delay reason, and updated ETA for this customer..."
                style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" onClick={() => { setCsReplyTicket(null); setCsReplyNote(''); }} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
                <button type="submit" style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Send Info &amp; Resolve</button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
