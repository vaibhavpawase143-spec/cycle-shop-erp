import { AlertTriangle, Cloud, Database, FileWarning, ShieldCheck, RefreshCw } from 'lucide-react';
import { formatDateTime, formatIndianDate } from '../../utils/formatters';

export default function BusinessHealthCard({ health, loading }) {
  if (loading || !health) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-5 animate-pulse space-y-3">
        <div className="h-4 w-48 bg-slate-200 rounded" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-24 bg-slate-100 rounded-lg" />
          <div className="h-24 bg-slate-100 rounded-lg" />
          <div className="h-24 bg-slate-100 rounded-lg" />
        </div>
      </div>
    );
  }

  const { license, sync, backup, alerts } = health;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* License Validity */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">License Validity</span>
            <ShieldCheck className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-base font-bold text-slate-900">
            {license?.status || 'TRIAL'} &bull; {license?.plan_name || 'TRIAL_7_DAY'}
          </p>
          <p className="text-xs text-slate-600">
            {license?.days_remaining ?? 0} day(s) remaining
            {license?.trial_ends_at ? ` (ends ${formatIndianDate(license.trial_ends_at)})` : ''}
          </p>
        </div>

        {/* Sync Health */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Offline Sync Queue</span>
            <RefreshCw className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <div className="flex items-baseline gap-3">
            <p className="text-base font-bold text-slate-900">{sync?.pending_count || 0} Pending</p>
            {(sync?.failed_count || 0) > 0 && (
              <span className="text-xs font-semibold text-red-600">{sync.failed_count} Failed</span>
            )}
          </div>
          <p className="text-xs text-slate-600">
            Synced: {sync?.synced_count || 0} &bull;{' '}
            {sync?.last_synced_at ? `Last: ${formatDateTime(sync.last_synced_at)}` : 'No cloud sync yet'}
          </p>
        </div>

        {/* Backup Status */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Local &amp; Cloud Backup</span>
            <Database className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-base font-bold text-slate-900">{backup?.status || 'LOCAL_READY'}</p>
          <p className="text-xs text-slate-600 flex items-center gap-1">
            <Cloud className="w-3.5 h-3.5 text-slate-400" />
            {backup?.last_local_backup_at
              ? `Local: ${formatDateTime(backup.last_local_backup_at)}`
              : 'PostgreSQL ACID local storage active'}
          </p>
        </div>
      </div>

      {/* Operational Alerts Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              Low Stock Alerts ({alerts?.low_stock_count || 0})
            </h4>
            <span className="text-[11px] text-slate-400">Threshold &le; 2 PCS</span>
          </div>
          {(alerts?.low_stock_items || []).length === 0 ? (
            <p className="text-xs text-slate-500">All active cycle variants have healthy stock.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {alerts.low_stock_items.map((item) => (
                <div key={item.variant_id} className="py-1.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">{item.model_name}</p>
                    <p className="text-[11px] text-slate-500">
                      {item.sku} {item.color ? `• ${item.color}` : ''}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      item.available_count === 0
                        ? 'bg-red-50 text-red-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {item.available_count} PCS
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
              <FileWarning className="w-4 h-4 text-red-500" />
              Expiring Shop Documents ({alerts?.expiring_documents_count || 0})
            </h4>
            <span className="text-[11px] text-slate-400">Next 30 days</span>
          </div>
          {(alerts?.expiring_documents || []).length === 0 ? (
            <p className="text-xs text-slate-500">No documents expiring within 30 days.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {alerts.expiring_documents.map((doc) => (
                <div key={doc.id} className="py-1.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">{doc.file_name}</p>
                    <p className="text-[11px] text-slate-500">{doc.category}</p>
                  </div>
                  <span className="rounded-full bg-red-50 text-red-700 px-2 py-0.5 text-[11px] font-semibold">
                    Exp: {formatIndianDate(doc.expiry_date)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
