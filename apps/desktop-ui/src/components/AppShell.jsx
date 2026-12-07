import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bike,
  BookOpen,
  Building2,
  Clock,
  FileSpreadsheet,
  Layers,
  LayoutDashboard,
  LogOut,
  Receipt,
  Settings,
  ShoppingBag,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import apiClient from '../api/client';
import { useSettings } from '../context/SettingsContext';
import { APP_NAV_LABELS } from '../i18n/settingsStrings';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/firms', label: 'Firm Management', icon: Building2 },
  { to: '/staff', label: 'Staff & Roles', icon: Users },
  { to: '/masters', label: 'Masters', icon: Layers },
  { to: '/suppliers', label: 'Suppliers', icon: Truck },
  { to: '/purchases', label: 'Purchases', icon: ShoppingBag },
  { to: '/sales', label: 'Sales & Billing', icon: Receipt },
  { to: '/ledger', label: 'Ledger & Payments', icon: BookOpen },
  { to: '/gst', label: 'GST & Accounting', icon: FileSpreadsheet },
  { to: '/settings', label: 'Settings', icon: Settings },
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadProfile() {
    try {
      const { data } = await apiClient.get('/auth/me');
      setProfile(data);
      setSelectedShopId(data.active_shop?.id || '');
      setActiveFirmId(data.active_firm_id || data.firms?.[0]?.id || '');
      setError('');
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
    const onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === (shortcuts.new_sale || 'F2')) {
        e.preventDefault();
        navigate('/sales/new');
      } else if (e.key === (shortcuts.new_purchase || 'F4')) {
        e.preventDefault();
        navigate('/purchases');
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        navigate('/settings');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, userPrefs]);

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

          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
            <Clock className="w-3.5 h-3.5" />
            {trialDays} Trial {trialDays === 1 ? 'Day' : 'Days'} Left
          </span>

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

      {/* Body with Left Sidebar */}
      <div className="flex-1 flex">
        <aside className="w-56 shrink-0 bg-white border-r border-slate-200 p-4 hidden md:flex flex-col gap-1">
          <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Navigation
          </p>
          {NAV_ITEMS.map((item) => {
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
              ? children({ profile, activeShop, activeFirm, reloadProfile: loadProfile })
              : children}
          </div>
        </main>
      </div>
    </div>
  );
}
