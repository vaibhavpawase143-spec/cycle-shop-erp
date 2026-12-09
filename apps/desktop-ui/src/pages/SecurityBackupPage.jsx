import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  DatabaseBackup,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlink,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';

const TABS = [
  { id: 'backup', label: 'Backup & Health' },
  { id: 'restore', label: 'Restore Wizard (Selective & PITR)' },
  { id: 'dr', label: 'Monthly DR Testing' },
  { id: 'audit', label: 'Tamper-Proof Audit Logs' },
];

function SecurityBackupContent() {
  const [activeTab, setActiveTab] = useState('backup');
  const [status, setStatus] = useState(null);
  const [autoStatus, setAutoStatus] = useState(null);
  const [gdrive, setGdrive] = useState({
    is_connected: false,
    linked_email: null,
    drive_folder_name: null,
    auto_backup_on_close: true,
    pending_upload_count: 0,
  });
  const [backups, setBackups] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [runningBackup, setRunningBackup] = useState(false);

  // Google Drive local link modal
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkEmail, setLinkEmail] = useState('');

  // Restore Wizard state
  const [restoreForm, setRestoreForm] = useState({
    backup_id: '',
    restore_mode: 'SELECTIVE',
    modules: ['CUSTOMERS', 'SUPPLIERS'],
    confirm_token: '',
  });
  const [restorePreview, setRestorePreview] = useState(null);

  // Audit Log filters
  const [auditFilter, setAuditFilter] = useState({ module_name: '', action_type: '' });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadAll() {
    try {
      const [stRes, gdRes, logsRes, auditRes, autoRes] = await Promise.all([
        apiClient.get('/security/status'),
        apiClient.get('/security/gdrive/status'),
        apiClient.get('/security/backup/logs'),
        apiClient.get('/security/audit-logs', {
          params: {
            module_name: auditFilter.module_name || undefined,
            action_type: auditFilter.action_type || undefined,
          },
        }),
        apiClient.get('/system/auto-status').catch(() => ({ data: null })),
      ]);
      setStatus(stRes.data);
      setGdrive(gdRes.data);
      setAutoStatus(autoRes?.data || null);
      const list = logsRes.data.backups || [];
      setBackups(list);
      setAuditLogs(auditRes.data.audit_logs || []);
      if (!restoreForm.backup_id && list.length > 0) {
        setRestoreForm((prev) => ({ ...prev, backup_id: list[0].id }));
      }
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to load security & backup data');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleBackupNow() {
    setRunningBackup(true);
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/security/backup/now', {
        backup_type: 'MANUAL_LOCAL',
      });
      await loadAll();
      notify(
        'success',
        `AES-256-GCM encrypted backup created: ${data.backup.file_name} (Cloud: ${data.backup.cloud_upload_status}).`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'Backup creation failed');
    } finally {
      setRunningBackup(false);
    }
  }

  async function handleLinkGoogleDrive() {
    try {
      const { data } = await apiClient.get('/security/gdrive/auth-url');
      if (data.oauth_configured && data.auth_url) {
        window.location.href = data.auth_url;
        return;
      }
      setLinkModalOpen(true);
    } catch (err) {
      setLinkModalOpen(true);
    }
  }

  async function handleLinkLocalSubmit(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/security/gdrive/link-local', {
        linked_email: linkEmail.trim(),
      });
      setLinkModalOpen(false);
      setLinkEmail('');
      await loadAll();
      notify(
        'success',
        `Google Drive linked (${data.config.linked_email} → ${data.config.drive_folder_name}).`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to link Google Drive');
    }
  }

  async function handleDisconnectDrive() {
    try {
      await apiClient.post('/security/gdrive/disconnect');
      await loadAll();
      notify('success', 'Google Drive disconnected.');
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to disconnect Google Drive');
    }
  }

  async function handleToggleAutoClose(nextVal) {
    try {
      await apiClient.patch('/security/gdrive/settings', { auto_backup_on_close: nextVal });
      await loadAll();
      notify(
        'success',
        `Auto-Backup on Software Close turned ${nextVal ? 'ON' : 'OFF'}.`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to update Auto-Backup setting');
    }
  }

  async function handleRetryPendingUploads() {
    try {
      const { data } = await apiClient.post('/security/gdrive/retry-pending');
      await loadAll();
      notify('success', `Uploaded ${data.uploaded_count} pending backup(s) to Google Drive.`);
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to sync pending backups');
    }
  }

  async function handleVerifyDr(backupId) {
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post(`/security/backup/verify/${backupId}`);
      await loadAll();
      notify(
        'success',
        `DR Verification PASSED for ${data.backup.file_name} (SHA-256 checksum & AES-256 decryption verified).`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'DR Verification failed');
    }
  }

  async function handleRestorePreview() {
    if (!restoreForm.backup_id) return;
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/security/backup/restore', {
        backup_id: restoreForm.backup_id,
        restore_mode: restoreForm.restore_mode,
        modules: restoreForm.modules,
        preview: true,
      });
      setRestorePreview(data);
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to preview backup snapshot');
    }
  }

  async function handleExecuteRestore(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/security/backup/restore', {
        ...restoreForm,
        preview: false,
      });
      await loadAll();
      notify(
        'success',
        `Restore executed (${data.restore_mode}): ${data.restored_records} record(s) restored.`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'Restore failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Backup, Restore &amp; Data Security</h2>
          <p className="text-sm text-slate-500">
            AES-256-GCM encrypted local snapshots, Google Drive cloud backup, Monthly DR verification &amp; tamper-proof audit trail.
          </p>
        </div>

        <button
          type="button"
          disabled={runningBackup}
          onClick={handleBackupNow}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
        >
          <DatabaseBackup className="w-4 h-4" />
          {runningBackup ? 'Encrypting Backup...' : 'Backup Now (AES-256)'}
        </button>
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

      {/* 4 Horizontal Tabs */}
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
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Backup & Health */}
      {activeTab === 'backup' && (
        <div className="space-y-5">
          {/* Passive Zero-Touch Auto-Update & Oracle VPS Auto-Backup Status */}
          {autoStatus && (
            <div className="bg-slate-50 rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Auto-Update: {autoStatus.auto_updater?.manifest_configured ? 'Active' : 'Not Configured'} (v
                  {autoStatus.current_version || '1.0.0'})
                </span>
                {autoStatus.auto_updater?.staged_version && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-1 font-semibold text-blue-700">
                    v{autoStatus.auto_updater.staged_version} Ready on Restart
                  </span>
                )}
                {autoStatus.shop_account_type === 'REGISTERED' && autoStatus.license_status === 'ACTIVE' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 font-semibold text-indigo-700">
                    <Cloud className="w-3.5 h-3.5" />
                    {autoStatus.vps_backup?.vps_configured
                      ? 'Oracle VPS Auto-Backup: Active'
                      : 'Oracle VPS Auto-Backup: Not Configured'}
                    {autoStatus.vps_backup?.vps_configured && autoStatus.vps_backup?.last_auto_backup_at
                      ? ` • Last Auto-Synced ${new Date(autoStatus.vps_backup.last_auto_backup_at).toLocaleString()}`
                      : autoStatus.vps_backup?.vps_configured
                        ? ' • Automatic (Every 6h & Close)'
                        : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 font-semibold text-amber-800">
                    Local Auto-Backup Only (Free Trial)
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-500">
                DB Migrations: {autoStatus.applied_migrations_count || 0} applied automatically
              </span>
            </div>
          )}

          {/* Google Drive Cloud Backup Card */}
          <div className="bg-white rounded-xl border border-blue-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                  gdrive.is_connected ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-[#0F3D91]'
                }`}
              >
                {gdrive.is_connected ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Google Drive Cloud Backup{' '}
                  {gdrive.is_connected ? (
                    <span className="ml-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] text-emerald-700">
                      Connected
                    </span>
                  ) : (
                    <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                      Not Linked
                    </span>
                  )}
                </h3>
                {gdrive.is_connected ? (
                  <p className="text-xs text-slate-600 mt-0.5">
                    Account: <strong>{gdrive.linked_email}</strong> &bull; Folder:{' '}
                    <span className="font-mono">{gdrive.drive_folder_name}</span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 mt-0.5">
                    Link your Google Drive to automatically mirror AES-256 encrypted backups on software close.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(gdrive.auto_backup_on_close)}
                  onChange={(e) => handleToggleAutoClose(e.target.checked)}
                />
                Auto-Backup on Software Close
              </label>

              {gdrive.is_connected ? (
                <>
                  {gdrive.pending_upload_count > 0 && (
                    <button
                      type="button"
                      onClick={handleRetryPendingUploads}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Sync Pending ({gdrive.pending_upload_count}) to Drive
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDisconnectDrive}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleLinkGoogleDrive}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  <Cloud className="w-4 h-4" />
                  Link Google Drive
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">Last Local Backup</p>
              <p className="text-sm font-bold text-slate-900 mt-1">
                {status?.latest_local_backup
                  ? new Date(status.latest_local_backup.created_at).toLocaleString()
                  : 'No backups yet'}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">Encryption</p>
              <p className="text-sm font-bold text-emerald-700 mt-1 flex items-center gap-1">
                <Lock className="w-4 h-4" />
                {status?.encryption_algo || 'AES-256-GCM'} Active
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">Retention Policy</p>
              <p className="text-sm font-bold text-slate-900 mt-1">
                {status?.retention_days || 30} Days (Auto + Manual)
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">Last Monthly DR Test</p>
              <p className="text-sm font-bold text-[#0F3D91] mt-1">
                {status?.last_dr_test
                  ? `${status.last_dr_test.dr_test_status} (${new Date(
                      status.last_dr_test.dr_tested_at
                    ).toLocaleDateString()})`
                  : 'UNTESTED'}
              </p>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-xs text-[#0F3D91] flex items-center justify-between">
            <span>
              <strong>Sync Queue Order:</strong> {status?.pending_sync_count || 0} pending offline record(s) queued before next cloud snapshot.
            </span>
            <HardDrive className="w-4 h-4 shrink-0" />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Backup File &amp; Trigger</th>
                  <th className="px-4 py-3">Local Status</th>
                  <th className="px-4 py-3">Google Drive Status</th>
                  <th className="px-4 py-3">DR Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {backups.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                      Click &quot;Backup Now (AES-256)&quot; to create your first encrypted snapshot.
                    </td>
                  </tr>
                ) : (
                  backups.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-900">{b.file_name}</p>
                        <p className="text-slate-500">
                          {new Date(b.created_at).toLocaleString()} &bull; {b.trigger_source || 'MANUAL'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">
                          LOCAL VERIFIED ({(Number(b.file_size_bytes) / 1024).toFixed(1)} KB)
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {b.cloud_upload_status === 'UPLOADED' ? (
                          <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 font-semibold text-[#0F3D91]">
                            GOOGLE DRIVE UPLOADED
                          </span>
                        ) : b.cloud_upload_status === 'PENDING_UPLOAD' ? (
                          <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-semibold text-amber-800">
                            PENDING UPLOAD
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-600">
                            NOT LINKED
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-semibold ${
                            b.dr_test_status === 'PASSED'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {b.dr_test_status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Restore Wizard */}
      {activeTab === 'restore' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Safety Warning:</strong> Always preview a backup snapshot before executing a Selective or PITR restore. All restore actions are logged in the tamper-proof audit trail.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Select Backup Snapshot</label>
              <select
                value={restoreForm.backup_id}
                onChange={(e) => setRestoreForm({ ...restoreForm, backup_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">Select backup file</option>
                {backups.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.file_name} ({b.dr_test_status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Restore Mode</label>
              <select
                value={restoreForm.restore_mode}
                onChange={(e) => setRestoreForm({ ...restoreForm, restore_mode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="SELECTIVE">Selective Module Restore</option>
                <option value="PITR">PITR / Full Snapshot Restore</option>
              </select>
            </div>
          </div>

          {restoreForm.restore_mode === 'SELECTIVE' && (
            <div className="flex flex-wrap gap-4">
              {['MASTERS', 'CUSTOMERS', 'SUPPLIERS', 'STOCK'].map((mod) => (
                <label key={mod} className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={restoreForm.modules.includes(mod)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...restoreForm.modules, mod]
                        : restoreForm.modules.filter((m) => m !== mod);
                      setRestoreForm({ ...restoreForm, modules: next });
                    }}
                  />
                  {mod}
                </label>
              ))}
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleRestorePreview}
              className="rounded-lg border border-[#0F3D91] px-4 py-2 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
            >
              Preview Snapshot
            </button>
          </div>

          {restorePreview && (
            <form onSubmit={handleExecuteRestore} className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3 text-xs">
              <p className="font-bold text-slate-900">
                Snapshot Preview: {restorePreview.backup_file} ({restorePreview.restore_mode})
              </p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {Object.entries(restorePreview.table_counts || {}).map(([tbl, cnt]) => (
                  <div key={tbl} className="bg-white rounded border border-slate-200 p-2">
                    <span className="text-slate-500 block">{tbl}</span>
                    <span className="font-bold text-slate-900">{cnt} rows</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-3 pt-2">
                <input
                  type="text"
                  required
                  value={restoreForm.confirm_token}
                  onChange={(e) => setRestoreForm({ ...restoreForm, confirm_token: e.target.value })}
                  placeholder='Type RESTORE_CONFIRM'
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Execute Restore
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TAB 3: Monthly DR Testing */}
      {activeTab === 'dr' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Monthly Disaster Recovery (DR) Verification</h3>
          <p className="text-xs text-slate-500">
            Decrypts the selected AES-256-GCM backup file and validates its SHA-256 checksum to guarantee zero silent corruption.
          </p>
          <div className="divide-y divide-slate-100">
            {backups.map((b) => (
              <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-mono font-bold text-slate-900">{b.file_name}</p>
                  <p className="text-slate-500">
                    Status: {b.dr_test_status}{' '}
                    {b.dr_tested_at ? `• Tested ${new Date(b.dr_tested_at).toLocaleString()}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleVerifyDr(b.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Run DR Verification Test
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: Tamper-Proof Audit Logs */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="w-3.5 h-3.5" />
              Append-Only Enforced: UPDATE / DELETE Locked at PostgreSQL Trigger
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                value={auditFilter.module_name}
                onChange={(e) => setAuditFilter({ ...auditFilter, module_name: e.target.value })}
                placeholder="Filter module..."
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={loadAll}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                Filter
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Module &amp; Action</th>
                  <th className="px-4 py-3">Payload / Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((al) => (
                  <tr key={al.id}>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(al.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{al.actor_name}</td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-[#0F3D91]">
                        {al.module}
                      </span>{' '}
                      <span className="font-mono text-slate-700">{al.action_name}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 max-w-md truncate">
                      {JSON.stringify(al.diff_new || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Link Google Drive Modal (Local/Dev Mode when GOOGLE_CLIENT_ID is not set) */}
      {linkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleLinkLocalSubmit}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Link Google Drive Account</h3>
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Enter your Gmail address to link your shop&apos;s Google Drive backup folder (<code>CyclePro_Backups_...</code>).
            </p>
            <input
              type="email"
              required
              value={linkEmail}
              onChange={(e) => setLinkEmail(e.target.value)}
              placeholder="e.g. patilcycles@gmail.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Connect Google Drive
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function SecurityBackupPage() {
  return (
    <AppShell>
      {() => <SecurityBackupContent />}
    </AppShell>
  );
}
