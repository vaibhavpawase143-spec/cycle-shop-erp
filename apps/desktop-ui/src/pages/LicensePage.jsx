import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  KeyRound,
  Laptop,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';

const TABS = [
  { id: 'current', label: 'Current Plan & Limits' },
  { id: 'activate', label: 'Activate / Renew License Key' },
  { id: 'history', label: 'License & Renewal History' },
];

const PLAN_CARDS = [
  { plan: 'MONTHLY', title: 'Monthly', duration: '30 Days', users: 10, devices: 5, price: '₹999/mo' },
  { plan: 'QUARTERLY', title: 'Quarterly', duration: '90 Days', users: 10, devices: 5, price: '₹2,699/qtr' },
  { plan: 'YEARLY', title: 'Yearly (Popular)', duration: '365 Days', users: 10, devices: 5, price: '₹8,999/yr' },
  { plan: 'MULTI_YEAR', title: 'Multi-Year', duration: '3 Years', users: 15, devices: 8, price: '₹22,999' },
];

function LicenseContent() {
  const [activeTab, setActiveTab] = useState('current');
  const [data, setData] = useState(null);
  const [licenseKey, setLicenseKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadLicense() {
    try {
      const res = await apiClient.get('/licenses/current');
      setData(res.data);
      window.dispatchEvent(new Event('cyclepro:license-updated'));
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to load license info');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLicense();
  }, []);

  async function handleSimulateExpiry() {
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiClient.post('/licenses/simulate-expiry');
      await loadLicense();
      notify(
        'success',
        `License status toggled to ${res.data.license.status}.`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to toggle simulated expiry');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleValidateOffline() {
    try {
      const res = await apiClient.post('/licenses/validate-offline');
      await loadLicense();
      notify(
        res.data.valid ? 'success' : 'error',
        res.data.valid
          ? 'Offline HMAC-SHA256 license signature verified.'
          : 'Offline license validation failed or expired.'
      );
    } catch (err) {
      notify('error', 'Offline validation failed');
    }
  }

  async function handleActivate(e) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiClient.post('/licenses/activate', {
        license_key: licenseKey.trim().toUpperCase(),
      });
      setLicenseKey('');
      await loadLicense();
      setActiveTab('current');
      notify(
        'success',
        `License ${res.data.license.license_key} (${res.data.license.plan_type}) activated!`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'License activation failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="text-sm text-slate-500 py-8">Loading license details...</div>;
  }

  const lic = data?.license;
  const maxUsers = lic?.max_users || 3;
  const maxDevices = lic?.max_devices || 2;
  const userPct = Math.min(100, Math.round(((data?.active_users_count || 0) / maxUsers) * 100));
  const devPct = Math.min(100, Math.round(((data?.active_devices_count || 0) / maxDevices) * 100));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">License &amp; Plan Management</h2>
          <p className="text-sm text-slate-500">
            7-day trial, offline-signed license keys, Read-Only expiry protection &amp; user/device seat limits.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={handleSimulateExpiry}
            className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
          >
            {data?.is_read_only ? 'Restore Active Trial (QA)' : 'Simulate Expiry (QA)'}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('activate')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            Activate License Key
          </button>
        </div>
      </div>

      {feedback.text && (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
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

      {/* 3 Clean Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-semibold border-b-2 transition cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#0F3D91] text-[#0F3D91]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Current Plan & Limits */}
      {activeTab === 'current' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">Active Plan</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    data?.is_read_only
                      ? 'bg-red-100 text-red-700'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {data?.is_read_only ? 'EXPIRED_READ_ONLY' : lic?.status || 'ACTIVE'}
                </span>
              </div>
              <p className="text-2xl font-bold text-[#0F3D91]">{lic?.plan_type || 'TRIAL_7D'}</p>
              <p className="font-mono text-xs text-slate-600">{lic?.license_key}</p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-500">
                <Clock className="w-4 h-4 text-[#0F3D91]" />
                Validity &amp; Expiry
              </div>
              <p className="text-2xl font-bold text-slate-900">
                {data?.days_remaining ?? 0} Day(s) Remaining
              </p>
              <p className="text-xs text-slate-500">
                Expires:{' '}
                {lic?.effective_expiry
                  ? new Date(lic.effective_expiry).toLocaleDateString()
                  : '—'}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Offline Token Status
              </div>
              <p className="text-sm font-bold text-slate-900">
                {data?.offline_token_valid
                  ? 'HMAC-SHA256 Token Verified'
                  : 'Trial / Unsigned Local Mode'}
              </p>
              <button
                type="button"
                onClick={handleValidateOffline}
                className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Validate Offline Now
              </button>
            </div>
          </div>

          {/* User & Device Seats */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#0F3D91]" /> User Seats
                </span>
                <span>
                  {data?.active_users_count || 0} / {maxUsers}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-[#0F3D91] rounded-full"
                  style={{ width: `${userPct}%` }}
                />
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Laptop className="w-4 h-4 text-[#0F3D91]" /> Active Device Seats
                </span>
                <span>
                  {data?.active_devices_count || 0} / {maxDevices}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full"
                  style={{ width: `${devPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Activate / Renew License Key */}
      {activeTab === 'activate' && (
        <div className="space-y-6">
          <form
            onSubmit={handleActivate}
            className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 max-w-xl"
          >
            <h3 className="text-base font-bold text-slate-900">Enter License Key</h3>
            <input
              type="text"
              required
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
              placeholder="CPRO-YEAR-2026-3001"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider"
            />
            <div className="flex flex-wrap gap-1.5">
              {(data?.available_test_keys || []).map((k) => (
                <button
                  key={k.license_key}
                  type="button"
                  onClick={() => setLicenseKey(k.license_key)}
                  className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-1 text-[11px] font-mono font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                >
                  {k.license_key} ({k.plan_type})
                </button>
              ))}
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#0F3D91] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Activating...' : 'Activate License Key'}
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {PLAN_CARDS.map((p) => (
              <div key={p.plan} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-slate-900 text-sm">{p.title}</p>
                  <Sparkles className="w-4 h-4 text-[#0F3D91]" />
                </div>
                <p className="text-xl font-bold text-[#0F3D91]">{p.price}</p>
                <p className="text-xs text-slate-600">
                  {p.duration} &bull; {p.users} Users &bull; {p.devices} Devices
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: License & Renewal History */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">License Key</th>
                <th className="px-4 py-3">Plan &amp; Duration</th>
                <th className="px-4 py-3">Expiry</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.history || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    Initial 7-day trial active. Paid renewals will appear here.
                  </td>
                </tr>
              ) : (
                data.history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3">{new Date(h.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3 font-mono font-bold text-[#0F3D91]">{h.license_key}</td>
                    <td className="px-4 py-3">
                      {h.plan_type} ({h.duration_days} days)
                    </td>
                    <td className="px-4 py-3">{new Date(h.expiry_date).toLocaleDateString()}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-700">{h.action}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function LicensePage() {
  return (
    <AppShell>
      {() => <LicenseContent />}
    </AppShell>
  );
}
