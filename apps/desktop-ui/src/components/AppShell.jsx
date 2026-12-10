import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bike,
  BookOpen,
  Boxes,
  Building2,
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
  Store,
  Sun,
  Truck,
  User,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import apiClient from '../api/client';
import { useSettings } from '../context/SettingsContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import TechVisionBrand from './TechVisionBrand';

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

export default function AppShell({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { shopProfile, shopSettings, refreshSettings } = useSettings();
  const { language, locale, toggleLanguage } = useLanguage();
  const { mode, toggleMode } = useTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('cyclepro_sidebar_collapsed') === 'true';
    } catch (_e) {
      return false;
    }
  });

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
  const [profile, setProfile] = useState(null);
  const [myUserProfile, setMyUserProfile] = useState(null);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [activeFirmId, setActiveFirmId] = useState('');
  const [switchingShop, setSwitchingShop] = useState(false);
  const [switchingFirm, setSwitchingFirm] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [syncingNow, setSyncingNow] = useState(false);
  const [autoBackupOnClose, setAutoBackupOnClose] = useState(true);
  const [safeExiting, setSafeExiting] = useState(false);
  const [licenseInfo, setLicenseInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function refreshUserProfile() {
    try {
      const res = await apiClient.get('/profile');
      setMyUserProfile(res.data?.profile || null);
    } catch {
      // ignore
    }
  }

  async function refreshLicenseStatus() {
    try {
      const res = await apiClient.get('/licenses/current');
      setLicenseInfo(res.data);
    } catch {
      // ignore
    }
  }

  async function refreshSyncStatus() {
    try {
      const res = await apiClient.get('/sync/status');
      setPendingSyncCount(res.data.pending_count || 0);
      setLastSyncedAt(res.data.last_synced_at || null);
      return res.data.pending_count || 0;
    } catch {
      return 0;
    }
  }

  async function loadProfile() {
    try {
      const { data } = await apiClient.get('/auth/me');
      setProfile(data);
      setSelectedShopId(data.active_shop?.id || '');
      setActiveFirmId(data.active_firm_id || data.firms?.[0]?.id || '');
      setError('');
      await refreshSyncStatus();
      await refreshLicenseStatus();
      if (data.user?.role === 'OWNER') {
        apiClient
          .get('/security/status')
          .then((res) => {
            setAutoBackupOnClose(res.data.auto_backup_on_close ?? true);
          })
          .catch(() => {});
      }
    } catch (err) {
      if (err.response?.status === 401) {
        localStorage.removeItem('token');
        navigate('/login', { replace: true });
        return;
      }
      setError(err.friendlyMessage || err.response?.data?.error || locale.common.failedLoadWorkspace);
    } finally {
      setLoading(false);
    }
  }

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
      if (isTypingTarget && !isPos && [newBillKey, savePrintKey, estimateKey].includes(e.key)) {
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
    refreshUserProfile();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('cyclepro:license-updated', refreshLicenseStatus);
      window.removeEventListener('cyclepro:profile-updated', refreshUserProfile);
    };
  }, [navigate, location.pathname, shopSettings]);

  async function handleHeaderSyncNow(e) {
    if (e) e.stopPropagation();
    setSyncingNow(true);
    try {
      await apiClient.post('/sync/run', { trigger_type: 'MANUAL' });
      await refreshSyncStatus();
      window.dispatchEvent(new Event('cyclepro:synced'));
    } catch {
      // ignore
    } finally {
      setSyncingNow(false);
    }
  }

  // Online/Offline + Auto-Sync every 60s when online & pending_count > 0
  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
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
      const token = localStorage.getItem('token');
      if (token && autoBackupOnClose && profile?.user?.role === 'OWNER') {
        fetch('http://localhost:5000/api/security/backup/auto-close', {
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
      localStorage.setItem('token', data.token);
      setSelectedShopId(newShopId);
      setActiveFirmId(data.active_firm_id || '');
      await loadProfile();
      await refreshSettings();
    } catch (err) {
      alert(err.response?.data?.error || locale.common.failedSwitchShop);
    } finally {
      setSwitchingShop(false);
    }
  }

  async function handleFirmSwitch(newFirmId) {
    if (!newFirmId || newFirmId === activeFirmId) return;
    setSwitchingFirm(true);
    try {
      const { data } = await apiClient.post('/firms/switch', { firm_id: newFirmId });
      localStorage.setItem('token', data.token);
      setActiveFirmId(data.active_firm_id || newFirmId);
      await loadProfile();
    } catch (err) {
      alert(err.response?.data?.error || locale.common.failedSwitchFirm);
    } finally {
      setSwitchingFirm(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem('token');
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
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen((v) => !v)}
            aria-label={locale.common.toggleNavigation}
            className="md:hidden inline-flex items-center justify-center rounded-lg border border-slate-300 p-2 text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <Link
            to="/dashboard"
            title={locale.nav?.items?.['/dashboard'] || 'Dashboard'}
            className="w-9 h-9 rounded-lg bg-[#0F3D91] text-white flex items-center justify-center shrink-0 hover:bg-[#0c3176] transition"
          >
            <Bike className="w-5 h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-slate-900 truncate">
              {activeShop?.name || 'CyclePro India'}
            </h1>
            <p className="text-xs text-slate-500 whitespace-nowrap truncate">
              {activeShop?.shop_code} &bull; {language === 'mr' ? 'मालक' : 'Owner'}: <strong className="text-slate-700">{activeShop?.owner_name || profile?.user?.full_name}</strong> ({profile?.user?.full_name} &bull; {locale.common.roleLabels[profile?.user?.role] || profile?.user?.role})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center justify-end gap-2">
          {/* Shop Switcher */}
          <div className="flex items-center gap-1 shrink-0">
            <Store className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <select
              aria-label={locale.common.shopSwitcher}
              disabled={switchingShop}
              value={selectedShopId}
              onChange={(e) => handleShopSwitch(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-[#0F3D91] focus:outline-none disabled:opacity-60 max-w-[165px]"
            >
              {(profile?.shops || []).map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name} ({shop.shop_code})
                </option>
              ))}
            </select>
          </div>

          {/* Active Firm Switcher */}
          <div className="flex items-center gap-1 shrink-0">
            <Building2 className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />
            <select
              aria-label={locale.common.firmSwitcher}
              disabled={switchingFirm}
              value={activeFirmId}
              onChange={(e) => handleFirmSwitch(e.target.value)}
              className="rounded-lg border border-blue-200 bg-blue-50/60 px-2 py-1 text-xs font-semibold text-[#0F3D91] focus:border-[#0F3D91] focus:outline-none disabled:opacity-60 max-w-[160px]"
            >
              {(profile?.firms || []).map((firm) => (
                <option key={firm.id} value={firm.id}>
                  {firm.legal_name} ({firm.gst_registration_type})
                </option>
              ))}
            </select>
          </div>

          {/* Live Sync Status Pill */}
          <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0">
            <Link to="/sync" className="inline-flex items-center gap-1 text-slate-700 hover:text-[#0F3D91]">
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-red-600" />
              )}
              <span>{isOnline ? locale.dashboard.online : locale.dashboard.offline}</span>
              <span className="rounded-full bg-[#0F3D91]/10 px-1.5 py-0.2 text-[#0F3D91]">
                {locale.common.pending}: {pendingSyncCount}
              </span>
              {lastSyncedAt && (
                <span className="hidden 2xl:inline text-slate-400">
                  &bull; {new Date(lastSyncedAt).toLocaleTimeString()}
                </span>
              )}
            </Link>
            <button
              type="button"
              disabled={syncingNow}
              onClick={handleHeaderSyncNow}
              className="ml-0.5 rounded-full bg-[#0F3D91] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
            >
              {syncingNow ? locale.common.syncing : locale.common.syncNow}
            </button>
          </div>

          <span
            title={locale.common.safetyLock}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              pendingSyncCount > 0
                ? 'bg-blue-50 border-blue-200 text-[#0F3D91]'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {pendingSyncCount > 0 ? `${locale.common.safetyLock} (${pendingSyncCount})` : locale.common.safeToExit}
          </span>

          {profile?.user?.role === 'OWNER' && (
            <button
              type="button"
              disabled={safeExiting}
              onClick={handleSafeExitAndBackup}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {safeExiting ? locale.common.backingUp : locale.common.safeExitBackup}
            </button>
          )}

          <Link
            to="/license"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
              licenseInfo?.is_read_only
                ? 'bg-red-50 border-red-300 text-red-700'
                : licenseInfo?.renewal_alert_level === 'WARNING_3D'
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {licenseInfo?.is_read_only
              ? locale.common.readOnlyModeExpired
              : licenseInfo?.license?.plan_type === 'TRIAL_7D'
              ? `${locale.common.trialLabel}: ${licenseInfo?.days_remaining ?? trialDays} ${locale.common.daysLeft}`
              : `${licenseInfo?.license?.plan_type || locale.common.activePlan}: ${licenseInfo?.days_remaining ?? trialDays} ${locale.common.daysLeft}`}
          </Link>

          <button
            type="button"
            onClick={toggleMode}
            aria-label={locale.theme.toggle}
            title={mode === 'dark' ? locale.theme.switchLight : locale.theme.switchDark}
            className="inline-flex w-[72px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            {mode === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{locale.settings.light}</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span>{locale.settings.dark}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={toggleLanguage}
            aria-label="English / मराठी"
            title="English | मराठी"
            aria-pressed={language === 'mr'}
            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <Languages className="w-3.5 h-3.5 text-[#0F3D91]" />
            English | मराठी
          </button>

          <Link
            to="/help"
            title={language === 'mr' ? 'मदत आणि व्हिडिओ गाईड' : 'Help & Video Guide'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{language === 'mr' ? 'मदत' : 'Help'}</span>
          </Link>

          <Link
            to="/profile"
            title={language === 'mr' ? 'माझी प्रोफाइल' : 'My Profile'}
            className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white pl-1 pr-2.5 py-0.5 text-xs hover:bg-slate-50 shrink-0"
          >
            {myUserProfile?.profile_photo_url ? (
              <img
                src={`${(apiClient.defaults.baseURL || 'http://localhost:5000/api').replace(/\/api\/?$/, '')}${myUserProfile.profile_photo_url}`}
                alt={myUserProfile.name || 'Profile'}
                className="w-6 h-6 rounded-full object-cover"
              />
            ) : (
              <span className="w-6 h-6 rounded-full bg-[#0F3D91] text-white text-[10px] font-bold flex items-center justify-center">
                {(myUserProfile?.name || profile?.user?.full_name || 'U').slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="font-semibold text-slate-800 max-w-[110px] truncate">
              {myUserProfile?.name || profile?.user?.full_name || 'User'}
            </span>
            <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F3D91]">
              {profile?.user?.role === 'OWNER' ? 'Owner' : 'Staff'}
            </span>
            {activeShop?.code && (
              <span className="hidden xl:inline font-mono text-[10px] text-slate-500">
                {activeShop.code}
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            {locale.common.logout}
          </button>
        </div>
      </header>

      {/* Free Trial Demo Company Mode Banner */}
      {!licenseInfo?.is_read_only && licenseInfo?.account_type === 'TRIAL_DEMO' && (
        <div className="bg-indigo-600 text-white px-6 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>
            {locale.common.trialDemo} ({licenseInfo?.days_remaining ?? trialDays} {locale.common.daysLeft}). {locale.common.trialExplore}
          </span>
          <Link
            to="/license"
            className="rounded bg-white text-indigo-700 px-3 py-1 font-bold hover:bg-indigo-50"
          >
            {locale.common.registerShop}
          </Link>
        </div>
      )}

      {/* Red Read-Only Mode Banner when License Expired */}
      {licenseInfo?.is_read_only && (
        <div className="bg-red-600 text-white px-6 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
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
      <div className="flex-1 flex relative min-w-0">
        <aside
          className={`${
            mobileNavOpen ? 'flex fixed inset-y-0 left-0 z-40 shadow-xl w-60' : 'hidden'
          } md:flex md:sticky md:top-[61px] md:h-[calc(100vh-61px)] ${
            sidebarCollapsed ? 'md:w-16' : 'md:w-60'
          } shrink-0 bg-white border-r border-slate-200 p-3 flex-col gap-3 overflow-y-auto transition-all duration-200`}
        >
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
            <div className="flex items-center justify-between px-2 pb-1 md:hidden border-b border-slate-200">
              <span className="text-xs font-bold text-slate-700">{locale.common.menu}</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {NAV_GROUPS.map((group, groupIdx) => {
            const visibleItems = group.items.filter(
              (item) => !item.ownerOnly || profile?.user?.role === 'OWNER'
            );
            if (visibleItems.length === 0) return null;
            const groupLabel = locale.nav.groups[group.key];
            return (
              <div key={group.key} className="space-y-1">
                {!sidebarCollapsed && (
                  <div className="flex items-center justify-between px-3 pb-1">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {groupLabel}
                    </p>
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
                {visibleItems.map((item) => {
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
                        sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                      } rounded-lg py-2 text-xs font-semibold transition ${
                        active
                          ? 'bg-[#0F3D91] text-white shadow-sm'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate">{label}</span>}
                    </Link>
                  );
                })}
              </div>
            );
          })}
          <div className="mt-auto border-t border-slate-200 px-2 pt-3">
            {sidebarCollapsed
              ? <TechVisionBrand compact className="justify-center [&>div:last-child]:hidden" />
              : <TechVisionBrand />}
          </div>
        </aside>

        <main className="flex-1 min-w-0 p-6 overflow-x-auto">
          <div className="max-w-7xl mx-auto">
            {typeof children === 'function'
              ? children({ profile, activeShop, activeFirm, reloadProfile: loadProfile, refreshSyncStatus })
              : children}
          </div>
        </main>
      </div>
    </div>
  );
}
