import axios from 'axios';
import { getAuthSession, getOrCreateDeviceId, getPairingConfig } from '../storage/secure';

let currentBaseUrl = '';
let onDeviceRevokedHandler = null;
let lastRevokedNotifyTs = 0;

export function setOnDeviceRevokedHandler(fn) {
  onDeviceRevokedHandler = typeof fn === 'function' ? fn : null;
}

export const apiClient = axios.create({
  timeout: 12000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function setApiBaseUrl(url) {
  currentBaseUrl = String(url || '').trim().replace(/\/+$/, '');
  apiClient.defaults.baseURL = currentBaseUrl;
}

export function getApiBaseUrl() {
  return currentBaseUrl;
}

apiClient.interceptors.request.use(async (config) => {
  if (!config.baseURL) {
    if (!currentBaseUrl) {
      const pairing = await getPairingConfig();
      if (pairing?.activeUrl) {
        setApiBaseUrl(pairing.activeUrl);
      }
    }
    config.baseURL = currentBaseUrl;
  }

  const [session, deviceId] = await Promise.all([getAuthSession(), getOrCreateDeviceId()]);
  if (session?.token) {
    config.headers.Authorization = `Bearer ${session.token}`;
  }
  if (deviceId) {
    config.headers['x-device-id'] = deviceId;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const cfg = error.config;
    if (!error.response && cfg && !cfg._retriedFallback) {
      const pairing = await getPairingConfig();
      const cur = String(cfg.baseURL || currentBaseUrl || '').replace(/\/+$/, '');
      const candidates = [pairing?.lanUrl, pairing?.vpsUrl]
        .map((u) => String(u || '').trim().replace(/\/+$/, ''))
        .filter((u) => u && u !== cur && (u.startsWith('http://') || u.startsWith('https://')) && u !== 'https://' && u !== 'http://');
      if (candidates.length > 0) {
        cfg._retriedFallback = true;
        cfg.baseURL = candidates[0];
        setApiBaseUrl(candidates[0]);
        return apiClient.request(cfg);
      }
    }
    if (!error.response) {
      error.isOffline = true;
      error.friendlyMessage =
        'Could not reach Desktop LAN or Cloud VPS server. Check Wi-Fi/hotspot & port 5000, or use 4-digit Offline PIN.';
    } else if (error.response.status === 403) {
      error.isForbidden = true;
      error.friendlyMessage = error.response.data?.error || '403 Forbidden: Owner access required';
    } else if (error.response.status === 401) {
      error.isUnauthorized = true;
      const errCode = error.response.data?.code || '';
      if (errCode === 'DEVICE_REVOKED') {
        error.isDeviceRevoked = true;
        error.friendlyMessage =
          error.response.data?.error ||
          'This device was revoked by the Shop Owner. Please re-pair.';
        const now = Date.now();
        if (onDeviceRevokedHandler && now - lastRevokedNotifyTs > 2500) {
          lastRevokedNotifyTs = now;
          try {
            onDeviceRevokedHandler(error.friendlyMessage);
          } catch {
            // ignore handler errors
          }
        }
      } else {
        error.friendlyMessage = error.response.data?.error || 'Session expired. Please log in again.';
      }
    } else {
      error.friendlyMessage = error.response.data?.error || error.message || 'Request failed';
    }
    return Promise.reject(error);
  }
);

export async function pingServer(baseUrl) {
  const cleanUrl = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!cleanUrl) throw new Error('Server URL is required');
  const res = await axios.get(`${cleanUrl}/api/mobile/ping`, { timeout: 6000 });
  if (
    !res.data ||
    typeof res.data !== 'object' ||
    res.data.status !== 'ok' ||
    res.data.service !== 'cyclepro-local-api'
  ) {
    throw new Error('URL responded, but it is not a CyclePro API server (check port / path).');
  }
  return res.data;
}

export async function pingWithFallback(primaryUrl, fallbackUrl) {
  const cleanPrimary = String(primaryUrl || '').trim().replace(/\/+$/, '');
  const cleanFallback = String(fallbackUrl || '').trim().replace(/\/+$/, '');
  try {
    const data = await pingServer(cleanPrimary);
    return { activeUrl: cleanPrimary, mode: cleanPrimary.startsWith('https://') ? 'VPS' : 'LAN', data };
  } catch (err) {
    if (cleanFallback && cleanFallback !== cleanPrimary && cleanFallback !== 'https://' && cleanFallback !== 'http://') {
      const data = await pingServer(cleanFallback);
      return { activeUrl: cleanFallback, mode: cleanFallback.startsWith('https://') ? 'VPS' : 'LAN', data };
    }
    throw err;
  }
}
