import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Mail, AlertCircle, ArrowRight, CheckCircle2, Sparkles, X } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';
import { playLoginWelcome } from '../utils/audioWelcome';

function getCachedAudioPreferences() {
  try {
    return JSON.parse(localStorage.getItem('cyclepro_settings_cache_v1') || '{}')?.shopSettings?.ux_preferences?.audio || {};
  } catch (_error) {
    return {};
  }
}

const REMEMBERED_EMAIL_KEY = 'cyclepro_remembered_email';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const { language } = useLanguage();
  const { setSessionToken } = useAuth();
  const s = REMAINING_STRINGS[language].login;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const navigate = useNavigate();
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem(REMEMBERED_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [rememberEmail, setRememberEmail] = useState(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBERED_EMAIL_KEY));
    } catch {
      return false;
    }
  });
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [trialLoading, setTrialLoading] = useState(false);
  const [error, setError] = useState('');

  // Forgot Password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState(1);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotMsg, setForgotMsg] = useState({ type: '', text: '' });
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotCooldown, setForgotCooldown] = useState(0);

  useEffect(() => {
    if (forgotCooldown <= 0) return undefined;
    const t = setInterval(() => {
      setForgotCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [forgotCooldown]);

  async function handleStartFreeTrial() {
    setError('');
    setTrialLoading(true);
    try {
      const { data } = await apiClient.post('/auth/start-free-trial');
      setSessionToken(data.token, data);
      playLoginWelcome({
        preferences: getCachedAudioPreferences(),
        shopName: data.shop?.name || data.shop?.shop_name || '',
        ownerName: data.user?.full_name || '',
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || tr("Could not launch instant demo trial."));
    } finally {
      setTrialLoading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError(language === 'mr' ? 'ईमेल पत्ता आवश्यक आहे.' : 'Email address is required.');
      return;
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError(language === 'mr' ? 'कृपया वैध ईमेल पत्ता प्रविष्ट करा.' : 'Please enter a valid email address.');
      return;
    }
    if (!password || !password.trim()) {
      setError(tr('Password is required.'));
      return;
    }
    try {
      if (rememberEmail) {
        localStorage.setItem(REMEMBERED_EMAIL_KEY, cleanEmail);
      } else {
        localStorage.removeItem(REMEMBERED_EMAIL_KEY);
      }
    } catch {
      // ignore storage errors
    }
    setLoading(true);
    try {
      const { data } = await apiClient.post('/auth/login', {
        email: cleanEmail,
        password,
      });
      if (data.role === 'SUPER_ADMIN' || data.super_admin) {
        localStorage.setItem('super_admin_token', data.token);
        localStorage.setItem('super_admin_user', JSON.stringify(data.super_admin));
        navigate('/super-admin', { replace: true });
        return;
      }
      setSessionToken(data.token, data);
      playLoginWelcome({
        preferences: getCachedAudioPreferences(),
        shopName: data.shop?.name || data.shop?.shop_name || '',
        ownerName: data.user?.full_name || '',
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || tr("Login failed. Please check your credentials."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title={s.welcome}
      subtitle={language === 'mr' ? 'तुमच्या नोंदणीकृत ईमेल आणि पासवर्डने साइन इन करा.' : 'Sign in with your registered email and password.'}
    >
      {error && (
        <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="mb-6 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-2.5">
        <p className="text-xs font-bold text-indigo-950">
          {s.trialTitle}
        </p>
        <button
          type="button"
          disabled={trialLoading}
          onClick={handleStartFreeTrial}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer shadow-xs"
        >
          <Sparkles className="w-4 h-4" />
          {trialLoading ? s.trialLoading : s.trialButton}
        </button>
        <p className="text-[11px] text-indigo-800 text-center">
          {s.trialText}
        </p>
      </div>

      <form onSubmit={handleSubmit} autoComplete="on" className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-1.5">
            {language === 'mr' ? 'ईमेल पत्ता' : 'Email Address'}
          </label>
          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={language === 'mr' ? 'तुमचा ईमेल पत्ता प्रविष्ट करा' : 'Enter your email address'}
              className="w-full rounded-lg border border-slate-300 pl-10 pr-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none focus:ring-2 focus:ring-[#0F3D91]/15"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
              {s.password}
            </label>
            <button
              type="button"
              onClick={() => {
                setForgotOpen(true);
                setForgotStep(1);
                setForgotIdentifier(email.trim());
                setForgotOtp('');
                setForgotNewPassword('');
                setForgotMsg({ type: '', text: '' });
              }}
              className="text-xs font-semibold text-[#0F3D91] hover:underline cursor-pointer"
            >
              {s.forgot}
            </button>
          </div>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={s.enterPassword}
              className="w-full rounded-lg border border-slate-300 pl-10 pr-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none focus:ring-2 focus:ring-[#0F3D91]/15"
            />
          </div>
        </div>

        <div className="flex items-center justify-between">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberEmail}
              onChange={(e) => {
                const checked = e.target.checked;
                setRememberEmail(checked);
                if (!checked) {
                  try {
                    localStorage.removeItem(REMEMBERED_EMAIL_KEY);
                  } catch {
                    // ignore
                  }
                }
              }}
              className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
            />
            <span>{language === 'mr' ? 'ईमेल लक्षात ठेवा' : 'Remember email'}</span>
          </label>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 transition cursor-pointer"
        >
          {loading ? s.signingIn : s.signIn}
          {!loading && <ArrowRight className="w-4 h-4" />}
        </button>
      </form>

      <div className="mt-6 pt-4 border-t border-slate-200 flex items-center justify-center text-xs">
        <Link to="/register" className="text-slate-500 hover:text-[#0F3D91] hover:underline">
          {s.registerShop}
        </Link>
      </div>

      {forgotOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {s.resetTitle} — {s.resetStep} {forgotStep} / 2
                </h3>
                <p className="text-xs text-slate-500">
                  {forgotStep === 1
                    ? (language === 'mr' ? '6-अंकी OTP मिळवण्यासाठी दुकान मालकाचा ईमेल किंवा मोबाईल क्रमांक प्रविष्ट करा.' : 'Enter your Shop Owner Email or Mobile Number to receive a 6-digit OTP.')
                    : (language === 'mr' ? '6-अंकी OTP प्रविष्ट करा आणि नवीन पासवर्ड निवडा.' : 'Enter the 6-digit OTP and choose a new password.')}
                </p>
              </div>
              <button type="button" onClick={() => setForgotOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {forgotMsg.text && (
              <div
                className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                  forgotMsg.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {forgotMsg.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{forgotMsg.text}</span>
              </div>
            )}

            {forgotStep === 1 ? (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setForgotBusy(true);
                  setForgotMsg({ type: '', text: '' });
                  try {
                    const { data } = await apiClient.post('/auth/forgot-password', {
                      email_or_mobile: forgotIdentifier.trim(),
                    });
                    setForgotStep(2);
                    setForgotCooldown(data.cooldown_seconds || 60);
                    setForgotMsg({
                      type: 'success',
                      text: data.dev_otp
                        ? `${data.message} ${tr('Local Dev OTP: {{otp}}', { otp: data.dev_otp })}`
                        : data.message,
                    });
                  } catch (err) {
                    if (err.response?.data?.retry_after_seconds) {
                      setForgotCooldown(err.response.data.retry_after_seconds);
                    }
                    setForgotMsg({ type: 'error', text: err.response?.data?.error || 'Failed to send OTP' });
                  } finally {
                    setForgotBusy(false);
                  }
                }}
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {language === 'mr' ? 'मालक ईमेल किंवा मोबाईल *' : 'Owner Email or Mobile *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder={language === 'mr' ? 'मालक ईमेल किंवा मोबाईल प्रविष्ट करा' : 'Enter owner email or mobile number'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setForgotOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    {s.cancel}
                  </button>
                  <button type="submit" disabled={forgotBusy} className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
                    {forgotBusy ? s.sendingOtp : (language === 'mr' ? '6-अंकी OTP पाठवा' : 'Send 6-Digit OTP')}
                  </button>
                </div>
              </form>
            ) : (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setForgotBusy(true);
                  try {
                    const { data } = await apiClient.post('/auth/reset-password', {
                      email_or_mobile: forgotIdentifier.trim(),
                      otp_code: forgotOtp.trim(),
                      new_password: forgotNewPassword,
                    });
                    setForgotOpen(false);
                    setMobile(forgotIdentifier.trim());
                    setError('');
                    alert(data.message);
                  } catch (err) {
                    setForgotMsg({ type: 'error', text: err.friendlyMessage || err.response?.data?.error || 'Failed to reset password' });
                  } finally {
                    setForgotBusy(false);
                  }
                }}
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{language === 'mr' ? '6-अंकी OTP *' : '6-Digit OTP *'}</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={forgotOtp}
                    onChange={(e) => setForgotOtp(e.target.value)}
                    placeholder={language === 'mr' ? '6-अंकी OTP प्रविष्ट करा' : 'Enter 6-digit OTP'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tracking-widest"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{language === 'mr' ? 'नवीन पासवर्ड (किमान ६ अक्षरे) *' : 'New Password (min 6 chars) *'}</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={forgotBusy || forgotCooldown > 0}
                    onClick={async () => {
                      setForgotBusy(true);
                      setForgotMsg({ type: '', text: '' });
                      try {
                        const { data } = await apiClient.post('/auth/forgot-password', {
                          email_or_mobile: forgotIdentifier.trim(),
                        });
                        setForgotCooldown(data.cooldown_seconds || 60);
                        setForgotMsg({
                          type: 'success',
                          text: data.dev_otp
                            ? `${data.message} ${tr('Local Dev OTP: {{otp}}', { otp: data.dev_otp })}`
                            : data.message,
                        });
                      } catch (err) {
                        if (err.response?.data?.retry_after_seconds) {
                          setForgotCooldown(err.response.data.retry_after_seconds);
                        }
                        setForgotMsg({ type: 'error', text: err.friendlyMessage || err.response?.data?.error || 'Failed to resend OTP' });
                      } finally {
                        setForgotBusy(false);
                      }
                    }}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    {forgotCooldown > 0
                      ? `${s.resendOtp}${tr(' ({{seconds}}s)', { seconds: forgotCooldown })}`
                      : s.resendOtp}
                  </button>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setForgotStep(1)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      &larr; {s.back}
                    </button>
                  <button type="submit" disabled={forgotBusy} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer">
                    {forgotBusy ? s.resetting : s.resetTitle}
                  </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </AuthLayout>
  );
}
