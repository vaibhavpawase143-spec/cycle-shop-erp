import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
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

const STEPS = ['Owner & OTP', 'Shop & GST', 'Free Trial', 'Ready'];

export default function RegisterWizardPage() {
  const { language } = useLanguage();
  const { setSessionToken } = useAuth();
  const s = REMAINING_STRINGS[language].register;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Step 1
  const [ownerName, setOwnerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);

  // Step 2
  const [shopName, setShopName] = useState('');
  const [shopType, setShopType] = useState('Retail');
  const [gstStatus, setGstStatus] = useState('Regular');
  const [gstin, setGstin] = useState('');
  const [state, setState] = useState('Maharashtra');
  const [password, setPassword] = useState('');

  // Step 4
  const [registeredShop, setRegisteredShop] = useState(null);

  useEffect(() => {
    if (step !== 4) return undefined;
    const timer = setTimeout(() => {
      navigate('/dashboard', { replace: true });
    }, 3000);
    return () => clearTimeout(timer);
  }, [step, navigate]);

  async function handleSendOtp() {
    setError('');
    setLoading(true);
    try {
      await apiClient.post('/auth/send-otp', { mobile: mobile.trim() });
      setOtpSent(true);
    } catch (err) {
      setError(err.response?.data?.error || tr("Failed to send OTP"));
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp() {
    setError('');
    setLoading(true);
    try {
      await apiClient.post('/auth/verify-otp', {
        mobile: mobile.trim(),
        otp: otp.trim(),
      });
      setOtpVerified(true);
    } catch (err) {
      setError(err.response?.data?.error || tr("Invalid OTP"));
    } finally {
      setLoading(false);
    }
  }

  function handleStep1Next(e) {
    e.preventDefault();
    setError('');
    if (!ownerName.trim()) {
      setError(tr("Please enter Owner Name"));
      return;
    }
    if (!otpVerified) {
      setError(tr("Please verify your mobile number with OTP (123456)"));
      return;
    }
    setStep(2);
  }

  function handleStep2Next(e) {
    e.preventDefault();
    setError('');
    if (!shopName.trim()) {
      setError(tr("Please enter Shop Name"));
      return;
    }
    if (gstStatus !== 'Non-GST' && gstin.trim().length !== 15) {
      setError(tr("Please enter a valid 15-digit GSTIN"));
      return;
    }
    if (password.length < 6) {
      setError(tr("Password must be at least 6 characters"));
      return;
    }
    setStep(3);
  }

  async function handleActivateTrial() {
    setError('');
    setLoading(true);
    try {
      const { data } = await apiClient.post('/auth/register', {
        ownerName: ownerName.trim(),
        mobile: mobile.trim(),
        shopName: shopName.trim(),
        shopType,
        gstStatus,
        gstin: gstStatus === 'Non-GST' ? '' : gstin.trim().toUpperCase(),
        state,
        password,
      });
      setSessionToken(data.token, data);
      setRegisteredShop(data.shop);
      setStep(4);
    } catch (err) {
      setError(err.response?.data?.error || tr("Registration failed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title={language === 'mr' ? s.title : 'Register Your Cycle Shop'}
      subtitle={language === 'mr' ? s.subtitle : 'Set up your shop, GST firm, and 7-day free trial in 4 quick steps.'}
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
                  ? ['मालक आणि OTP', 'दुकान आणि GST', 'मोफत चाचणी', 'तयार'][idx]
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

      {/* STEP 1: Owner & OTP */}
      {step === 1 && (
        <form onSubmit={handleStep1Next} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{tr("Owner Full Name")}</label>
            <input
              type="text"
              required
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder={tr("e.g. Rajesh Pawar")}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{tr("Mobile Number")}</label>
            <div className="flex gap-2">
              <input
                type="tel"
                required
                maxLength={10}
                disabled={otpVerified}
                value={mobile}
                onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
                placeholder={tr("10-digit mobile number")}
                className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none disabled:bg-slate-100"
              />
              <button
                type="button"
                disabled={loading || otpVerified || mobile.length !== 10}
                onClick={handleSendOtp}
                className="rounded-lg border border-[#0F3D91] px-3.5 py-2.5 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
              >
                {otpSent ? tr("Resend OTP") : tr("Send OTP")}
              </button>
            </div>
          </div>

          {otpSent && !otpVerified && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{tr("Enter OTP")}<span className="text-xs text-slate-400">{tr("(use 123456)")}</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder={tr("123456")}
                  className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm tracking-widest focus:border-[#0F3D91] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={loading || otp.length !== 6}
                  onClick={handleVerifyOtp}
                  className="rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >{tr("Verify OTP")}</button>
              </div>
            </div>
          )}

          {otpVerified && (
            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />{tr("Mobile number verified")}</div>
          )}

          <button
            type="submit"
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >{tr("Continue to Shop Details")}<ArrowRight className="w-4 h-4" />
          </button>
        </form>
      )}

      {/* STEP 2: Shop & GST */}
      {step === 2 && (
        <form onSubmit={handleStep2Next} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{tr("Shop Name")}</label>
            <input
              type="text"
              required
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder={tr("e.g. Pawar Cycle Works")}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{tr("Shop Type")}</label>
              <select
                value={shopType}
                onChange={(e) => setShopType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
              >
                <option value="Retail">{tr("Retail")}</option>
                <option value="Wholesale">{tr("Wholesale")}</option>
                <option value="Both">{tr("Both")}</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{tr("GST Status")}</label>
              <select
                value={gstStatus}
                onChange={(e) => setGstStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
              >
                <option value="Regular">{tr("Regular")}</option>
                <option value="Composition">{tr("Composition")}</option>
                <option value="Non-GST">{tr("Non-GST")}</option>
              </select>
            </div>
          </div>

          {gstStatus !== 'Non-GST' && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">{tr("15-Digit GSTIN")}</label>
              <input
                type="text"
                required
                maxLength={15}
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder={tr("27AABCP1234F1Z5")}
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm uppercase focus:border-[#0F3D91] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{tr("State")}</label>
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

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{tr("Account Password")}</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tr("Minimum 6 characters")}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none"
            />
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />{tr("Back")}</button>
            <button
              type="submit"
              className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >{tr("Review & Activate Trial")}<ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* STEP 3: 7-Day Free Trial */}
      {step === 3 && (
        <div className="space-y-5">
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[#0F3D91] font-semibold text-sm">
              <Sparkles className="w-4 h-4" />{tr("7-Day Full-Access Free Trial")}</div>
            <p className="text-xs text-slate-600 leading-relaxed">{tr("Your shop")}<strong>{shopName}</strong> ({shopType}, {gstStatus}{tr(") in")}{' '}
              <strong>{state}</strong>{tr("will be provisioned with its own isolated database workspace, default legal firm, and cash counter.")}</p>
            <ul className="text-xs text-slate-700 space-y-1 pt-1 list-disc list-inside">
              <li>{tr("Complete Bicycles & E-Cycles inventory (Frame & Battery tracking)")}</li>
              <li>{tr("GST & Non-GST POS billing with ACID double-sell protection")}</li>
              <li>{tr("Offline-first local PostgreSQL + Cloud sync queue")}</li>
            </ul>
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              disabled={loading}
              onClick={() => setStep(2)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />{tr("Back")}</button>
            <button
              type="button"
              disabled={loading}
              onClick={handleActivateTrial}
              className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
            >
              {loading ? tr("Creating Shop Workspace...") : tr("Activate 7-Day Free Trial")}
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
            <h3 className="text-xl font-bold text-slate-900">{tr("Your Shop is Ready!")}</h3>
            <p className="text-sm text-slate-600 mt-1">
              {tr('{{name}} has been onboarded with a 7-day free trial.', {
                name: registeredShop?.name,
              })}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs uppercase tracking-wider text-slate-500 font-medium">{tr("Generated Shop Code")}</p>
            <p className="text-2xl font-bold text-[#0F3D91] mt-1 tracking-wide">
              {registeredShop?.shop_code}
            </p>
          </div>

          <p className="text-xs text-slate-500">{tr("Redirecting to dashboard...")}</p>

          <button
            type="button"
            onClick={() => navigate('/dashboard', { replace: true })}
            className="w-full rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >{tr("Go to Dashboard Now")}</button>
        </div>
      )}

      {step < 4 && (
        <p className="mt-6 text-center text-sm text-slate-600">{tr("Already registered?")}{' '}
          <Link to="/login" className="font-semibold text-[#0F3D91] hover:underline">{tr("Sign in")}</Link>
        </p>
      )}
    </AuthLayout>
  );
}
