import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Bike,
  BookOpen,
  Boxes,
  Building2,
  Calendar,
  CheckCheck,
  Clock,
  FileSpreadsheet,
  HelpCircle,
  KeyRound,
  Layers,
  LayoutDashboard,
  Languages,
  LogOut,
  Menu,
  Moon,
  PanelLeft,
  PlusCircle,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  Sun,
  Trash2,
  Truck,
  User,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import apiClient, { bumpApiScopeEpoch, getApiScopeEpoch, isRequestCanceled } from '../api/client';
import { clearSettingsCache, useSettings } from '../context/SettingsContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useNotifications } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';
import { getStoredToken } from '../utils/authStorage';
import { emitScopeChanged } from '../utils/dataSync';
import { formatINR } from '../utils/formatters';
import { flushPendingBackups, runSilentAutoBackup } from '../utils/backupUploadQueue';
import TechVisionBrand from './TechVisionBrand';
import FyOnboardingModal from './FyOnboardingModal';
import FyClosingModal from './FyClosingModal';
import MobileDevicesModal from './MobileDevicesModal';

const NAV_GROUPS = [
  {
    key: 'daily',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/sales/new', label: 'POS Billing (F2)', icon: PlusCircle },
      {
        to: '/sales',
        label: 'Sales & Invoices',
        icon: Receipt,
        matchPaths: ['/sales', '/sales/quotations', '/sales/templates'],
      },
    ],
  },
  {
    key: 'inventory',
    items: [
      { to: '/masters', label: 'Masters', icon: Layers },
      { to: '/suppliers', label: 'Suppliers', icon: Truck },
      { to: '/purchases', label: 'Purchases (F4)', icon: ShoppingBag },
      { to: '/stock', label: 'Stock & Frame No.', icon: Boxes },
      { to: '/spare-parts', label: 'Spare Parts', icon: Layers },
    ],
  },
  {
    key: 'finance',
    items: [
      { to: '/customers', label: 'Customers', icon: UserCheck },
      { to: '/ledger', label: 'Ledger & Payments', icon: BookOpen },
      { to: '/gst', label: 'GST & Accounting', icon: FileSpreadsheet },
      { to: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
    ],
  },
  {
    key: 'admin',
    items: [
      {
        to: '/firms',
        label: 'Firm Management',
        icon: Building2,
        matchPaths: ['/firms', '/settings/firms'],
      },
      { to: '/staff', label: 'Staff & Roles', icon: Users },
      { to: '/sync', label: 'Offline Sync', icon: RefreshCw },
      { to: '/license', label: 'License & Plan', icon: KeyRound },
      { to: '/security', label: 'Backup & Security', icon: ShieldCheck, ownerOnly: true },
      { to: '/help', label: 'Help & Video Guide', icon: HelpCircle },
      { to: '/profile', label: 'My Profile', icon: User },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const INITIAL_SHELL_CACHE = {
  token: null,
  profile: null,
  myUserProfile: null,
  selectedShopId: '',
  activeFirmId: '',
  pendingSyncCount: 0,
  lastSyncedAt: null,
  autoBackupOnClose: true,
  licenseInfo: null,
  sidebarScrollTop: 0,
};
let shellCache = { ...INITIAL_SHELL_CACHE };

export default function AppShell({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const mainScrollRef = useRef(null);
  const sidebarScrollRef = useRef(null);
  const bellRef = useRef(null);
  const currentToken = getStoredToken();
  const {
    authUser,
    fyList,
    selectedFy,
    activeFy,
    isFyReadOnly,
    setSessionToken,
    logoutSession,
    refreshSession,
    selectFinancialYear,
  } = useAuth();
  const [fyClosingOpen, setFyClosingOpen] = useState(false);
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);
  const [mobileDeviceCounts, setMobileDeviceCounts] = useState({ total: 0, pending: 0 });
  const [mobilePlanEnabled, setMobilePlanEnabled] = useState(false);
  const [billAlertsEnabled, setBillAlertsEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem('cyclepro_mobile_bill_alerts_enabled');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [mobileBillAlerts, setMobileBillAlerts] = useState([]);
  const lastBillPollRef = useRef(new Date().toISOString());

  function handleToggleBillAlerts(nextVal) {
    setBillAlertsEnabled(Boolean(nextVal));
    try {
      localStorage.setItem('cyclepro_mobile_bill_alerts_enabled', String(Boolean(nextVal)));
    } catch {
      // ignore
    }
    if (!nextVal) {
      setMobileBillAlerts([]);
    }
  }
  const hasWarmCache = Boolean(currentToken && shellCache.token === currentToken && shellCache.profile);
  const initialProfile = hasWarmCache ? shellCache.profile : authUser || null;
  const { shopProfile, shopSettings, refreshSettings } = useSettings();
  const { language, locale, toggleLanguage } = useLanguage();
  const { mode, toggleMode } = useTheme();
  const {
    bellAlerts,
    readIds,
    unreadCount,
    refreshBellAlerts,
    markAlertRead,
    markAllAlertsRead,
    deleteAlert,
    clearAllAlerts,
  } = useNotifications();
  const [bellOpen, setBellOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('cyclepro_sidebar_collapsed');
      if (saved === 'true' || saved === 'false') return saved === 'true';
    } catch (_e) {
      // ignore
    }
    return typeof window !== 'undefined' ? window.innerWidth < 1280 : false;
  });

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 768) {
        setMobileNavOpen(false);
      }
      try {
        const saved = localStorage.getItem('cyclepro_sidebar_collapsed');
        if (saved === 'true' || saved === 'false') return;
      } catch (_e) {
        // ignore
      }
      setSidebarCollapsed(window.innerWidth < 1280);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const onEsc = (e) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [mobileNavOpen]);

  function toggleSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cyclepro_sidebar_collapsed', String(next));
      } catch (_e) {
        // ignore
      }
      return next;
    });
  }
  const [profile, setProfile] = useState(() => initialProfile);
  const [myUserProfile, setMyUserProfile] = useState(() => (hasWarmCache ? shellCache.myUserProfile : null));
  const [selectedShopId, setSelectedShopId] = useState(() =>
    hasWarmCache ? shellCache.selectedShopId : initialProfile?.active_shop?.id || ''
  );
  const [activeFirmId, setActiveFirmId] = useState(() =>
    hasWarmCache ? shellCache.activeFirmId : initialProfile?.active_firm_id || initialProfile?.firms?.[0]?.id || ''
  );
  const [scopeEpoch, setScopeEpoch] = useState(() => getApiScopeEpoch());
  const [switchingShop, setSwitchingShop] = useState(false);
  const [switchingFirm, setSwitchingFirm] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(() => (hasWarmCache ? shellCache.pendingSyncCount : 0));
  const [lastSyncedAt, setLastSyncedAt] = useState(() => (hasWarmCache ? shellCache.lastSyncedAt : null));
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [syncingNow, setSyncingNow] = useState(false);
  const [autoBackupOnClose, setAutoBackupOnClose] = useState(() => (hasWarmCache ? shellCache.autoBackupOnClose : true));
  const [safeExiting, setSafeExiting] = useState(false);
  const [licenseInfo, setLicenseInfo] = useState(() => (hasWarmCache ? shellCache.licenseInfo : null));
  const [loading, setLoading] = useState(() => !initialProfile);
  const [error, setError] = useState('');

  useEffect(() => {
    if (profile?.user?.role !== 'OWNER') {
      setMobilePlanEnabled(false);
      return undefined;
    }
    let active = true;
    apiClient
      .get('/plans/current')
      .then((res) => {
        if (!active) return;
        const plan = res?.data?.plan;
        const expired = plan?.expires_at && new Date(plan.expires_at).getTime() <= Date.now();
        setMobilePlanEnabled(Boolean(!expired && plan?.mobile_app_enabled !== false));
      })
      .catch(() => {
        if (active) setMobilePlanEnabled(false);
      });
    return () => {
      active = false;
    };
  }, [profile?.user?.role, selectedShopId]);

  useEffect(() => {
    if (profile?.user?.role !== 'OWNER' || !mobilePlanEnabled) return undefined;
    let active = true;
    const fetchCounts = async () => {
      try {
        const res = await apiClient.get('/mobile/devices');
        if (!active) return;
        const list = (res?.data?.devices || []).filter(
          (d) => !String(d.device_name || '').toLowerCase().startsWith('desktop')
        );
        setMobileDeviceCounts({
          total: list.length,
          pending: list.filter((d) => d.approval_status === 'PENDING').length,
        });
      } catch {
        // ignore
      }
    };
    fetchCounts();
    const t = setInterval(fetchCounts, 15000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [profile?.user?.role, mobilePlanEnabled]);

  useEffect(() => {
    if (profile?.user?.role !== 'OWNER' || !billAlertsEnabled || !mobilePlanEnabled) return undefined;
    let active = true;
    const pollMobileBills = async () => {
      try {
        const res = await apiClient.get('/mobile/recent-bills', {
          params: { since: lastBillPollRef.current },
        });
        if (!active) return;
        const incoming = res?.data?.bills || [];
        if (res?.data?.server_time) {
          lastBillPollRef.current = res.data.server_time;
        }
        if (incoming.length > 0) {
          setMobileBillAlerts((prev) => {
            const seen = new Set(prev.map((b) => b.id));
            const fresh = incoming.filter((b) => !seen.has(b.id));
            return fresh.length > 0 ? [...prev, ...fresh] : prev;
          });
        }
      } catch {
        // ignore transient poll errors
      }
    };
    const t = setInterval(pollMobileBills, 5000);
    return () => {
      active = false;
      clearInterval(t);
    };
  }, [profile?.user?.role, billAlertsEnabled, mobilePlanEnabled]);

  async function refreshUserProfile() {
    try {
      const res = await apiClient.get('/profile');
      const next = res.data?.profile || null;
      setMyUserProfile(next);
      shellCache.myUserProfile = next;
    } catch {
      // ignore
    }
  }

  async function refreshLicenseStatus() {
    try {
      const res = await apiClient.get('/licenses/current');
      setLicenseInfo(res.data);
      shellCache.licenseInfo = res.data;
    } catch {
      // ignore
    }
  }

  async function refreshSyncStatus() {
    try {
      const res = await apiClient.get('/sync/status');
      const cnt = res.data.pending_count || 0;
      const ts = res.data.last_synced_at || null;
      setPendingSyncCount(cnt);
      setLastSyncedAt(ts);
      shellCache.pendingSyncCount = cnt;
      shellCache.lastSyncedAt = ts;
      return cnt;
    } catch {
      return 0;
    }
  }

  async function loadProfile(expectedEpoch = getApiScopeEpoch()) {
    try {
      const { data } = await apiClient.get('/auth/me');
      if (expectedEpoch !== getApiScopeEpoch()) return;
      const nextShopId = data.active_shop?.id || '';
      const nextFirmId = data.active_firm_id || data.firms?.[0]?.id || '';
      setProfile(data);
      setSelectedShopId(nextShopId);
      setActiveFirmId(nextFirmId);
      try {
        if (nextFirmId) localStorage.setItem('cyclepro_active_firm_id', nextFirmId);
        else localStorage.removeItem('cyclepro_active_firm_id');
      } catch { /* ignore */ }
      shellCache.token = getStoredToken();
      shellCache.profile = data;
      shellCache.selectedShopId = nextShopId;
      shellCache.activeFirmId = nextFirmId;
      setError('');
      // Secondary background refreshes must never block or log out the session
      refreshSyncStatus();
      refreshLicenseStatus();
      refreshBellAlerts();
      if (data.user?.role === 'OWNER') {
        apiClient
          .get('/security/status')
          .then((res) => {
            const val = res.data.auto_backup_on_close ?? true;
            setAutoBackupOnClose(val);
            shellCache.autoBackupOnClose = val;
          })
          .catch(() => {});
      }
    } catch (err) {
      if (profile || authUser || shellCache.profile) {
        setError('');
        return;
      }
      setError(err.friendlyMessage || err.response?.data?.error || locale.common.failedLoadWorkspace);
    } finally {
      setLoading(false);
    }
  }

  useLayoutEffect(() => {
    if (sidebarScrollRef.current && shellCache.sidebarScrollTop > 0) {
      sidebarScrollRef.current.scrollTop = shellCache.sidebarScrollTop;
    }
  }, [loading]);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0 });
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    loadProfile();
    if (!shopProfile) {
      refreshSettings();
    }
  }, []);

  useEffect(() => {
    const uxShortcuts = shopSettings?.ux_preferences?.shortcuts || {};
    const newBillKey = uxShortcuts.new_bill || 'F2';
    const savePrintKey = uxShortcuts.save_print || 'F4';
    const estimateKey = uxShortcuts.save_estimation || 'F8';
    function onKeyDown(e) {
      const isPos = location.pathname === '/sales/new';
      const isTypingTarget =
        e.target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable);
      if (isTypingTarget && !isPos && [savePrintKey, estimateKey].includes(e.key)) {
        return;
      }
      if (e.key === newBillKey) {
        e.preventDefault();
        if (isPos) window.dispatchEvent(new Event('cyclepro:pos-new-bill'));
        else navigate('/sales/new');
      } else if (e.key === savePrintKey) {
        e.preventDefault();
        if (isPos) window.dispatchEvent(new Event('cyclepro:pos-save-print'));
        else navigate(`/sales/new?shortcut=save-print`);
      } else if (e.key === estimateKey) {
        e.preventDefault();
        if (isPos) window.dispatchEvent(new Event('cyclepro:pos-save-estimation'));
        else navigate(`/sales/new?shortcut=save-estimation`);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
        e.preventDefault();
        navigate('/settings');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('cyclepro:license-updated', refreshLicenseStatus);
    window.addEventListener('cyclepro:profile-updated', refreshUserProfile);
    window.addEventListener('cyclepro:data-updated', refreshBellAlerts);
    refreshUserProfile();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('cyclepro:license-updated', refreshLicenseStatus);
      window.removeEventListener('cyclepro:profile-updated', refreshUserProfile);
      window.removeEventListener('cyclepro:data-updated', refreshBellAlerts);
    };
  }, [navigate, location.pathname, shopSettings]);

  useEffect(() => {
    if (!bellOpen) return undefined;
    function onDocClick(e) {
      if (bellRef.current && !bellRef.current.contains(e.target)) {
        setBellOpen(false);
      }
    }
    function onEsc(e) {
      if (e.key === 'Escape') setBellOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onEsc);
    };
  }, [bellOpen]);

  async function handleHeaderSyncNow(e) {
    if (e) e.stopPropagation();
    setSyncingNow(true);
    try {
      if (profile?.user?.role === 'OWNER') {
        await flushPendingBackups({
          shopId: selectedShopId || profile?.active_shop?.id,
          backupEmail: shopSettings?.ux_preferences?.backup_email,
        }).catch(() => {});
      }
      await apiClient.post('/sync/run', { trigger_type: 'MANUAL' });
      await refreshSyncStatus();
      window.dispatchEvent(new Event('cyclepro:synced'));
    } catch {
      // ignore
    } finally {
      setSyncingNow(false);
    }
  }

  // Online/Offline + Priority Backup Flush on Reconnect + Auto-Sync every 60s
  useEffect(() => {
    async function handleOnline() {
      setIsOnline(true);
      const currentShopId = selectedShopId || profile?.active_shop?.id;
      const backupEmail = shopSettings?.ux_preferences?.backup_email;
      if (profile?.user?.role === 'OWNER' && currentShopId) {
        await flushPendingBackups({ shopId: currentShopId, backupEmail }).catch(() => {});
        runSilentAutoBackup({ shopId: currentShopId, backupEmail }).catch(() => {});
      }
      refreshSyncStatus().then((cnt) => {
        if (cnt > 0) {
          apiClient.post('/sync/run', { trigger_type: 'AUTO' }).then(refreshSyncStatus).catch(() => {});
        }
      });
    }
    function handleOffline() {
      setIsOnline(false);
    }
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const timer = setInterval(() => {
      if (navigator.onLine && pendingSyncCount > 0) {
        apiClient.post('/sync/run', { trigger_type: 'AUTO' }).then(refreshSyncStatus).catch(() => {});
      }
    }, 60000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(timer);
    };
  }, [pendingSyncCount]);

  // Exit Safety Lock + Automatic Local & Google Drive Backup on Software Close
  useEffect(() => {
    function onBeforeUnload(e) {
      if (pendingSyncCount > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    function onPageHide() {
      const token = getStoredToken();
      if (token && autoBackupOnClose && profile?.user?.role === 'OWNER') {
        fetch(`${(apiClient.defaults.baseURL || 'http://localhost:5000/api').replace(/\/api\/?$/, '')}/api/security/backup/auto-close`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ trigger: 'pagehide' }),
          keepalive: true,
        }).catch(() => {});
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [pendingSyncCount, autoBackupOnClose, profile?.user?.role]);

  async function handleSafeExitAndBackup() {
    setSafeExiting(true);
    try {
      const { data } = await apiClient.post('/security/backup/auto-close');
      alert(
        `${locale.common.safeExitBackupComplete}\n${locale.common.localBackup}: ${data.backup.file_name}\n${locale.common.cloudBackup}: ${data.backup.cloud_upload_status}`
      );
      await loadProfile();
    } catch (err) {
      alert(err.response?.data?.error || locale.common.safeExitBackupFailed);
    } finally {
      setSafeExiting(false);
    }
  }

  async function handleShopSwitch(newShopId) {
    if (!newShopId || newShopId === selectedShopId) return;
    setSwitchingShop(true);
    try {
      const { data } = await apiClient.post('/auth/switch-shop', { shop_id: newShopId });
      const nextFirmId = data.active_firm_id || '';
      try {
        if (nextFirmId) localStorage.setItem('cyclepro_active_firm_id', nextFirmId);
        else localStorage.removeItem('cyclepro_active_firm_id');
      } catch { /* ignore */ }
      clearSettingsCache();
      shellCache = {
        ...INITIAL_SHELL_CACHE,
        token: data.token,
        selectedShopId: newShopId,
        activeFirmId: nextFirmId,
        sidebarScrollTop: shellCache.sidebarScrollTop,
      };
      const nextEpoch = bumpApiScopeEpoch();
      setSessionToken(data.token);
      setSelectedShopId(newShopId);
      setActiveFirmId(nextFirmId);
      setScopeEpoch(nextEpoch);
      setPendingSyncCount(0);
      setLastSyncedAt(null);
      setLicenseInfo(null);
      await loadProfile(nextEpoch);
      if (nextEpoch !== getApiScopeEpoch()) return;
      await refreshSettings();
      await refreshSession(data.token, { background: true });
      emitScopeChanged({ shopId: newShopId, firmId: nextFirmId, scopeEpoch: nextEpoch, reason: 'shop-switch' });
    } catch (err) {
      if (!isRequestCanceled(err)) {
        alert(err.friendlyMessage || err.response?.data?.error || locale.common.failedSwitchShop);
      }
    } finally {
      setSwitchingShop(false);
    }
  }

  async function handleFirmSwitch(newFirmId) {
    if (!newFirmId || newFirmId === activeFirmId) return;
    setSwitchingFirm(true);
    try {
      const { data } = await apiClient.post('/firms/switch', { firm_id: newFirmId });
      const nextFirmId = data.active_firm_id || newFirmId;
      try {
        localStorage.setItem('cyclepro_active_firm_id', nextFirmId);
      } catch { /* ignore */ }
      clearSettingsCache();
      shellCache = {
        ...INITIAL_SHELL_CACHE,
        token: data.token,
        selectedShopId,
        activeFirmId: nextFirmId,
        sidebarScrollTop: shellCache.sidebarScrollTop,
      };
      const nextEpoch = bumpApiScopeEpoch();
      setSessionToken(data.token);
      setActiveFirmId(nextFirmId);
      setScopeEpoch(nextEpoch);
      setPendingSyncCount(0);
      setLastSyncedAt(null);
      setLicenseInfo(null);
      await loadProfile(nextEpoch);
      if (nextEpoch !== getApiScopeEpoch()) return;
      await refreshSettings();
      await refreshSession(data.token, { background: true });
      emitScopeChanged({ shopId: selectedShopId, firmId: nextFirmId, scopeEpoch: nextEpoch, reason: 'firm-switch' });
    } catch (err) {
      if (!isRequestCanceled(err)) {
        alert(err.friendlyMessage || err.response?.data?.error || locale.common.failedSwitchFirm);
      }
    } finally {
      setSwitchingFirm(false);
    }
  }

  function handleLogout() {
    shellCache = { ...INITIAL_SHELL_CACHE };
    try {
      localStorage.removeItem('cyclepro_active_firm_id');
    } catch { /* ignore */ }
    logoutSession();
    navigate('/login', { replace: true });
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-600">
        {locale.common.loadingWorkspace}
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="bg-white border border-red-200 rounded-xl p-6 max-w-md w-full text-center space-y-3">
          <p className="text-sm text-red-700">{error}</p>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            {locale.common.backToLogin}
          </button>
        </div>
      </div>
    );
  }

  const activeShop =
    profile?.shops?.find((s) => s.id === selectedShopId) || profile?.active_shop;
  const activeFirm =
    profile?.firms?.find((f) => f.id === activeFirmId) || profile?.firms?.[0];
  const trialDays = profile?.license?.trial_days_remaining ?? 0;

  return (
    <div className="app-shell-root h-screen overflow-hidden overflow-x-hidden bg-slate-50 flex flex-col">
      {/* Top Header — Single Compact Horizontal Row */}
      <header className="sticky top-0 shrink-0 z-30 w-full bg-white border-b border-slate-200 px-2.5 py-1.5 flex flex-nowrap items-center justify-between gap-2">
        <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1.5 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label={locale.common.toggleNavigation}
              className="md:hidden inline-flex items-center justify-center rounded-lg border border-slate-300 p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <Link
              to="/dashboard"
              title={locale.nav?.items?.['/dashboard'] || 'Dashboard'}
              className="w-8 h-8 rounded-lg bg-[#0F3D91] text-white flex items-center justify-center shrink-0 hover:bg-[#0c3176] transition"
            >
              <Bike className="w-4 h-4" />
            </Link>
            <div className="min-w-0 leading-tight">
              <h1 className="text-xs sm:text-sm font-bold text-slate-900 truncate max-w-[95px] xl:max-w-[125px]">
                {activeShop?.name || 'CyclePro India'}
              </h1>
              {activeShop?.shop_code && (
                <p className="text-[10px] text-slate-500 font-mono whitespace-nowrap truncate max-w-[95px] xl:max-w-[125px]">
                  {activeShop.shop_code}
                </p>
              )}
            </div>
          </div>

          {/* Shop Switcher */}
          <div className="hidden lg:flex items-center gap-1 shrink-0">
            <Store className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              aria-label={locale.common.shopSwitcher}
              disabled={switchingShop}
              value={selectedShopId}
              onChange={(e) => handleShopSwitch(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-800 focus:border-[#0F3D91] focus:outline-none disabled:opacity-60 max-w-[95px] xl:max-w-[115px]"
            >
              {(profile?.shops || []).map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name} ({shop.shop_code})
                </option>
              ))}
            </select>
          </div>

          {/* Active Firm Switcher */}
          <div className="hidden md:flex items-center gap-1 shrink-0">
            <Building2 className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />
            <select
              aria-label={locale.common.firmSwitcher}
              disabled={switchingFirm}
              value={activeFirmId}
              onChange={(e) => handleFirmSwitch(e.target.value)}
              className="rounded-lg border border-blue-200 bg-blue-50/60 px-1.5 py-1 text-[11px] font-semibold text-[#0F3D91] focus:border-[#0F3D91] focus:outline-none disabled:opacity-60 max-w-[95px] xl:max-w-[115px]"
            >
              {(profile?.firms || []).map((firm) => (
                <option key={firm.id} value={firm.id}>
                  {firm.legal_name} ({firm.gst_registration_type})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 min-w-0 flex flex-nowrap items-center justify-end gap-1 overflow-x-auto">

          {/* Live Sync + Exit Safety Pill */}
          <div
            title={
              (lastSyncedAt
                ? `${locale.common.pending}: ${pendingSyncCount} • ${new Date(lastSyncedAt).toLocaleTimeString()}`
                : `${locale.common.pending}: ${pendingSyncCount}`) +
              ` • ${pendingSyncCount > 0 ? locale.common.safetyLock : locale.common.safeToExit}`
            }
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              pendingSyncCount > 0
                ? 'border-blue-200 bg-blue-50/70'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <Link to="/sync" className="inline-flex items-center gap-1 text-slate-700 hover:text-[#0F3D91]">
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-red-600" />
              )}
              <span className="hidden 2xl:inline">
                {isOnline ? locale.dashboard.online : locale.dashboard.offline}
              </span>
              <span className="rounded-full bg-[#0F3D91]/10 px-1.5 text-[#0F3D91]">
                {pendingSyncCount}
              </span>
            </Link>
            <button
              type="button"
              disabled={syncingNow}
              onClick={handleHeaderSyncNow}
              className="rounded-full bg-[#0F3D91] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
            >
              {syncingNow ? locale.common.syncing : locale.common.syncNow}
            </button>
          </div>

          {fyList.length > 0 && (
            <div className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 shrink-0">
              <Calendar className="w-3 h-3 text-[#0F3D91] shrink-0" />
              <select
                aria-label="Select Financial Year"
                value={selectedFy?.id || ''}
                onChange={(e) => {
                  selectFinancialYear(e.target.value);
                  emitDataUpdated('fy');
                }}
                className="bg-transparent text-[11px] font-bold text-slate-800 focus:outline-none cursor-pointer"
              >
                {fyList.map((fy) => (
                  <option key={fy.id} value={fy.id}>
                    FY {fy.fy_code}
                    {fy.is_closed ? ' (Closed)' : fy.is_active ? ' ★' : ''}
                  </option>
                ))}
              </select>
              {profile?.user?.role === 'OWNER' && (
                <button
                  type="button"
                  onClick={() => setFyClosingOpen(true)}
                  title="Close Financial Year / Audit Pack / Soft-Unlock"
                  className="ml-0.5 rounded bg-white border border-slate-300 px-1.5 py-0.5 text-[10px] font-bold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
                >
                  {selectedFy?.is_closed ? 'Unlock' : 'Close FY'}
                </button>
              )}
            </div>
          )}

          {profile?.user?.role === 'OWNER' && (
            <button
              type="button"
              disabled={safeExiting}
              onClick={handleSafeExitAndBackup}
              title={locale.common.safeExitBackup}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="inline">{safeExiting ? '...' : 'Backup'}</span>
            </button>
          )}

          <Link
            to="/license"
            title={
              licenseInfo?.is_read_only
                ? locale.common.readOnlyModeExpired
                : `${licenseInfo?.license?.plan_type || locale.common.activePlan}: ${licenseInfo?.days_remaining ?? trialDays} ${locale.common.daysLeft}`
            }
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              licenseInfo?.is_read_only
                ? 'bg-red-50 border-red-300 text-red-700'
                : licenseInfo?.renewal_alert_level === 'WARNING_3D'
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            {licenseInfo?.is_read_only ? (
              <span>Expired</span>
            ) : (
              <>
                <span>
                  {licenseInfo?.license?.plan_type === 'TRIAL_7D'
                    ? `${locale.common.trialLabel}: ${licenseInfo?.days_remaining ?? trialDays}d`
                    : `${licenseInfo?.days_remaining ?? trialDays}d`}
                </span>
              </>
            )}
          </Link>

          <button
            type="button"
            onClick={toggleMode}
            aria-label={locale.theme.toggle}
            title={mode === 'dark' ? locale.theme.switchLight : locale.theme.switchDark}
            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            {mode === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="hidden xl:inline">{locale.settings.light}</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span className="hidden xl:inline">{locale.settings.dark}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleLanguage}
            aria-label="English / मराठी"
            title="English | मराठी"
            aria-pressed={language === 'mr'}
            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Languages className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />
            <span className="2xl:hidden">{language === 'mr' ? 'मराठी' : 'EN | म'}</span>
            <span className="hidden 2xl:inline">English | मराठी</span>
          </button>

          <Link
            to="/help"
            title={language === 'mr' ? 'मदत आणि व्हिडिओ गाईड' : 'Help & Video Guide'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden 2xl:inline">{language === 'mr' ? 'मदत' : 'Help'}</span>
          </Link>

          {/* Notification Bell */}
          <div ref={bellRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                const next = !bellOpen;
                setBellOpen(next);
                if (next) {
                  refreshBellAlerts();
                }
              }}
              aria-label={language === 'mr' ? 'नोटिफिकेशन्स' : 'Notifications'}
              title={language === 'mr' ? 'नोटिफिकेशन्स' : 'Notifications'}
              className="relative inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Bell className="w-4 h-4 text-[#0F3D91]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {bellOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[92vw] rounded-xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                  <span className="text-xs font-bold text-slate-900">
                    {language === 'mr' ? 'दुकान अलर्ट्स व नोटिफिकेशन्स' : 'Shop Alerts & Notifications'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBellOpen(false)}
                    aria-label={language === 'mr' ? 'बंद करा' : 'Close'}
                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {bellAlerts.length > 0 && (
                  <div className="px-3.5 py-1.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={markAllAlertsRead}
                      disabled={unreadCount === 0}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F3D91] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      {language === 'mr' ? 'सर्व वाचले' : 'Mark All Read'}
                    </button>
                    <button
                      type="button"
                      onClick={clearAllAlerts}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {language === 'mr' ? 'सर्व हटवा' : 'Clear All'}
                    </button>
                  </div>
                )}

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                  {bellAlerts.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-slate-500">
                      {language === 'mr' ? 'सध्या कोणतेही नवीन अलर्ट नाहीत.' : 'No active shop alerts right now.'}
                    </div>
                  ) : (
                    bellAlerts.map((item) => {
                      const isRead = readIds?.has(String(item.id));
                      return (
                        <div
                          key={item.id}
                          className={`flex items-start gap-2 px-3.5 py-2.5 transition ${
                            isRead
                              ? 'opacity-65 bg-slate-50/40 hover:bg-slate-100/70'
                              : 'bg-blue-50/35 border-l-2 border-l-[#0F3D91] hover:bg-blue-50/70'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              markAlertRead(item.id);
                              setBellOpen(false);
                              if (item.route) navigate(item.route);
                            }}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                  item.severity === 'error'
                                    ? 'bg-rose-100 text-rose-700'
                                    : item.severity === 'warning'
                                    ? 'bg-amber-100 text-amber-800'
                                    : item.severity === 'success'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-blue-100 text-[#0F3D91]'
                                }`}
                              >
                                {item.category}
                              </span>
                              {!isRead && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full bg-[#0F3D91]"
                                  title={language === 'mr' ? 'न वाचलेले' : 'Unread'}
                                />
                              )}
                            </div>
                            <p className="text-xs font-bold text-slate-900 mt-1">{item.title}</p>
                            {item.message && (
                              <p className="text-[11px] text-slate-600 mt-0.5">{item.message}</p>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteAlert(item.id);
                            }}
                            aria-label={language === 'mr' ? 'नोटिफिकेशन हटवा' : 'Delete notification'}
                            title={language === 'mr' ? 'हटवा' : 'Delete'}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0 mt-0.5"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <Link
            to="/profile"
            title={language === 'mr' ? 'माझी प्रोफाइल' : 'My Profile'}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white pl-1 pr-2 py-0.5 text-xs hover:bg-slate-50 shrink-0"
          >
            {myUserProfile?.profile_photo_url ? (
              <img
                src={`${(apiClient.defaults.baseURL || 'http://localhost:5000/api').replace(/\/api\/?$/, '')}${myUserProfile.profile_photo_url}`}
                alt={myUserProfile.name || 'Profile'}
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
                className="w-6 h-6 rounded-full object-cover"
              />
            ) : (
              <span className="w-6 h-6 rounded-full bg-[#0F3D91] text-white text-[10px] font-bold flex items-center justify-center">
                {(myUserProfile?.name || profile?.user?.full_name || 'U').slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="font-semibold text-slate-800 max-w-[85px] truncate hidden sm:inline">
              {profile?.user?.role === 'OWNER'
                ? (activeShop?.owner_name || profile?.user?.full_name || myUserProfile?.name || 'Owner')
                : (myUserProfile?.name || profile?.user?.full_name || 'User')}
            </span>
            <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F3D91]">
              {profile?.user?.role === 'OWNER' ? 'Owner' : 'Staff'}
            </span>
          </Link>

          {profile?.user?.role === 'OWNER' && (
            <button
              type="button"
              onClick={() => setDevicesModalOpen(true)}
              title={language === 'mr' ? 'मोबाईल डिव्हाइसेस व स्टाफ रिपोर्ट' : 'Mobile App Devices & Staff Reports'}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />
              <span className="hidden lg:inline">Devices</span>
              {(mobileDeviceCounts.pending > 0 || mobileDeviceCounts.total > 0) && (
                <span
                  className={`rounded-full px-1.5 py-0 text-[10px] font-bold ${
                    mobileDeviceCounts.pending > 0
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-blue-50 text-[#0F3D91]'
                  }`}
                >
                  {mobileDeviceCounts.pending > 0 ? mobileDeviceCounts.pending : mobileDeviceCounts.total}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title={locale.common.logout}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">{locale.common.logout}</span>
          </button>
        </div>
      </header>

      {/* Stacked Live Mobile Bill Notifications (stay until user clicks X) */}
      {profile?.user?.role === 'OWNER' && billAlertsEnabled && mobileBillAlerts.length > 0 && (
        <div className="shrink-0 bg-blue-50/95 border-b border-blue-200 px-3 py-1.5 space-y-1 z-30">
          {mobileBillAlerts.map((b) => (
            <div
              key={b.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-white px-3 py-1 text-xs shadow-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />
                <span className="font-bold text-slate-900 truncate">{b.staff_name || 'Staff'}</span>
                <span className="text-slate-400">•</span>
                <span className="text-slate-700 font-medium truncate max-w-[260px]">
                  {b.item_summary || 'Cycle Sale'}
                </span>
                <span className="text-slate-400">•</span>
                <span className="font-bold text-emerald-700">
                  {formatINR(b.grand_total || 0)}
                </span>
                {b.invoice_no && (
                  <span className="font-mono text-[10px] text-slate-500">({b.invoice_no})</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('/sales', { state: { previewInvoiceId: b.id } })}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  View
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/sales', { state: { previewInvoiceId: b.id } })}
                  className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                >
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/sales/edit/${b.id}`)}
                  className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  title="Dismiss"
                  onClick={() => setMobileBillAlerts((prev) => prev.filter((item) => item.id !== b.id))}
                  className="rounded p-0.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Free Trial Demo Company Mode Banner */}
      {!licenseInfo?.is_read_only && licenseInfo?.account_type === 'TRIAL_DEMO' && (
        <div className="shrink-0 bg-indigo-600 text-white px-4 py-1 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>
            {locale.common.trialDemo} ({licenseInfo?.days_remaining ?? trialDays} {locale.common.daysLeft}). {locale.common.trialExplore}
          </span>
          <Link
            to="/register?mode=upgrade"
            className="rounded bg-white text-indigo-700 px-3 py-1 font-bold hover:bg-indigo-50"
          >
            {locale.common.registerShop}
          </Link>
        </div>
      )}

      {/* Previous / Closed Financial Year Read-Only Banner */}
      {isFyReadOnly && selectedFy && (
        <div className="shrink-0 bg-amber-600 text-white px-6 py-1.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>
            Viewing Previous Year (FY {selectedFy.fy_code}) — Read-Only Mode. Creating or editing bills, purchases, and payments is locked.
          </span>
          <div className="flex items-center gap-2">
            {profile?.user?.role === 'OWNER' && selectedFy.is_closed && (
              <button
                type="button"
                onClick={() => setFyClosingOpen(true)}
                className="rounded bg-amber-900/40 border border-white/40 px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-amber-900/60 cursor-pointer"
              >
                Owner Soft-Unlock
              </button>
            )}
            {activeFy && activeFy.id !== selectedFy.id && (
              <button
                type="button"
                onClick={() => {
                  selectFinancialYear(activeFy.id);
                  emitDataUpdated('fy');
                }}
                className="rounded bg-white text-amber-800 px-3 py-0.5 font-bold hover:bg-amber-50 cursor-pointer"
              >
                Switch to Active FY {activeFy.fy_code}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Red Read-Only Mode Banner when License Expired */}
      {licenseInfo?.is_read_only && (
        <div className="shrink-0 bg-red-600 text-white px-6 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>
            {locale.common.readOnlyBanner}
          </span>
          <Link
            to="/license"
            className="rounded bg-white text-red-700 px-3 py-1 font-bold hover:bg-red-50"
          >
            {locale.common.activateLicense}
          </Link>
        </div>
      )}

      {/* Body with Left Sidebar */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {mobileNavOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-40 bg-slate-900/40 md:hidden"
          />
        )}
        <aside
          ref={sidebarScrollRef}
          onScroll={(e) => {
            shellCache.sidebarScrollTop = e.currentTarget.scrollTop;
          }}
          aria-label={locale.common.menu || 'Navigation Menu'}
          className={`${
            mobileNavOpen ? 'flex fixed inset-y-0 left-0 z-50 shadow-2xl w-64 max-w-[85vw]' : 'hidden'
          } md:flex md:static md:z-auto md:max-w-none md:shadow-none h-full ${
            sidebarCollapsed ? 'md:w-16' : 'md:w-60'
          } shrink-0 bg-white border-r border-slate-200 p-3 flex-col gap-3 overflow-y-auto overscroll-contain transition-all duration-200`}
        >
          {(() => {
            const isRail = sidebarCollapsed && !mobileNavOpen;
            return (
              <>
          {sidebarCollapsed && (
            <div className="hidden md:flex justify-center pb-1">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label={locale.common.expandSidebar}
                title={locale.common.expandSidebar}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer transition"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            </div>
          )}

          {mobileNavOpen && (
            <div className="flex items-center justify-between px-2 pb-2 md:hidden border-b border-slate-200 shrink-0">
              <span className="text-sm font-bold text-slate-800">{locale.common.menu || 'Menu'}</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {NAV_GROUPS.map((group, groupIdx) => {
            const PROTECTED_SIDEBAR_ROUTES = new Set(['/dashboard', '/settings', '/staff']);
            const hiddenSidebarSet = new Set(
              Array.isArray(shopSettings?.ux_preferences?.hidden_sidebar_items)
                ? shopSettings.ux_preferences.hidden_sidebar_items
                : []
            );
            const visibleItems = group.items.filter((item) => {
              if (item.ownerOnly && profile?.user?.role !== 'OWNER') return false;
              if (
                profile?.user?.role === 'OWNER' &&
                !PROTECTED_SIDEBAR_ROUTES.has(item.to) &&
                hiddenSidebarSet.has(item.to)
              ) {
                return false;
              }
              return true;
            });
            if (visibleItems.length === 0) return null;
            const groupLabel = locale.nav.groups[group.key];
            const isGroupCollapsed = Boolean(collapsedGroups[group.key]);
            return (
              <div key={group.key} className="space-y-1">
                {!isRail && (
                  <div className="flex items-center justify-between px-3 pb-1">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                      }
                      className="text-[10px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-800 cursor-pointer flex items-center gap-1"
                    >
                      <span>{groupLabel}</span>
                      <span className="text-[9px]">{isGroupCollapsed ? '+' : '−'}</span>
                    </button>
                    {groupIdx === 0 && (
                      <button
                        type="button"
                        onClick={toggleSidebar}
                        aria-label={locale.common.collapseSidebar}
                        title={locale.common.collapseSidebar}
                        className="hidden md:inline-flex p-1 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer transition"
                      >
                        <PanelLeft className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
                {(!isGroupCollapsed || isRail) && visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = item.matchPaths
                    ? item.matchPaths.includes(location.pathname)
                    : location.pathname === item.to;
                  const label = locale.nav.items[item.to] || item.label;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      title={label}
                      onClick={() => setMobileNavOpen(false)}
                      className={`flex items-center ${
                        isRail ? 'justify-center px-2' : 'gap-2.5 px-3'
                      } rounded-lg py-2 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#0F3D91] text-white shadow-sm'
                          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!isRail && <span className="truncate">{label}</span>}
                    </Link>
                  );
                })}
              </div>
            );
          })}
          <div className="mt-auto border-t border-slate-200 px-2 pt-3 shrink-0">
            {isRail
              ? <TechVisionBrand compact className="justify-center [&>div:last-child]:hidden" />
              : <TechVisionBrand />}
          </div>
              </>
            );
          })()}
        </aside>

        <main ref={mainScrollRef} className="flex-1 min-w-0 h-full overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-6">
          <div key={`${selectedShopId || 'shop'}:${activeFirmId || 'firm'}:${scopeEpoch}`} className="max-w-7xl mx-auto">
            {typeof children === 'function'
              ? children({ profile, activeShop, activeFirm, reloadProfile: loadProfile, refreshSyncStatus })
              : children}
          </div>
        </main>
      </div>
      <FyOnboardingModal />
      <MobileDevicesModal
        isOpen={devicesModalOpen}
        onClose={() => setDevicesModalOpen(false)}
        billAlertsEnabled={billAlertsEnabled}
        onToggleBillAlerts={handleToggleBillAlerts}
        onDevicesUpdated={(list) => {
          const pending = list.filter((d) => d.approval_status === 'PENDING').length;
          setMobileDeviceCounts({ total: list.length, pending });
        }}
      />
      <FyClosingModal open={fyClosingOpen} onClose={() => setFyClosingOpen(false)} />
    </div>
  );
}
