import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';

export default function Pagination({
  currentPage = 1,
  totalItems = 0,
  pageSize = 10,
  pageSizeOptions = [5, 10, 20, 50],
  onPageChange,
  onPageSizeChange,
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

  const startItem = totalItems === 0 ? 0 : (safeCurrentPage - 1) * pageSize + 1;
  const endItem = Math.min(safeCurrentPage * pageSize, totalItems);

  // Generate page numbers with ellipses when many pages exist
  const getPageNumbers = () => {
    const pages = [];
    const maxVisible = 5;

    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      let start = Math.max(1, safeCurrentPage - 2);
      let end = Math.min(totalPages, safeCurrentPage + 2);

      if (safeCurrentPage <= 3) {
        start = 1;
        end = 5;
      } else if (safeCurrentPage >= totalPages - 2) {
        start = totalPages - 4;
        end = totalPages;
      }

      for (let i = start; i <= end; i++) pages.push(i);
    }
    return pages;
  };

  const handlePrev = () => {
    if (safeCurrentPage > 1 && onPageChange) {
      onPageChange(safeCurrentPage - 1);
    }
  };

  const handleNext = () => {
    if (safeCurrentPage < totalPages && onPageChange) {
      onPageChange(safeCurrentPage + 1);
    }
  };

  const handleFirst = () => {
    if (safeCurrentPage > 1 && onPageChange) {
      onPageChange(1);
    }
  };

  const handleLast = () => {
    if (safeCurrentPage < totalPages && onPageChange) {
      onPageChange(totalPages);
    }
  };

  if (totalItems === 0) return null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        padding: '12px 16px',
        background: '#FFFFFF',
        borderRadius: '8px',
        border: '1px solid #E2E8F0',
        marginTop: '14px',
        fontSize: '12px',
        color: '#475569',
      }}
    >
      {/* Left: Summary text */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span>
          Showing <strong style={{ color: '#0F172A' }}>{startItem}</strong> to{' '}
          <strong style={{ color: '#0F172A' }}>{endItem}</strong> of{' '}
          <strong style={{ color: '#0F172A' }}>{totalItems}</strong> entries
        </span>

        {/* Per page selector */}
        {pageSizeOptions && onPageSizeChange && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '12px' }}>
            <span>Show</span>
            <select
              value={pageSize}
              onChange={(e) => {
                const newSize = Number(e.target.value);
                onPageSizeChange(newSize);
                if (onPageChange) onPageChange(1);
              }}
              style={{
                padding: '3px 8px',
                borderRadius: '6px',
                border: '1px solid #CBD5E1',
                fontSize: '12px',
                color: '#0F172A',
                background: '#F8FAFC',
                cursor: 'pointer',
              }}
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <span>per page</span>
          </div>
        )}
      </div>

      {/* Right: Page navigation */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        {/* First Button */}
        <button
          onClick={handleFirst}
          disabled={safeCurrentPage === 1}
          title="First page"
          style={{
            padding: '5px 8px',
            borderRadius: '6px',
            border: '1px solid #CBD5E1',
            background: safeCurrentPage === 1 ? '#F1F5F9' : '#FFFFFF',
            color: safeCurrentPage === 1 ? '#94A3B8' : '#334155',
            cursor: safeCurrentPage === 1 ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ChevronsLeft size={14} />
        </button>

        {/* Previous Button */}
        <button
          onClick={handlePrev}
          disabled={safeCurrentPage === 1}
          title="Previous page"
          style={{
            padding: '5px 8px',
            borderRadius: '6px',
            border: '1px solid #CBD5E1',
            background: safeCurrentPage === 1 ? '#F1F5F9' : '#FFFFFF',
            color: safeCurrentPage === 1 ? '#94A3B8' : '#334155',
            cursor: safeCurrentPage === 1 ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ChevronLeft size={14} />
        </button>

        {/* Page Number Pills */}
        {getPageNumbers().map((pageNum) => {
          const isActive = pageNum === safeCurrentPage;
          return (
            <button
              key={pageNum}
              onClick={() => onPageChange && onPageChange(pageNum)}
              style={{
                minWidth: '28px',
                height: '28px',
                padding: '0 6px',
                borderRadius: '6px',
                border: isActive ? '1px solid #0F172A' : '1px solid #CBD5E1',
                background: isActive ? '#0F172A' : '#FFFFFF',
                color: isActive ? '#FFFFFF' : '#334155',
                fontSize: '12px',
                fontWeight: isActive ? 700 : 500,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.15s ease',
              }}
            >
              {pageNum}
            </button>
          );
        })}

        {/* Next Button */}
        <button
          onClick={handleNext}
          disabled={safeCurrentPage === totalPages}
          title="Next page"
          style={{
            padding: '5px 8px',
            borderRadius: '6px',
            border: '1px solid #CBD5E1',
            background: safeCurrentPage === totalPages ? '#F1F5F9' : '#FFFFFF',
            color: safeCurrentPage === totalPages ? '#94A3B8' : '#334155',
            cursor: safeCurrentPage === totalPages ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ChevronRight size={14} />
        </button>

        {/* Last Button */}
        <button
          onClick={handleLast}
          disabled={safeCurrentPage === totalPages}
          title="Last page"
          style={{
            padding: '5px 8px',
            borderRadius: '6px',
            border: '1px solid #CBD5E1',
            background: safeCurrentPage === totalPages ? '#F1F5F9' : '#FFFFFF',
            color: safeCurrentPage === totalPages ? '#94A3B8' : '#334155',
            cursor: safeCurrentPage === totalPages ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ChevronsRight size={14} />
        </button>
      </div>
    </div>
  );
}
