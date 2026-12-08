/**
 * Indian Rupee & Regional Date/Time formatting utilities (₹ / Lakhs / Crores)
 */
export function formatINR(value, { decimals = 0 } = {}) {
  const num = Number(value) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function formatINRCompact(value) {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1e7) {
    return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  }
  if (abs >= 1e5) {
    return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  }
  return formatINR(num);
}

export function formatIndianDate(dateInput, format = 'DD-MMM-YYYY') {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);

  if (format === 'YYYY-MM-DD') {
    return toIsoDate(d);
  }
  if (format === 'DD/MM/YYYY') {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getFullYear()}`;
  }

  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(dateInput, { dateFormat = 'DD-MMM-YYYY', timeFormat = '12H' } = {}) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);

  const dateStr = formatIndianDate(d, dateFormat);
  const timeStr = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: timeFormat !== '24H',
  });
  return `${dateStr}, ${timeStr}`;
}

function toIsoDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDatePresetRange(preset) {
  const today = new Date();
  const to = toIsoDate(today);

  if (preset === 'today') {
    return { from: to, to };
  }
  if (preset === 'yesterday') {
    const y = new Date(today);
    y.setDate(y.getDate() - 1);
    const yd = toIsoDate(y);
    return { from: yd, to: yd };
  }
  if (preset === 'week') {
    const w = new Date(today);
    const dayOfWeek = w.getDay();
    const diff = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    w.setDate(w.getDate() - diff);
    return { from: toIsoDate(w), to };
  }
  const m = new Date(today.getFullYear(), today.getMonth(), 1);
  return { from: toIsoDate(m), to };
}
