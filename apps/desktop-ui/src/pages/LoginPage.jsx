import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Phone, AlertCircle, ArrowRight, CheckCircle2, Sparkles, X } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import apiClient from '../api/client';

export default function LoginPage() {
  const navigate = useNavigate();
  const [mobile, setMobile] = useState('');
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
      localStorage.setItem('token', data.token);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Could not launch instant demo trial.');
    } finally {
      setTrialLoading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { data } = await apiClient.post('/auth/login', {
        mobile: mobile.trim(),
        password,
      });
      localStorage.setItem('token', data.token);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in with your registered mobile number and password."
    >
      {error && (
        <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="mb-6 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-2.5">
        <p className="text-xs font-bold text-indigo-950">
          Want to explore CyclePro ERP immediately with zero registration?
        </p>
        <button
          type="button"
          disabled={trialLoading}
          onClick={handleStartFreeTrial}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition cursor-pointer shadow-xs"
        >
          <Sparkles className="w-4 h-4" />
          {trialLoading ? 'Provisioning Demo Company...' : 'Start Free Trial (Instant Demo Company)'}
        </button>
        <p className="text-[11px] text-indigo-800 text-center">
          Opens a pre-seeded 7-day Demo Showroom with cycles, Frame Nos., E-Cycle serials &amp; POS ready.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Mobile Number or Owner Email
          </label>
          <div className="relative">
            <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              required
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="7666084107 or vaibhavpawase143@gmail.com"
              className="w-full rounded-lg border border-slate-300 pl-10 pr-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none focus:ring-2 focus:ring-[#0F3D91]/15"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <button
              type="button"
              onClick={() => {
                setForgotOpen(true);
                setForgotStep(1);
                setForgotIdentifier(mobile.trim());
                setForgotOtp('');
                setForgotNewPassword('');
                setForgotMsg({ type: '', text: '' });
              }}
              className="text-xs font-semibold text-[#0F3D91] hover:underline cursor-pointer"
            >
              Forgot Password?
            </button>
          </div>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full rounded-lg border border-slate-300 pl-10 pr-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none focus:ring-2 focus:ring-[#0F3D91]/15"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 transition cursor-pointer"
        >
          {loading ? 'Signing in...' : 'Sign In'}
          {!loading && <ArrowRight className="w-4 h-4" />}
        </button>
      </form>

      <div className="mt-6 pt-4 border-t border-slate-200 flex items-center justify-between text-xs">
        <Link to="/register" className="text-slate-500 hover:text-[#0F3D91] hover:underline">
          Register Actual Shop
        </Link>
        <Link
          to="/super-admin/login"
          className="font-semibold text-slate-500 hover:text-indigo-700 transition-colors"
        >
          Platform Super Admin Login &rarr;
        </Link>
      </div>

      {forgotOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Reset Password — Step {forgotStep} of 2
                </h3>
                <p className="text-xs text-slate-500">
                  {forgotStep === 1
                    ? 'Enter your Shop Owner Email or Mobile Number to receive a 6-digit OTP.'
                    : 'Enter the 6-digit OTP and choose a new password.'}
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
                        ? `${data.message} Local Dev OTP: ${data.dev_otp}`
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
                    Owner Email or Mobile *
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder="vaibhavpawase143@gmail.com or 7666084107"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setForgotOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={forgotBusy} className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer">
                    {forgotBusy ? 'Sending OTP...' : 'Send 6-Digit OTP'}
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
                    setForgotMsg({ type: 'error', text: err.response?.data?.error || 'Failed to reset password' });
                  } finally {
                    setForgotBusy(false);
                  }
                }}
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">6-Digit OTP *</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={forgotOtp}
                    onChange={(e) => setForgotOtp(e.target.value)}
                    placeholder="Enter 6-digit OTP"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tracking-widest"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">New Password (min 6 chars) *</label>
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
                            ? `${data.message} Local Dev OTP: ${data.dev_otp}`
                            : data.message,
                        });
                      } catch (err) {
                        if (err.response?.data?.retry_after_seconds) {
                          setForgotCooldown(err.response.data.retry_after_seconds);
                        }
                        setForgotMsg({ type: 'error', text: err.response?.data?.error || 'Failed to resend OTP' });
                      } finally {
                        setForgotBusy(false);
                      }
                    }}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    {forgotCooldown > 0 ? `Resend OTP (${forgotCooldown}s)` : 'Resend OTP'}
                  </button>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setForgotStep(1)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      &larr; Back
                    </button>
                  <button type="submit" disabled={forgotBusy} className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer">
                    {forgotBusy ? 'Resetting...' : 'Reset Password'}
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
