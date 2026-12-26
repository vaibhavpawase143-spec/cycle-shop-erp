import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import apiClient from '../api/client';
import { clearStoredToken, getStoredToken, setStoredToken } from '../utils/authStorage';

const AuthContext = createContext({
  token: null,
  authUser: null,
  authLoading: false,
  authError: '',
  isAuthenticated: false,
  fyList: [],
  activeFy: null,
  selectedFy: null,
  isFyReadOnly: false,
  fyConfigured: true,
  setSessionToken: () => {},
  logoutSession: () => {},
  refreshSession: async () => null,
  refreshFinancialYears: async () => [],
  selectFinancialYear: () => {},
});

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(getStoredToken()));
  const [authError, setAuthError] = useState('');
  const [fyList, setFyList] = useState([]);
  const [selectedFyId, setSelectedFyId] = useState(() => {
    try {
      return localStorage.getItem('cyclepro_selected_fy_id') || '';
    } catch {
      return '';
    }
  });
  const hasUserRef = useRef(false);

  const refreshFinancialYears = useCallback(async () => {
    if (!getStoredToken()) {
      setFyList([]);
      return [];
    }
    try {
      const { data } = await apiClient.get('/financial-years');
      const list = Array.isArray(data?.financial_years) ? data.financial_years : [];
      setFyList(list);
      const storedId = (() => {
        try {
          return localStorage.getItem('cyclepro_selected_fy_id') || '';
        } catch {
          return '';
        }
      })();
      const validStored = list.find((f) => f.id === storedId);
      const defaultActive = list.find((f) => f.is_active) || list[0] || null;
      if (!validStored && defaultActive) {
        try {
          localStorage.setItem('cyclepro_selected_fy_id', defaultActive.id);
        } catch {
          // ignore
        }
        setSelectedFyId(defaultActive.id);
      } else if (validStored) {
        setSelectedFyId(validStored.id);
      }
      return list;
    } catch {
      return [];
    }
  }, []);

  const selectFinancialYear = useCallback((fyId) => {
    try {
      if (fyId) {
        localStorage.setItem('cyclepro_selected_fy_id', fyId);
      } else {
        localStorage.removeItem('cyclepro_selected_fy_id');
      }
    } catch {
      // ignore
    }
    setSelectedFyId(fyId || '');
  }, []);

  const refreshSession = useCallback(async (explicitToken, { background = false } = {}) => {
    const activeToken = explicitToken || getStoredToken();
    if (!activeToken) {
      hasUserRef.current = false;
      setToken(null);
      setAuthUser(null);
      setAuthError('');
      setAuthLoading(false);
      return null;
    }

    if (!background && !hasUserRef.current) {
      setAuthLoading(true);
    }
    try {
      const { data } = await apiClient.get('/auth/me');
      hasUserRef.current = true;
      setToken(activeToken);
      setAuthUser(data);
      setAuthError('');
      refreshFinancialYears();
      return data;
    } catch (err) {
      if (err.response?.status === 401) {
        hasUserRef.current = false;
        clearStoredToken();
        setToken(null);
        setAuthUser(null);
        setAuthError('');
        return null;
      }
      // Transient network / 500 / 403 error: keep token & user so user is NOT logged out
      setToken(activeToken);
      setAuthError(err.friendlyMessage || err.response?.data?.error || 'Could not verify session');
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialToken = getStoredToken();
    if (initialToken) {
      refreshSession(initialToken);
    } else {
      setAuthLoading(false);
    }
  }, [refreshSession]);

  const setSessionToken = useCallback((nextToken, userSnapshot = null) => {
    setStoredToken(nextToken);
    const saved = getStoredToken();
    setToken(saved);
    if (userSnapshot) {
      hasUserRef.current = true;
      setAuthUser(userSnapshot);
      try {
        const snapshotFirmId = userSnapshot.active_firm_id || userSnapshot.firm?.id || '';
        if (snapshotFirmId) localStorage.setItem('cyclepro_active_firm_id', snapshotFirmId);
        else localStorage.removeItem('cyclepro_active_firm_id');
      } catch {
        // ignore storage errors
      }
    }
    setAuthError('');
    setAuthLoading(false);
  }, []);

  const logoutSession = useCallback(() => {
    hasUserRef.current = false;
    clearStoredToken();
    try {
      localStorage.removeItem('cyclepro_selected_fy_id');
      localStorage.removeItem('cyclepro_active_firm_id');
    } catch {
      // ignore
    }
    setSelectedFyId('');
    setFyList([]);
    setToken(null);
    setAuthUser(null);
    setAuthError('');
    setAuthLoading(false);
  }, []);

  const activeFy = fyList.find((f) => f.is_active) || fyList[0] || null;
  const selectedFy = fyList.find((f) => f.id === selectedFyId) || activeFy;
  const isFyReadOnly = Boolean(
    selectedFy && (!selectedFy.is_active || (selectedFy.is_closed && !selectedFy.soft_unlocked))
  );
  const fyConfigured = authUser ? authUser.fy_configured !== false : true;

  return (
    <AuthContext.Provider
      value={{
        token,
        authUser,
        authLoading,
        authError,
        isAuthenticated: Boolean(token),
        fyList,
        activeFy,
        selectedFy,
        isFyReadOnly,
        fyConfigured,
        setSessionToken,
        logoutSession,
        refreshSession,
        refreshFinancialYears,
        selectFinancialYear,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
