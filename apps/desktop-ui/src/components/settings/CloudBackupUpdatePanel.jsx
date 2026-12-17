import { useEffect, useState } from 'react';
import { Cloud, CloudUpload, DownloadCloud, KeyRound, RefreshCw, Save } from 'lucide-react';

export default function CloudBackupUpdatePanel({ shopProfile = {} }) {
  const desktop = typeof window !== 'undefined' ? window.cycleproDesktop : null;
  const isElectron = Boolean(desktop?.isElectron);

  const [appVersion, setAppVersion] = useState('1.0.0');
  const [updateStatus, setUpdateStatus] = useState(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const [backupStatus, setBackupStatus] = useState(null);
  const [serverUrl, setServerUrl] = useState('');
  const [shopCode, setShopCode] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [bootstrapKey, setBootstrapKey] = useState('');
  const [hasSavedApiKey, setHasSavedApiKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function refreshDesktopBackup() {
    if (!desktop?.getCloudBackupStatus) return;
    try {
      const res = await desktop.getCloudBackupStatus();
      if (res?.ok) {
        setBackupStatus(res);
        setServerUrl(res.config?.backup_server_url || '');
        setShopCode(res.config?.shop_code || '');
        setHasSavedApiKey(Boolean(res.config?.has_api_key));
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!isElectron) return undefined;
    desktop.getAppVersion?.().then((v) => v && setAppVersion(v)).catch(() => {});
    refreshDesktopBackup();
    const unsub = desktop.onUpdateStatus?.((payload) => {
      setUpdateStatus(payload);
      if (payload?.state !== 'checking') setCheckingUpdate(false);
    });
    return unsub;
  }, [isElectron]);

  if (!isElectron) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 text-xs text-slate-600">
        <h3 className="text-sm font-bold text-slate-900 mb-1">Desktop Auto-Updater & Central VPS Backup</h3>
        <p>Available when running inside the installed Windows CyclePro ERP desktop application.</p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Cloud className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">Cloud Backup, Shop Registration & App Updates</h2>
            <p className="text-xs text-slate-500">
              Automatic 6-hour PostgreSQL backups with offline retry queue + one-click desktop updates (v{appVersion})
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={async () => {
              setCheckingUpdate(true);
              setErr('');
              setMsg('');
              const res = await desktop.checkForUpdates?.();
              setCheckingUpdate(false);
              if (res?.unsupported) setMsg(res.message);
              else if (res?.error) setErr(res.error);
              else if (res?.status?.message) setMsg(res.status.message);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <DownloadCloud className="w-3.5 h-3.5" />
            {checkingUpdate ? 'Checking...' : 'Check for Updates'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErr('');
              setMsg('');
              const res = await desktop.runCloudBackupNow?.();
              setBusy(false);
              await refreshDesktopBackup();
              if (res?.ok) {
                setMsg(
                  res.queued_offline
                    ? `Local dump saved and queued offline (${res.error || 'VPS unreachable'}).`
                    : res.local_only
                      ? 'Local pg_dump backup saved (VPS credentials not configured yet).'
                      : `Backup uploaded to VPS (${res.uploaded?.archive_file || 'OK'}).`
                );
              } else {
                setErr(res?.error || 'Backup failed');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            {busy ? 'Backing up...' : 'Backup Now'}
          </button>
        </div>
      </div>

      {updateStatus?.message && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
          <strong>Updater:</strong> {updateStatus.message}
        </div>
      )}
      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
          {err}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-slate-500">Last Backup Status</div>
          <div className="font-bold text-slate-900 mt-0.5">{backupStatus?.last_status || 'IDLE'}</div>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-slate-500">Last VPS Upload</div>
          <div className="font-bold text-slate-900 mt-0.5">
            {backupStatus?.last_upload_at ? new Date(backupStatus.last_upload_at).toLocaleString() : 'Never'}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-slate-500">Offline Pending Queue</div>
          <div className="font-bold text-slate-900 mt-0.5">{backupStatus?.pending_count ?? 0} file(s)</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Backup Server URL</label>
          <input
            type="url"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="https://<BACKUP_API_DOMAIN>"
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">Shop Code</label>
          <input
            type="text"
            value={shopCode}
            onChange={(e) => setShopCode(e.target.value.toUpperCase())}
            placeholder="SHP001"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
          />
        </div>
        <div>
          <label className="block font-semibold text-slate-700 mb-1">
            Shop API Key {hasSavedApiKey ? '(Saved)' : ''}
          </label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={hasSavedApiKey ? '•••••••••••• (leave blank to keep)' : 'cp_live_...'}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="password"
            value={bootstrapKey}
            onChange={(e) => setBootstrapKey(e.target.value)}
            placeholder="One-time Admin Bootstrap Key (optional)"
            className="w-64 rounded-lg border border-slate-300 px-3 py-1.5"
          />
          <button
            type="button"
            disabled={busy || !serverUrl || !bootstrapKey}
            onClick={async () => {
              setBusy(true);
              setErr('');
              setMsg('');
              const res = await desktop.registerVpsShop?.({
                backup_server_url: serverUrl,
                admin_bootstrap_key: bootstrapKey,
                shop_name: shopProfile.shop_name || 'CyclePro Showroom',
                owner_name: shopProfile.owner_name || '',
                city: shopProfile.city || '',
                phone: shopProfile.phone || '',
              });
              setBusy(false);
              if (res?.ok) {
                setBootstrapKey('');
                setApiKey('');
                await refreshDesktopBackup();
                setMsg(`Shop registered as ${res.shop_code} (${res.folder_name}).`);
              } else {
                setErr(res?.error || 'Shop registration failed');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" /> Register Shop on VPS
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const res = await desktop.flushPendingCloudBackups?.();
              setBusy(false);
              await refreshDesktopBackup();
              if (res?.ok) {
                setMsg(`Flushed ${res.uploaded || 0} pending backup(s).`);
              }
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Sync Queue
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setErr('');
              setMsg('');
              const res = await desktop.saveCloudBackupConfig?.({
                backup_server_url: serverUrl,
                shop_code: shopCode,
                backup_api_key: apiKey,
              });
              setBusy(false);
              if (res?.ok) {
                setApiKey('');
                await refreshDesktopBackup();
                setMsg('Cloud backup settings saved to machine .env.');
              } else {
                setErr(res?.error || 'Failed to save config');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Save Config
          </button>
        </div>
      </div>
    </div>
  );
}
