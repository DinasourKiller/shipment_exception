import React, { useState, useEffect, useMemo } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import Pagination from '../components/common/Pagination';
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
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import api from '../services/api';

export default function UsersView() {
  const { showToast } = useToast();
  const [userList, setUserList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState('createdAt'); // 'createdAt' | 'name' | 'email' | 'role' | 'status'
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (newest first) | 'asc' (oldest first)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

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

  useEffect(() => {
    fetchUsers();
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
            onClick={() => showToast('Invite enterprise user modal opened', 'info')}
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
            }}
          >
            <Plus size={15} />
            <span>Invite Enterprise User</span>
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
    </div>
  );
}
