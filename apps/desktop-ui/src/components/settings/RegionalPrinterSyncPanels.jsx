import { useEffect, useState } from 'react';
import { CalendarClock, Languages, Printer, RefreshCw, Save, WifiOff } from 'lucide-react';
import { formatDateTime, formatINR, formatINRCompact } from '../../utils/formatters';

export function LanguageSettingsPanel({ regional, canManage, onSave, saving }) {
  const [language, setLanguage] = useState(regional?.language || 'en');

  useEffect(() => {
    setLanguage(regional?.language || 'en');
  }, [regional]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...regional, language });
      }}
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
    >
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Languages className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">4. Shop Default Language (मराठी / English)</h2>
            <p className="text-xs text-slate-500">Applies shop-wide bilingual labels across navigation &amp; invoices</p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" /> Save Language
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          {
            code: 'en',
            title: 'English (India)',
            desc: 'Standard English ERP interface with optional Marathi invoice labels.',
          },
          {
            code: 'mr',
            title: 'मराठी (Marathi)',
            desc: 'संपूर्ण सायकल शोरूमसाठी मराठी आणि इंग्रजी द्विभाषिक इंटरफेस.',
          },
        ].map((opt) => (
          <label
            key={opt.code}
            className={`p-4 rounded-xl border-2 cursor-pointer flex items-start gap-3 ${
              language === opt.code ? 'border-[#0F3D91] bg-blue-50/50' : 'border-slate-200'
            }`}
          >
            <input
              type="radio"
              name="shop_language"
              disabled={!canManage}
              checked={language === opt.code}
              onChange={() => setLanguage(opt.code)}
              className="mt-1"
            />
            <div>
              <div className="font-bold text-sm text-slate-900">{opt.title}</div>
              <p className="text-xs text-slate-600 mt-0.5">{opt.desc}</p>
            </div>
          </label>
        ))}
      </div>
    </form>
  );
}

export function RegionalFormatPanel({ regional, canManage, onSave, saving }) {
  const [form, setForm] = useState(regional || {});

  useEffect(() => {
    setForm(regional || {});
  }, [regional]);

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
          <CalendarClock className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">5. Date, Time &amp; Indian Number Format</h2>
            <p className="text-xs text-slate-500">Lakhs / Crores grouping (en-IN), IST timezone &amp; regional date layout</p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" /> Save Regional Format
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Date Format</label>
          <select
            disabled={!canManage}
            value={form.date_format || 'DD/MM/YYYY'}
            onChange={(e) => setForm({ ...form, date_format: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="DD/MM/YYYY">DD/MM/YYYY (07/12/2026)</option>
            <option value="DD-MMM-YYYY">DD-MMM-YYYY (07 Dec 2026)</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-07)</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Clock Format</label>
          <select
            disabled={!canManage}
            value={form.time_format || '12H'}
            onChange={(e) => setForm({ ...form, time_format: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="12H">12-Hour (AM / PM)</option>
            <option value="24H">24-Hour Clock</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Number &amp; Currency Format</label>
          <input
            type="text"
            readOnly
            value="en-IN (Indian Lakhs / Crores ₹)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-500"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Timezone</label>
          <input
            type="text"
            readOnly
            value="Asia/Kolkata (IST UTC+05:30)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-500"
          />
        </div>
      </div>

      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div>
          <div className="text-slate-500">Live Indian Currency Preview</div>
          <div className="text-base font-bold text-slate-900 mt-1 tabular-nums">
            {formatINR(1234567, { decimals: 2 })}
          </div>
          <div className="text-emerald-700 font-semibold">{formatINRCompact(1234567)}</div>
        </div>
        <div>
          <div className="text-slate-500">Live Date/Time Preview</div>
          <div className="text-base font-bold text-slate-900 mt-1">
            {formatDateTime(new Date().toISOString(), {
              dateFormat: form.date_format || 'DD/MM/YYYY',
              timeFormat: form.time_format || '12H',
            })}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Crore Grouping Check</div>
          <div className="text-base font-bold text-slate-900 mt-1 tabular-nums">
            {formatINR(15000000, { decimals: 2 })}
          </div>
        </div>
      </div>
    </form>
  );
}

export function PrinterSettingsPanel({ printer, printersList, canManage, onSave, saving }) {
  const [form, setForm] = useState(printer || {});

  useEffect(() => {
    setForm(printer || {});
  }, [printer]);

  const handleTestPrint = () => {
    const win = window.open('', '_blank', 'width=420,height=520');
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`
      <html><head><title>CyclePro Test Print (${form.default_paper_size || 'A4'})</title></head>
      <body style="font-family:monospace;padding:16px;">
        <h3>CyclePro India - Printer Test</h3>
        <p>Paper Size: <b>${form.default_paper_size || 'A4'}</b></p>
        <p>Printer: ${form.default_printer_name || 'System Default'}</p>
        <p>Copies: ${form.print_copies || 1} | Cut Mode: ${form.thermal_cut_mode || 'PARTIAL'}</p>
        <hr />
        <p>Sample Frame: TEST-FRAME-2026-001 (1 PCS)</p>
        <script>window.print();</script>
      </body></html>
    `);
    win.document.close();
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(form);
      }}
      className="bg-white border border-slate-200 rounded-xl p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Printer className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">6. Printer Settings (A4 / 80mm / 58mm)</h2>
            <p className="text-xs text-slate-500">Hardware printer selection, auto-print trigger &amp; receipt cut mode</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleTestPrint}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="w-3.5 h-3.5" /> Print Test Page
          </button>
          <button
            type="submit"
            disabled={!canManage || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Printer
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Default Paper Size</label>
          <select
            disabled={!canManage}
            value={form.default_paper_size || 'A4'}
            onChange={(e) => setForm({ ...form, default_paper_size: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="A4">A4 Laser / Inkjet Full Page</option>
            <option value="80MM">80mm Thermal POS Receipt</option>
            <option value="58MM">58mm Compact Thermal Receipt</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Detected System Printer</label>
          <select
            disabled={!canManage}
            value={form.default_printer_name || ''}
            onChange={(e) => setForm({ ...form, default_printer_name: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            {(printersList || []).map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} ({p.driver})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Default Print Copies</label>
          <input
            type="number"
            min="1"
            max="5"
            disabled={!canManage}
            value={form.print_copies ?? 1}
            onChange={(e) => setForm({ ...form, print_copies: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Thermal Paper Cut Mode</label>
          <select
            disabled={!canManage}
            value={form.thermal_cut_mode || 'PARTIAL'}
            onChange={(e) => setForm({ ...form, thermal_cut_mode: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="PARTIAL">Partial Cut (Recommended)</option>
            <option value="FULL">Full Cut</option>
            <option value="NONE">Manual Tear (No Auto-Cut)</option>
          </select>
        </div>
      </div>

      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
        <input
          type="checkbox"
          disabled={!canManage}
          checked={Boolean(form.auto_print_after_save)}
          onChange={(e) => setForm({ ...form, auto_print_after_save: e.target.checked })}
        />
        Automatically Trigger Print Dialog Immediately After Saving Sales Invoice
      </label>
    </form>
  );
}

export function OfflineSyncPanel({ offlineSync, systemInfo, canManage, onSave, saving }) {
  const [form, setForm] = useState(offlineSync || {});

  useEffect(() => {
    setForm(offlineSync || {});
  }, [offlineSync]);

  const queue = systemInfo?.sync_queue_summary || { PENDING: 0, SYNCED: 0, FAILED: 0 };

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
          <WifiOff className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">7. Offline Mode &amp; Cloud Sync Engine</h2>
            <p className="text-xs text-slate-500">Local-first PostgreSQL resilience, sync cadence &amp; queue health</p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" /> Save Sync Rules
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
          <div className="text-xs text-amber-800">Pending Queue</div>
          <div className="text-xl font-bold text-amber-900 tabular-nums">{queue.PENDING ?? 0}</div>
        </div>
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
          <div className="text-xs text-emerald-800">Synced Records</div>
          <div className="text-xl font-bold text-emerald-900 tabular-nums">{queue.SYNCED ?? 0}</div>
        </div>
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
          <div className="text-xs text-rose-800">Failed / Retry</div>
          <div className="text-xl font-bold text-rose-900 tabular-nums">{queue.FAILED ?? 0}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Auto-Sync Interval (Seconds)</label>
          <input
            type="number"
            min="15"
            max="3600"
            disabled={!canManage}
            value={form.auto_sync_interval_sec ?? 60}
            onChange={(e) => setForm({ ...form, auto_sync_interval_sec: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Conflict Resolution Strategy</label>
          <select
            disabled={!canManage}
            value={form.conflict_strategy || 'SERVER_TIMESTAMP_WINS'}
            onChange={(e) => setForm({ ...form, conflict_strategy: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
          >
            <option value="SERVER_TIMESTAMP_WINS">Server Timestamp Wins</option>
            <option value="LOCAL_DEVICE_WINS">Local Counter Terminal Wins</option>
            <option value="MANUAL_REVIEW">Flag Conflict for Owner Review</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Local Cache Retention (Days)</label>
          <input
            type="number"
            min="7"
            max="3650"
            disabled={!canManage}
            value={form.local_cache_retention_days ?? 90}
            onChange={(e) => setForm({ ...form, local_cache_retention_days: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </div>
        <div className="flex flex-col justify-center gap-2 text-xs">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={form.offline_mode_enabled !== false}
              onChange={(e) => setForm({ ...form, offline_mode_enabled: e.target.checked })}
            />
            Offline-First Mode Enabled (Zero Internet Required)
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={Boolean(form.sync_on_startup)}
              onChange={(e) => setForm({ ...form, sync_on_startup: e.target.checked })}
            />
            Auto-Sync on App Startup &amp; Exit
          </label>
        </div>
      </div>
    </form>
  );
}
