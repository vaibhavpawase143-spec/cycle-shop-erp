import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Laptop,
  Mail,
  MessageCircle,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';
import { setStoredToken } from '../utils/authStorage';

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

function LicenseContent({ reloadProfile }) {
  const { language } = useLanguage();
  const navigate = useNavigate();
  const s = REMAINING_STRINGS[language].license;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const [activeTab, setActiveTab] = useState('current');
  const [postConvertChoiceOpen, setPostConvertChoiceOpen] = useState(false);
  const [data, setData] = useState(null);
  const [licenseKey, setLicenseKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [closureModalOpen, setClosureModalOpen] = useState(false);
  const [closureReason, setClosureReason] = useState('');
  const [closureSubmitting, setClosureSubmitting] = useState(false);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertForm, setConvertForm] = useState({
    shop_name: '',
    owner_name: '',
    phone: '',
    owner_email: '',
    city: 'Pune',
    state: 'Maharashtra',
    gst_status: 'Regular',
    gstin: '',
  });
  const [converting, setConverting] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [emailVerificationToken, setEmailVerificationToken] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [convertOtpFeedback, setConvertOtpFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    if (otpCooldown <= 0) return undefined;
    const t = setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [otpCooldown]);

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadLicense() {
    try {
      const res = await apiClient.get('/licenses/current');
      setData(res.data);
      window.dispatchEvent(new Event('cyclepro:license-updated'));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load license info"));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLicense();
  }, []);

  function handleCopyShopCode() {
    if (!data?.shop_code) return;
    navigator.clipboard?.writeText(data.shop_code);
    notify('success', tr('Shop Code {{code}} copied to clipboard.', { code: data.shop_code }));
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
      notify('error', tr("Offline validation failed"));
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
        tr('License {{key}} ({{plan}}) activated!', {
          key: res.data.license.license_key,
          plan: res.data.license.plan_type,
        })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("License activation failed"));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="text-sm text-slate-500 py-8">{tr("Loading license details...")}</div>;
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
          <h2 className="text-2xl font-bold text-slate-900">{s.title}</h2>
          <p className="text-sm text-slate-500">{tr("7-day trial, offline-signed license keys, Read-Only expiry protection & user/device seat limits.")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setClosureModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
          >
            <ShieldAlert className="w-4 h-4" />{tr("Request Shop Closure")}</button>
          <button
            type="button"
            onClick={() => setActiveTab('activate')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />{tr("Activate License Key")}</button>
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

      {data?.account_type === 'TRIAL_DEMO' && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-indigo-950">{tr("Free Trial — Demo Company Mode")}</p>
            <p className="text-xs text-indigo-800">{tr("You are exploring a pre-seeded Demo Showroom. Convert to your Actual Registered Shop or activate a License Key anytime.")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setConvertModalOpen(true)}
              className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >{tr("Register Actual Shop")}</button>
            <button
              type="button"
              onClick={() => setActiveTab('activate')}
              className="rounded-lg border border-indigo-300 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
            >{tr("Activate License Key")}</button>
          </div>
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
            {tr(tab.label)}
          </button>
        ))}
      </div>

      {/* TAB 1: Current Plan & Limits */}
      {activeTab === 'current' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">{tr("Active Plan")}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    data?.is_read_only
                      ? 'bg-red-100 text-red-700'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {tr(data?.is_read_only ? 'EXPIRED_READ_ONLY' : lic?.status || 'ACTIVE')}
                </span>
              </div>
              <p className="text-2xl font-bold text-[#0F3D91]">{lic?.plan_type || tr("TRIAL_7D")}</p>
              <p className="font-mono text-xs text-slate-600">{lic?.license_key}</p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-500">
                <Clock className="w-4 h-4 text-[#0F3D91]" />{tr("Validity & Expiry")}</div>
              <p className="text-2xl font-bold text-slate-900">
                {data?.days_remaining ?? 0}{tr("Day(s) Remaining")}</p>
              <p className="text-xs text-slate-500">{tr("Expires:")}{' '}
                {lic?.effective_expiry
                  ? new Date(lic.effective_expiry).toLocaleDateString()
                  : '—'}
              </p>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase text-slate-500">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />{tr("Offline Token Status")}</div>
              <p className="text-sm font-bold text-slate-900">
                {data?.offline_token_valid
                  ? tr("HMAC-SHA256 Token Verified")
                  : tr("Trial / Unsigned Local Mode")}
              </p>
              <button
                type="button"
                onClick={handleValidateOffline}
                className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >{tr("Validate Offline Now")}</button>
            </div>
          </div>

          {/* User & Device Seats */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#0F3D91]" />{tr("User Seats")}</span>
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
                  <Laptop className="w-4 h-4 text-[#0F3D91]" />{tr("Active Device Seats")}</span>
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
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-blue-50/70 rounded-xl border border-blue-200 p-6 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">{tr("How to Activate / Renew")}</h3>
                <p className="mt-1 text-xs text-slate-600">{tr("Share your Shop Code with the CyclePro Super Admin to purchase a plan and receive your single-use License Key.")}</p>
              </div>

              <div className="rounded-lg bg-white border border-blue-200 p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500">{tr("Your Shop Code")}</p>
                  <p className="font-mono text-base font-bold text-[#0F3D91]">
                    {data?.shop_code || '—'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyShopCode}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />{tr("Copy Shop Code")}</button>
              </div>

              <div className="rounded-lg bg-white border border-slate-200 p-3.5 space-y-2 text-xs text-slate-700">
                <p className="font-semibold text-slate-900">{tr("Call / WhatsApp Admin to purchase & receive your License Key:")}</p>
                <div className="flex flex-wrap gap-4 pt-1">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Phone className="w-3.5 h-3.5 text-[#0F3D91]" />
                    {data?.support_phone || '+91 96993 53648, +91 96042 31760, +91 76660 84107'}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />{tr("WhatsApp:")}{data?.support_whatsapp || '+91 96993 53648, +91 96042 31760, +91 76660 84107'}
                  </span>
                </div>
              </div>
            </div>

            <form
              onSubmit={handleActivate}
              className="bg-white rounded-xl border border-slate-200 p-6 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <h3 className="text-base font-bold text-slate-900">{tr("Enter License Key")}</h3>
                <p className="text-xs text-slate-500">{tr("Paste the")}<span className="font-mono">{tr("CPRO-XXXX-XXXX-XXXX")}</span>{tr("key provided by the CyclePro Super Admin.")}</p>
                <input
                  type="text"
                  required
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                  placeholder={tr("CPRO-XXXX-XXXX-XXXX")}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider focus:border-[#0F3D91] focus:outline-none"
                />
              </div>
              <div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#0F3D91] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? tr("Activating...") : tr("Activate License Key")}
                </button>
              </div>
            </form>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {PLAN_CARDS.map((p) => (
              <div key={p.plan} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-slate-900 text-sm">{p.title}</p>
                  <Sparkles className="w-4 h-4 text-[#0F3D91]" />
                </div>
                <p className="text-xl font-bold text-[#0F3D91]">{p.price}</p>
                <p className="text-xs text-slate-600">
                  {p.duration} &bull; {p.users} Users &bull; {p.devices}{tr("Devices")}</p>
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
                <th className="px-4 py-3">{tr("Date")}</th>
                <th className="px-4 py-3">{tr("License Key")}</th>
                <th className="px-4 py-3">{tr("Plan & Duration")}</th>
                <th className="px-4 py-3">{tr("Expiry")}</th>
                <th className="px-4 py-3">{tr("Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.history || []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">{tr("Initial 7-day trial active. Paid renewals will appear here.")}</td>
                </tr>
              ) : (
                data.history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-3">{new Date(h.created_at).toLocaleString()}</td>
                    <td className="px-4 py-3 font-mono font-bold text-[#0F3D91]">{h.license_key}</td>
                    <td className="px-4 py-3">
                      {h.plan_type} ({h.duration_days}{tr("days)")}</td>
                    <td className="px-4 py-3">{new Date(h.expiry_date).toLocaleDateString()}</td>
                    <td className="px-4 py-3 font-semibold text-emerald-700">{h.action}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {closureModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{tr("Request Shop Closure")}</h3>
                <p className="mt-1 text-xs text-slate-500">{tr("Submit a formal closure request to the CyclePro Platform Super Admin for governance review.")}</p>
              </div>
              <button
                type="button"
                onClick={() => setClosureModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!closureReason.trim()) {
                  notify('error', tr("Please enter a reason for shop closure."));
                  return;
                }
                setClosureSubmitting(true);
                try {
                  await apiClient.post('/auth/request-closure', { reason: closureReason.trim() });
                  setClosureModalOpen(false);
                  setClosureReason('');
                  notify('success', tr("Shop closure request submitted for Super Admin approval."));
                } catch (err) {
                  notify('error', err.response?.data?.message || tr("Failed to submit shop closure request."));
                } finally {
                  setClosureSubmitting(false);
                }
              }}
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{tr("Closure Reason")}<span className="text-red-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={closureReason}
                  onChange={(e) => setClosureReason(e.target.value)}
                  placeholder={tr("e.g., Consolidating showroom operations to a new entity")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClosureModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >{tr("Cancel")}</button>
                <button
                  type="submit"
                  disabled={closureSubmitting}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {closureSubmitting ? tr("Submitting...") : tr("Submit Closure Request")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {postConvertChoiceOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {tr("Shop Converted — Choose Data Option")}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {tr("All your existing demo/trial data has been preserved. Would you like to keep it or selectively clean test records?")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPostConvertChoiceOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setPostConvertChoiceOpen(false)}
                className="w-full rounded-lg bg-[#0F3D91] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                {tr("Keep existing demo data (Recommended)")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPostConvertChoiceOpen(false);
                  navigate('/security?tab=clean-data');
                }}
                className="w-full rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                {tr("Start fresh (Select data to clean...)")}
              </button>
            </div>
          </div>
        </div>
      )}

      {convertModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!emailVerificationToken) {
                setConvertOtpFeedback({ type: 'error', text: tr("Please verify the Owner Email Address before completing registration.") });
                return;
              }
              setConverting(true);
              setConvertOtpFeedback({ type: '', text: '' });
              try {
                const { data } = await apiClient.post('/auth/convert-trial-to-registered', {
                  ...convertForm,
                  email_verification_token: emailVerificationToken,
                });
                if (data?.token) {
                  setStoredToken(data.token);
                }
                setConvertModalOpen(false);
                setPostConvertChoiceOpen(true);
                await loadLicense();
                if (typeof reloadProfile === 'function') await reloadProfile();
                notify('success', tr("Your shop has been verified and converted to an Actual Registered Shop!"));
              } catch (err) {
                setConvertOtpFeedback({ type: 'error', text: err.response?.data?.error || 'Failed to register shop' });
              } finally {
                setConverting(false);
              }
            }}
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">{tr("Register Actual Shop")}</h3>
                <p className="text-[11px] text-slate-500">{tr("Verify your Owner Email via 6-digit OTP to complete registration.")}</p>
              </div>
              <button type="button" onClick={() => setConvertModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {convertOtpFeedback.text && (
              <div
                className={`flex items-center gap-2 rounded-lg border p-2.5 text-xs ${
                  convertOtpFeedback.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                }`}
              >
                {convertOtpFeedback.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{convertOtpFeedback.text}</span>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{tr("Shop Name *")}</label>
              <input
                type="text"
                required
                value={convertForm.shop_name}
                onChange={(e) => setConvertForm({ ...convertForm, shop_name: e.target.value })}
                placeholder={tr("e.g. Patil Cycle Showroom")}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Owner Name *")}</label>
                <input
                  type="text"
                  required
                  value={convertForm.owner_name}
                  onChange={(e) => setConvertForm({ ...convertForm, owner_name: e.target.value })}
                  placeholder={tr("e.g. Rajesh Patil")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Mobile Number *")}</label>
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={convertForm.phone}
                  onChange={(e) => setConvertForm({ ...convertForm, phone: e.target.value })}
                  placeholder={tr("10-digit mobile")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            {/* Owner Email + Send Verification OTP */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-semibold text-slate-700">{tr("Owner Email Address *")}</label>
                {emailVerificationToken && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="w-3 h-3" />{tr("Email Verified")}</span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="email"
                  required
                  value={convertForm.owner_email}
                  onChange={(e) => {
                    setConvertForm({ ...convertForm, owner_email: e.target.value });
                    if (emailVerificationToken || otpSent) {
                      setEmailVerificationToken('');
                      setOtpSent(false);
                      setOtpInput('');
                    }
                  }}
                  placeholder={tr("owner@yourshop.com")}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2"
                />
                <button
                  type="button"
                  disabled={otpSending || otpCooldown > 0 || !convertForm.owner_email.trim()}
                  onClick={async () => {
                    setOtpSending(true);
                    setConvertOtpFeedback({ type: '', text: '' });
                    try {
                      const res = await apiClient.post('/auth/send-email-otp', {
                        email: convertForm.owner_email.trim(),
                        purpose: 'SHOP_REGISTRATION',
                        shop_name: convertForm.shop_name.trim(),
                      });
                      setOtpSent(true);
                      setOtpCooldown(res.data?.cooldown_seconds || 60);
                      setConvertOtpFeedback({
                        type: res.data?.delivery_mode === 'LOCAL_CONSOLE' && !res.data?.dev_otp ? 'error' : 'success',
                        text: res.data?.dev_otp
                          ? tr('Verification code sent (Local Console OTP: {{otp}})', {
                              otp: res.data.dev_otp,
                            })
                          : res.data?.delivery_mode === 'LOCAL_CONSOLE'
                          ? tr('Verification email was not sent (SMTP not configured on local server).')
                          : tr('6-digit verification code sent to {{email}}', {
                              email: convertForm.owner_email.trim(),
                            }),
                      });
                    } catch (err) {
                      if (err.response?.data?.retry_after_seconds) {
                        setOtpCooldown(err.response.data.retry_after_seconds);
                      }
                      setConvertOtpFeedback({
                        type: 'error',
                        text: err.friendlyMessage || err.response?.data?.error || 'Failed to send verification OTP',
                      });
                    } finally {
                      setOtpSending(false);
                    }
                  }}
                  className="rounded-lg bg-[#0F3D91] px-3 py-2 font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {otpSending
                    ? tr("Sending...")
                    : otpCooldown > 0
                    ? tr('Resend ({{seconds}}s)', { seconds: otpCooldown })
                    : otpSent
                    ? tr("Resend OTP")
                    : tr("Send Verification OTP")}
                </button>
              </div>
            </div>

            {otpSent && !emailVerificationToken && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 space-y-2">
                <label className="block font-semibold text-slate-700">{tr("Enter 6-Digit Email OTP *")}</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                    placeholder={tr("6-digit OTP")}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono tracking-widest"
                  />
                  <button
                    type="button"
                    disabled={otpVerifying || otpInput.trim().length !== 6}
                    onClick={async () => {
                      setOtpVerifying(true);
                      setConvertOtpFeedback({ type: '', text: '' });
                      try {
                        const res = await apiClient.post('/auth/verify-email-otp', {
                          email: convertForm.owner_email.trim(),
                          purpose: 'SHOP_REGISTRATION',
                          otp: otpInput.trim(),
                        });
                        setEmailVerificationToken(res.data.email_verification_token);
                        setConvertOtpFeedback({
                          type: 'success',
                          text: tr("Email verified successfully! You can now complete shop registration."),
                        });
                      } catch (err) {
                        setConvertOtpFeedback({
                          type: 'error',
                          text: err.friendlyMessage || err.response?.data?.error || 'Invalid verification code',
                        });
                      } finally {
                        setOtpVerifying(false);
                      }
                    }}
                    className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    {otpVerifying ? tr("Verifying...") : tr("Verify Email")}
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("City")}</label>
                <input
                  type="text"
                  value={convertForm.city}
                  onChange={(e) => setConvertForm({ ...convertForm, city: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("State")}</label>
                <input
                  type="text"
                  value={convertForm.state}
                  onChange={(e) => setConvertForm({ ...convertForm, state: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("GST Status")}</label>
                <select
                  value={convertForm.gst_status}
                  onChange={(e) => setConvertForm({ ...convertForm, gst_status: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                >
                  <option value="Regular">{tr("Regular")}</option>
                  <option value="Composition">{tr("Composition")}</option>
                  <option value="Non-GST">{tr("Non-GST")}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("GSTIN (Optional)")}</label>
                <input
                  type="text"
                  maxLength={15}
                  value={convertForm.gstin}
                  onChange={(e) => setConvertForm({ ...convertForm, gstin: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConvertModalOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer">{tr("Cancel")}</button>
              <button
                type="submit"
                disabled={converting || !emailVerificationToken}
                className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                {converting ? tr("Saving...") : tr("Complete Shop Registration")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function LicensePage() {
  return (
    <AppShell>
      {({ reloadProfile }) => <LicenseContent reloadProfile={reloadProfile} />}
    </AppShell>
  );
}
