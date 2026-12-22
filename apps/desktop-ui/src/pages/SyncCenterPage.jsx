import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Play,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const TABS = [
  { id: 'queue', label: 'Sync Overview & Queue' },
  { id: 'history', label: 'Sync History (sync_runs)' },
  { id: 'mobile_conflicts', label: 'Mobile Conflicts' },
  { id: 'rules', label: 'Conflict & Offline Rules' },
];

function SyncCenterContent({ refreshSyncStatus }) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].sync;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const [activeTab, setActiveTab] = useState('queue');
  const [statusData, setStatusData] = useState({
    pending_count: 0,
    failed_count: 0,
    synced_count: 0,
    last_synced_at: null,
    is_cloud_configured: false,
    recent_runs: [],
  });
  const [queueItems, setQueueItems] = useState([]);
  const [mobileConflicts, setMobileConflicts] = useState([]);
  const [resolvingConflictId, setResolvingConflictId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadAll(filterVal = statusFilter) {
    try {
      const [stRes, qRes, mcRes] = await Promise.all([
        apiClient.get('/sync/status'),
        apiClient.get('/sync/queue', { params: { status: filterVal || undefined } }),
        apiClient.get('/mobile/conflicts').catch(() => ({ data: { conflicts: [] } })),
      ]);
      setStatusData(stRes.data);
      setQueueItems(qRes.data.items || []);
      setMobileConflicts(mcRes?.data?.conflicts || []);
      if (refreshSyncStatus) await refreshSyncStatus();
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load sync data"));
    }
  }

  useEffect(() => {
    loadAll();
    const onSynced = () => loadAll();
    window.addEventListener('cyclepro:synced', onSynced);
    return () => window.removeEventListener('cyclepro:synced', onSynced);
  }, []);

  async function handleSyncNow() {
    setRunning(true);
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/sync/run', { trigger_type: 'MANUAL' });
      await loadAll();
      notify(
        'success',
        tr('Sync completed ({{status}}): {{synced}} synced, {{failed}} failed.', {
          status: data.run.status,
          synced: data.run.records_synced,
          failed: data.run.records_failed,
        })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Sync run failed"));
    } finally {
      setRunning(false);
    }
  }

  async function handleRetryFailed() {
    setRunning(true);
    try {
      const { data } = await apiClient.post('/sync/retry-failed');
      await loadAll();
      notify(
        'success',
        tr('Retried failed items: {{count}} synced.', { count: data.run.records_synced })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Retry failed"));
    } finally {
      setRunning(false);
    }
  }

  async function handleSimulateOffline() {
    try {
      await apiClient.post('/sync/simulate-offline-event', {
        table_name: 'customers',
        operation: 'UPDATE',
      });
      await loadAll();
      notify('success', tr("Simulated offline PENDING record enqueued."));
    } catch (err) {
      notify('error', tr("Failed to simulate offline event"));
    }
  }

  async function handleResolveMobileConflict(conflictId, nextStatus = 'RESOLVED') {
    setResolvingConflictId(conflictId);
    try {
      await apiClient.post(`/mobile/conflicts/${conflictId}/resolve`, {
        status: nextStatus,
        resolution_note: `Marked ${nextStatus} from Desktop Sync Center`,
      });
      await loadAll();
      notify('success', `Mobile conflict marked ${nextStatus}.`);
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to resolve mobile conflict');
    } finally {
      setResolvingConflictId('');
    }
  }

  const openMobileConflictCount = mobileConflicts.filter((c) => c.status === 'OPEN').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{s.title}</h2>
          <p className="text-sm text-slate-500">{tr("Local PostgreSQL sync_queue, UUID idempotency conflict resolution, automatic 60s background sync & retry engine.")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSimulateOffline}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5" />{tr("Simulate Offline Item")}</button>
          <button
            type="button"
            disabled={running}
            onClick={handleRetryFailed}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />{tr("Retry Failed")}</button>
          <button
            type="button"
            disabled={running}
            onClick={handleSyncNow}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? tr("Syncing...") : tr("Sync Now")}
          </button>
        </div>
      </div>

      {feedback.text && (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 3 Horizontal Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-semibold border-b-2 transition cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#0F3D91] text-[#0F3D91]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr(tab.label)}
            {tab.id === 'mobile_conflicts' && openMobileConflictCount > 0 && (
              <span className="ml-1.5 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                {openMobileConflictCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: Sync Overview & Queue */}
      {activeTab === 'queue' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Pending Records")}</p>
              <p className="text-2xl font-bold text-[#0F3D91] mt-1">{statusData.pending_count}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Failed Retries")}</p>
              <p className="text-2xl font-bold text-red-600 mt-1">{statusData.failed_count}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Total Synced")}</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">{statusData.synced_count}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Last Synced Time")}</p>
              <p className="text-sm font-bold text-slate-900 mt-1.5">
                {statusData.last_synced_at
                  ? new Date(statusData.last_synced_at).toLocaleString()
                  : tr("Never")}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex gap-2">
              {['', 'PENDING', 'FAILED', 'SYNCED'].map((st) => (
                <button
                  key={st || 'ALL'}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    loadAll(st);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  {tr(st || 'ALL')}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tr("Table & Operation")}</th>
                  <th className="px-4 py-3">{tr("Record UUID")}</th>
                  <th className="px-4 py-3">{tr("Status")}</th>
                  <th className="px-4 py-3">{tr("Retries")}</th>
                  <th className="px-4 py-3">{tr("Created At")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {queueItems.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900">{item.table_name}</span>{' '}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {item.operation}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">{item.record_id}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          item.status === 'SYNCED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : item.status === 'FAILED'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {tr(item.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {item.retry_count} / {item.max_retries}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(item.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Sync History */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{tr("Started At")}</th>
                <th className="px-4 py-3">{tr("Trigger")}</th>
                <th className="px-4 py-3">{tr("Attempted / Synced / Failed")}</th>
                <th className="px-4 py-3">{tr("Status")}</th>
                <th className="px-4 py-3">{tr("Notes")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(statusData.recent_runs || []).map((run) => (
                <tr key={run.id}>
                  <td className="px-4 py-3 text-slate-700">
                    {new Date(run.started_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#0F3D91]">{run.trigger_type}</td>
                  <td className="px-4 py-3">
                    {run.records_attempted} /{' '}
                    <strong className="text-emerald-700">{run.records_synced}</strong> /{' '}
                    <span className="text-red-600">{run.records_failed}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700">
                      {run.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{run.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: Mobile Sync Conflicts */}
      {activeTab === 'mobile_conflicts' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Frame / Ref</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created At</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {mobileConflicts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    No mobile sync conflicts recorded.
                  </td>
                </tr>
              ) : (
                mobileConflicts.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <div className="font-mono font-bold text-slate-900">{c.frame_number || '—'}</div>
                      {c.local_ref_no && (
                        <div className="text-[10px] text-slate-500">Ref: {c.local_ref_no}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-700">{c.tx_type}</td>
                    <td className="px-4 py-3 text-slate-700 max-w-xs">{c.reason}</td>
                    <td className="px-4 py-3 text-slate-600">{c.created_by_name || 'Staff'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          c.status === 'OPEN'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {c.created_at ? new Date(c.created_at).toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {c.status === 'OPEN' ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            disabled={resolvingConflictId === c.id}
                            onClick={() => handleResolveMobileConflict(c.id, 'RESOLVED')}
                            className="rounded-lg bg-[#0F3D91] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                          >
                            Resolve
                          </button>
                          <button
                            type="button"
                            disabled={resolvingConflictId === c.id}
                            onClick={() => handleResolveMobileConflict(c.id, 'DISMISSED')}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {c.resolution_note || 'Done'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: Conflict & Offline Rules */}
      {activeTab === 'rules' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0F3D91] font-bold text-sm">
              <Database className="w-4 h-4" />{tr("UUID Idempotency Protection")}</div>
            <p className="text-xs text-slate-600 leading-relaxed">{tr("Every local entity uses a client-generated v4 UUID primary key and an")}{' '}
              <code>{tr("idempotency_key")}</code>{tr(". Cloud ingestion uses")}{' '}
              <code>{tr("ON CONFLICT (id) DO UPDATE")}</code>{tr("so retries never duplicate bills or stock.")}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0F3D91] font-bold text-sm">
              <RefreshCw className="w-4 h-4" />{tr("Last-Write-Wins (LWW) Deduplication")}</div>
            <p className="text-xs text-slate-600 leading-relaxed">{tr("Multiple offline edits to the same")}<code>{tr("(table_name, record_id)")}</code>{tr("are deduplicated chronologically before upload, and the cloud receiver enforces")}{' '}
              <code>{tr("EXCLUDED.updated_at >= target.updated_at")}</code>.
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0F3D91] font-bold text-sm">
              <ShieldCheck className="w-4 h-4" />{tr("Offline-First Guarantee")}</div>
            <p className="text-xs text-slate-600 leading-relaxed">{tr("All POS, Purchase, Stock, and Ledger writes commit to local PostgreSQL first, automatically syncing in the background every 60 seconds when online.")}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SyncCenterPage() {
  return (
    <AppShell>
      {({ refreshSyncStatus }) => <SyncCenterContent refreshSyncStatus={refreshSyncStatus} />}
    </AppShell>
  );
}
