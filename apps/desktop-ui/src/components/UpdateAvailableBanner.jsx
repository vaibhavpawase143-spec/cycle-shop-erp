import { useEffect, useState } from 'react';
import { AlertCircle, DownloadCloud, RefreshCw, X } from 'lucide-react';

export default function UpdateAvailableBanner() {
  const [status, setStatus] = useState(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const desktop = typeof window !== 'undefined' ? window.cycleproDesktop : null;
    if (!desktop?.onUpdateStatus) return undefined;
    const unsubscribe = desktop.onUpdateStatus((payload) => {
      if (!payload) return;
      setStatus(payload);
      if (payload.state === 'available' || payload.state === 'error' || payload.state === 'downloading' || payload.state === 'installing') {
        setDismissed(false);
      }
    });
    return unsubscribe;
  }, []);

  if (!status || dismissed) return null;
  if (!['available', 'downloading', 'installing', 'error'].includes(status.state)) {
    return null;
  }

  const desktop = typeof window !== 'undefined' ? window.cycleproDesktop : null;

  return (
    <div className="shrink-0 bg-[#0F3D91] text-white px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 border-b border-blue-900">
      <div className="flex items-center gap-2 min-w-0">
        {status.state === 'error' ? (
          <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
        ) : (
          <DownloadCloud className="w-4 h-4 text-sky-200 shrink-0" />
        )}
        <div className="truncate">
          <span className="font-bold">
            {status.state === 'available' && `CyclePro ERP v${status.version} Available`}
            {status.state === 'downloading' && `Downloading v${status.version || ''} (${status.percent ?? 0}%)`}
            {status.state === 'installing' && 'Creating pre-update backup & launching installer...'}
            {status.state === 'error' && `Update Error: ${status.message}`}
          </span>
          {status.state === 'available' && status.releaseNotes ? (
            <span className="ml-2 text-blue-100 hidden md:inline">{status.releaseNotes}</span>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {status.state === 'downloading' && (
          <div className="w-28 h-2 rounded-full bg-blue-950 overflow-hidden">
            <div
              className="h-full bg-emerald-400 transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(0, Number(status.percent || 0)))}%` }}
            />
          </div>
        )}
        {(status.state === 'available' || status.state === 'error') && (
          <button
            type="button"
            onClick={() => {
              if (status.state === 'error') {
                desktop?.checkForUpdates?.();
              } else {
                desktop?.downloadAndInstallUpdate?.();
              }
            }}
            className="inline-flex items-center gap-1 rounded-md bg-white text-[#0F3D91] px-3 py-1 font-bold hover:bg-blue-50 cursor-pointer"
          >
            {status.state === 'error' ? <RefreshCw className="w-3.5 h-3.5" /> : <DownloadCloud className="w-3.5 h-3.5" />}
            {status.state === 'error' ? 'Retry' : 'Update Now'}
          </button>
        )}
        {status.state !== 'installing' && status.state !== 'downloading' && (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss update banner"
            className="p-1 rounded hover:bg-blue-800 text-blue-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
