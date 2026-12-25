import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass, Home } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getStoredToken } from '../utils/authStorage';

export default function NotFoundPage() {
  const navigate = useNavigate();
  const { token } = useAuth();
  const isAuthenticated = Boolean(token || getStoredToken());

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl shadow-sm p-8 text-center space-y-5">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 text-[#0F3D91] flex items-center justify-center">
          <Compass className="w-7 h-7" />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-widest text-[#0F3D91]">Error 404</p>
          <h1 className="text-xl font-bold text-slate-900">Page Not Found</h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            The page you requested does not exist or may have been moved.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Go Back
          </button>
          <button
            type="button"
            onClick={() => navigate(isAuthenticated ? '/dashboard' : '/login', { replace: true })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F3D91] text-xs font-semibold text-white hover:bg-[#0c3278] cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            {isAuthenticated ? 'Dashboard' : 'Home / Login'}
          </button>
        </div>
      </div>
    </div>
  );
}
