import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  KeyRound,
  Mail,
  Sparkles,
  Store,
} from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_REGEX = /^[6-9]\d{9}$/;

export default function RegisterWizardPage() {
  const { language } = useLanguage();
  const { authUser, setSessionToken, refreshSession } = useAuth();
  const [searchParams] = useSearchParams();
  const s = REMAINING_STRINGS[language].register;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const navigate = useNavigate();

  const isTrialSession = Boolean(authUser?.active_shop?.account_type === 'TRIAL_DEMO');
  const isUpgradeMode = searchParams.get('mode') === 'upgrade' || isTrialSession;

  const STEPS = isUpgradeMode
    ? ['Owner & OTP', 'Shop & GST', 'Activate Plan', 'Ready']
    : ['Owner & OTP', 'Shop & GST', 'Plan / Trial', 'Ready'];

  const [step, setStep] = useState(1);
  const [error, setError] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [loading, setLoading] = useState(false);

  // Step 1: EXACT order -> 1. Owner Full Name, 2. Email Address + OTP, 3. Mobile Number (plain)
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [emailVerificationToken, setEmailVerificationToken] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [mobile, setMobile] = useState('');

  // Step 2: Shop & GST
  const [shopName, setShopName] = useState('');
  const [shopType, setShopType] = useState('Retail');
  const [gstStatus, setGstStatus] = useState('Regular');
  const [gstin, setGstin] = useState('');
  const [state, setState] = useState('Maharashtra');
  const [password, setPassword] = useState('');

  // Step 3: Plan / License Key
  const [planChoice, setPlanChoice] = useState(isUpgradeMode ? 'LICENSE' : 'LICENSE'); // 'LICENSE' | 'TRIAL'
  const [licenseKey, setLicenseKey] = useState('');

  // Step 4: Ready
  const [registeredShop, setRegisteredShop] = useState(null);
  const [activatedPlan, setActivatedPlan] = useState(null);

  useEffect(() => {
    if (isUpgradeMode && authUser) {
      const u = authUser.user || {};
      const sh = authUser.active_shop || {};
      if (!ownerName && u.full_name) setOwnerName(u.full_name);
      if (!email && (sh.owner_email || u.email)) setEmail(sh.owner_email || u.email || '');
      if (!mobile && (sh.phone || u.phone)) setMobile(String(sh.phone || u.phone || '').replace(/\D/g, '').slice(-10));
      if (!shopName && sh.name) setShopName(sh.name === 'Demo Cycle Mart' ? '' : sh.name);
      if (sh.state) setState(sh.state);
      if (sh.gst_status) setGstStatus(sh.gst_status);
      if (sh.gstin) setGstin(sh.gstin);
    }
  }, [isUpgradeMode, authUser]);

  useEffect(() => {
    if (otpCooldown <= 0) return undefined;
    const t = setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [otpCooldown]);

  useEffect(() => {
    if (step !== 4 || isUpgradeMode) return undefined;
    const timer = setTimeout(() => {
      navigate('/dashboard', { replace: true });
    }, 3500);
    return () => clearTimeout(timer);
  }, [step, isUpgradeMode, navigate]);

  async function handleSendEmailOtp() {
    setError('');
    setOtpInfo('');
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError(tr('Please enter a valid email address.'));
      return;
    }
    setLoading(true);
    try {
      const { data } = await apiClient.post('/auth/send-email-otp', {
        email: cleanEmail,
        purpose: 'SHOP_REGISTRATION',
        shop_name: shopName.trim(),
      });
      setOtpSent(true);
      setOtpCooldown(data.cooldown_seconds || 60);
      if (data.delivery_mode === 'LOCAL_CONSOLE' && data.dev_otp) {
        setOtpInfo(`Dev mode (SMTP not configured): check server logs or use code ${data.dev_otp}`);
      } else if (data.delivery_mode === 'LOCAL_CONSOLE') {
        setOtpInfo('Local console mode: verification email was not sent (SMTP not configured).');
      } else {
        setOtpInfo(`Verification code sent to ${cleanEmail}`);
      }
    } catch (err) {
      setError(err.friendlyMessage || err.response?.data?.error || tr('Failed to send email OTP'));
      if (err.response?.data?.retry_after_seconds) {
        setOtpCooldown(err.response.data.retry_after_seconds);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyEmailOtp() {
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    if (otp.trim().length !== 6) {
      setError(tr('Enter the 6-digit verification code sent to your email.'));
      return;
    }
    setLoading(true);
    try {
      const { data } = await apiClient.post('/auth/verify-email-otp', {
        email: cleanEmail,
        purpose: 'SHOP_REGISTRATION',
        otp: otp.trim(),
      });
      setEmailVerificationToken(data.email_verification_token || '');
      setOtpInfo('');
    } catch (err) {
      setError(err.friendlyMessage || err.response?.data?.error || tr('Invalid or expired OTP'));
    } finally {
      setLoading(false);
    }
  }

  function handleStep1Next(e) {
    e.preventDefault();
    setError('');
    if (!ownerName.trim()) {
      setError(tr('Please enter Owner Full Name'));
      return;
    }
    if (!EMAIL_REGEX.test(email.trim().toLowerCase())) {
      setError(tr('Please enter a valid Email Address'));
      return;
    }
    if (!emailVerificationToken) {
      setError(tr('Please verify your Email Address with the 6-digit OTP first'));
      return;
    }
    if (!MOBILE_REGEX.test(mobile.trim())) {
      setError(tr('Please enter a valid 10-digit Indian mobile number'));
      return;
    }
    setStep(2);
  }

  function handleStep2Next(e) {
    e.preventDefault();
    setError('');
    if (!shopName.trim()) {
      setError(tr('Please enter Shop Name'));
      return;
    }
    if (gstStatus !== 'Non-GST' && gstin.trim().length !== 15) {
      setError(tr('Please enter a valid 15-digit GSTIN'));
      return;
    }
    if (!isUpgradeMode && password.length < 6) {
      setError(tr('Password must be at least 6 characters'));
      return;
    }
    setStep(3);
  }

  async function handleCompleteOnboarding(selectedChoice) {
    setError('');
    const cleanKey = licenseKey.trim().toUpperCase();
    if (selectedChoice === 'LICENSE' && !/^CPRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(cleanKey)) {
      setError(tr('Enter a valid License Key (CPRO-XXXX-XXXX-XXXX) or choose 7-Day Free Trial.'));
      return;
    }

    setLoading(true);
    try {
      if (isUpgradeMode) {
        const { data } = await apiClient.post('/auth/convert-trial-to-registered', {
          shop_name: shopName.trim(),
          owner_name: ownerName.trim(),
          owner_email: email.trim().toLowerCase(),
          email_verification_token: emailVerificationToken,
          phone: mobile.trim(),
          state,
          gst_status: gstStatus,
          gstin: gstStatus === 'Non-GST' ? '' : gstin.trim().toUpperCase(),
        });
        if (cleanKey) {
          const licRes = await apiClient.post('/licenses/activate', { license_key: cleanKey });
          setActivatedPlan(licRes.data?.license?.plan_type || 'ACTIVE');
        }
        await refreshSession();
        window.dispatchEvent(new Event('cyclepro:license-updated'));
        setRegisteredShop(data.shop);
        setStep(4);
      } else {
        const { data } = await apiClient.post('/auth/register', {
          ownerName: ownerName.trim(),
          ownerEmail: email.trim().toLowerCase(),
          email_verification_token: emailVerificationToken,
          mobile: mobile.trim(),
          shopName: shopName.trim(),
          shopType,
          gstStatus,
          gstin: gstStatus === 'Non-GST' ? '' : gstin.trim().toUpperCase(),
          state,
          password,
          ...(selectedChoice === 'LICENSE' ? { license_key: cleanKey } : {}),
        });
        setSessionToken(data.token, data);
        setRegisteredShop(data.shop);
        setActivatedPlan(selectedChoice === 'LICENSE' ? data.license?.plan_type || 'ACTIVE' : 'TRIAL_7D');
        setStep(4);
      }
    } catch (err) {
      setError(err.response?.data?.error || tr('Registration failed'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title={
        isUpgradeMode
          ? tr('Register Actual Shop & Activate')
          : language === 'mr'
          ? s.title
          : 'Register Your Cycle Shop'
      }
      subtitle={
        isUpgradeMode
          ? 'Upgrade your trial workspace into a registered shop — all existing stock, bills, and masters are preserved.'
          : 'Set up your shop, GST firm, and plan in 4 quick steps.'
      }
    >
      {/* Stepper */}
      <div className="mb-6 flex items-center justify-between gap-2">
        {STEPS.map((label, idx) => {
          const num = idx + 1;
          const active = step === num;
          const done = step > num;
          return (
            <div key={label} className="flex-1 flex flex-col items-center text-center">
              <div
                className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center ${
                  done
                    ? 'bg-emerald-600 text-white'
                    : active
                    ? 'bg-[#0F3D91] text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {done ? '✓' : num}
              </div>
              <span
                className={`mt-1 text-[11px] font-medium ${
                  active ? 'text-[#0F3D91]' : 'text-slate-500'
                }`}
              >
                {language === 'mr'
                  ? ['मालक आणि OTP', 'दुकान आणि GST', 'प्लॅन / चाचणी', 'तयार'][idx]
                  : label}
              </span>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* STEP 1: Owner & OTP (EXACT ORDER: 1. Full Name, 2. Email + OTP, 3. Mobile Number) */}
      {step === 1 && (
        <form onSubmit={handleStep1Next} className="space-y-4">
          {/* 1. Owner Full Name */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {tr('Owner Full Name')} <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder={tr('e.g. Rajesh Pawar')}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none"
            />
          </div>

          {/* 2. Email Address + Send OTP */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-slate-700">
                {tr('Email Address')} <span className="text-red-500">*</span>
              </label>
              {emailVerificationToken && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3 h-3" /> {tr('Email Verified')}
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="email"
                required
                disabled={Boolean(emailVerificationToken)}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailVerificationToken || otpSent) {
                    setEmailVerificationToken('');
                    setOtpSent(false);
                    setOtp('');
                  }
                }}
                placeholder="owner@cycleshop.in"
                className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none disabled:bg-slate-100"
              />
              <button
                type="button"
                disabled={loading || Boolean(emailVerificationToken) || otpCooldown > 0 || !EMAIL_REGEX.test(email.trim())}
                onClick={handleSendEmailOtp}
                className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] px-3.5 py-2.5 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Mail className="w-3.5 h-3.5" />
                {otpCooldown > 0 ? `${otpCooldown}s` : otpSent ? tr('Resend OTP') : tr('Send OTP')}
              </button>
            </div>
            {otpInfo && (
              <p className="mt-1.5 text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-md px-2.5 py-1.5">
                {otpInfo}
              </p>
            )}
          </div>

          {otpSent && !emailVerificationToken && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {tr('Enter 6-Digit Email OTP')} <span className="text-red-500">*</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit OTP"
                  className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm tracking-widest font-mono focus:border-[#0F3D91] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={loading || otp.length !== 6}
                  onClick={handleVerifyEmailOtp}
                  className="rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {tr('Verify OTP')}
                </button>
              </div>
            </div>
          )}

          {/* 3. Mobile Number (plain 10-digit Indian mobile input — NO OTP button) */}
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {tr('Mobile Number')} <span className="text-red-500">*</span>
            </label>
            <input
              type="tel"
              required
              maxLength={10}
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
              placeholder={tr('10-digit mobile number')}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={!ownerName.trim() || !emailVerificationToken || !MOBILE_REGEX.test(mobile.trim())}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
          >
            {tr('Continue to Shop Details')}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* STEP 2: Shop & GST */}
      {step === 2 && (
        <form onSubmit={handleStep2Next} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              {tr('Shop Name')} <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder={tr('e.g. Pawar Cycle Works')}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{tr('Shop Type')}</label>
              <select
                value={shopType}
                onChange={(e) => setShopType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
              >
                <option value="Retail">{tr('Retail')}</option>
                <option value="Wholesale">{tr('Wholesale')}</option>
                <option value="Both">{tr('Both')}</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{tr('GST Status')}</label>
              <select
                value={gstStatus}
                onChange={(e) => setGstStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
              >
                <option value="Regular">{tr('Regular')}</option>
                <option value="Composition">{tr('Composition')}</option>
                <option value="Non-GST">{tr('Non-GST')}</option>
              </select>
            </div>
          </div>

          {gstStatus !== 'Non-GST' && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{tr('15-Digit GSTIN')}</label>
              <input
                type="text"
                required
                maxLength={15}
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder={tr('27AABCP1234F1Z5')}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase focus:border-[#0F3D91] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{tr('State')}</label>
            <select
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          {!isUpgradeMode && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {tr('Account Password')} <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={tr('Minimum 6 characters')}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none"
              />
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              {tr('Back')}
            </button>
            <button
              type="submit"
              className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              {isUpgradeMode ? 'Continue to Activate' : 'Continue to Plan / Trial'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* STEP 3: Plan / Trial (or Upgrade Activation) */}
      {step === 3 && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
            <strong className="text-slate-900">{shopName}</strong> ({shopType}, {gstStatus}) &bull;{' '}
            <strong>{state}</strong>
            {isUpgradeMode && (
              <p className="mt-1 text-emerald-700 font-medium">
                Your existing trial invoices, stock, frames, bulk quantities, and masters will be preserved.
              </p>
            )}
          </div>

          {/* License Key Option */}
          <div
            onClick={() => setPlanChoice('LICENSE')}
            className={`rounded-xl border p-4 space-y-2.5 cursor-pointer transition ${
              planChoice === 'LICENSE' || isUpgradeMode
                ? 'border-[#0F3D91] bg-blue-50/50'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-sm font-bold text-[#0F3D91]">
                <KeyRound className="w-4 h-4" /> Activate License Key
              </span>
              {!isUpgradeMode && (
                <input
                  type="radio"
                  checked={planChoice === 'LICENSE'}
                  onChange={() => setPlanChoice('LICENSE')}
                />
              )}
            </div>
            <p className="text-xs text-slate-600">
              {isUpgradeMode
                ? 'Enter your CyclePro license key to activate immediately (or leave blank to register first and activate later).'
                : 'Enter your CPRO-XXXX-XXXX-XXXX key to activate as a Registered Shop immediately (no trial banner).'}
            </p>
            <input
              type="text"
              value={licenseKey}
              onChange={(e) => {
                setPlanChoice('LICENSE');
                setLicenseKey(e.target.value.toUpperCase());
              }}
              placeholder="CPRO-YEAR-XXXX-XXXX"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono uppercase focus:border-[#0F3D91] focus:outline-none"
            />
          </div>

          {/* 7-Day Free Trial Option (ONLY for new signups, NEVER shown in Upgrade Mode) */}
          {!isUpgradeMode && (
            <div
              onClick={() => setPlanChoice('TRIAL')}
              className={`rounded-xl border p-4 space-y-1.5 cursor-pointer transition ${
                planChoice === 'TRIAL' ? 'border-indigo-500 bg-indigo-50/50' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-indigo-800">
                  <Sparkles className="w-4 h-4" /> Start 7-Day Free Trial
                </span>
                <input
                  type="radio"
                  checked={planChoice === 'TRIAL'}
                  onChange={() => setPlanChoice('TRIAL')}
                />
              </div>
              <p className="text-xs text-slate-600">
                Try CyclePro ERP with full GST billing, E-Cycle serial tracking &amp; offline PostgreSQL for 7 days.
              </p>
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              disabled={loading}
              onClick={() => setStep(2)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              {tr('Back')}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                handleCompleteOnboarding(
                  isUpgradeMode ? (licenseKey.trim() ? 'LICENSE' : 'CONVERT_ONLY') : planChoice
                )
              }
              className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
            >
              {loading
                ? 'Setting Up Shop...'
                : isUpgradeMode
                ? licenseKey.trim()
                  ? 'Register & Activate License'
                  : 'Complete Shop Registration'
                : planChoice === 'LICENSE'
                ? 'Register & Activate License'
                : 'Start 7-Day Free Trial'}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: Ready */}
      {step === 4 && (
        <div className="text-center space-y-4 py-3">
          <div className="mx-auto w-14 h-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <Store className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900">{tr('Your Shop is Ready!')}</h3>
            <p className="text-sm text-slate-600 mt-1">
              {activatedPlan && activatedPlan !== 'TRIAL_7D'
                ? `${registeredShop?.name || shopName} is now registered and licensed (${activatedPlan}).`
                : isUpgradeMode
                ? `${registeredShop?.name || shopName} has been upgraded while keeping all your existing data.`
                : `${registeredShop?.name || shopName} has been onboarded with a 7-day free trial.`}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs uppercase tracking-wider text-slate-500 font-medium">{tr('Generated Shop Code')}</p>
            <p className="text-2xl font-bold text-[#0F3D91] mt-1 tracking-wide">
              {registeredShop?.shop_code}
            </p>
          </div>

          {isUpgradeMode ? (
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => navigate('/dashboard', { replace: true })}
                className="w-full rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                Keep all trial data (Recommended) &rarr; Dashboard
              </button>
              <button
                type="button"
                onClick={() => navigate('/security?tab=clean-data', { replace: true })}
                className="w-full rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                Select trial/test data to clean...
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500">{tr('Redirecting to dashboard...')}</p>
              <button
                type="button"
                onClick={() => navigate('/dashboard', { replace: true })}
                className="w-full rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                {tr('Go to Dashboard Now')}
              </button>
            </>
          )}
        </div>
      )}

      {step < 4 && !isUpgradeMode && (
        <p className="mt-6 text-center text-sm text-slate-600">
          {tr('Already registered?')}{' '}
          <Link to="/login" className="font-semibold text-[#0F3D91] hover:underline">
            {tr('Sign in')}
          </Link>
        </p>
      )}
    </AuthLayout>
  );
}
