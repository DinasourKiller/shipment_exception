/**
 * Shared formatting, CSV export (formula-injection safe), and status styling utilities.
 */

export function formatDateTime(dt, options = {}) {
  if (!dt) return '—';
  const date = new Date(dt);
  if (Number.isNaN(date.getTime())) return String(dt);
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  });
}

export function toLocalDateTimeInput(dt) {
  if (!dt) return '';
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function sanitizeCsvCell(value) {
  const str = String(value ?? '');
  const trimmed = str.trimStart();
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportSafeCsv(filename, headers, rows) {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const STATUS_TONES = {
  CREATED: { bg: '#F1F5F9', color: '#475569', dot: '#64748B' },
  ASSIGNED: { bg: '#EFF6FF', color: '#1D4ED8', dot: '#3B82F6' },
  IN_TRANSIT: { bg: '#ECFEFF', color: '#0E7490', dot: '#06B6D4' },
  PICKED_UP: { bg: '#EEF2FF', color: '#4338CA', dot: '#6366F1' },
  DELIVERED: { bg: '#ECFDF5', color: '#065F46', dot: '#10B981' },
  ACTIVE: { bg: '#ECFDF5', color: '#065F46', dot: '#10B981' },
  DELAYED: { bg: '#FFFBEB', color: '#B45309', dot: '#F59E0B' },
  CRITICAL: { bg: '#FEF2F2', color: '#B91C1C', dot: '#EF4444' },
  FAILED: { bg: '#FEF2F2', color: '#B91C1C', dot: '#EF4444' },
  INACTIVE: { bg: '#F1F5F9', color: '#64748B', dot: '#94A3B8' },
  CANCELLED: { bg: '#F8FAFC', color: '#64748B', dot: '#94A3B8' },
};

export function getStatusTone(status) {
  const key = String(status || 'CREATED').toUpperCase().replace(/\s+/g, '_');
  return STATUS_TONES[key] || STATUS_TONES.CREATED;
}
