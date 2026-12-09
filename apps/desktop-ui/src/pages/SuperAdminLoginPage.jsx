import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Lock, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export default function SuperAdminLoginPage() {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].superAdminLogin;
  const tr = (value) => remainingText(s, value);
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await axios.post(`${API_BASE}/super-admin/login`, {
        identifier: identifier.trim(),
        password,
      });
      localStorage.setItem('super_admin_token', res.data.token);
      localStorage.setItem('super_admin_user', JSON.stringify(res.data.super_admin));
      navigate('/super-admin', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || tr("Super Admin login failed."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-indigo-500/30 bg-slate-900 p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-xl bg-indigo-600/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[11px] font-bold tracking-wider uppercase text-indigo-400">
              {s.governance}
            </p>
            <h1 className="text-xl font-bold text-white">{s.title}</h1>
          </div>
        </div>

        <div className="mb-5 rounded-xl border border-emerald-500/30 bg-emerald-950/40 p-3 text-xs text-emerald-200 flex items-start gap-2">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
          <span>
            {s.privacy}
          </span>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              {s.emailMobile}
            </label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={tr("admin@cyclepro.in or 9000000000")}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              {s.password}
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tr("Enter Super Admin password")}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
          >
            {loading ? s.loading : s.signIn}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-slate-800 text-center">
          <Link to="/login" className="text-xs text-slate-400 hover:text-white">
            &larr; {s.back}
          </Link>
        </div>
      </div>
    </div>
  );
}
