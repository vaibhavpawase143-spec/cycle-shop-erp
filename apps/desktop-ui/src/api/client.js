import axios from 'axios';
import { getStoredToken } from '../utils/authStorage';

const apiClient = axios.create({
  baseURL: 'http://localhost:5000/api',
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
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (!error.response && (error.code === 'ERR_NETWORK' || error.message === 'Network Error')) {
      error.friendlyMessage = 'Cannot reach CyclePro local API (http://localhost:5000). Please ensure the backend server is running.';
    }
    return Promise.reject(error);
  }
);

export default apiClient;
