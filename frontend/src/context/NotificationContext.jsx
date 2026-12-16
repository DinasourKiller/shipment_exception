import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import api from '../services/api';
import { useAuth } from './AuthContext';

const NotificationContext = createContext(null);

function normalizeNotification(raw) {
  const prio = (raw.priority || raw.severity || '').toUpperCase();
  const ts = raw.sent_at || raw.created_at || raw.timestamp;
  const isRead = raw.read_state === 'READ' || raw.status === 'READ' || !!raw.read_at || !!raw.read;
  return {
    id: raw.id,
    type: ['URGENT', 'CRITICAL'].includes(prio) ? 'critical' : prio === 'HIGH' ? 'warning' : 'info',
    priority: prio || 'MEDIUM',
    title: raw.title || 'System Notification',
    time: ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent',
    timestamp: ts || new Date().toISOString(),
    desc: raw.message || raw.desc || 'Operational event recorded in database.',
    read: isRead,
    readState: raw.read_state || (isRead ? 'READ' : 'UNREAD'),
    route: raw.action_route || (raw.entity_type === 'RECOVERY' ? 'recovery' : 'exceptions'),
    actionUrl: raw.action_url || null,
    category: raw.category || 'OPERATIONAL',
  };
}

function deduplicateById(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

export function NotificationProvider({ children }) {
  const { user, isAuthenticated } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const heartbeatTimeoutRef = useRef(null);
  const pollTimerRef = useRef(null);
  const attemptRef = useRef(0);
  const unmountedRef = useRef(false);

  const fetchNotifications = useCallback(async (targetPage = 1, append = false) => {
    if (!isAuthenticated) return;
    if (!append) setLoading(true);
    try {
      const res = await api.getNotifications({ page: targetPage, pageSize: 20 });
      if (res.ok && res.data) {
        const payload = res.data?.data || res.data;
        const rawItems = Array.isArray(payload) ? payload : payload?.items || [];
        const normalized = rawItems.map(normalizeNotification);
        setNotifications((prev) => (append ? deduplicateById([...prev, ...normalized]) : deduplicateById(normalized)));
        if (typeof payload?.unread_count === 'number') {
          setUnreadCount(payload.unread_count);
        } else if (!append) {
          setUnreadCount(normalized.filter((n) => !n.read).length);
        }
        setPage(payload?.page || targetPage);
        setTotalPages(payload?.total_pages || 1);
      }
    } catch (err) {
      console.warn('Failed to fetch notifications:', err);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (heartbeatTimeoutRef.current) {
      clearTimeout(heartbeatTimeoutRef.current);
      heartbeatTimeoutRef.current = null;
    }
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const closeSocket = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    setWsConnected(false);
  }, []);

  const resetHeartbeatWatchdog = useCallback(() => {
    if (heartbeatTimeoutRef.current) {
      clearTimeout(heartbeatTimeoutRef.current);
    }
    heartbeatTimeoutRef.current = setTimeout(() => {
      // Missed server heartbeat -> close and trigger backoff reconnect
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }
    }, 40000);
  }, []);

  const connectWebSocket = useCallback(async () => {
    if (!isAuthenticated || unmountedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const ticketRes = await api.getNotificationWsTicket();
      if (!ticketRes.ok || !ticketRes.data?.data?.ticket) {
        throw new Error('Could not obtain WebSocket ticket');
      }
      const ticket = ticketRes.data.data.ticket;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/v1/ws/notifications?ticket=${encodeURIComponent(ticket)}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        setWsConnected(true);
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        resetHeartbeatWatchdog();
        // Sync any notifications missed while disconnected
        fetchNotifications(1, false);
      };

      ws.onmessage = (event) => {
        resetHeartbeatWatchdog();
        let frame;
        try {
          frame = JSON.parse(event.data);
        } catch {
          return;
        }
        const evType = frame?.event_type;
        const payload = frame?.payload || {};

        if (evType === 'heartbeat') {
          return;
        }
        if (evType === 'notification.created' && payload?.id) {
          const item = normalizeNotification(payload);
          setNotifications((prev) => deduplicateById([item, ...prev]));
          setUnreadCount((c) => c + 1);
          return;
        }
        if (evType === 'notification.updated' && payload?.id) {
          const item = normalizeNotification(payload);
          setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, ...item } : n)));
          return;
        }
        if (evType === 'notification.read' && payload?.id) {
          setNotifications((prev) =>
            prev.map((n) => (n.id === payload.id ? { ...n, read: true, readState: 'READ' } : n))
          );
          if (typeof payload.unread_count === 'number') {
            setUnreadCount(payload.unread_count);
          }
          return;
        }
        if (evType === 'notification.unread' && payload?.id) {
          setNotifications((prev) =>
            prev.map((n) => (n.id === payload.id ? { ...n, read: false, readState: 'UNREAD' } : n))
          );
          if (typeof payload.unread_count === 'number') {
            setUnreadCount(payload.unread_count);
          }
          return;
        }
        if (evType === 'notification.archived' && payload?.id) {
          setNotifications((prev) => prev.filter((n) => n.id !== payload.id));
          return;
        }
        if (evType === 'notification.unread_count' && typeof payload.unread_count === 'number') {
          setUnreadCount(payload.unread_count);
          if (payload.all_read) {
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true, readState: 'READ' })));
          }
          return;
        }
        if (evType === 'notification.sync_required') {
          fetchNotifications(1, false);
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        setWsConnected(false);
        if (heartbeatTimeoutRef.current) {
          clearTimeout(heartbeatTimeoutRef.current);
          heartbeatTimeoutRef.current = null;
        }
        if (unmountedRef.current || !isAuthenticated) return;

        // Start 45s REST polling fallback while disconnected
        if (!pollTimerRef.current) {
          pollTimerRef.current = setInterval(() => {
            fetchNotifications(1, false);
          }, 45000);
        }

        // Exponential backoff with jitter (1s..30s)
        const baseDelay = Math.min(30000, 1000 * Math.pow(2, attemptRef.current));
        const jitter = Math.floor(Math.random() * 500);
        attemptRef.current += 1;
        reconnectTimerRef.current = setTimeout(() => {
          connectWebSocket();
        }, baseDelay + jitter);
      };
    } catch {
      setWsConnected(false);
      if (!pollTimerRef.current && isAuthenticated && !unmountedRef.current) {
        pollTimerRef.current = setInterval(() => {
          fetchNotifications(1, false);
        }, 45000);
      }
      const baseDelay = Math.min(30000, 1000 * Math.pow(2, attemptRef.current));
      attemptRef.current += 1;
      reconnectTimerRef.current = setTimeout(() => {
        connectWebSocket();
      }, baseDelay);
    }
  }, [fetchNotifications, isAuthenticated, resetHeartbeatWatchdog]);

  useEffect(() => {
    unmountedRef.current = false;
    if (!isAuthenticated || !user?.id) {
      clearTimers();
      closeSocket();
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    fetchNotifications(1, false);
    connectWebSocket();

    return () => {
      unmountedRef.current = true;
      clearTimers();
      closeSocket();
    };
  }, [isAuthenticated, user?.id, fetchNotifications, connectWebSocket, clearTimers, closeSocket]);

  const markAsRead = useCallback(async (id) => {
    const res = await api.markNotificationRead(id);
    if (res.ok) {
      setNotifications((prev) => {
        const target = prev.find((x) => x.id === id);
        if (target && !target.read) {
          setUnreadCount((c) => Math.max(0, c - 1));
        }
        return prev.map((x) => (x.id === id ? { ...x, read: true, readState: 'READ' } : x));
      });
    }
    return res;
  }, []);

  const markAllAsRead = useCallback(async () => {
    const res = await api.markAllNotificationsRead();
    if (res.ok) {
      setNotifications((prev) => prev.map((item) => ({ ...item, read: true, readState: 'READ' })));
      setUnreadCount(0);
    }
    return res;
  }, []);

  const markAsUnread = useCallback(async (id) => {
    const res = await api.markNotificationUnread(id);
    if (res.ok) {
      setNotifications((prev) => {
        const target = prev.find((x) => x.id === id);
        if (target && target.read) {
          setUnreadCount((c) => c + 1);
        }
        return prev.map((x) => (x.id === id ? { ...x, read: false, readState: 'UNREAD' } : x));
      });
    }
    return res;
  }, []);

  const archiveItem = useCallback(async (id) => {
    const res = await api.archiveNotification(id);
    if (res.ok) {
      setNotifications((prev) => {
        const target = prev.find((x) => x.id === id);
        if (target && !target.read) {
          setUnreadCount((c) => Math.max(0, c - 1));
        }
        return prev.filter((x) => x.id !== id);
      });
    }
    return res;
  }, []);

  const loadMore = useCallback(async () => {
    if (page < totalPages) {
      await fetchNotifications(page + 1, true);
    }
  }, [page, totalPages, fetchNotifications]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        loading,
        wsConnected,
        page,
        totalPages,
        refreshNotifications: () => fetchNotifications(1, false),
        loadMore,
        markAsRead,
        markAsUnread,
        archiveItem,
        markAllAsRead,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within NotificationProvider');
  }
  return ctx;
}
