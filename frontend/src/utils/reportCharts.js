const escapeHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function computeReportChartData({ filteredExceptions = [], trendPoints = [], maxTrendVal = 5, rootCauses = [] }) {
  const sevMap = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  let within = 0;
  let breached = 0;

  filteredExceptions.forEach((ex) => {
    const s = String(ex.severity || 'HIGH').toUpperCase();
    if (sevMap[s] !== undefined) sevMap[s] += 1;
    else sevMap.HIGH += 1;
    if (ex.is_sla_breached) breached += 1;
    else within += 1;
  });

  const totalExc = filteredExceptions.length || 1;
  const severityRows = [
    { key: 'CRITICAL', count: sevMap.CRITICAL, color: '#DC2626' },
    { key: 'HIGH', count: sevMap.HIGH, color: '#EA580C' },
    { key: 'MEDIUM', count: sevMap.MEDIUM, color: '#D97706' },
    { key: 'LOW', count: sevMap.LOW, color: '#2563EB' },
  ];

  const topRootCauses = (rootCauses || []).slice(0, 5).map((rc) => ({
    label: String(rc.exception_type || 'OTHER').replace(/_/g, ' '),
    count: Number(rc.count || 0),
    pct: Number(rc.percentage || 0),
  }));

  return {
    severityRows,
    totalExceptions: filteredExceptions.length,
    slaStats: {
      within,
      breached,
      total: filteredExceptions.length,
      withinPct: filteredExceptions.length ? Math.round((within / totalExc) * 100) : 100,
    },
    topRootCauses,
    trendPoints: trendPoints || [],
    maxTrendVal: Math.max(1, Number(maxTrendVal || 5)),
  };
}

function buildTrendSvg(trendPoints, maxTrendVal) {
  const w = 420;
  const h = 155;
  const padL = 28;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  if (!trendPoints || trendPoints.length === 0) {
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${w}" height="${h}" fill="#F8FAFC" rx="6" />
      <text x="${w / 2}" y="${h / 2}" text-anchor="middle" fill="#64748B" font-size="11">No trend data for selected period</text>
    </svg>`;
  }

  const count = trendPoints.length;
  const stepX = count > 1 ? plotW / (count - 1) : plotW / 2;
  const yFor = (v) => padT + plotH - (Math.min(v, maxTrendVal) / maxTrendVal) * plotH;

  const gridLines = [0, 0.5, 1].map((ratio) => {
    const val = Math.round(maxTrendVal * ratio);
    const y = padT + plotH - ratio * plotH;
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#E2E8F0" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#64748B" font-size="9">${val}</text>
    `;
  }).join('');

  const pts = trendPoints.map((p, idx) => {
    const x = count > 1 ? padL + idx * stepX : padL + plotW / 2;
    const yTot = yFor(Number(p.total || 0));
    const yCrit = yFor(Number(p.critical || 0));
    return { x, yTot, yCrit, label: p.label || '', total: Number(p.total || 0), critical: Number(p.critical || 0) };
  });

  const totalLine = pts.map((p) => `${p.x.toFixed(1)},${p.yTot.toFixed(1)}`).join(' ');
  const critLine = pts.map((p) => `${p.x.toFixed(1)},${p.yCrit.toFixed(1)}`).join(' ');
  const areaPath = count > 1
    ? `M ${pts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} L ${pts.map((p) => `${p.x.toFixed(1)},${p.yTot.toFixed(1)}`).join(' L ')} L ${pts[pts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
    : '';

  const labelStep = count > 8 ? Math.ceil(count / 6) : 1;
  const dotsAndLabels = pts.map((p, idx) => {
    const showLbl = idx % labelStep === 0 || idx === count - 1;
    return `
      <circle cx="${p.x.toFixed(1)}" cy="${p.yTot.toFixed(1)}" r="3" fill="#0F172A" />
      ${p.critical > 0 ? `<circle cx="${p.x.toFixed(1)}" cy="${p.yCrit.toFixed(1)}" r="2.6" fill="#DC2626" />` : ''}
      ${showLbl ? `<text x="${p.x.toFixed(1)}" y="${h - 7}" text-anchor="middle" fill="#64748B" font-size="8.5">${escapeHtml(p.label)}</text>` : ''}
    `;
  }).join('');

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg">
    ${gridLines}
    ${areaPath ? `<path d="${areaPath}" fill="rgba(15, 23, 42, 0.08)" />` : ''}
    ${count > 1 ? `<polyline fill="none" stroke="#0F172A" stroke-width="2" points="${totalLine}" />` : ''}
    ${count > 1 ? `<polyline fill="none" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="4 3" points="${critLine}" />` : ''}
    ${dotsAndLabels}
  </svg>`;
}

function buildSeveritySlaSvg(severityRows, slaStats) {
  const w = 420;
  const h = 155;
  const maxSev = Math.max(1, ...severityRows.map((r) => r.count));
  const barAreaW = 140;

  const bars = severityRows.map((r, idx) => {
    const y = 20 + idx * 30;
    const bw = Math.round((r.count / maxSev) * barAreaW);
    return `
      <text x="4" y="${y + 11}" fill="#334155" font-size="9.5" font-weight="700">${escapeHtml(r.key)}</text>
      <rect x="68" y="${y + 2}" width="${barAreaW}" height="12" rx="4" fill="#F1F5F9" />
      <rect x="68" y="${y + 2}" width="${Math.max(bw, r.count > 0 ? 4 : 0)}" height="12" rx="4" fill="${r.color}" />
      <text x="${68 + barAreaW + 8}" y="${y + 11}" fill="#0F172A" font-size="10" font-weight="700">${r.count}</text>
    `;
  }).join('');

  // SLA Donut on the right side
  const cx = 335;
  const cy = 72;
  const r = 36;
  const circ = 2 * Math.PI * r;
  const withinLen = slaStats.total > 0 ? (slaStats.within / slaStats.total) * circ : circ;
  const breachedLen = Math.max(0, circ - withinLen);

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg">
    <line x1="252" y1="10" x2="252" y2="${h - 10}" stroke="#E2E8F0" />
    ${bars}
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FEE2E2" stroke-width="11" />
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#16A34A" stroke-width="11"
      stroke-dasharray="${withinLen.toFixed(1)} ${breachedLen.toFixed(1)}"
      transform="rotate(-90 ${cx} ${cy})" />
    <text x="${cx}" y="${cy + 3}" text-anchor="middle" fill="#0F172A" font-size="13" font-weight="800">${slaStats.withinPct}%</text>
    <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#64748B" font-size="8">WITHIN SLA</text>
    <text x="${cx}" y="${h - 12}" text-anchor="middle" fill="#475569" font-size="9">Within: ${slaStats.within} | Breached: ${slaStats.breached}</text>
  </svg>`;
}

function buildRootCauseSvg(topRootCauses) {
  const w = 860;
  const rowH = 26;
  const h = Math.max(60, 16 + topRootCauses.length * rowH);
  if (topRootCauses.length === 0) {
    return `<svg viewBox="0 0 ${w} 60" width="100%" height="60" xmlns="http://www.w3.org/2000/svg">
      <text x="${w / 2}" y="34" text-anchor="middle" fill="#64748B" font-size="11">No root-cause breakdown available for current filters</text>
    </svg>`;
  }
  const maxPct = Math.max(1, ...topRootCauses.map((r) => r.pct));
  const barW = 460;
  const colors = ['#DC2626', '#D97706', '#2563EB', '#0F766E', '#475569'];

  const rows = topRootCauses.map((rc, idx) => {
    const y = 12 + idx * rowH;
    const bw = Math.round((rc.pct / maxPct) * barW);
    const label = rc.label.length > 34 ? `${rc.label.slice(0, 32)}..` : rc.label;
    return `
      <text x="4" y="${y + 13}" fill="#0F172A" font-size="10" font-weight="600">${escapeHtml(label)}</text>
      <rect x="245" y="${y + 3}" width="${barW}" height="12" rx="4" fill="#F1F5F9" />
      <rect x="245" y="${y + 3}" width="${Math.max(bw, 4)}" height="12" rx="4" fill="${colors[idx % colors.length]}" />
      <text x="${245 + barW + 10}" y="${y + 13}" fill="#334155" font-size="10" font-weight="700">${rc.count} (${rc.pct.toFixed(1)}%)</text>
    `;
  }).join('');

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg">${rows}</svg>`;
}

export function buildReportChartsHtml(chartData) {
  const trendSvg = buildTrendSvg(chartData.trendPoints, chartData.maxTrendVal);
  const sevSlaSvg = buildSeveritySlaSvg(chartData.severityRows, chartData.slaStats);
  const rootCauseSvg = buildRootCauseSvg(chartData.topRootCauses);

  return `
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:14px;break-inside:avoid;">
      <div style="border:1px solid #E2E8F0;border-radius:8px;padding:10px 12px;background:#FFFFFF;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:11px;font-weight:700;color:#0F172A;">Disruption Volume Trend</span>
          <span style="font-size:9.5px;color:#64748B;"><span style="color:#0F172A;font-weight:700;">&#9679; Total</span> &nbsp; <span style="color:#DC2626;font-weight:700;">&#9679; Critical</span></span>
        </div>
        ${trendSvg}
      </div>
      <div style="border:1px solid #E2E8F0;border-radius:8px;padding:10px 12px;background:#FFFFFF;">
        <div style="font-size:11px;font-weight:700;color:#0F172A;margin-bottom:6px;">Severity Mix &amp; SLA Compliance</div>
        ${sevSlaSvg}
      </div>
    </div>
    <div style="border:1px solid #E2E8F0;border-radius:8px;padding:10px 12px;background:#FFFFFF;margin-bottom:14px;break-inside:avoid;">
      <div style="font-size:11px;font-weight:700;color:#0F172A;margin-bottom:6px;">Top Root-Cause Distribution</div>
      ${rootCauseSvg}
    </div>
  `;
}
