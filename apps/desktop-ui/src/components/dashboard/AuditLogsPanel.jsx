import { useEffect, useState } from 'react';
import { Eye, Lock, ShieldAlert, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatDateTime } from '../../utils/formatters';

const MODULES = ['ALL', 'DASHBOARD', 'NOTICE_BOARD', 'BUSINESS_CALENDAR', 'SHOP_DOCUMENTS', 'SUPPORT_TICKETS', 'USER_FEEDBACK'];

export default function AuditLogsPanel({ shopId }) {
  const [logs, setLogs] = useState([]);
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedLog, setSelectedLog] = useState(null);

  async function fetchLogs({ append = false, cursor = null } = {}) {
    if (!shopId) return;
    setLoading(true);
    try {
      const { data } = await apiClient.get('/dashboard/audit-logs', {
        params: {
          shopId,
          module: moduleFilter !== 'ALL' ? moduleFilter : undefined,
          from: from || undefined,
          to: to || undefined,
          cursor: cursor || undefined,
          limit: 20,
        },
      });
      setLogs((prev) => (append ? [...prev, ...(data.logs || [])] : data.logs || []));
      setNextCursor(data.next_cursor || null);
      setHasMore(Boolean(data.has_more));
    } catch (_err) {
      if (!append) setLogs([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchLogs({ append: false, cursor: null });
  }, [shopId, moduleFilter, from, to]);

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#0F3D91]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">Tamper-Proof Audit Log Viewer</h3>
            <p className="text-xs text-slate-500">
              Append-only immutable trail (updates &amp; deletes blocked at API &amp; database trigger level)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            {MODULES.map((m) => (
              <option key={m} value={m}>{m === 'ALL' ? 'All Modules' : m}</option>
            ))}
          </select>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
          />
        </div>
      </div>

      {loading && logs.length === 0 ? (
        <p className="text-xs text-slate-500 py-8 text-center">Loading immutable audit logs...</p>
      ) : logs.length === 0 ? (
        <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          No audit records match the selected filters yet.
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
              <tr>
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">User</th>
                <th className="py-2.5 px-3">Module</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Device / IP</th>
                <th className="py-2.5 px-3 text-right">Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                    {formatDateTime(log.created_at)}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-slate-900">
                    {log.user_name || log.username || 'System'}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      {log.module_name}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-[#0F3D91]">
                      {log.action_type}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-500">
                    {log.ip_address || '127.0.0.1'}
                    {log.device_id ? ` • ${String(log.device_id).slice(0, 28)}` : ''}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedLog(log)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      JSON Diff
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            disabled={loading}
            onClick={() => fetchLogs({ append: true, cursor: nextCursor })}
            className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {loading ? 'Loading...' : 'Load Older Audit Logs'}
          </button>
        </div>
      )}

      {/* JSON Diff Modal */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setSelectedLog(null)}>
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-[#0F3D91]" />
                <h4 className="text-sm font-bold text-slate-900">
                  Audit Event Diff — {selectedLog.module_name} ({selectedLog.action_type})
                </h4>
              </div>
              <button type="button" onClick={() => setSelectedLog(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <p className="font-bold text-slate-600 mb-1">Old Value (JSON)</p>
                <pre className="bg-slate-900 text-slate-100 rounded-xl p-3 max-h-64 overflow-auto text-[11px]">
                  {selectedLog.old_value_json ? JSON.stringify(selectedLog.old_value_json, null, 2) : 'null'}
                </pre>
              </div>
              <div>
                <p className="font-bold text-slate-600 mb-1">New Value (JSON)</p>
                <pre className="bg-slate-900 text-emerald-300 rounded-xl p-3 max-h-64 overflow-auto text-[11px]">
                  {selectedLog.new_value_json ? JSON.stringify(selectedLog.new_value_json, null, 2) : 'null'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
