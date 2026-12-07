import { Link } from 'react-router-dom';
import { Building2, Clock, Store, ArrowRight } from 'lucide-react';
import AppShell from '../components/AppShell';

export default function DashboardPage() {
  return (
    <AppShell>
      {({ profile, activeShop, activeFirm }) => {
        const trialDays = profile?.license?.trial_days_remaining ?? 0;
        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500 uppercase">
                  <Store className="w-4 h-4 text-[#0F3D91]" />
                  Active Shop
                </div>
                <p className="text-lg font-bold text-slate-900">{activeShop?.name}</p>
                <p className="text-xs text-slate-600">
                  {activeShop?.shop_type} &bull; {activeShop?.state}
                </p>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500 uppercase">
                  <Building2 className="w-4 h-4 text-[#0F3D91]" />
                  Active Legal Firm
                </div>
                <p className="text-lg font-bold text-slate-900">
                  {activeFirm?.legal_name || 'Default Firm'}
                </p>
                <p className="text-xs text-slate-600">
                  {activeFirm?.gst_registration_type}
                  {activeFirm?.gstin ? ` • ${activeFirm.gstin}` : ''}
                </p>
                <p className="text-xs text-slate-500 pt-1">
                  Prefixes: {activeFirm?.invoice_prefix_retail || 'RET-'} /{' '}
                  {activeFirm?.invoice_prefix_wholesale || 'WHL-'}
                </p>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500 uppercase">
                  <Clock className="w-4 h-4 text-[#0F3D91]" />
                  License Status
                </div>
                <p className="text-lg font-bold text-slate-900">
                  {profile?.license?.status || 'TRIAL'}
                </p>
                <p className="text-xs text-slate-600">
                  {trialDays} day(s) remaining in 7-day free trial
                </p>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Multi-Firm Billing &amp; GST Configuration
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add additional GST/Non-GST firms, map them to this shop, or update invoice
                  prefixes &amp; bank details.
                </p>
              </div>
              <Link
                to="/firms"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176]"
              >
                Open Firm Management
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        );
      }}
    </AppShell>
  );
}
