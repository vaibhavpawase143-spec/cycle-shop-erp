import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

function CopyableValue({ value }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span>-</span>;

  function handleCopy() {
    navigator.clipboard?.writeText(String(value));
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-medium text-slate-900 break-all">{value}</span>
      <button
        type="button"
        onClick={handleCopy}
        title="Copy"
        className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </span>
  );
}

function fmtDate(val) {
  if (!val) return '-';
  try {
    return new Date(val).toLocaleString();
  } catch {
    return String(val);
  }
}

export default function ShopDetailModal({
  open,
  loading,
  error,
  detail,
  onClose,
  onUpdatePlan,
  planBusy,
}) {
  const [selectedPlan, setSelectedPlan] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const shop = detail?.shop;
  const owner = detail?.owner;
  const plan = detail?.plan;
  const stats = detail?.stats;
  const currentPlanCode = plan?.entitlement?.plan_code || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Shop Detail"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {shop?.shop_name || 'Shop Details'}
            </h2>
            <p className="text-xs text-slate-500 font-mono">{shop?.shop_code || '-'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail modal"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading && (
          <div className="py-10 text-center text-sm text-slate-500">Loading shop details...</div>
        )}

        {!loading && error && (
          <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        {!loading && !error && detail && (
          <div className="space-y-4 text-xs">
            {/* Shop Info */}
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Shop Info</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div><span className="text-slate-500 block">Shop Code</span><CopyableValue value={shop?.shop_code} /></div>
                <div><span className="text-slate-500 block">Status / Type</span><span className="font-medium text-slate-900">{shop?.status || '-'} · {shop?.account_type || '-'}</span></div>
                <div><span className="text-slate-500 block">Phone</span><CopyableValue value={shop?.phone} /></div>
                <div><span className="text-slate-500 block">Email</span><CopyableValue value={shop?.email} /></div>
                <div><span className="text-slate-500 block">Location</span><span className="font-medium text-slate-900">{[shop?.address, shop?.city, shop?.state, shop?.pincode].filter(Boolean).join(', ') || '-'}</span></div>
                <div><span className="text-slate-500 block">GST Status</span><span className="font-medium text-slate-900">{shop?.gst_status || '-'}</span></div>
                <div><span className="text-slate-500 block">Created</span><span className="font-medium text-slate-900">{fmtDate(shop?.created_at)}</span></div>
                <div><span className="text-slate-500 block">Last Updated</span><span className="font-medium text-slate-900">{fmtDate(shop?.updated_at)}</span></div>
              </div>
            </div>

            {/* Shop Owner Info */}
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Shop Owner Info</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <div><span className="text-slate-500 block">Name</span><span className="font-medium text-slate-900">{owner?.full_name || '-'}</span></div>
                <div><span className="text-slate-500 block">Role / Active</span><span className="font-medium text-slate-900">{owner?.role || '-'} · {owner?.is_active === false ? 'Inactive' : 'Active'}</span></div>
                <div><span className="text-slate-500 block">Mobile</span><CopyableValue value={owner?.phone} /></div>
                <div><span className="text-slate-500 block">Email</span><CopyableValue value={owner?.email} /></div>
              </div>
            </div>

            {/* Plan & Entitlements */}
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Plan &amp; Entitlements</h3>
                {onUpdatePlan && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={selectedPlan || currentPlanCode || 'FULL_SUITE'}
                      onChange={(e) => setSelectedPlan(e.target.value)}
                      className="border border-slate-300 rounded-lg px-2 py-1 text-xs"
                    >
                      <option value="CYCLE_ONLY">CYCLE_ONLY (₹3,000/yr)</option>
                      <option value="CYCLE_APP">CYCLE_APP (₹4,500/yr)</option>
                      <option value="FULL_SUITE">FULL_SUITE (₹9,000/yr)</option>
                    </select>
                    <button
                      type="button"
                      disabled={planBusy}
                      onClick={() => onUpdatePlan(shop.id, selectedPlan || currentPlanCode || 'FULL_SUITE')}
                      className="px-2.5 py-1 rounded-lg bg-[#0F3D91] text-white font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {planBusy ? 'Saving...' : 'Update Plan'}
                    </button>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                <div><span className="text-slate-500 block">Active Tier</span><span className="font-semibold text-slate-900">{plan?.effective?.plan_code || '-'}{plan?.effective?.is_legacy_default ? ' (Default)' : ''}</span></div>
                <div><span className="text-slate-500 block">Mobile App</span><span className="font-medium text-slate-900">{plan?.effective?.mobile_app_enabled ? 'Enabled' : 'Disabled'}</span></div>
                <div><span className="text-slate-500 block">Spare Parts</span><span className="font-medium text-slate-900">{plan?.effective?.spare_parts_enabled ? 'Enabled' : 'Disabled'}</span></div>
                <div><span className="text-slate-500 block">License Status</span><span className="font-medium text-slate-900">{plan?.license?.status || '-'}</span></div>
              </div>
            </div>

            {/* Usage Summary */}
            <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Usage Summary</h3>
              <div className="grid grid-cols-3 md:grid-cols-6 gap-2.5">
                <div><span className="text-slate-500 block">Users</span><span className="font-bold text-slate-900">{stats?.staff_count ?? 0}</span></div>
                <div><span className="text-slate-500 block">Cycles</span><span className="font-bold text-slate-900">{stats?.cycles_count ?? 0}</span></div>
                <div><span className="text-slate-500 block">Spare Parts</span><span className="font-bold text-slate-900">{stats?.spare_parts_count ?? 0}</span></div>
                <div><span className="text-slate-500 block">Bills</span><span className="font-bold text-slate-900">{stats?.sales_invoices_count ?? 0}</span></div>
                <div><span className="text-slate-500 block">Devices</span><span className="font-bold text-slate-900">{stats?.paired_devices_count ?? 0}</span></div>
                <div><span className="text-slate-500 block">Last Bill</span><span className="font-medium text-slate-900">{stats?.last_bill_date ? new Date(stats.last_bill_date).toLocaleDateString() : '-'}</span></div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
