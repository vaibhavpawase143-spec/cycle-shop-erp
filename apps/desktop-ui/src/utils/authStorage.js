const PRIMARY_TOKEN_KEY = 'token';
const LEGACY_TOKEN_KEYS = ['cyclepro_token', 'auth_token'];

export function getStoredToken() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PRIMARY_TOKEN_KEY);
    if (raw && raw !== 'null' && raw !== 'undefined' && raw.trim()) {
      return raw.trim();
    }
    for (const key of LEGACY_TOKEN_KEYS) {
      const legacy = localStorage.getItem(key);
      if (legacy && legacy !== 'null' && legacy !== 'undefined' && legacy.trim()) {
        const clean = legacy.trim();
        localStorage.setItem(PRIMARY_TOKEN_KEY, clean);
        localStorage.removeItem(key);
        return clean;
      }
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

export function setStoredToken(token) {
  if (typeof window === 'undefined') return;
  try {
    const clean = String(token || '').trim();
    if (!clean || clean === 'null' || clean === 'undefined') {
      clearStoredToken();
      return;
    }
    localStorage.setItem(PRIMARY_TOKEN_KEY, clean);
    for (const key of LEGACY_TOKEN_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage access errors
  }
}

export function clearStoredToken() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PRIMARY_TOKEN_KEY);
    for (const key of LEGACY_TOKEN_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage access errors
  }
}
