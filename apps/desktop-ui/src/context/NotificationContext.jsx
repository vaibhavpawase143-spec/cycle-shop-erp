import { createContext, useCallback, useContext, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import apiClient from '../api/client';
import { getStoredToken } from '../utils/authStorage';

const NotificationContext = createContext({
  toasts: [],
  bellAlerts: [],
  readIds: new Set(),
  unreadCount: 0,
  pushToast: () => {},
  dismissToast: () => {},
  refreshBellAlerts: async () => {},
  sendTestNotification: () => {},
  markAlertRead: () => {},
  markAllAlertsRead: () => {},
  deleteAlert: () => {},
  clearAllAlerts: () => {},
});

function getShopStorageSuffix() {
  try {
    const token = getStoredToken();
    if (token) {
      const parts = token.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (payload?.shop_id) return String(payload.shop_id);
      }
    }
  } catch {
    // ignore decode errors
  }
  return 'default';
}

function loadIdSet(prefix) {
  try {
    const raw = localStorage.getItem(`${prefix}_${getShopStorageSuffix()}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveIdSet(prefix, setObj) {
  try {
    const arr = Array.from(setObj).slice(-200);
    localStorage.setItem(`${prefix}_${getShopStorageSuffix()}`, JSON.stringify(arr));
  } catch {
    // ignore storage errors
  }
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // ignore audio errors
  }
}

export function NotificationProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [bellAlerts, setBellAlerts] = useState([]);
  const [readIds, setReadIds] = useState(() => loadIdSet('cyclepro_notif_read'));
  const [dismissedIds, setDismissedIds] = useState(() => loadIdSet('cyclepro_notif_dismissed'));

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((input, legacyMessage) => {
    const opts =
      typeof input === 'string'
        ? { type: input, message: legacyMessage || '', title: '' }
        : input || {};
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const toast = {
      id,
      type: opts.type || 'info',
      title: opts.title || '',
      message: opts.message || '',
    };
    setToasts((prev) => [...prev.slice(-4), toast]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, opts.durationMs || 4500);
    return id;
  }, []);

  const refreshBellAlerts = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setBellAlerts([]);
      return;
    }
    const currentRead = loadIdSet('cyclepro_notif_read');
    const currentDismissed = loadIdSet('cyclepro_notif_dismissed');
    setReadIds(currentRead);
    setDismissedIds(currentDismissed);
    try {
      const { data } = await apiClient.get('/dashboard/notifications');
      const serverAlerts = Array.isArray(data?.notifications) ? data.notifications : [];
      const visibleServer = serverAlerts.filter((a) => !currentDismissed.has(String(a.id)));
      setBellAlerts((prev) => {
        const localTestAlerts = prev.filter(
          (a) => String(a.id).startsWith('local-test-') && !currentDismissed.has(String(a.id))
        );
        return [...localTestAlerts, ...visibleServer];
      });
    } catch {
      // ignore background fetch errors
    }
  }, []);

  const markAlertRead = useCallback((id) => {
    const key = String(id);
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(key);
      saveIdSet('cyclepro_notif_read', next);
      return next;
    });
  }, []);

  const markAllAlertsRead = useCallback(() => {
    setReadIds((prev) => {
      const next = new Set(prev);
      bellAlerts.forEach((a) => next.add(String(a.id)));
      saveIdSet('cyclepro_notif_read', next);
      return next;
    });
  }, [bellAlerts]);

  const deleteAlert = useCallback((id) => {
    const key = String(id);
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(key);
      saveIdSet('cyclepro_notif_dismissed', next);
      return next;
    });
    setBellAlerts((prev) => prev.filter((a) => String(a.id) !== key));
  }, []);

  const clearAllAlerts = useCallback(() => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      bellAlerts.forEach((a) => next.add(String(a.id)));
      saveIdSet('cyclepro_notif_dismissed', next);
      return next;
    });
    setBellAlerts([]);
  }, [bellAlerts]);

  const sendTestNotification = useCallback(
    (isMarathi = false) => {
      playNotificationChime();
      const testAlert = {
        id: `local-test-${Date.now()}`,
        category: 'TEST',
        severity: 'success',
        title: isMarathi
          ? 'चाचणी नोटिफिकेशन यशस्वी!'
          : 'Test Notification — Alerts Working!',
        message: isMarathi
          ? 'इन-अ‍ॅप टोस्ट आणि बेल अलर्ट्स योग्यरित्या कार्यरत आहेत.'
          : 'In-app toast and topbar notification bell are active.',
        route: '/settings?section=notifications',
        created_at: new Date().toISOString(),
      };
      setBellAlerts((prev) => [testAlert, ...prev.slice(0, 14)]);
      pushToast({
        type: 'success',
        title: testAlert.title,
        message: testAlert.message,
      });
    },
    [pushToast]
  );

  const unreadCount = bellAlerts.filter((a) => !readIds.has(String(a.id)) && !dismissedIds.has(String(a.id))).length;

  return (
    <NotificationContext.Provider
      value={{
        toasts,
        bellAlerts,
        readIds,
        unreadCount,
        pushToast,
        dismissToast,
        refreshBellAlerts,
        sendTestNotification,
        markAlertRead,
        markAllAlertsRead,
        deleteAlert,
        clearAllAlerts,
      }}
    >
      {children}

      {/* Global Toast Container above sticky navbar & modals */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[9999] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none"
        >
          {toasts.map((t) => {
            const styles =
              t.type === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : t.type === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-950'
                : t.type === 'warning'
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-blue-300 bg-blue-50 text-slate-900';

            const Icon =
              t.type === 'success'
                ? CheckCircle2
                : t.type === 'error'
                ? XCircle
                : t.type === 'warning'
                ? AlertTriangle
                : Info;

            const iconColor =
              t.type === 'success'
                ? 'text-emerald-600'
                : t.type === 'error'
                ? 'text-rose-600'
                : t.type === 'warning'
                ? 'text-amber-600'
                : 'text-[#0F3D91]';

            return (
              <div
                key={t.id}
                className={`pointer-events-auto rounded-xl border shadow-lg px-4 py-3 flex items-start gap-2.5 text-xs ${styles}`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                <div className="flex-1 min-w-0">
                  {t.title && <p className="font-bold leading-snug">{t.title}</p>}
                  {t.message && <p className="opacity-90 leading-snug mt-0.5">{t.message}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="p-0.5 rounded hover:bg-black/10 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationContext);
}
