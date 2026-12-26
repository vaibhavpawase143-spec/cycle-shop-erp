const KEYS = {
  PAIRING: 'cyclepro_pairing_config',
  SESSION: 'cyclepro_auth_session',
  PIN: 'cyclepro_offline_pin',
  DEVICE_ID: 'cyclepro_device_id',
  LANGUAGE: 'cyclepro_ui_lang',
};

function readItem(k) {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(k) : null;
  } catch {
    return null;
  }
}

function writeItem(k, v) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(k, v);
    }
  } catch {
    // ignore storage quota errors
  }
}

function delItem(k) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export async function getPairingConfig() {
  try {
    const raw = readItem(KEYS.PAIRING);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function savePairingConfig(config) {
  const existing = await getPairingConfig();
  const rawRole =
    config.pairedRole !== undefined
      ? config.pairedRole
      : existing?.pairedRole || '';
  const pairedRole = ['OWNER', 'EMPLOYEE'].includes(String(rawRole || '').toUpperCase())
    ? String(rawRole).toUpperCase()
    : '';
  const normalized = {
    mode: config.mode === 'VPS' ? 'VPS' : 'LAN',
    lanUrl: String(config.lanUrl || '').trim().replace(/\/+$/, ''),
    vpsUrl: String(config.vpsUrl || '').trim().replace(/\/+$/, ''),
    activeUrl: String(
      config.mode === 'VPS' ? config.vpsUrl || config.activeUrl : config.lanUrl || config.activeUrl
    )
      .trim()
      .replace(/\/+$/, ''),
    pairingToken: config.pairingToken || '',
    shopName: config.shopName || 'CyclePro Shop',
    pairedRole,
    updatedAt: new Date().toISOString(),
  };
  writeItem(KEYS.PAIRING, JSON.stringify(normalized));
  return normalized;
}

export async function clearOfflinePin() {
  delItem(KEYS.PIN);
}

export async function getAuthSession() {
  try {
    const raw = readItem(KEYS.SESSION);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveAuthSession(session) {
  writeItem(KEYS.SESSION, JSON.stringify(session));
  return session;
}

export async function clearAuthSession() {
  delItem(KEYS.SESSION);
}

export async function getOfflinePin() {
  try {
    const raw = readItem(KEYS.PIN);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveOfflinePin(pin, userId) {
  writeItem(KEYS.PIN, JSON.stringify({ pin: String(pin), userId }));
}

export async function getOrCreateDeviceId() {
  let id = readItem(KEYS.DEVICE_ID);
  if (!id) {
    id = `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    writeItem(KEYS.DEVICE_ID, id);
  }
  return id;
}

export async function getSavedLanguage() {
  return readItem(KEYS.LANGUAGE) === 'MR' ? 'MR' : 'EN';
}

export async function saveLanguage(lang) {
  const clean = lang === 'MR' ? 'MR' : 'EN';
  writeItem(KEYS.LANGUAGE, clean);
  return clean;
}
