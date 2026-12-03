import React from 'react';

export default function TablePagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [8, 10, 25, 50],
}) {
  const startEntry = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endEntry = Math.min(page * pageSize, totalItems);

  const btnStyle = (disabled, active = false) => ({
    minWidth: 28,
    height: 28,
    padding: '0 8px',
    borderRadius: 9999,
    border: active ? '1px solid #0F172A' : '1px solid #E2E8F0',
    background: active ? '#0F172A' : '#FFFFFF',
    color: active ? '#FFFFFF' : disabled ? '#CBD5E1' : '#334155',
    fontSize: 12,
    fontWeight: 700,
    cursor: disabled ? 'not-allowed' : 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
  });

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 12,
        padding: '12px 16px',
        background: '#FFFFFF',
        borderTop: '1px solid #E2E8F0',
        fontSize: 12,
        color: '#64748B',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span>
          Showing <strong style={{ color: '#0F172A' }}>{startEntry}</strong> to{' '}
          <strong style={{ color: '#0F172A' }}>{endEntry}</strong> of{' '}
          <strong style={{ color: '#0F172A' }}>{totalItems}</strong> entries
        </span>
        {onPageSizeChange && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span>Show</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              style={{
                height: 28,
                padding: '0 8px',
                borderRadius: 6,
                border: '1px solid #CBD5E1',
                fontSize: 12,
                fontWeight: 600,
                color: '#0F172A',
              }}
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <span>per page</span>
          </label>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button type="button" disabled={page <= 1} onClick={() => onPageChange(1)} style={btnStyle(page <= 1)} aria-label="First page">
          «
        </button>
        <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)} style={btnStyle(page <= 1)} aria-label="Previous page">
          ‹
        </button>
        <span style={btnStyle(false, true)}>{page}</span>
        <button type="button" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} style={btnStyle(page >= totalPages)} aria-label="Next page">
          ›
        </button>
        <button type="button" disabled={page >= totalPages} onClick={() => onPageChange(totalPages)} style={btnStyle(page >= totalPages)} aria-label="Last page">
          »
        </button>
      </div>
    </div>
  );
}
