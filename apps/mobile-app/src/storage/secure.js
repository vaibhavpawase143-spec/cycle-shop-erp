import * as SecureStore from 'expo-secure-store';

const KEYS = {
  PAIRING: 'cyclepro_pairing_config',
  SESSION: 'cyclepro_auth_session',
  PIN: 'cyclepro_offline_pin',
  DEVICE_ID: 'cyclepro_device_id',
};

export async function getPairingConfig() {
  try {
    const raw = await SecureStore.getItemAsync(KEYS.PAIRING);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function savePairingConfig(config) {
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
    updatedAt: new Date().toISOString(),
  };
  await SecureStore.setItemAsync(KEYS.PAIRING, JSON.stringify(normalized));
  return normalized;
}

export async function getAuthSession() {
  try {
    const raw = await SecureStore.getItemAsync(KEYS.SESSION);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function saveAuthSession(session) {
  await SecureStore.setItemAsync(KEYS.SESSION, JSON.stringify(session));
  return session;
}

export async function clearAuthSession() {
  await SecureStore.deleteItemAsync(KEYS.SESSION);
}

export async function getOfflinePin() {
  try {
    const raw = await SecureStore.getItemAsync(KEYS.PIN);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveOfflinePin(pin, userId) {
  await SecureStore.setItemAsync(KEYS.PIN, JSON.stringify({ pin: String(pin), userId }));
}

export async function getOrCreateDeviceId() {
  let id = await SecureStore.getItemAsync(KEYS.DEVICE_ID);
  if (!id) {
    id = `mob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await SecureStore.setItemAsync(KEYS.DEVICE_ID, id);
  }
  return id;
}
