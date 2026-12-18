import axios from 'axios';
import { getStoredToken } from '../utils/authStorage';

export const API_BASE_URL =
  (typeof window !== 'undefined' && (window.cycleproDesktop?.apiBaseUrl || window.electronAPI?.apiBaseUrl)) ||
  import.meta.env.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location?.protocol === 'file:'
    ? 'http://127.0.0.1:5055/api'
    : 'http://localhost:5000/api');

export const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(
  (config) => {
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
    } catch {
      // ignore storage errors
    }
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (!error.response && (error.code === 'ERR_NETWORK' || error.message === 'Network Error')) {
      error.friendlyMessage = `Cannot reach CyclePro local API (${API_ORIGIN}). Please ensure the backend server is running.`;
    }
    return Promise.reject(error);
  }
);

export default apiClient;
