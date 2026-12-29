import { useEffect, useState } from 'react';
import { CheckCircle2, LifeBuoy, MessageSquarePlus, RefreshCw, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatDateTime } from '../../utils/formatters';

export default function SupportUpdatesDrawer({ open, onClose, shopId }) {
  const [tab, setTab] = useState('updates'); // 'updates' | 'ticket' | 'feedback'
  const [appInfo, setAppInfo] = useState(null);
  const [supportData, setSupportData] = useState({ tickets: [], feedback: [] });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const [form, setForm] = useState({
    subject: '',
    category: 'GENERAL',
    priority: 'MEDIUM',
    description: '',
  });

  async function loadAll() {
    if (!open || !shopId) return;
    setCheckingUpdate(true);
    try {
      const [vRes, sRes] = await Promise.all([
        apiClient.get('/dashboard/app-version'),
        apiClient.get('/dashboard/support', { params: { shopId } }),
      ]);
      setAppInfo(vRes.data);
      setSupportData(sRes.data);
    } catch (_err) {
      // ignore
    } finally {
      setCheckingUpdate(false);
    }
  }

  async function handleCheckForUpdates() {
    setCheckingUpdate(true);
    setUpdateCheckResult(null);
    try {
      const { data } = await apiClient.post('/dashboard/app-version/check-update');
      const status = data.check_status;
      const version = data.staged_version || data.current_version;
      const messages = {
        UPDATE_AVAILABLE: `Version ${version} is available and will install when CyclePro restarts.`,
        UP_TO_DATE: `CyclePro ${data.current_version} is up to date.`,
        NOT_CONFIGURED: 'Automatic updates are not configured on this installation.',
        CHECK_IN_PROGRESS: 'An update check is already in progress. Please try again shortly.',
      };
      setUpdateCheckResult({
        status,
        message: messages[status] || `Update check status: ${status || 'unknown'}.`,
      });
    } catch (err) {
      setUpdateCheckResult({
        status: 'CHECK_FAILED',
        message: err.response?.data?.error || 'Could not check for Electron updates.',
      });
    } finally {
      setCheckingUpdate(false);
    }
  }

  useEffect(() => {
    if (open) {
      setStatusMsg('');
      loadAll();
    }
  }, [open, shopId]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg('');
    try {
      const endpoint = tab === 'ticket' ? '/dashboard/support/tickets' : '/dashboard/support/feedback';
      await apiClient.post(endpoint, { shopId, ...form });
      setForm({
        subject: '',
        category: tab === 'ticket' ? 'GENERAL' : 'FEATURE_REQUEST',
        priority: 'MEDIUM',
        description: '',
      });
      setStatusMsg(tab === 'ticket' ? 'Support ticket submitted & queued for sync.' : 'Thank you! Feedback recorded.');
      loadAll();
    } catch (err) {
      alert(err.response?.data?.error || 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end" onClick={onClose}>
      <div
        className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">App Updates, Support &amp; Feedback</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-100 text-slate-500 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-2 border-b border-slate-200 text-xs font-semibold">
          <button
            type="button"
            onClick={() => { setTab('updates'); setStatusMsg(''); }}
            className={`pb-2.5 px-2 border-b-2 cursor-pointer ${
              tab === 'updates' ? 'border-[#0F3D91] text-[#0F3D91]' : 'border-transparent text-slate-500'
            }`}
          >
            App Version &amp; Updates
          </button>
          <button
            type="button"
            onClick={() => { setTab('ticket'); setStatusMsg(''); setForm({ ...form, category: 'GENERAL' }); }}
            className={`pb-2.5 px-2 border-b-2 cursor-pointer ${
              tab === 'ticket' ? 'border-[#0F3D91] text-[#0F3D91]' : 'border-transparent text-slate-500'
            }`}
          >
            Raise Support Ticket
          </button>
          <button
            type="button"
            onClick={() => { setTab('feedback'); setStatusMsg(''); setForm({ ...form, category: 'FEATURE_REQUEST' }); }}
            className={`pb-2.5 px-2 border-b-2 cursor-pointer ${
              tab === 'feedback' ? 'border-[#0F3D91] text-[#0F3D91]' : 'border-transparent text-slate-500'
            }`}
          >
            Owner Feedback
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'updates' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">{appInfo?.app_name || 'CyclePro India Desktop ERP'}</span>
                  <span className="rounded-full bg-emerald-50 text-emerald-700 px-2 py-0.5 text-[11px] font-bold">
                    v{appInfo?.current_version || '0.0.0'}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{appInfo?.release_notes || 'Checking version...'}</p>
                <p className="text-[11px] text-slate-400">
                  Channel: {appInfo?.channel || 'stable'} &bull;{' '}
                  {appInfo?.checked_at ? `Checked ${formatDateTime(appInfo.checked_at)}` : ''}
                </p>
                {updateCheckResult && (
                  <p
                    role="status"
                    className={`text-xs ${
                      updateCheckResult.status === 'UPDATE_AVAILABLE'
                        ? 'text-emerald-700'
                        : updateCheckResult.status === 'UP_TO_DATE'
                          ? 'text-slate-600'
                          : 'text-amber-700'
                    }`}
                  >
                    {updateCheckResult.message}
                  </p>
                )}
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={handleCheckForUpdates}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  Check for Electron Updates
                </button>
              </div>

              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase mb-2">
                  Recent Tickets ({supportData.tickets?.length || 0})
                </h4>
                {(supportData.tickets || []).length === 0 ? (
                  <p className="text-xs text-slate-400">No support tickets raised yet.</p>
                ) : (
                  <div className="space-y-2">
                    {supportData.tickets.map((t) => (
                      <div key={t.id} className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">{t.subject}</span>
                          <span className="rounded bg-blue-50 text-[#0F3D91] px-2 py-0.5 text-[10px] font-bold">
                            {t.status}
                          </span>
                        </div>
                        <p className="text-slate-600">{t.description}</p>
                        <p className="text-[11px] text-slate-400">{t.priority} &bull; {formatDateTime(t.created_at)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {statusMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{statusMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                <input
                  required
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  placeholder={tab === 'ticket' ? 'e.g. Thermal printer alignment issue' : 'e.g. Add Marathi PDF invoice template'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    {tab === 'ticket' ? (
                      <>
                        <option value="GENERAL">General</option>
                        <option value="BILLING_GST">Billing &amp; GST</option>
                        <option value="SYNC_OFFLINE">Offline Sync</option>
                        <option value="PRINTER_HARDWARE">Printer / Scanner</option>
                      </>
                    ) : (
                      <>
                        <option value="FEATURE_REQUEST">Feature Request</option>
                        <option value="UI_UX">UI / Ease of Use</option>
                        <option value="REPORTS">Reports &amp; Analytics</option>
                      </>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={form.priority}
                    onChange={(e) => setForm({ ...form, priority: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  required
                  rows={4}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Provide details..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                <MessageSquarePlus className="w-4 h-4" />
                {submitting ? 'Submitting...' : tab === 'ticket' ? 'Submit Support Ticket' : 'Submit Owner Feedback'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
