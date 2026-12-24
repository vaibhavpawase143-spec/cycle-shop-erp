import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import ShopDetailModal from '../components/superadmin/ShopDetailModal';
import {
  AlertCircle,
  Ban,
  Building2,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileText,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';
import { API_BASE_URL } from '../api/client';

const API_BASE = API_BASE_URL;

function createSuperAdminClient() {
  const client = axios.create({ baseURL: API_BASE });
  client.interceptors.request.use((config) => {
    const token = localStorage.getItem('super_admin_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });
  return client;
}

const TABS = [
  { id: 'shops', label: 'Platform Overview & Shops', icon: Building2 },
  { id: 'approvals', label: 'Approvals Queue', icon: ClipboardCheck },
  { id: 'licenses', label: 'Licenses & Key Generator', icon: KeyRound },
  { id: 'audit', label: 'Super Admin Audit Log', icon: FileText },
];

export default function SuperAdminPage() {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].superAdmin;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const navigate = useNavigate();
  const saClient = useMemo(() => createSuperAdminClient(), []);
  const [activeTab, setActiveTab] = useState('shops');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState(null);
  const [shops, setShops] = useState([]);
  const [shopSearch, setShopSearch] = useState('');
  const [shopStatusFilter, setShopStatusFilter] = useState('');
  const [shopCategoryTab, setShopCategoryTab] = useState('REGISTERED'); // 'REGISTERED' | 'TRIAL_DEMO'
  const [approvals, setApprovals] = useState({ ownership_transfers: [], shop_closures: [] });
  const [licenseKeys, setLicenseKeys] = useState([]);
  const [vaultFolders, setVaultFolders] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [saProfile, setSaProfile] = useState(null);
  const [saProfileOpen, setSaProfileOpen] = useState(false);
  const [saProfileForm, setSaProfileForm] = useState({ name: '', email: '' });
  const [saPassForm, setSaPassForm] = useState({ current_password: '', new_password: '' });
  const [saProfileMsg, setSaProfileMsg] = useState({ type: '', text: '' });
  const [saPhotoBusy, setSaPhotoBusy] = useState(false);
  const saFileRef = useRef(null);
  const [newPlanType, setNewPlanType] = useState('YEARLY');
  const [targetShopId, setTargetShopId] = useState('');
  const [keyNotes, setKeyNotes] = useState('');
  const [busyId, setBusyId] = useState('');
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailData, setDetailData] = useState(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const adminUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem('super_admin_user') || 'null');
    } catch {
      return null;
    }
  }, []);

  function notify(type, text) {
    setFeedback({ type, text });
  }

  function handleLogout() {
    localStorage.removeItem('super_admin_token');
    localStorage.removeItem('super_admin_user');
    navigate('/login', { replace: true });
  }

  async function loadAll(searchVal = shopSearch, statusVal = shopStatusFilter) {
    setLoading(true);
    try {
      const [ovRes, shRes, apRes, lkRes, vRes, alRes, profRes] = await Promise.all([
        saClient.get('/super-admin/overview'),
        saClient.get('/super-admin/shops', {
          params: {
            ...(searchVal ? { search: searchVal } : {}),
            ...(statusVal ? { status: statusVal } : {}),
          },
        }),
        saClient.get('/super-admin/approvals'),
        saClient.get('/super-admin/license-keys'),
        saClient.get('/super-admin/vault-summary').catch(() => ({ data: { folders: [] } })),
        saClient.get('/super-admin/audit-logs').catch(() => ({ data: { audit_logs: [] } })),
        saClient.get('/super-admin/profile').catch(() => ({ data: { profile: null } })),
      ]);
      setOverview(ovRes.data);
      setShops(shRes.data.shops || []);
      setApprovals(apRes.data);
      setLicenseKeys(lkRes.data.keys || []);
      setVaultFolders(vRes?.data?.folders || []);
      setAuditLogs(alRes?.data?.audit_logs || ovRes.data?.audit_logs || []);
      if (profRes?.data?.profile) {
        setSaProfile(profRes.data.profile);
        setSaProfileForm({
          name: profRes.data.profile.name || '',
          email: profRes.data.profile.email || '',
        });
      }
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        handleLogout();
        return;
      }
      notify('error', err.response?.data?.error || err.response?.data?.message || tr("Failed to load Super Admin data."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll('', '');
  }, []);

  async function handleShopStatus(shopId, status) {
    setBusyId(shopId);
    try {
      await saClient.patch(`/super-admin/shops/${shopId}/status`, { status });
      notify('success', tr('Shop status updated to {{status}}.', { status }));
      await loadAll();
    } catch (err) {
      notify('error', err.response?.data?.error || err.response?.data?.message || tr("Failed to update shop status."));
    } finally {
      setBusyId('');
    }
  }

  async function openShopDetail(shopId) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError('');
    setDetailData(null);
    try {
      const { data } = await saClient.get(`/super-admin/shops/${shopId}`);
      setDetailData(data);
    } catch (err) {
      setDetailError(err.response?.data?.error || tr('Failed to load shop detail.'));
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleUpdateShopPlan(shopId, planCode) {
    setPlanBusy(true);
    try {
      await saClient.put(`/super-admin/shops/${shopId}/plan`, { plan_code: planCode });
      notify('success', tr('Shop plan updated.'));
      await openShopDetail(shopId);
    } catch (err) {
      notify('error', err.response?.data?.error || tr('Failed to update shop plan.'));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleDecision(type, id, decision) {
    setBusyId(id);
    try {
      await saClient.post(`/super-admin/approvals/${type}/${id}/decide`, { decision });
      notify(
        'success',
        tr('{{type}} request {{decision}}.', { type: type.replace('_', ' '), decision })
      );
      await loadAll();
    } catch (err) {
      notify('error', err.response?.data?.error || err.response?.data?.message || tr("Failed to process approval."));
    } finally {
      setBusyId('');
    }
  }

  async function handleGenerateKey(e) {
    e.preventDefault();
    setBusyId('generate-key');
    try {
      const res = await saClient.post('/super-admin/license-keys', {
        plan_type: newPlanType,
        ...(targetShopId ? { target_shop_id: targetShopId } : {}),
        ...(keyNotes.trim() ? { notes: keyNotes.trim() } : {}),
      });
      setKeyNotes('');
      notify(
        'success',
        tr('Generated new key: {{key}} ({{plan}})', {
          key: res.data.key.license_key,
          plan: res.data.key.plan_type,
        })
      );
      await loadAll();
    } catch (err) {
      notify('error', err.response?.data?.message || err.response?.data?.error || tr("Failed to generate license key."));
    } finally {
      setBusyId('');
    }
  }

  async function handleRevokeKey(keyId, keyCode) {
    setBusyId(keyId);
    try {
      await saClient.patch(`/super-admin/license-keys/${keyId}/revoke`);
      notify('success', tr('License key {{key}} revoked.', { key: keyCode }));
      await loadAll();
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to revoke license key."));
    } finally {
      setBusyId('');
    }
  }

  function handleCopyText(text, label) {
    navigator.clipboard?.writeText(text);
    notify('success', tr('{{label}} copied to clipboard.', { label }));
  }

  const kpis = overview?.kpis || {
    total_shops: 0,
    active_trials: 0,
    active_paid_licenses: 0,
    pending_approvals: 0,
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-slate-900 text-white border-b border-indigo-500/40">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-indigo-600 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-wider uppercase text-indigo-300">{tr("SUPER ADMIN CONSOLE — ZERO TENANT DATA ACCESS")}</p>
              <h1 className="text-base font-bold">{language === 'mr' ? 'CyclePro प्लॅटफॉर्म प्रशासन' : 'CyclePro Platform Governance'}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSaProfileMsg({ type: '', text: '' });
                setSaProfileOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-800 pl-1 pr-3 py-1 text-xs text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              {saProfile?.profile_photo_url ? (
                <img
                  src={`${API_BASE.replace(/\/api\/?$/, '')}${saProfile.profile_photo_url}`}
                  alt={saProfile.name || 'Super Admin'}
                  className="w-6 h-6 rounded-full object-cover"
                />
              ) : (
                <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {(saProfile?.name || adminUser?.full_name || 'SA').slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="font-semibold">
                {saProfile?.name || adminUser?.full_name || 'Platform Super Admin'}
              </span>
              <span className="rounded-full bg-indigo-500/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-200">
                SUPER_ADMIN
              </span>
            </button>
            <button
              type="button"
              onClick={() => loadAll()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />{tr("Refresh")}</button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg bg-red-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-600 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />{tr("Logout")}</button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6 space-y-6">
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 flex items-start gap-3">
          <ShieldOff className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
          <div className="text-xs text-indigo-950">
            <span className="font-bold">{tr("Strict Zero-Privacy Shield Active:")}</span>{tr("This console reads only platform metadata (`shops`, `owners`, `licenses`, `license_key_pool`, `shop_closure_requests`, `ownership_transfers`). Tenant billing (`sales_invoices`), inventory (`cycle_units`), customers, suppliers, and accounting ledgers are strictly inaccessible.")}</div>
        </div>

        {feedback.text && (
          <div
            className={`flex items-center gap-2 rounded-xl border p-3 text-sm ${
              feedback.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }`}
          >
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">{tr("Actual Registered Shops")}</p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {kpis.actual_registered_shops_count ?? kpis.total_shops}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">{tr("Trial-Based / Demo Shops")}</p>
            <p className="mt-1 text-2xl font-bold text-amber-600">
              {kpis.trial_demo_shops_count ?? kpis.active_trials}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">{tr("Active Paid Licenses")}</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700">{kpis.active_paid_licenses}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold text-slate-500">{tr("Pending Approvals")}</p>
            <p className="mt-1 text-2xl font-bold text-indigo-700">{kpis.pending_approvals}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-slate-200">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tr(t.label)}
              </button>
            );
          })}
        </div>

        {loading && !overview ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">{tr("Loading platform governance data...")}</div>
        ) : activeTab === 'shops' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShopCategoryTab('REGISTERED')}
                className={`rounded-lg px-4 py-2 text-xs font-bold transition cursor-pointer ${
                  shopCategoryTab === 'REGISTERED'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >{tr("Actual Registered Shops (")}{shops.filter((s) => (s.account_type || 'REGISTERED') === 'REGISTERED').length})
              </button>
              <button
                type="button"
                onClick={() => setShopCategoryTab('TRIAL_DEMO')}
                className={`rounded-lg px-4 py-2 text-xs font-bold transition cursor-pointer ${
                  shopCategoryTab === 'TRIAL_DEMO'
                    ? 'bg-amber-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >{tr("Trial-Based / Demo Shops (")}{shops.filter((s) => s.account_type === 'TRIAL_DEMO').length})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={shopSearch}
                  onChange={(e) => setShopSearch(e.target.value)}
                  placeholder={tr("Search by shop name, code, or owner mobile...")}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <select
                value={shopStatusFilter}
                onChange={(e) => setShopStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">{tr("All Statuses")}</option>
                <option value="ACTIVE">{tr("ACTIVE")}</option>
                <option value="SUSPENDED">{tr("SUSPENDED")}</option>
                <option value="CLOSED">{tr("CLOSED")}</option>
              </select>
              <button
                type="button"
                onClick={() => loadAll(shopSearch, shopStatusFilter)}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >{tr("Apply Filter")}</button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">{tr("Shop")}</th>
                    <th className="px-4 py-3">{tr("Location & GST")}</th>
                    <th className="px-4 py-3">{tr("Owner")}</th>
                    <th className="px-4 py-3">{tr("License Plan")}</th>
                    {shopCategoryTab === 'REGISTERED' && (
                      <th className="px-4 py-3">{tr("VPS Backup Vault")}</th>
                    )}
                    <th className="px-4 py-3">{tr("Shop Status")}</th>
                    <th className="px-4 py-3 text-right">{tr("Governance Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shops
                    .filter((s) => (s.account_type || 'REGISTERED') === shopCategoryTab)
                    .map((s) => {
                      const daysLeft = s.expiry_date
                        ? Math.max(0, Math.ceil((new Date(s.expiry_date).getTime() - Date.now()) / 86400000))
                        : 0;
                      const vaultInfo = vaultFolders.find((v) => v.shop_code === s.shop_code);
                      return (
                    <tr
                      key={s.id}
                      tabIndex={0}
                      role="button"
                      onClick={() => openShopDetail(s.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openShopDetail(s.id);
                        }
                      }}
                      className="hover:bg-slate-50 cursor-pointer focus:outline-none focus:bg-blue-50/50"
                    >
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{s.shop_name}</p>
                        <p className="font-mono text-[11px] text-slate-500">{s.shop_code}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p>{s.city}, {s.state}</p>
                        <p className="text-[11px] text-slate-500">{s.gst_status}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{s.owner_name || '—'}</p>
                        <p className="text-[11px] text-slate-500">{s.owner_mobile || '—'}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                          {s.plan_type || tr("NONE")}
                        </span>
                        {s.expiry_date && (
                          <p className="mt-1 text-[11px] text-slate-500">{tr("Exp:")}{new Date(s.expiry_date).toLocaleDateString()} ({daysLeft}{tr("d left)")}</p>
                        )}
                      </td>
                      {shopCategoryTab === 'REGISTERED' && (
                        <td className="px-4 py-3">
                          {vaultInfo ? (
                            <div>
                              <p className="font-mono text-[11px] font-semibold text-indigo-700">
                                {vaultInfo.folder_name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {vaultInfo.last_backup_at
                                  ? new Date(vaultInfo.last_backup_at).toLocaleString()
                                  : tr("Pending")}{' '}
                                &bull; {(Number(vaultInfo.backup_size_bytes || 0) / 1024).toFixed(1)} KB
                              </p>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">{tr("No VPS backup yet")}</span>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 font-semibold ${
                            s.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-700'
                              : s.status === 'SUSPENDED'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {tr(s.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                        {s.account_type === 'TRIAL_DEMO' && (
                          <button
                            type="button"
                            onClick={() => {
                              setTargetShopId(s.id);
                              setActiveTab('licenses');
                            }}
                            className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                          >{tr("Bind License Key")}</button>
                        )}
                        {s.status !== 'ACTIVE' && (
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleShopStatus(s.id, 'ACTIVE')}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                          >{tr("Re-activate")}</button>
                        )}
                        {s.status === 'ACTIVE' && (
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleShopStatus(s.id, 'SUSPENDED')}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                          >{tr("Suspend")}</button>
                        )}
                      </td>
                    </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === 'approvals' ? (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm">{tr("Shop Closure Requests")}</div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/60 text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-2.5">{tr("Shop")}</th>
                    <th className="px-4 py-2.5">{tr("Requested By")}</th>
                    <th className="px-4 py-2.5">{tr("Reason")}</th>
                    <th className="px-4 py-2.5">{tr("Status")}</th>
                    <th className="px-4 py-2.5 text-right">{tr("Decision")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {approvals.shop_closures.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">{tr("No shop closure requests found.")}</td>
                    </tr>
                  ) : (
                    approvals.shop_closures.map((req) => (
                      <tr key={req.id}>
                        <td className="px-4 py-3">
                          <p className="font-bold">{req.shop_name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{req.shop_code}</p>
                        </td>
                        <td className="px-4 py-3">{req.requested_by_name || tr("Owner")}</td>
                        <td className="px-4 py-3 max-w-xs">{req.reason}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-semibold ${
                              req.status === 'PENDING'
                                ? 'bg-amber-100 text-amber-800'
                                : req.status === 'APPROVED'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {tr(req.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                          {req.status === 'PENDING' ? (
                            <>
                              <button
                                type="button"
                                disabled={busyId === req.id}
                                onClick={() => handleDecision('SHOP_CLOSURE', req.id, 'APPROVED')}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                              >{tr("Approve")}</button>
                              <button
                                type="button"
                                disabled={busyId === req.id}
                                onClick={() => handleDecision('SHOP_CLOSURE', req.id, 'REJECTED')}
                                className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 cursor-pointer"
                              >{tr("Reject")}</button>
                            </>
                          ) : (
                            <span className="text-slate-400">{tr("Reviewed")}</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-sm">{tr("Ownership Transfer Requests")}</div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/60 text-slate-600 border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-2.5">{tr("Shop")}</th>
                    <th className="px-4 py-2.5">{tr("From Owner")}</th>
                    <th className="px-4 py-2.5">{tr("To User")}</th>
                    <th className="px-4 py-2.5">{tr("Status")}</th>
                    <th className="px-4 py-2.5 text-right">{tr("Decision")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {approvals.ownership_transfers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">{tr("No ownership transfer requests found.")}</td>
                    </tr>
                  ) : (
                    approvals.ownership_transfers.map((tr) => (
                      <tr key={tr.id}>
                        <td className="px-4 py-3">
                          <p className="font-bold">{tr.shop_name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{tr.shop_code}</p>
                        </td>
                        <td className="px-4 py-3">{tr.from_owner_name || '—'}</td>
                        <td className="px-4 py-3">{tr.to_user_name || '—'}</td>
                        <td className="px-4 py-3 font-semibold">{remainingText(s, tr.status)}</td>
                        <td className="px-4 py-3 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                          {tr.status === 'PENDING' ? (
                            <>
                              <button
                                type="button"
                                disabled={busyId === tr.id}
                                onClick={() => handleDecision('OWNERSHIP_TRANSFER', tr.id, 'APPROVED')}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                              >{tr("Approve")}</button>
                              <button
                                type="button"
                                disabled={busyId === tr.id}
                                onClick={() => handleDecision('OWNERSHIP_TRANSFER', tr.id, 'REJECTED')}
                                className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 cursor-pointer"
                              >{tr("Reject")}</button>
                            </>
                          ) : (
                            <span className="text-slate-400">{tr("Reviewed")}</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === 'licenses' ? (
          <div className="space-y-6">
            <form
              onSubmit={handleGenerateKey}
              className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-end gap-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{tr("Plan Type")}</label>
                <select
                  value={newPlanType}
                  onChange={(e) => setNewPlanType(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="MONTHLY">{tr("MONTHLY (30 Days, 10 Users / 5 Devices)")}</option>
                  <option value="QUARTERLY">{tr("QUARTERLY (90 Days, 10 Users / 5 Devices)")}</option>
                  <option value="YEARLY">{tr("YEARLY (365 Days, 10 Users / 5 Devices)")}</option>
                  <option value="MULTI_YEAR">{tr("MULTI_YEAR (1095 Days, 15 Users / 8 Devices)")}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{tr("Bind to Shop (Optional)")}</label>
                <select
                  value={targetShopId}
                  onChange={(e) => setTargetShopId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">{tr("Any Shop (Unbound)")}</option>
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shop_name} ({s.shop_code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1 min-w-[180px]">
                <label className="block text-xs font-semibold text-slate-700 mb-1">{tr("Notes (Optional)")}</label>
                <input
                  type="text"
                  value={keyNotes}
                  onChange={(e) => setKeyNotes(e.target.value)}
                  placeholder={tr("e.g., UPI payment ref #1234")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busyId === 'generate-key'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {busyId === 'generate-key' ? tr("Generating...") : tr("Generate New License Key")}
              </button>
            </form>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">{tr("License Key")}</th>
                    <th className="px-4 py-3">{tr("Plan & Limits")}</th>
                    <th className="px-4 py-3">{tr("Issued For")}</th>
                    <th className="px-4 py-3">{tr("Status")}</th>
                    <th className="px-4 py-3 text-right">{tr("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {licenseKeys.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400">
                        {tr("No license keys generated yet.")}
                      </td>
                    </tr>
                  )}
                  {licenseKeys.map((k) => {
                    const statusLabel = k.is_revoked
                      ? 'REVOKED'
                      : k.is_redeemed
                        ? 'REDEEMED'
                        : 'AVAILABLE';
                    const waText = `${tr(
                      'CyclePro ERP License Key ({{plan}} - {{days}} days): {{key}}',
                      { plan: k.plan_type, days: k.duration_days, key: k.license_key }
                    )}${
                      k.target_shop_code
                        ? tr(' | Shop: {{code}}', { code: k.target_shop_code })
                        : ''
                    }`;
                    return (
                      <tr key={k.id}>
                        <td className="px-4 py-3">
                          <p className="font-mono font-bold text-indigo-700">{k.license_key}</p>
                          {k.notes && <p className="text-[11px] text-slate-500 mt-0.5">{k.notes}</p>}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold">
                            {k.plan_type} ({k.duration_days}{tr("days)")}</p>
                          <p className="text-[11px] text-slate-500">
                            {k.max_users}{' '}{tr("users /")}{' '}{k.max_devices}{tr("devices")}</p>
                        </td>
                        <td className="px-4 py-3">
                          {k.target_shop_name ? (
                            <span>
                              {k.target_shop_name}{' '}
                              <span className="font-mono text-[11px] text-slate-500">
                                ({k.target_shop_code})
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400">{tr("Any Shop")}</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {statusLabel === 'REVOKED' ? (
                            <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-semibold text-red-700">
                              {tr("REVOKED")}
                            </span>
                          ) : statusLabel === 'REDEEMED' ? (
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700">
                              {tr("REDEEMED")} ({k.redeemed_shop_name || tr("Shop")})
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-700">
                              {tr("AVAILABLE")}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(
                                k.license_key,
                                tr('Key {{key}}', { key: k.license_key })
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />{tr("Copy Key")}</button>
                          <button
                            type="button"
                            onClick={() => handleCopyText(waText, tr('WhatsApp share text'))}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                          >
                            <MessageCircle className="w-3 h-3" />{tr("WhatsApp")}</button>
                          {statusLabel === 'AVAILABLE' && (
                            <button
                              type="button"
                              disabled={busyId === k.id}
                              onClick={() => handleRevokeKey(k.id, k.license_key)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />{tr("Revoke")}</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder={tr("Search shop, admin, or details...")}
                className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <select
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                aria-label={tr("Filter by Action Type")}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="">{tr("All Governance Actions")}</option>
                <option value="LICENSE_KEY_GENERATED">LICENSE_KEY_GENERATED</option>
                <option value="LICENSE_KEY_REVOKED">LICENSE_KEY_REVOKED</option>
                <option value="SHOP_STATUS_ACTIVE">SHOP_STATUS_ACTIVE</option>
                <option value="SHOP_STATUS_SUSPENDED">SHOP_STATUS_SUSPENDED</option>
                <option value="OWNERSHIP_TRANSFER_APPROVED">OWNERSHIP_TRANSFER_APPROVED</option>
                <option value="SHOP_CLOSURE_APPROVED">SHOP_CLOSURE_APPROVED</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await saClient.get('/super-admin/audit-logs', {
                      params: {
                        ...(auditActionFilter ? { action_type: auditActionFilter } : {}),
                        ...(auditSearch ? { search: auditSearch } : {}),
                      },
                    });
                    setAuditLogs(res.data?.audit_logs || []);
                  } catch {
                    // ignore
                  }
                }}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                {tr("Filter")}
              </button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">{tr("Timestamp")}</th>
                    <th className="px-4 py-3">{tr("Admin")}</th>
                    <th className="px-4 py-3">{tr("Action")}</th>
                    <th className="px-4 py-3">{tr("Target Shop")}</th>
                    <th className="px-4 py-3">{tr("Details")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs
                    .filter((log) => {
                      if (auditActionFilter && log.action_type !== auditActionFilter) return false;
                      if (auditSearch.trim()) {
                        const q = auditSearch.trim().toLowerCase();
                        const hay = `${log.target_shop_name || ''} ${log.target_shop_code || ''} ${log.admin_name || ''} ${log.action_type || ''} ${JSON.stringify(log.details_json || {})}`.toLowerCase();
                        return hay.includes(q);
                      }
                      return true;
                    })
                    .map((log) => (
                      <tr key={log.id}>
                        <td className="px-4 py-3">{new Date(log.created_at).toLocaleString()}</td>
                        <td className="px-4 py-3 font-medium">{log.admin_name || tr("Super Admin")}</td>
                        <td className="px-4 py-3 font-mono font-bold text-indigo-700">{log.action_type}</td>
                        <td className="px-4 py-3">
                          {log.target_shop_name ? (
                            <span>
                              <strong>{log.target_shop_name}</strong>{' '}
                              {log.target_shop_code && (
                                <span className="font-mono text-[11px] text-slate-500">({log.target_shop_code})</span>
                              )}
                            </span>
                          ) : (
                            tr("Platform-Wide")
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                          {JSON.stringify(log.details_json)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {saProfileOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Super Admin Profile</h3>
                <p className="text-[11px] text-slate-500">Platform governance account &amp; photo settings</p>
              </div>
              <button type="button" onClick={() => setSaProfileOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {saProfileMsg.text && (
              <div
                className={`flex items-center gap-2 rounded-lg border p-2.5 ${
                  saProfileMsg.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                {saProfileMsg.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
                <span>{saProfileMsg.text}</span>
              </div>
            )}

            {/* Photo Upload */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-3">
                {saProfile?.profile_photo_url ? (
                  <img
                    src={`${API_BASE.replace(/\/api\/?$/, '')}${saProfile.profile_photo_url}`}
                    alt={saProfile.name || 'Super Admin'}
                    className="w-14 h-14 rounded-full object-cover border-2 border-indigo-500"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-indigo-600 text-white font-bold text-base flex items-center justify-center">
                    {(saProfile?.name || 'SA').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <span className="inline-block rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                    SUPER_ADMIN
                  </span>
                  <p className="text-[11px] text-slate-500 mt-1">JPG, PNG, WEBP up to 2 MB</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={saFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    e.target.value = '';
                    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                      setSaProfileMsg({ type: 'error', text: 'Only JPG, PNG, and WEBP image files are allowed.' });
                      return;
                    }
                    if (file.size > 2 * 1024 * 1024) {
                      setSaProfileMsg({ type: 'error', text: 'Profile photo must be 2 MB or smaller.' });
                      return;
                    }
                    const fd = new FormData();
                    fd.append('photo', file);
                    setSaPhotoBusy(true);
                    try {
                      const res = await saClient.post('/super-admin/profile/photo', fd, {
                        headers: { 'Content-Type': 'multipart/form-data' },
                      });
                      setSaProfile((p) => (p ? { ...p, profile_photo_url: res.data.profile_photo_url } : p));
                      setSaProfileMsg({ type: 'success', text: 'Super Admin photo updated.' });
                    } catch (err) {
                      setSaProfileMsg({ type: 'error', text: err.response?.data?.error || 'Photo upload failed' });
                    } finally {
                      setSaPhotoBusy(false);
                    }
                  }}
                />
                <button
                  type="button"
                  disabled={saPhotoBusy}
                  onClick={() => saFileRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Upload
                </button>
                {saProfile?.profile_photo_url && (
                  <button
                    type="button"
                    disabled={saPhotoBusy}
                    onClick={async () => {
                      setSaPhotoBusy(true);
                      try {
                        await saClient.delete('/super-admin/profile/photo');
                        setSaProfile((p) => (p ? { ...p, profile_photo_url: null } : p));
                        setSaProfileMsg({ type: 'success', text: 'Photo removed.' });
                      } catch {
                        setSaProfileMsg({ type: 'error', text: 'Failed to remove photo' });
                      } finally {
                        setSaPhotoBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Governance Counters */}
            {saProfile?.governance_summary && (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Registered Shops</p>
                  <p className="text-base font-bold text-slate-900">{saProfile.governance_summary.total_registered_shops}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Active Licenses</p>
                  <p className="text-base font-bold text-emerald-700">{saProfile.governance_summary.active_licenses}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Audit Actions</p>
                  <p className="text-base font-bold text-indigo-700">{saProfile.governance_summary.total_audit_actions}</p>
                </div>
              </div>
            )}

            {/* Edit Name & Email */}
            <form
              className="space-y-3 border-t border-slate-200 pt-3"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await saClient.patch('/super-admin/profile', saProfileForm);
                  setSaProfile((p) => (p ? { ...p, ...res.data.profile } : res.data.profile));
                  setSaProfileMsg({ type: 'success', text: 'Super Admin profile updated.' });
                } catch (err) {
                  setSaProfileMsg({ type: 'error', text: err.response?.data?.error || 'Update failed' });
                }
              }}
            >
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Admin Name *</label>
                  <input
                    type="text"
                    required
                    value={saProfileForm.name}
                    onChange={(e) => setSaProfileForm({ ...saProfileForm, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={saProfileForm.email}
                    onChange={(e) => setSaProfileForm({ ...saProfileForm, email: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 font-semibold text-white cursor-pointer">
                  <Save className="w-3.5 h-3.5" /> Save Profile
                </button>
              </div>
            </form>

            {/* Change Password */}
            <form
              className="space-y-3 border-t border-slate-200 pt-3"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await saClient.post('/super-admin/change-password', saPassForm);
                  setSaPassForm({ current_password: '', new_password: '' });
                  setSaProfileMsg({ type: 'success', text: 'Super Admin password changed.' });
                } catch (err) {
                  setSaProfileMsg({ type: 'error', text: err.response?.data?.error || 'Password change failed' });
                }
              }}
            >
              <p className="font-bold text-slate-800 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" /> Change Password
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Current Password *</label>
                  <input
                    type="password"
                    required
                    value={saPassForm.current_password}
                    onChange={(e) => setSaPassForm({ ...saPassForm, current_password: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">New Password (min 6) *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={saPassForm.new_password}
                    onChange={(e) => setSaPassForm({ ...saPassForm, new_password: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white cursor-pointer">
                  <KeyRound className="w-3.5 h-3.5" /> Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ShopDetailModal
        open={detailOpen}
        loading={detailLoading}
        error={detailError}
        detail={detailData}
        onClose={() => setDetailOpen(false)}
        onUpdatePlan={handleUpdateShopPlan}
        planBusy={planBusy}
      />
    </div>
  );
}
