import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Bell, CheckCircle2, Database, Lock, MessageSquare, Save, ShieldCheck, Sliders, Trash2, X } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useNotifications } from '../../context/NotificationContext';
import { SETTINGS_COMPONENT_STRINGS } from '../../i18n/settingsComponentStrings';

export function NotificationsPanel({ notifications, canManage, onSave, saving }) {
  const { language } = useLanguage();
  const { sendTestNotification } = useNotifications();
  const s = SETTINGS_COMPONENT_STRINGS[language] || SETTINGS_COMPONENT_STRINGS.en;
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
            <h2 className="text-base font-bold text-slate-900">{s.notificationsTitle}</h2>
            <p className="text-xs text-slate-500">
              {s.notificationsSubtitle}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => sendTestNotification(language === 'mr')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0F3D91] text-[#0F3D91] text-xs font-semibold hover:bg-blue-50 cursor-pointer"
          >
            <Bell className="w-3.5 h-3.5" />
            {language === 'mr' ? 'चाचणी नोटिफिकेशन पाठवा' : 'Send Test Notification'}
          </button>
          <button
            type="submit"
            disabled={!canManage || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> {s.saveNotifications}
          </button>
        </div>
      </div>

      {/* In-App Alerts */}
      <div className="space-y-3">
        <div className="text-xs font-bold uppercase text-slate-600">{s.operationalAlerts}</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {[
            ['low_stock_alert', s.lowStock],
            ['auto_backup_status', s.backupStatus],
            ['document_expiry_alert', s.expiryAlert],
            ['calendar_expense_reminders', s.expenseReminder],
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
            {s.optionalMessaging}
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={Boolean(wa.enabled)}
              onChange={(e) => setForm({ ...form, whatsapp_sms: { ...wa, enabled: e.target.checked } })}
            />
            {s.enableMessaging}
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-3 rounded-lg border border-slate-200 space-y-2">
            <label className="flex items-center justify-between font-semibold text-slate-800">
              <span>{s.billTemplate}</span>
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
              <span>{s.reminderTemplate}</span>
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
  const { language } = useLanguage();
  const s = SETTINGS_COMPONENT_STRINGS[language] || SETTINGS_COMPONENT_STRINGS.en;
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
            <h2 className="text-base font-bold text-slate-900">{s.preferencesTitle}</h2>
            <p className="text-xs text-slate-500">
              {s.preferencesSubtitle}
            </p>
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" /> {s.savePreferences}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{s.personalLanguage}</label>
          <select
            value={form.language || 'en'}
            onChange={(e) => setForm({ ...form, language: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="en">{s.english}</option>
            <option value="mr">{s.marathi}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{s.uiTheme}</label>
          <select
            value={form.theme || 'light'}
            onChange={(e) => setForm({ ...form, theme: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="light">{s.lightMode}</option>
            <option value="dark">{s.darkMode}</option>
            <option value="system">{s.systemDefaultTheme}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{s.fontSize}</label>
          <select
            value={form.font_size || 'medium'}
            onChange={(e) => setForm({ ...form, font_size: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="small">{s.smallFont}</option>
            <option value="medium">{s.mediumFont}</option>
            <option value="large">{s.largeFont}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{s.uiDensity}</label>
          <select
            value={form.ui_density || 'comfortable'}
            onChange={(e) => setForm({ ...form, ui_density: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="comfortable">{s.comfortable}</option>
            <option value="compact">{s.compact}</option>
          </select>
        </div>
      </div>

      {/* Shortcuts Map */}
      <div className="border-t border-slate-200 pt-4">
        <div className="text-xs font-bold uppercase text-slate-600 mb-2">{s.shortcutsTitle}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            ['new_sale', s.newSale],
            ['new_purchase', s.newPurchase],
            ['quick_search', s.catalogSearch],
            ['open_settings', s.openSettings],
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
  isOwner = false,
  onSave,
  onClearSyncCache,
  onRefreshSystemInfo,
  onResetTransactionalData,
  saving,
}) {
  const { language } = useLanguage();
  const s = SETTINGS_COMPONENT_STRINGS[language] || SETTINGS_COMPONENT_STRINGS.en;
  const [form, setForm] = useState(advanced || {});
  const [dangerModal, setDangerModal] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState('');

  useEffect(() => {
    setForm(advanced || {});
  }, [advanced]);

  const handleBrowserCacheReset = () => {
    localStorage.removeItem('cyclepro_settings_cache_v1');
    alert(s.cacheAlert);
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
              <h2 className="text-base font-bold text-slate-900">{s.advancedTitle}</h2>
              <p className="text-xs text-slate-500">{s.advancedSubtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefreshSystemInfo}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {s.diagnostics}
            </button>
            <button
              type="submit"
              disabled={!canManage || saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> {s.saveAdvanced}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">{s.postgresEngine}</div>
            <div className="font-semibold text-slate-800 mt-1 break-words">
              {systemInfo?.postgres_version || s.localPostgres}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">{s.auditLogs}</div>
            <div className="font-bold text-lg text-slate-900 mt-1 tabular-nums">
              {systemInfo?.audit_logs_count ?? 0} {s.entries}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">{s.appRuntime}</div>
            <div className="font-semibold text-slate-800 mt-1">
              v{systemInfo?.app_version || '1.0.0'} ({systemInfo?.node_version || s.node})
            </div>
          </div>
        </div>

        {/* RLS Table Matrix */}
        {systemInfo?.rls_tables && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" /> {s.rlsStatus}
            </div>
            <div className="p-3 flex flex-wrap gap-2">
              {systemInfo.rls_tables.map((t) => (
                <span
                  key={t.tablename}
                  className={`px-2.5 py-1 rounded-full text-xs font-mono ${
                    t.rowsecurity ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {t.tablename}: {t.rowsecurity ? s.rlsOn : s.rlsOff}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{s.auditRetention}</label>
            <input
              type="number"
              min="365"
              disabled={!canManage}
              placeholder="1095"
              value={form.audit_retention_days === 0 ? '' : (form.audit_retention_days ?? '')}
              onChange={(e) => setForm({ ...form, audit_retention_days: e.target.value.replace(/^0+(?=\d)/, '') })}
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
              {s.debugLogs}
            </label>
          </div>
        </div>
      </form>

      {/* Danger Zone */}
      <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-rose-900">{s.maintenanceTitle}</h3>
          <p className="text-xs text-rose-700">
            {s.maintenanceCopy}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleBrowserCacheReset}
            className="px-3 py-2 rounded-lg border border-rose-300 bg-white text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            {s.resetUiCache}
          </button>
          <button
            type="button"
            disabled={!canManage}
            onClick={onClearSyncCache}
            className="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-50"
          >
            {s.purgeQueue}
          </button>
          <button
            type="button"
            disabled={!canManage}
            onClick={() => setDangerModal(true)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-rose-400 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" /> {s.factoryReset}
          </button>
        </div>
      </div>

      {dangerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-rose-800">{s.factoryActive}</h3>
              <button type="button" onClick={() => setDangerModal(false)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-600 space-y-2">
              <p>
                {s.factoryCopy1}
              </p>
              <p>
                {s.factoryCopy2}
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setDangerModal(false)}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                {s.understood}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner-Only Safe Transactional Data Clean / Reset */}
      {isOwner && (
        <div className="bg-white border-2 border-amber-300 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-200 pb-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
                <h3 className="text-base font-bold text-slate-900">{s.dataMgmtTitle}</h3>
              </div>
              <p className="text-xs text-slate-600">{s.dataMgmtSubtitle}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-semibold text-emerald-800">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              {s.autoBackupBadge}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3 space-y-1">
              <div className="font-bold text-rose-900">{s.willClearTitle}</div>
              <p className="text-rose-800 leading-relaxed">{s.willClearList}</p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 space-y-1">
              <div className="font-bold text-emerald-900 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {s.willPreserveTitle}
              </div>
              <p className="text-emerald-800 leading-relaxed">{s.willPreserveList}</p>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <Link
              to="/security?tab=clean-data"
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              <Database className="w-3.5 h-3.5" />
              Selective Clean DB (Choose Categories)
            </Link>
            <button
              type="button"
              onClick={() => {
                setResetError('');
                setConfirmText('');
                setOwnerPassword('');
                setResetModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {s.cleanDataBtn}
            </button>
          </div>
        </div>
      )}

      {resetModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!onResetTransactionalData) return;
              setResetError('');
              setResetSubmitting(true);
              try {
                await onResetTransactionalData({
                  confirmation_text: confirmText.trim(),
                  current_password: ownerPassword,
                });
                setResetModalOpen(false);
                setConfirmText('');
                setOwnerPassword('');
              } catch (err) {
                setResetError(err.response?.data?.error || err.message || 'Reset failed');
              } finally {
                setResetSubmitting(false);
              }
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-rose-600" />
                <h3 className="font-bold text-slate-900 text-sm">{s.resetModalTitle}</h3>
              </div>
              <button type="button" onClick={() => setResetModalOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">{s.resetModalWarn}</p>
              {resetError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700 font-medium">
                  {resetError}
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{s.typeResetLabel}</label>
                <input
                  type="text"
                  required
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="RESET"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{s.ownerPasswordLabel}</label>
                <input
                  type="password"
                  required
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {s.cancelBtn}
              </button>
              <button
                type="submit"
                disabled={resetSubmitting || confirmText.trim() !== 'RESET' || !ownerPassword}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {resetSubmitting ? s.resettingBtn : s.confirmResetBtn}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
