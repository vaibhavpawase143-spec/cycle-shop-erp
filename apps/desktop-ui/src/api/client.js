import axios from 'axios';
import { getStoredToken } from '../utils/authStorage';

export const API_BASE_URL =
  (typeof window !== 'undefined' && (window.cycleproDesktop?.apiBaseUrl || window.electronAPI?.apiBaseUrl)) ||
  import.meta.env.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location?.protocol === 'file:'
    ? 'http://127.0.0.1:5055/api'
    : 'http://localhost:5000/api');

export const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

let activeScopeEpoch = 0;
let activeScopeController = new AbortController();

export function getApiScopeEpoch() {
  return activeScopeEpoch;
}

export function isRequestCanceled(err) {
  return axios.isCancel(err) || err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError';
}

export function bumpApiScopeEpoch() {
  activeScopeEpoch += 1;
  try {
    activeScopeController.abort();
  } catch {
    // ignore abort errors
  }
  activeScopeController = new AbortController();
  return activeScopeEpoch;
}

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(
  (config) => {
    config.__scopeEpoch = activeScopeEpoch;
    if (!config.signal) {
      config.signal = activeScopeController.signal;
    }
    const token = getStoredToken();
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    try {
      const selectedFyId = localStorage.getItem('cyclepro_selected_fy_id');
      if (selectedFyId) {
        config.headers = config.headers || {};
        config.headers['X-Financial-Year-Id'] = selectedFyId;
      }
      const reqUrl = String(config.url || '');
      const skipFirmHeader =
        reqUrl.includes('/auth/login') ||
        reqUrl.includes('/auth/register') ||
        reqUrl.includes('/auth/start-free-trial') ||
        reqUrl.includes('/auth/switch-shop') ||
        reqUrl.includes('/firms/switch');
      const activeFirmId = localStorage.getItem('cyclepro_active_firm_id');
      if (activeFirmId && !skipFirmHeader) {
        config.headers = config.headers || {};
        config.headers['X-Firm-Id'] = activeFirmId;
      }
    } catch {
      // ignore storage errors
    }
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => {
    if (
      response.config?.__scopeEpoch !== undefined &&
      response.config.__scopeEpoch !== activeScopeEpoch
    ) {
      return Promise.reject(new axios.CanceledError('Stale response ignored after firm/shop switch'));
    }
    return response;
  },
  (error) => {
    if (!error.response && (error.code === 'ERR_NETWORK' || error.message === 'Network Error')) {
      error.friendlyMessage = `Cannot reach CyclePro local API (${API_ORIGIN}). Please ensure the backend server is running.`;
    }
    return Promise.reject(error);
  }
);

export default apiClient;
