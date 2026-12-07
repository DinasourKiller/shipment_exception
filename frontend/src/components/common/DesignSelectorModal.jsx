import React, { useState, useEffect } from 'react';
import { Check, Palette, ShieldCheck, Sparkles } from 'lucide-react';
import Modal from './Modal';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

const DESIGN_OPTIONS = [
  {
    id: 'default',
    name: 'Executive SaaS',
    badge: 'Default',
    description: 'Clean enterprise slate & crisp white cards with high-contrast pill controls.',
    previewBg: '#F8FAFC',
    previewCard: '#FFFFFF',
    previewBorder: '1px solid #CBD5E1',
    previewShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
    previewAccent: '#0F172A',
  },
  {
    id: 'manga',
    name: 'Paper Manga Style',
    badge: 'Editorial Ink',
    description: 'Warm archival paper, halftone screentone canvas, bold ink borders & comic shadows.',
    previewBg: '#FAF7F0',
    previewCard: '#FFFDF7',
    previewBorder: '2px solid #18181B',
    previewShadow: '4px 4px 0 #18181B',
    previewAccent: '#18181B',
  },
  {
    id: 'liquid_glass',
    name: 'Frosted Liquid Glass',
    badge: 'Glassmorphism',
    description: 'Translucent frosted panels, ambient mesh gradients & specular glass highlights.',
    previewBg: 'linear-gradient(135deg, #DBEAFE 0%, #E0E7FF 50%, #CCFBF1 100%)',
    previewCard: 'rgba(255, 255, 255, 0.68)',
    previewBorder: '1px solid rgba(255, 255, 255, 0.9)',
    previewShadow: '0 10px 24px rgba(15, 23, 42, 0.1)',
    previewAccent: '#2563EB',
  },
];

export default function DesignSelectorModal({ isOpen, onClose }) {
  const { user, role, updateDesignTheme } = useAuth();
  const { showToast } = useToast();
  const currentSaved = user?.ui_design_theme || 'default';
  const [selected, setSelected] = useState(currentSaved);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSelected(user?.ui_design_theme || 'default');
    }
  }, [isOpen, user?.ui_design_theme]);

  const handleApply = async () => {
    setSaving(true);
    try {
      const res = await updateDesignTheme(selected);
      if (res.ok) {
        const opt = DESIGN_OPTIONS.find((d) => d.id === selected);
        showToast(`Workspace design switched to ${opt?.name || selected} for your account.`, 'success');
        onClose();
      } else {
        showToast(res.error || 'Could not save design preference.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Workspace Design Studio" maxWidth="680px">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 10,
            background: '#F8FAFC',
            border: '1px solid #E2E8F0',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
            color: '#334155',
          }}
        >
          <ShieldCheck size={16} color="#0F172A" />
          <span>
            Scoped strictly to <strong>{user?.email}</strong> ({role}) — your choice never changes other users&apos; portals or the system default.
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14, alignItems: 'stretch' }}>
          {DESIGN_OPTIONS.map((opt) => {
            const isSelected = selected === opt.id;
            return (
              <div
                key={opt.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelected(opt.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(opt.id);
                  }
                }}
                style={{
                  textAlign: 'left',
                  padding: 12,
                  borderRadius: 14,
                  border: isSelected ? '2px solid #0F172A' : '1px solid #CBD5E1',
                  background: isSelected ? '#F8FAFC' : '#FFFFFF',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  position: 'relative',
                  boxSizing: 'border-box',
                  minWidth: 0,
                  whiteSpace: 'normal',
                  boxShadow: isSelected ? '0 6px 18px rgba(15, 23, 42, 0.08)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                {/* Live Mini Preview */}
                <div
                  style={{
                    height: 82,
                    borderRadius: 8,
                    background: opt.previewBg,
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    border: '1px solid #E2E8F0',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ width: 34, height: 6, borderRadius: 99, background: opt.previewAccent }} />
                    <span style={{ fontSize: 9.5, fontWeight: 700, padding: '2px 6px', borderRadius: 99, background: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1' }}>
                      {opt.badge}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 36,
                      background: opt.previewCard,
                      border: opt.previewBorder,
                      boxShadow: opt.previewShadow,
                      borderRadius: opt.id === 'manga' ? 4 : 8,
                      padding: '6px 8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span style={{ width: '55%', height: 6, borderRadius: 4, background: '#94A3B8' }} />
                    <span style={{ width: 16, height: 10, borderRadius: 99, background: opt.previewAccent }} />
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 800, color: '#0F172A' }}>{opt.name}</span>
                    {isSelected && (
                      <span style={{ width: 18, height: 18, borderRadius: '50%', background: '#0F172A', color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Check size={11} />
                      </span>
                    )}
                  </div>
                  <p style={{ margin: '5px 0 0', fontSize: 11.5, color: '#64748B', lineHeight: 1.45, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                    {opt.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6, borderTop: '1px solid #E2E8F0' }}>
          <button
            type="button"
            onClick={onClose}
            style={{ padding: '8px 16px', borderRadius: 9999, border: '1px solid #CBD5E1', background: '#FFFFFF', color: '#334155', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleApply}
            style={{ padding: '8px 18px', borderRadius: 9999, border: 'none', background: '#0F172A', color: '#FFFFFF', fontSize: 12, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Palette size={13} />
            <span>{saving ? 'Applying...' : 'Apply Design'}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
