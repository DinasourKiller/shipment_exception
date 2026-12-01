import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
import {
  Truck,
  Users,
  Check,
  AlertTriangle,
  Plus,
  Search,
  X,
  Edit2,
  Trash2,
  Plane,
  Ship,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const VEHICLE_CATEGORY_OPTIONS = [
  { mode: 'ground', value: 'Ground Unit', label: 'Ground Unit (Truck / Reefer)' },
  { mode: 'air', value: 'Air Unit', label: 'Air Unit (Cargo Aircraft)' },
  { mode: 'water', value: 'Sea Unit', label: 'Sea Unit (Cargo Vessel)' },
];

export default function ResourcesView({ onNavigate, currentView }) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const isVehicleMode = currentView === 'carrier_vehicles';
  const isDriverMode = currentView === 'carrier_drivers';
  const isCarrierUser = (user?.role || '').toLowerCase().includes('carrier');
  const [currentCarrierInfo, setCurrentCarrierInfo] = useState(null);

  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState(() => {
    if (isVehicleMode) return 'Vehicle';
    if (isDriverMode) return 'Driver';
    return 'ALL';
  });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(6);

  useEffect(() => {
    if (isVehicleMode) {
      setTypeFilter('Vehicle');
    } else if (isDriverMode) {
      setTypeFilter('Driver');
    }
  }, [currentView, isVehicleMode, isDriverMode]);

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [docModalResource, setDocModalResource] = useState(null);
  const [resourceDocs, setResourceDocs] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('BRIDGES_RESOURCE_DOCS_v1') || '{}');
    } catch {
      return {};
    }
  });
  const [newDocForm, setNewDocForm] = useState({ name: '', expiry: '' });
  const [assignModalResource, setAssignModalResource] = useState(null);
  const [assignTargets, setAssignTargets] = useState([]);
  const [selectedAssignTarget, setSelectedAssignTarget] = useState('');
  const [formData, setFormData] = useState({
    id: '',
    dbId: null,
    type: isDriverMode ? 'Driver' : 'Vehicle',
    category: isDriverMode ? 'Transport Driver' : 'Ground Unit',
    model: '',
    plateNumber: '',
    capacity: '',
    carrierId: '',
    carrierName: '',
    status: 'Available',
    currentLocation: '',
  });

  // Load fleet resources strictly from PostgreSQL
  const loadResources = async () => {
    setLoading(true);
    try {
      const res = await api.getResources();
      if (res.ok && res.data?.data) {
        const items = Array.isArray(res.data.data) ? res.data.data : [];

        // Resolve current carrier profile when logged in as a Carrier user
        const userEmail = (user?.email || '').trim().toLowerCase();
        const userName = (user?.name || '').trim().toLowerCase();
        const carrierRecords = items.filter((r) => r.type === 'Carrier');
        const matchedCarrier =
          carrierRecords.find((r) => userEmail && (r.plate_number || '').trim().toLowerCase() === userEmail) ||
          carrierRecords.find((r) => userName && (r.carrier_name || r.model || '').trim().toLowerCase() === userName) ||
          null;

        const parsedModes = (matchedCarrier?.category || '')
          .split(',')
          .map((m) => m.trim().toLowerCase())
          .filter(Boolean);

        const resolvedCarrier = {
          carrierId: matchedCarrier?.carrier_id || matchedCarrier?.resource_code || '',
          carrierName: matchedCarrier?.carrier_name || matchedCarrier?.model || user?.name || '',
          modes: parsedModes,
        };
        setCurrentCarrierInfo(resolvedCarrier);

        // Show only fleet assets (Vehicle / Driver) and scope to current carrier when applicable
        const fleetItems = items.filter((r) => r.type === 'Vehicle' || r.type === 'Driver');
        const scopedItems = isCarrierUser
          ? fleetItems.filter((r) => {
              const rCid = (r.carrier_id || '').trim().toLowerCase();
              const rCname = (r.carrier_name || '').trim().toLowerCase();
              const targetCid = resolvedCarrier.carrierId.trim().toLowerCase();
              const targetCname = resolvedCarrier.carrierName.trim().toLowerCase();
              if (targetCid && rCid === targetCid) return true;
              if (targetCname && rCname === targetCname) return true;
              return false;
            })
          : fleetItems;

        setResources(
          scopedItems.map((r) => ({
            dbId: r.id,
            id: r.resource_code,
            type: r.type,
            category: r.category,
            model: r.model,
            plateNumber: r.plate_number || '-',
            carrierId: r.carrier_id || '-',
            carrierName: r.carrier_name || '-',
            capacity: r.capacity || '-',
            status: r.status,
            currentLocation: r.current_location || '-',
            assignedDriver: r.assigned_driver || '-',
          }))
        );
      } else {
        setResources([]);
      }
    } catch (e) {
      console.warn('Error loading resources from PostgreSQL:', e);
      setResources([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResources();
  }, [user?.email, user?.name, isCarrierUser]);

  // Filter & Search
  const filtered = resources.filter((r) => {
    if (search) {
      const q = search.toLowerCase();
      const matchId = (r.id || '').toLowerCase().includes(q);
      const matchModel = (r.model || '').toLowerCase().includes(q);
      const matchPlate = (r.plateNumber || '').toLowerCase().includes(q);
      const matchCarrier = (r.carrierName || '').toLowerCase().includes(q);
      const matchLoc = (r.currentLocation || '').toLowerCase().includes(q);
      if (!matchId && !matchModel && !matchPlate && !matchCarrier && !matchLoc) return false;
    }
    if (typeFilter !== 'ALL' && r.type !== typeFilter) return false;
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    return true;
  });

  // Paginated resources
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  // KPI Metrics
  const totalVehicles = resources.filter((r) => r.type === 'Vehicle').length;
  const totalDrivers = resources.filter((r) => r.type === 'Driver').length;
  const activeUnits = resources.filter((r) => r.status === 'Available' || r.status === 'Active').length;
  const maintenanceUnits = resources.filter((r) => r.status === 'Under Maintenance' || r.status === 'Maintenance').length;

  const getAllowedVehicleCategories = () => {
    if (isCarrierUser && currentCarrierInfo?.modes?.length > 0) {
      const matched = VEHICLE_CATEGORY_OPTIONS.filter((opt) =>
        currentCarrierInfo.modes.some((m) => m === opt.mode || (opt.mode === 'water' && m === 'sea'))
      );
      if (matched.length > 0) return matched;
    }
    return VEHICLE_CATEGORY_OPTIONS;
  };

  const handleOpenAdd = () => {
    setEditingId(null);
    const defaultType = isDriverMode ? 'Driver' : 'Vehicle';
    const allowedVehCats = getAllowedVehicleCategories();
    const defaultCategory = defaultType === 'Driver' ? 'Transport Driver' : allowedVehCats[0].value;
    setFormData({
      id: isDriverMode ? `DRV-${Math.floor(100 + Math.random() * 900)}` : `TRK-${Math.floor(100 + Math.random() * 900)}`,
      dbId: null,
      type: defaultType,
      category: defaultCategory,
      model: '',
      plateNumber: '',
      capacity: '',
      carrierId: isCarrierUser ? (currentCarrierInfo?.carrierId || '') : '',
      carrierName: isCarrierUser ? (currentCarrierInfo?.carrierName || user?.name || '') : '',
      status: 'Available',
      currentLocation: '',
    });
    setModalOpen(true);
  };

  const handleAddDocument = (e) => {
    e.preventDefault();
    if (!docModalResource || !newDocForm.name.trim()) return;
    const key = docModalResource.id;
    const updated = {
      ...resourceDocs,
      [key]: [...(resourceDocs[key] || []), { name: newDocForm.name.trim(), expiry: newDocForm.expiry || 'No expiry' }],
    };
    setResourceDocs(updated);
    localStorage.setItem('BRIDGES_RESOURCE_DOCS_v1', JSON.stringify(updated));
    setNewDocForm({ name: '', expiry: '' });
    showToast('Document & expiry saved.', 'success');
  };

  const handleOpenAssign = async (resItem) => {
    setAssignModalResource(resItem);
    setSelectedAssignTarget('');
    try {
      if (resItem.type === 'Vehicle') {
        const rec = await api.getRecoveryPlans({ page_size: 50 });
        const items = rec.ok ? (rec.data?.data?.items || rec.data?.data || []) : [];
        setAssignTargets(items.map((p) => ({ id: p.id, label: `${p.strategy || 'Recovery'} (${p.status})` })));
      } else {
        const shp = await api.getShipments({ page_size: 50 });
        const items = shp.ok ? (shp.data?.data?.items || shp.data?.data || []) : [];
        setAssignTargets(items.map((s) => ({ id: s.tracking_number, label: `${s.tracking_number} — ${s.origin_city || ''} to ${s.destination_city || ''}` })));
      }
    } catch {
      setAssignTargets([]);
    }
  };

  const handleConfirmAssign = async (e) => {
    e.preventDefault();
    if (!assignModalResource?.dbId || !selectedAssignTarget) return;
    const nextStatus = assignModalResource.type === 'Vehicle' ? 'In Transit' : 'Assigned';
    const res = await api.updateResource(assignModalResource.dbId, {
      status: nextStatus,
      assigned_driver: selectedAssignTarget,
    });
    if (res.ok) {
      showToast(`${assignModalResource.id} assigned to ${selectedAssignTarget}.`, 'success');
      setAssignModalResource(null);
      await loadResources();
    } else {
      showToast('Could not assign resource.', 'error');
    }
  };

  const handleOpenEdit = (res) => {
    setEditingId(res.dbId || res.id);
    setFormData({ ...res });
    setModalOpen(true);
  };

  const handleDelete = async (id) => {
    const target = resources.find((r) => r.id === id || r.dbId === id);
    if (!target?.dbId) return;
    try {
      const res = await api.deleteResource(target.dbId);
      if (res.ok) {
        setResources((prev) => prev.filter((r) => r.dbId !== target.dbId));
        showToast(`Fleet resource ${target.id} removed from PostgreSQL.`, 'info');
      } else {
        showToast(res.data?.detail || 'Failed to delete fleet resource.', 'error');
      }
    } catch (e) {
      showToast('Error deleting fleet resource.', 'error');
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!formData.id.trim() || !formData.model.trim()) {
      showToast('Please provide an identifier and description/name.', 'error');
      return;
    }

    try {
      if (editingId && formData.dbId) {
        const res = await api.updateResource(formData.dbId, {
          status: formData.status,
          current_location: formData.currentLocation || null,
          capacity: formData.capacity || null,
          carrier_name: formData.carrierName || null,
        });
        if (res.ok) {
          await loadResources();
          showToast(`Fleet resource ${formData.id} updated in PostgreSQL.`, 'success');
          setModalOpen(false);
        } else {
          showToast(res.data?.detail || 'Failed to update resource.', 'error');
        }
      } else {
        const res = await api.createResource({
          resource_code: formData.id.trim(),
          type: formData.type,
          category: formData.category,
          model: formData.model.trim(),
          plate_number: formData.plateNumber?.trim() || null,
          carrier_id: formData.carrierId?.trim() || null,
          carrier_name: formData.carrierName?.trim() || null,
          capacity: formData.capacity?.trim() || null,
          status: formData.status,
          current_location: formData.currentLocation?.trim() || null,
        });
        if (res.ok) {
          await loadResources();
          showToast(`Fleet resource ${formData.id} registered in PostgreSQL.`, 'success');
          setModalOpen(false);
        } else {
          showToast(res.data?.detail || 'Failed to register resource.', 'error');
        }
      }
    } catch (err) {
      showToast('Error saving fleet resource.', 'error');
    }
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* 1. Header Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '18px 24px', borderRadius: 12, border: '1px solid #E2E8F0', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.02em' }}>
              {isVehicleMode
                ? 'Vehicle Management & Fleet Telematics'
                : isDriverMode
                ? 'Driver Management & Certified Roster'
                : 'Resource Overview & Fleet Asset Register'}
            </h1>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: '#EEF2FF', color: '#0F172A', border: '1px solid #C7D2FE' }}>
              {isVehicleMode ? 'Fleet Units' : isDriverMode ? 'Commercial Drivers' : 'Multi-Modal Registry'}
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            {isVehicleMode
              ? 'Tractors, reefer temperature units, maintenance inspections, and current corridor allocations.'
              : isDriverMode
              ? 'Certified commercial drivers, CDL licenses, Hazmat/Cryo credentials, and active dispatch roster.'
              : 'Monitor and assign multi-modal fleet vehicles, certified transport drivers, telematics transceivers, and maintenance states.'}
          </p>
        </div>

        <button
          onClick={handleOpenAdd}
          style={{
            padding: '9px 18px',
            borderRadius: 8,
            background: '#0F172A',
            color: '#FFFFFF',
            border: 'none',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            boxShadow: '0 2px 4px rgba(24, 33, 126, 0.15)',
          }}
        >
          <Plus size={15} />
          <span>{isVehicleMode ? 'Add Vehicle' : isDriverMode ? 'Add Driver' : 'Add Resource'}</span>
        </button>
      </div>

      {/* 2. 4 Mini KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14 }}>
        <div className="panel" style={{ background: '#FFFFFF', padding: '14px 18px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Registered Vehicles</span>
            <Truck size={16} color="#0F172A" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', marginTop: 6 }}>{totalVehicles}</div>
          <span style={{ fontSize: 11, color: '#64748B' }}>Tractors, Reefers &amp; Air Charters</span>
        </div>

        <div className="panel" style={{ background: '#FFFFFF', padding: '14px 18px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Certified Drivers</span>
            <Users size={16} color="#0F172A" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#0F172A', marginTop: 6 }}>{totalDrivers}</div>
          <span style={{ fontSize: 11, color: '#64748B' }}>HAZMAT &amp; Class A Endorsements</span>
        </div>

        <div className="panel" style={{ background: '#FFFFFF', padding: '14px 18px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Active / Available</span>
            <Check size={16} color="#166534" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#166534', marginTop: 6 }}>{activeUnits}</div>
          <span style={{ fontSize: 11, color: '#166534' }}>Ready for Spot Dispatch</span>
        </div>

        <div className="panel" style={{ background: '#FFFFFF', padding: '14px 18px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>In Maintenance</span>
            <AlertTriangle size={16} color="#D97706" />
          </div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#D97706', marginTop: 6 }}>{maintenanceUnits}</div>
          <span style={{ fontSize: 11, color: '#D97706' }}>Under Scheduled Overhaul</span>
        </div>
      </div>

      {/* 3. Filter Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '12px 18px', borderRadius: 10, border: '1px solid #E2E8F0', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, maxWidth: 400, position: 'relative' }}>
          <Search size={14} color="#94A3B8" style={{ position: 'absolute', left: 12 }} />
          <input
            type="text"
            placeholder="Search by ID, plate, model, driver, or location..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            style={{ width: '100%', height: 36, padding: '0 12px 0 34px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, outline: 'none' }}
          />
          {search && (
            <button onClick={() => setSearch('')} style={{ position: 'absolute', right: 10, border: 'none', background: 'transparent', cursor: 'pointer', color: '#94A3B8' }}>
              <X size={14} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {/* Resource Type Filter */}
          {!isVehicleMode && !isDriverMode ? (
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              style={{ height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#F8FAFC', fontWeight: 600, outline: 'none' }}
            >
              <option value="ALL">All Asset Types</option>
              <option value="Vehicle">Vehicles Only</option>
              <option value="Driver">Drivers Only</option>
            </select>
          ) : (
            <span style={{ fontSize: 11.5, fontWeight: 700, padding: '6px 12px', background: '#F1F5F9', color: '#0F172A', borderRadius: 6, border: '1px solid #E2E8F0' }}>
              Scope: {isVehicleMode ? 'Fleet Vehicles' : 'Transport Drivers'}
            </span>
          )}

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            style={{ height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12, background: '#F8FAFC', fontWeight: 600, outline: 'none' }}
          >
            <option value="ALL">All Statuses</option>
            <option value="Active">Active / Available</option>
            <option value="Maintenance">Maintenance</option>
            <option value="Inactive">Inactive</option>
          </select>

          {(search || typeFilter !== 'ALL' || statusFilter !== 'ALL') && (
            <button
              onClick={() => {
                setSearch('');
                setTypeFilter('ALL');
                setStatusFilter('ALL');
                setPage(1);
              }}
              style={{ height: 36, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#64748B', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* 4. Resources Table */}
      <div className="panel" style={{ padding: 0, background: '#FFFFFF', borderRadius: 10, border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div className="table-responsive table-scroll-container" style={{ width: '100%', overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', minWidth: '920px', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: '#F8FAFC' }}>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <th style={{ padding: '12px 16px' }}>Identifier</th>
                <th style={{ padding: '12px 16px' }}>Type &amp; Category</th>
                <th style={{ padding: '12px 16px' }}>Description / Model</th>
                <th style={{ padding: '12px 16px' }}>Plate / License #</th>
                <th style={{ padding: '12px 16px' }}>Assigned Partner</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px' }}>Current Location</th>
                <th style={{ padding: '12px 16px', textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ padding: '40px 16px', textAlign: 'center', color: '#94A3B8', fontSize: 12.5 }}>
                    No fleet resources registered in database. Click "+ Add Resource" to register a fleet asset.
                  </td>
                </tr>
              ) : (
                paginated.map((r) => {
                  const isVehicle = r.type === 'Vehicle';
                  let icon = isVehicle ? <Truck size={14} color="#0F172A" /> : <Users size={14} color="#059669" />;
                  if (r.category === 'Air Unit') icon = <Plane size={14} color="#2563EB" />;
                  if (r.category === 'Sea Unit') icon = <Ship size={14} color="#0284C7" />;

                  return (
                    <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '12px 16px', fontWeight: 800, color: '#0F172A' }}>
                        {r.id}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ padding: 4, borderRadius: 4, background: '#F1F5F9', display: 'flex' }}>
                            {icon}
                          </span>
                          <span style={{ fontWeight: 600, color: '#0F172A' }}>{r.type}</span>
                          <span style={{ fontSize: 11, color: '#64748B' }}>• {r.category}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 700, color: '#0F172A' }}>{r.model}</div>
                        {r.capacity && <div style={{ fontSize: 11, color: '#64748B' }}>{r.capacity}</div>}
                      </td>
                      <td style={{ padding: '12px 16px', fontFamily: 'monospace', fontWeight: 600, color: '#334155' }}>
                        {r.plateNumber || '—'}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 600, color: '#0F172A' }}>{r.carrierName || 'Bridges Logistics'}</div>
                        <span style={{ fontSize: 11, color: '#64748B' }}>{r.carrierId}</span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <StatusBadge status={r.status} />
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#475569' }}>
                          <MapPin size={13} color="#94A3B8" />
                          <span>{r.currentLocation || 'Hub Base'}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            onClick={() => setDocModalResource(r)}
                            title="Documents & Expiry"
                            style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            Docs ({(resourceDocs[r.id] || []).length})
                          </button>
                          <button
                            onClick={() => handleOpenAssign(r)}
                            title={r.type === 'Vehicle' ? 'Assign to Recovery Request' : 'Assign to Shipment'}
                            style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #C7D2FE', background: '#EEF2FF', color: '#0F172A', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            Assign
                          </button>
                          <button
                            onClick={() => handleOpenEdit(r)}
                            title="Edit Resource"
                            style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#0F172A', cursor: 'pointer' }}
                          >
                            <Edit2 size={13} />
                          </button>
                          <button
                            onClick={() => handleDelete(r.id)}
                            title="Decommission Resource"
                            style={{ padding: '5px 8px', borderRadius: 6, border: '1px solid #FECACA', background: '#FEF2F2', color: '#DC2626', cursor: 'pointer' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > 0 && (
          <div style={{ padding: '12px 18px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF' }}>
            <Pagination
              current={page}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              pageSizeOptions={[4, 6, 12, 24]}
            />
          </div>
        )}
      </div>

      {/* 5. Add / Edit Resource Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? `Edit Fleet Resource (${editingId})` : 'Register Carrier Fleet Resource'}
      >
        <form onSubmit={handleFormSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Asset Type *
              </label>
              <select
                value={formData.type}
                disabled={isVehicleMode || isDriverMode || isCarrierUser || !!editingId}
                onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                style={{
                  width: '100%',
                  height: 36,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: '1px solid #CBD5E1',
                  fontSize: 12.5,
                  background: (isVehicleMode || isDriverMode || isCarrierUser || !!editingId) ? '#F8FAFC' : '#FFFFFF',
                  color: (isVehicleMode || isDriverMode || isCarrierUser || !!editingId) ? '#475569' : '#0F172A',
                  cursor: (isVehicleMode || isDriverMode || isCarrierUser || !!editingId) ? 'not-allowed' : 'pointer',
                }}
              >
                <option value="Vehicle">Fleet Vehicle</option>
                <option value="Driver">Transport Driver</option>
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Asset Identifier *
              </label>
              <input placeholder="e.g. VEH-001"
                type="text"
                required
                value={formData.id}
                onChange={(e) => setFormData({ ...formData, id: e.target.value })}
                placeholder="e.g. TRK-104 or DRV-09"
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Category
              </label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              >
                {formData.type === 'Driver' ? (
                  <option value="Transport Driver">Transport Driver</option>
                ) : (
                  getAllowedVehicleCategories().map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                {formData.type === 'Vehicle' ? 'Vehicle Model' : 'Driver Full Name'} *
              </label>
              <input placeholder="e.g. Volvo FH16 Reefer"
                type="text"
                required
                value={formData.model}
                onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                placeholder={formData.type === 'Vehicle' ? 'e.g. Freightliner Cascadia Reefer' : 'e.g. Norman Reedus'}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                {formData.type === 'Vehicle' ? 'License Plate #' : 'CDL License #'}
              </label>
              <input placeholder="e.g. TX-8821-BRG"
                type="text"
                value={formData.plateNumber}
                onChange={(e) => setFormData({ ...formData, plateNumber: e.target.value })}
                placeholder="e.g. TX-492-RFR"
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Payload Capacity / Endorsement
              </label>
              <input placeholder="e.g. 24 Tons / 33 Pallets"
                type="text"
                value={formData.capacity}
                onChange={(e) => setFormData({ ...formData, capacity: e.target.value })}
                placeholder="e.g. 24.0T or HAZMAT Certified"
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Carrier / Organization Name
              </label>
              <input
                type="text"
                value={formData.carrierName}
                readOnly={isCarrierUser}
                disabled={isCarrierUser}
                onChange={(e) => setFormData({ ...formData, carrierName: e.target.value })}
                placeholder="Enter carrier name"
                style={{
                  width: '100%',
                  height: 36,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: '1px solid #CBD5E1',
                  fontSize: 12.5,
                  boxSizing: 'border-box',
                  background: isCarrierUser ? '#F8FAFC' : '#FFFFFF',
                  color: isCarrierUser ? '#475569' : '#0F172A',
                  cursor: isCarrierUser ? 'not-allowed' : 'text',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Availability Status
              </label>
              <select
                value={formData.status}
                disabled={!editingId && (isCarrierUser || isVehicleMode || isDriverMode)}
                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                style={{
                  width: '100%',
                  height: 36,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: '1px solid #CBD5E1',
                  fontSize: 12.5,
                  background: (!editingId && (isCarrierUser || isVehicleMode || isDriverMode)) ? '#F8FAFC' : '#FFFFFF',
                  color: (!editingId && (isCarrierUser || isVehicleMode || isDriverMode)) ? '#475569' : '#0F172A',
                  cursor: (!editingId && (isCarrierUser || isVehicleMode || isDriverMode)) ? 'not-allowed' : 'pointer',
                }}
              >
                <option value="Available">Available</option>
                <option value="In Transit">In Transit</option>
                <option value="Under Maintenance">Under Maintenance</option>
                <option value="Assigned">Assigned</option>
                <option value="Off Duty">Off Duty</option>
              </select>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
              Current Hub / Base Location
            </label>
            <input placeholder="e.g. Dallas Logistics Hub"
              type="text"
              value={formData.currentLocation}
              onChange={(e) => setFormData({ ...formData, currentLocation: e.target.value })}
              placeholder="e.g. Dallas Central Hub (WH-DAL-01)"
              style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              style={{ padding: '8px 18px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              {editingId ? 'Save Changes' : 'Register Resource'}
            </button>
          </div>
        </form>
      </Modal>

      {/* 6. Documents & Expiry Modal */}
      <Modal
        isOpen={!!docModalResource}
        onClose={() => setDocModalResource(null)}
        title={`Documents & Expiry — ${docModalResource?.id || ''}`}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {(resourceDocs[docModalResource?.id] || []).length === 0 ? (
            <div style={{ fontSize: 12, color: '#94A3B8', textAlign: 'center', padding: 12 }}>No documents added yet.</div>
          ) : (
            (resourceDocs[docModalResource?.id] || []).map((doc, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: '#F8FAFC', borderRadius: 6, border: '1px solid #E2E8F0', fontSize: 12 }}>
                <strong>{doc.name}</strong>
                <span style={{ color: '#64748B' }}>Expires: {doc.expiry}</span>
              </div>
            ))
          )}
          <form onSubmit={handleAddDocument} style={{ display: 'flex', gap: 8, marginTop: 6 }}>
            <input
              type="text"
              required
              placeholder={docModalResource?.type === 'Driver' ? 'CDL License / Medical Card' : 'Registration / Insurance'}
              value={newDocForm.name}
              onChange={(e) => setNewDocForm({ ...newDocForm, name: e.target.value })}
              style={{ flex: 1, height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            />
            <input
              type="date"
              value={newDocForm.expiry}
              onChange={(e) => setNewDocForm({ ...newDocForm, expiry: e.target.value })}
              style={{ height: 34, padding: '0 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
            />
            <button type="submit" style={{ padding: '0 12px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              Add
            </button>
          </form>
        </div>
      </Modal>

      {/* 7. Assign Vehicle / Driver Modal */}
      <Modal
        isOpen={!!assignModalResource}
        onClose={() => setAssignModalResource(null)}
        title={assignModalResource?.type === 'Vehicle' ? 'Assign Vehicle to Recovery Request' : 'Assign Driver to Shipment'}
      >
        <form onSubmit={handleConfirmAssign} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <select
            required
            value={selectedAssignTarget}
            onChange={(e) => setSelectedAssignTarget(e.target.value)}
            style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
          >
            <option value="">Select target...</option>
            {assignTargets.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" onClick={() => setAssignModalResource(null)} style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFF', fontSize: 12, cursor: 'pointer' }}>Cancel</button>
            <button type="submit" style={{ padding: '8px 16px', borderRadius: 6, background: '#0F172A', color: '#FFF', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Confirm Assignment</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
