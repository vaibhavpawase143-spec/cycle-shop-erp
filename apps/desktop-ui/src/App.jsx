import { Routes, Route } from 'react-router-dom';
import { Bike } from 'lucide-react';

function HomePage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <div className="max-w-md w-full rounded-xl bg-white p-8 shadow-sm border border-slate-200 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center">
          <Bike className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">CyclePro India</h1>
        <p className="text-sm text-slate-600">
          Multi-Tenant, Offline-First Cycle Shop Management Software.
        </p>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
    </Routes>
  );
}
