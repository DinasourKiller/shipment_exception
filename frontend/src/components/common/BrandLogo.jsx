import React from 'react';
import transitIqIcon from '../../assets/transitiq-icon.png';

export default function BrandLogo({ collapsed = false, size = 'sm' }) {
  const isLarge = size === 'lg';

  if (collapsed) {
    return (
      <img
        src={transitIqIcon}
        alt="TransitIQ"
        style={{
          height: 34,
          width: 'auto',
          maxWidth: 42,
          objectFit: 'contain',
          display: 'block',
        }}
      />
    );
  }

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: isLarge ? 6 : 3,
        userSelect: 'none',
        maxWidth: '100%',
      }}
      aria-label="TransitIQ — Smarter Logistics. Greater Control."
    >
      <img
        src={transitIqIcon}
        alt=""
        style={{
          height: isLarge ? 64 : 42,
          width: 'auto',
          objectFit: 'contain',
          display: 'block',
          flexShrink: 0,
        }}
      />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          lineHeight: 1,
          minWidth: 0,
          marginLeft: isLarge ? -4 : -3,
          marginTop: isLarge ? 4 : 3,
        }}
      >
        <div
          style={{
            fontFamily: "'Parkinsans', sans-serif",
            fontSize: isLarge ? 32 : 19.5,
            fontWeight: 800,
            letterSpacing: '-0.03em',
            transform: 'skewX(-9deg)',
            transformOrigin: 'left center',
            whiteSpace: 'nowrap',
            display: 'inline-flex',
            alignItems: 'baseline',
          }}
        >
          <span className="brand-logo-transit" style={{ color: '#0B2466' }}>
            Transit
          </span>
          <span className="brand-logo-iq" style={{ color: '#0052FF' }}>
            IQ
          </span>
        </div>
        <span
          className="brand-logo-tagline"
          style={{
            fontFamily: "'Parkinsans', sans-serif",
            fontSize: isLarge ? 11.2 : 7.2,
            fontWeight: 600,
            fontStyle: 'italic',
            letterSpacing: '0.01em',
            color: '#0B2466',
            marginTop: isLarge ? 3 : 2,
            whiteSpace: 'nowrap',
          }}
        >
          Smarter Logistics. Greater Control.
        </span>
      </div>
    </div>
  );
}
