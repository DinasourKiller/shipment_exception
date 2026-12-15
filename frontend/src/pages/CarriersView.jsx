import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import Pagination from '../components/common/Pagination';
import CustomSelect from '../components/common/CustomSelect';
import { getAllowedTransportModes } from '../utils/carrierModes';
import {
  Truck,
  Plane,
  Ship,
  ShieldCheck,
  Phone,
  Mail,
  Plus,
  CheckCircle2,
  RefreshCw,
  Search,
  Filter,
  Send,
  Building2,
  Navigation,
  FileCheck,
  UserPlus,
  FileText,
  AlertTriangle,
  Package,
  Layers,
  Power,
  Upload,
  Calendar,
  ExternalLink,
  Edit2,
  Trash2,
  Eye,
  Download,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import api from '../services/api';
import CarrierSlaRagBuilder from '../components/sla/CarrierSlaRagBuilder';

export default function CarriersView() {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState('carriers'); // 'carriers' | 'shipments'
  const [carriers, setCarriers] = useState([]);
  const [shipments, setShipments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [onboardModalOpen, setOnboardModalOpen] = useState(false);
  const [editingCarrier, setEditingCarrier] = useState(null);
  const [dispatchModalOpen, setDispatchModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [docsModalOpen, setDocsModalOpen] = useState(false);
  const [carrierShipmentsModalOpen, setCarrierShipmentsModalOpen] = useState(false);
  const [carrierShipmentsSearch, setCarrierShipmentsSearch] = useState('');
  const [carrierShipmentsStatus, setCarrierShipmentsStatus] = useState('ALL');
  const [manualShipmentModalOpen, setManualShipmentModalOpen] = useState(false);
  const [selectedCarrier, setSelectedCarrier] = useState(null);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docUploadType, setDocUploadType] = useState('SLA');
  const [docUploadValidUntil, setDocUploadValidUntil] = useState('2028-12-31');
  const [docUploading, setDocUploading] = useState(false);
  const [docPreview, setDocPreview] = useState({ open: false, doc: null, url: '', text: '', contentType: '' });

  // Shipment filters
  const [shipmentStatusFilter, setShipmentStatusFilter] = useState('ALL');
  const [shipmentSearch, setShipmentSearch] = useState('');

  // Pagination states
  const [carrierPage, setCarrierPage] = useState(1);
  const [carrierPageSize, setCarrierPageSize] = useState(6);

  const [shipmentPage, setShipmentPage] = useState(1);
  const [shipmentPageSize, setShipmentPageSize] = useState(8);

  // Forms
  const emptyOnboardForm = {
    name: '',
    code: '',
    fleet_size: '',
    rating: '',
    contact: '',
    phone: '',
    email: '',
    carrier_types: ['Ground'],
    corridors: '',
  };

  const [onboardForm, setOnboardForm] = useState(emptyOnboardForm);
  const [onboardErrors, setOnboardErrors] = useState({});
  const [createLoginOnOnboard, setCreateLoginOnOnboard] = useState(false);
  const [onboardTempPassword, setOnboardTempPassword] = useState('');
  const [submittingOnboard, setSubmittingOnboard] = useState(false);
  const [slaDraftRules, setSlaDraftRules] = useState([]);
  const [deletedSlaRuleIds, setDeletedSlaRuleIds] = useState([]);
  const [loadingCarrierSla, setLoadingCarrierSla] = useState(false);
  const [slaDocName, setSlaDocName] = useState('');
  const [slaDocId, setSlaDocId] = useState(null);
  const [creatingAccount, setCreatingAccount] = useState(false);

  const [accountForm, setAccountForm] = useState({
    carrier_name: '',
    carrier_code: '',
    contact_name: '',
    email: '',
    temp_password: 'CarrierTemp2026!#',
    role_code: 'carrier',
  });
  const [accountErrors, setAccountErrors] = useState({});

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const CARRIER_CODE_REGEX = /^[A-Z0-9][A-Z0-9-_]{1,23}$/;
  const PHONE_CHARS_REGEX = /^\+?[\d\s\-()]+$/;

  const validatePhoneNumber = (rawPhone) => {
    const phone = (rawPhone || '').trim();
    if (!phone) return 'Dispatcher phone number is required.';
    if (!PHONE_CHARS_REGEX.test(phone)) {
      return 'Only digits, spaces, hyphens, parentheses, and a leading + are allowed.';
    }
    const compact = phone.replace(/[\s\-()]/g, '');
    const digits = compact.replace(/\D/g, '');
    if (/^(\d)\1+$/.test(digits)) {
      return 'Enter a real phone number (cannot be all identical digits).';
    }
    if (compact.startsWith('+')) {
      if (!/^\+[1-9]\d{6,14}$/.test(compact)) {
        return 'International format must be E.164: + followed by 7–15 digits (e.g. +91 9876543210).';
      }
    } else if (!/^\d{10}$/.test(compact)) {
      return 'Enter a 10-digit local number (e.g. 9876543210) or include country code with + (e.g. +1 555 234 5678).';
    }
    return undefined;
  };

  const validateOnboardForm = (form) => {
    const errs = {};
    const name = (form.name || '').trim();
    const code = (form.code || '').trim().toUpperCase();
    const phone = (form.phone || '').trim();
    const email = (form.email || '').trim();
    const contact = (form.contact || '').trim();
    const fleetSize = (form.fleet_size || '').trim();

    if (!name) {
      errs.name = 'Carrier legal name is required.';
    } else if (name.length < 2 || name.length > 120) {
      errs.name = 'Carrier name must be between 2 and 120 characters.';
    }

    if (!code) {
      errs.code = 'Carrier code is required.';
    } else if (!CARRIER_CODE_REGEX.test(code)) {
      errs.code = 'Use 2–24 uppercase letters, numbers, hyphens, or underscores (e.g. SWIFT-01).';
    } else if (!editingCarrier && carriers.some((c) => (c.code || '').toUpperCase() === code)) {
      errs.code = `Carrier code "${code}" already exists.`;
    }

    if (!fleetSize) {
      errs.fleet_size = 'Fleet capacity is required (e.g. 25 Vehicles).';
    } else {
      const numMatch = fleetSize.match(/^\d+/);
      const count = numMatch ? Number(numMatch[0]) : NaN;
      if (Number.isNaN(count) || count < 1 || count > 100000) {
        errs.fleet_size = 'Enter a valid positive fleet capacity (1–100,000).';
      }
    }

    if (!form.rating) {
      errs.rating = 'Safety score rating & grade is required.';
    }

    if (!contact) {
      errs.contact = 'Dispatcher contact name is required.';
    } else if (contact.length < 2 || /^\d+$/.test(contact)) {
      errs.contact = 'Enter a valid contact person name (minimum 2 letters).';
    }

    const phoneErr = validatePhoneNumber(phone);
    if (phoneErr) {
      errs.phone = phoneErr;
    }

    if (!email) {
      errs.email = 'Dispatcher email address is required.';
    } else if (!EMAIL_REGEX.test(email)) {
      errs.email = 'Enter a valid email address (e.g. dispatch@carrier.com).';
    }

    if (!editingCarrier && createLoginOnOnboard) {
      const pwd = onboardTempPassword || '';
      if (
        !pwd ||
        pwd.length < 8 ||
        !/[A-Z]/.test(pwd) ||
        !/[a-z]/.test(pwd) ||
        !/\d/.test(pwd) ||
        !/[^A-Za-z0-9]/.test(pwd)
      ) {
        errs.temp_password = 'Password must be 8+ chars with uppercase, lowercase, number, and symbol.';
      }
    }

    if (!form.carrier_types || form.carrier_types.length === 0) {
      errs.carrier_types = 'Select at least one transport mode.';
    }

    if (!slaDraftRules || slaDraftRules.length === 0) {
      errs.sla_rules = 'At least one SLA rule is mandatory for every Carrier (upload an SLA document or click + Add SLA Rule).';
    } else {
      const invalidRule = slaDraftRules.find(
        (r) =>
          Number(r.pickup_deadline_hours) < 0 ||
          Number(r.delivery_deadline_hours) <= 0 ||
          Number(r.delivery_deadline_hours) < Number(r.pickup_deadline_hours) ||
          Number(r.grace_period_minutes) < 0 ||
          Number(r.delay_penalty_per_hour) < 0
      );
      if (invalidRule) {
        errs.sla_rules = 'Each SLA rule must have Delivery >= Pickup (> 0h) and non-negative Grace/Penalty values.';
      }
    }

    return errs;
  };

  const validateAccountForm = (form) => {
    const errs = {};
    const email = (form.email || '').trim();
    const pwd = form.temp_password || '';

    if (!email) {
      errs.email = 'Dispatcher login email address is required.';
    } else if (!EMAIL_REGEX.test(email)) {
      errs.email = 'Enter a valid email address (e.g. ops@carrier.com).';
    }

    if (!pwd) {
      errs.temp_password = 'Temporary password is required.';
    } else if (
      pwd.length < 8 ||
      !/[A-Z]/.test(pwd) ||
      !/[a-z]/.test(pwd) ||
      !/\d/.test(pwd) ||
      !/[^A-Za-z0-9]/.test(pwd)
    ) {
      errs.temp_password = 'Password must be 8+ chars with uppercase, lowercase, number, and symbol.';
    }

    return errs;
  };

  const [manualShipmentForm, setManualShipmentForm] = useState({
    tracking_number: '',
    customer: '',
    customer_email: '',
    commodity: '',
    origin_city: '',
    destination_city: '',
    carrier_code: '',
    carrier_name: '',
    transport_mode: 'ROAD',
    target_temp: -20.0,
  });

  const [dispatchForm, setDispatchForm] = useState({
    shipment_id: '',
    spot_rate: 0,
    destination: '',
    instructions: '',
  });

  // Carrier Documents Map (Carrier ID -> Documents list)
  const [carrierDocs, setCarrierDocs] = useState({});

  useEffect(() => {
    loadCarrierStats();
    loadShipments();
  }, []);

  async function loadShipments() {
    try {
      const res = await api.getShipments({ page_size: 100 });
      if (res.ok && res.data?.data) {
        const items = res.data.data.items || res.data.data || [];
        setShipments(items);
        if (items.length > 0) {
          setDispatchForm((prev) => ({ ...prev, shipment_id: items[0].id }));
        }
      }
    } catch (e) {
      console.warn('Failed to load shipments:', e);
    }
  }

  async function loadCarrierStats() {
    setLoading(true);
    try {
      const [resRes, scoreRes, shipRes, usersRes, docsRes] = await Promise.allSettled([
        api.getResources(),
        api.getCarrierPerformance(),
        api.getShipments({ page_size: 100 }),
        api.getUsers({ page_size: 100 }),
        api.getDocuments({ entity_type: 'carrier' }),
      ]);

      const existingUsers =
        usersRes.status === 'fulfilled' && usersRes.value?.ok
          ? (usersRes.value.data?.items || usersRes.value.data?.data?.items || usersRes.value.data?.data || [])
          : [];

      const carrierMap = {};

      // 1. Load persisted Carrier Partner records from PostgreSQL (fleet_resources type='Carrier')
      if (resRes.status === 'fulfilled' && resRes.value?.ok && Array.isArray(resRes.value.data?.data)) {
        resRes.value.data.data
          .filter((r) => r.type === 'Carrier')
          .forEach((r) => {
            const [contactPart, phonePart] = (r.assigned_driver || '').split('|').map((s) => s.trim());
            const storedRating =
              r.current_location && (r.current_location.includes('Grade') || r.current_location.includes('/ 5.0'))
                ? r.current_location
                : '';
            carrierMap[r.resource_code] = {
              dbId: r.id,
              id: r.resource_code,
              code: r.resource_code,
              name: r.carrier_name || r.model,
              fleet_size: r.capacity || 'Not specified',
              rating: storedRating || 'Not Rated',
              active_shipments: 0,
              status: r.status || 'Active',
              contact: contactPart || '—',
              phone: phonePart || '',
              email: r.plate_number || '',
              carrier_types: (r.category || 'Ground').split(',').map((s) => s.trim()),
              corridors: storedRating ? '' : (r.current_location || ''),
              backendHasLogin: r.has_login === true,
              backendLoginActive: r.login_active === true,
            };
          });
      }

      // 2. Merge live shipment counts & performance scorecards ONLY for registered carriers
      if (scoreRes.status === 'fulfilled' && scoreRes.value?.ok && scoreRes.value?.data?.data?.carriers) {
        scoreRes.value.data.data.carriers.forEach((c) => {
          const existing = carrierMap[c.carrier_code];
          if (!existing) return;
          const computedRating = `${((c.performance_score || 90) / 20).toFixed(1)} / 5.0 (Grade ${c.rating_grade || 'A'})`;
          carrierMap[c.carrier_code] = {
            ...existing,
            fleet_size: existing.fleet_size && existing.fleet_size !== 'Not specified' ? existing.fleet_size : `${c.total_shipments || 0} Loads`,
            rating: existing.rating && existing.rating !== 'Not Rated' ? existing.rating : computedRating,
            active_shipments: c.total_shipments || 0,
          };
        });
      } else if (shipRes.status === 'fulfilled' && shipRes.value?.ok && shipRes.value?.data?.data) {
        const rawShipments = shipRes.value.data.data.items || shipRes.value.data.data || [];
        rawShipments.forEach((s) => {
          const code = s.carrier_code || '';
          if (code && carrierMap[code]) {
            carrierMap[code].active_shipments += 1;
          }
        });
      }

      const items = Object.values(carrierMap).map((c) => {
        const matchedUser = existingUsers.find(
          (u) =>
            (c.email && u.email?.toLowerCase() === c.email.toLowerCase()) ||
            (c.name && u.full_name?.toLowerCase().startsWith(`${c.name.toLowerCase()} (`)) ||
            (c.name && u.full_name?.toLowerCase() === c.name.toLowerCase())
        );
        const hasLogin = matchedUser ? true : !!c.backendHasLogin;
        const loginActive = matchedUser ? matchedUser.is_active !== false : !!c.backendLoginActive;
        const effectiveStatus = hasLogin && !loginActive ? 'Deactivated' : c.status;
        return {
          ...c,
          status: effectiveStatus,
          hasLogin,
          loginActive,
          loginEmail: matchedUser?.email || c.email || '',
        };
      });
      setCarriers(items);

      // Load persisted compliance & SLA documents grouped by carrier code
      const groupedDocs = {};
      items.forEach((c) => {
        groupedDocs[c.code || c.id] = [];
      });
      if (docsRes.status === 'fulfilled' && docsRes.value?.ok && Array.isArray(docsRes.value.data?.data)) {
        docsRes.value.data.data.forEach((d) => {
          const key = d.entity_id;
          if (!groupedDocs[key]) groupedDocs[key] = [];
          groupedDocs[key].push(d);
        });
      }
      setCarrierDocs(groupedDocs);
    } catch (e) {
      console.warn('Error loading carrier shipment stats:', e);
      setCarriers([]);
    } finally {
      setLoading(false);
    }
  }

  // Handle Onboard Carrier Submit
  const handleOnboardSubmit = async (e) => {
    e.preventDefault();
    const errs = validateOnboardForm(onboardForm);
    setOnboardErrors(errs);
    if (Object.keys(errs).length > 0) {
      showToast('Please fix the highlighted validation errors before submitting.', 'warning');
      return;
    }

    const code = onboardForm.code.trim().toUpperCase();
    const name = onboardForm.name.trim();
    const contactStr = `${onboardForm.contact.trim()} | ${onboardForm.phone.trim()}`;

    setSubmittingOnboard(true);
    try {
      if (!editingCarrier && createLoginOnOnboard) {
        const normalizedEmail = onboardForm.email.trim().toLowerCase();
        const existingCheck = await api.getUsers({ search: normalizedEmail, page_size: 20 });
        if (existingCheck.ok && existingCheck.data) {
          const existingList = existingCheck.data.items || existingCheck.data.data?.items || existingCheck.data.data || [];
          if (existingList.some((u) => (u.email || '').toLowerCase() === normalizedEmail)) {
            setOnboardErrors((prev) => ({
              ...prev,
              email: 'A user account with this email already exists. Use a different email or uncheck Create Login.',
            }));
            showToast('That email already has a user account.', 'warning');
            return;
          }
        }
      }

      let saveRes;
      if (editingCarrier?.dbId) {
        saveRes = await api.updateResource(editingCarrier.dbId, {
          model: name,
          carrier_name: name,
          category: onboardForm.carrier_types.join(', '),
          plate_number: onboardForm.email?.trim() || null,
          capacity: onboardForm.fleet_size?.trim() || null,
          current_location: onboardForm.rating || null,
          assigned_driver: contactStr,
        });
      } else {
        saveRes = await api.createResource({
          resource_code: code,
          type: 'Carrier',
          category: onboardForm.carrier_types.join(', '),
          model: name,
          plate_number: onboardForm.email?.trim() || null,
          capacity: onboardForm.fleet_size?.trim() || null,
          carrier_id: code,
          carrier_name: name,
          status: 'Active',
          current_location: onboardForm.rating || null,
          assigned_driver: contactStr,
        });
      }

      if (!saveRes.ok) {
        showToast(saveRes.data?.error?.message || saveRes.data?.detail || 'Failed to save carrier in PostgreSQL', 'error');
        return;
      }

      if (!editingCarrier && createLoginOnOnboard) {
        try {
          let carrierRoleIds = [];
          const rolesRes = await api.getRoles();
          if (rolesRes.ok && rolesRes.data) {
            const rolesList = rolesRes.data.data || rolesRes.data.items || rolesRes.data || [];
            const carrierRole = rolesList.find((r) => (r.name || '').toLowerCase().includes('carrier'));
            if (carrierRole?.id) carrierRoleIds = [carrierRole.id];
          }
          if (carrierRoleIds.length === 0) {
            showToast(`Carrier "${name}" saved, but Carrier role was not found in database.`, 'warning');
          } else {
            const loginRes = await api.createUser({
              email: onboardForm.email.trim().toLowerCase(),
              full_name: `${name} (${onboardForm.contact.trim() || 'Carrier Operator'})`,
              password: onboardTempPassword,
              role_ids: carrierRoleIds,
              is_active: true,
              is_verified: true,
              send_welcome_email: true,
            });
            if (loginRes.ok) {
              const created = loginRes.data?.data;
              if (created?.welcome_email_sent === true) {
                showToast(`Carrier "${name}" saved & login credentials emailed to ${onboardForm.email}!`, 'success');
              } else if (created?.welcome_email_sent === false) {
                showToast(
                  `Carrier "${name}" & login created, but email failed: ${created?.welcome_email_error || 'SMTP error'}.`,
                  'warning'
                );
              } else {
                showToast(`Carrier "${name}" & portal login created!`, 'success');
              }
            } else {
              showToast(
                `Carrier "${name}" saved, but login creation failed: ${loginRes.data?.error?.message || loginRes.data?.detail || 'Error'}`,
                'warning'
              );
            }
          }
        } catch (loginErr) {
          showToast(`Carrier "${name}" saved, but login creation hit a network error.`, 'warning');
        }
      } else {
        showToast(
          editingCarrier ? `Carrier partner "${name}" updated in PostgreSQL!` : `Carrier partner "${name}" successfully saved to PostgreSQL!`,
          'success'
        );
      }

      if (deletedSlaRuleIds.length > 0 || slaDraftRules.length > 0) {
        try {
          for (const delId of deletedSlaRuleIds) {
            await api.deleteSlaRule(delId);
          }

          const existingRules = slaDraftRules.filter((r) => !!r.dbId);
          const newRules = slaDraftRules.filter((r) => !r.dbId);

          for (const r of existingRules) {
            await api.updateSlaRule(r.dbId, {
              name: r.name,
              tier: r.customer_tier || 'Tier 1 Strategic',
              modality: r.fleet_type,
              priority: r.priority || 'MEDIUM',
              fleet_type: r.fleet_type,
              cargo_category: r.cargo_category || 'Normal',
              carrier_code: code,
              carrier_name: name,
              customer_tier: r.customer_tier || 'Standard',
              customer_expectations: r.customer_expectations || null,
              pickup_deadline_hours: Number(r.pickup_deadline_hours) || 2,
              delivery_deadline_hours: Number(r.delivery_deadline_hours) || 24,
              grace_period_minutes: parseInt(r.grace_period_minutes, 10) || 30,
              delay_penalty_per_hour: Number(r.delay_penalty_per_hour) || 0,
              max_penalty_cap: Number(r.max_penalty_cap) || 10000,
              target_compliance_pct: Number(r.target_compliance_pct) || 98,
              description: r.description || null,
            });
          }

          if (newRules.length > 0) {
            const batchPayload = newRules.map((r) => ({
              rule_code: r.rule_code,
              name: r.name,
              tier: r.customer_tier || 'Tier 1 Strategic',
              modality: r.fleet_type,
              priority: r.priority || 'MEDIUM',
              fleet_type: r.fleet_type,
              cargo_category: r.cargo_category || 'Normal',
              carrier_code: code,
              carrier_name: name,
              customer_tier: r.customer_tier || 'Standard',
              customer_expectations: r.customer_expectations || null,
              pickup_deadline_hours: Number(r.pickup_deadline_hours) || 2,
              delivery_deadline_hours: Number(r.delivery_deadline_hours) || 24,
              grace_period_minutes: parseInt(r.grace_period_minutes, 10) || 30,
              delay_penalty_per_hour: Number(r.delay_penalty_per_hour) || 0,
              max_penalty_cap: Number(r.max_penalty_cap) || 10000,
              target_compliance_pct: Number(r.target_compliance_pct) || 98,
              description: r.description || null,
              source_document: slaDocName || null,
              rag_extracted: !!slaDocName,
              approval_status: 'APPROVED',
              is_active: true,
            }));
            const slaRes = await api.batchCreateSlaRules(batchPayload);
            if (slaRes.ok) {
              showToast(`Configured ${batchPayload.length} new SLA commitment(s) for ${name}.`, 'success');
            }
          } else if (existingRules.length > 0 || deletedSlaRuleIds.length > 0) {
            showToast(`Updated SLA commitments for ${name}.`, 'success');
          }
        } catch {
          showToast(`Carrier "${name}" saved, but SLA sync encountered an issue.`, 'warning');
        }
      }

      if (slaDocId) {
        try {
          await api.linkDocument(slaDocId, {
            entity_type: 'carrier',
            entity_id: code,
            document_type: 'SLA',
          });
        } catch {
          // Non-blocking
        }
      }

      await loadCarrierStats();
      setEditingCarrier(null);
      setCreateLoginOnOnboard(false);
      setOnboardTempPassword('');
      setSlaDraftRules([]);
      setDeletedSlaRuleIds([]);
      setSlaDocName('');
      setSlaDocId(null);
      setOnboardModalOpen(false);
      setOnboardForm(emptyOnboardForm);
    } catch (err) {
      showToast('Network error saving carrier to database', 'error');
    } finally {
      setSubmittingOnboard(false);
    }
  };

  const handleOpenEditCarrier = async (carrier) => {
    setEditingCarrier(carrier);
    setOnboardErrors({});
    setSlaDraftRules([]);
    setDeletedSlaRuleIds([]);
    setSlaDocName('');
    setSlaDocId(null);
    setOnboardForm({
      name: carrier.name || '',
      code: carrier.code || '',
      fleet_size: carrier.fleet_size === 'Not specified' || carrier.fleet_size === '0 Vehicles' ? '' : (carrier.fleet_size || ''),
      rating: carrier.rating === 'Not Rated' || carrier.rating === 'N/A' ? '' : (carrier.rating || ''),
      contact: carrier.contact === '—' || carrier.contact === 'Dispatcher' ? '' : (carrier.contact || ''),
      phone: carrier.phone === 'N/A' || carrier.phone === 'Not provided' ? '' : (carrier.phone || ''),
      email: carrier.email || '',
      carrier_types: carrier.carrier_types?.length ? carrier.carrier_types : ['Ground'],
      corridors: carrier.corridors || '',
    });
    setOnboardModalOpen(true);

    if (carrier.code || carrier.name) {
      setLoadingCarrierSla(true);
      try {
        const res = await api.getSlaRules(carrier.code ? { carrier_code: carrier.code } : {});
        if (res.ok && Array.isArray(res.data?.data)) {
          const codeLow = (carrier.code || '').trim().toLowerCase();
          const nameLow = (carrier.name || '').trim().toLowerCase();
          const matching = res.data.data.filter((r) => {
            const rc = (r.carrier_code || '').trim().toLowerCase();
            const rn = (r.carrier_name || '').trim().toLowerCase();
            if (codeLow && rc) return rc === codeLow;
            return nameLow && rn === nameLow;
          });
          const mapped = matching.map((r) => ({
            dbId: r.id,
            rule_code: r.rule_code,
            name: r.name,
            priority: r.priority || 'MEDIUM',
            fleet_type: r.fleet_type || r.modality || 'Ground',
            cargo_category: r.cargo_category || 'Normal',
            customer_tier: r.customer_tier || 'Standard',
            customer_expectations: r.customer_expectations || '',
            pickup_deadline_hours: r.pickup_deadline_hours,
            delivery_deadline_hours: r.delivery_deadline_hours,
            grace_period_minutes: r.grace_period_minutes,
            delay_penalty_per_hour: r.delay_penalty_per_hour,
            max_penalty_cap: r.max_penalty_cap,
            target_compliance_pct: r.target_compliance_pct,
            description: r.description || '',
            source_document: r.source_document || '',
            rag_extracted: !!r.rag_extracted,
          }));
          setSlaDraftRules(mapped);
          const firstDoc = mapped.find((m) => m.source_document)?.source_document || '';
          setSlaDocName(firstDoc);
        }
      } catch (e) {
        console.warn('Could not load carrier SLA rules:', e);
      } finally {
        setLoadingCarrierSla(false);
      }
    }
  };

  const handleDeleteCarrier = async (carrier) => {
    if (!carrier.dbId) {
      showToast('Cannot delete derived shipment carrier without a database record.', 'warning');
      return;
    }
    try {
      const res = await api.deleteResource(carrier.dbId);
      if (res.ok) {
        showToast(`Carrier "${carrier.name}" deleted from PostgreSQL.`, 'info');
        await loadCarrierStats();
      } else {
        showToast(res.data?.detail || 'Failed to delete carrier.', 'error');
      }
    } catch (err) {
      showToast('Error deleting carrier.', 'error');
    }
  };

  // Toggle Carrier Status (Activate / Deactivate)
  const handleToggleStatus = async (carrierId) => {
    const target = carriers.find((c) => c.id === carrierId);
    if (!target) return;
    const newStatus = target.status === 'Active' ? 'Deactivated' : 'Active';
    if (target.dbId) {
      const res = await api.updateResource(target.dbId, { status: newStatus });
      if (!res.ok) {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to update carrier status.', 'error');
        return;
      }
    }
    setCarriers((prev) =>
      prev.map((c) => {
        if (c.id === carrierId) {
          showToast(`Carrier ${c.name} account ${newStatus.toLowerCase()}!`, newStatus === 'Active' ? 'success' : 'warning');
          return {
            ...c,
            status: newStatus,
            loginActive: c.hasLogin ? newStatus === 'Active' : false,
          };
        }
        return c;
      })
    );
  };

  // Generate cryptographically random temporary password
  const generateSecureTempPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
    const arr = new Uint32Array(16);
    window.crypto.getRandomValues(arr);
    return Array.from(arr, (x) => chars[x % chars.length]).join('');
  };

  // Open Account Creation Modal
  const handleOpenAccountModal = (carrier) => {
    setSelectedCarrier(carrier);
    setAccountErrors({});
    setAccountForm({
      carrier_name: carrier.name,
      carrier_code: carrier.code,
      contact_name: carrier.contact === '—' ? '' : carrier.contact,
      email: carrier.email || '',
      temp_password: generateSecureTempPassword(),
      role_code: 'carrier',
    });
    setAccountModalOpen(true);
  };

  // Submit Carrier Account Creation
  const handleAccountSubmit = async (e) => {
    e.preventDefault();
    const errs = validateAccountForm(accountForm);
    setAccountErrors(errs);
    if (Object.keys(errs).length > 0) {
      showToast('Please fix the validation errors before dispatching credentials.', 'warning');
      return;
    }
    setCreatingAccount(true);
    try {
      // Resolve the exact UUID of the 'Carrier' role from PostgreSQL
      let carrierRoleIds = [];
      const rolesRes = await api.getRoles();
      if (rolesRes.ok && rolesRes.data) {
        const rolesList = rolesRes.data.data || rolesRes.data.items || rolesRes.data || [];
        const carrierRole = rolesList.find((r) => (r.name || '').toLowerCase().includes('carrier'));
        if (carrierRole?.id) {
          carrierRoleIds = [carrierRole.id];
        }
      }

      if (carrierRoleIds.length === 0) {
        showToast('Could not locate Carrier role in database. Please verify roles.', 'error');
        return;
      }

      const normalizedEmail = accountForm.email.trim().toLowerCase();
      const res = await api.createUser({
        email: normalizedEmail,
        full_name: `${accountForm.carrier_name} (${accountForm.contact_name || 'Carrier Operator'})`,
        password: accountForm.temp_password,
        role_ids: carrierRoleIds,
        is_active: true,
        is_verified: true,
        send_welcome_email: true,
      });

      if (res.ok) {
        if (selectedCarrier?.dbId && selectedCarrier.email?.toLowerCase() !== normalizedEmail) {
          await api.updateResource(selectedCarrier.dbId, { plate_number: normalizedEmail });
        }
        const created = res.data?.data;
        if (created?.welcome_email_sent === true) {
          showToast(`Carrier login created & credentials emailed to ${normalizedEmail}!`, 'success');
        } else if (created?.welcome_email_sent === false) {
          showToast(
            `Carrier login created, but email failed: ${created?.welcome_email_error || 'SMTP error'}. Check Email Gateway in Settings.`,
            'warning'
          );
        } else {
          showToast(`Carrier login created for ${normalizedEmail}.`, 'success');
        }
        setAccountModalOpen(false);
        await loadCarrierStats();
      } else {
        const errMsg = res.data?.error?.message || res.data?.detail || 'Failed to create Carrier login account';
        showToast(errMsg, 'error');
      }
    } catch (err) {
      showToast('Network error creating Carrier login account', 'error');
    } finally {
      setCreatingAccount(false);
    }
  };

  const refreshCarrierDocuments = async (carrierCode) => {
    setDocsLoading(true);
    try {
      const res = await api.getDocuments({ entity_type: 'carrier', entity_id: carrierCode });
      if (res.ok && Array.isArray(res.data?.data)) {
        setCarrierDocs((prev) => ({ ...prev, [carrierCode]: res.data.data }));
      }
    } finally {
      setDocsLoading(false);
    }
  };

  // Open Associated Shipments Modal for Carrier
  const handleOpenShipmentsModal = async (carrier) => {
    setSelectedCarrier(carrier);
    setCarrierShipmentsSearch('');
    setCarrierShipmentsStatus('ALL');
    setCarrierShipmentsModalOpen(true);
    if (shipments.length === 0) {
      await loadShipments();
    }
  };

  // Open Document Maintenance Modal
  const handleOpenDocsModal = async (carrier) => {
    setSelectedCarrier(carrier);
    setDocsModalOpen(true);
    await refreshCarrierDocuments(carrier.code || carrier.id);
  };

  // Upload Document for Carrier (reusable pattern for all entity documents)
  const handleUploadCarrierDoc = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedCarrier) return;
    setDocUploading(true);
    try {
      const carrierKey = selectedCarrier.code || selectedCarrier.id;
      const res = await api.uploadDocument(file, {
        entity_type: 'carrier',
        entity_id: carrierKey,
        document_type: docUploadType,
        valid_until: docUploadValidUntil,
      });
      if (res.ok) {
        showToast(`Uploaded '${file.name}' (${docUploadType}) successfully.`, 'success');
        await refreshCarrierDocuments(carrierKey);
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to upload document.', 'error');
      }
    } finally {
      setDocUploading(false);
    }
  };

  // Preview Document in Modal
  const handlePreviewDoc = async (doc) => {
    const res = await api.fetchDocumentBlob(doc.id, 'preview');
    if (!res.ok) {
      showToast('Failed to load document preview.', 'error');
      return;
    }
    const ct = (res.contentType || doc.content_type || '').toLowerCase();
    const isText = ct.startsWith('text/') || /\.(txt|md|csv)$/i.test(doc.original_filename || '');
    if (isText) {
      const text = await res.blob.text();
      setDocPreview({ open: true, doc, url: '', text, contentType: ct });
    } else {
      const url = URL.createObjectURL(res.blob);
      setDocPreview({ open: true, doc, url, text: '', contentType: ct });
    }
  };

  const closeDocPreview = () => {
    if (docPreview.url) URL.revokeObjectURL(docPreview.url);
    setDocPreview({ open: false, doc: null, url: '', text: '', contentType: '' });
  };

  // Download Document
  const handleDownloadDoc = async (doc) => {
    const res = await api.fetchDocumentBlob(doc.id, 'download');
    if (!res.ok) {
      showToast('Failed to download document.', 'error');
      return;
    }
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.original_filename || 'document';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Renew Document in Modal
  const handleRenewDoc = async (carrierId, doc) => {
    const res = await api.renewDocument(doc.id, '2028-12-31');
    if (res.ok) {
      showToast('Document verified and expiration date extended to 2028-12-31!', 'success');
      await refreshCarrierDocuments(carrierId);
    } else {
      showToast('Failed to renew document.', 'error');
    }
  };

  // Handle Manual Shipment Submission (TMS Offline Fallback)
  const handleManualShipmentSubmit = async (e) => {
    e.preventDefault();
    const effectiveCarrierCode = (manualShipmentForm.carrier_code || carriers[0]?.code || '').trim();
    const matchedCarrier = carriers.find((c) => c.code === effectiveCarrierCode);
    const effectiveCarrierName = (manualShipmentForm.carrier_name || matchedCarrier?.name || '').trim();

    if (
      !manualShipmentForm.tracking_number.trim() ||
      !manualShipmentForm.customer.trim() ||
      !manualShipmentForm.customer_email.trim() ||
      !effectiveCarrierCode ||
      !manualShipmentForm.origin_city.trim() ||
      !manualShipmentForm.destination_city.trim()
    ) {
      showToast('Please fill in Tracking Reference, Customer Name, Customer Email, Carrier, Origin, and Destination.', 'warning');
      return;
    }

    try {
      const payload = {
        order_number: manualShipmentForm.customer.trim() || manualShipmentForm.tracking_number.trim(),
        tracking_number: manualShipmentForm.tracking_number.trim(),
        shipper_name: manualShipmentForm.customer.trim(),
        customer_email: manualShipmentForm.customer_email.trim().toLowerCase(),
        carrier_code: effectiveCarrierCode,
        carrier_name: effectiveCarrierName,
        origin_city: manualShipmentForm.origin_city.trim(),
        destination_city: manualShipmentForm.destination_city.trim(),
        total_packages: 1,
        total_weight_kg: 100,
        cargo_description: manualShipmentForm.commodity.trim() || 'Standard Freight Cargo',
        transport_mode: manualShipmentForm.transport_mode,
      };

      const res = await api.createShipment(payload);
      if (res.ok && res.data?.data) {
        showToast(`Shipment "${payload.order_number}" created in PostgreSQL!`, 'success');
        setShipments((prev) => [res.data.data, ...prev]);
        setManualShipmentModalOpen(false);
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to create shipment in database', 'error');
      }
    } catch (err) {
      showToast('Network error creating shipment in database', 'error');
    }
  };

  // Filter Carriers
  const filteredCarriers = carriers.filter((c) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q) ||
      c.contact.toLowerCase().includes(q)
    );
  });

  const totalCarriers = filteredCarriers.length;
  const startCarrierIndex = (carrierPage - 1) * carrierPageSize;
  const paginatedCarriers = filteredCarriers.slice(startCarrierIndex, startCarrierIndex + carrierPageSize);

  // Filter Shipments
  const filteredShipments = shipments.filter((s) => {
    // Status filter
    if (shipmentStatusFilter === 'ACTIVE') {
      const st = (s.status || '').toUpperCase();
      if (st === 'DELIVERED' || st === 'CANCELLED' || st === 'CLOSED') return false;
    } else if (shipmentStatusFilter === 'DELIVERED') {
      if ((s.status || '').toUpperCase() !== 'DELIVERED') return false;
    } else if (shipmentStatusFilter === 'CLOSED') {
      const st = (s.status || '').toUpperCase();
      if (st !== 'CANCELLED' && st !== 'CLOSED') return false;
    }

    // Search query
    if (shipmentSearch) {
      const q = shipmentSearch.toLowerCase();
      const match =
        (s.tracking_number && s.tracking_number.toLowerCase().includes(q)) ||
        (s.order_number && s.order_number.toLowerCase().includes(q)) ||
        (s.carrier_name && s.carrier_name.toLowerCase().includes(q)) ||
        (s.origin_city && s.origin_city.toLowerCase().includes(q)) ||
        (s.destination_city && s.destination_city.toLowerCase().includes(q));
      if (!match) return false;
    }

    return true;
  });

  const totalShipments = filteredShipments.length;
  const startShipmentIndex = (shipmentPage - 1) * shipmentPageSize;
  const paginatedShipments = filteredShipments.slice(startShipmentIndex, startShipmentIndex + shipmentPageSize);

  const totalActiveLoads = carriers.reduce((sum, c) => sum + (c.active_shipments || 0), 0);

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              Carrier Management &amp; Freight Governance
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 9999, background: '#EEF2FF', color: '#0F172A', border: '1px solid #C7D2FE' }}>
              Admin Scope
            </span>
          </div>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Carrier login dispatch, compliance documentation, fleet activation/deactivation, and manual shipment fallback management.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            onClick={() => {
              loadCarrierStats();
              loadShipments();
            }}
            disabled={loading}
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#334155',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          {activeTab === 'carriers' ? (
            <button
              onClick={() => {
                setEditingCarrier(null);
                setOnboardForm(emptyOnboardForm);
                setOnboardErrors({});
                setCreateLoginOnOnboard(false);
                setOnboardTempPassword('');
                setSlaDraftRules([]);
                setDeletedSlaRuleIds([]);
                setSlaDocName('');
                setSlaDocId(null);
                setOnboardModalOpen(true);
              }}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                background: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 1px 2px rgba(24, 33, 126, 0.15)',
              }}
            >
              <Plus size={15} />
              <span>Add Carrier Partner</span>
            </button>
          ) : (
            <button
              onClick={() => {
                const activeCarriers = carriers.filter((c) => (c.status || 'Active').toLowerCase() === 'active');
                const firstCarrier = activeCarriers[0] || carriers[0];
                const allowedModes = getAllowedTransportModes(firstCarrier?.carrier_types);
                setManualShipmentForm((prev) => ({
                  ...prev,
                  carrier_code: firstCarrier?.code || prev.carrier_code || '',
                  carrier_name: firstCarrier?.name || prev.carrier_name || '',
                  transport_mode: allowedModes.some((m) => m.value === prev.transport_mode)
                    ? prev.transport_mode
                    : allowedModes[0]?.value || 'ROAD',
                }));
                setManualShipmentModalOpen(true);
              }}
              style={{
                padding: '8px 16px',
                borderRadius: 9999,
                background: '#0F172A',
                color: '#FFFFFF',
                border: 'none',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.14)',
              }}
            >
              <Plus size={15} />
              <span>Create Shipment</span>
            </button>
          )}
        </div>
      </div>

      {/* Primary Scope Tabs */}
      <div style={{ display: 'flex', gap: 10, background: '#FFFFFF', padding: '6px 10px', borderRadius: 16, border: '1px solid #E2E8F0' }}>
        <button
          onClick={() => setActiveTab('carriers')}
          style={{
            padding: '8px 18px',
            borderRadius: 8,
            border: 'none',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: activeTab === 'carriers' ? '#0F172A' : 'transparent',
            color: activeTab === 'carriers' ? '#FFFFFF' : '#64748B',
            transition: 'all 0.15s ease',
          }}
        >
          <Truck size={15} />
          <span>Carrier Directory &amp; Governance ({carriers.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('shipments')}
          style={{
            padding: '8px 18px',
            borderRadius: 8,
            border: 'none',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: activeTab === 'shipments' ? '#0F172A' : 'transparent',
            color: activeTab === 'shipments' ? '#FFFFFF' : '#64748B',
            transition: 'all 0.15s ease',
          }}
        >
          <Package size={15} />
          <span>Shipment Management &amp; Fallback ({shipments.length})</span>
        </button>
      </div>

      {/* TAB 1: CARRIER DIRECTORY */}
      {activeTab === 'carriers' && (
        <>
          {/* Overview Stat Counters */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: 14 }}>
            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Active Carrier Partners
              </span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', marginTop: 4 }}>
                {carriers.filter((c) => c.status === 'Active').length} / {carriers.length}
              </div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>Verified fleet network</span>
            </div>

            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#059669', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Active Dispatched Loads
              </span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#059669', marginTop: 4 }}>
                {totalActiveLoads} loads
              </div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>Live transit across corridors</span>
            </div>

            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#2563EB', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Document Compliance
              </span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#2563EB', marginTop: 4 }}>
                {carriers.length > 0
                  ? `${Math.round(
                      (Object.values(carrierDocs).flat().filter((d) => d.verified).length /
                        Math.max(1, Object.values(carrierDocs).flat().length)) *
                        100
                    )}% Certified`
                  : '0%'}
              </div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>
                {carriers.length > 0 ? 'Agreements & SLA Compliance' : 'No carrier documents in database'}
              </span>
            </div>

            <div className="panel" style={{ padding: '14px 18px', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#7C3AED', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Average Safety Rating
              </span>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#7C3AED', marginTop: 4 }}>
                {carriers.length > 0
                  ? `${(
                      carriers.reduce((sum, c) => sum + (parseFloat(c.rating) || 0), 0) /
                      carriers.length
                    ).toFixed(1)} / 5.0`
                  : '0.0 / 5.0'}
              </div>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>
                {carriers.length > 0 ? 'Computed from active carriers' : 'No safety audits recorded'}
              </span>
            </div>
          </div>

          {/* Search Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '12px 18px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, maxWidth: 380, position: 'relative' }}>
              <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: 12 }} />
              <input
                type="text"
                placeholder="Search carriers by name, code, contact or email..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCarrierPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '7px 12px 7px 34px',
                  borderRadius: 6,
                  border: '1px solid #CBD5E1',
                  fontSize: 12,
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>
              Showing {paginatedCarriers.length} of {totalCarriers} carrier partners
            </div>
          </div>

          {/* Carrier Cards Grid */}
          {loading ? (
            <div className="panel" style={{ padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 10px', color: '#0F172A' }} />
              <div style={{ fontSize: 13, fontWeight: 600 }}>Loading certified carrier network from database...</div>
            </div>
          ) : paginatedCarriers.length === 0 ? (
            <div className="panel" style={{ padding: '50px 20px', textAlign: 'center', color: '#64748B', background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0' }}>
              <Truck size={32} style={{ margin: '0 auto 10px', color: '#94A3B8' }} />
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>No matching carrier partners found</div>
              <p style={{ fontSize: 12, color: '#64748B', margin: '4px 0 0' }}>Try refining your search keyword.</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 460px), 1fr))', gap: 16, alignItems: 'stretch' }}>
              {paginatedCarriers.map((c) => {
                const isActive = c.status === 'Active';
                return (
                  <div
                    key={c.id}
                    className="panel"
                    style={{
                      padding: '18px 22px',
                      background: '#FFFFFF',
                      borderRadius: 10,
                      border: `1px solid ${isActive ? '#E2E8F0' : '#FECACA'}`,
                      boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                      display: 'flex',
                      flexDirection: 'column',
                      opacity: isActive ? 1 : 0.85,
                      minWidth: 0,
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: 11, fontWeight: 800, color: '#0F172A', background: '#EEF2FF', padding: '3px 10px', borderRadius: 9999, border: '1px solid #C7D2FE' }}>
                              {c.code || c.id}
                            </span>
                            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0F172A' }}>{c.name}</h3>
                          </div>
                          <div style={{ fontSize: 12, color: '#64748B', marginTop: 6 }}>
                            Capacity: <strong style={{ color: '#334155' }}>{c.fleet_size}</strong> • Safety:{' '}
                            <strong style={{ color: c.rating && c.rating !== 'Not Rated' ? '#166534' : '#64748B' }}>
                              {c.rating || 'Not Rated'}
                            </strong>
                          </div>
                        </div>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '3px 10px',
                            borderRadius: 9999,
                            background: isActive ? '#DCFCE7' : '#FEE2E2',
                            color: isActive ? '#15803D' : '#B91C1C',
                          }}
                        >
                          {c.status}
                        </span>
                      </div>

                      <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 12, marginBottom: 14, border: '1px solid #F1F5F9' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                          <span style={{ color: '#64748B' }}>Live Assigned Shipments:</span>
                          <strong style={{ color: '#0F172A', fontWeight: 700 }}>{c.active_shipments} active loads</strong>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                          <span style={{ color: '#64748B' }}>Transport Modes:</span>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {(c.carrier_types && c.carrier_types.length > 0 ? c.carrier_types : ['Ground']).map((mode) => (
                              <span
                                key={mode}
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '2px 9px',
                                  borderRadius: 9999,
                                  background: mode === 'Air' ? '#EFF6FF' : mode === 'Water' ? '#ECFEFF' : '#F0FDF4',
                                  color: mode === 'Air' ? '#1D4ED8' : mode === 'Water' ? '#0E7490' : '#15803D',
                                  border: `1px solid ${mode === 'Air' ? '#BFDBFE' : mode === 'Water' ? '#A5F3FC' : '#BBF7D0'}`,
                                }}
                              >
                                {mode}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 12, marginTop: 'auto', borderTop: '1px solid #F1F5F9' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, color: '#475569' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <Phone size={13} color="#64748B" />
                          <strong style={{ color: c.phone ? '#0F172A' : '#94A3B8', fontWeight: 600 }}>
                            {c.phone || 'Not provided'}
                          </strong>
                        </span>
                        <span>Contact: <strong style={{ color: '#0F172A' }}>{c.contact || '—'}</strong></span>
                      </div>

                      {/* Carrier Management Governance Actions */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          {c.hasLogin ? (
                            <span
                              title={c.loginActive ? `Login active: ${c.loginEmail}` : `Login inactive: ${c.loginEmail}`}
                              style={{
                                height: 28,
                                padding: '0 10px',
                                borderRadius: 9999,
                                background: c.loginActive ? '#ECFDF5' : '#FFFBEB',
                                color: c.loginActive ? '#065F46' : '#92400E',
                                border: `1px solid ${c.loginActive ? '#A7F3D0' : '#FDE68A'}`,
                                fontSize: 11,
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <CheckCircle2 size={12} />
                              <span>{c.loginActive ? 'Login Active' : 'Login Inactive'}</span>
                            </span>
                          ) : (
                            <button
                              onClick={() => handleOpenAccountModal(c)}
                              title="Create & Dispatch Login Credentials"
                              style={{
                                height: 28,
                                padding: '0 11px',
                                borderRadius: 9999,
                                background: '#EFF6FF',
                                color: '#1D4ED8',
                                border: '1px solid #BFDBFE',
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                              }}
                            >
                              <UserPlus size={12} />
                              <span>Create Login</span>
                            </button>
                          )}

                          <button
                            onClick={() => handleOpenShipmentsModal(c)}
                            title="View Shipments Assigned to This Carrier"
                            style={{
                              height: 28,
                              padding: '0 11px',
                              borderRadius: 9999,
                              background: '#EFF6FF',
                              color: '#1D4ED8',
                              border: '1px solid #BFDBFE',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <Package size={12} color="#1D4ED8" />
                            <span>Shipments ({c.active_shipments})</span>
                          </button>

                          <button
                            onClick={() => handleOpenDocsModal(c)}
                            title="Upload & Manage Carrier Compliance Documents (Agreements, SLA, Insurance, Licenses)"
                            style={{
                              height: 28,
                              padding: '0 11px',
                              borderRadius: 9999,
                              background: '#F8FAFC',
                              color: '#334155',
                              border: '1px solid #CBD5E1',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <FileText size={12} color="#475569" />
                            <span>Documents ({(carrierDocs[c.code || c.id] || []).length})</span>
                          </button>
                        </div>

                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <button
                            onClick={() => handleOpenEditCarrier(c)}
                            title="Edit Carrier"
                            style={{
                              height: 28,
                              padding: '0 11px',
                              borderRadius: 9999,
                              background: '#FFFFFF',
                              color: '#0F172A',
                              border: '1px solid #CBD5E1',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <Edit2 size={12} />
                            <span>Edit</span>
                          </button>

                          <button
                            onClick={() => handleToggleStatus(c.id)}
                            style={{
                              height: 28,
                              padding: '0 11px',
                              borderRadius: 9999,
                              background: isActive ? '#FFFBEB' : '#ECFDF5',
                              color: isActive ? '#B45309' : '#065F46',
                              border: `1px solid ${isActive ? '#FDE68A' : '#A7F3D0'}`,
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <Power size={11} />
                            <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                          </button>

                          <button
                            onClick={() => handleDeleteCarrier(c)}
                            title="Delete Carrier"
                            aria-label="Delete Carrier"
                            style={{
                              width: 28,
                              height: 28,
                              padding: 0,
                              borderRadius: 9999,
                              background: '#FEF2F2',
                              color: '#DC2626',
                              border: '1px solid #FECACA',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Carrier Pagination */}
          <Pagination
            currentPage={carrierPage}
            totalItems={totalCarriers}
            pageSize={carrierPageSize}
            pageSizeOptions={[4, 6, 10, 20]}
            onPageChange={(p) => setCarrierPage(p)}
            onPageSizeChange={(sz) => {
              setCarrierPageSize(sz);
              setCarrierPage(1);
            }}
          />
        </>
      )}

      {/* TAB 2: SHIPMENT MANAGEMENT */}
      {activeTab === 'shipments' && (
        <>
          {/* Controls & Filter Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '12px 18px', borderRadius: 10, border: '1px solid #E2E8F0', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 320, position: 'relative' }}>
                <Search size={15} color="#94A3B8" style={{ position: 'absolute', left: 12 }} />
                <input
                  type="text"
                  placeholder="Search by order #, tracking #, carrier or city..."
                  value={shipmentSearch}
                  onChange={(e) => {
                    setShipmentSearch(e.target.value);
                    setShipmentPage(1);
                  }}
                  style={{
                    width: '100%',
                    padding: '7px 12px 7px 34px',
                    borderRadius: 6,
                    border: '1px solid #CBD5E1',
                    fontSize: 12,
                    outline: 'none',
                  }}
                />
              </div>

              {/* Status Filter Tabs */}
              <div style={{ display: 'flex', gap: 4, background: '#F1F5F9', padding: 3, borderRadius: 6 }}>
                {[
                  { id: 'ALL', label: 'All Integrated' },
                  { id: 'ACTIVE', label: 'Active Shipments' },
                  { id: 'DELIVERED', label: 'Delivered' },
                  { id: 'CLOSED', label: 'Closed / Cancelled' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      setShipmentStatusFilter(f.id);
                      setShipmentPage(1);
                    }}
                    style={{
                      padding: '4px 10px',
                      fontSize: 11.5,
                      fontWeight: 700,
                      borderRadius: 4,
                      border: 'none',
                      cursor: 'pointer',
                      background: shipmentStatusFilter === f.id ? '#FFFFFF' : 'transparent',
                      color: shipmentStatusFilter === f.id ? '#0F172A' : '#64748B',
                      boxShadow: shipmentStatusFilter === f.id ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>
              Showing {paginatedShipments.length} of {totalShipments} consignments
            </div>
          </div>

          {/* Shipments Table */}
          <div className="panel" style={{ background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', padding: 0, flexShrink: 0 }}>
            <div style={{ overflowX: 'auto', width: '100%' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 700 }}>
                    <th style={{ padding: '12px 16px' }}>Order &amp; Tracking</th>
                    <th style={{ padding: '12px 16px' }}>Source System</th>
                    <th style={{ padding: '12px 16px' }}>Carrier Partner</th>
                    <th style={{ padding: '12px 16px' }}>Routing Corridor</th>
                    <th style={{ padding: '12px 16px' }}>Cargo Details</th>
                    <th style={{ padding: '12px 16px' }}>Status</th>
                    <th style={{ padding: '12px 16px' }}>Est. Delivery</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedShipments.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ padding: '40px 16px', textAlign: 'center', color: '#64748B' }}>
                        <Package size={28} style={{ margin: '0 auto 8px', color: '#94A3B8' }} />
                        <div style={{ fontWeight: 600 }}>No shipments found matching filter</div>
                      </td>
                    </tr>
                  ) : (
                    paginatedShipments.map((s) => {
                      const isOfflineManual = s.source_system === 'MANUAL_FALLBACK';
                      return (
                        <tr key={s.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ fontWeight: 700, color: '#0F172A' }}>{s.order_number || s.external_reference}</div>
                            <div style={{ fontSize: 11, color: '#0F172A', fontFamily: 'monospace', marginTop: 2 }}>
                              {s.tracking_number || 'TRK-PENDING'}
                            </div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: 4,
                                background: isOfflineManual ? '#FEF3C7' : '#EFF6FF',
                                color: isOfflineManual ? '#B45309' : '#1D4ED8',
                                border: `1px solid ${isOfflineManual ? '#FDE68A' : '#BFDBFE'}`,
                              }}
                            >
                              {isOfflineManual ? 'TMS Offline Fallback' : 'Integrated (Mendix)'}
                            </span>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ fontWeight: 600, color: '#334155' }}>{s.carrier_name || 'Bridges Logistics'}</div>
                            <div style={{ fontSize: 11, color: '#94A3B8' }}>{s.carrier_code || 'BRG-EXP'}</div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ color: '#0F172A', fontWeight: 600 }}>
                              {s.origin_city || 'Origin'} &rarr; {s.destination_city || 'Destination'}
                            </div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <div style={{ color: '#334155' }}>{s.total_packages || 1} pkgs • {s.total_weight_kg || 100} kg</div>
                            <div style={{ fontSize: 11, color: '#64748B' }}>
                              {s.cargo_items?.[0]?.description || 'Pharmaceutical Freight'}
                            </div>
                          </td>
                          <td style={{ padding: '12px 16px' }}>
                            <StatusBadge status={s.status} />
                          </td>
                          <td style={{ padding: '12px 16px', color: '#475569' }}>
                            {s.estimated_delivery ? new Date(s.estimated_delivery).toLocaleDateString() : 'Pending'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Shipment Pagination */}
          <Pagination
            currentPage={shipmentPage}
            totalItems={totalShipments}
            pageSize={shipmentPageSize}
            pageSizeOptions={[6, 8, 12, 25]}
            onPageChange={(p) => setShipmentPage(p)}
            onPageSizeChange={(sz) => {
              setShipmentPageSize(sz);
              setShipmentPage(1);
            }}
          />
        </>
      )}

      {/* MODAL 1: Onboard New Carrier Partner */}
      {onboardModalOpen && (
        <Modal
          isOpen={onboardModalOpen}
          onClose={() => { setOnboardModalOpen(false); setEditingCarrier(null); }}
          title={editingCarrier ? `Edit Carrier Partner (${editingCarrier.code})` : 'Add New Certified Freight Carrier Partner'}
          maxWidth={540}
        >
          <form noValidate onSubmit={handleOnboardSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              Register a new partner carrier into the enterprise directory with supported transport modes, fleet capacity, and dispatch contact.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Carrier Legal Name *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Swift Intermodal Express"
                  value={onboardForm.name}
                  onChange={(e) => {
                    setOnboardForm({ ...onboardForm, name: e.target.value });
                    if (onboardErrors.name) setOnboardErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${onboardErrors.name ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, boxSizing: 'border-box' }}
                />
                {onboardErrors.name && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.name}</span>}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Carrier Code *
                </label>
                <input
                  type="text"
                  disabled={!!editingCarrier}
                  placeholder="e.g. SWIFT-01"
                  value={onboardForm.code}
                  onChange={(e) => {
                    setOnboardForm({ ...onboardForm, code: e.target.value.toUpperCase() });
                    if (onboardErrors.code) setOnboardErrors((prev) => ({ ...prev, code: undefined }));
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${onboardErrors.code ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, background: editingCarrier ? '#F8FAFC' : '#FFFFFF', boxSizing: 'border-box' }}
                />
                {onboardErrors.code && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.code}</span>}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Fleet Capacity
                </label>
                <input
                  type="text"
                  placeholder="e.g. 25 Vehicles"
                  value={onboardForm.fleet_size}
                  onChange={(e) => {
                    setOnboardForm({ ...onboardForm, fleet_size: e.target.value });
                    if (onboardErrors.fleet_size) setOnboardErrors((prev) => ({ ...prev, fleet_size: undefined }));
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${onboardErrors.fleet_size ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, boxSizing: 'border-box' }}
                />
                {onboardErrors.fleet_size && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.fleet_size}</span>}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Safety Score Rating *
                </label>
                <select
                  value={onboardForm.rating}
                  onChange={(e) => {
                    setOnboardForm({ ...onboardForm, rating: e.target.value });
                    if (onboardErrors.rating) setOnboardErrors((prev) => ({ ...prev, rating: undefined }));
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${onboardErrors.rating ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, boxSizing: 'border-box' }}
                >
                  <option value="">Select Safety Score &amp; Grade...</option>
                  <option value="5.0 / 5.0 (Grade A)">5.0 / 5.0 (Grade A - Exemplary)</option>
                  <option value="4.8 / 5.0 (Grade A)">4.8 / 5.0 (Grade A - Premium)</option>
                  <option value="4.2 / 5.0 (Grade B)">4.2 / 5.0 (Grade B - Standard)</option>
                  <option value="3.5 / 5.0 (Grade C)">3.5 / 5.0 (Grade C - Conditional)</option>
                </select>
                {onboardErrors.rating && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.rating}</span>}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Dispatcher Contact Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. John Doe (Dispatch Mgr)"
                  value={onboardForm.contact}
                  onChange={(e) => {
                    setOnboardForm({ ...onboardForm, contact: e.target.value });
                    if (onboardErrors.contact) setOnboardErrors((prev) => ({ ...prev, contact: undefined }));
                  }}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${onboardErrors.contact ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, boxSizing: 'border-box' }}
                />
                {onboardErrors.contact && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.contact}</span>}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Dispatcher Phone Number *
                </label>
                <input
                  type="tel"
                  maxLength={20}
                  aria-invalid={!!onboardErrors.phone}
                  placeholder="e.g. +1 (555) 234-5678"
                  value={onboardForm.phone}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^0-9+\s\-()]/g, '');
                    setOnboardForm({ ...onboardForm, phone: cleaned });
                    if (onboardErrors.phone) {
                      setOnboardErrors((prev) => ({ ...prev, phone: validatePhoneNumber(cleaned) }));
                    }
                  }}
                  onBlur={() => {
                    setOnboardErrors((prev) => ({ ...prev, phone: validatePhoneNumber(onboardForm.phone) }));
                  }}
                  style={{ width: '100%', height: 36, padding: '0 14px', borderRadius: 9999, border: `1.5px solid ${onboardErrors.phone ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, boxSizing: 'border-box' }}
                />
                {onboardErrors.phone && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.phone}</span>}
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Dispatcher Email Address *
              </label>
              <input
                type="email"
                aria-invalid={!!onboardErrors.email}
                placeholder="e.g. dispatch@carrier.com"
                value={onboardForm.email}
                onChange={(e) => {
                  const val = e.target.value;
                  setOnboardForm({ ...onboardForm, email: val });
                  if (onboardErrors.email) {
                    const trimmed = val.trim();
                    setOnboardErrors((prev) => ({
                      ...prev,
                      email: !trimmed
                        ? 'Dispatcher email address is required.'
                        : !EMAIL_REGEX.test(trimmed)
                          ? 'Enter a valid email address (e.g. dispatch@carrier.com).'
                          : undefined,
                    }));
                  }
                }}
                onBlur={() => {
                  const trimmed = (onboardForm.email || '').trim();
                  setOnboardErrors((prev) => ({
                    ...prev,
                    email: !trimmed
                      ? 'Dispatcher email address is required.'
                      : !EMAIL_REGEX.test(trimmed)
                        ? 'Enter a valid email address (e.g. dispatch@carrier.com).'
                        : undefined,
                  }));
                }}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${onboardErrors.email ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, boxSizing: 'border-box' }}
              />
              {onboardErrors.email && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.email}</span>}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                Carrier Transport Modes Provided * <span style={{ fontWeight: 500, color: '#64748B' }}>(Select one or more)</span>
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {[
                  { id: 'Ground', label: 'Ground', desc: 'Road & Rail', Icon: Truck },
                  { id: 'Air', label: 'Air', desc: 'Air Cargo', Icon: Plane },
                  { id: 'Water', label: 'Water', desc: 'Ocean / Sea', Icon: Ship },
                ].map(({ id, label, desc, Icon }) => {
                  const isSelected = (onboardForm.carrier_types || []).includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setOnboardForm((prev) => {
                          const current = prev.carrier_types || [];
                          const next = current.includes(id)
                            ? current.filter((m) => m !== id)
                            : [...current, id];
                          return { ...prev, carrier_types: next };
                        });
                        if (onboardErrors.carrier_types) setOnboardErrors((prev) => ({ ...prev, carrier_types: undefined }));
                      }}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 8,
                        border: `1.5px solid ${isSelected ? '#0F172A' : '#CBD5E1'}`,
                        background: isSelected ? '#EEF2FF' : '#FFFFFF',
                        color: isSelected ? '#0F172A' : '#334155',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        textAlign: 'left',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <Icon size={16} color={isSelected ? '#0F172A' : '#64748B'} />
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, lineHeight: 1.2 }}>{label}</div>
                        <div style={{ fontSize: 10, color: isSelected ? '#4338CA' : '#64748B' }}>{desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
              {onboardErrors.carrier_types && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 4, display: 'block' }}>{onboardErrors.carrier_types}</span>}
            </div>

            <CarrierSlaRagBuilder
              selectedModes={onboardForm.carrier_types}
              carrierCode={onboardForm.code}
              rules={slaDraftRules}
              onChangeRules={setSlaDraftRules}
              docName={slaDocName}
              onChangeDocName={setSlaDocName}
              onChangeDocId={setSlaDocId}
              loading={loadingCarrierSla}
              required={!editingCarrier}
              onDeleteExistingId={(id) => setDeletedSlaRuleIds((prev) => (prev.includes(id) ? prev : [...prev, id]))}
            />
            {onboardErrors.sla_rules && (
              <span style={{ fontSize: 11.5, fontWeight: 600, color: '#DC2626', marginTop: -8, display: 'block' }}>
                {onboardErrors.sla_rules}
              </span>
            )}

            {!editingCarrier && (
              <div style={{ padding: '12px 14px', borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#0F172A', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={createLoginOnOnboard}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCreateLoginOnOnboard(checked);
                      if (checked && !onboardTempPassword) {
                        setOnboardTempPassword(generateSecureTempPassword());
                      }
                      if (!checked) {
                        setOnboardErrors((prev) => ({ ...prev, temp_password: undefined }));
                      }
                    }}
                    style={{ width: 15, height: 15, accentColor: '#0F172A', cursor: 'pointer' }}
                  />
                  <span>Create Carrier Portal Login &amp; Email Credentials</span>
                </label>

                {createLoginOnOnboard && (
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                      Initial Temporary Password *
                    </label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input placeholder="Auto-generated secure password"
                        type="text"
                        aria-invalid={!!onboardErrors.temp_password}
                        value={onboardTempPassword}
                        onChange={(e) => {
                          setOnboardTempPassword(e.target.value);
                          if (onboardErrors.temp_password) setOnboardErrors((prev) => ({ ...prev, temp_password: undefined }));
                        }}
                        style={{ flex: 1, height: 36, padding: '0 12px', borderRadius: 9999, border: '1.5px solid #CBD5E1', fontSize: 12, fontFamily: 'monospace', boxSizing: 'border-box' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setOnboardTempPassword(generateSecureTempPassword());
                          setOnboardErrors((prev) => ({ ...prev, temp_password: undefined }));
                        }}
                        style={{ padding: '0 12px', height: 36, borderRadius: 9999, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 11.5, fontWeight: 600, color: '#334155', cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        Regenerate
                      </button>
                    </div>
                    {onboardErrors.temp_password && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{onboardErrors.temp_password}</span>}
                    <span style={{ fontSize: 11, color: '#64748B', display: 'block', marginTop: 4 }}>
                      Uses Dispatcher Email Address above and emails login credentials via SMTP.
                    </span>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setOnboardModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingOnboard}
                style={{ padding: '8px 18px', borderRadius: 6, background: submittingOnboard ? '#64748B' : '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: submittingOnboard ? 'not-allowed' : 'pointer' }}
              >
                {submittingOnboard ? 'Saving...' : (editingCarrier ? 'Save Carrier Changes' : 'Register Carrier')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 2: Create & Dispatch Login Account */}
      {accountModalOpen && selectedCarrier && (
        <Modal
          isOpen={accountModalOpen}
          onClose={() => setAccountModalOpen(false)}
          title={`Create Carrier Account — ${selectedCarrier.name}`}
          maxWidth={500}
        >
          <form noValidate onSubmit={handleAccountSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: '#F8FAFC', padding: '12px 14px', borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}>
              <div style={{ color: '#64748B' }}>Designated Freight Carrier:</div>
              <div style={{ fontWeight: 800, color: '#0F172A', marginTop: 2, fontSize: 13 }}>
                {selectedCarrier.name} ({selectedCarrier.code})
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Dispatcher Login Email Address *
              </label>
              <input
                type="email"
                placeholder="e.g. ops@carrier.com"
                value={accountForm.email}
                onChange={(e) => {
                  setAccountForm({ ...accountForm, email: e.target.value });
                  if (accountErrors.email) setAccountErrors((prev) => ({ ...prev, email: undefined }));
                }}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${accountErrors.email ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, boxSizing: 'border-box' }}
              />
              {accountErrors.email && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{accountErrors.email}</span>}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Initial Temporary Password *
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input placeholder="Auto-generated secure password"
                  type="text"
                  value={accountForm.temp_password}
                  onChange={(e) => {
                    setAccountForm({ ...accountForm, temp_password: e.target.value });
                    if (accountErrors.temp_password) setAccountErrors((prev) => ({ ...prev, temp_password: undefined }));
                  }}
                  style={{ flex: 1, height: 36, padding: '0 10px', borderRadius: 6, border: `1.5px solid ${accountErrors.temp_password ? '#EF4444' : '#CBD5E1'}`, fontSize: 12, fontFamily: 'monospace', boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setAccountForm((prev) => ({ ...prev, temp_password: generateSecureTempPassword() }));
                    setAccountErrors((prev) => ({ ...prev, temp_password: undefined }));
                  }}
                  style={{ padding: '0 12px', height: 36, borderRadius: 6, border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: 11.5, fontWeight: 600, color: '#334155', cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  Regenerate
                </button>
              </div>
              {accountErrors.temp_password && <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>{accountErrors.temp_password}</span>}
              <span style={{ fontSize: 11, color: '#64748B', display: 'block', marginTop: 4 }}>
                Must be 8+ chars with uppercase, lowercase, number, and symbol.
              </span>
            </div>

            <div style={{ background: '#EFF6FF', padding: '10px 14px', borderRadius: 6, border: '1px solid #BFDBFE', fontSize: 11.5, color: '#1E40AF' }}>
              &bull; Account will be granted RBAC role: <strong>Carrier Operations</strong>
              <br />
              &bull; Welcome email with single sign-on link will be automatically sent via SMTP.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingAccount}
                style={{ padding: '8px 18px', borderRadius: 6, background: creatingAccount ? '#64748B' : '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: creatingAccount ? 'not-allowed' : 'pointer' }}
              >
                {creatingAccount ? 'Dispatching...' : 'Dispatch Credentials'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL 3: Carrier Document Maintenance (Persistent SLA & Compliance Docs) */}
      {docsModalOpen && selectedCarrier && (
        <Modal
          isOpen={docsModalOpen}
          onClose={() => setDocsModalOpen(false)}
          title={`Document Maintenance — ${selectedCarrier.name}`}
          maxWidth={720}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              Maintenance, preview, and download for SLA Agreements, Master Agreements, Cargo Insurance, Business Registration, and DOT Transport Licenses.
            </p>

            {/* Reusable Upload Bar */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, background: '#F8FAFC', border: '1px solid #E2E8F0' }}>
              <select
                value={docUploadType}
                onChange={(e) => setDocUploadType(e.target.value)}
                style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, fontWeight: 600, background: '#FFFFFF', color: '#0F172A' }}
              >
                <option value="SLA">SLA Agreement</option>
                <option value="MASTER_AGREEMENT">Master Agreement</option>
                <option value="INSURANCE">Cargo Insurance</option>
                <option value="DOT_LICENSE">DOT Transport License</option>
                <option value="OTHER">Other Compliance Doc</option>
              </select>
              <input
                type="date"
                value={docUploadValidUntil}
                onChange={(e) => setDocUploadValidUntil(e.target.value)}
                title="Valid Until Date"
                style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#FFFFFF', color: '#0F172A' }}
              />
              <label
                style={{
                  marginLeft: 'auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 6,
                  background: '#0F172A',
                  color: '#FFFFFF',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: docUploading ? 'wait' : 'pointer',
                  opacity: docUploading ? 0.7 : 1,
                }}
              >
                <Upload size={13} />
                <span>{docUploading ? 'Uploading...' : 'Upload Document'}</span>
                <input
                  type="file"
                  accept=".pdf,.docx,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg"
                  disabled={docUploading}
                  onChange={handleUploadCarrierDoc}
                  style={{ display: 'none' }}
                />
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 360, overflowY: 'auto' }}>
              {docsLoading ? (
                <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 12.5, color: '#64748B' }}>
                  Loading persisted documents...
                </div>
              ) : (carrierDocs[selectedCarrier.code || selectedCarrier.id] || []).length === 0 ? (
                <div style={{ padding: '28px 14px', textAlign: 'center', borderRadius: 8, background: '#F8FAFC', border: '1px dashed #CBD5E1', fontSize: 12.5, color: '#64748B' }}>
                  No documents uploaded yet for <strong>{selectedCarrier.name}</strong>. Upload an SLA during carrier onboarding/editing or upload one above.
                </div>
              ) : (
                (carrierDocs[selectedCarrier.code || selectedCarrier.id] || []).map((doc) => {
                  const sizeLabel = doc.file_size ? `${(doc.file_size / 1024).toFixed(1)} KB` : '';
                  const uploadedLabel = doc.created_at ? new Date(doc.created_at).toLocaleDateString() : '—';
                  return (
                    <div
                      key={doc.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '12px 14px',
                        borderRadius: 8,
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 4, background: doc.document_type === 'SLA' ? '#DBEAFE' : '#EEF2FF', color: doc.document_type === 'SLA' ? '#1D4ED8' : '#0F172A' }}>
                            {doc.document_type}
                          </span>
                          <strong style={{ fontSize: 13, color: '#0F172A', wordBreak: 'break-word' }}>{doc.original_filename}</strong>
                        </div>
                        <div style={{ fontSize: 11, color: '#64748B', marginTop: 4 }}>
                          {sizeLabel ? `${sizeLabel} • ` : ''}Uploaded: <strong style={{ color: '#334155' }}>{uploadedLabel}</strong>
                          {doc.valid_until ? (
                            <>
                              {' '}• Valid through: <strong style={{ color: '#334155' }}>{doc.valid_until}</strong>
                            </>
                          ) : null}
                          {' '}• Status: <span style={{ color: '#15803D', fontWeight: 700 }}>{doc.status || 'Active'}</span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={() => handlePreviewDoc(doc)}
                          title="Preview Document"
                          style={{
                            padding: '5px 10px',
                            borderRadius: 6,
                            border: '1px solid #BFDBFE',
                            background: '#EFF6FF',
                            color: '#1D4ED8',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Eye size={12} />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadDoc(doc)}
                          title="Download Document"
                          style={{
                            padding: '5px 10px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#0F172A',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Download size={12} />
                          <span>Download</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRenewDoc(selectedCarrier.code || selectedCarrier.id, doc)}
                          style={{
                            padding: '5px 9px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            fontSize: 11,
                            cursor: 'pointer',
                            color: '#334155',
                          }}
                        >
                          Renew
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.deleteDocument(doc.id);
                            if (res?.ok) {
                              showToast(`Document "${doc.original_filename}" deleted.`, 'success');
                              const carrierKey = selectedCarrier.code || selectedCarrier.id;
                              setCarrierDocs((prev) => ({
                                ...prev,
                                [carrierKey]: (prev[carrierKey] || []).filter((d) => d.id !== doc.id),
                              }));
                            } else {
                              showToast('Failed to delete document.', 'error');
                            }
                          }}
                          title="Delete Document"
                          style={{
                            padding: '5px 9px',
                            borderRadius: 6,
                            border: '1px solid #FECACA',
                            background: '#FEF2F2',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                            color: '#DC2626',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Trash2 size={12} />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setDocsModalOpen(false)}
                style={{ padding: '8px 16px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Close Compliance Window
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 3B: Document Preview Modal */}
      {docPreview.open && docPreview.doc && (
        <Modal
          isOpen={docPreview.open}
          onClose={closeDocPreview}
          title={`Preview — ${docPreview.doc.original_filename}`}
          maxWidth={860}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {docPreview.text ? (
              <pre style={{ margin: 0, padding: 14, borderRadius: 8, background: '#0F172A', color: '#E2E8F0', fontSize: 12, maxHeight: 500, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {docPreview.text}
              </pre>
            ) : docPreview.contentType.includes('pdf') ? (
              <iframe
                title={docPreview.doc.original_filename}
                src={docPreview.url}
                style={{ width: '100%', height: 520, border: '1px solid #E2E8F0', borderRadius: 8 }}
              />
            ) : docPreview.contentType.startsWith('image/') ? (
              <div style={{ textAlign: 'center', maxHeight: 520, overflow: 'auto' }}>
                <img src={docPreview.url} alt={docPreview.doc.original_filename} style={{ maxWidth: '100%', borderRadius: 8 }} />
              </div>
            ) : (
              <div style={{ padding: '32px 16px', textAlign: 'center', background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 13, color: '#475569' }}>
                Inline browser preview is not supported for <strong>{docPreview.doc.original_filename}</strong> ({docPreview.contentType || 'binary file'}). Please use Download to open it locally.
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                onClick={() => handleDownloadDoc(docPreview.doc)}
                style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <Download size={13} />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={closeDocPreview}
                style={{ padding: '7px 14px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Close Preview
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL 3C: Associated Shipments for Carrier */}
      {carrierShipmentsModalOpen && selectedCarrier && (
        <Modal
          isOpen={carrierShipmentsModalOpen}
          onClose={() => setCarrierShipmentsModalOpen(false)}
          title={`Associated Shipments — ${selectedCarrier.name} (${selectedCarrier.code})`}
          maxWidth={880}
        >
          {(() => {
            const carrierCodeUpper = (selectedCarrier.code || '').trim().toUpperCase();
            const carrierNameUpper = (selectedCarrier.name || '').trim().toUpperCase();
            const matchedShipments = shipments.filter((s) => {
              const sCode = (s.carrier_code || '').trim().toUpperCase();
              const sName = (s.carrier_name || '').trim().toUpperCase();
              const belongs = (carrierCodeUpper && sCode === carrierCodeUpper) || (carrierNameUpper && sName === carrierNameUpper);
              if (!belongs) return false;
              if (carrierShipmentsStatus !== 'ALL' && (s.status || '').toUpperCase() !== carrierShipmentsStatus) return false;
              if (carrierShipmentsSearch.trim()) {
                const q = carrierShipmentsSearch.trim().toLowerCase();
                return (
                  (s.tracking_number || '').toLowerCase().includes(q) ||
                  (s.order_number || '').toLowerCase().includes(q) ||
                  (s.origin_city || '').toLowerCase().includes(q) ||
                  (s.destination_city || '').toLowerCase().includes(q)
                );
              }
              return true;
            });

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="text"
                    placeholder="Search tracking #, order #, origin, destination..."
                    value={carrierShipmentsSearch}
                    onChange={(e) => setCarrierShipmentsSearch(e.target.value)}
                    style={{ flex: '1 1 220px', padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5 }}
                  />
                  <select
                    value={carrierShipmentsStatus}
                    onChange={(e) => setCarrierShipmentsStatus(e.target.value)}
                    style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 12.5, background: '#FFFFFF' }}
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="CREATED">CREATED</option>
                    <option value="ASSIGNED">ASSIGNED</option>
                    <option value="IN_TRANSIT">IN_TRANSIT</option>
                    <option value="EXCEPTION">EXCEPTION</option>
                    <option value="DELIVERED">DELIVERED</option>
                  </select>
                </div>

                {matchedShipments.length === 0 ? (
                  <div style={{ padding: '32px 16px', textAlign: 'center', background: '#F8FAFC', borderRadius: 8, border: '1px dashed #CBD5E1', fontSize: 13, color: '#64748B' }}>
                    No shipments found for <strong>{selectedCarrier.name}</strong>.
                  </div>
                ) : (
                  <div style={{ maxHeight: 400, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 8 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#475569' }}>
                          <th style={{ padding: '10px 12px' }}>Tracking #</th>
                          <th style={{ padding: '10px 12px' }}>Route</th>
                          <th style={{ padding: '10px 12px' }}>Mode / Priority</th>
                          <th style={{ padding: '10px 12px' }}>Driver / Vehicle</th>
                          <th style={{ padding: '10px 12px' }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {matchedShipments.map((s) => (
                          <tr key={s.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                            <td style={{ padding: '10px 12px', fontWeight: 700, color: '#0F172A' }}>
                              {s.tracking_number || s.order_number || s.id?.slice(0, 8)}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#334155' }}>
                              {(s.origin_city || '—')} → {(s.destination_city || '—')}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              {s.transport_mode || 'Ground'} • {s.priority || 'MEDIUM'}
                            </td>
                            <td style={{ padding: '10px 12px', color: '#475569' }}>
                              {s.assigned_driver || 'Unassigned'}
                              {s.assigned_vehicle ? ` (${s.assigned_vehicle})` : ''}
                            </td>
                            <td style={{ padding: '10px 12px' }}>
                              <StatusBadge status={(s.status || 'created').toLowerCase()} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <span style={{ fontSize: 12, color: '#64748B' }}>
                    Showing {matchedShipments.length} shipment(s)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCarrierShipmentsModalOpen(false)}
                    style={{ padding: '8px 16px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Close
                  </button>
                </div>
              </div>
            );
          })()}
        </Modal>
      )}

      {/* MODAL 4: Shipment Onboarding & Manifest Ingestion */}
      {manualShipmentModalOpen && (
        <Modal
          isOpen={manualShipmentModalOpen}
          onClose={() => setManualShipmentModalOpen(false)}
          title="Shipment Onboarding & Manifest Ingestion"
          maxWidth={540}
        >
          <form onSubmit={handleManualShipmentSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
                  placeholder="e.g. TRK-2026-001"
                  value={manualShipmentForm.tracking_number}
                  onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, tracking_number: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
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
                  value={manualShipmentForm.customer}
                  onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, customer: e.target.value })}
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
                value={manualShipmentForm.customer_email}
                onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, customer_email: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Commodity &amp; Packaging Description
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Cold-Chain Pharmaceuticals"
                value={manualShipmentForm.commodity}
                onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, commodity: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Origin Hub / City
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Jajpur"
                  value={manualShipmentForm.origin_city}
                  onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, origin_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Destination Hub / City
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Bhubaneswar"
                  value={manualShipmentForm.destination_city}
                  onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, destination_city: e.target.value })}
                  style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Assigned Carrier Partner *
                </label>
                <CustomSelect
                  value={manualShipmentForm.carrier_code}
                  placeholder="Select Active Carrier..."
                  onChange={(e) => {
                    const sel = carriers.find((c) => c.code === e.target.value);
                    const allowed = getAllowedTransportModes(sel?.carrier_types);
                    const nextMode = allowed.some((m) => m.value === manualShipmentForm.transport_mode)
                      ? manualShipmentForm.transport_mode
                      : allowed[0]?.value || 'ROAD';
                    setManualShipmentForm({
                      ...manualShipmentForm,
                      carrier_code: e.target.value,
                      carrier_name: sel ? sel.name : manualShipmentForm.carrier_name,
                      transport_mode: nextMode,
                    });
                  }}
                  options={carriers
                    .filter((c) => (c.status || 'Active').toLowerCase() === 'active')
                    .map((c) => ({
                      value: c.code,
                      label: `${c.name} (${c.code})`,
                    }))}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                  Shipment / Transport Type *
                </label>
                <CustomSelect
                  value={manualShipmentForm.transport_mode}
                  onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, transport_mode: e.target.value })}
                  options={getAllowedTransportModes(
                    carriers.find((c) => c.code === manualShipmentForm.carrier_code)?.carrier_types
                  )}
                  style={{ width: '100%', height: 36, fontSize: 12 }}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Cold-Chain Ceiling (°C)
              </label>
              <input
                type="number"
                step="0.5"
                required
                placeholder="e.g. -20.0"
                value={manualShipmentForm.target_temp}
                onChange={(e) => setManualShipmentForm({ ...manualShipmentForm, target_temp: parseFloat(e.target.value) || 0 })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => setManualShipmentModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{ padding: '8px 18px', borderRadius: 6, background: '#0F172A', color: '#FFFFFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Confirm &amp; Ingest Manifest
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
