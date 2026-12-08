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
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import apiClient from '../api/client';
import { useSettings } from '../context/SettingsContext';
import { APP_NAV_LABELS } from '../i18n/settingsStrings';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/firms', label: 'Firm Management', icon: Building2 },
  { to: '/staff', label: 'Staff & Roles', icon: Users },
  { to: '/masters', label: 'Masters', icon: Layers },
  { to: '/purchases', label: 'Purchase (F4)', icon: ShoppingBag },
  { to: '/stock', label: 'Stock & Frame No.', icon: Boxes },
  { to: '/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/customers', label: 'Customers', icon: UserCheck },
  { to: '/sales', label: 'Sales & Billing', icon: Receipt },
  { to: '/ledger', label: 'Ledger & Payments', icon: BookOpen },
  { to: '/gst', label: 'GST & Accounting', icon: FileSpreadsheet },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/sync', label: 'Offline Sync', icon: RefreshCw },
  { to: '/license', label: 'License & Plan', icon: KeyRound },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/security', label: 'Backup & Security', icon: ShieldCheck, ownerOnly: true },
];

export default function AppShell({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { language, refreshSettings, userPrefs } = useSettings();
  const [profile, setProfile] = useState(null);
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
      if (err.response?.status === 401 || err.response?.status === 403) {
        localStorage.removeItem('token');
        navigate('/login', { replace: true });
        return;
      }
      setError(err.response?.data?.error || 'Failed to load workspace');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
    refreshSettings();
  }, []);

  useEffect(() => {
    const shortcuts = userPrefs?.shortcuts_json || {};
    function onKeyDown(e) {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === (shortcuts.new_sale || 'F2')) {
        e.preventDefault();
        navigate('/sales/new');
      } else if (e.key === (shortcuts.new_purchase || 'F4')) {
        e.preventDefault();
        navigate('/purchases?tab=new');
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        navigate('/settings');
      }
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('cyclepro:license-updated', refreshLicenseStatus);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('cyclepro:license-updated', refreshLicenseStatus);
    };
  }, [navigate, userPrefs]);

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
        `Safe Exit Backup Complete!\nLocal: ${data.backup.file_name}\nCloud: ${data.backup.cloud_upload_status}`
      );
      await loadProfile();
    } catch (err) {
      alert(err.response?.data?.error || 'Safe Exit backup failed');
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
      alert(err.response?.data?.error || 'Failed to switch shop');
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
      alert(err.response?.data?.error || 'Failed to switch firm');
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
        Loading workspace...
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
            Back to Login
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
      <header className="bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F3D91] text-white flex items-center justify-center">
            <Bike className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {activeShop?.name || 'CyclePro India'}
            </h1>
            <p className="text-xs text-slate-500">
              {activeShop?.shop_code} &bull; {profile?.user?.full_name} ({profile?.user?.role})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Shop Switcher */}
          <div className="flex items-center gap-1.5">
            <Store className="w-4 h-4 text-slate-500" />
            <select
              aria-label="Shop Switcher"
              disabled={switchingShop}
              value={selectedShopId}
              onChange={(e) => handleShopSwitch(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#0F3D91] focus:outline-none disabled:opacity-60"
            >
              {(profile?.shops || []).map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name} ({shop.shop_code})
                </option>
              ))}
            </select>
          </div>

          {/* Active Firm Switcher */}
          <div className="flex items-center gap-1.5">
            <Building2 className="w-4 h-4 text-[#0F3D91]" />
            <select
              aria-label="Active Firm Switcher"
              disabled={switchingFirm}
              value={activeFirmId}
              onChange={(e) => handleFirmSwitch(e.target.value)}
              className="rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 py-1.5 text-xs font-semibold text-[#0F3D91] focus:border-[#0F3D91] focus:outline-none disabled:opacity-60"
            >
              {(profile?.firms || []).map((firm) => (
                <option key={firm.id} value={firm.id}>
                  {firm.legal_name} ({firm.gst_registration_type})
                </option>
              ))}
            </select>
          </div>

          {/* Live Sync Status Pill */}
          <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold">
            <Link to="/sync" className="inline-flex items-center gap-1 text-slate-700 hover:text-[#0F3D91]">
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-red-600" />
              )}
              <span>{isOnline ? 'Online' : 'Offline'}</span>
              <span className="rounded-full bg-[#0F3D91]/10 px-1.5 py-0.2 text-[#0F3D91]">
                Pending: {pendingSyncCount}
              </span>
              {lastSyncedAt && (
                <span className="hidden xl:inline text-slate-400">
                  &bull; {new Date(lastSyncedAt).toLocaleTimeString()}
                </span>
              )}
            </Link>
            <button
              type="button"
              disabled={syncingNow}
              onClick={handleHeaderSyncNow}
              className="ml-1 rounded-full bg-[#0F3D91] px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
            >
              {syncingNow ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>

          <span
            title="Exit Safety Lock monitors pending offline sync records"
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
              pendingSyncCount > 0
                ? 'bg-blue-50 border-blue-200 text-[#0F3D91]'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {pendingSyncCount > 0 ? `Safety Lock (${pendingSyncCount} Pending Sync)` : 'Safe to Exit'}
          </span>

          {profile?.user?.role === 'OWNER' && (
            <button
              type="button"
              disabled={safeExiting}
              onClick={handleSafeExitAndBackup}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {safeExiting ? 'Backing up...' : 'Safe Exit & Backup'}
            </button>
          )}

          <Link
            to="/license"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              licenseInfo?.is_read_only
                ? 'bg-red-50 border-red-300 text-red-700'
                : licenseInfo?.renewal_alert_level === 'WARNING_3D'
                ? 'bg-amber-50 border-amber-300 text-amber-800'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            {licenseInfo?.is_read_only
              ? 'Read-Only Mode (Expired)'
              : licenseInfo?.license?.plan_type === 'TRIAL_7D'
              ? `Trial: ${licenseInfo?.days_remaining ?? trialDays}d Left`
              : `${licenseInfo?.license?.plan_type || 'ACTIVE'}: ${licenseInfo?.days_remaining ?? trialDays}d Left`}
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>
      </header>

      {/* Red Read-Only Mode Banner when License Expired */}
      {licenseInfo?.is_read_only && (
        <div className="bg-red-600 text-white px-6 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>
            READ-ONLY MODE: Your CyclePro license has expired. Viewing, reports, and backups remain active, but creating or editing records is blocked (HTTP 402).
          </span>
          <Link
            to="/license"
            className="rounded bg-white text-red-700 px-3 py-1 font-bold hover:bg-red-50"
          >
            Activate License Key
          </Link>
        </div>
      )}

      {/* Body with Left Sidebar */}
      <div className="flex-1 flex">
        <aside className="w-56 shrink-0 bg-white border-r border-slate-200 p-4 hidden md:flex flex-col gap-1">
          <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Navigation
          </p>
          {NAV_ITEMS.filter((item) => !item.ownerOnly || profile?.user?.role === 'OWNER').map((item) => {
            const Icon = item.icon;
            const active =
              location.pathname === item.to ||
              (item.to === '/firms' && location.pathname === '/settings/firms');
            const label = APP_NAV_LABELS[language]?.[item.to] || item.label;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? 'bg-[#0F3D91] text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </aside>

        <main className="flex-1 p-6 overflow-x-auto">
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
