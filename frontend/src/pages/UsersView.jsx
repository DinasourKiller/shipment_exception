import React, { useState, useEffect, useMemo } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
import CustomSelect from '../components/common/CustomSelect';
import {
  Users,
  ShieldCheck,
  Plus,
  Key,
  Lock,
  CheckCircle,
  Search,
  RefreshCw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Clock,
  Calendar,
  UserPlus,
  Mail,
  Info,
  Edit2,
  Trash2,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { isValidEmail, isStrongPassword } from '../utils/validators';

export default function UsersView() {
  const { showToast } = useToast();
  const { user: currentUser } = useAuth();
  const [userList, setUserList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState('createdAt'); // 'createdAt' | 'name' | 'email' | 'role' | 'status'
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (newest first) | 'asc' (oldest first)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [activeSection, setActiveSection] = useState('staff'); // 'staff' | 'customers'
  const [viewUser, setViewUser] = useState(null);

  // Invite Enterprise User Modal State
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [availableRoles, setAvailableRoles] = useState([]);
  const [inviteForm, setInviteForm] = useState({
    full_name: '',
    email: '',
    password: '',
    confirm_password: '',
    role_id: '',
    send_welcome_email: true,
  });
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [showInviteConfirmPassword, setShowInviteConfirmPassword] = useState(false);

  // Edit User Modal State
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: '',
    email: '',
    role_id: '',
    is_active: true,
  });

  // Delete Confirmation Modal State
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      let allItems = [];
      let page = 1;
      let totalPages = 1;
      do {
        const res = await api.getUsers({ page, page_size: 100 });
        if (!res.ok || !res.data) break;
        const pageItems = res.data.items || res.data.data?.items || res.data.data || [];
        allItems = allItems.concat(pageItems);
        totalPages = res.data.total_pages || res.data.data?.total_pages || 1;
        page += 1;
      } while (page <= totalPages && page <= 10);

      if (allItems.length > 0) {
        const nonCarrierUsers = allItems.filter((u) => {
          const roleNames = Array.isArray(u.roles)
            ? u.roles.map((r) => String(typeof r === 'object' ? r.name : r).toLowerCase())
            : [String(u.role || '').toLowerCase()];
          return !roleNames.some((rn) => rn === 'carrier' || rn.includes('carrier'));
        });
        const formatted = nonCarrierUsers.map((u) => {
            const createdDate = u.created_at ? new Date(u.created_at) : new Date(0);
            return {
              id: u.id,
              name: u.full_name || `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email?.split('@')[0] || 'User',
              email: u.email,
              role: (Array.isArray(u.roles) && u.roles.length > 0
                ? u.roles.map((r) => (typeof r === 'object' ? r.name : r)).join(', ')
                : u.role) || 'Unassigned',
              status: u.is_active ? 'active' : 'inactive',
              createdAt: createdDate,
              createdAtTimestamp: createdDate.getTime(),
              createdAtFormatted: u.created_at
                ? new Date(u.created_at).toLocaleDateString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: true,
                  })
                : '—',
              raw: u,
            };
          });
        setUserList(formatted);
      } else {
        setUserList([]);
      }
    } catch (err) {
      console.warn('Error loading users:', err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch roles from backend, strictly filtering out Carrier (which has its separate section in Carrier Management)
  const fetchRoles = async () => {
    try {
      const res = await api.getRoles();
      if (res.ok && res.data) {
        const rolesList = res.data.data || res.data.items || res.data || [];
        // Strictly exclude Carrier (managed in Carrier Management), Customer (created only via SSO), and any test/custom roles
        const allowedInternalNames = new Set([
          'system administrator',
          'control tower analyst',
          'warehouse supervisor',
          'customer service',
        ]);
        const internalRoles = rolesList.filter((r) => {
          const name = (r.name || '').trim().toLowerCase();
          return allowedInternalNames.has(name);
        });
        if (internalRoles.length > 0) {
          setAvailableRoles(internalRoles);
          setInviteForm((prev) => ({
            ...prev,
            role_id: internalRoles[0].id,
          }));
        }
      }
    } catch (e) {
      console.warn('Error fetching roles, using non-carrier fallback:', e);
    }
  };

  useEffect(() => {
    fetchUsers();
    fetchRoles();
  }, []);

  const toggleStatus = async (id, currentStatus) => {
    const nextActive = currentStatus !== 'active';
    try {
      const res = await api.updateUserStatus(id, nextActive);
      if (res.ok) {
        showToast(`User status updated to ${nextActive ? 'Active' : 'Inactive'} in PostgreSQL DB`, 'success');
        setUserList((prev) =>
          prev.map((u) => (u.id === id ? { ...u, status: nextActive ? 'active' : 'inactive' } : u))
        );
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to update user status', 'error');
      }
    } catch (e) {
      showToast('Error updating user status', 'error');
    }
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortOrder('desc'); // Default to descending when switching to a new field
    }
  };

  const isCustomerUser = (u) => (u?.role || '').trim().toLowerCase() === 'customer';
  const staffCount = useMemo(() => userList.filter((u) => !isCustomerUser(u)).length, [userList]);
  const customerCount = useMemo(() => userList.filter((u) => isCustomerUser(u)).length, [userList]);

  // Filter and sort users
  const sortedAndFilteredUsers = useMemo(() => {
    let result = userList.filter((u) => {
      const isCust = isCustomerUser(u);
      if (activeSection === 'staff' && isCust) return false;
      if (activeSection === 'customers' && !isCust) return false;
      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase();
      return (
        u.name.toLowerCase().includes(term) ||
        u.email.toLowerCase().includes(term) ||
        u.role.toLowerCase().includes(term)
      );
    });

    result.sort((a, b) => {
      let comparison = 0;
      if (sortField === 'createdAt') {
        comparison = a.createdAtTimestamp - b.createdAtTimestamp;
      } else if (sortField === 'name') {
        comparison = a.name.localeCompare(b.name);
      } else if (sortField === 'email') {
        comparison = a.email.localeCompare(b.email);
      } else if (sortField === 'role') {
        comparison = a.role.localeCompare(b.role);
      } else if (sortField === 'status') {
        comparison = a.status.localeCompare(b.status);
      }
      return sortOrder === 'desc' ? -comparison : comparison;
    });

    return result;
  }, [userList, activeSection, searchTerm, sortField, sortOrder]);

  const paginatedUsers = useMemo(() => {
    return sortedAndFilteredUsers.slice((page - 1) * pageSize, page * pageSize);
  }, [sortedAndFilteredUsers, page, pageSize]);

  const renderSortIndicator = (field) => {
    if (sortField !== field) {
      return <ArrowUpDown size={12} style={{ opacity: 0.35, marginLeft: 4 }} />;
    }
    return sortOrder === 'desc' ? (
      <ArrowDown size={13} style={{ color: '#0F172A', marginLeft: 4 }} />
    ) : (
      <ArrowUp size={13} style={{ color: '#0F172A', marginLeft: 4 }} />
    );
  };

  // Handle Enterprise User Form Submit
  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (inviteForm.full_name.trim().length < 2 || !isValidEmail(inviteForm.email)) {
      showToast('Please provide a full name (min 2 chars) and valid work email', 'warning');
      return;
    }

    if (!isStrongPassword(inviteForm.password)) {
      showToast('Password must be 8+ chars with uppercase, lowercase, digit, and special character', 'warning');
      return;
    }

    if (inviteForm.password !== inviteForm.confirm_password) {
      showToast('Passwords do not match. Please verify Confirm Password.', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const selectedRoleObj = availableRoles.find((r) => r.id === inviteForm.role_id) || availableRoles[0];
      const payload = {
        email: inviteForm.email.trim().toLowerCase(),
        full_name: inviteForm.full_name.trim(),
        password: inviteForm.password,
        role_ids: inviteForm.role_id ? [inviteForm.role_id] : [],
        is_active: true,
        is_verified: true,
        send_welcome_email: !!inviteForm.send_welcome_email,
      };

      const res = await api.createUser(payload);
      if (res.ok) {
        showToast(
          `User "${payload.full_name}" created (${selectedRoleObj?.name || 'Assigned'}). ${
            inviteForm.send_welcome_email ? 'Welcome email with portal link dispatched!' : ''
          }`,
          'success'
        );
        setInviteModalOpen(false);
        setInviteForm({
          full_name: '',
          email: '',
          password: '',
          confirm_password: '',
          role_id: availableRoles[0]?.id || '',
          send_welcome_email: true,
        });
        await fetchUsers();
      } else {
        const errorMsg = res.data?.error?.message || res.data?.detail || res.data?.message || 'Failed to create user in database';
        showToast(errorMsg, 'error');
      }
    } catch (err) {
      console.error('Error creating user:', err);
      showToast('An unexpected error occurred while creating the user account', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Open Edit User Modal
  const handleOpenEdit = (u) => {
    const matchedRole = availableRoles.find((r) => r.name === u.role);
    setEditingUser(u);
    setEditForm({
      full_name: u.name || '',
      email: u.email || '',
      role_id: matchedRole ? matchedRole.id : (availableRoles[0]?.id || ''),
      is_active: u.status === 'active',
    });
    setEditModalOpen(true);
  };

  // Submit Edit User
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    if (editForm.full_name.trim().length < 2 || !isValidEmail(editForm.email)) {
      showToast('Please provide a full name (min 2 chars) and valid email address', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        full_name: editForm.full_name.trim(),
        email: editForm.email.trim().toLowerCase(),
        is_active: editForm.is_active,
        role_ids: editForm.role_id ? [editForm.role_id] : undefined,
      };
      const res = await api.updateUser(editingUser.id, payload);
      if (res.ok) {
        showToast(`User "${payload.full_name}" updated successfully in PostgreSQL!`, 'success');
        setEditModalOpen(false);
        setEditingUser(null);
        await fetchUsers();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to update user', 'error');
      }
    } catch (err) {
      showToast('Error updating user profile', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Confirm Delete User
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.deleteUser(deleteTarget.id);
      if (res.ok) {
        showToast(`User "${deleteTarget.name}" deleted from PostgreSQL.`, 'info');
        setDeleteTarget(null);
        await fetchUsers();
      } else {
        showToast(res.data?.error?.message || res.data?.detail || 'Failed to delete user', 'error');
      }
    } catch (err) {
      showToast('Error deleting user', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ padding: '20px 24px', width: '100%', minWidth: 0, minHeight: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', flex: 1, gap: 20 }}>
      {/* Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '16px 20px', borderRadius: 12, border: '1px solid #E2E8F0' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
            Enterprise User Directory &amp; RBAC Access Governance
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
            Live PostgreSQL User records sorted chronologically by creation timestamp, with role permissions and access security.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={fetchUsers}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              background: '#F1F5F9',
              color: '#334155',
              border: '1px solid #CBD5E1',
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
          {activeSection === 'staff' && (
            <button
              onClick={() => setInviteModalOpen(true)}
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
              <span>Invite Enterprise User</span>
            </button>
          )}
        </div>
      </div>

      {/* Section Switcher: Staff & Operational Roles vs Customer Accounts */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', background: '#FFFFFF', padding: '8px 12px', borderRadius: 10, border: '1px solid #E2E8F0' }}>
        <button
          type="button"
          onClick={() => { setActiveSection('staff'); setPage(1); }}
          style={{
            padding: '7px 16px',
            borderRadius: 8,
            border: 'none',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
            background: activeSection === 'staff' ? '#0F172A' : 'transparent',
            color: activeSection === 'staff' ? '#FFFFFF' : '#475569',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
          }}
        >
          <ShieldCheck size={14} />
          <span>Staff &amp; Operational Roles ({staffCount})</span>
        </button>
        <button
          type="button"
          onClick={() => { setActiveSection('customers'); setPage(1); }}
          style={{
            padding: '7px 16px',
            borderRadius: 8,
            border: 'none',
            fontSize: 12.5,
            fontWeight: 700,
            cursor: 'pointer',
            background: activeSection === 'customers' ? '#0F172A' : 'transparent',
            color: activeSection === 'customers' ? '#FFFFFF' : '#475569',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
          }}
        >
          <Users size={14} />
          <span>Customer Accounts ({customerCount})</span>
        </button>
      </div>

      {/* Search & Active Sort Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
        <div className="users-search-bar" style={{ display: 'flex', alignItems: 'center', background: '#FFFFFF', padding: '8px 16px', borderRadius: 9999, border: '1px solid #E2E8F0', gap: 10, flex: 1 }}>
          <Search size={16} color="#94A3B8" />
          <input
            type="text"
            placeholder="Filter live users by name, email, or role..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              border: 'none',
              outline: 'none',
              fontSize: 13,
              width: '100%',
              color: '#0F172A',
            }}
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              style={{ background: 'none', border: 'none', fontSize: 12, color: '#64748B', cursor: 'pointer' }}
            >
              Clear
            </button>
          )}
        </div>

        {/* Sort Pill Indicator */}
        <div
          onClick={() => handleSort('createdAt')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 16px',
            background: '#EEF2FF',
            border: '1px solid #C7D2FE',
            borderRadius: 9999,
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 700,
            color: '#0F172A',
            userSelect: 'none',
            whiteSpace: 'nowrap',
          }}
          title="Click to toggle Newest First vs Oldest First"
        >
          <Clock size={14} />
          <span>
            Sorted: Creation Time ({sortField === 'createdAt' && sortOrder === 'desc' ? 'Newest First ↓' : sortField === 'createdAt' && sortOrder === 'asc' ? 'Oldest First ↑' : `${sortField} (${sortOrder})`})
          </span>
        </div>
      </div>

      {/* Users Table */}
      <div className="panel users-table-panel" style={{ padding: 0, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div className="table-responsive table-scroll-container" style={{ width: '100%', overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', minWidth: '920px', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: '#F8FAFC' }}>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
                <th style={{ padding: '12px 16px', width: '100px' }}>User ID</th>
                <th
                  onClick={() => handleSort('name')}
                  style={{ padding: '12px 16px', cursor: 'pointer', userSelect: 'none' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <span>Full Name</span>
                    {renderSortIndicator('name')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('email')}
                  style={{ padding: '12px 16px', cursor: 'pointer', userSelect: 'none' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <span>Email Address</span>
                    {renderSortIndicator('email')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('role')}
                  style={{ padding: '12px 16px', cursor: 'pointer', userSelect: 'none' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <span>Assigned RBAC Role</span>
                    {renderSortIndicator('role')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('status')}
                  style={{ padding: '12px 16px', cursor: 'pointer', userSelect: 'none' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <span>Status</span>
                    {renderSortIndicator('status')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('createdAt')}
                  style={{ padding: '12px 16px', cursor: 'pointer', userSelect: 'none', background: sortField === 'createdAt' ? '#F1F5F9' : 'transparent' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', fontWeight: sortField === 'createdAt' ? 800 : 700, color: sortField === 'createdAt' ? '#0F172A' : '#64748B' }}>
                    <span>Creation Time</span>
                    {renderSortIndicator('createdAt')}
                  </div>
                </th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedAndFilteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '32px 16px', textAlign: 'center', color: '#64748B' }}>
                    {loading ? 'Loading enterprise users from database...' : 'No users match your filter criteria.'}
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((u) => (
                  <tr key={u.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td
                      title={u.id}
                      style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A', fontFamily: 'monospace', maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'help' }}
                    >
                      {u.id.length > 8 ? `${u.id.substring(0, 8)}...` : u.id}
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A' }}>{u.name}</td>
                    <td style={{ padding: '12px 16px', color: '#475569' }}>{u.email}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#0F172A', background: '#EEF2FF', padding: '3px 10px', borderRadius: 9999, whiteSpace: 'nowrap' }}>
                        {u.role}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <StatusBadge status={u.status} />
                    </td>
                    <td style={{ padding: '12px 16px', color: '#0F172A', fontWeight: 600, fontSize: 11.5, background: sortField === 'createdAt' ? '#F8FAFC' : 'transparent' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Calendar size={13} color="#64748B" />
                        <span>{u.createdAtFormatted}</span>
                      </div>
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <button
                          onClick={() => setViewUser(u)}
                          title="View User Details"
                          style={{
                            padding: '4px 9px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: 'pointer',
                            color: '#0F172A',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Eye size={11} />
                          <span>View</span>
                        </button>
                        {!isCustomerUser(u) && (
                          <button
                            onClick={() => handleOpenEdit(u)}
                            title="Edit User"
                            style={{
                              padding: '4px 9px',
                              borderRadius: 6,
                              border: '1px solid #CBD5E1',
                              background: '#FFFFFF',
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: 'pointer',
                              color: '#0F172A',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <Edit2 size={11} />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          onClick={() => toggleStatus(u.id, u.status)}
                          style={{
                            padding: '4px 9px',
                            borderRadius: 6,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: 'pointer',
                            color: u.status === 'active' ? '#B45309' : '#166534',
                          }}
                        >
                          {u.status === 'active' ? 'Deactivate' : 'Activate'}
                        </button>
                        {currentUser?.id !== u.id && (
                          <button
                            onClick={() => setDeleteTarget(u)}
                            title="Delete User"
                            style={{
                              padding: '4px 8px',
                              borderRadius: 6,
                              border: '1px solid #FECACA',
                              background: '#FEF2F2',
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: 'pointer',
                              color: '#DC2626',
                              display: 'inline-flex',
                              alignItems: 'center',
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls Pinned at Bottom */}
        {sortedAndFilteredUsers.length > 0 && (
          <div style={{ padding: '12px 16px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF', marginTop: 'auto' }}>
            <Pagination
              currentPage={page}
              totalItems={sortedAndFilteredUsers.length}
              pageSize={pageSize}
              pageSizeOptions={[5, 10, 20]}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        )}
      </div>

      {/* MODAL: Invite / Create User */}
      {inviteModalOpen && (
        <Modal
          isOpen={inviteModalOpen}
          onClose={() => setInviteModalOpen(false)}
          title="Create User Account"
          maxWidth={460}
        >
          <form onSubmit={handleInviteSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Full Name *
              </label>
              <input
                type="text"
                required
                placeholder="Enter full name"
                value={inviteForm.full_name}
                onChange={(e) => setInviteForm({ ...inviteForm, full_name: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Email Address *
              </label>
              <input
                type="email"
                required
                placeholder="Enter work email"
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Role *
              </label>
              <CustomSelect
                value={inviteForm.role_id}
                onChange={(e) => setInviteForm({ ...inviteForm, role_id: e.target.value })}
                options={availableRoles.map((r) => ({ value: r.id, label: r.name }))}
                style={{ width: '100%', height: 38, fontSize: 12.5 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Password *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showInvitePassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  placeholder="Minimum 8 characters"
                  value={inviteForm.password}
                  onChange={(e) => setInviteForm({ ...inviteForm, password: e.target.value })}
                  style={{ width: '100%', height: 38, padding: '0 40px 0 14px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  onClick={() => setShowInvitePassword((v) => !v)}
                  title={showInvitePassword ? 'Hide password' : 'Show password'}
                  style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', display: 'flex', padding: 2 }}
                >
                  {showInvitePassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Confirm Password *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showInviteConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  aria-invalid={!!(inviteForm.confirm_password && inviteForm.password !== inviteForm.confirm_password)}
                  placeholder="Re-enter password"
                  value={inviteForm.confirm_password}
                  onChange={(e) => setInviteForm({ ...inviteForm, confirm_password: e.target.value })}
                  style={{ width: '100%', height: 38, padding: '0 40px 0 14px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
                />
                <button
                  type="button"
                  onClick={() => setShowInviteConfirmPassword((v) => !v)}
                  title={showInviteConfirmPassword ? 'Hide password' : 'Show password'}
                  style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#64748B', display: 'flex', padding: 2 }}
                >
                  {showInviteConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
              {inviteForm.confirm_password && inviteForm.password !== inviteForm.confirm_password && (
                <span style={{ fontSize: 11, color: '#DC2626', marginTop: 3, display: 'block' }}>
                  Passwords do not match.
                </span>
              )}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#334155', cursor: 'pointer', userSelect: 'none' }}>
              <input
                type="checkbox"
                checked={inviteForm.send_welcome_email}
                onChange={(e) => setInviteForm({ ...inviteForm, send_welcome_email: e.target.checked })}
                style={{ width: 15, height: 15, accentColor: '#0F172A', cursor: 'pointer' }}
              />
              <span>Send welcome email with portal link &amp; credentials to user</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                disabled={submitting}
                style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer', color: '#475569' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '8px 20px',
                  borderRadius: 6,
                  background: '#0F172A',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  opacity: submitting ? 0.7 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {submitting ? (
                  <>
                    <RefreshCw size={13} className="animate-spin" />
                    <span>Creating...</span>
                  </>
                ) : (
                  <>
                    <UserPlus size={14} />
                    <span>Create User</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: Edit User Account */}
      {editModalOpen && editingUser && (
        <Modal
          isOpen={editModalOpen}
          onClose={() => setEditModalOpen(false)}
          title={`Edit User: ${editingUser.name}`}
          maxWidth={460}
        >
          <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Full Name *
              </label>
              <input placeholder="Enter user full name"
                type="text"
                required
                value={editForm.full_name}
                onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Email Address *
              </label>
              <input placeholder="Enter user email address"
                type="email"
                required
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Role *
              </label>
              <CustomSelect
                value={editForm.role_id}
                onChange={(e) => setEditForm({ ...editForm, role_id: e.target.value })}
                options={availableRoles.map((r) => ({ value: r.id, label: r.name }))}
                style={{ width: '100%', height: 38, fontSize: 12.5 }}
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#334155', cursor: 'pointer', userSelect: 'none' }}>
              <input
                type="checkbox"
                checked={editForm.is_active}
                onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })}
                style={{ width: 15, height: 15, accentColor: '#0F172A', cursor: 'pointer' }}
              />
              <span>Account Active</span>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                disabled={submitting}
                style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer', color: '#475569' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  padding: '8px 20px',
                  borderRadius: 6,
                  background: '#0F172A',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  opacity: submitting ? 0.7 : 1,
                }}
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* MODAL: Delete User Confirmation */}
      {deleteTarget && (
        <Modal
          isOpen={!!deleteTarget}
          onClose={() => setDeleteTarget(null)}
          title="Delete User Account"
          maxWidth={420}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
              Are you sure you want to permanently delete <strong>{deleteTarget.name}</strong> ({deleteTarget.email})? This action cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                style={{ padding: '8px 16px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: 12, cursor: 'pointer', color: '#475569' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                style={{
                  padding: '8px 18px',
                  borderRadius: 6,
                  background: '#DC2626',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: deleting ? 'not-allowed' : 'pointer',
                  opacity: deleting ? 0.7 : 1,
                }}
              >
                {deleting ? 'Deleting...' : 'Delete User'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* View User Details Modal */}
      {viewUser && (
        <Modal
          isOpen={!!viewUser}
          onClose={() => setViewUser(null)}
          title={`User Account Details — ${viewUser.name}`}
          maxWidth={480}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontSize: 12.5 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, background: '#F8FAFC', padding: 14, borderRadius: 8, border: '1px solid #E2E8F0' }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Full Name</div>
                <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>{viewUser.name}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Status</div>
                <div style={{ marginTop: 2 }}><StatusBadge status={viewUser.status} /></div>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Email Address</div>
                <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewUser.email}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Assigned Role</div>
                <div style={{ fontWeight: 700, color: '#0F172A', marginTop: 2 }}>{viewUser.role}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Account Type</div>
                <div style={{ fontWeight: 600, color: '#475569', marginTop: 2 }}>
                  {isCustomerUser(viewUser) ? 'Customer (Google SSO)' : 'Enterprise Staff'}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>Created At</div>
                <div style={{ fontWeight: 600, color: '#0F172A', marginTop: 2 }}>{viewUser.createdAtFormatted}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase' }}>User ID</div>
                <div style={{ fontFamily: 'monospace', fontSize: 11.5, color: '#475569', marginTop: 2, wordBreak: 'break-all' }}>{viewUser.id}</div>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                onClick={() => setViewUser(null)}
                style={{ padding: '8px 16px', borderRadius: 6, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
