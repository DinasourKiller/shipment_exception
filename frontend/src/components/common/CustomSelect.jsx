import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

export default function CustomSelect({
  value,
  onChange,
  options = [],
  placeholder = 'Select...',
  disabled = false,
  ariaInvalid = false,
  minWidth = 150,
  style = {},
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  const normalized = options.map((opt) =>
    typeof opt === 'object' && opt !== null
      ? { value: opt.value, label: opt.label }
      : { value: opt, label: String(opt) }
  );

  const selected = normalized.find((o) => String(o.value) === String(value));

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'inline-block',
        minWidth,
        width: style.width || 'auto',
      }}
    >
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={ariaInvalid}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        style={{
          width: '100%',
          height: style.height || 36,
          padding: style.padding || '0 14px',
          borderRadius: 9999,
          border: ariaInvalid
            ? '1.5px solid #EF4444'
            : open
              ? '1.5px solid var(--color-midnight, #0F172A)'
              : '1.5px solid var(--color-border, #CBD5E1)',
          background: 'var(--color-white, #FFFFFF)',
          color: selected ? 'var(--color-midnight, #0F172A)' : '#94A3B8',
          fontSize: style.fontSize || 12,
          fontWeight: style.fontWeight || 600,
          cursor: disabled ? 'not-allowed' : 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          boxShadow: open ? '0 0 0 3px rgba(15, 23, 42, 0.08)' : 'none',
          transition: 'all 0.15s ease',
          textAlign: 'left',
          ...style,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          size={14}
          style={{
            flexShrink: 0,
            color: '#64748B',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 0.18s ease',
          }}
        />
      </button>

      {open && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            minWidth: '100%',
            maxHeight: 240,
            overflowY: 'auto',
            background: 'var(--color-white, #FFFFFF)',
            border: '1px solid var(--color-border, #E2E8F0)',
            borderRadius: 12,
            boxShadow: '0 14px 32px rgba(15, 23, 42, 0.16)',
            padding: 5,
            zIndex: 9995,
            animation: 'fadeIn 0.12s ease',
          }}
        >
          {normalized.length === 0 ? (
            <div style={{ padding: '8px 12px', fontSize: 12, color: '#94A3B8' }}>
              No options available
            </div>
          ) : (
            normalized.map((opt) => {
              const isSelected = String(opt.value) === String(value);
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange({ target: { value: opt.value } });
                    setOpen(false);
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: 'none',
                    borderRadius: 8,
                    background: isSelected ? '#EEF2FF' : 'transparent',
                    color: isSelected ? '#0F172A' : 'var(--color-midnight, #334155)',
                    fontSize: 12,
                    fontWeight: isSelected ? 700 : 500,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    textAlign: 'left',
                    transition: 'background 0.12s ease',
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) e.currentTarget.style.background = 'rgba(148, 163, 184, 0.12)';
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {opt.label}
                  </span>
                  {isSelected && <Check size={13} color="#0F172A" style={{ flexShrink: 0 }} />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
