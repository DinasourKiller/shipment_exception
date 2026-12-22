import React, { useEffect, useState } from 'react';
import BrandLogo from './BrandLogo';

/**
 * Full-screen translucent loader shown during route lazy-loading or blocking data fetches.
 * Uses a short delay when driven by global API activity to avoid flicker on fast requests.
 */
export default function FullScreenLoader({
  visible = true,
  message = 'Loading operational data...',
  subtitle = 'Synchronizing live records from TransitIQ',
  delayMs = 0,
}) {
  const [shouldRender, setShouldRender] = useState(visible && delayMs <= 0);

  useEffect(() => {
    if (!visible) {
      setShouldRender(false);
      return;
    }
    if (delayMs <= 0) {
      setShouldRender(true);
      return;
    }
    const timer = setTimeout(() => setShouldRender(true), delayMs);
    return () => clearTimeout(timer);
  }, [visible, delayMs]);

  if (!visible || !shouldRender) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={message}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(15, 23, 42, 0.28)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        padding: 20,
      }}
    >
      <div
        style={{
          minWidth: 270,
          maxWidth: 360,
          padding: '28px 32px',
          borderRadius: 20,
          background: 'var(--color-white, #FFFFFF)',
          border: '1px solid var(--color-border, #E2E8F0)',
          boxShadow: '0 24px 60px -16px rgba(15, 23, 42, 0.28)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          textAlign: 'center',
        }}
      >
        <div style={{ marginBottom: 2 }}>
          <BrandLogo variant="full" height={34} />
        </div>

        <div
          style={{
            position: 'relative',
            width: 48,
            height: 48,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            width="48"
            height="48"
            viewBox="0 0 48 48"
            style={{ animation: 'spin 0.9s linear infinite' }}
          >
            <circle
              cx="24"
              cy="24"
              r="20"
              stroke="var(--color-border, #E2E8F0)"
              strokeWidth="4"
              fill="none"
            />
            <path
              d="M24 4a20 20 0 0 1 20 20"
              stroke="#2563EB"
              strokeWidth="4"
              strokeLinecap="round"
              fill="none"
            />
          </svg>
        </div>

        <div>
          <div
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: 'var(--color-midnight, #0F172A)',
            }}
          >
            {message}
          </div>
          {subtitle && (
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--color-muted-sage, #64748B)',
                marginTop: 4,
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
