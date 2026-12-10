/**
 * Shared numeric input helpers to eliminate sticky default `0` values,
 * strip redundant leading zeros, and prevent NaN in calculations/payloads.
 */

export function sanitizeNumericInput(rawValue, { allowDecimal = true, allowNegative = false } = {}) {
  if (rawValue === null || rawValue === undefined) return '';
  let str = String(rawValue);
  if (str === '') return '';

  // Keep only valid numeric characters
  const negPrefix = allowNegative && str.startsWith('-') ? '-' : '';
  let body = negPrefix ? str.slice(1) : str;

  if (allowDecimal) {
    body = body.replace(/[^0-9.]/g, '');
    const dotIdx = body.indexOf('.');
    if (dotIdx !== -1) {
      body = body.slice(0, dotIdx + 1) + body.slice(dotIdx + 1).replace(/\./g, '');
    }
  } else {
    body = body.replace(/[^0-9]/g, '');
  }

  if (body === '' && negPrefix) return '-';
  if (body === '') return '';

  // Strip redundant leading zeros (e.g., "05" -> "5", "00" -> "0", while keeping "0.5")
  if (body.length > 1 && body.startsWith('0') && body[1] !== '.') {
    body = body.replace(/^0+/, '');
    if (body === '' || body.startsWith('.')) {
      body = '0' + body;
    }
  }

  return negPrefix + body;
}

export function toNum(val, fallback = 0) {
  if (val === '' || val === null || val === undefined || val === '-') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function toOptionalNum(val) {
  if (val === '' || val === null || val === undefined || val === '-') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export function emptyIfZero(val) {
  if (val === null || val === undefined || val === '' || Number(val) === 0) return '';
  return String(val);
}

export function blurOnWheel(e) {
  e.currentTarget.blur();
}
