import { useState } from 'react';
import { AlertTriangle, Download, Lock, Unlock, X } from 'lucide-react';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';

export default function FyClosingModal({ open, onClose }) {
  const { authUser, selectedFy, activeFy, refreshFinancialYears, selectFinancialYear } = useAuth();
  const { pushToast } = useNotifications();
  const showSuccess = (msg) => pushToast({ type: 'success', title: 'Success', message: msg });
  const showError = (msg) => pushToast({ type: 'error', title: 'Error', message: msg });
  const [ownerPassword, setOwnerPassword] = useState('');
  const [nextFyCode, setNextFyCode] = useState('');
  const [nextStartDate, setNextStartDate] = useState('');
  const [nextEndDate, setNextEndDate] = useState('');
  const [unlockReason, setUnlockReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const targetFy = selectedFy || activeFy;
  const roleStr = String(authUser?.user?.role || authUser?.role || authUser?.access?.role || '').toUpperCase();
  const isOwner = Boolean(authUser?.access?.isOwner || ['OWNER', 'SHOP_OWNER'].includes(roleStr));

  const handleCloseFy = async (e) => {
    e.preventDefault();
    if (!targetFy) return;
    setBusy(true);
    try {
      const { data } = await apiClient.post(`/financial-years/${targetFy.id}/close`, {
        owner_password: ownerPassword,
        current_password: ownerPassword,
        next_code: nextFyCode || undefined,
        next_fy_code: nextFyCode || undefined,
        next_start_date: nextStartDate || undefined,
        next_end_date: nextEndDate || undefined,
      });
      showSuccess(
        `Closed FY ${targetFy.fy_code} and activated FY ${data?.next_fy?.fy_code || 'next year'}. Pre-close backup created.`
      );
      if (data?.next_fy?.id) {
        selectFinancialYear(data.next_fy.id);
      }
      await refreshFinancialYears();
      setOwnerPassword('');
      onClose();
    } catch (err) {
      showError(err.response?.data?.error || 'Failed to close financial year');
    } finally {
      setBusy(false);
    }
  };

  const handleSoftUnlock = async (unlock) => {
    if (!targetFy) return;
    setBusy(true);
    try {
      await apiClient.post(`/financial-years/${targetFy.id}/soft-unlock`, {
        owner_password: ownerPassword,
        current_password: ownerPassword,
        unlock,
        reason: unlockReason || 'Owner audit adjustment',
      });
      showSuccess(
        unlock ? `FY ${targetFy.fy_code} temporarily unlocked for editing.` : `FY ${targetFy.fy_code} re-locked.`
      );
      await refreshFinancialYears();
      setOwnerPassword('');
    } catch (err) {
      showError(err.response?.data?.error || 'Failed to update lock status');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadAuditPack = async () => {
    if (!targetFy) return;
    try {
      const { data } = await apiClient.get(`/financial-years/${targetFy.id}/audit-pack`);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CyclePro-AuditPack-FY-${targetFy.fy_code}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showSuccess(`Downloaded Audit Pack for FY ${targetFy.fy_code}`);
    } catch (err) {
      showError(err.response?.data?.error || 'Failed to export audit pack');
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">
              Financial Year Controls — FY {targetFy?.fy_code || '—'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div>
              <p className="font-bold text-slate-800">
                Status:{' '}
                {targetFy?.is_closed
                  ? targetFy.soft_unlocked
                    ? 'Closed (Soft-Unlocked for Owner)'
                    : 'Closed (Read-Only)'
                  : targetFy?.is_active
                  ? 'Active & Writable'
                  : 'Previous Year (Read-Only)'}
              </p>
              <p className="text-slate-500">
                {targetFy?.start_date?.slice(0, 10)} to {targetFy?.end_date?.slice(0, 10)}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadAuditPack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Audit Pack
            </button>
          </div>

          {!isOwner ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Only the Shop Owner can close a financial year or soft-unlock a closed year.
            </div>
          ) : (
            <form onSubmit={handleCloseFy} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Owner Password (Required to Close or Unlock)
                </label>
                <input
                  type="password"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  placeholder="Enter Shop Owner password"
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              {!targetFy?.is_closed ? (
                <>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-900 flex gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <div>
                      <strong>Year-End Closing Wizard:</strong> Creates a pre-close encrypted backup, locks{' '}
                      <strong>FY {targetFy?.fy_code}</strong> as Read-Only, carries forward customer receivables, unpaid
                      supplier bills (preserving original bill no/date/due date), and unsold stock into the next FY.
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={nextFyCode}
                      onChange={(e) => setNextFyCode(e.target.value)}
                      placeholder="Next FY (auto)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={nextStartDate}
                      onChange={(e) => setNextStartDate(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={nextEndDate}
                      onChange={(e) => setNextEndDate(e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-xl bg-[#0F3D91] py-2.5 text-xs font-bold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Closing & Carrying Forward...' : `Close FY ${targetFy?.fy_code} & Start Next FY`}
                  </button>
                </>
              ) : (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    value={unlockReason}
                    onChange={(e) => setUnlockReason(e.target.value)}
                    placeholder="Reason for soft-unlock (logged in audit trail)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !ownerPassword}
                    onClick={() => handleSoftUnlock(!targetFy.soft_unlocked)}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 py-2.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                  >
                    {targetFy.soft_unlocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                    {targetFy.soft_unlocked ? 'Re-Lock Financial Year' : 'Soft-Unlock Closed Year (Owner)'}
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
