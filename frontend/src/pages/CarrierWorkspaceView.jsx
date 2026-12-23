import React, { useState, useEffect, useCallback, useRef } from 'react';
import L from 'leaflet';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
import SLACountdownTimer from '../components/common/SLACountdownTimer';
import { formatCurrency, normalizeCurrencyText } from '../utils/formatters';
import {
  RefreshCw,
  Package,
  AlertOctagon,
  Clock,
  CheckCircle2,
  XCircle,
  MapPin,
  Calendar,
  Truck,
  Users,
  Upload,
  Send,
  FileText,
  Filter,
  Plus,
  Eye,
  Edit2,
  Navigation,
  UserCheck,
  Radio,
  Play,
  Shield,
  MessageSquare,
  History,
} from 'lucide-react';
import api from '../services/api';
import { isValidEmail, isValidLatLng } from '../utils/validators';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const CARRIER_TRANSPORT_MODE_OPTIONS = [
  { mode: 'ground', value: 'ROAD', label: 'Road Freight (FTL / LTL)' },
  { mode: 'air', value: 'AIR', label: 'Air Cargo (Express / Cold-Chain)' },
  { mode: 'water', value: 'OCEAN', label: 'Ocean / Sea Freight' },
];

export default function CarrierWorkspaceView({ onNavigate, currentView }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [recoveryPlans, setRecoveryPlans] = useState([]);
  const [shipments, setShipments] = useState([]);
  const [exceptions, setExceptions] = useState([]);
  const [trackingEvents, setTrackingEvents] = useState([]);
  const [resources, setResources] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [slaRules, setSlaRules] = useState([]);
  const [schedules, setSchedules] = useState([]);

  // Schedule, Exception Action & Account Security states
  const [scheduleModalTarget, setScheduleModalTarget] = useState(null);
  const [scheduleForm, setScheduleForm] = useState({
    schedule_date: '',
    start_time: '09:00',
    expected_completion_time: '11:00',
    activity_type: 'DELIVERY_DISPATCH',
    assigned_person: '',
    description: '',
    remarks: '',
  });
  const [excActionModal, setExcActionModal] = useState(null);
  const [excActionForm, setExcActionForm] = useState({
    target_status: 'IN_PROGRESS',
    comment: '',
    evidence_urls: '',
    root_cause: '',
  });
  const [excHistoryModal, setExcHistoryModal] = useState(null);
  const [excAnalysisModal, setExcAnalysisModal] = useState(null);
  const [excAltModal, setExcAltModal] = useState(null);
  const [excAltReason, setExcAltReason] = useState('');
  const [excProvideSolModal, setExcProvideSolModal] = useState(null);
  const [excProvideSolText, setExcProvideSolText] = useState('');
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [accountSecurity, setAccountSecurity] = useState(null);
  const [recoveryEmailInput, setRecoveryEmailInput] = useState('');
  const [recoveryOtpInput, setRecoveryOtpInput] = useState('');
  const [recoveryOtpSent, setRecoveryOtpSent] = useState(false);
  const [recoveryPreviewOtp, setRecoveryPreviewOtp] = useState('');

  // Assignment Requests state
  const [requestFilter, setRequestFilter] = useState('ALL');
  const [rejectModalPlan, setRejectModalPlan] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [counterModalPlan, setCounterModalPlan] = useState(null);
  const [counterForm, setCounterForm] = useState({
    proposed_strategy: 'VEHICLE_REPLACEMENT',
    target_recipient: 'DRIVER',
    recipient_email: '',
    driver_name: '',
    vehicle_plate: '',
    solution_notes: '',
  });
  const [altModalPlan, setAltModalPlan] = useState(null);
  const [altForm, setAltForm] = useState({ reason: '', preferred_strategy: '' });
  const [detailsModalPlan, setDetailsModalPlan] = useState(null);
  const [historyModalPlan, setHistoryModalPlan] = useState(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  // My Shipments state
  const [shipmentCategoryFilter, setShipmentCategoryFilter] = useState('ALL'); // ALL | REGULAR | RECOVERY
  const [shipmentStatusFilter, setShipmentStatusFilter] = useState('ALL'); // ALL | ASSIGNED | IN_TRANSIT | DELIVERED
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [editingShipment, setEditingShipment] = useState(null);
  const [viewShipment, setViewShipment] = useState(null);
  const [assignModalShipment, setAssignModalShipment] = useState(null);
  const [assignForm, setAssignForm] = useState({ vehicle_id: '', driver_id: '' });
  const [submittingAssign, setSubmittingAssign] = useState(false);
  const [submittingManual, setSubmittingManual] = useState(false);
  const [manualForm, setManualForm] = useState({
    tracking_number: '',
    customer: '',
    customer_email: '',
    commodity: '',
    origin_city: '',
    destination_city: '',
    transport_mode: 'ROAD',
    pickup_time_planned: '',
    estimated_delivery: '',
  });

  // Live GPS Tracking state
  const [gpsShipmentId, setGpsShipmentId] = useState('');
  const [gpsTimeline, setGpsTimeline] = useState([]);
  const [gpsLat, setGpsLat] = useState('');
  const [gpsLng, setGpsLng] = useState('');
  const [gpsLocation, setGpsLocation] = useState('');
  const [gpsEventCode, setGpsEventCode] = useState('GPS_PING');
  const [gpsNotes, setGpsNotes] = useState('');
  const [sendingGps, setSendingGps] = useState(false);
  const [autoGps, setAutoGps] = useState(false);
  const [wsStatus, setWsStatus] = useState(api.isWebSocketConnected() ? 'connected' : 'disconnected');
  const gpsMapRef = useRef(null);
  const gpsMapInstanceRef = useRef(null);

  // Disruption Reporting state
  const [disruptionForm, setDisruptionForm] = useState({
    shipmentRef: '',
    disruptionType: 'Vehicle Breakdown',
    severity: 'HIGH',
    currentLocation: '',
    details: '',
    notifyControlTower: true,
    attachments: [],
  });
  const [detectingLocation, setDetectingLocation] = useState(false);

  const handleDetectCurrentLocation = () => {
    if (!navigator?.geolocation) {
      showToast('Browser geolocation is not supported on this device.', 'warning');
      return;
    }
    setDetectingLocation(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        let locLabel = `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`
          );
          if (resp.ok) {
            const geo = await resp.json();
            const addr = geo?.address || {};
            const parts = [
              addr.road || addr.suburb || addr.neighbourhood,
              addr.city || addr.town || addr.village || addr.county,
              addr.state,
              addr.country_code ? String(addr.country_code).toUpperCase() : '',
            ].filter(Boolean);
            if (parts.length > 0) {
              locLabel = `${parts.join(', ')} (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
            } else if (geo?.display_name) {
              locLabel = geo.display_name.split(',').slice(0, 3).join(',').trim();
            }
          }
        } catch {
          // Fallback to raw coordinates if reverse geocoding is unavailable
        } finally {
          setDisruptionForm((prev) => ({ ...prev, currentLocation: locLabel }));
          setDetectingLocation(false);
          showToast('Current location detected and populated.', 'success');
        }
      },
      (err) => {
        setDetectingLocation(false);
        showToast(err?.message || 'Unable to fetch current GPS location. Please allow location access.', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  // Activity History tab
  const [historyTab, setHistoryTab] = useState('assignments'); // assignments | decisions | fleet | execution
  const [selectedRouteByPlan, setSelectedRouteByPlan] = useState({});

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    try {
      const [recRes, shipRes, excRes, evtRes, resRes, audRes, slaRes, schRes] = await Promise.allSettled([
        api.getRecoveryPlans({ page_size: 100 }),
        api.getShipments({ page_size: 100 }),
        api.getExceptions({ page_size: 100 }),
        api.getAllTrackingEvents(100),
        api.getResources(),
        api.getAuditLogs({ page_size: 100 }),
        api.getSlaRules(),
        api.getSchedules({ limit: 100 }),
      ]);

      if (recRes.status === 'fulfilled' && recRes.value?.ok) {
        const items = recRes.value.data?.data?.items || recRes.value.data?.data || [];
        setRecoveryPlans(Array.isArray(items) ? items : []);
      }
      let ownShipmentIds = new Set();
      if (shipRes.status === 'fulfilled' && shipRes.value?.ok) {
        const items = shipRes.value.data?.data?.items || shipRes.value.data?.data || [];
        const shipList = Array.isArray(items) ? items : [];
        setShipments(shipList);
        ownShipmentIds = new Set(shipList.map((s) => String(s.id)));
      }
      if (excRes.status === 'fulfilled' && excRes.value?.ok) {
        const items = excRes.value.data?.data?.items || excRes.value.data?.data || [];
        const rawList = Array.isArray(items) ? items : [];
        const fullNameLower = (user?.full_name || '').trim().toLowerCase();
        const namePrefix = fullNameLower.includes('(') ? fullNameLower.split('(')[0].trim() : fullNameLower;
        const scopedList = rawList.filter((ex) => {
          if (ownShipmentIds.size > 0 && ex.shipment_id && ownShipmentIds.has(String(ex.shipment_id))) return true;
          const cCode = (ex.shipment?.carrier_code || ex.carrier_code || '').trim().toLowerCase();
          const cName = (ex.shipment?.carrier_name || ex.carrier_name || '').trim().toLowerCase();
          if (namePrefix && (cName === namePrefix || cName === fullNameLower || cCode === namePrefix)) return true;
          return ownShipmentIds.size === 0 && !cCode && !cName;
        });
        setExceptions(scopedList);
      }
      if (evtRes.status === 'fulfilled' && evtRes.value?.ok) {
        const items = evtRes.value.data?.data?.items || evtRes.value.data?.data || [];
        setTrackingEvents(Array.isArray(items) ? items : []);
      }
      if (resRes.status === 'fulfilled' && resRes.value?.ok) {
        const items = resRes.value.data?.data || [];
        setResources(Array.isArray(items) ? items : []);
      }
      if (audRes.status === 'fulfilled' && audRes.value?.ok) {
        const items = audRes.value.data?.data?.items || audRes.value.data?.data || [];
        setAuditLogs(Array.isArray(items) ? items : []);
      }
      if (slaRes.status === 'fulfilled' && slaRes.value?.ok) {
        const items = slaRes.value.data?.data || [];
        setSlaRules(Array.isArray(items) ? items : []);
      }
      if (schRes.status === 'fulfilled' && schRes.value?.ok) {
        const items = schRes.value.data?.data || [];
        setSchedules(Array.isArray(items) ? items : []);
      }
    } catch (err) {
      console.warn('Error loading carrier workspace data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspaceData();
    setPage(1);
  }, [currentView, loadWorkspaceData]);

  // Resolve current logged-in carrier identity, modes, and scoped shipments/assets
  const userEmailLower = (user?.email || '').trim().toLowerCase();
  const userNameLower = (user?.name || '').trim().toLowerCase();
  const carrierRecords = resources.filter((r) => r.type === 'Carrier');
  const matchedCarrier =
    carrierRecords.find((r) => userEmailLower && (r.plate_number || '').trim().toLowerCase() === userEmailLower) ||
    carrierRecords.find((r) => userNameLower && (r.carrier_name || r.model || '').trim().toLowerCase() === userNameLower) ||
    null;

  const currentCarrierCode = matchedCarrier?.carrier_id || matchedCarrier?.resource_code || 'CARRIER-01';
  const currentCarrierName = matchedCarrier?.carrier_name || matchedCarrier?.model || user?.name || 'Carrier Partner';
  const carrierModes = (matchedCarrier?.category || '')
    .split(',')
    .map((m) => m.trim().toLowerCase())
    .filter(Boolean);
  const allowedModes =
    carrierModes.length > 0
      ? CARRIER_TRANSPORT_MODE_OPTIONS.filter((opt) =>
          carrierModes.some((m) => m === opt.mode || (opt.mode === 'water' && m === 'sea'))
        )
      : CARRIER_TRANSPORT_MODE_OPTIONS;
  const effectiveAllowedModes = allowedModes.length > 0 ? allowedModes : CARRIER_TRANSPORT_MODE_OPTIONS;

  const carrierScopedShipments = matchedCarrier
    ? shipments.filter((s) => {
        const sCode = (s.carrier_code || '').trim().toLowerCase();
        const sName = (s.carrier_name || '').trim().toLowerCase();
        return (
          (currentCarrierCode && sCode === currentCarrierCode.trim().toLowerCase()) ||
          (currentCarrierName && sName === currentCarrierName.trim().toLowerCase())
        );
      })
    : shipments;

  const carrierOwnedFleet = resources.filter((r) => {
    if (r.type !== 'Vehicle' && r.type !== 'Driver') return false;
    if (!matchedCarrier) return true;
    const rCid = (r.carrier_id || '').trim().toLowerCase();
    const rCname = (r.carrier_name || '').trim().toLowerCase();
    return (
      (currentCarrierCode && rCid === currentCarrierCode.trim().toLowerCase()) ||
      (currentCarrierName && rCname === currentCarrierName.trim().toLowerCase())
    );
  });

  // SLA & datetime-local helpers
  const toLocalDateTimeInput = (dt) => {
    if (!dt) return '';
    const d = new Date(dt);
    if (Number.isNaN(d.getTime())) return '';
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };

  const getActiveSlaForMode = (mode) => {
    const active = slaRules.filter((r) => r.is_active !== false);
    if (active.length === 0) return null;
    const modeLow = (mode || '').toLowerCase();
    return (
      active.find((r) => (r.modality || '').toLowerCase() === modeLow) ||
      active.find((r) => (r.modality || '').toLowerCase() === 'all') ||
      active[0]
    );
  };

  const computeSlaEtaLocal = (scheduledLocalStr, mode) => {
    const base = scheduledLocalStr ? new Date(scheduledLocalStr) : new Date();
    if (Number.isNaN(base.getTime())) return '';
    const sla = getActiveSlaForMode(mode);
    const hours = sla?.delivery_deadline_hours ? Number(sla.delivery_deadline_hours) : 24;
    const eta = new Date(base.getTime() + hours * 3600 * 1000);
    return toLocalDateTimeInput(eta);
  };

  // Live GPS Tracking effects
  const loadGpsTimeline = useCallback(async (shpId) => {
    if (!shpId) {
      setGpsTimeline([]);
      return;
    }
    try {
      const res = await api.getTrackingTimeline(shpId);
      if (res.ok && res.data?.data) {
        const raw = res.data.data;
        const evts = Array.isArray(raw) ? raw : (Array.isArray(raw.events) ? raw.events : []);
        setGpsTimeline(evts);
      } else {
        setGpsTimeline([]);
      }
    } catch {
      setGpsTimeline([]);
    }
  }, []);

  useEffect(() => {
    if (currentView !== 'carrier_gps') return;
    if (!gpsShipmentId && carrierScopedShipments.length > 0) {
      const preferred =
        carrierScopedShipments.find((s) => ['ASSIGNED', 'IN_TRANSIT', 'PICKED_UP'].includes((s.status || '').toUpperCase())) ||
        carrierScopedShipments[0];
      if (preferred?.id) setGpsShipmentId(preferred.id);
    }
  }, [currentView, gpsShipmentId, carrierScopedShipments]);

  useEffect(() => {
    if (currentView === 'carrier_gps' && gpsShipmentId) {
      loadGpsTimeline(gpsShipmentId);
    }
  }, [currentView, gpsShipmentId, loadGpsTimeline]);

  useEffect(() => {
    if (currentView !== 'carrier_gps') return;

    const channel = gpsShipmentId ? `telemetry:${gpsShipmentId}` : null;
    if (channel) api.subscribeWsChannel(channel);
    api.subscribeWsChannel('telemetry:all');

    const cleanup = api.subscribeWebSocket(
      (wsEvent) => {
        if (!wsEvent || typeof wsEvent !== 'object') return;
        const evType = wsEvent.event_type;
        const payload = wsEvent.payload || {};

        if (
          (evType === 'TELEMETRY_RECORDED' || evType === 'GPS_PING_ACK') &&
          gpsShipmentId &&
          String(payload.shipment_id) === String(gpsShipmentId)
        ) {
          setGpsTimeline((prev) => {
            const exists = prev.some(
              (item) =>
                (payload.id && item.id === payload.id) ||
                (item.event_timestamp === payload.event_timestamp &&
                  item.latitude === payload.latitude &&
                  item.longitude === payload.longitude)
            );
            if (exists) return prev;
            return [payload, ...prev];
          });
          if (evType === 'GPS_PING_ACK') {
            setSendingGps(false);
            setGpsNotes('');
          }
        } else if (evType === 'GPS_PING_ERROR') {
          setSendingGps(false);
          showToast(payload.message || 'WebSocket GPS ping failed.', 'error');
        }
      },
      (status) => setWsStatus(status)
    );

    return () => {
      cleanup();
      if (channel) api.unsubscribeWsChannel(channel);
    };
  }, [currentView, gpsShipmentId, showToast]);

  useEffect(() => {
    if (currentView !== 'carrier_gps' || !gpsMapRef.current) return;
    if (gpsMapInstanceRef.current) {
      gpsMapInstanceRef.current.remove();
      gpsMapInstanceRef.current = null;
    }

    const coords = gpsTimeline
      .filter((e) => typeof e.latitude === 'number' && typeof e.longitude === 'number')
      .map((e) => [e.latitude, e.longitude, e]);

    const parsedLat = parseFloat(gpsLat);
    const parsedLng = parseFloat(gpsLng);
    const hasInputCoord = !Number.isNaN(parsedLat) && !Number.isNaN(parsedLng);

    const center = coords.length > 0
      ? [coords[0][0], coords[0][1]]
      : hasInputCoord
        ? [parsedLat, parsedLng]
        : [20.2961, 85.8245];

    const map = L.map(gpsMapRef.current, { zoomControl: true }).setView(center, coords.length > 0 || hasInputCoord ? 10 : 5);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    if (coords.length > 0) {
      const latlngs = coords.map((c) => [c[0], c[1]]);
      if (latlngs.length > 1) {
        L.polyline(latlngs, { color: '#0F172A', weight: 3, dashArray: '6 4' }).addTo(map);
      }
      coords.forEach(([lat, lng, evt], idx) => {
        L.circleMarker([lat, lng], {
          radius: idx === 0 ? 8 : 5,
          color: idx === 0 ? '#10B981' : '#3B82F6',
          fillColor: idx === 0 ? '#10B981' : '#3B82F6',
          fillOpacity: 0.9,
        })
          .bindPopup(`<strong>${evt.event_name || evt.event_code || 'GPS Ping'}</strong><br/>${evt.location_name || ''}<br/>${lat.toFixed(5)}, ${lng.toFixed(5)}`)
          .addTo(map);
      });
      if (latlngs.length > 1) {
        map.fitBounds(latlngs, { padding: [30, 30] });
      }
    } else if (hasInputCoord) {
      L.circleMarker([parsedLat, parsedLng], {
        radius: 8,
        color: '#10B981',
        fillColor: '#10B981',
        fillOpacity: 0.9,
      })
        .bindPopup(`Current GPS Pin: ${parsedLat.toFixed(5)}, ${parsedLng.toFixed(5)}`)
        .addTo(map);
    }

    gpsMapInstanceRef.current = map;
    return () => {
      if (gpsMapInstanceRef.current) {
        gpsMapInstanceRef.current.remove();
        gpsMapInstanceRef.current = null;
      }
    };
  }, [currentView, gpsTimeline, gpsLat, gpsLng]);

  const handleCaptureDeviceGps = () => {
    if (!navigator.geolocation) {
      showToast('Browser geolocation is not supported on this device.', 'warning');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLat(pos.coords.latitude.toFixed(6));
        setGpsLng(pos.coords.longitude.toFixed(6));
        showToast('Live device GPS coordinates captured.', 'success');
      },
      () => {
        showToast('Unable to read device GPS. Please allow location permission or enter coordinates manually.', 'warning');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSendGpsPing = async (e, overrideLat = null, overrideLng = null) => {
    if (e) e.preventDefault();
    if (!gpsShipmentId) {
      showToast('Please select a shipment to track.', 'warning');
      return;
    }
    const latNum = overrideLat !== null ? overrideLat : parseFloat(gpsLat);
    const lngNum = overrideLng !== null ? overrideLng : parseFloat(gpsLng);
    if (!isValidLatLng(latNum, lngNum)) {
      showToast('Latitude must be between -90 and 90, and Longitude between -180 and 180.', 'warning');
      return;
    }
    setSendingGps(true);
    try {
      const eventLabels = {
        GPS_PING: 'Live GPS Position Ping',
        PICKUP_SCANNED: 'Picked Up at Origin Hub',
        HUB_ARRIVED: 'Arrived at Transit Hub',
        IN_TRANSIT: 'In Transit Corridor Ping',
        OUT_FOR_DELIVERY: 'Out for Final Delivery',
        DELIVERED: 'Delivered at Destination',
      };
      const payload = {
        shipment_id: gpsShipmentId,
        event_code: gpsEventCode,
        event_name: eventLabels[gpsEventCode] || 'Live GPS Position Ping',
        source: 'GPS_DEVICE',
        latitude: latNum,
        longitude: lngNum,
        location_name: gpsLocation.trim() || `${latNum.toFixed(4)}, ${lngNum.toFixed(4)}`,
        carrier_code: currentCarrierCode,
        notes: gpsNotes.trim() || undefined,
      };
      const sentViaWs = api.sendWsGpsPing(payload);
      if (sentViaWs) {
        showToast('Live GPS ping streamed via WebSocket!', 'success');
        setGpsNotes('');
        setSendingGps(false);
        return;
      }
      const res = await api.postTrackingEvent(gpsShipmentId, payload);
      if (res.ok) {
        showToast('Live GPS ping recorded in PostgreSQL!', 'success');
        setGpsNotes('');
        await loadGpsTimeline(gpsShipmentId);
        await loadWorkspaceData();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to record GPS ping.', 'error');
      }
    } catch {
      showToast('Error sending GPS ping.', 'error');
    } finally {
      setSendingGps(false);
    }
  };

  useEffect(() => {
    if (!autoGps || currentView !== 'carrier_gps' || !gpsShipmentId) return;
    const timer = setInterval(() => {
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition((pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setGpsLat(lat.toFixed(6));
          setGpsLng(lng.toFixed(6));
          handleSendGpsPing(null, lat, lng);
        });
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [autoGps, currentView, gpsShipmentId]);

  // Helper: find matching shipment for a recovery plan
  const getShipmentForPlan = (plan) => {
    if (plan.shipment) return plan.shipment;
    const direct = shipments.find(
      (s) => s.id === plan.shipment_id || s.tracking_number === plan.shipment_ref
    );
    if (direct) return direct;
    const linkedExc = exceptions.find((e) => e.id === plan.exception_id);
    if (linkedExc) {
      return shipments.find((s) => s.id === linkedExc.shipment_id) || linkedExc.shipment || null;
    }
    return null;
  };

  // =========================================================================
  // 1. ASSIGNMENT REQUESTS HANDLERS
  // =========================================================================
  const handleAcceptRequest = async (plan) => {
    setSubmittingAction(true);
    try {
      const linkedExc = exceptions.find((e) => e.id === plan.exception_id);
      const altRoutes = linkedExc?.ai_analysis_report?.route_plan?.alternative_routes || [];
      const chosenId = selectedRouteByPlan[plan.id] || altRoutes.find((r) => r.recommended)?.id || altRoutes[0]?.id;
      const chosenRoute = altRoutes.find((r) => r.id === chosenId);
      const routeNote = chosenRoute
        ? ` Selected Route: ${chosenRoute.route_name} (${chosenRoute.origin} -> ${chosenRoute.destination} via ${chosenRoute.via}).`
        : '';

      const res = await api.respondToCarrierProposal(plan.id, {
        accepted: true,
        carrier_notes: `Carrier accepted recovery proposal from Control Tower.${routeNote}`,
      });
      if (res.ok) {
        showToast('Recovery proposal accepted! Recorded in workflow history.', 'success');
        await loadWorkspaceData();
      } else {
        showToast(res.error || res.data?.detail || 'Could not accept recovery proposal', 'error');
      }
    } catch (e) {
      showToast('Failed to submit acceptance', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectModalPlan) return;
    if (!rejectReason.trim()) {
      showToast('Please provide a reason for rejecting this proposal.', 'error');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.respondToCarrierProposal(rejectModalPlan.id, {
        accepted: false,
        rejection_reason: rejectReason.trim(),
        carrier_notes: rejectReason.trim(),
      });
      if (res.ok) {
        showToast('Recovery proposal rejected with reason logged in history.', 'info');
        setRejectModalPlan(null);
        setRejectReason('');
        await loadWorkspaceData();
      } else {
        showToast(res.error || res.data?.detail || 'Could not reject recovery proposal', 'error');
      }
    } catch (err) {
      showToast('Failed to submit rejection', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSubmitCounterProposal = async (e) => {
    e.preventDefault();
    if (!counterModalPlan) return;
    if (counterForm.solution_notes.trim().length < 3) {
      showToast('Please provide solution notes (at least 3 characters).', 'warning');
      return;
    }
    if (counterForm.recipient_email.trim() && !isValidEmail(counterForm.recipient_email)) {
      showToast('Please enter a valid recipient email address.', 'warning');
      return;
    }
    setSubmittingAction(true);
    try {
      const payload = {
        proposed_strategy: counterForm.proposed_strategy,
        target_recipient: counterForm.target_recipient,
        solution_notes: counterForm.solution_notes.trim(),
        ...(counterForm.recipient_email.trim() ? { recipient_email: counterForm.recipient_email.trim() } : {}),
        ...(counterForm.driver_name.trim() ? { driver_name: counterForm.driver_name.trim() } : {}),
        ...(counterForm.vehicle_plate.trim() ? { vehicle_plate: counterForm.vehicle_plate.trim() } : {}),
      };
      const res = await api.submitCounterProposal(counterModalPlan.id, payload);
      if (res.ok) {
        showToast(`Your solution was sent to ${counterForm.target_recipient} & logged in history!`, 'success');
        setCounterModalPlan(null);
        await loadWorkspaceData();
      } else {
        showToast(res.error || res.data?.detail || 'Failed to submit carrier solution', 'error');
      }
    } catch (err) {
      showToast('Network error submitting carrier solution.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRequestAlternative = async (e) => {
    e.preventDefault();
    if (!altModalPlan) return;
    if (altForm.reason.trim().length < 3) {
      showToast('Please enter a reason (at least 3 characters).', 'warning');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.requestAlternativeProposal(altModalPlan.id, {
        reason: altForm.reason.trim(),
        ...(altForm.preferred_strategy.trim() ? { preferred_strategy: altForm.preferred_strategy.trim() } : {}),
      });
      if (res.ok) {
        showToast('Alternative proposal requested from Control Tower & logged in history.', 'info');
        setAltModalPlan(null);
        setAltForm({ reason: '', preferred_strategy: '' });
        await loadWorkspaceData();
      } else {
        showToast(res.error || res.data?.detail || 'Failed to request alternative proposal', 'error');
      }
    } catch (err) {
      showToast('Network error requesting alternative proposal.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  // =========================================================================
  // 2. DISRUPTION REPORTING HANDLERS
  // =========================================================================
  const handleFileChange = (e) => {
    const files = Array.from(e.target.files || []).map((f) => ({
      name: f.name,
      size: `${Math.max(1, Math.round(f.size / 1024))} KB`,
      type: f.type || 'document',
    }));
    if (files.length > 0) {
      setDisruptionForm((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...files],
      }));
    }
  };

  const handleSubmitDisruption = async (e) => {
    e.preventDefault();
    if (!disruptionForm.shipmentRef.trim() || !disruptionForm.currentLocation.trim() || !disruptionForm.details.trim()) {
      showToast('Please enter shipment reference, current location, and disruption details.', 'error');
      return;
    }
    setSubmittingAction(true);
    try {
      const attachmentNames = disruptionForm.attachments.map((a) => a.name).join(', ');
      const payload = {
        tracking_number: disruptionForm.shipmentRef.trim(),
        event_type: disruptionForm.disruptionType.toUpperCase().replace(/\s+/g, '_'),
        severity: disruptionForm.severity,
        location: disruptionForm.currentLocation.trim(),
        description: `${disruptionForm.details.trim()}${attachmentNames ? ` [Attachments: ${attachmentNames}]` : ''}`,
        source: 'CARRIER_PORTAL',
      };

      const res = await api.ingestWebhook(payload, 'CARRIER_PORTAL', payload.event_type);

      if (disruptionForm.notifyControlTower) {
        await api.broadcastAlert({
          title: `Carrier Disruption: ${disruptionForm.disruptionType} (${disruptionForm.shipmentRef.trim()})`,
          message: `Location: ${disruptionForm.currentLocation.trim()} — ${disruptionForm.details.trim()}`,
          priority: disruptionForm.severity,
          channel: 'IN_APP',
        });
      }

      if (res.ok) {
        showToast('Disruption reported and Control Tower notified.', 'success');
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to report disruption.', 'error');
      }

      setDisruptionForm({
        shipmentRef: '',
        disruptionType: 'Vehicle Breakdown',
        severity: 'HIGH',
        currentLocation: '',
        details: '',
        notifyControlTower: true,
        attachments: [],
      });
      await loadWorkspaceData();
    } catch (err) {
      showToast('Error reporting disruption', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleStartShipment = async (s) => {
    setSubmittingAction(true);
    try {
      const res = await api.startShipment(s.id);
      if (res.ok) {
        showToast(`Shipment ${s.tracking_number || s.external_reference} started and moved to IN-TRANSIT.`, 'success');
        await loadWorkspaceData();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Unable to start shipment.', 'error');
      }
    } catch (err) {
      showToast('Network error starting shipment.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const openScheduleModal = (shipment, exception = null) => {
    const today = new Date().toISOString().slice(0, 10);
    setScheduleForm({
      schedule_date: today,
      start_time: '09:00',
      expected_completion_time: '12:00',
      activity_type: exception ? 'EXCEPTION_MITIGATION' : 'DELIVERY_DISPATCH',
      assigned_person: user?.name || '',
      description: exception ? `Mitigate exception: ${exception.exception_type || exception.title || ''}` : '',
      remarks: '',
    });
    setScheduleModalTarget({
      shipment_id: shipment?.id || exception?.shipment_id || '',
      exception_id: exception?.id || '',
      label: shipment?.tracking_number || shipment?.external_reference || exception?.exception_type || 'Shipment',
    });
  };

  const handleCreateSchedule = async (e) => {
    e.preventDefault();
    if (!scheduleModalTarget?.shipment_id || !scheduleForm.schedule_date) {
      showToast('Please select a shipment and schedule date.', 'error');
      return;
    }
    if (scheduleForm.start_time && scheduleForm.expected_completion_time && scheduleForm.expected_completion_time <= scheduleForm.start_time) {
      showToast('Expected completion time must be after start time.', 'warning');
      return;
    }
    const personName = (scheduleForm.assigned_person || user?.name || 'Carrier Dispatcher').trim();
    if (personName.length < 2) {
      showToast('Assigned person name must be at least 2 characters.', 'warning');
      return;
    }
    setSubmittingAction(true);
    try {
      const payload = {
        shipment_id: scheduleModalTarget.shipment_id,
        exception_id: scheduleModalTarget.exception_id || null,
        schedule_date: scheduleForm.schedule_date,
        start_time: scheduleForm.start_time,
        expected_completion_time: scheduleForm.expected_completion_time,
        activity_type: scheduleForm.activity_type,
        assigned_person_name: (scheduleForm.assigned_person || user?.name || 'Carrier Dispatcher').trim(),
        description: scheduleForm.description || null,
        remarks: scheduleForm.remarks || null,
      };
      const res = await api.createSchedule(payload);
      if (res.ok) {
        showToast('Operational activity scheduled.', 'success');
        setScheduleModalTarget(null);
        await loadWorkspaceData();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to create schedule.', 'error');
      }
    } catch (err) {
      showToast('Error creating schedule.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleUpdateScheduleStatus = async (scheduleId, status) => {
    try {
      const res = await api.updateSchedule(scheduleId, { status });
      if (res.ok) {
        showToast(`Schedule marked ${status}.`, 'success');
        await loadWorkspaceData();
      } else {
        showToast(res.data?.error?.message || 'Failed to update schedule.', 'error');
      }
    } catch (err) {
      showToast('Error updating schedule.', 'error');
    }
  };

  const handleSubmitExceptionAction = async (e) => {
    e.preventDefault();
    if (!excActionModal?.exception) return;
    setSubmittingAction(true);
    try {
      const evidenceList = excActionForm.evidence_urls
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      let res;
      if (excActionModal.mode === 'resolve') {
        res = await api.resolveException(excActionModal.exception.id, {
          root_cause: excActionForm.root_cause || excActionModal.exception.root_cause || 'Resolved by carrier after corrective action',
          resolution_notes: excActionForm.comment,
          evidence_urls: evidenceList,
        });
      } else {
        res = await api.addExceptionComment(excActionModal.exception.id, {
          comment: excActionForm.comment,
          evidence_urls: evidenceList,
          target_status: excActionForm.target_status || null,
        });
      }
      if (res.ok) {
        showToast(excActionModal.mode === 'resolve' ? 'Exception resolution confirmed.' : 'Exception progress & evidence recorded.', 'success');
        setExcActionModal(null);
        await loadWorkspaceData();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to update exception.', 'error');
      }
    } catch (err) {
      showToast('Error updating exception.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const openSecurityModal = async () => {
    setSecurityModalOpen(true);
    setRecoveryOtpSent(false);
    setRecoveryOtpInput('');
    setRecoveryPreviewOtp('');
    try {
      const res = await api.getAccountSecurity();
      if (res.ok && res.data?.data) {
        setAccountSecurity(res.data.data);
        setRecoveryEmailInput(res.data.data.recovery_email || '');
      }
    } catch (err) {
      console.warn('Could not load account security settings', err);
    }
  };

  const handleRequestRecoveryOtp = async (e) => {
    e.preventDefault();
    if (!isValidEmail(recoveryEmailInput)) {
      showToast('Please enter a valid recovery email address.', 'warning');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.requestRecoveryEmailOtp(recoveryEmailInput);
      if (res.ok) {
        setRecoveryOtpSent(true);
        const preview = res.data?.data?.otp_preview || '';
        setRecoveryPreviewOtp(preview);
        showToast(res.data?.message || 'Verification OTP dispatched.', 'success');
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to send OTP.', 'error');
      }
    } catch (err) {
      showToast('Error requesting recovery OTP.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleVerifyRecoveryOtp = async (e) => {
    e.preventDefault();
    setSubmittingAction(true);
    try {
      const res = await api.verifyRecoveryEmailOtp(recoveryOtpInput);
      if (res.ok) {
        showToast('Recovery email verified!', 'success');
        setRecoveryOtpSent(false);
        setRecoveryOtpInput('');
        setRecoveryPreviewOtp('');
        const secRes = await api.getAccountSecurity();
        if (secRes.ok && secRes.data?.data) setAccountSecurity(secRes.data.data);
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Invalid or expired OTP.', 'error');
      }
    } catch (err) {
      showToast('Error verifying OTP.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRemoveRecoveryEmail = async () => {
    setSubmittingAction(true);
    try {
      const res = await api.removeRecoveryEmail();
      if (res.ok) {
        showToast('Recovery email removed.', 'info');
        setRecoveryEmailInput('');
        setRecoveryOtpSent(false);
        const secRes = await api.getAccountSecurity();
        if (secRes.ok && secRes.data?.data) setAccountSecurity(secRes.data.data);
      }
    } catch (err) {
      showToast('Error removing recovery email.', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const renderScheduledActivitiesSection = () => (
    <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0F172A' }}>Scheduled Operational Activities</h2>
          <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748B' }}>
            Track dispatch windows, mitigation tasks, and completion status linked to your shipments and exceptions.
          </p>
        </div>
        {carrierScopedShipments.some((s) => !['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes((s.status || '').toUpperCase())) && (
          <button
            type="button"
            onClick={() => {
              const preTransit = carrierScopedShipments.find((s) => !['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes((s.status || '').toUpperCase()));
              if (preTransit) openScheduleModal(preTransit, null);
            }}
            style={{ padding: '7px 14px', borderRadius: 7, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Calendar size={14} />
            <span>Schedule Activity</span>
          </button>
        )}
      </div>
      {schedules.length === 0 ? (
        <div style={{ padding: 24, textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
          No operational activities scheduled yet.
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: 12 }}>
          {schedules.map((sch) => (
            <div key={sch.id} style={{ padding: '12px 14px', borderRadius: 10, border: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#0F172A' }}>{(sch.activity_type || 'ACTIVITY').replace(/_/g, ' ')}</span>
                <StatusBadge status={(sch.status || 'SCHEDULED').toLowerCase()} />
              </div>
              <div style={{ fontSize: 11.5, color: '#475569' }}>
                <strong>Date:</strong> {sch.schedule_date} &bull; <strong>Window:</strong> {sch.start_time} – {sch.expected_completion_time}
              </div>
              {(sch.assigned_person_name || sch.assigned_person) && (
                <div style={{ fontSize: 11.5, color: '#475569' }}><strong>Assigned:</strong> {sch.assigned_person_name || sch.assigned_person}</div>
              )}
              {sch.description && (
                <div style={{ fontSize: 11.5, color: '#334155' }}>{sch.description}</div>
              )}
              {['SCHEDULED', 'IN_PROGRESS'].includes((sch.status || '').toUpperCase()) && (
                <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                  {(sch.status || '').toUpperCase() === 'SCHEDULED' && (
                    <button type="button" onClick={() => handleUpdateScheduleStatus(sch.id, 'IN_PROGRESS')} style={{ padding: '4px 10px', borderRadius: 5, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#1D4ED8', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                      Start
                    </button>
                  )}
                  <button type="button" onClick={() => handleUpdateScheduleStatus(sch.id, 'COMPLETED')} style={{ padding: '4px 10px', borderRadius: 5, border: '1px solid #BBF7D0', background: '#F0FDF4', color: '#166534', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                    Complete
                  </button>
                  <button type="button" onClick={() => handleUpdateScheduleStatus(sch.id, 'CANCELLED')} style={{ padding: '4px 10px', borderRadius: 5, border: '1px solid #FECACA', background: '#FEF2F2', color: '#B91C1C', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                    Cancel
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderScheduleAndSecurityModals = () => (
    <>
      <Modal
        isOpen={!!scheduleModalTarget}
        onClose={() => setScheduleModalTarget(null)}
        title={`Schedule Operational Activity — ${scheduleModalTarget?.label || ''}`}
        maxWidth="500px"
      >
        <form onSubmit={handleCreateSchedule} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Shipment *</label>
            <select
              required
              value={scheduleModalTarget?.shipment_id || ''}
              onChange={(e) => setScheduleModalTarget((prev) => ({ ...prev, shipment_id: e.target.value }))}
              style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              {carrierScopedShipments.map((s) => (
                <option key={s.id} value={s.id}>{s.tracking_number || s.external_reference} ({s.origin} → {s.destination})</option>
              ))}
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Date *</label>
              <input type="date" required value={scheduleForm.schedule_date} onChange={(e) => setScheduleForm({ ...scheduleForm, schedule_date: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Start Time *</label>
              <input type="time" required value={scheduleForm.start_time} onChange={(e) => setScheduleForm({ ...scheduleForm, start_time: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>End Time *</label>
              <input type="time" required value={scheduleForm.expected_completion_time} onChange={(e) => setScheduleForm({ ...scheduleForm, expected_completion_time: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Activity Type *</label>
              <select value={scheduleForm.activity_type} onChange={(e) => setScheduleForm({ ...scheduleForm, activity_type: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                <option value="DELIVERY_DISPATCH">Delivery Dispatch</option>
                <option value="EXCEPTION_MITIGATION">Exception Mitigation</option>
                <option value="COLD_CHAIN_INSPECTION">Cold-Chain Inspection</option>
                <option value="VEHICLE_HANDOVER">Vehicle Handover</option>
                <option value="CUSTOMER_CALLBACK">Customer Callback</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Assigned Person</label>
              <input type="text" placeholder="Driver or dispatcher name" value={scheduleForm.assigned_person} onChange={(e) => setScheduleForm({ ...scheduleForm, assigned_person: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Description &amp; Instructions</label>
            <textarea rows={2} value={scheduleForm.description} onChange={(e) => setScheduleForm({ ...scheduleForm, description: e.target.value })} placeholder="Operational instructions..." style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={() => setScheduleModalTarget(null)} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
            <button type="submit" disabled={submittingAction} style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Save Schedule</button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!excActionModal}
        onClose={() => setExcActionModal(null)}
        title={excActionModal?.mode === 'resolve' ? 'Confirm & Resolve Exception' : 'Update Exception Progress & Evidence'}
        maxWidth="500px"
      >
        <form onSubmit={handleSubmitExceptionAction} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {excActionModal?.exception?.recommended_action && (
            <div style={{ background: '#EFF6FF', borderLeft: '3px solid #2563EB', padding: '8px 10px', borderRadius: 6, fontSize: 12, color: '#1E3A8A' }}>
              <strong>Analyst Recommendation:</strong> {excActionModal.exception.recommended_action}
            </div>
          )}
          {excActionModal?.mode === 'progress' && (
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Workflow Status</label>
              <select value={excActionForm.target_status} onChange={(e) => setExcActionForm({ ...excActionForm, target_status: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                <option value="IN_PROGRESS">In Progress (Recovery Execution)</option>
                <option value="UNDER_VERIFICATION">Under Verification (Ready for Control Tower Check)</option>
                <option value="AWAITING_CARRIER_RESPONSE">Awaiting Carrier Response</option>
              </select>
            </div>
          )}
          {excActionModal?.mode === 'resolve' && (
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Root Cause Confirmed *</label>
              <input type="text" required value={excActionForm.root_cause} onChange={(e) => setExcActionForm({ ...excActionForm, root_cause: e.target.value })} placeholder="Confirmed operational root cause..." style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
            </div>
          )}
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              {excActionModal?.mode === 'resolve' ? 'Resolution Remarks & Confirmation *' : 'Action / Progress Comments *'}
            </label>
            <textarea required rows={3} value={excActionForm.comment} onChange={(e) => setExcActionForm({ ...excActionForm, comment: e.target.value })} placeholder="Describe corrective action performed and confirmation details..." style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Supporting Evidence URLs (comma or newline separated)</label>
            <textarea rows={2} value={excActionForm.evidence_urls} onChange={(e) => setExcActionForm({ ...excActionForm, evidence_urls: e.target.value })} placeholder="https://..." style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={() => setExcActionModal(null)} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
            <button type="submit" disabled={submittingAction} style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: excActionModal?.mode === 'resolve' ? '#16A34A' : '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              {excActionModal?.mode === 'resolve' ? 'Confirm & Mark Resolved' : 'Submit Update'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!excHistoryModal}
        onClose={() => setExcHistoryModal(null)}
        title={`Exception Audit History — ${excHistoryModal?.exception_type || ''}`}
        maxWidth="560px"
      >
        {excHistoryModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 380, overflowY: 'auto' }}>
            {(excHistoryModal.audit_logs || []).length === 0 ? (
              <div style={{ fontSize: 12.5, color: '#94A3B8', padding: 12 }}>No audit history recorded yet.</div>
            ) : (
              (excHistoryModal.audit_logs || []).map((lg, idx) => (
                <div key={lg.id || idx} style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px', fontSize: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <strong style={{ color: '#0F172A' }}>{lg.action}</strong>
                    <span style={{ fontSize: 11, color: '#64748B' }}>{lg.created_at ? new Date(lg.created_at).toLocaleString() : ''}</span>
                  </div>
                  {(lg.actor_name || lg.actor_role) && (
                    <div style={{ fontSize: 11, color: '#475569', marginBottom: 3 }}>
                      By: <strong>{lg.actor_name || 'System'}</strong> ({lg.actor_role || 'Role'})
                    </div>
                  )}
                  {lg.comment && <div style={{ color: '#334155' }}>{lg.comment}</div>}
                </div>
              ))
            )}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!excAnalysisModal}
        onClose={() => setExcAnalysisModal(null)}
        title={`Detailed Exception Analysis Report — ${excAnalysisModal?.exception_type || ''}`}
        maxWidth="580px"
      >
        {excAnalysisModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12.5 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div><strong>Severity:</strong> {excAnalysisModal.severity || 'MEDIUM'}</div>
              <div><strong>Status:</strong> {(excAnalysisModal.status || 'OPEN').replace(/_/g, ' ')}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <strong>SLA Deadline:</strong>{' '}
                <span>{excAnalysisModal.sla_breach_at ? new Date(excAnalysisModal.sla_breach_at).toLocaleString() : 'N/A'}</span>
                <SLACountdownTimer
                  inline
                  deadline={excAnalysisModal.sla_breach_at}
                  createdAt={excAnalysisModal.created_at}
                  severity={excAnalysisModal.severity}
                  status={excAnalysisModal.status}
                  isBreached={excAnalysisModal.is_sla_breached}
                  resolvedAt={excAnalysisModal.resolved_at}
                />
              </div>
              <div><strong>Reported:</strong> {excAnalysisModal.created_at ? new Date(excAnalysisModal.created_at).toLocaleString() : 'Recent'}</div>
            </div>
            <div>
              <strong style={{ color: '#0F172A' }}>Issue Description:</strong>
              <div style={{ marginTop: 4, color: '#334155', lineHeight: 1.5 }}>{excAnalysisModal.description || 'No description provided.'}</div>
            </div>
            <div style={{ background: '#FFFBEB', borderLeft: '3px solid #D97706', padding: '10px 12px', borderRadius: 6 }}>
              <strong style={{ color: '#92400E' }}>Control Tower Root Cause Analysis:</strong>
              <div style={{ marginTop: 4, color: '#78350F', lineHeight: 1.5 }}>{excAnalysisModal.root_cause || 'Under investigation by Control Tower Analyst.'}</div>
            </div>
            <div style={{ background: '#EFF6FF', borderLeft: '3px solid #2563EB', padding: '10px 12px', borderRadius: 6 }}>
              <strong style={{ color: '#1E3A8A' }}>Recommended Solution:</strong>
              <div style={{ marginTop: 4, color: '#1E40AF', lineHeight: 1.5 }}>{excAnalysisModal.recommended_action || excAnalysisModal.ai_analysis_report?.primary_summary || 'Awaiting CTA solution proposal.'}</div>
            </div>
            {excAnalysisModal.ai_analysis_report?.route_plan && (
              <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', borderRadius: 8, padding: 12, fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {excAnalysisModal.ai_analysis_report.route_plan.current_route && (
                  <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 6, padding: '8px 10px' }}>
                    <span style={{ fontSize: 9.5, fontWeight: 800, background: '#DC2626', color: '#FFFFFF', padding: '1px 6px', borderRadius: 9999, marginRight: 6 }}>
                      CURRENT ROUTE
                    </span>
                    <strong style={{ color: '#7F1D1D' }}>
                      {excAnalysisModal.ai_analysis_report.route_plan.current_route.origin} &rarr; {excAnalysisModal.ai_analysis_report.route_plan.current_route.destination}
                    </strong>
                    <span style={{ color: '#B91C1C', marginLeft: 6 }}>
                      (At: {excAnalysisModal.ai_analysis_report.route_plan.current_route.current_location})
                    </span>
                  </div>
                )}
                {Array.isArray(excAnalysisModal.ai_analysis_report.route_plan.alternative_routes) && excAnalysisModal.ai_analysis_report.route_plan.alternative_routes.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <strong style={{ color: '#0F172A' }}>Alternative Routes Available:</strong>
                    {excAnalysisModal.ai_analysis_report.route_plan.alternative_routes.map((rt) => (
                      <div key={rt.id} style={{ background: rt.recommended ? '#F0FDF4' : '#FFFFFF', border: `1px solid ${rt.recommended ? '#86EFAC' : '#E2E8F0'}`, borderRadius: 6, padding: '6px 10px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#0F172A' }}>
                          <span>{rt.route_name}{rt.recommended ? ' (Recommended)' : ''}</span>
                          <span style={{ color: '#1E3A8A' }}>+{rt.estimated_additional_hours}h</span>
                        </div>
                        <div style={{ color: '#475569', marginTop: 2 }}>{rt.origin} &rarr; {rt.destination} &bull; {rt.via}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {excAnalysisModal.ai_analysis_report?.shipment_parameters && (
              <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', padding: '10px 12px', borderRadius: 8, fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <div><strong>Tracking #:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.tracking_number || 'N/A'}</div>
                  <div><strong>Route:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.origin_city || 'Origin'} &rarr; {excAnalysisModal.ai_analysis_report.shipment_parameters.destination_city || 'Dest'}</div>
                  <div><strong>Assigned Driver:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.driver_details ? `${excAnalysisModal.ai_analysis_report.shipment_parameters.driver_details.name}${excAnalysisModal.ai_analysis_report.shipment_parameters.driver_details.contact ? ` (${excAnalysisModal.ai_analysis_report.shipment_parameters.driver_details.contact})` : ''}` : 'Not Assigned'}</div>
                  <div><strong>Assigned Vehicle:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.vehicle_details ? `${excAnalysisModal.ai_analysis_report.shipment_parameters.vehicle_details.model || 'Unit'}${excAnalysisModal.ai_analysis_report.shipment_parameters.vehicle_details.plate_number ? ` (${excAnalysisModal.ai_analysis_report.shipment_parameters.vehicle_details.plate_number})` : ''}` : 'Not Assigned'}</div>
                  <div><strong>Est. Delay:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.delay_hours || excAnalysisModal.ai_analysis_report.estimated_recovery_hours || 2} hr(s)</div>
                  <div><strong>Carrier:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.carrier_name || 'N/A'}</div>
                </div>
                {excAnalysisModal.ai_analysis_report.shipment_parameters.delay_reason && (
                  <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 5 }}>
                    <strong>Delay Reason:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.delay_reason}
                  </div>
                )}
                {Array.isArray(excAnalysisModal.ai_analysis_report.shipment_parameters.route_history) && excAnalysisModal.ai_analysis_report.shipment_parameters.route_history.length > 0 && (
                  <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 5 }}>
                    <strong>Route Checkpoints:</strong> {excAnalysisModal.ai_analysis_report.shipment_parameters.route_history.map((ev) => `${ev.event_code}${ev.location ? ` (${ev.location})` : ''}`).join(' → ')}
                  </div>
                )}
              </div>
            )}
            {excAnalysisModal.ai_analysis_report?.financial_impact && (() => {
              const rep = excAnalysisModal.ai_analysis_report;
              const curr = rep.currency || rep.regional_context?.operational_currency || rep.financial_impact?.currency || 'INR';
              return (
                <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', padding: '10px 12px', borderRadius: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12 }}>
                  <div><strong>Cargo at Risk:</strong> {formatCurrency(rep.financial_impact.cargo_at_risk_usd || 0, curr)}</div>
                  <div><strong>SLA Penalty Exposure:</strong> {formatCurrency(rep.financial_impact.sla_penalty_exposure_usd || 0, curr)}</div>
                  <div><strong>Est. Recovery Cost:</strong> {formatCurrency(rep.financial_impact.estimated_recovery_cost_usd || 0, curr)}</div>
                  <div><strong>Total Exposure:</strong> {formatCurrency(rep.financial_impact.total_financial_exposure_usd || 0, curr)}</div>
                </div>
              );
            })()}
            {excAnalysisModal.ai_analysis_report?.alternative_summary && (
              <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', padding: '8px 12px', borderRadius: 6, fontSize: 12, color: '#334155' }}>
                <strong>Alternative Option ({excAnalysisModal.ai_analysis_report.alternative_strategy}):</strong> {excAnalysisModal.ai_analysis_report.alternative_summary} ({formatCurrency(excAnalysisModal.ai_analysis_report.alternative_cost ?? excAnalysisModal.ai_analysis_report.alternative_cost_usd ?? 0, excAnalysisModal.ai_analysis_report.currency || excAnalysisModal.ai_analysis_report.regional_context?.operational_currency || 'INR')})
              </div>
            )}
            {Array.isArray(excAnalysisModal.resolution_evidence) && excAnalysisModal.resolution_evidence.length > 0 && (
              <div>
                <strong>Supporting Evidence:</strong>
                <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                  {excAnalysisModal.resolution_evidence.map((ev, i) => <li key={i}>{ev}</li>)}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!excAltModal}
        onClose={() => { setExcAltModal(null); setExcAltReason(''); }}
        title={`Ask Alternative Solution — ${excAltModal?.exception_type || ''}`}
        maxWidth="480px"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!excAltModal || excAltReason.trim().length < 5) {
              showToast('Please explain why an alternative solution is needed (min 5 chars).', 'warning');
              return;
            }
            setSubmittingAction(true);
            try {
              const r = await api.addExceptionComment(excAltModal.id, {
                comment: `Carrier requested alternative solution: ${excAltReason.trim()}`,
                target_status: 'UNDER_ANALYSIS',
              });
              if (r.ok) {
                showToast('Alternative solution request sent to Control Tower Analyst for re-analysis.', 'info');
                setExcAltModal(null);
                setExcAltReason('');
                await loadWorkspaceData();
              } else {
                showToast(r.data?.error?.message || r.data?.detail || 'Failed to request alternative.', 'error');
              }
            } finally {
              setSubmittingAction(false);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div style={{ fontSize: 12.5, color: '#475569' }}>
            Explain why the proposed solution cannot be executed or what alternative you need from the Control Tower Analyst.
          </div>
          <textarea
            required
            rows={3}
            value={excAltReason}
            onChange={(e) => setExcAltReason(e.target.value)}
            placeholder="e.g., Relief reefer unavailable on NH16 corridor; please approve cross-dock cold storage."
            style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={() => { setExcAltModal(null); setExcAltReason(''); }} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
            <button type="submit" disabled={submittingAction} style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: '#D97706', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Send Request to Control Tower</button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={!!excProvideSolModal}
        onClose={() => { setExcProvideSolModal(null); setExcProvideSolText(''); }}
        title={`Provide Carrier Solution — ${excProvideSolModal?.exception_type || ''}`}
        maxWidth="480px"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!excProvideSolModal || excProvideSolText.trim().length < 5) {
              showToast('Please enter your solution details (min 5 chars).', 'warning');
              return;
            }
            setSubmittingAction(true);
            try {
              const r = await api.acceptExceptionSolution(excProvideSolModal.id, excProvideSolText.trim());
              if (r.ok) {
                showToast('Solution submitted & exception closed. Driver & Customer notified.', 'success');
                setExcProvideSolModal(null);
                setExcProvideSolText('');
                await loadWorkspaceData();
              } else {
                showToast(r.data?.error?.message || r.data?.detail || 'Failed to submit solution.', 'error');
              }
            } finally {
              setSubmittingAction(false);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div style={{ fontSize: 12.5, color: '#475569' }}>
            Enter your corrective solution. Submitting closes this exception, emails the assigned Driver with the issue &amp; solution, and notifies the Customer of the issue &amp; delay time.
          </div>
          <textarea
            required
            rows={3}
            value={excProvideSolText}
            onChange={(e) => setExcProvideSolText(e.target.value)}
            placeholder="e.g., Dispatched standby reefer unit TX-882 and rerouted via NH16 bypass."
            style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={() => { setExcProvideSolModal(null); setExcProvideSolText(''); }} style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Cancel</button>
            <button type="submit" disabled={submittingAction} style={{ padding: '7px 16px', borderRadius: 6, border: 'none', background: '#16A34A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Submit Solution &amp; Close</button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        title="Carrier Account Security & Recovery Email"
        maxWidth="480px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 12.5 }}>
          <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}>
            <div><strong>Primary Login Email:</strong> {accountSecurity?.primary_email || user?.email}</div>
            <div style={{ marginTop: 4 }}>
              <strong>Recovery Email:</strong>{' '}
              {accountSecurity?.recovery_email ? (
                <span>
                  {accountSecurity.recovery_email}{' '}
                  <span style={{ fontWeight: 700, color: accountSecurity.recovery_email_verified ? '#166534' : '#B45309' }}>
                    ({accountSecurity.recovery_email_verified ? 'Verified' : 'Pending OTP'})
                  </span>
                </span>
              ) : 'Not configured'}
            </div>
          </div>

          <form onSubmit={handleRequestRecoveryOtp} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>Add or Update Secondary Recovery Email</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="email" required value={recoveryEmailInput} onChange={(e) => setRecoveryEmailInput(e.target.value)} placeholder="backup-dispatch@carrier.com" style={{ flex: 1, height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
              <button type="submit" disabled={submittingAction} style={{ padding: '0 14px', height: 34, borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Send OTP
              </button>
            </div>
          </form>

          {recoveryOtpSent && (
            <form onSubmit={handleVerifyRecoveryOtp} style={{ display: 'flex', flexDirection: 'column', gap: 8, background: '#EFF6FF', padding: 12, borderRadius: 8, border: '1px solid #BFDBFE' }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: '#1E3A8A' }}>Enter 6-Digit Verification OTP</label>
              {recoveryPreviewOtp && (
                <div style={{ fontSize: 11.5, color: '#1D4ED8' }}>SMTP not active — Demo OTP: <strong>{recoveryPreviewOtp}</strong></div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <input type="text" required value={recoveryOtpInput} onChange={(e) => setRecoveryOtpInput(e.target.value)} placeholder="123456" style={{ flex: 1, height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #93C5FD', fontSize: 12 }} />
                <button type="submit" disabled={submittingAction} style={{ padding: '0 14px', height: 34, borderRadius: 6, border: 'none', background: '#16A34A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  Verify OTP
                </button>
              </div>
            </form>
          )}

          {accountSecurity?.recovery_email && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTop: '1px solid #E2E8F0' }}>
              <button type="button" onClick={handleRemoveRecoveryEmail} style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', color: '#B91C1C', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}>
                Remove Recovery Email
              </button>
              <button type="button" onClick={() => setSecurityModalOpen(false)} style={{ padding: '6px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Close
              </button>
            </div>
          )}
        </div>
      </Modal>
    </>
  );

  // =========================================================================
  // RENDERERS BY VIEW
  // =========================================================================

  // VIEW A: ASSIGNMENT REQUESTS (carrier_requests)
  if (currentView === 'carrier_requests') {
    const filteredRequests = recoveryPlans.filter((p) => {
      const st = (p.status || '').toUpperCase();
      if (requestFilter === 'PENDING') return st === 'REQUESTED' || st === 'PROPOSED' || st === 'PENDING';
      if (requestFilter === 'ACCEPTED') return st === 'ACCEPTED' || st === 'DISPATCHED' || st === 'IN_PROGRESS' || st === 'COMPLETED';
      if (requestFilter === 'REJECTED') return st === 'REJECTED' || st === 'CANCELLED' || st === 'ALTERNATIVE_REQUESTED' || st === 'COUNTER_PROPOSED';
      return true;
    });

    const paginated = filteredRequests.slice((page - 1) * pageSize, page * pageSize);

    return (
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
              Assignment Requests
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
              Review new shipment &amp; recovery requests from Control Tower, inspect cargo &amp; deadlines, and accept or reject with reason.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              onClick={openSecurityModal}
              style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <Shield size={13} />
              <span>Recovery Email</span>
            </button>
            {['ALL', 'PENDING', 'ACCEPTED', 'REJECTED'].map((f) => (
              <button
                key={f}
                onClick={() => { setRequestFilter(f); setPage(1); }}
                style={{
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: requestFilter === f ? '1px solid #0F172A' : '1px solid #CBD5E1',
                  background: requestFilter === f ? '#0F172A' : '#FFFFFF',
                  color: requestFilter === f ? '#FFFFFF' : '#475569',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#64748B', fontSize: 13 }}>Loading assignment requests...</div>
          ) : paginated.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>
              No assignment or recovery requests found in database.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16, alignItems: 'stretch' }}>
              {paginated.map((plan) => {
                const ship = getShipmentForPlan(plan);
                const statusUpper = (plan.status || 'REQUESTED').toUpperCase();
                const isPending = statusUpper === 'REQUESTED' || statusUpper === 'PROPOSED' || statusUpper === 'PENDING';
                const isAccepted = ['DISPATCHED', 'ACCEPTED'].includes(statusUpper);
                const isFailed = ['FAILED', 'REJECTED'].includes(statusUpper);
                const logs = Array.isArray(plan.audit_logs) ? plan.audit_logs : [];
                const linkedExc = exceptions.find((e) => e.id === plan.exception_id);
                const rp = linkedExc?.ai_analysis_report?.route_plan;
                const altRoutes = rp?.alternative_routes || [];
                const activeChoice = selectedRouteByPlan[plan.id] || altRoutes.find((r) => r.recommended)?.id || altRoutes[0]?.id || '';

                const rawInstr = plan.instructions || plan.action_summary || '';
                const altSplit = rawInstr.split(/\n+Alternative Option|\n+Secondary Alternative/i);
                const mainInstr = (altSplit[0] || '').trim();
                const oneLinePreview = mainInstr.replace(/\s+/g, ' ').trim();

                const accentColor = isPending ? '#F59E0B' : isAccepted ? '#10B981' : isFailed ? '#EF4444' : '#94A3B8';

                return (
                  <div
                    key={plan.id}
                    style={{
                      background: '#FFFFFF',
                      padding: '16px 18px',
                      borderRadius: 12,
                      border: '1px solid #E2E8F0',
                      borderTop: `3px solid ${accentColor}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                      minWidth: 0,
                      height: '100%',
                    }}
                  >
                    {/* Slot 1: Top Row (Tracking Ref + Status | Cost + Time) */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 28 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: '#0F172A', background: '#F1F5F9', padding: '3px 8px', borderRadius: 6, fontFamily: 'monospace', border: '1px solid #E2E8F0', whiteSpace: 'nowrap' }}>
                          {ship?.tracking_number || plan.shipment_ref || plan.id?.slice(0, 8)}
                        </span>
                        <StatusBadge status={statusUpper.toLowerCase()} />
                      </div>
                      <span style={{ fontSize: 12, fontWeight: 800, color: '#0F172A', background: '#F8FAFC', padding: '3px 8px', borderRadius: 6, border: '1px solid #E2E8F0', whiteSpace: 'nowrap' }}>
                        {formatCurrency(plan.estimated_cost || 0, ship?.origin_country === 'IN' ? 'INR' : (plan.currency || 'INR'))} <span style={{ fontWeight: 600, color: '#64748B' }}>&bull; {plan.estimated_recovery_hours || 0}h</span>
                      </span>
                    </div>

                    {/* Slot 2: Strategy Title */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 24 }}>
                      <strong style={{ fontSize: 14.5, color: '#0F172A', letterSpacing: '-0.01em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {(plan.plan_type || plan.strategy || 'Recovery Assignment').replace(/_/g, ' ')}
                      </strong>
                      {statusUpper === 'DISPATCHED' && (plan.carrier_notes || '').includes('LOW severity') && (
                        <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 9999, background: '#E0F2FE', color: '#0369A1', whiteSpace: 'nowrap' }}>
                          Auto-Dispatched
                        </span>
                      )}
                    </div>

                    {/* Slot 3: Fixed-Height 3-Line Description */}
                    <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.5, minHeight: 54, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {oneLinePreview || 'Recovery assignment instructions ready for carrier review.'}
                    </div>

                    {/* Slot 4: Uniform Route & Live SLA Box */}
                    <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6, minHeight: 62, justifyContent: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap', fontSize: 11, color: '#475569' }}>
                        <span style={{ fontWeight: 600 }}>
                          {rp?.current_route
                            ? `${rp.current_route.origin} → ${rp.current_route.destination}`
                            : ship?.origin_city && ship?.destination_city
                              ? `${ship.origin_city} → ${ship.destination_city}`
                              : (linkedExc?.exception_type || 'Exception Recovery').replace(/_/g, ' ')}
                        </span>
                        {linkedExc && (
                          <SLACountdownTimer
                            inline
                            deadline={linkedExc.sla_breach_at}
                            createdAt={linkedExc.created_at}
                            severity={linkedExc.severity}
                            status={linkedExc.status}
                            isBreached={linkedExc.is_sla_breached}
                            resolvedAt={linkedExc.resolved_at}
                          />
                        )}
                      </div>

                      {altRoutes.length > 0 ? (
                        isPending ? (
                          <select
                            aria-label="Select Alternative Route"
                            value={activeChoice}
                            onChange={(e) => setSelectedRouteByPlan((prev) => ({ ...prev, [plan.id]: e.target.value }))}
                            style={{ width: '100%', height: 28, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 11, fontWeight: 600, color: '#0F172A' }}
                          >
                            {altRoutes.map((rt) => (
                              <option key={rt.id} value={rt.id}>
                                {rt.route_name} (+{rt.estimated_additional_hours}h)
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div style={{ fontSize: 11, color: '#64748B', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {altRoutes.length} alternative route(s) &bull; see View Details
                          </div>
                        )
                      ) : (
                        <div style={{ fontSize: 11, color: '#64748B' }}>
                          Carrier SLA &amp; dispatch execution tracked
                        </div>
                      )}
                    </div>

                    {/* Slot 5: Aligned Footer (Action Buttons + Utility Row) */}
                    <div style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid #F1F5F9', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {isPending ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <button
                            disabled={submittingAction}
                            onClick={() => handleAcceptRequest(plan)}
                            style={{ width: '100%', height: 34, padding: '0 12px', borderRadius: 7, background: '#16A34A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}
                          >
                            <CheckCircle2 size={14} /> Accept &amp; Send to Driver
                          </button>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                            <button
                              disabled={submittingAction}
                              onClick={() => {
                                setCounterModalPlan(plan);
                                setCounterForm({
                                  proposed_strategy: plan.plan_type || 'VEHICLE_REPLACEMENT',
                                  target_recipient: 'DRIVER',
                                  recipient_email: '',
                                  driver_name: plan.driver_name || '',
                                  vehicle_plate: plan.vehicle_plate || '',
                                  solution_notes: '',
                                });
                              }}
                              style={{ height: 32, padding: '0 10px', borderRadius: 7, background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                            >
                              Send Solution
                            </button>
                            <button
                              disabled={submittingAction}
                              onClick={() => { setAltModalPlan(plan); setAltForm({ reason: '', preferred_strategy: '' }); }}
                              style={{ height: 32, padding: '0 10px', borderRadius: 7, background: '#FFFBEB', color: '#92400E', border: '1px solid #FDE68A', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                            >
                              Ask Alt
                            </button>
                          </div>
                        </div>
                      ) : isAccepted ? (
                        <button
                          type="button"
                          disabled={submittingAction}
                          onClick={async () => {
                            const reason = window.prompt('Enter recovery failure reason (returns exception to analysis):');
                            if (!reason || !reason.trim()) return;
                            const costStr = window.prompt('Actual incurred cost INR (optional, e.g. 2500):');
                            const actualCost = costStr && !Number.isNaN(Number(costStr)) ? Number(costStr) : undefined;
                            setSubmittingAction(true);
                            try {
                              const res = await api.failRecoveryPlan(plan.id, { reason: reason.trim(), actual_cost_usd: actualCost });
                              if (res.ok) {
                                showToast('Recovery failure recorded; exception returned for alternate plan.', 'info');
                                await loadWorkspaceData();
                              } else {
                                showToast(res.data?.detail || 'Failed to record recovery failure.', 'error');
                              }
                            } finally {
                              setSubmittingAction(false);
                            }
                          }}
                          style={{ width: '100%', height: 34, padding: '0 12px', borderRadius: 7, background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FCA5A5', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Report Failed Recovery
                        </button>
                      ) : (
                        <div style={{ height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 7, background: '#F8FAFC', border: '1px dashed #E2E8F0', color: '#64748B', fontSize: 11.5, fontWeight: 600 }}>
                          {isFailed ? 'Recovery Closed / Returned for Re-analysis' : `Status: ${statusUpper.replace(/_/g, ' ')}`}
                        </div>
                      )}

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, paddingTop: 6, borderTop: '1px solid #F1F5F9' }}>
                        <button
                          type="button"
                          onClick={() => setDetailsModalPlan(plan)}
                          style={{ height: 30, padding: '0 10px', borderRadius: 6, background: '#F8FAFC', color: '#334155', border: '1px solid #E2E8F0', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryModalPlan(plan)}
                          style={{ height: 30, padding: '0 10px', borderRadius: 6, background: '#FFFFFF', color: '#475569', border: '1px solid #E2E8F0', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}
                        >
                          History ({logs.length})
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredRequests.length > pageSize && (
            <div style={{ marginTop: 14 }}>
              <Pagination
                currentPage={page}
                totalPages={Math.ceil(filteredRequests.length / pageSize)}
                onPageChange={setPage}
                pageSize={pageSize}
                onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
                totalItems={filteredRequests.length}
              />
            </div>
          )}
        </div>

        {/* Reject Reason Modal */}
        <Modal
          isOpen={!!rejectModalPlan}
          onClose={() => setRejectModalPlan(null)}
          title="Reject Assignment Request"
          maxWidth="460px"
        >
          <form onSubmit={handleConfirmReject} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 12.5, color: '#475569' }}>
              Please provide a mandatory reason for rejecting this Control Tower assignment request.
            </div>
            <textarea
              required
              rows={3}
              placeholder="e.g., No cold-chain standby unit available within corridor window..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              style={{ width: '100%', padding: 10, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setRejectModalPlan(null)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}>
                Cancel
              </button>
              <button type="submit" disabled={submittingAction} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#DC2626', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Confirm Rejection
              </button>
            </div>
          </form>
        </Modal>

        {/* Counter-Proposal Modal (Send to Driver / Warehouse Manager) */}
        <Modal
          isOpen={!!counterModalPlan}
          onClose={() => setCounterModalPlan(null)}
          title="Propose Carrier Solution & Route to Operations"
          maxWidth="540px"
        >
          <form onSubmit={handleSubmitCounterProposal} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Proposed Strategy</label>
                <select value={counterForm.proposed_strategy} onChange={(e) => setCounterForm({ ...counterForm, proposed_strategy: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                  <option value="VEHICLE_REPLACEMENT">Vehicle Replacement</option>
                  <option value="CROSS_DOCK">Cross-Dock Re-staging</option>
                  <option value="ROUTE_REDIRECT">Route Diversion</option>
                  <option value="WAREHOUSE_HOLD">Warehouse Hold</option>
                  <option value="AIR_EXPEDITE">Air Expedite</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Send Solution To *</label>
                <select value={counterForm.target_recipient} onChange={(e) => setCounterForm({ ...counterForm, target_recipient: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}>
                  <option value="DRIVER">Driver</option>
                  <option value="WAREHOUSE_MANAGER">Warehouse Manager</option>
                  <option value="BOTH">Both Driver &amp; Warehouse Manager</option>
                  <option value="CONTROL_TOWER">Control Tower Only</option>
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Driver Name (optional)</label>
                <input value={counterForm.driver_name} onChange={(e) => setCounterForm({ ...counterForm, driver_name: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Vehicle Plate (optional)</label>
                <input value={counterForm.vehicle_plate} onChange={(e) => setCounterForm({ ...counterForm, vehicle_plate: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Recipient Email (optional notification)</label>
              <input type="email" placeholder="driver@carrier.com or warehouse@company.com" value={counterForm.recipient_email} onChange={(e) => setCounterForm({ ...counterForm, recipient_email: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Solution &amp; Execution Instructions *</label>
              <textarea required rows={3} placeholder="Describe your proposed recovery solution..." value={counterForm.solution_notes} onChange={(e) => setCounterForm({ ...counterForm, solution_notes: e.target.value })} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setCounterModalPlan(null)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}>Cancel</button>
              <button type="submit" disabled={submittingAction} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#1D4ED8', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Send Solution</button>
            </div>
          </form>
        </Modal>

        {/* Ask Alternative Proposal Modal */}
        <Modal
          isOpen={!!altModalPlan}
          onClose={() => setAltModalPlan(null)}
          title="Request Alternative Recovery Proposal"
          maxWidth="460px"
        >
          <form onSubmit={handleRequestAlternative} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Preferred Strategy (optional)</label>
              <input placeholder="e.g., CROSS_DOCK or ROUTE_REDIRECT" value={altForm.preferred_strategy} onChange={(e) => setAltForm({ ...altForm, preferred_strategy: e.target.value })} style={{ width: '100%', height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Reason / Constraints *</label>
              <textarea required rows={3} placeholder="Explain why an alternative proposal is needed..." value={altForm.reason} onChange={(e) => setAltForm({ ...altForm, reason: e.target.value })} style={{ width: '100%', padding: 8, borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setAltModalPlan(null)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}>Cancel</button>
              <button type="submit" disabled={submittingAction} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#D97706', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Request Alternative</button>
            </div>
          </form>
        </Modal>

        {/* View Details Popup Modal */}
        <Modal
          isOpen={!!detailsModalPlan}
          onClose={() => setDetailsModalPlan(null)}
          title={`Proposal Details — ${(detailsModalPlan?.plan_type || 'Recovery').replace(/_/g, ' ')}`}
          maxWidth="560px"
        >
          {detailsModalPlan && (() => {
            const ship = getShipmentForPlan(detailsModalPlan);
            const linkedExc = exceptions.find((e) => e.id === detailsModalPlan.exception_id);
            const sp = linkedExc?.ai_analysis_report?.shipment_parameters;
            const rawInstr = detailsModalPlan.instructions || detailsModalPlan.action_summary || '';
            const altSplit = rawInstr.split(/\n+Alternative Option|\n+Secondary Alternative/i);
            const mainInstr = (altSplit[0] || '').trim();
            const altInstr = altSplit[1] ? `Alternative Option${altSplit[1]}`.trim() : '';
            const trackingRef = ship?.tracking_number || ship?.external_reference || sp?.tracking_number || detailsModalPlan.shipment_ref || detailsModalPlan.id?.slice(0, 8);
            const originStr = ship?.origin_city ? `${ship.origin_city}${ship.origin_country ? `, ${ship.origin_country}` : ''}` : (sp?.origin_city || 'Origin');
            const destStr = ship?.destination_city ? `${ship.destination_city}${ship.destination_country ? `, ${ship.destination_country}` : ''}` : (sp?.destination_city || 'Destination');
            const driverLabel = sp?.driver_details
              ? `${sp.driver_details.name || sp.driver_details.code}${sp.driver_details.contact ? ` (${sp.driver_details.contact})` : ''}`
              : (ship?.raw_metadata?.assigned_driver_label || 'Not Assigned');
            const vehicleLabel = sp?.vehicle_details
              ? `${sp.vehicle_details.model || sp.vehicle_details.code}${sp.vehicle_details.plate_number ? ` (${sp.vehicle_details.plate_number})` : ''}`
              : (ship?.raw_metadata?.assigned_vehicle_label || 'Not Assigned');
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}>
                  <div><strong>Tracking Ref:</strong> {trackingRef}</div>
                  <div><strong>Proposal Status:</strong> {detailsModalPlan.status}</div>
                  <div><strong>Est. Cost:</strong> {formatCurrency(detailsModalPlan.estimated_cost || 0, ship?.origin_country === 'IN' ? 'INR' : (detailsModalPlan.currency || 'INR'))}</div>
                  <div><strong>Turnaround:</strong> {detailsModalPlan.estimated_recovery_hours || 0}h</div>
                  <div><strong>Carrier:</strong> {detailsModalPlan.carrier_name} ({detailsModalPlan.carrier_code})</div>
                  <div><strong>Required Delivery:</strong> {ship?.estimated_delivery ? new Date(ship.estimated_delivery).toLocaleString() : 'As scheduled'}</div>
                </div>

                {/* Shipment & Exception Details */}
                <div style={{ background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: 8, padding: 12, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: '#0F172A', textTransform: 'uppercase' }}>
                    Shipment &amp; Exception Details
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, color: '#334155' }}>
                    <div><strong>Shipment Status:</strong> {ship?.status || 'IN_TRANSIT'}</div>
                    <div><strong>Transport Mode:</strong> {(ship?.transport_mode || sp?.transport_mode || 'ROAD').toUpperCase()}</div>
                    <div><strong>Route:</strong> {originStr} &rarr; {destStr}</div>
                    <div><strong>Customer / Order:</strong> {ship?.customer_name || sp?.customer_name || ship?.order_number || 'N/A'}</div>
                    <div><strong>Assigned Driver:</strong> {driverLabel}</div>
                    <div><strong>Assigned Vehicle:</strong> {vehicleLabel}</div>
                    <div><strong>Cargo:</strong> {sp ? `${sp.total_packages || 1} pkg • ${sp.total_weight_kg || 0} kg` : (ship?.raw_metadata?.cargo_description || 'Standard Freight')}</div>
                    <div><strong>Exception:</strong> {linkedExc ? `${linkedExc.exception_type} (${linkedExc.severity})` : 'Active Disruption'}</div>
                  </div>
                  {(linkedExc?.description || sp?.delay_reason) && (
                    <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 6, color: '#475569' }}>
                      <strong>Exception Reason:</strong> {linkedExc?.description || sp?.delay_reason}
                    </div>
                  )}
                </div>
                {mainInstr && (
                  <div style={{ background: '#F8FAFC', borderLeft: '3px solid #2563EB', padding: '10px 12px', borderRadius: 6, fontSize: 12.5, color: '#1E293B', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                    {mainInstr}
                  </div>
                )}
                {altInstr && (() => {
                  const currencyCode = detailsModalPlan.currency || ship?.currency || 'INR';
                  const headerMatch = altInstr.match(/^(Alternative Option|Secondary Alternative)(?:\s*\((?:Est\.\s*)?[^)]*?([\d,]+(?:\.\d+)?)\))?:\s*(.*)$/is);
                  const altHeading = headerMatch?.[1] || 'Alternative Option';
                  const altCostNum = headerMatch?.[2] ? Number(headerMatch[2].replace(/,/g, '')) : null;
                  const altBodyRaw = (headerMatch?.[3] ?? altInstr).trim();
                  const stratMatch = altBodyRaw.match(/^([A-Z0-9_]{3,}):\s*(.*)$/s);
                  const altStrategy = stratMatch?.[1] || null;
                  const altSummary = normalizeCurrencyText(stratMatch?.[2] || altBodyRaw, currencyCode);
                  const canRequestAlt = ['REQUESTED', 'ALTERNATIVE_REQUESTED', 'COUNTER_PROPOSED'].includes((detailsModalPlan.status || '').toUpperCase());
                  return (
                    <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderLeft: '4px solid #D97706', padding: '12px 14px', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: '#92400E' }}>{altHeading}</span>
                          {altStrategy && (
                            <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#FEF3C7', color: '#B45309', border: '1px solid #FCD34D' }}>
                              {altStrategy.replace(/_/g, ' ')}
                            </span>
                          )}
                        </div>
                        {altCostNum !== null && !Number.isNaN(altCostNum) && (
                          <span style={{ fontSize: 12, fontWeight: 800, color: '#92400E', background: '#FFFFFF', padding: '2px 9px', borderRadius: 999, border: '1px solid #FCD34D' }}>
                            Est. {formatCurrency(altCostNum, currencyCode)}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: '#78350F', lineHeight: 1.5 }}>{altSummary}</div>
                      {canRequestAlt && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            onClick={() => {
                              const planRef = detailsModalPlan;
                              setDetailsModalPlan(null);
                              setAltForm({
                                reason: `Requesting ${altStrategy ? altStrategy.replace(/_/g, ' ') : 'alternative'} option`,
                                preferred_strategy: altStrategy || '',
                              });
                              setAltModalPlan(planRef);
                            }}
                            style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid #D97706', background: '#FFFFFF', color: '#B45309', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                          >
                            Request Alternative Option
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {(detailsModalPlan.carrier_notes || detailsModalPlan.response_notes) && (
                  <div style={{ fontSize: 12, color: '#1E3A8A', background: '#EFF6FF', padding: '8px 12px', borderRadius: 6 }}>
                    <strong>Carrier Note:</strong> {detailsModalPlan.carrier_notes || detailsModalPlan.response_notes}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" onClick={() => setDetailsModalPlan(null)} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Close</button>
                </div>
              </div>
            );
          })()}
        </Modal>

        {/* Workflow History Popup Modal */}
        <Modal
          isOpen={!!historyModalPlan}
          onClose={() => setHistoryModalPlan(null)}
          title={`Workflow History — ${(historyModalPlan?.plan_type || 'Recovery').replace(/_/g, ' ')}`}
          maxWidth="560px"
        >
          {historyModalPlan && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(Array.isArray(historyModalPlan.audit_logs) ? historyModalPlan.audit_logs : []).length === 0 ? (
                <div style={{ fontSize: 12.5, color: '#94A3B8', padding: 12 }}>No audit entries recorded yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 340, overflowY: 'auto' }}>
                  {(historyModalPlan.audit_logs || []).map((lg, idx) => (
                    <div key={lg.id || idx} style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: '10px 12px', fontSize: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                        <strong style={{ color: '#0F172A' }}>{lg.action}</strong>
                        <span style={{ color: '#64748B', fontSize: 11 }}>{lg.timestamp ? new Date(lg.timestamp).toLocaleString() : ''}</span>
                      </div>
                      {lg.comment && <div style={{ color: '#334155', lineHeight: 1.4 }}>{normalizeCurrencyText(lg.comment, historyModalPlan.currency || 'INR')}</div>}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setHistoryModalPlan(null)} style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Close</button>
              </div>
            </div>
          )}
        </Modal>

        {/* Assigned Shipment Exceptions (Carrier Execution & Resolution) */}
        <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <div style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0F172A' }}>Assigned Shipment Exceptions</h2>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748B' }}>
              Review Control Tower Analyst recommendations, log corrective actions &amp; evidence, and confirm resolution.
            </p>
          </div>
          {exceptions.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
              No exceptions assigned to your carrier shipments.
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 12 }}>
              {exceptions.map((exc) => {
                const stUpper = (exc.status || 'OPEN').toUpperCase();
                const isClosed = stUpper === 'RESOLVED' || stUpper === 'CLOSED';
                const shp = shipments.find((s) => s.id === exc.shipment_id);
                const logs = Array.isArray(exc.audit_logs) ? exc.audit_logs : [];
                return (
                  <div key={exc.id} style={{ padding: '14px 16px', borderRadius: 10, border: '1px solid #E2E8F0', background: '#FFFFFF', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: '#0F172A', background: '#FEF2F2', padding: '2px 7px', borderRadius: 5, fontFamily: 'monospace' }}>
                        {shp?.tracking_number || exc.shipment_id?.slice(0, 8)}
                      </span>
                      <StatusBadge status={stUpper.toLowerCase()} />
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>{(exc.exception_type || 'EXCEPTION').replace(/_/g, ' ')}</div>
                    <div style={{ fontSize: 12, color: '#475569' }}>{exc.description}</div>
                    {exc.recommended_action && (
                      <div style={{ background: '#EFF6FF', borderLeft: '3px solid #2563EB', padding: '7px 10px', borderRadius: 6, fontSize: 11.5, color: '#1E3A8A' }}>
                        <strong>Recommended Action:</strong> {exc.recommended_action}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto', paddingTop: 6, borderTop: '1px solid #F1F5F9' }}>
                      <button
                        type="button"
                        onClick={() => setExcAnalysisModal(exc)}
                        style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <Eye size={12} />
                        <span>View Analysis</span>
                      </button>
                      {isClosed && (
                        <button
                          type="button"
                          disabled={submittingAction}
                          onClick={async () => {
                            const expectation = window.prompt('Enter your expectation for reopening this exception (required):');
                            if (!expectation || !expectation.trim()) return;
                            setSubmittingAction(true);
                            try {
                              const r = await api.reopenException(exc.id, expectation.trim());
                              if (r.ok) {
                                showToast('Exception reopened with your expectation; Control Tower notified for new AI analysis.', 'info');
                                await loadWorkspaceData();
                              } else {
                                showToast(r.data?.detail || 'Failed to reopen exception.', 'error');
                              }
                            } finally {
                              setSubmittingAction(false);
                            }
                          }}
                          style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #FCA5A5', background: '#FEF2F2', color: '#991B1B', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                        >
                          Reopen &amp; Provide Expectation
                        </button>
                      )}
                      {!isClosed && ['SOLUTION_PROPOSED', 'AWAITING_CARRIER_RESPONSE', 'ACTION_RECOMMENDED', 'AWAITING_CARRIER_ACTION'].includes(stUpper) && (
                        <>
                          <button
                            type="button"
                            disabled={submittingAction}
                            onClick={async () => {
                              setSubmittingAction(true);
                              try {
                                const r = await api.acceptExceptionSolution(exc.id);
                                if (r.ok) {
                                  showToast('Solution accepted & exception closed. Driver & Customer notified.', 'success');
                                  await loadWorkspaceData();
                                } else {
                                  showToast(r.data?.error?.message || r.data?.detail || 'Failed to accept solution.', 'error');
                                }
                              } finally {
                                setSubmittingAction(false);
                              }
                            }}
                            style={{ padding: '5px 10px', borderRadius: 6, border: 'none', background: '#2563EB', color: '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <CheckCircle2 size={12} />
                            <span>Accept &amp; Send to Driver</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { setExcProvideSolModal(exc); setExcProvideSolText(''); }}
                            style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #BBF7D0', background: '#F0FDF4', color: '#166534', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <Send size={12} />
                            <span>Send Solution to Driver</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { setExcAltModal(exc); setExcAltReason(''); }}
                            style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #FDE68A', background: '#FFFBEB', color: '#92400E', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <RefreshCw size={12} />
                            <span>Ask Alternative</span>
                          </button>
                        </>
                      )}
                      {!isClosed && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setExcActionForm({ target_status: 'IN_PROGRESS', comment: '', evidence_urls: '', root_cause: exc.root_cause || '' });
                              setExcActionModal({ exception: exc, mode: 'progress' });
                            }}
                            style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #BFDBFE', background: '#EFF6FF', color: '#1D4ED8', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <MessageSquare size={12} />
                            <span>Update Progress</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setExcActionForm({ target_status: 'RESOLVED', comment: '', evidence_urls: '', root_cause: exc.root_cause || '' });
                              setExcActionModal({ exception: exc, mode: 'resolve' });
                            }}
                            style={{ padding: '5px 10px', borderRadius: 6, border: 'none', background: '#16A34A', color: '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <CheckCircle2 size={12} />
                            <span>Confirm &amp; Resolve</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => openScheduleModal(shp, exc)}
                        style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <Calendar size={12} />
                        <span>Schedule</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setExcHistoryModal(exc)}
                        style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#475569', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <History size={12} />
                        <span>History ({logs.length})</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {renderScheduledActivitiesSection()}
        {renderScheduleAndSecurityModals()}
      </div>
    );
  }

  // VIEW B: MY SHIPMENTS (carrier_shipments)
  if (currentView === 'carrier_shipments') {
    const activeSlaRule = getActiveSlaForMode(manualForm.transport_mode);
    const slaMaxHours = activeSlaRule?.delivery_deadline_hours ? Number(activeSlaRule.delivery_deadline_hours) : 24;

    const getSlaValidation = (pickupStr, etaStr, mode) => {
      if (!pickupStr || !etaStr) return { valid: true, message: '' };
      const p = new Date(pickupStr).getTime();
      const e = new Date(etaStr).getTime();
      if (Number.isNaN(p) || Number.isNaN(e)) return { valid: true, message: '' };
      if (e <= p) {
        return { valid: false, message: 'ETA must be later than the Scheduled Pickup Time.' };
      }
      const diffHours = (e - p) / 3600000;
      const rule = getActiveSlaForMode(mode);
      const maxH = rule?.delivery_deadline_hours ? Number(rule.delivery_deadline_hours) : 24;
      if (diffHours > maxH) {
        return {
          valid: false,
          message: `ETA exceeds SLA limit of ${maxH}h (${rule?.name || 'Default SLA Policy'}) by ${(diffHours - maxH).toFixed(1)}h.`,
        };
      }
      return {
        valid: true,
        message: `SLA Compatible: ${diffHours.toFixed(1)}h transit within ${maxH}h limit (${rule?.name || 'Standard SLA'}).`,
      };
    };

    const slaCheck = getSlaValidation(manualForm.pickup_time_planned, manualForm.estimated_delivery, manualForm.transport_mode);

    const openManualShipmentModal = () => {
      const randNum = Math.floor(1000 + Math.random() * 9000);
      const defaultMode = effectiveAllowedModes[0].value;
      const defaultPickup = toLocalDateTimeInput(new Date(Date.now() + 30 * 60000));
      const defaultEta = computeSlaEtaLocal(defaultPickup, defaultMode);
      setEditingShipment(null);
      setManualForm({
        tracking_number: `TRK-${new Date().getFullYear()}-${randNum}`,
        customer: '',
        customer_email: '',
        commodity: '',
        origin_city: '',
        destination_city: '',
        transport_mode: defaultMode,
        pickup_time_planned: defaultPickup,
        estimated_delivery: defaultEta,
      });
      setManualModalOpen(true);
    };

    const openEditShipmentModal = (s) => {
      setEditingShipment(s);
      const modeVal = effectiveAllowedModes.some((m) => m.value === (s.transport_mode || '').toUpperCase())
        ? (s.transport_mode || '').toUpperCase()
        : effectiveAllowedModes[0].value;
      const pickupLocal = toLocalDateTimeInput(s.pickup_time_planned || s.created_at || new Date());
      const etaLocal = toLocalDateTimeInput(s.estimated_delivery) || computeSlaEtaLocal(pickupLocal, modeVal);
      setManualForm({
        tracking_number: s.tracking_number || s.external_reference || '',
        customer: s.customer_name || s.shipper_name || s.order_number || '',
        customer_email: s.customer_email || '',
        commodity: s.cargo_items?.[0]?.description || s.raw_metadata?.cargo_description || 'Standard Freight Cargo',
        origin_city: s.origin_city || '',
        destination_city: s.destination_city || '',
        transport_mode: modeVal,
        pickup_time_planned: pickupLocal,
        estimated_delivery: etaLocal,
      });
      setManualModalOpen(true);
    };

    const handleViewShipment = async (s) => {
      setViewShipment(s);
      try {
        const res = await api.getShipment(s.id);
        if (res.ok && res.data?.data) {
          setViewShipment((prev) => (prev?.id === s.id ? { ...s, ...res.data.data } : prev));
        }
      } catch {
        // Keep summary fields if detail fetch fails
      }
    };

    const handleCreateManualShipment = async (e) => {
      e.preventDefault();
      if (!manualForm.tracking_number.trim() || !manualForm.customer.trim() || !manualForm.customer_email.trim() || !manualForm.origin_city.trim() || !manualForm.destination_city.trim()) {
        showToast('Please fill in all required shipment fields including Customer Name and Email.', 'warning');
        return;
      }
      if (!manualForm.pickup_time_planned || !manualForm.estimated_delivery) {
        showToast('Please specify both Scheduled Pickup Time and Delivery Deadline / ETA.', 'warning');
        return;
      }
      if (!slaCheck.valid) {
        showToast(slaCheck.message, 'warning');
        return;
      }
      setSubmittingManual(true);
      try {
        const mode = effectiveAllowedModes.some((m) => m.value === manualForm.transport_mode)
          ? manualForm.transport_mode
          : effectiveAllowedModes[0].value;

        if (editingShipment) {
          const updatePayload = {
            customer_name: manualForm.customer.trim(),
            customer_email: manualForm.customer_email.trim().toLowerCase(),
            origin_city: manualForm.origin_city.trim(),
            destination_city: manualForm.destination_city.trim(),
            transport_mode: mode,
            cargo_description: manualForm.commodity.trim() || 'Standard Freight Cargo',
            pickup_time_planned: new Date(manualForm.pickup_time_planned).toISOString(),
            estimated_delivery: new Date(manualForm.estimated_delivery).toISOString(),
          };
          const res = await api.updateShipment(editingShipment.id, updatePayload);
          if (res.ok && res.data?.data) {
            setShipments((prev) => prev.map((item) => (item.id === editingShipment.id ? res.data.data : item)));
            showToast(`Shipment ${editingShipment.tracking_number || ''} updated!`, 'success');
            setManualModalOpen(false);
            setEditingShipment(null);
          } else {
            showToast(res.data?.error?.message || res.data?.detail || 'Failed to update shipment.', 'error');
          }
        } else {
          const payload = {
            order_number: manualForm.customer.trim() || manualForm.tracking_number.trim(),
            tracking_number: manualForm.tracking_number.trim(),
            carrier_code: currentCarrierCode,
            carrier_name: currentCarrierName,
            origin_city: manualForm.origin_city.trim(),
            destination_city: manualForm.destination_city.trim(),
            shipper_name: manualForm.customer.trim(),
            customer_email: manualForm.customer_email.trim().toLowerCase(),
            cargo_description: manualForm.commodity.trim() || 'Standard Freight Cargo',
            transport_mode: mode,
            total_packages: 1,
            total_weight_kg: 100,
            pickup_time_planned: new Date(manualForm.pickup_time_planned).toISOString(),
            estimated_delivery: new Date(manualForm.estimated_delivery).toISOString(),
          };
          const res = await api.createShipment(payload);
          if (res.ok && res.data?.data) {
            setShipments((prev) => [res.data.data, ...prev]);
            showToast(`Manual shipment ${manualForm.tracking_number.trim()} created (Status: CREATED)!`, 'success');
            setManualModalOpen(false);
          } else {
            showToast(res.data?.error?.message || res.data?.detail || 'Failed to create manual shipment.', 'error');
          }
        }
      } catch (err) {
        showToast(editingShipment ? 'Error updating shipment.' : 'Error creating manual shipment.', 'error');
      } finally {
        setSubmittingManual(false);
      }
    };

    // Available Vehicles & Drivers for a shipment's starting point (excluding already assigned assets)
    const getAvailableAssetsForOrigin = (assetType, originCity) => {
      const available = carrierOwnedFleet.filter(
        (r) => r.type === assetType && (r.status || '').trim().toLowerCase() === 'available'
      );
      const originLow = (originCity || '').trim().toLowerCase();
      if (!originLow) return available;
      const originMatched = available.filter((r) => {
        const loc = (r.current_location || '').trim().toLowerCase();
        return loc && (loc.includes(originLow) || originLow.includes(loc));
      });
      return originMatched.length > 0 ? originMatched : available;
    };

    const openAssignShipmentModal = (s) => {
      const availVehicles = getAvailableAssetsForOrigin('Vehicle', s.origin_city);
      const availDrivers = getAvailableAssetsForOrigin('Driver', s.origin_city);
      setAssignModalShipment(s);
      setAssignForm({
        vehicle_id: availVehicles[0]?.id || '',
        driver_id: availDrivers[0]?.id || '',
      });
    };

    const handleConfirmAssignShipment = async (e) => {
      e.preventDefault();
      if (!assignModalShipment || !assignForm.vehicle_id || !assignForm.driver_id) {
        showToast('Please select both an available Vehicle and an available Driver.', 'warning');
        return;
      }
      setSubmittingAssign(true);
      try {
        const res = await api.assignShipmentResources(assignModalShipment.id, {
          vehicle_id: assignForm.vehicle_id,
          driver_id: assignForm.driver_id,
        });
        if (res.ok && res.data?.data) {
          showToast(`Assigned Vehicle & Driver to ${assignModalShipment.tracking_number || assignModalShipment.external_reference}. Status is now ASSIGNED.`, 'success');
          setAssignModalShipment(null);
          await loadWorkspaceData();
        } else {
          showToast(res.data?.error?.message || res.data?.detail || 'Failed to assign vehicle and driver.', 'error');
        }
      } catch {
        showToast('Error assigning vehicle and driver.', 'error');
      } finally {
        setSubmittingAssign(false);
      }
    };

    const recoveryShipmentIds = new Set(recoveryPlans.map((p) => p.shipment_id).filter(Boolean));
    const combinedShipments = carrierScopedShipments.map((s) => ({
      ...s,
      isRecovery: recoveryShipmentIds.has(s.id) || (s.status || '').toUpperCase().includes('RECOVERY'),
      normalizedStatus: (() => {
        const st = (s.status || 'CREATED').toUpperCase();
        if (st === 'DELIVERED' || st === 'COMPLETED') return 'DELIVERED';
        if (st === 'IN_TRANSIT' || st === 'DISPATCHED' || st === 'DELAYED') return 'IN_TRANSIT';
        if (st === 'ASSIGNED' || st === 'BOOKED' || st === 'PICKED_UP') return 'ASSIGNED';
        return 'CREATED';
      })(),
    }));

    const filteredShipments = combinedShipments.filter((s) => {
      if (shipmentCategoryFilter === 'REGULAR' && s.isRecovery) return false;
      if (shipmentCategoryFilter === 'RECOVERY' && !s.isRecovery) return false;
      if (shipmentStatusFilter !== 'ALL' && s.normalizedStatus !== shipmentStatusFilter) return false;
      return true;
    });

    const paginated = filteredShipments.slice((page - 1) * pageSize, page * pageSize);

    return (
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
              My Shipments
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
              Track all assigned regular and recovery shipments, delivery deadlines, progress, and updated ETAs.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              value={shipmentCategoryFilter}
              onChange={(e) => { setShipmentCategoryFilter(e.target.value); setPage(1); }}
              style={{ height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="ALL">All Types (Regular &amp; Recovery)</option>
              <option value="REGULAR">Regular Shipments</option>
              <option value="RECOVERY">Recovery Shipments</option>
            </select>
            <select
              value={shipmentStatusFilter}
              onChange={(e) => { setShipmentStatusFilter(e.target.value); setPage(1); }}
              style={{ height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            >
              <option value="ALL">All Statuses</option>
              <option value="CREATED">Created</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="IN_TRANSIT">In Transit</option>
              <option value="DELIVERED">Delivered</option>
            </select>
            <button
              type="button"
              onClick={openSecurityModal}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 9999,
                background: '#FFFFFF',
                color: '#0F172A',
                border: '1px solid #CBD5E1',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Shield size={14} />
              <span>Recovery Email</span>
            </button>
            <button
              type="button"
              onClick={openManualShipmentModal}
              style={{
                height: 36,
                padding: '0 16px',
                borderRadius: 9999,
                background: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Plus size={14} />
              <span>Add Manual Shipment</span>
            </button>
          </div>
        </div>

        <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#64748B', fontSize: 13 }}>Loading shipments...</div>
          ) : paginated.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>
              No shipments assigned to your carrier account yet.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #E2E8F0', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Tracking #</th>
                    <th style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>Type</th>
                    <th style={{ padding: '10px 10px' }}>Customer</th>
                    <th style={{ padding: '10px 10px', minWidth: 140 }}>Origin &rarr; Destination</th>
                    <th style={{ padding: '10px 10px', minWidth: 150 }}>Deadline / ETA</th>
                    <th style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>Status</th>
                    <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Progress</th>
                    <th style={{ padding: '10px 10px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.map((s) => {
                    const progressPct = s.normalizedStatus === 'DELIVERED' ? 100 : s.normalizedStatus === 'IN_TRANSIT' ? 60 : s.normalizedStatus === 'ASSIGNED' ? 25 : 10;
                    const custDisplay = s.customer_name || s.shipper_name || s.customer || s.order_number || 'Enterprise Shipper';
                    const isStarted = ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(s.normalizedStatus);
                    return (
                      <tr key={s.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '12px 10px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', fontFamily: 'monospace', fontSize: 12 }}>{s.tracking_number}</td>
                        <td style={{ padding: '12px 8px', whiteSpace: 'nowrap' }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: s.isRecovery ? '#FEF3C7' : '#EFF6FF', color: s.isRecovery ? '#92400E' : '#1D4ED8' }}>
                            {s.isRecovery ? 'Recovery' : 'Regular'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 10px', color: '#334155' }}>
                          <div style={{ fontWeight: 600, color: '#0F172A' }}>{custDisplay}</div>
                          {s.customer_email && <div style={{ fontSize: 11, color: '#64748B' }}>{s.customer_email}</div>}
                        </td>
                        <td style={{ padding: '12px 10px', color: '#0F172A' }}>{s.origin_city || 'Origin'} &rarr; {s.destination_city || 'Destination'}</td>
                        <td style={{ padding: '12px 10px', color: '#475569', fontSize: 11.5 }}>
                          {s.pickup_time_planned && (
                            <div style={{ fontSize: 11, color: '#64748B' }}>
                              Sched: {new Date(s.pickup_time_planned).toLocaleString()}
                            </div>
                          )}
                          <div style={{ fontWeight: 600, color: '#0F172A' }}>
                            ETA: {s.estimated_delivery ? new Date(s.estimated_delivery).toLocaleString() : 'Scheduled'}
                          </div>
                        </td>
                        <td style={{ padding: '12px 8px', whiteSpace: 'nowrap' }}>
                          <StatusBadge status={s.normalizedStatus.toLowerCase()} />
                        </td>
                        <td style={{ padding: '12px 10px', minWidth: 105, whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <div style={{ flex: 1, height: 6, background: '#E2E8F0', borderRadius: 99, overflow: 'hidden' }}>
                              <div style={{ width: `${progressPct}%`, height: '100%', background: progressPct === 100 ? '#16A34A' : '#0F172A' }} />
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>{progressPct}%</span>
                          </div>
                        </td>
                        <td style={{ padding: '12px 10px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 5 }}>
                            {['ASSIGNED', 'PICKED_UP'].includes(s.normalizedStatus) && (
                              <button
                                type="button"
                                onClick={() => handleStartShipment(s)}
                                title="Start Shipment (Move to In-Transit)"
                                style={{ padding: '4px 9px', borderRadius: 6, border: 'none', background: '#16A34A', color: '#FFFFFF', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <Play size={11} />
                                <span>Start</span>
                              </button>
                            )}
                            {s.normalizedStatus === 'CREATED' && (
                              <button
                                type="button"
                                onClick={() => openAssignShipmentModal(s)}
                                title="Assign Vehicle & Driver (Created -> Assigned)"
                                style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #C7D2FE', background: '#EEF2FF', color: '#1E1B4B', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <UserCheck size={12} />
                                <span>Assign</span>
                              </button>
                            )}
                            {['IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(s.normalizedStatus) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setGpsShipmentId(s.id);
                                  onNavigate('carrier_gps');
                                }}
                                title="Open Live GPS Tracking"
                                style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #BBF7D0', background: '#F0FDF4', color: '#166534', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <MapPin size={12} />
                                <span>GPS</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleViewShipment(s)}
                              title="View Shipment"
                              style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <Eye size={12} />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditShipmentModal(s)}
                              title="Edit Shipment"
                              style={{ padding: '4px 9px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              <Edit2 size={12} />
                              <span>Edit</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <Modal
          isOpen={manualModalOpen}
          onClose={() => { setManualModalOpen(false); setEditingShipment(null); }}
          title={editingShipment ? `Edit Shipment (${editingShipment.tracking_number || editingShipment.external_reference})` : 'Shipment Onboarding & Manifest Ingestion'}
          maxWidth={540}
        >
          <form onSubmit={handleCreateManualShipment} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              EDI/API order-ingestion tool: validate cargo manifests, confirm consignee addresses, and bind IoT telematics probes.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Tracking Reference *
                </label>
                <input
                  type="text"
                  required
                  readOnly={!!editingShipment}
                  disabled={!!editingShipment}
                  placeholder="e.g. TRK-2026-001"
                  value={manualForm.tracking_number}
                  onChange={(e) => setManualForm({ ...manualForm, tracking_number: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box', background: editingShipment ? '#F8FAFC' : '#FFFFFF', color: editingShipment ? '#475569' : '#0F172A', cursor: editingShipment ? 'not-allowed' : 'text' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Acme BioPharma Corp"
                  value={manualForm.customer}
                  onChange={(e) => setManualForm({ ...manualForm, customer: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Customer Email *
              </label>
              <input
                type="email"
                required
                placeholder="e.g. customer@company.com"
                value={manualForm.customer_email}
                onChange={(e) => setManualForm({ ...manualForm, customer_email: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Commodity &amp; Packaging Description *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Cold-Chain Pharmaceuticals"
                value={manualForm.commodity}
                onChange={(e) => setManualForm({ ...manualForm, commodity: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Origin Hub / City *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Mumbai"
                  value={manualForm.origin_city}
                  onChange={(e) => setManualForm({ ...manualForm, origin_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Destination Hub / City *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bengaluru"
                  value={manualForm.destination_city}
                  onChange={(e) => setManualForm({ ...manualForm, destination_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Assigned Carrier Partner *
                </label>
                <input
                  type="text"
                  readOnly
                  disabled
                  value={`${currentCarrierName} (${currentCarrierCode})`}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#F8FAFC', color: '#475569', cursor: 'not-allowed', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Transport Mode *
                </label>
                <select
                  value={manualForm.transport_mode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    const nextEta = !editingShipment
                      ? computeSlaEtaLocal(manualForm.pickup_time_planned, nextMode)
                      : manualForm.estimated_delivery;
                    setManualForm({ ...manualForm, transport_mode: nextMode, estimated_delivery: nextEta });
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                >
                  {effectiveAllowedModes.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Scheduled Pickup Time *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={manualForm.pickup_time_planned}
                  onChange={(e) => {
                    const nextPickup = e.target.value;
                    const nextEta = !editingShipment
                      ? computeSlaEtaLocal(nextPickup, manualForm.transport_mode)
                      : manualForm.estimated_delivery;
                    setManualForm({ ...manualForm, pickup_time_planned: nextPickup, estimated_delivery: nextEta });
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Delivery Deadline / ETA (SLA: {slaMaxHours}h) *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={manualForm.estimated_delivery}
                  onChange={(e) => setManualForm({ ...manualForm, estimated_delivery: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${slaCheck.valid ? '#CBD5E1' : '#EF4444'}`, fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
            </div>
            {slaCheck.message && (
              <div style={{ fontSize: 11.5, fontWeight: 600, padding: '7px 10px', borderRadius: 6, background: slaCheck.valid ? '#F0FDF4' : '#FEF2F2', color: slaCheck.valid ? '#166534' : '#B91C1C', border: `1px solid ${slaCheck.valid ? '#BBF7D0' : '#FECACA'}` }}>
                {slaCheck.message}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingManual}
                style={{ padding: '8px 18px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: submittingManual ? 'not-allowed' : 'pointer', opacity: submittingManual ? 0.7 : 1 }}
              >
                {submittingManual ? 'Saving...' : editingShipment ? 'Save Changes' : 'Confirm & Ingest Manifest'}
              </button>
            </div>
          </form>
        </Modal>

        <Modal
          isOpen={!!viewShipment}
          onClose={() => setViewShipment(null)}
          title={`Shipment Details — ${viewShipment?.tracking_number || viewShipment?.external_reference || ''}`}
          maxWidth={560}
        >
          {viewShipment && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 12.5 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0' }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Tracking Reference</div>
                  <div style={{ fontWeight: 800, color: '#0F172A', marginTop: 2 }}>{viewShipment.tracking_number || viewShipment.external_reference}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Status</div>
                  <div style={{ marginTop: 2 }}><StatusBadge status={(viewShipment.status || 'created').toLowerCase()} /></div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Customer Name</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.customer_name || viewShipment.shipper_name || viewShipment.order_number || 'N/A'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Customer Email</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.customer_email || 'Not specified'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Route</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.origin_city} &rarr; {viewShipment.destination_city}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Transport Mode &amp; Carrier</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.transport_mode || 'ROAD'} &bull; {viewShipment.carrier_name || viewShipment.carrier_code}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Scheduled Pickup Time</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.pickup_time_planned ? new Date(viewShipment.pickup_time_planned).toLocaleString() : 'Not scheduled'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Delivery Deadline / ETA</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.estimated_delivery ? new Date(viewShipment.estimated_delivery).toLocaleString() : 'Pending'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Assigned Vehicle</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.raw_metadata?.assigned_vehicle_label || 'Not assigned'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Assigned Driver</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.raw_metadata?.assigned_driver_label || 'Not assigned'}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Cargo Description</div>
                  <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewShipment.cargo_items?.[0]?.description || viewShipment.raw_metadata?.cargo_description || 'Standard Freight Cargo'}</div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => { const s = viewShipment; setViewShipment(null); openEditShipmentModal(s); }}
                  style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Edit2 size={13} />
                  <span>Edit Shipment</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewShipment(null)}
                  style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </Modal>

        {/* Assign Available Vehicle & Driver Modal (CREATED -> ASSIGNED) */}
        <Modal
          isOpen={!!assignModalShipment}
          onClose={() => setAssignModalShipment(null)}
          title={`Assign Vehicle & Driver — ${assignModalShipment?.tracking_number || assignModalShipment?.external_reference || ''}`}
          maxWidth={500}
        >
          {assignModalShipment && (() => {
            const availVehicles = getAvailableAssetsForOrigin('Vehicle', assignModalShipment.origin_city);
            const availDrivers = getAvailableAssetsForOrigin('Driver', assignModalShipment.origin_city);
            return (
              <form onSubmit={handleConfirmAssignShipment} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}>
                  <div>Starting Point: <strong>{assignModalShipment.origin_city || 'Origin'}</strong> &rarr; Destination: <strong>{assignModalShipment.destination_city || 'Destination'}</strong></div>
                  <div style={{ color: '#64748B', marginTop: 4 }}>Only unassigned (<strong>Available</strong>) vehicles and drivers for {currentCarrierName} are listed below.</div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Available Vehicle *
                  </label>
                  {availVehicles.length === 0 ? (
                    <div style={{ fontSize: 12, color: '#B45309', background: '#FEF3C7', padding: '8px 10px', borderRadius: 6, border: '1px solid #FDE68A' }}>
                      No available vehicles found. Register or free up a vehicle in Vehicle Management.
                    </div>
                  ) : (
                    <select
                      required
                      value={assignForm.vehicle_id}
                      onChange={(e) => setAssignForm({ ...assignForm, vehicle_id: e.target.value })}
                      style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                    >
                      {availVehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.resource_code} — {v.model} ({v.plate_number || 'No Plate'})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                    Available Driver *
                  </label>
                  {availDrivers.length === 0 ? (
                    <div style={{ fontSize: 12, color: '#B45309', background: '#FEF3C7', padding: '8px 10px', borderRadius: 6, border: '1px solid #FDE68A' }}>
                      No available drivers found. Register or free up a driver in Driver Management.
                    </div>
                  ) : (
                    <select
                      required
                      value={assignForm.driver_id}
                      onChange={(e) => setAssignForm({ ...assignForm, driver_id: e.target.value })}
                      style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                    >
                      {availDrivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.resource_code} — {d.model} ({d.plate_number || 'CDL'})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
                  <button
                    type="button"
                    onClick={() => setAssignModalShipment(null)}
                    style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingAssign || availVehicles.length === 0 || availDrivers.length === 0}
                    style={{ padding: '8px 18px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: submittingAssign ? 'not-allowed' : 'pointer', opacity: (submittingAssign || availVehicles.length === 0 || availDrivers.length === 0) ? 0.6 : 1 }}
                  >
                    {submittingAssign ? 'Assigning...' : 'Confirm Assignment'}
                  </button>
                </div>
              </form>
            );
          })()}
        </Modal>

        {renderScheduledActivitiesSection()}
        {renderScheduleAndSecurityModals()}
      </div>
    );
  }

  // VIEW B2: LIVE GPS TRACKING (carrier_gps)
  if (currentView === 'carrier_gps') {
    const selectedGpsShipment = carrierScopedShipments.find((s) => s.id === gpsShipmentId) || null;
    const gpsCoordsEvents = gpsTimeline.filter((e) => typeof e.latitude === 'number' && typeof e.longitude === 'number');

    return (
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
              Live GPS Tracking &amp; Telemetry
            </h1>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
              Stream real-time GPS coordinates, monitor corridor routes, and update live shipment checkpoints.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <select
              value={gpsShipmentId}
              onChange={(e) => setGpsShipmentId(e.target.value)}
              style={{ height: 36, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, fontWeight: 600, minWidth: 240 }}
            >
              <option value="">Select Shipment to Track...</option>
              {carrierScopedShipments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.tracking_number || s.external_reference} — {s.origin_city} &rarr; {s.destination_city} ({s.status})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAutoGps((prev) => !prev)}
              style={{
                height: 36,
                padding: '0 14px',
                borderRadius: 9999,
                border: `1px solid ${autoGps ? '#10B981' : '#CBD5E1'}`,
                background: autoGps ? '#ECFDF5' : '#FFFFFF',
                color: autoGps ? '#065F46' : '#334155',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Radio size={13} />
              <span>{autoGps ? 'WS Auto-GPS Active (10s)' : 'Enable Auto-GPS'}</span>
            </button>
            <span
              style={{
                height: 36,
                padding: '0 12px',
                borderRadius: 9999,
                border: `1px solid ${wsStatus === 'connected' ? '#A7F3D0' : '#E2E8F0'}`,
                background: wsStatus === 'connected' ? '#ECFDF5' : '#F8FAFC',
                color: wsStatus === 'connected' ? '#065F46' : '#64748B',
                fontSize: 11.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
              title="Real-time WebSocket GPS Telemetry Stream"
            >
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: wsStatus === 'connected' ? '#10B981' : '#94A3B8' }} />
              {wsStatus === 'connected' ? 'WS Live' : 'WS Reconnecting'}
            </span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(320px, 1fr)', gap: 20, alignItems: 'start' }}>
          {/* Interactive Map */}
          <div className="panel" style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 14, color: '#0F172A' }}>
                Live GPS Corridor Map {selectedGpsShipment ? `— ${selectedGpsShipment.tracking_number || selectedGpsShipment.external_reference}` : ''}
              </strong>
              <span style={{ fontSize: 11.5, color: '#64748B', fontWeight: 600 }}>
                {gpsCoordsEvents.length} GPS {gpsCoordsEvents.length === 1 ? 'ping' : 'pings'} recorded
              </span>
            </div>
            <div ref={gpsMapRef} style={{ width: '100%', height: 340, borderRadius: 8, border: '1px solid #E2E8F0', overflow: 'hidden', background: '#F8FAFC' }} />
          </div>

          {/* Send GPS Ping Form */}
          <div className="panel" style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <strong style={{ fontSize: 14, color: '#0F172A' }}>Record Live GPS Ping</strong>
              <button
                type="button"
                onClick={handleCaptureDeviceGps}
                style={{ padding: '5px 10px', borderRadius: 9999, border: '1px solid #C7D2FE', background: '#EEF2FF', color: '#1E1B4B', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <Navigation size={12} />
                <span>Use Device GPS</span>
              </button>
            </div>

            <form onSubmit={handleSendGpsPing} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Latitude *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="e.g. 20.2961"
                    value={gpsLat}
                    onChange={(e) => setGpsLat(e.target.value)}
                    style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Longitude *</label>
                  <input
                    type="number"
                    step="any"
                    required
                    placeholder="e.g. 85.8245"
                    value={gpsLng}
                    onChange={(e) => setGpsLng(e.target.value)}
                    style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Current Location / Hub Name</label>
                <input
                  type="text"
                  placeholder="e.g. NH-16 Cuttack Toll Plaza"
                  value={gpsLocation}
                  onChange={(e) => setGpsLocation(e.target.value)}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Checkpoint / Event Type</label>
                <select
                  value={gpsEventCode}
                  onChange={(e) => setGpsEventCode(e.target.value)}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                >
                  <option value="GPS_PING">Live GPS Ping</option>
                  <option value="PICKUP_SCANNED">Picked Up at Origin</option>
                  <option value="HUB_ARRIVED">Arrived at Transit Hub</option>
                  <option value="IN_TRANSIT">In Transit</option>
                  <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                  <option value="DELIVERED">Delivered</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Telemetry Notes</label>
                <input
                  type="text"
                  placeholder="Optional checkpoint remarks..."
                  value={gpsNotes}
                  onChange={(e) => setGpsNotes(e.target.value)}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>

              <button
                type="submit"
                disabled={sendingGps || !gpsShipmentId}
                style={{ width: '100%', padding: '9px 14px', borderRadius: 8, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12.5, fontWeight: 700, cursor: sendingGps || !gpsShipmentId ? 'not-allowed' : 'pointer', opacity: sendingGps || !gpsShipmentId ? 0.6 : 1 }}
              >
                {sendingGps ? 'Sending GPS Ping...' : 'Send Live GPS Ping'}
              </button>
            </form>
          </div>
        </div>

        {/* GPS Ping History Table */}
        <div className="panel" style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', padding: 18 }}>
          <strong style={{ fontSize: 14, color: '#0F172A', display: 'block', marginBottom: 12 }}>
            GPS Telemetry &amp; Checkpoint Log
          </strong>
          {gpsTimeline.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
              No GPS pings recorded yet for this shipment.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #E2E8F0', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                    <th style={{ padding: '8px 10px' }}>Timestamp</th>
                    <th style={{ padding: '8px 10px' }}>Event</th>
                    <th style={{ padding: '8px 10px' }}>Location</th>
                    <th style={{ padding: '8px 10px' }}>GPS Coordinates</th>
                    <th style={{ padding: '8px 10px' }}>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {gpsTimeline.map((evt, idx) => (
                    <tr key={evt.id || idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '9px 10px', color: '#0F172A', fontWeight: 600 }}>
                        {evt.event_timestamp ? new Date(evt.event_timestamp).toLocaleString() : (evt.created_at ? new Date(evt.created_at).toLocaleString() : 'N/A')}
                      </td>
                      <td style={{ padding: '9px 10px', fontWeight: 700, color: '#0F172A' }}>{evt.event_name || evt.event_code}</td>
                      <td style={{ padding: '9px 10px', color: '#334155' }}>{evt.location_name || 'Corridor'}</td>
                      <td style={{ padding: '9px 10px', fontFamily: 'monospace', color: '#0F172A' }}>
                        {typeof evt.latitude === 'number' && typeof evt.longitude === 'number'
                          ? `${evt.latitude.toFixed(5)}, ${evt.longitude.toFixed(5)}`
                          : 'N/A'}
                      </td>
                      <td style={{ padding: '9px 10px', color: '#64748B' }}>{evt.source || 'GPS_DEVICE'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // VIEW C: DISRUPTION REPORTING (carrier_disruptions)
  if (currentView === 'carrier_disruptions') {
    return (
      <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0' }}>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
            Disruption Reporting
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Report vehicle breakdowns, accidents, route blockages, or delays, attach evidence, and notify the Control Tower immediately.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.15fr)', gap: 20, alignItems: 'start' }}>
          {/* Report Disruption Form */}
          <form onSubmit={handleSubmitDisruption} className="panel" style={{ background: '#FFFFFF', padding: 24, borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 14, boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #F1F5F9', paddingBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: '#0F172A' }}>Submit Disruption Report</h3>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#DC2626', background: '#FEF2F2', border: '1px solid #FECACA', padding: '2px 8px', borderRadius: 9999 }}>
                Live Dispatch Alert
              </span>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 5 }}>Shipment Reference / Tracking # *</label>
              <select
                required
                value={disruptionForm.shipmentRef}
                onChange={(e) => setDisruptionForm({ ...disruptionForm, shipmentRef: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12.5, color: '#0F172A', boxSizing: 'border-box' }}
              >
                <option value="" disabled>
                  {shipments.length === 0 ? 'No assigned shipments available' : 'Select shipment tracking #...'}
                </option>
                {shipments.map((s) => {
                  const refVal = s.tracking_number || s.external_reference || s.id;
                  const routeTxt = s.origin_city && s.destination_city ? ` — ${s.origin_city} → ${s.destination_city}` : '';
                  const stTxt = s.status ? ` (${String(s.status).replace(/_/g, ' ')})` : '';
                  return (
                    <option key={s.id} value={refVal}>
                      {refVal}{routeTxt}{stTxt}
                    </option>
                  );
                })}
              </select>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 5 }}>Disruption Category</label>
                <select
                  value={disruptionForm.disruptionType}
                  onChange={(e) => setDisruptionForm({ ...disruptionForm, disruptionType: e.target.value })}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12.5, color: '#0F172A' }}
                >
                  <option value="Vehicle Breakdown">Vehicle Breakdown</option>
                  <option value="Accident">Accident</option>
                  <option value="Route Blockage">Route Blockage</option>
                  <option value="Unexpected Delay">Unexpected Delay</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 5 }}>Severity</label>
                <select
                  value={disruptionForm.severity}
                  onChange={(e) => setDisruptionForm({ ...disruptionForm, severity: e.target.value })}
                  style={{ width: '100%', height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12.5, color: '#0F172A' }}
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 5 }}>Current Location *</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="text"
                  required
                  placeholder="e.g., I-35 Milepost 214, Waco TX"
                  value={disruptionForm.currentLocation}
                  onChange={(e) => setDisruptionForm({ ...disruptionForm, currentLocation: e.target.value })}
                  style={{ flex: 1, minWidth: 0, height: 38, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  disabled={detectingLocation}
                  onClick={handleDetectCurrentLocation}
                  style={{
                    height: 38,
                    padding: '0 12px',
                    borderRadius: 8,
                    border: '1px solid #BFDBFE',
                    background: '#EFF6FF',
                    color: '#1D4ED8',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: detectingLocation ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                  title="Auto-detect current GPS coordinates & address"
                >
                  <MapPin size={14} />
                  <span>{detectingLocation ? 'Locating...' : 'Fetch Location'}</span>
                </button>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 5 }}>Disruption Details &amp; Supporting Information *</label>
              <textarea
                required
                rows={3}
                placeholder="Describe issue, estimated delay, and assistance needed..."
                value={disruptionForm.details}
                onChange={(e) => setDisruptionForm({ ...disruptionForm, details: e.target.value })}
                style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box', resize: 'vertical' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 5 }}>Upload Images or Supporting Documents</label>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px dashed #CBD5E1',
                  background: '#F8FAFC',
                  cursor: 'pointer',
                  fontSize: 12,
                  color: '#475569',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                  <Upload size={14} color="#2563EB" />
                  <span>{disruptionForm.attachments.length > 0 ? `${disruptionForm.attachments.length} file(s) attached` : 'Click to attach photos, PDF, or DOC evidence'}</span>
                </span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#1D4ED8', background: '#EFF6FF', padding: '3px 8px', borderRadius: 6 }}>
                  Browse
                </span>
                <input type="file" multiple accept="image/*,.pdf,.doc,.docx" onChange={handleFileChange} style={{ display: 'none' }} />
              </label>
              {disruptionForm.attachments.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {disruptionForm.attachments.map((att, idx) => (
                    <span key={idx} style={{ fontSize: 11, fontWeight: 600, background: '#EFF6FF', color: '#1D4ED8', border: '1px solid #BFDBFE', padding: '2px 8px', borderRadius: 6 }}>
                      {att.name} ({att.size})
                    </span>
                  ))}
                </div>
              )}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#334155', cursor: 'pointer', padding: '4px 0' }}>
              <input
                type="checkbox"
                checked={disruptionForm.notifyControlTower}
                onChange={(e) => setDisruptionForm({ ...disruptionForm, notifyControlTower: e.target.checked })}
              />
              <span>Immediately notify Control Tower via alert broadcast</span>
            </label>

            <button
              type="submit"
              disabled={submittingAction}
              style={{ height: 40, padding: '0 14px', borderRadius: 8, background: '#DC2626', color: '#FFFFFF', border: 'none', fontSize: 13, fontWeight: 700, cursor: submittingAction ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: submittingAction ? 0.7 : 1 }}
            >
              <Send size={14} /> Submit Disruption &amp; Notify Control Tower
            </button>
          </form>

          {/* Reported Disruptions Status List */}
          <div className="panel" style={{ background: '#FFFFFF', padding: 24, borderRadius: 12, border: '1px solid #E2E8F0', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #F1F5F9', paddingBottom: 10, marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: '#0F172A' }}>
                Reported Disruptions Status
              </h3>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', background: '#F1F5F9', padding: '2px 8px', borderRadius: 9999 }}>
                {exceptions.length} Total
              </span>
            </div>
            {exceptions.length === 0 ? (
              <div style={{ padding: 48, textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                No disruptions reported in database.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 540, overflowY: 'auto', paddingRight: 4 }}>
                {exceptions.map((exc) => {
                  const sevUpper = (exc.severity || 'MEDIUM').toUpperCase();
                  const sevColor = sevUpper === 'CRITICAL' ? '#DC2626' : sevUpper === 'HIGH' ? '#D97706' : '#2563EB';
                  return (
                    <div key={exc.id} style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 10, border: '1px solid #E2E8F0', borderLeft: `3px solid ${sevColor}` }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: 13, color: '#0F172A' }}>{exc.title || exc.exception_type}</strong>
                        <StatusBadge status={(exc.status || 'OPEN').toLowerCase()} />
                      </div>
                      <div style={{ fontSize: 12, color: '#475569', marginTop: 5, lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {exc.description}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#64748B', marginTop: 8 }}>
                        <span>Severity: <strong style={{ color: sevColor }}>{sevUpper}</strong></span>
                        <span>{exc.created_at ? new Date(exc.created_at).toLocaleString() : ''}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // VIEW D: ACTIVITY HISTORY (carrier_history)
  return (
    <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A' }}>
            Carrier Activity History
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Complete audit trail of assigned shipments, accepted/rejected requests, vehicle &amp; driver assignments, and tracking milestones.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'assignments', label: 'Shipments & Requests' },
            { id: 'decisions', label: 'Accepted / Rejected' },
            { id: 'fleet', label: 'Vehicle & Driver History' },
            { id: 'execution', label: 'Execution & Tracking' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setHistoryTab(t.id)}
              style={{
                padding: '7px 12px',
                borderRadius: 6,
                border: historyTab === t.id ? '1px solid #0F172A' : '1px solid #CBD5E1',
                background: historyTab === t.id ? '#0F172A' : '#FFFFFF',
                color: historyTab === t.id ? '#FFFFFF' : '#475569',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="panel" style={{ background: '#FFFFFF', padding: 20, borderRadius: 10, border: '1px solid #E2E8F0' }}>
        {historyTab === 'assignments' && (
          recoveryPlans.length === 0 && shipments.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No assigned shipments or recovery requests recorded.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recoveryPlans.map((p) => (
                <div key={p.id} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{p.strategy || 'Recovery Request'}</strong>
                    <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{p.action_summary || 'Control Tower assignment'}</div>
                  </div>
                  <StatusBadge status={(p.status || 'proposed').toLowerCase()} />
                </div>
              ))}
            </div>
          )
        )}

        {historyTab === 'decisions' && (
          (() => {
            const decided = recoveryPlans.filter((p) =>
              ['ACCEPTED', 'REJECTED', 'DISPATCHED', 'COMPLETED', 'CANCELLED'].includes((p.status || '').toUpperCase())
            );
            return decided.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No accepted or rejected assignment decisions recorded.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {decided.map((p) => (
                  <div key={p.id} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong style={{ fontSize: 13, color: '#0F172A' }}>{p.strategy}</strong>
                      <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>{p.response_notes || 'Decision logged'}</div>
                    </div>
                    <StatusBadge status={(p.status || '').toLowerCase()} />
                  </div>
                ))}
              </div>
            );
          })()
        )}

        {historyTab === 'fleet' && (
          resources.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No vehicle or driver assignment history recorded.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {resources.map((r) => (
                <div key={r.id || r.resource_code} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{r.resource_code} &bull; {r.model} ({r.type})</strong>
                    <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                      Assigned: {r.assigned_driver || 'Unassigned'} &bull; Location: {r.current_location || 'Terminal'}
                    </div>
                  </div>
                  <StatusBadge status={(r.status || 'available').toLowerCase()} />
                </div>
              ))}
            </div>
          )
        )}

        {historyTab === 'execution' && (
          trackingEvents.length === 0 && auditLogs.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8', fontSize: 13 }}>No shipment execution or tracking updates recorded.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {trackingEvents.map((evt) => (
                <div key={evt.id} style={{ padding: '12px 14px', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: 13, color: '#0F172A' }}>{evt.event_type}</strong>
                    <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                      Location: {evt.location || 'Corridor'} &bull; {evt.description || evt.notes || ''}
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: '#64748B' }}>{evt.created_at ? new Date(evt.created_at).toLocaleString() : ''}</span>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}
