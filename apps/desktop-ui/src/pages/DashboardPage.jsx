import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Bike,
  Building2,
  Calendar,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  IndianRupee,
  LifeBuoy,
  Lock,
  Package,
  PlusCircle,
  Receipt,
  Search,
  ShoppingBag,
  TrendingUp,
  Wallet,
  Wifi,
  WifiOff,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { formatDateTime, formatINR, formatINRCompact, getDatePresetRange } from '../utils/formatters';
import { useLanguage } from '../i18n/LanguageContext';
import QuickSearchModal from '../components/dashboard/QuickSearchModal';
import DashboardCharts from '../components/dashboard/DashboardCharts';
import MultiShopRankingWidget from '../components/dashboard/MultiShopRankingWidget';
import BusinessHealthCard from '../components/dashboard/BusinessHealthCard';
import NoticeCalendarPanel from '../components/dashboard/NoticeCalendarPanel';
import DocumentsVaultPanel from '../components/dashboard/DocumentsVaultPanel';
import AuditLogsPanel from '../components/dashboard/AuditLogsPanel';
import SupportUpdatesDrawer from '../components/dashboard/SupportUpdatesDrawer';

function DashboardContent({ profile, activeShop, activeFirm }) {
  const navigate = useNavigate();
  const { locale } = useLanguage();
  const t = locale.dashboard;

  const [preset, setPreset] = useState('month');
  const [dateRange, setDateRange] = useState(() => getDatePresetRange('month'));
  const [activeTab, setActiveTab] = useState('overview');

  const [overview, setOverview] = useState(null);
  const [charts, setCharts] = useState(null);
  const [ranking, setRanking] = useState(null);
  const [health, setHealth] = useState(null);
  const [loadingMain, setLoadingMain] = useState(true);

  const [showProfitValue, setShowProfitValue] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [setupDismissed, setSetupDismissed] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const shopId = activeShop?.id || '';

  useEffect(() => {
    try {
      setSetupDismissed(localStorage.getItem(`cyclepro_setup_dismissed_${shopId}`) === 'true');
    } catch (_error) {
      setSetupDismissed(false);
    }
  }, [shopId]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    function handleKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const loadDashboardData = useCallback(async () => {
    if (!shopId) return;
    setLoadingMain(true);
    try {
      const params = { shopId, from: dateRange.from, to: dateRange.to };
      const [ovRes, chRes, rkRes, hlRes] = await Promise.all([
        apiClient.get('/dashboard/overview', { params }),
        apiClient.get('/dashboard/charts', { params }),
        apiClient.get('/dashboard/multi-shop-ranking', { params: { from: dateRange.from, to: dateRange.to } }),
        apiClient.get('/dashboard/health', { params: { shopId } }),
      ]);
      setOverview(ovRes.data);
      setCharts(chRes.data);
      setRanking(rkRes.data);
      setHealth(hlRes.data);
    } catch (_err) {
      // Keep UI responsive with empty fallback state
    } finally {
      setLoadingMain(false);
    }
  }, [shopId, dateRange.from, dateRange.to]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  function handlePresetChange(nextPreset) {
    setPreset(nextPreset);
    if (nextPreset !== 'custom') {
      setDateRange(getDatePresetRange(nextPreset));
    }
  }

  function triggerComingSoon(actionLabel) {
    setToast(`${actionLabel} — Module coming soon (Modules 4–11).`);
    setTimeout(() => setToast(''), 3000);
  }

  const kpis = overview?.kpis || {};
  const canViewProfit = Boolean(overview?.permissions?.can_view_profit);
  const showSetupChecklist =
    !loadingMain &&
    !setupDismissed &&
    Number(kpis.total_sales || 0) === 0 &&
    Number(kpis.total_purchases || 0) === 0;

  const alertCount =
    (health?.alerts?.low_stock_count || 0) +
    (health?.alerts?.expiring_documents_count || 0) +
    (health?.alerts?.upcoming_reminders_count || 0);

  return (
    <div className="space-y-5">
      {/* Toast Banner */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold shadow-lg">
          {toast}
        </div>
      )}

      {/* Top Operational Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">{t.title}</h2>
            <p className="text-xs text-slate-500">{t.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Global Quick Search Trigger (Ctrl+K) */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 hover:border-[#0F3D91] hover:bg-white cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[#0F3D91]" />
              <span className="hidden sm:inline">{t.quickSearchPlaceholder}</span>
              <span className="sm:hidden">Search</span>
              <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-mono text-slate-500">
                Ctrl+K
              </kbd>
            </button>

            {/* Sync Status Pill */}
            <div
              title={
                health?.sync?.last_synced_at
                  ? `${t.lastSynced}: ${formatDateTime(health.sync.last_synced_at)}`
                  : t.neverSynced
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                isOnline
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{isOnline ? t.online : t.offline}</span>
              <span className="text-[11px] font-normal opacity-80">
                &bull; {health?.sync?.pending_count || 0} pending
              </span>
            </div>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {alertCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {alertCount > 9 ? '9+' : alertCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl border border-slate-200 shadow-xl z-40 p-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="font-bold text-slate-900">Shop Alerts ({alertCount})</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                      Close
                    </button>
                  </div>
                  {alertCount === 0 ? (
                    <p className="text-slate-500 py-3 text-center">All caught up! No urgent alerts.</p>
                  ) : (
                    <div className="max-h-64 overflow-y-auto space-y-2">
                      {(health?.alerts?.low_stock_items || []).slice(0, 3).map((item) => (
                        <div key={item.variant_id} className="rounded-lg bg-amber-50 p-2 text-amber-900">
                          Low stock: <strong>{item.model_name}</strong> ({item.available_count} PCS left)
                        </div>
                      ))}
                      {(health?.alerts?.expiring_documents || []).slice(0, 3).map((doc) => (
                        <div key={doc.id} className="rounded-lg bg-red-50 p-2 text-red-900">
                          Document expiring: <strong>{doc.file_name}</strong>
                        </div>
                      ))}
                      {(health?.alerts?.upcoming_reminders || []).slice(0, 3).map((ev) => (
                        <div key={ev.id} className="rounded-lg bg-blue-50 p-2 text-blue-900">
                          Reminder: <strong>{ev.title}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Support & Updates */}
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91]/10 text-[#0F3D91] px-3 py-1.5 text-xs font-semibold hover:bg-[#0F3D91]/15 cursor-pointer"
            >
              <LifeBuoy className="w-3.5 h-3.5" />
              {t.supportUpdates}
            </button>
          </div>
        </div>

        {/* Date Filter Presets + Quick Actions Row */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {['today', 'yesterday', 'week', 'month', 'custom'].map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => handlePresetChange(key)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                  preset === key
                    ? 'bg-[#0F3D91] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t.presets[key]}
              </button>
            ))}

            {preset === 'custom' && (
              <div className="flex items-center gap-1.5 ml-1">
                <input
                  type="date"
                  value={dateRange.from}
                  onChange={(e) => setDateRange((r) => ({ ...r, from: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={dateRange.to}
                  onChange={(e) => setDateRange((r) => ({ ...r, to: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                />
              </div>
            )}
          </div>

          {/* 1-Click Quick Actions Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/sales/new')}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5" />
              + New Bill (F2)
            </button>
            <button
              type="button"
              onClick={() => navigate('/stock?tab=bulk')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Bike className="w-3.5 h-3.5 text-[#0F3D91]" />
              + Bulk Cycle Stock
            </button>
            <button
              type="button"
              onClick={() => navigate('/ledger?tab=payments&receive=1')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5 text-[#0F3D91]" />
              + Receive Udhar
            </button>
          </div>
        </div>
      </div>

      {showSetupChecklist && (
        <section className="rounded-xl border border-blue-200 bg-blue-50/70 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">3-Step Shop Setup Checklist</h3>
              <p className="mt-1 text-xs text-slate-600">Get your showroom ready to bill.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.setItem(`cyclepro_setup_dismissed_${shopId}`, 'true');
                } catch (_error) {
                  // The checklist can still be dismissed for this session.
                }
                setSetupDismissed(true);
              }}
              aria-label="Dismiss setup checklist"
              className="rounded p-1 text-slate-500 hover:bg-white"
            >
              ×
            </button>
          </div>
          <div className="mt-3 grid gap-2 md:grid-cols-3">
            <button type="button" onClick={() => navigate('/settings?section=profile')} className="rounded-lg border border-blue-200 bg-white p-3 text-left text-xs font-semibold text-slate-800 hover:border-blue-400">
              1. Set Shop Profile &amp; UPI QR
            </button>
            <button type="button" onClick={() => navigate('/stock?tab=bulk')} className="rounded-lg border border-blue-200 bg-white p-3 text-left text-xs font-semibold text-slate-800 hover:border-blue-400">
              2. Add Cycle Stock
            </button>
            <button type="button" onClick={() => navigate('/sales/new')} className="rounded-lg border border-blue-200 bg-white p-3 text-left text-xs font-semibold text-slate-800 hover:border-blue-400">
              3. Print First Bill
            </button>
          </div>
        </section>
      )}

      {/* Overview KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.totalSales}</span>
            <IndianRupee className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {loadingMain ? '...' : formatINRCompact(kpis.total_sales)}
          </p>
          <p className="text-[11px] text-slate-500">
            {formatINR(kpis.total_sales)} &bull; {kpis.units_sold || 0} PCS sold
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.totalPurchases}</span>
            <ShoppingBag className="w-4 h-4 text-sky-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {loadingMain ? '...' : formatINRCompact(kpis.total_purchases)}
          </p>
          <p className="text-[11px] text-slate-500">
            {t.kpis.payables}: {formatINRCompact(kpis.outstanding_payables)}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.totalExpenses}</span>
            <Receipt className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {loadingMain ? '...' : formatINRCompact(kpis.total_expenses)}
          </p>
          <p className="text-[11px] text-slate-500">
            GST: {formatINRCompact(kpis.total_gst)}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.cashBankCollection}</span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {loadingMain ? '...' : formatINRCompact(kpis.net_collection)}
          </p>
          <p className="text-[11px] text-slate-500">
            {t.kpis.receivables}: {formatINRCompact(kpis.outstanding_receivables)}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.stockValuation}</span>
            <Package className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {loadingMain ? '...' : formatINRCompact(kpis.stock_valuation)}
          </p>
          <p className="text-[11px] text-slate-500">
            {kpis.stock_units_count || 0} {t.kpis.unitsAvailable}
          </p>
        </div>

        {/* Permission-Gated & Toggleable Estimated Profit Card */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.netProfit}</span>
            {canViewProfit ? (
              <button
                type="button"
                onClick={() => setShowProfitValue((v) => !v)}
                className="text-slate-400 hover:text-[#0F3D91] cursor-pointer"
                title={showProfitValue ? 'Hide profit' : 'Show profit'}
              >
                {showProfitValue ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
            ) : (
              <Lock className="w-4 h-4 text-slate-400" />
            )}
          </div>
          {canViewProfit ? (
            <>
              <p className="text-xl font-bold text-emerald-700">
                {loadingMain
                  ? '...'
                  : showProfitValue
                  ? formatINRCompact(kpis.estimated_profit)
                  : '₹ ••••••'}
              </p>
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <TrendingUp className="w-3 h-3 text-emerald-600" />
                {showProfitValue ? formatINR(kpis.estimated_profit) : 'Masked on screen'}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold text-slate-400 pt-1">Masked</p>
              <p className="text-[11px] text-slate-400">{t.kpis.profitHidden}</p>
            </>
          )}
        </div>
      </div>

      {/* 4 Interactive Charts Section */}
      <DashboardCharts charts={charts} loading={loadingMain} />

      {/* Multi-Shop Comparison & Ranking Widget (auto-hidden when <= 1 shop) */}
      <MultiShopRankingWidget rankingData={ranking} activeShopId={shopId} />

      {/* Operational Tabs */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          {[
            { id: 'overview', label: t.tabs.overview, icon: Building2 },
            { id: 'notices', label: t.tabs.notices, icon: Calendar },
            { id: 'documents', label: t.tabs.documents, icon: FileText },
            { id: 'audit', label: t.tabs.audit, icon: Lock },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[#0F3D91] text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'overview' && (
          <div className="space-y-4">
            <BusinessHealthCard health={health} loading={loadingMain} />

            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Active Legal Firm: {activeFirm?.legal_name || 'Default Firm'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeFirm?.gst_registration_type || 'REGULAR'}
                  {activeFirm?.gstin ? ` • GSTIN: ${activeFirm.gstin}` : ''} &bull; Prefixes:{' '}
                  {activeFirm?.invoice_prefix_retail || 'RET-'} /{' '}
                  {activeFirm?.invoice_prefix_wholesale || 'WHL-'}
                </p>
              </div>
              <Link
                to="/firms"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176]"
              >
                Open Firm Management
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        )}

        {activeTab === 'notices' && <NoticeCalendarPanel shopId={shopId} />}
        {activeTab === 'documents' && <DocumentsVaultPanel shopId={shopId} />}
        {activeTab === 'audit' && <AuditLogsPanel shopId={shopId} />}
      </div>

      <QuickSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} shopId={shopId} />
      <SupportUpdatesDrawer open={supportOpen} onClose={() => setSupportOpen(false)} shopId={shopId} />
    </div>
  );
}

export default function DashboardPage() {
  return (
    <AppShell>
      {({ profile, activeShop, activeFirm }) => (
        <DashboardContent profile={profile} activeShop={activeShop} activeFirm={activeFirm} />
      )}
    </AppShell>
  );
}
