import React, { useState, useEffect } from 'react';
import { Clock, AlertTriangle, CheckCircle2 } from 'lucide-react';

const SEVERITY_FALLBACK_MINUTES = {
  CRITICAL: 60,
  HIGH: 240,
  MEDIUM: 480,
  LOW: 1440,
};

function formatDuration(totalSeconds) {
  const abs = Math.max(0, Math.floor(Math.abs(totalSeconds)));
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const pad = (n) => String(n).padStart(2, '0');
  const hms = `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  return days > 0 ? `${days}d ${hms}` : hms;
}

export default function SLACountdownTimer({
  deadline,
  createdAt,
  severity = 'MEDIUM',
  status = 'OPEN',
  isBreached = false,
  resolvedAt = null,
  inline = false,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const statusUpper = (status || 'OPEN').toUpperCase();
  const isClosed = statusUpper === 'RESOLVED' || statusUpper === 'CLOSED';

  useEffect(() => {
    if (isClosed) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isClosed]);

  const createdMs = createdAt ? new Date(createdAt).getTime() : null;
  const sevUpper = (severity || 'MEDIUM').toUpperCase();
  const fallbackMins = SEVERITY_FALLBACK_MINUTES[sevUpper] || 240;

  let deadlineMs = deadline ? new Date(deadline).getTime() : null;
  if ((!deadlineMs || Number.isNaN(deadlineMs)) && createdMs && !Number.isNaN(createdMs)) {
    deadlineMs = createdMs + fallbackMins * 60000;
  }

  if (isClosed) {
    const resolvedMs = resolvedAt ? new Date(resolvedAt).getTime() : null;
    const breachedAtClose = Boolean(isBreached) || (deadlineMs && resolvedMs && resolvedMs > deadlineMs);
    const label = breachedAtClose ? 'Closed (SLA Breached)' : 'Resolved Within SLA';
    const color = breachedAtClose ? '#DC2626' : '#059669';
    const bg = breachedAtClose ? '#FEF2F2' : '#ECFDF5';

    if (inline) {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 9999, background: bg, color, fontSize: 10.5, fontWeight: 700 }}>
          {breachedAtClose ? <AlertTriangle size={11} /> : <CheckCircle2 size={11} />}
          {label}
        </span>
      );
    }

    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, gap: 8, flexWrap: 'wrap' }}>
          <span style={{ color: '#64748B', fontSize: 10.5, textTransform: 'uppercase', fontWeight: 700, whiteSpace: 'nowrap' }}>
            SLA Status
          </span>
          <span style={{ fontWeight: 800, color, fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
            {breachedAtClose ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
            {label}
          </span>
        </div>
        <div style={{ width: '100%', height: 6, background: '#E2E8F0', borderRadius: 3, overflow: 'hidden' }}>
          <div style={{ width: '100%', height: '100%', background: color, borderRadius: 3 }} />
        </div>
      </div>
    );
  }

  if (!deadlineMs || Number.isNaN(deadlineMs)) {
    return inline ? <span style={{ color: '#64748B', fontSize: 11 }}>No SLA Deadline</span> : null;
  }

  const diffSec = Math.floor((deadlineMs - nowMs) / 1000);
  const breachedNow = diffSec <= 0 || Boolean(isBreached && diffSec <= 0);
  const totalWindowMs = createdMs && deadlineMs > createdMs ? deadlineMs - createdMs : fallbackMins * 60000;
  const remainingPct = breachedNow
    ? 100
    : Math.min(100, Math.max(3, ((deadlineMs - nowMs) / totalWindowMs) * 100));

  const isUrgent = breachedNow || remainingPct < 15 || diffSec < 900;
  const isWarn = !isUrgent && remainingPct < 40;
  const color = isUrgent ? '#EA341F' : isWarn ? '#D97706' : '#10B981';
  const textColor = isUrgent ? '#DC2626' : isWarn ? '#B45309' : '#047857';
  const bg = isUrgent ? '#FEF2F2' : isWarn ? '#FFFBEB' : '#ECFDF5';
  const text = breachedNow
    ? `BREACHED (+${formatDuration(diffSec)})`
    : `${formatDuration(diffSec)} remaining`;

  if (inline) {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '2px 7px',
          borderRadius: 9999,
          background: bg,
          color: textColor,
          fontSize: 10.5,
          fontWeight: 800,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {breachedNow ? <AlertTriangle size={11} /> : <Clock size={11} />}
        {text}
      </span>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, gap: 8, flexWrap: 'wrap' }}>
        <span style={{ color: '#64748B', fontSize: 10.5, textTransform: 'uppercase', fontWeight: 700, whiteSpace: 'nowrap' }}>
          SLA Window Remaining
        </span>
        <span
          style={{
            fontWeight: 800,
            color: textColor,
            fontSize: 11.5,
            fontVariantNumeric: 'tabular-nums',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            whiteSpace: 'nowrap',
          }}
        >
          {breachedNow ? <AlertTriangle size={12} /> : <Clock size={12} />}
          {text}
        </span>
      </div>
      <div style={{ width: '100%', height: 6, background: '#E2E8F0', borderRadius: 3, overflow: 'hidden' }}>
        <div
          style={{
            width: `${remainingPct}%`,
            height: '100%',
            background: color,
            borderRadius: 3,
            transition: 'width 0.3s ease',
          }}
        />
      </div>
    </div>
  );
}
