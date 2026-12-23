/**
 * BRIDGES Control Tower - Centralized API Service & WebSocket Client
 * Configured across all 20 modular backend architecture domains.
 */

const API_BASE = '/api/v1';
const LAST_ACTIVITY_KEY = 'BRIDGES_LAST_ACTIVITY_AT';
const IDLE_TIMEOUT_KEY = 'BRIDGES_IDLE_TIMEOUT_MS';
const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000;

class ApiService {
  constructor() {
    this.token =
      localStorage.getItem('BRIDGES_ACCESS_TOKEN') ||
      sessionStorage.getItem('BRIDGES_ACCESS_TOKEN') ||
      null;
    this.ws = null;
    this.wsListeners = new Set();
    this.wsStatusListeners = new Set();
    this.wsChannels = new Set();
    this.sessionExpiredListeners = new Set();
    this.refreshPromise = null;
    this.lastActivityWriteAt = 0;
    this.activeRequests = 0;
    this.loadingListeners = new Set();
    this.wsReconnectTimer = null;
    this.pingInterval = null;
    this.wsPollInterval = null;
  }

  onLoadingChange(listener) {
    this.loadingListeners.add(listener);
    listener(this.activeRequests);
    return () => this.loadingListeners.delete(listener);
  }

  _notifyLoading() {
    this.loadingListeners.forEach((fn) => fn(this.activeRequests));
  }

  _shouldTrackGlobalLoader(endpoint, options = {}) {
    if (options.silent) return false;
    const ep = String(endpoint || '').toLowerCase();
    const method = String(options.method || 'GET').toUpperCase();
    if (method !== 'GET') return false;
    const ignored = [
      '/health',
      '/auth/refresh',
      '/notifications',
      '/ws/',
      '/ai/chat-sessions',
      '/ai/communication-history',
      '/ai/support-tickets',
      '/diagnostics',
      '/integrations/poll',
    ];
    return !ignored.some((prefix) => ep.includes(prefix));
  }

  onSessionExpired(listener) {
    this.sessionExpiredListeners.add(listener);
    return () => this.sessionExpiredListeners.delete(listener);
  }

  notifySessionExpired(reason = 'idle_timeout') {
    this.setToken(null);
    this.disconnectWebSocket();
    this.sessionExpiredListeners.forEach((fn) => fn(reason));
  }

  getIdleTimeoutMs() {
    const raw = Number(localStorage.getItem(IDLE_TIMEOUT_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_IDLE_TIMEOUT_MS;
  }

  setIdleTimeoutSeconds(seconds) {
    const sec = Number(seconds);
    if (Number.isFinite(sec) && sec > 0) {
      localStorage.setItem(IDLE_TIMEOUT_KEY, String(sec * 1000));
    }
  }

  recordActivity(force = false) {
    const now = Date.now();
    if (!force && now - this.lastActivityWriteAt < 5000) return;
    this.lastActivityWriteAt = now;
    localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
  }

  getLastActivityAt() {
    const raw = Number(localStorage.getItem(LAST_ACTIVITY_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : Date.now();
  }

  isSessionIdleExpired() {
    if (!this.token) return false;
    return Date.now() - this.getLastActivityAt() >= this.getIdleTimeoutMs();
  }

  getTokenExpiryMs() {
    if (!this.token) return null;
    try {
      const parts = this.token.split('.');
      if (parts.length !== 3) return null;
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      return payload?.exp ? payload.exp * 1000 : null;
    } catch {
      return null;
    }
  }

  async refreshAccessToken() {
    if (!this.token) return false;
    if (this.isSessionIdleExpired()) {
      this.notifySessionExpired('idle_timeout');
      return false;
    }
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) {
          this.notifySessionExpired('refresh_failed');
          return false;
        }
        const data = await res.json();
        const nextToken = data?.data?.access_token;
        if (!nextToken) {
          this.notifySessionExpired('refresh_failed');
          return false;
        }
        const remember = localStorage.getItem('BRIDGES_REMEMBER_WORKSTATION') !== 'false';
        this.setToken(nextToken, remember);
        if (data?.data?.expires_in) {
          this.setIdleTimeoutSeconds(data.data.expires_in);
        }
        return true;
      } catch {
        return false;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  setToken(token, remember = true) {
    this.token = token;
    if (token) {
      if (remember) {
        localStorage.setItem('BRIDGES_ACCESS_TOKEN', token);
        sessionStorage.removeItem('BRIDGES_ACCESS_TOKEN');
      } else {
        sessionStorage.setItem('BRIDGES_ACCESS_TOKEN', token);
        localStorage.removeItem('BRIDGES_ACCESS_TOKEN');
      }
    } else {
      localStorage.removeItem('BRIDGES_ACCESS_TOKEN');
      sessionStorage.removeItem('BRIDGES_ACCESS_TOKEN');
    }
  }

  getToken() {
    return this.token;
  }

  clearTokens() {
    this.setToken(null);
  }

  async getSsoProviders() {
    return this.request('/auth/sso/providers', { method: 'GET' });
  }

  async authorizeSso(provider, redirectUri) {
    return this.request('/auth/sso/authorize', {
      method: 'POST',
      body: JSON.stringify({ provider, redirect_uri: redirectUri }),
    });
  }

  async completeSsoCallback({ provider, code, state, redirectUri }) {
    const res = await this.request('/auth/sso/callback', {
      method: 'POST',
      body: JSON.stringify({
        provider,
        code,
        state,
        redirect_uri: redirectUri,
      }),
    });
    if (res.ok && res.data?.data?.access_token) {
      this.setToken(res.data.data.access_token, true);
      if (res.data.data.expires_in) {
        this.setIdleTimeoutSeconds(res.data.data.expires_in);
      }
      this.recordActivity(true);
    }
    return res;
  }

  async request(endpoint, options = {}) {
    const url = endpoint.startsWith('http') || endpoint.startsWith('/health')
      ? endpoint
      : `${API_BASE}${endpoint.startsWith('/') ? endpoint : '/' + endpoint}`;

    const isAuthEndpoint =
      endpoint.includes('/auth/login') ||
      endpoint.includes('/auth/refresh') ||
      endpoint.includes('/auth/sso') ||
      endpoint.includes('/auth/initialize-admin');

    if (!isAuthEndpoint && this.token) {
      if (this.isSessionIdleExpired()) {
        this.notifySessionExpired('idle_timeout');
        return {
          ok: false,
          status: 401,
          data: { detail: 'Session expired due to inactivity.' },
        };
      }
      const expMs = this.getTokenExpiryMs();
      if (expMs && expMs - Date.now() < 120000) {
        await this.refreshAccessToken();
      }
    }

    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    if (this.token && !headers['Authorization']) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const trackLoader = !options._isRetry && this._shouldTrackGlobalLoader(endpoint, options);
    if (trackLoader) {
      this.activeRequests += 1;
      this._notifyLoading();
    }

    try {
      const response = await fetch(url, {
        ...options,
        credentials: 'include',
        headers,
      });

      if (response.status === 401 && !isAuthEndpoint) {
        if (!options._isRetry && this.token && !this.isSessionIdleExpired()) {
          const refreshed = await this.refreshAccessToken();
          if (refreshed) {
            return this.request(endpoint, { ...options, _isRetry: true });
          }
        }
        if (this.token && !options._skipTokenClear) {
          this.notifySessionExpired('unauthorized');
        }
      }

      const contentType = response.headers.get('content-type') || '';
      const rawText = await response.text();
      let data = null;
      if (contentType.includes('application/json') && rawText && rawText.trim().length > 0) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { detail: rawText };
        }
      } else {
        data = rawText || null;
      }

      return {
        ok: response.ok,
        status: response.status,
        data,
      };
    } catch (err) {
      const msg = err?.message || 'Network connection error';
      console.warn(`API request to ${url} failed:`, err);
      return {
        ok: false,
        status: 0,
        error: msg,
        data: { detail: msg },
      };
    } finally {
      if (trackLoader) {
        this.activeRequests = Math.max(0, this.activeRequests - 1);
        this._notifyLoading();
      }
    }
  }

  get(endpoint, params = null) {
    if (!params || Object.keys(params).length === 0) return this.request(endpoint);
    const q = new URLSearchParams(params).toString();
    return this.request(`${endpoint}${q ? `?${q}` : ''}`);
  }

  post(endpoint, body = undefined, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'POST',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  put(endpoint, body = undefined, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'PUT',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  patch(endpoint, body = undefined, options = {}) {
    return this.request(endpoint, {
      ...options,
      method: 'PATCH',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  del(endpoint, options = {}) {
    return this.request(endpoint, { ...options, method: 'DELETE' });
  }

  // ==========================================================================
  // 1. AUTHENTICATION & ACCESS CONTROL
  // ==========================================================================
  async getSystemStatus() {
    return this.request('/auth/system-status');
  }

  async initializeAdmin({ email, password, full_name }) {
    const res = await this.request('/auth/initialize-admin', {
      method: 'POST',
      body: JSON.stringify({
        email: (email || '').trim().toLowerCase(),
        password: (password || '').trim(),
        full_name: (full_name || '').trim(),
      }),
    });
    if (res.ok && res.data && res.data.success && res.data.data?.access_token) {
      this.setToken(res.data.data.access_token);
      this.recordActivity(true);
      this.setIdleTimeoutSeconds(res.data.data.idle_timeout_seconds || 900);
    }
    return res;
  }

  async login(email, password, rememberMe = true) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPass = (password || '').trim();

    const res = await this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: cleanEmail, password: cleanPass }),
    });

    if (res.ok && res.data && res.data.success && res.data.data?.access_token) {
      this.setToken(res.data.data.access_token, rememberMe);
      if (res.data.data.expires_in) {
        this.setIdleTimeoutSeconds(res.data.data.expires_in);
      }
      this.recordActivity(true);
    }
    return res;
  }

  async registerUser({ email, password, full_name, role_name }) {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email: (email || '').trim().toLowerCase(),
        password: (password || '').trim(),
        full_name: (full_name || '').trim(),
        role_name: (role_name || '').trim(),
      }),
    });
  }

  async getAuthRoles() {
    return this.request('/auth/roles');
  }

  async logout() {
    try {
      await this.request('/auth/logout', { method: 'POST' });
    } catch (e) {}
    this.setToken(null);
    this.disconnectWebSocket();
  }

  async getMe() {
    return this.request('/auth/me');
  }

  async updateMyDesignTheme(ui_design_theme) {
    return this.put('/auth/me/design-theme', { ui_design_theme });
  }

  async getChangePasswordCaptcha() {
    return this.request('/auth/captcha');
  }

  async changePassword(payload) {
    return this.request('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // ==========================================================================
  // 2. SYSTEM DIAGNOSTICS & PROBES
  // ==========================================================================
  async getHealth() {
    return this.request('/health');
  }

  async ping() {
    return this.request('/ping');
  }

  // ==========================================================================
  // 3. SHIPMENTS & MENDIX INGESTION
  // ==========================================================================
  async getShipments(params = {}) {
    const query = { ...params };
    if (query.limit && !query.page_size) {
      query.page_size = query.limit;
      delete query.limit;
    }
    const q = new URLSearchParams(query).toString();
    return this.request(`/shipments${q ? '?' + q : ''}`);
  }

  async createShipment(payload) {
    return this.request('/shipments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getShipment(id) {
    return this.request(`/shipments/${id}`);
  }

  async getShipmentRoutePath(id) {
    return this.request(`/shipments/${id}/route-path`);
  }

  async updateShipment(id, payload) {
    return this.request(`/shipments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async assignShipmentResources(id, payload) {
    return this.request(`/shipments/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async syncMendixShipment(trackingRef) {
    return this.request(`/shipments/sync/${trackingRef}`, { method: 'POST' });
  }

  async updateShipmentStatus(id, newStatus, notes = '', actualDelivery = null) {
    const body = { status: newStatus };
    if (notes) body.notes = notes;
    if (actualDelivery) body.actual_delivery = actualDelivery;
    return this.request(`/shipments/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  // ==========================================================================
  // 4. TRACKING & MILESTONES
  // ==========================================================================
  async getTrackingTimeline(shipmentId) {
    return this.request(`/tracking/${shipmentId}/timeline`);
  }

  async getLatestTracking(shipmentId) {
    return this.request(`/tracking/${shipmentId}/latest`);
  }

  async postTrackingEvent(shipmentId, eventData) {
    return this.request(`/tracking/${shipmentId}/events`, {
      method: 'POST',
      body: JSON.stringify(eventData),
    });
  }

  // ==========================================================================
  // 5. EXCEPTION MANAGEMENT & SLA
  // ==========================================================================
  async getExceptions(params = {}) {
    const query = { ...params };
    if (query.limit && !query.page_size) {
      query.page_size = query.limit;
      delete query.limit;
    }
    const q = new URLSearchParams(query).toString();
    return this.request(`/exceptions${q ? '?' + q : ''}`);
  }

  async getException(id) {
    return this.request(`/exceptions/${id}`);
  }

  async globalSearch(query, scope = 'ALL', limit = 8) {
    return this.request(`/search?q=${encodeURIComponent(query)}&scope=${encodeURIComponent(scope)}&limit=${limit}`);
  }

  async getAllowedExceptionTypes(shipmentId) {
    return this.request(`/exceptions/allowed-types?shipment_id=${encodeURIComponent(shipmentId)}`);
  }

  async createException(payload) {
    return this.request('/exceptions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateExceptionStatus(id, payload) {
    return this.request(`/exceptions/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async assignException(id, payload) {
    return this.request(`/exceptions/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async escalateException(id, payload = {}) {
    return this.request(`/exceptions/${id}/escalate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async resolveException(id, payload = {}) {
    return this.request(`/exceptions/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async closeException(id, payload = {}) {
    return this.request(`/exceptions/${id}/close`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async recordQualityClearance(id, payload = {}) {
    return this.request(`/exceptions/${id}/quality-clearance`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async acknowledgeException(id, remarks = '') {
    return this.request(`/exceptions/${id}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({ remarks }),
    });
  }

  async reopenException(id, expectation) {
    return this.request(`/exceptions/${id}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ expectation, reason: expectation }),
    });
  }

  async failRecoveryPlan(planId, payload) {
    return this.request(`/recovery/${planId}/fail`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async verifyExceptionResolution(id, payload = { verified: true }) {
    return this.request(`/exceptions/${id}/verify-resolution`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async listRecoveryActions(planId) {
    return this.request(`/recovery/${planId}/actions`);
  }

  async createRecoveryAction(planId, payload) {
    return this.request(`/recovery/${planId}/actions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async transitionRecoveryAction(actionId, payload) {
    return this.request(`/recovery/actions/${actionId}/transition`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async detectAnomalies(shipmentId) {
    return this.request(`/exceptions/detect-anomalies/${shipmentId}`, { method: 'POST' });
  }

  // ==========================================================================
  // 6. FINANCIAL & CUSTOMER IMPACT ANALYSIS
  // ==========================================================================
  async assessImpact(exceptionId) {
    return this.request(`/impact/assess/${exceptionId}`, { method: 'POST' });
  }

  async getImpactForException(exceptionId) {
    return this.request(`/impact/exception/${exceptionId}`);
  }

  async getImpactSummaryStats() {
    return this.request('/impact/summary/stats');
  }

  // ==========================================================================
  // 7. AI DIAGNOSTICS (LOCAL OLLAMA / GEMMA 2)
  // ==========================================================================
  async analyzeRootCause(exceptionId) {
    return this.request(`/ai/root-cause/${exceptionId}`, { method: 'POST' });
  }

  async recommendRecovery(exceptionId) {
    return this.request(`/ai/recommend-recovery/${exceptionId}`, { method: 'POST' });
  }

  async draftCustomerAdvisory(exceptionId, payload = {}) {
    return this.request(`/ai/draft-communication/${exceptionId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async askCsAiAssistant(payload) {
    return this.request('/ai/cs-assistant', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async streamCsAiAssistant(payload, { onMeta, onToken, onDone, onError, signal } = {}) {
    const doFetch = async () => fetch(`${API_BASE}/ai/cs-assistant/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(payload),
      signal,
    });

    let res = await doFetch();
    if (res.status === 401) {
      const refreshed = await this.refreshAccessToken();
      if (refreshed) {
        res = await doFetch();
      }
    }

    if (!res.ok || !res.body) {
      const errText = await res.text().catch(() => '');
      return { ok: false, status: res.status, error: errText || `Stream failed (${res.status})` };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let donePayload = null;
    let streamError = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          let evt;
          try {
            evt = JSON.parse(jsonStr);
          } catch {
            continue;
          }
          if (evt.type === 'meta') {
            if (onMeta) onMeta(evt);
          } else if (evt.type === 'token') {
            if (onToken && typeof evt.content === 'string') onToken(evt.content);
          } else if (evt.type === 'done') {
            donePayload = evt;
            if (onDone) onDone(evt);
          } else if (evt.type === 'error') {
            streamError = evt.message || 'Streaming error';
            if (onError) onError(streamError);
          }
        }
      }
    }

    if (streamError) {
      return { ok: false, error: streamError };
    }
    return { ok: true, data: donePayload };
  }

  async getSupportTickets(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/ai/support-tickets${q ? '?' + q : ''}`);
  }

  async createSupportTicket(payload) {
    return this.request('/ai/support-tickets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateSupportTicket(ticketId, payload) {
    return this.request(`/ai/support-tickets/${ticketId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  // ==========================================================================
  // 8. CARRIER RECOVERY OPERATIONS & TENDERS
  // ==========================================================================
  async getRecoveryPlans(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/recovery${q ? '?' + q : ''}`);
  }

  async getRecoveryPlan(planId) {
    return this.request(`/recovery/${planId}`);
  }

  async createRecoveryPlan(planData) {
    return this.request('/recovery', {
      method: 'POST',
      body: JSON.stringify(planData),
    });
  }

  async requestCarrierProposal(planId) {
    return this.request(`/recovery/${planId}/request-carrier`, { method: 'POST' });
  }

  async dispatchRecovery(planId, payload = {}) {
    return this.request(`/recovery/${planId}/dispatch`, {
      method: 'POST',
      body: JSON.stringify({
        driver_name: payload.driver_name || 'Marcus Vance',
        driver_phone: payload.driver_phone || '+1 (555) 234-5678',
        vehicle_plate: payload.vehicle_plate || 'TX-492-RFR',
        dispatch_notes: payload.dispatch_notes || 'Expedited relief transit dispatched via portal.',
      }),
    });
  }

  async respondToCarrierProposal(planId, payload) {
    return this.request(`/recovery/${planId}/carrier-respond`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async submitCounterProposal(planId, payload) {
    return this.request(`/recovery/${planId}/counter-proposal`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async requestAlternativeProposal(planId, payload) {
    return this.request(`/recovery/${planId}/request-alternative`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async smartProposeRecovery(payload) {
    return this.request('/recovery/smart-propose', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async reviseAlternativeProposal(planId, payload) {
    return this.request(`/recovery/${planId}/revise-alternative`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getAiSolutionPackage(exceptionId, payload = {}) {
    return this.request(`/ai/solution-package/${exceptionId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async startShipment(shipmentId) {
    return this.request(`/shipments/${shipmentId}/start`, { method: 'POST' });
  }

  async respondToAssignment(shipmentId, { accept = true, reason = '' }) {
    return this.request(`/shipments/${shipmentId}/assignment-response`, {
      method: 'POST',
      body: JSON.stringify({ accept, reason }),
    });
  }

  async confirmWarehousePrep(shipmentId, payload = {}) {
    return this.request(`/shipments/${shipmentId}/warehouse-prepare`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async confirmPickup(shipmentId, notes = '') {
    return this.request(`/shipments/${shipmentId}/confirm-pickup`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
  }

  async confirmArrival(shipmentId, notes = '') {
    return this.request(`/shipments/${shipmentId}/confirm-arrival`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
  }

  async closeShipment(shipmentId, notes = '') {
    return this.request(`/shipments/${shipmentId}/close`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
  }

  async recommendExceptionAction(exceptionId, payload) {
    return this.request(`/exceptions/${exceptionId}/recommend`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async acceptExceptionSolution(exceptionId, solutionNotes = null) {
    return this.request(`/exceptions/${exceptionId}/accept`, {
      method: 'POST',
      body: JSON.stringify(solutionNotes ? { solution_notes: solutionNotes } : {}),
    });
  }

  async addExceptionComment(exceptionId, payload) {
    return this.request(`/exceptions/${exceptionId}/comments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getSchedules(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/schedules${q ? '?' + q : ''}`);
  }

  async createSchedule(payload) {
    return this.request('/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateSchedule(scheduleId, payload) {
    return this.request(`/schedules/${scheduleId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async getAccountSecurity() {
    return this.request('/auth/account-security');
  }

  async requestRecoveryEmailOtp(recoveryEmail) {
    return this.request('/auth/recovery-email/request-otp', {
      method: 'POST',
      body: JSON.stringify({ recovery_email: recoveryEmail }),
    });
  }

  async verifyRecoveryEmailOtp(otp) {
    return this.request('/auth/recovery-email/verify', {
      method: 'POST',
      body: JSON.stringify({ otp }),
    });
  }

  async removeRecoveryEmail() {
    return this.request('/auth/recovery-email', { method: 'DELETE' });
  }

  async sendDiagnosisSolutionEmail(exceptionId, payload) {
    return this.request(`/ai/send-solution-email/${exceptionId}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async completeRecovery(planId, payload = {}) {
    return this.request(`/recovery/${planId}/complete`, {
      method: 'POST',
      body: JSON.stringify({
        completion_notes: payload.completion_notes || 'Cargo transfer verified and payload secured.',
        resolve_exception: payload.resolve_exception ?? true,
      }),
    });
  }

  async cancelRecovery(planId, reason = 'Cancelled by control tower operator') {
    const q = new URLSearchParams({ reason }).toString();
    return this.request(`/recovery/${planId}/cancel?${q}`, { method: 'POST' });
  }

  // ==========================================================================
  // 9. CLAIMS & SLA SETTLEMENT ENGINE (Phase 18)
  // ==========================================================================
  async getClaims(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/claims${q ? '?' + q : ''}`);
  }

  async getClaimsSummary() {
    return this.request('/claims/summary');
  }

  async createClaimFromException(exceptionId) {
    return this.request('/claims/auto-from-exception', {
      method: 'POST',
      body: JSON.stringify({ exception_id: exceptionId }),
    });
  }

  async settleClaim(claimId, payload = {}) {
    return this.request(`/claims/${claimId}/settle`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async disputeClaim(claimId, payload = {}) {
    return this.request(`/claims/${claimId}/dispute`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async exportClaimsCsv() {
    return this.request('/claims/export/csv');
  }

  // ==========================================================================
  // 10. GEOFENCING & DYNAMIC CORRIDORS (Phase 19)
  // ==========================================================================
  async getGeofences(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/geofences${q ? '?' + q : ''}`);
  }

  async evaluateGeofence(telemetryData) {
    return this.request('/geofences/evaluate', {
      method: 'POST',
      body: JSON.stringify(telemetryData),
    });
  }

  async createCircularGeofence(data) {
    return this.request('/geofences/circle', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async createPolygonGeofence(data) {
    return this.request('/geofences/polygon', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // ==========================================================================
  // 11. ELECTRONIC PROOF OF DELIVERY & OTP (Phase 17)
  // ==========================================================================
  async generateDeliveryOTP(shipmentId) {
    // Both aliases supported by backend
    return this.request(`/deliveries/shipments/${shipmentId}/otp/generate`, {
      method: 'POST',
    });
  }

  async confirmDeliveryPOD(shipmentIdOrPayload, maybePayload) {
    const shipmentId = maybePayload ? shipmentIdOrPayload : (shipmentIdOrPayload?.shipment_id || 'SHP-9821');
    const body = maybePayload || shipmentIdOrPayload;
    return this.request(`/deliveries/shipments/${shipmentId}/pod`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async getDeliveryHistory(shipmentId) {
    return this.request(`/deliveries/shipments/${shipmentId}/history`);
  }

  // ==========================================================================
  // 12. CRYPTOGRAPHIC AUDIT TRAIL (Phase 14)
  // ==========================================================================
  async getAuditLogs(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/audit/logs${q ? '?' + q : ''}`);
  }

  async verifyAuditChain() {
    return this.request('/audit/verify');
  }

  async exportAuditCsv() {
    return this.request('/audit/export/compliance-csv');
  }

  // ==========================================================================
  // 13. OPERATIONAL ANALYTICS & SCORECARDS
  // ==========================================================================
  _buildAnalyticsQuery(params = {}) {
    const qs = new URLSearchParams();
    if (params?.period && params.period !== 'all') qs.set('period', params.period);
    if (params?.start_date) qs.set('start_date', params.start_date);
    if (params?.end_date) qs.set('end_date', params.end_date);
    const s = qs.toString();
    return s ? `?${s}` : '';
  }

  async getCarrierPerformance(params = {}) {
    return this.request(`/analytics/carrier-performance${this._buildAnalyticsQuery(params)}`);
  }

  async getFinancialExposure(params = {}) {
    return this.request(`/analytics/financial-exposure${this._buildAnalyticsQuery(params)}`);
  }

  async getRootCauseDistribution(params = {}) {
    return this.request(`/analytics/root-cause-distribution${this._buildAnalyticsQuery(params)}`);
  }

  async getSlaCompliance(params = {}) {
    return this.request(`/analytics/sla-compliance${this._buildAnalyticsQuery(params)}`);
  }

  async exportExceptionsCsv(params = {}) {
    return this.request(`/analytics/export/exceptions-csv${this._buildAnalyticsQuery(params)}`);
  }

  // ==========================================================================
  // 14. MULTI-CHANNEL NOTIFICATIONS
  // ==========================================================================
  async getNotifications(params = {}) {
    const qs = new URLSearchParams();
    qs.set('page', String(params?.page || 1));
    qs.set('page_size', String(params?.pageSize || 20));
    if (params?.status) qs.set('status', params.status);
    if (params?.channel) qs.set('channel', params.channel);
    if (params?.priority) qs.set('priority', params.priority);
    if (params?.category) qs.set('category', params.category);
    if (params?.readState) qs.set('read_state', params.readState);
    if (params?.actionRequired !== undefined && params?.actionRequired !== null) {
      qs.set('action_required', String(params.actionRequired));
    }
    if (params?.search) qs.set('search', params.search);
    if (params?.dateFrom) qs.set('date_from', params.dateFrom);
    if (params?.dateTo) qs.set('date_to', params.dateTo);
    return this.request(`/notifications?${qs.toString()}`);
  }

  async markNotificationRead(id) {
    return this.request(`/notifications/${id}/read`, { method: 'PATCH' });
  }

  async markNotificationUnread(id) {
    return this.request(`/notifications/${id}/unread`, { method: 'PATCH' });
  }

  async archiveNotification(id) {
    return this.request(`/notifications/${id}/archive`, { method: 'PATCH' });
  }

  async markAllNotificationsRead() {
    return this.request('/notifications/mark-all-read', { method: 'POST' });
  }

  async getNotificationPreferences() {
    return this.request('/notifications/preferences');
  }

  async updateNotificationPreferences(payload) {
    return this.request('/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async getNotificationWsTicket() {
    return this.request('/notifications/ws-ticket', { method: 'POST' });
  }

  // Phase 9: Notification Administration & Gateway Enhancement
  async getAdminNotificationStats() {
    return this.request('/notifications/admin/stats');
  }

  async getAdminDeliveries(page = 1, pageSize = 20, statusFilter = '') {
    const qs = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (statusFilter) qs.set('delivery_status', statusFilter);
    return this.request(`/notifications/admin/deliveries?${qs.toString()}`);
  }

  async getDeadLetters(replayStatus = '') {
    const qs = replayStatus ? `?replay_status=${encodeURIComponent(replayStatus)}` : '';
    return this.request(`/notifications/dead-letters${qs}`);
  }

  async replayDeadLetter(id, notes = '') {
    const qs = notes ? `?notes=${encodeURIComponent(notes)}` : '';
    return this.request(`/notifications/dead-letters/${id}/replay${qs}`, { method: 'POST' });
  }

  async getNotificationTemplates() {
    return this.request('/notifications/admin/templates');
  }

  async createNotificationTemplate(payload) {
    return this.request('/notifications/admin/templates', { method: 'POST', body: JSON.stringify(payload) });
  }

  async publishNotificationTemplate(id) {
    return this.request(`/notifications/admin/templates/${id}/publish`, { method: 'POST' });
  }

  async restoreNotificationTemplate(id) {
    return this.request(`/notifications/admin/templates/${id}/restore`, { method: 'POST' });
  }

  async previewNotificationTemplate(payload) {
    return this.request('/notifications/admin/templates/preview', { method: 'POST', body: JSON.stringify(payload) });
  }

  async getEscalationPolicies() {
    return this.request('/notifications/admin/escalation-policies');
  }

  async updateEscalationPolicy(id, payload) {
    return this.request(`/notifications/admin/escalation-policies/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  }

  async previewBroadcastAudience(payload) {
    return this.request('/notifications/admin/broadcast/preview', { method: 'POST', body: JSON.stringify(payload) });
  }

  async sendAdminBroadcast(payload) {
    return this.request('/notifications/admin/broadcast', { method: 'POST', body: JSON.stringify(payload) });
  }

  // ==========================================================================
  // 15. SYSTEM ADMIN DATABASE CONFIGURATION (ENCRYPTED AT REST)
  // ==========================================================================
  async getDatabaseConfig() {
    return this.request('/system/database-config');
  }

  async testDatabaseConfig(payload) {
    return this.request('/system/database-config/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateDatabaseConfig(payload) {
    return this.request('/system/database-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async getAiConfig() {
    return this.request('/system/ai-config');
  }

  async testAiConfig(payload) {
    return this.request('/system/ai-config/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateAiConfig(payload) {
    return this.request('/system/ai-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  // ==========================================================================
  // 16. USER-WISE COMMUNICATION & AI HISTORY
  // ==========================================================================
  async getUserCommunicationHistory(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/ai/communication-history${q ? '?' + q : ''}`);
  }

  async saveUserCommunicationHistory(payload) {
    return this.request('/ai/communication-history', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getChatSessions() {
    return this.request('/ai/chat-sessions');
  }

  async getChatSessionMessages(sessionId) {
    return this.request(`/ai/chat-sessions/${encodeURIComponent(sessionId)}`);
  }

  async broadcastAlert(payload) {
    return this.request('/notifications/broadcast', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // ==========================================================================
  // SMTP GATEWAY CONFIGURATION & ACTION-BASED EMAIL TRIGGERS
  // ==========================================================================
  async getEmailConfig() {
    return this.request('/notifications/email-config');
  }

  async updateEmailConfig(payload) {
    return this.request('/notifications/email-config', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async sendTestEmail(payload) {
    return this.request('/notifications/email-config/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getActionEmailRules() {
    return this.request('/notifications/action-rules');
  }

  async updateActionEmailRule(ruleId, payload) {
    return this.request(`/notifications/action-rules/${ruleId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  // ==========================================================================
  // 15. ENTERPRISE USERS & RBAC GOVERNANCE
  // ==========================================================================
  async getUsers(params = {}) {
    const query = { ...params };
    if (query.limit && !query.page_size) {
      query.page_size = query.limit;
      delete query.limit;
    }
    const q = new URLSearchParams(query).toString();
    return this.request(`/users${q ? '?' + q : ''}`);
  }

  async createUser(payload) {
    return this.request('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async createCarrierAccount(payload) {
    return this.request('/users/carrier-account', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateUserStatus(userId, isActive) {
    return this.request(`/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: isActive }),
    });
  }

  async updateUser(userId, payload) {
    return this.request(`/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async deleteUser(userId) {
    return this.request(`/users/${userId}`, {
      method: 'DELETE',
    });
  }

  async resetUserPassword(userId, newPassword) {
    return this.request(`/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ new_password: newPassword }),
    });
  }

  async getRoles() {
    return this.request('/roles');
  }

  async getPermissions() {
    return this.request('/roles/permissions');
  }

  // ==========================================================================
  // 16. WEBHOOKS & UNIVERSAL CONVERSION PIPELINE
  // ==========================================================================
  async ingestWebhook(payload, source = null, eventType = null) {
    return this.request('/webhooks/ingest', {
      method: 'POST',
      body: JSON.stringify({ payload, source, event_type: eventType }),
    });
  }

  async simulateWebhook(simulationType = 'sensor_telemetry', trackingNumber = null, extra = {}) {
    const params = {
      simulation_type: simulationType,
      ...(trackingNumber ? { tracking_number: trackingNumber } : {}),
    };
    if (extra && extra.temperature !== undefined && extra.temperature !== '') params.temperature = extra.temperature;
    if (extra && extra.latitude !== undefined && extra.latitude !== '') params.latitude = extra.latitude;
    if (extra && extra.longitude !== undefined && extra.longitude !== '') params.longitude = extra.longitude;
    const q = new URLSearchParams(params).toString();
    return this.request(`/webhooks/simulate?${q}`, { method: 'POST' });
  }

  async sendWebhookPayload(endpointPath = '/webhooks/telemetry', payload = {}) {
    return this.request(endpointPath, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getMockWebhookSink() {
    return this.request('/mock/webhook-sink');
  }

  async clearMockWebhookSink() {
    return this.request('/mock/webhook-sink', { method: 'DELETE' });
  }

  async getWebhookHistory(limit = 20) {
    return this.request(`/webhooks/history?limit=${limit}`);
  }

  // ==========================================================================
  // 16B. FLEET RESOURCES & SLA RULES (PostgreSQL)
  // ==========================================================================
  async getResources(params = {}) {
    const q = new URLSearchParams(params).toString();
    return this.request(`/resources${q ? `?${q}` : ''}`);
  }

  async createResource(payload) {
    return this.request('/resources', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateResource(id, payload) {
    return this.request(`/resources/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async deleteResource(id) {
    return this.request(`/resources/${id}`, {
      method: 'DELETE',
    });
  }

  async getSlaRules(params = {}) {
    return this.get('/sla-rules', params);
  }

  async resolveSlaRule(params = {}) {
    return this.get('/sla-rules/resolve', params);
  }

  async createSlaRule(payload) {
    return this.post('/sla-rules', payload);
  }

  async batchCreateSlaRules(rules) {
    return this.post('/sla-rules/batch', { rules });
  }

  async extractSlaRag(file, selectedModes = ['Ground'], carrierCode = '') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('selected_modes', Array.isArray(selectedModes) ? selectedModes.join(',') : String(selectedModes || 'Ground'));
    if (carrierCode) {
      formData.append('carrier_code', carrierCode);
    }
    try {
      const res = await fetch(`${API_BASE}/sla-rules/extract-rag`, {
        method: 'POST',
        credentials: 'include',
        headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
        body: formData,
      });
      const data = await res.json();
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, error: err.message };
    }
  }

  async extractSlaRagStream(file, selectedModes = ['Ground'], carrierCode = '', { onProgress, onDone, onError } = {}) {
    const buildFormData = () => {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('selected_modes', Array.isArray(selectedModes) ? selectedModes.join(',') : String(selectedModes || 'Ground'));
      if (carrierCode) fd.append('carrier_code', carrierCode);
      return fd;
    };

    const doFetch = async () => fetch(`${API_BASE}/sla-rules/extract-rag/stream`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'text/event-stream',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: buildFormData(),
    });

    try {
      let res = await doFetch();
      if (res.status === 401) {
        const refreshed = await this.refreshAccessToken();
        if (refreshed) res = await doFetch();
      }
      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        return { ok: false, status: res.status, error: errText || `Stream failed (${res.status})` };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let donePayload = null;
      let streamError = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        for (const frame of frames) {
          for (const rawLine of frame.split('\n')) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            let evt;
            try {
              evt = JSON.parse(jsonStr);
            } catch {
              continue;
            }
            if (evt.type === 'progress') {
              if (onProgress) onProgress(evt);
            } else if (evt.type === 'done') {
              donePayload = evt;
              if (onDone) onDone(evt);
            } else if (evt.type === 'error') {
              streamError = evt.message || 'SLA extraction failed.';
              if (onError) onError(streamError);
            }
          }
        }
      }

      if (streamError) return { ok: false, status: 500, error: streamError };
      return { ok: true, status: 200, data: donePayload };
    } catch (err) {
      return { ok: false, status: 0, error: err?.message || 'Network error during SLA extraction stream.' };
    }
  }

  async askSlaRag(payload) {
    return this.post('/sla-rules/ask-rag', payload);
  }

  async updateSlaRule(id, payload) {
    return this.patch(`/sla-rules/${id}`, payload);
  }

  async approveSlaRule(id) {
    return this.post(`/sla-rules/${id}/approve`, {});
  }

  async updateRegionalPreferences(payload) {
    return this.request('/auth/me/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async resolveLocation(payload) {
    return this.post('/finance/resolve-location', payload);
  }

  async getExchangeRates() {
    return this.get('/finance/exchange-rates');
  }

  async upsertExchangeRate(payload) {
    return this.post('/finance/exchange-rates', payload);
  }

  async convertCurrency(payload) {
    return this.post('/finance/convert', payload);
  }

  async getRegionalRates() {
    return this.get('/finance/regional-rates');
  }

  async upsertRegionalRate(payload) {
    return this.post('/finance/regional-rates', payload);
  }

  async runIntelligenceAnalysis(exceptionId) {
    return this.post(`/intelligence/analyze/${exceptionId}`, {});
  }

  async submitAnalysisFeedback(exceptionId, payload) {
    return this.post(`/intelligence/feedback/${exceptionId}`, payload);
  }

  async getDatasetReadiness() {
    return this.get('/intelligence/dataset-readiness');
  }

  async getIntelligenceMetrics() {
    return this.get('/intelligence/metrics');
  }

  async deleteSlaRule(id) {
    return this.del(`/sla-rules/${id}`);
  }

  // ==========================================================================
  // 16C. REUSABLE ENTITY DOCUMENTS (SLA, Compliance, Shipments, Exceptions)
  // ==========================================================================
  async getDocuments(params = {}) {
    return this.get('/documents', params);
  }

  async uploadDocument(file, { entity_type = 'carrier', entity_id, document_type = 'OTHER', valid_until = '' }) {
    const form = new FormData();
    form.append('file', file);
    form.append('entity_type', entity_type);
    form.append('entity_id', entity_id);
    form.append('document_type', document_type);
    if (valid_until) form.append('valid_until', valid_until);

    const token = this.getToken();
    try {
      const res = await fetch(`${API_BASE}/documents/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const data = await res.json();
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      return { ok: false, status: 0, error: err.message };
    }
  }

  async linkDocument(docId, payload) {
    return this.patch(`/documents/${docId}/link`, payload);
  }

  async renewDocument(docId, validUntil = '2028-12-31') {
    return this.patch(`/documents/${docId}/renew`, { valid_until: validUntil });
  }

  async deleteDocument(docId) {
    return this.del(`/documents/${docId}`);
  }

  async fetchDocumentBlob(docId, mode = 'preview') {
    const token = this.getToken();
    try {
      const res = await fetch(`${API_BASE}/documents/${docId}/${mode}`, {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        return { ok: false, status: res.status };
      }
      const blob = await res.blob();
      return { ok: true, status: res.status, blob, contentType: res.headers.get('content-type') || blob.type };
    } catch (err) {
      return { ok: false, status: 0, error: err.message };
    }
  }

  async getAllTrackingEvents(limit = 100) {
    return this.request(`/tracking/events?limit=${limit}`);
  }

  // ==========================================================================
  // 17. BIDIRECTIONAL WEBSOCKET PUB/SUB STREAMING
  // ==========================================================================
  async connectWebSocket(onMessage, onStatusChange) {
    if (onMessage) this.wsListeners.add(onMessage);
    if (onStatusChange) this.wsStatusListeners.add(onStatusChange);

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (onStatusChange && this.ws.readyState === WebSocket.OPEN) {
        onStatusChange('connected');
      }
      return;
    }

    if (!this.token) {
      this.token =
        localStorage.getItem('BRIDGES_ACCESS_TOKEN') ||
        sessionStorage.getItem('BRIDGES_ACCESS_TOKEN');
    }

    if (!this.token) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const isPort3000 = window.location.port === '3000';
    const host = isPort3000 ? '127.0.0.1:8000' : window.location.host;
    const tokenParam = this.token ? `?token=${encodeURIComponent(this.token)}` : '';
    const wsUrl = `${protocol}//${host}/api/v1/ws/stream${tokenParam}`;

    try {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this._stopPollingFallback();
        this.notifyWsStatus('connected');
        this.wsChannels.forEach((ch) => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ action: 'subscribe', channel: ch }));
          }
        });
        if (this.wsReconnectTimer) {
          clearTimeout(this.wsReconnectTimer);
          this.wsReconnectTimer = null;
        }

        if (this.pingInterval) clearInterval(this.pingInterval);
        this.pingInterval = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ action: 'ping', timestamp: Date.now() }));
          }
        }, 20000);
      };

      this.ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          this.wsListeners.forEach((fn) => fn(parsed));
        } catch (e) {
          this.wsListeners.forEach((fn) => fn(event.data));
        }
      };

      this.ws.onerror = () => {
        this.notifyWsStatus('error');
        this._startPollingFallback();
      };

      this.ws.onclose = () => {
        this.notifyWsStatus('disconnected');
        if (this.pingInterval) {
          clearInterval(this.pingInterval);
          this.pingInterval = null;
        }
        this.ws = null;
        this._startPollingFallback();
        if (!this.wsReconnectTimer) {
          this.wsReconnectTimer = setTimeout(() => {
            this.wsReconnectTimer = null;
            this.connectWebSocket();
          }, 4000);
        }
      };
    } catch (err) {
      console.warn('WebSocket connection error:', err);
      this.notifyWsStatus('error');
    }
  }

  _startPollingFallback() {
    if (this.wsPollInterval || this.wsListeners.size === 0) return;
    this.wsPollInterval = setInterval(() => {
      if (this.wsListeners.size === 0) {
        this._stopPollingFallback();
        return;
      }
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        const payload = { type: 'POLL_SYNC', source: 'polling_fallback', timestamp: Date.now() };
        this.wsListeners.forEach((cb) => {
          try { cb(payload); } catch { /* ignore listener errors */ }
        });
      }
    }, 20000);
  }

  _stopPollingFallback() {
    if (this.wsPollInterval) {
      clearInterval(this.wsPollInterval);
      this.wsPollInterval = null;
    }
  }

  disconnectWebSocket() {
    this._stopPollingFallback();
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.notifyWsStatus('disconnected');
  }

  notifyWsStatus(status) {
    this.wsStatusListeners.forEach((fn) => fn(status));
  }

  subscribeWebSocket(onMessage, onStatusChange) {
    if (onMessage) this.wsListeners.add(onMessage);
    if (onStatusChange) this.wsStatusListeners.add(onStatusChange);
    this.connectWebSocket();
    if (onStatusChange && this.ws && this.ws.readyState === WebSocket.OPEN) {
      onStatusChange('connected');
    }
    return () => {
      if (onMessage) this.wsListeners.delete(onMessage);
      if (onStatusChange) this.wsStatusListeners.delete(onStatusChange);
    };
  }

  subscribeWsChannel(channel) {
    if (!channel) return;
    this.wsChannels.add(channel);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: 'subscribe', channel }));
    }
  }

  unsubscribeWsChannel(channel) {
    if (!channel) return;
    this.wsChannels.delete(channel);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: 'unsubscribe', channel }));
    }
  }

  sendWsGpsPing(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ action: 'gps_ping', ...payload }));
      return true;
    }
    return false;
  }

  isWebSocketConnected() {
    return !!(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  // ==========================================================================
  // 13. DYNAMIC INTEGRATIONS & OPERATIONAL RULES
  // ==========================================================================
  async getIntegrationPresets() {
    return this.request('/system/integrations/presets');
  }

  async getIntegrations() {
    return this.request('/system/integrations');
  }

  async createIntegration(payload) {
    return this.request('/system/integrations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateIntegration(id, payload) {
    return this.request(`/system/integrations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async deleteIntegration(id) {
    return this.request(`/system/integrations/${id}`, { method: 'DELETE' });
  }

  async saveIntegrationMapping(id, mapping) {
    return this.request(`/system/integrations/${id}/mappings`, {
      method: 'PUT',
      body: JSON.stringify(mapping),
    });
  }

  async testIntegrationConnection(id) {
    return this.request(`/system/integrations/${id}/test`, { method: 'POST' });
  }

  async testPayloadTransform(payload) {
    return this.request('/system/integrations/test-transform', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async sendDynamicWebhookTest(slug, payload) {
    return this.request(`/webhooks/dynamic/${slug}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getOperationalRules() {
    return this.request('/system/rules');
  }

  async updateOperationalRules(rulesMap) {
    return this.request('/system/rules', {
      method: 'PUT',
      body: JSON.stringify({ rules: rulesMap }),
    });
  }

  async resetOperationalRules() {
    return this.request('/system/rules/reset', { method: 'POST' });
  }
}

export const api = new ApiService();
export default api;
