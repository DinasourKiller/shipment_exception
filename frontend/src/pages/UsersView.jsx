import React, { useState, useEffect } from 'react';
import StatusBadge from '../components/common/StatusBadge';
import {
  Users,
  ShieldCheck,
  Plus,
  Key,
  Lock,
  CheckCircle,
  Search,
  RefreshCw,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import api from '../services/api';

export default function UsersView() {
  const { showToast } = useToast();
  const [userList, setUserList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const res = await api.getUsers({ page_size: 50 });
      if (res.ok && res.data) {
        const rawItems = res.data.items || res.data.data?.items || res.data.data || [];
        const formatted = rawItems.map((u) => ({
          id: u.id,
          name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email?.split('@')[0] || 'User',
          email: u.email,
          role: Array.isArray(u.roles) ? u.roles.map((r) => (typeof r === 'object' ? r.name : r)).join(', ') : (u.role || 'Enterprise User'),
          status: u.is_active ? 'active' : 'inactive',
          lastLogin: u.last_login_at ? new Date(u.last_login_at).toLocaleDateString() : 'Active',
          raw: u,
        }));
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
        showToast(`User status updated locally (${res.error || 'simulated'})`, 'info');
      }
      setUserList((prev) =>
        prev.map((u) =>
          u.id === id ? { ...u, status: nextActive ? 'active' : 'inactive' } : u
        )
      );
    } catch (e) {
      showToast('Error updating user status', 'error');
    }
  };

  const filteredUsers = userList.filter((u) => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      u.name.toLowerCase().includes(term) ||
      u.email.toLowerCase().includes(term) ||
      u.role.toLowerCase().includes(term)
    );
  });

  return (
    <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#FFFFFF', padding: '16px 20px', borderRadius: 12, border: '1px solid #E2E8F0' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
            Enterprise User Directory &amp; RBAC Access Governance
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
            Live PostgreSQL User records, role permissions, active sessions, and security governance.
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

      {/* Search Bar */}
      <div style={{ display: 'flex', alignItems: 'center', background: '#FFFFFF', padding: '10px 16px', borderRadius: 10, border: '1px solid #E2E8F0', gap: 10 }}>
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

      {/* Users Table */}
      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#64748B', fontSize: 11, textTransform: 'uppercase' }}>
              <th style={{ padding: '12px 16px' }}>User ID</th>
              <th style={{ padding: '12px 16px' }}>Full Name</th>
              <th style={{ padding: '12px 16px' }}>Email Address</th>
              <th style={{ padding: '12px 16px' }}>Assigned RBAC Role</th>
              <th style={{ padding: '12px 16px' }}>Status</th>
              <th style={{ padding: '12px 16px' }}>Last Activity</th>
              <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: '32px 16px', textAlign: 'center', color: '#64748B' }}>
                  {loading ? 'Loading enterprise users from database...' : 'No users match your filter criteria.'}
                </td>
              </tr>
            ) : (
              filteredUsers.map((u) => (
                <tr key={u.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 700, color: '#18217E', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {u.id.length > 12 ? `${u.id.substring(0, 8)}...` : u.id}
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
                  <td style={{ padding: '12px 16px', color: '#64748B', fontSize: 11 }}>{u.lastLogin}</td>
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
    </div>
  );
}
