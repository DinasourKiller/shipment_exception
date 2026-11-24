import React, { useState, useEffect, useMemo } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
import Modal from '../components/common/Modal';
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
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import api from '../services/api';

const FALLBACK_NON_CARRIER_ROLES = [
  { id: '610d0a33-7a94-4c3a-a2a7-3c8da6cff89d', name: 'Control Tower Analyst' },
  { id: '2bafa245-de76-4e5d-8fdd-90f2ba451c45', name: 'Dispatcher / Planner' },
  { id: '2d44e48e-e92b-4e9f-afa1-9df1a224465e', name: 'Operations Manager' },
  { id: '66890443-e4e4-4748-a138-071ae5abaa4a', name: 'Warehouse Supervisor' },
  { id: '1a368236-1701-4018-99b7-e0470f69f403', name: 'Customer Service' },
  { id: '281ae2bf-b3ed-4d0a-8eea-90ae00adec61', name: 'System Administrator' },
];

export default function UsersView() {
  const { showToast } = useToast();
  const [userList, setUserList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState('createdAt'); // 'createdAt' | 'name' | 'email' | 'role' | 'status'
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (newest first) | 'asc' (oldest first)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Invite Enterprise User Modal State
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [availableRoles, setAvailableRoles] = useState(FALLBACK_NON_CARRIER_ROLES);
  const [inviteForm, setInviteForm] = useState({
    full_name: '',
    email: '',
    password: 'UserTemp2026!#',
    role_id: FALLBACK_NON_CARRIER_ROLES[0].id,
  });

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const res = await api.getUsers({ page_size: 100 });
      if (res.ok && res.data) {
        const rawItems = res.data.items || res.data.data?.items || res.data.data || [];
        const formatted = rawItems
          .filter(
            (u) =>
              !u.email?.startsWith('dynamic_user_') &&
              !u.email?.endsWith('@test.corp') &&
              !u.email?.startsWith('testuser_') &&
              !u.email?.startsWith('usermgr_')
          )
          .map((u) => {
            const createdDate = u.created_at ? new Date(u.created_at) : new Date(0);
            return {
              id: u.id,
              name: u.full_name || `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email?.split('@')[0] || 'User',
              email: u.email,
              role: Array.isArray(u.roles)
                ? u.roles.map((r) => (typeof r === 'object' ? r.name : r)).join(', ')
                : u.role || 'Enterprise User',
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
                : 'Initial Seed',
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
        // Strictly exclude Carrier role per specification:
        // "All users are going to created from here except Carrier, it has it's separate section."
        const nonCarrier = rolesList.filter(
          (r) => !r.name.toLowerCase().includes('carrier')
        );
        if (nonCarrier.length > 0) {
          setAvailableRoles(nonCarrier);
          setInviteForm((prev) => ({
            ...prev,
            role_id: nonCarrier[0].id,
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
      } else {
        showToast(`User status updated locally`, 'info');
      }
      setUserList((prev) =>
        prev.map((u) => (u.id === id ? { ...u, status: nextActive ? 'active' : 'inactive' } : u))
      );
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

  // Filter and sort users
  const sortedAndFilteredUsers = useMemo(() => {
    let result = userList.filter((u) => {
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
  }, [userList, searchTerm, sortField, sortOrder]);

  const paginatedUsers = useMemo(() => {
    return sortedAndFilteredUsers.slice((page - 1) * pageSize, page * pageSize);
  }, [sortedAndFilteredUsers, page, pageSize]);

  const renderSortIndicator = (field) => {
    if (sortField !== field) {
      return <ArrowUpDown size={12} style={{ opacity: 0.35, marginLeft: 4 }} />;
    }
    return sortOrder === 'desc' ? (
      <ArrowDown size={13} style={{ color: '#18217E', marginLeft: 4 }} />
    ) : (
      <ArrowUp size={13} style={{ color: '#18217E', marginLeft: 4 }} />
    );
  };

  // Handle Enterprise User Form Submit
  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (!inviteForm.full_name.trim() || !inviteForm.email.trim()) {
      showToast('Please provide full name and work email', 'warning');
      return;
    }

    if (inviteForm.password.length < 8) {
      showToast('Password must be at least 8 characters', 'warning');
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
      };

      const res = await api.createUser(payload);
      if (res.ok) {
        showToast(
          `Enterprise user "${payload.full_name}" created successfully with role ${selectedRoleObj?.name || 'Assigned'}!`,
          'success'
        );
        setInviteModalOpen(false);
        setInviteForm({
          full_name: '',
          email: '',
          password: 'UserTemp2026!#',
          role_id: availableRoles[0]?.id || '',
        });
        await fetchUsers();
      } else {
        const errorMsg = res.error?.message || res.data?.message || 'Failed to create user in database';
        showToast(errorMsg, 'error');
      }
    } catch (err) {
      console.error('Error creating user:', err);
      showToast('An unexpected error occurred while creating the user account', 'error');
    } finally {
      setSubmitting(false);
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
          <button
            onClick={() => setInviteModalOpen(true)}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              background: '#18217E',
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
            <span>+ Invite Enterprise User</span>
          </button>
        </div>
      </div>

      {/* Search & Active Sort Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', background: '#FFFFFF', padding: '10px 16px', borderRadius: 10, border: '1px solid #E2E8F0', gap: 10, flex: 1 }}>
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
            padding: '8px 14px',
            background: '#EEF2FF',
            border: '1px solid #C7D2FE',
            borderRadius: 8,
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 700,
            color: '#18217E',
            userSelect: 'none',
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
      <div className="panel users-table-panel" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <div className="table-responsive table-scroll-container" style={{ width: '100%', overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 280px)', minHeight: '260px' }}>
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
                  <div style={{ display: 'flex', alignItems: 'center', fontWeight: sortField === 'createdAt' ? 800 : 700, color: sortField === 'createdAt' ? '#18217E' : '#64748B' }}>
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
                    <td style={{ padding: '12px 16px', fontWeight: 700, color: '#18217E', maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {u.id.length > 8 ? `${u.id.substring(0, 8)}...` : u.id}
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0F172A' }}>{u.name}</td>
                    <td style={{ padding: '12px 16px', color: '#475569' }}>{u.email}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#18217E', background: '#EEF2FF', padding: '2px 8px', borderRadius: 6 }}>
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
                      <button
                        onClick={() => toggleStatus(u.id, u.status)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: 6,
                          border: '1px solid #CBD5E1',
                          background: '#FFF',
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: 'pointer',
                          color: u.status === 'active' ? '#EA341F' : '#166534',
                        }}
                      >
                        {u.status === 'active' ? 'Deactivate' : 'Activate'}
                      </button>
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

      {/* MODAL: Invite / Create Enterprise User (Excluding Carrier role) */}
      {inviteModalOpen && (
        <Modal
          isOpen={inviteModalOpen}
          onClose={() => setInviteModalOpen(false)}
          title="Invite & Create Enterprise User Account"
          maxWidth={520}
        >
          <form onSubmit={handleInviteSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ margin: 0, fontSize: 12.5, color: '#64748B' }}>
              Provision an enterprise user into PostgreSQL with assigned RBAC permissions and security governance.
            </p>

            {/* Note banner explaining Carrier separation */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#F0FDF4', padding: '10px 14px', borderRadius: 8, border: '1px solid #BBF7D0', fontSize: 12, color: '#166534' }}>
              <Info size={16} color="#166534" style={{ flexShrink: 0 }} />
              <span>
                <strong>Carrier Notice:</strong> Carrier partner logins are created and maintained separately in the <strong>Carrier Management</strong> section.
              </span>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Full Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Elena Rostova"
                value={inviteForm.full_name}
                onChange={(e) => setInviteForm({ ...inviteForm, full_name: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Work Corporate Email Address *
              </label>
              <input
                type="email"
                required
                placeholder="e.g. elena.rostova@controltower.corp"
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5 }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Assigned RBAC Role *
              </label>
              <select
                required
                value={inviteForm.role_id}
                onChange={(e) => setInviteForm({ ...inviteForm, role_id: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, background: '#FFFFFF' }}
              >
                {availableRoles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <span style={{ display: 'block', fontSize: 11, color: '#64748B', marginTop: 4 }}>
                Grants operational scopes according to role-specific SEM governance.
              </span>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Initial Temporary Password *
              </label>
              <input
                type="text"
                required
                value={inviteForm.password}
                onChange={(e) => setInviteForm({ ...inviteForm, password: e.target.value })}
                style={{ width: '100%', height: 38, padding: '0 12px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12.5, fontFamily: 'monospace' }}
              />
              <span style={{ display: 'block', fontSize: 11, color: '#64748B', marginTop: 4 }}>
                Minimum 8 characters. User will be prompted to reset upon initial sign-in.
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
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
                  background: '#18217E',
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
                    <span>Creating Account...</span>
                  </>
                ) : (
                  <>
                    <UserPlus size={14} />
                    <span>Create Enterprise Account</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
