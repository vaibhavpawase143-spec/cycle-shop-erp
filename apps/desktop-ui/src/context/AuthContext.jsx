import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import apiClient from '../api/client';
import { clearStoredToken, getStoredToken, setStoredToken } from '../utils/authStorage';

const AuthContext = createContext({
  token: null,
  authUser: null,
  authLoading: false,
  authError: '',
  isAuthenticated: false,
  setSessionToken: () => {},
  logoutSession: () => {},
  refreshSession: async () => null,
});

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [authUser, setAuthUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(getStoredToken()));
  const [authError, setAuthError] = useState('');
  const hasUserRef = useRef(false);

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
    }
    setAuthError('');
    setAuthLoading(false);
  }, []);

  const logoutSession = useCallback(() => {
    hasUserRef.current = false;
    clearStoredToken();
    setToken(null);
    setAuthUser(null);
    setAuthError('');
    setAuthLoading(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        token,
        authUser,
        authLoading,
        authError,
        isAuthenticated: Boolean(token),
        setSessionToken,
        logoutSession,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
