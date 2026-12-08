import { useEffect, useState } from 'react';
import { Bell, Database, MessageSquare, Save, ShieldCheck, Sliders, Trash2, X } from 'lucide-react';

export function NotificationsPanel({ notifications, canManage, onSave, saving }) {
  const [form, setForm] = useState(notifications || {});

  useEffect(() => {
    setForm(notifications || {});
  }, [notifications]);

  const inApp = form.in_app || {};
  const wa = form.whatsapp_sms || {};

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(form);
      }}
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-6"
    >
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Bell className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">8. In-App Notifications &amp; Optional WhatsApp / SMS</h2>
            <p className="text-xs text-slate-500">
              Showroom alerts &amp; messaging templates strictly for Bill Share &amp; Payment Reminders
            </p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" /> Save Notifications
        </button>
      </div>

      {/* In-App Alerts */}
      <div className="space-y-3">
        <div className="text-xs font-bold uppercase text-slate-600">In-App Operational Alerts</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {[
            ['low_stock_alert', 'Low Stock Bicycle/E-Cycle Alert'],
            ['auto_backup_status', 'Auto Backup Status Alert'],
            ['document_expiry_alert', 'Trade License / Insurance Expiry Alert'],
            ['calendar_expense_reminders', 'Calendar & Recurring Expense Reminders'],
          ].map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer"
            >
              <span className="font-medium text-slate-800">{label}</span>
              <input
                type="checkbox"
                disabled={!canManage}
                checked={Boolean(inApp[key])}
                onChange={(e) =>
                  setForm({ ...form, in_app: { ...inApp, [key]: e.target.checked } })
                }
                className="w-4 h-4 accent-[#0F3D91]"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Optional WhatsApp / SMS Templates */}
      <div className="space-y-3 border-t border-slate-200 pt-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-600">
            <MessageSquare className="w-4 h-4 text-emerald-600" />
            Optional WhatsApp / SMS (Bill Share &amp; Payment Reminder Only)
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={Boolean(wa.enabled)}
              onChange={(e) => setForm({ ...form, whatsapp_sms: { ...wa, enabled: e.target.checked } })}
            />
            Enable WhatsApp / SMS Sharing
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-3 rounded-lg border border-slate-200 space-y-2">
            <label className="flex items-center justify-between font-semibold text-slate-800">
              <span>1. Bill Share Message Template</span>
              <input
                type="checkbox"
                disabled={!canManage || !wa.enabled}
                checked={Boolean(wa.bill_share_enabled)}
                onChange={(e) =>
                  setForm({
                    ...form,
                    whatsapp_sms: { ...wa, bill_share_enabled: e.target.checked },
                  })
                }
              />
            </label>
            <textarea
              rows={3}
              disabled={!canManage || !wa.enabled}
              value={wa.bill_share_template || ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  whatsapp_sms: { ...wa, bill_share_template: e.target.value },
                })
              }
              className="w-full rounded-lg border border-slate-300 p-2"
            />
          </div>

          <div className="p-3 rounded-lg border border-slate-200 space-y-2">
            <label className="flex items-center justify-between font-semibold text-slate-800">
              <span>2. Payment Reminder Template</span>
              <input
                type="checkbox"
                disabled={!canManage || !wa.enabled}
                checked={Boolean(wa.payment_reminder_enabled)}
                onChange={(e) =>
                  setForm({
                    ...form,
                    whatsapp_sms: { ...wa, payment_reminder_enabled: e.target.checked },
                  })
                }
              />
            </label>
            <textarea
              rows={3}
              disabled={!canManage || !wa.enabled}
              value={wa.payment_reminder_template || ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  whatsapp_sms: { ...wa, payment_reminder_template: e.target.value },
                })
              }
              className="w-full rounded-lg border border-slate-300 p-2"
            />
          </div>
        </div>
      </div>
    </form>
  );
}

export function UserPreferencesPanel({ preferences, onSave, saving }) {
  const [form, setForm] = useState(preferences || {});

  useEffect(() => {
    setForm(preferences || {});
  }, [preferences]);

  const shortcuts = form.shortcuts_json || {};

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(form);
      }}
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
    >
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Sliders className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">9. Personal User Preferences</h2>
            <p className="text-xs text-slate-500">
              Saved only for your login — does not change shop-wide defaults or other staff
            </p>
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" /> Save My Preferences
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Personal Language</label>
          <select
            value={form.language || 'en'}
            onChange={(e) => setForm({ ...form, language: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="en">English</option>
            <option value="mr">मराठी (Marathi)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">UI Theme</label>
          <select
            value={form.theme || 'light'}
            onChange={(e) => setForm({ ...form, theme: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="light">Light Mode</option>
            <option value="dark">Dark Mode</option>
            <option value="system">System Default</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Font Size</label>
          <select
            value={form.font_size || 'medium'}
            onChange={(e) => setForm({ ...form, font_size: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="small">Small (Compact 14px)</option>
            <option value="medium">Medium (Standard 16px)</option>
            <option value="large">Large (Readable 18px)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Table / UI Density</label>
          <select
            value={form.ui_density || 'comfortable'}
            onChange={(e) => setForm({ ...form, ui_density: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact (High Density)</option>
          </select>
        </div>
      </div>

      {/* Shortcuts Map */}
      <div className="border-t border-slate-200 pt-4">
        <div className="text-xs font-bold uppercase text-slate-600 mb-2">Keyboard Shortcuts Map</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            ['new_sale', 'New POS Sale'],
            ['new_purchase', 'New Purchase'],
            ['quick_search', 'Catalog / Masters Search'],
            ['open_settings', 'Open Settings'],
          ].map(([key, label]) => (
            <div key={key} className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-1">
              <div className="font-medium text-slate-700">{label}</div>
              <input
                type="text"
                value={shortcuts[key] || ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    shortcuts_json: { ...shortcuts, [key]: e.target.value },
                  })
                }
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono bg-white"
              />
            </div>
          ))}
        </div>
      </div>
    </form>
  );
}

export function AdvancedDiagnosticsPanel({
  advanced,
  systemInfo,
  canManage,
  onSave,
  onClearSyncCache,
  onRefreshSystemInfo,
  saving,
}) {
  const [form, setForm] = useState(advanced || {});
  const [dangerModal, setDangerModal] = useState(false);

  useEffect(() => {
    setForm(advanced || {});
  }, [advanced]);

  const handleBrowserCacheReset = () => {
    localStorage.removeItem('cyclepro_settings_cache_v1');
    alert('Local UI preferences cache cleared. Active session token preserved.');
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-[#0F3D91]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">10. Advanced Configuration &amp; Database Health</h2>
              <p className="text-xs text-slate-500">PostgreSQL diagnostics, RLS isolation verification &amp; owner safeguards</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefreshSystemInfo}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Run Diagnostics
            </button>
            <button
              type="submit"
              disabled={!canManage || saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> Save Advanced
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">PostgreSQL Engine</div>
            <div className="font-semibold text-slate-800 mt-1 break-words">
              {systemInfo?.postgres_version || 'Local PostgreSQL'}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Immutable Audit Logs</div>
            <div className="font-bold text-lg text-slate-900 mt-1 tabular-nums">
              {systemInfo?.audit_logs_count ?? 0} entries
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">App / Node Runtime</div>
            <div className="font-semibold text-slate-800 mt-1">
              v{systemInfo?.app_version || '1.0.0'} ({systemInfo?.node_version || 'Node'})
            </div>
          </div>
        </div>

        {/* RLS Table Matrix */}
        {systemInfo?.rls_tables && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" /> Multi-Tenant RLS Isolation Status
            </div>
            <div className="p-3 flex flex-wrap gap-2">
              {systemInfo.rls_tables.map((t) => (
                <span
                  key={t.tablename}
                  className={`px-2.5 py-1 rounded-full text-xs font-mono ${
                    t.rowsecurity ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {t.tablename}: {t.rowsecurity ? 'RLS ON' : 'RLS OFF'}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Audit Log Retention (Days)</label>
            <input
              type="number"
              min="365"
              disabled={!canManage}
              value={form.audit_retention_days ?? 1095}
              onChange={(e) => setForm({ ...form, audit_retention_days: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>
          <div className="flex items-center pt-5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={Boolean(form.debug_logs_enabled)}
                onChange={(e) => setForm({ ...form, debug_logs_enabled: e.target.checked })}
              />
              Enable Verbose Local API Debug Logs
            </label>
          </div>
        </div>
      </form>

      {/* Danger Zone */}
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-rose-900">Cache &amp; Safeguard Maintenance</h3>
          <p className="text-xs text-rose-700">
            Purge already-synced queue items or reset browser UI cache. Financial &amp; GST ledgers remain protected.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleBrowserCacheReset}
            className="px-3 py-2 rounded-lg border border-rose-300 bg-white text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            Reset Local UI Cache
          </button>
          <button
            type="button"
            disabled={!canManage}
            onClick={onClearSyncCache}
            className="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50"
          >
            Purge Synced Queue
          </button>
          <button
            type="button"
            disabled={!canManage}
            onClick={() => setDangerModal(true)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-rose-400 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" /> Factory Reset Safeguard
          </button>
        </div>
      </div>

      {dangerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-rose-800">Factory Reset Safeguard Active</h3>
              <button type="button" onClick={() => setDangerModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-600 space-y-2">
              <p>
                Per Indian statutory GST audit rules and multi-tenant data protection, automated destructive database
                wipe is disabled in the showroom UI.
              </p>
              <p>
                Use <b>Purge Synced Queue</b> or <b>Reset Local UI Cache</b> for troubleshooting without affecting invoices,
                frame serials, or audit trails.
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setDangerModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
