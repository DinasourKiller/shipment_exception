/**
 * Locale, currency, distance, and temperature formatting utilities for TransitIQ.
 * Replaces hardcoded '$' / USD / imperial assumptions with explicit currency & unit formatting.
 */

export function formatCurrency(amount, currency = 'INR', locale = undefined) {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return 'N/A';
  }
  const code = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat(locale || undefined, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: code === 'JPY' || code === 'KRW' ? 0 : 2,
    }).format(Number(amount));
  } catch {
    return `${code} ${Number(amount).toLocaleString()}`;
  }
}

export function normalizeCurrencyText(text, currency = 'INR') {
  if (!text) return '';
  const code = (currency || 'INR').toUpperCase();
  if (code === 'USD') return String(text);
  const symMap = { INR: '₹', EUR: '€', GBP: '£', JPY: '¥', AED: 'AED ', SGD: 'S$' };
  const sym = symMap[code] || `${code} `;
  return String(text).replace(/\$(?=\d)/g, sym);
}

export function formatLocalTime(isoTimestamp, timeZone = undefined, locale = undefined) {
  if (!isoTimestamp) return 'N/A';
  try {
    const dt = new Date(isoTimestamp);
    if (Number.isNaN(dt.getTime())) return String(isoTimestamp);
    return new Intl.DateTimeFormat(locale || undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(timeZone ? { timeZone } : {}),
    }).format(dt);
  } catch {
    return String(isoTimestamp);
  }
}

export function formatDistance(kmValue, unitSystem = 'METRIC') {
  if (kmValue === null || kmValue === undefined || Number.isNaN(Number(kmValue))) {
    return 'N/A';
  }
  const km = Number(kmValue);
  if ((unitSystem || 'METRIC').toUpperCase() === 'IMPERIAL') {
    const miles = km * 0.621371;
    return `${miles.toFixed(1)} mi`;
  }
  return `${km.toFixed(1)} km`;
}

export function formatTemperature(celsiusValue, unitSystem = 'METRIC') {
  if (celsiusValue === null || celsiusValue === undefined || Number.isNaN(Number(celsiusValue))) {
    return 'N/A';
  }
  const c = Number(celsiusValue);
  if ((unitSystem || 'METRIC').toUpperCase() === 'IMPERIAL') {
    const f = (c * 9) / 5 + 32;
    return `${f.toFixed(1)} °F`;
  }
  return `${c.toFixed(1)} °C`;
}

export function detectBrowserLocation(timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ ok: false, reason: 'GEOLOCATION_UNSUPPORTED' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          ok: true,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      },
      (err) => {
        resolve({
          ok: false,
          reason: err?.code === 1 ? 'PERMISSION_DENIED' : 'LOCATION_UNAVAILABLE',
        });
      },
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 300000 }
    );
  });
}
