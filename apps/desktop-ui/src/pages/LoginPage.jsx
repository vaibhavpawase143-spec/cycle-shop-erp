import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Phone, AlertCircle, ArrowRight, Sparkles } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import apiClient from '../api/client';

export default function LoginPage() {
  const navigate = useNavigate();
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [trialLoading, setTrialLoading] = useState(false);
  const [error, setError] = useState('');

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
            Mobile Number
          </label>
          <div className="relative">
            <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="tel"
              required
              maxLength={10}
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))}
              placeholder="10-digit mobile number"
              className="w-full rounded-lg border border-slate-300 pl-10 pr-3.5 py-2.5 text-sm focus:border-[#0F3D91] focus:outline-none focus:ring-2 focus:ring-[#0F3D91]/15"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Password
          </label>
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
    </AuthLayout>
  );
}
