import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bike, Building2, Clock, LogOut, Store } from 'lucide-react';
import apiClient from '../api/client';

export default function DashboardPage() {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadMe() {
      try {
        const { data } = await apiClient.get('/auth/me');
        if (!active) return;
        setProfile(data);
        setSelectedShopId(data.active_shop?.id || '');
      } catch (err) {
        if (!active) return;
        if (err.response?.status === 401 || err.response?.status === 403) {
          localStorage.removeItem('token');
          navigate('/login', { replace: true });
          return;
        }
        setError(err.response?.data?.error || 'Failed to load shop context');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadMe();
    return () => {
      active = false;
    };
  }, [navigate]);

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
  const activeFirm = profile?.firms?.[0];
  const trialDays = profile?.license?.trial_days_remaining ?? 0;

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F3D91] text-white flex items-center justify-center">
            <Bike className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {activeShop?.name || 'CyclePro India'}
            </h1>
            <p className="text-xs text-slate-500">
              Code: {activeShop?.shop_code} &bull; {profile?.user?.full_name} ({profile?.user?.role})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Shop Switcher Dropdown */}
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-slate-500" />
            <select
              aria-label="Shop Switcher"
              value={selectedShopId}
              onChange={(e) => setSelectedShopId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-[#0F3D91] focus:outline-none"
            >
              {(profile?.shops || []).map((shop) => (
                <option key={shop.id} value={shop.id}>
                  {shop.name} ({shop.shop_code})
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

      {/* Main Content */}
      <main className="max-w-5xl mx-auto p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 uppercase">
              <Store className="w-4 h-4 text-[#0F3D91]" />
              Active Shop
            </div>
            <p className="text-lg font-bold text-slate-900">{activeShop?.name}</p>
            <p className="text-xs text-slate-600">
              {activeShop?.shop_type} &bull; {activeShop?.state}
            </p>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 uppercase">
              <Building2 className="w-4 h-4 text-[#0F3D91]" />
              Active Legal Firm
            </div>
            <p className="text-lg font-bold text-slate-900">
              {activeFirm?.legal_name || 'Default Firm'}
            </p>
            <p className="text-xs text-slate-600">
              {activeFirm?.gst_registration_type}
              {activeFirm?.gstin ? ` • ${activeFirm.gstin}` : ''}
            </p>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 uppercase">
              <Clock className="w-4 h-4 text-[#0F3D91]" />
              License Status
            </div>
            <p className="text-lg font-bold text-slate-900">
              {profile?.license?.status || 'TRIAL'}
            </p>
            <p className="text-xs text-slate-600">
              {trialDays} day(s) remaining in 7-day free trial
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
