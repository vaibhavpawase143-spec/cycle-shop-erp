import { Bike, ShieldCheck, WifiOff, Building2 } from 'lucide-react';
import TechVisionBrand from './TechVisionBrand';

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50">
      {/* Left Deep Blue Brand Panel */}
      <aside className="lg:w-[420px] xl:w-[460px] bg-[#0F3D91] text-white p-8 lg:p-12 flex flex-col justify-between shrink-0">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
              <Bike className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">CyclePro India</h1>
              <p className="text-xs text-blue-200">Pan-India Cycle Shop ERP</p>
            </div>
          </div>

          <div className="mt-12 space-y-6">
            <h2 className="text-2xl lg:text-3xl font-semibold leading-snug">
              Built for Modern Bicycle &amp; E-Cycle Dealerships
            </h2>
            <p className="text-sm text-blue-100 leading-relaxed">
              Manage frame-level inventory, E-Cycle serials, multi-firm GST billing, and
              transport/GCN tracking — even when your internet goes down.
            </p>

            <div className="space-y-4 pt-2">
              <div className="flex items-start gap-3">
                <WifiOff className="w-5 h-5 text-blue-200 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium">Offline-First POS &amp; Sync</p>
                  <p className="text-xs text-blue-200">Zero billing downtime with automatic cloud sync.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Building2 className="w-5 h-5 text-blue-200 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium">Multi-Shop &amp; Multi-Firm GST</p>
                  <p className="text-xs text-blue-200">Regular, Composition &amp; Non-GST firms under one login.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-blue-200 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium">Frame &amp; Battery Serial Tracking</p>
                  <p className="text-xs text-blue-200">ACID-safe billing prevents double-selling units.</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs text-blue-200/80 mt-10">
          Complete Bicycles &amp; E-Cycles Only &bull; HSN 87120010
        </p>
        <TechVisionBrand className="mt-4 [&_p]:text-white [&_p+p]:text-blue-200" />
      </aside>

      {/* Right Content Area */}
      <main className="flex-1 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-sm p-7 sm:p-9">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
