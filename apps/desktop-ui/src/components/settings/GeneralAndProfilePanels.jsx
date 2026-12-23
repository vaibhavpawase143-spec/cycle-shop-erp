import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Cloud, ImagePlus, Save, Settings2, Trash2 } from 'lucide-react';
import apiClient from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../i18n/LanguageContext';

const INDIAN_STATES = [
  'Maharashtra',
  'Karnataka',
  'Gujarat',
  'Goa',
  'Madhya Pradesh',
  'Telangana',
  'Andhra Pradesh',
  'Tamil Nadu',
  'Kerala',
  'Rajasthan',
  'Uttar Pradesh',
  'Delhi',
  'Punjab',
  'Haryana',
  'West Bengal',
  'Bihar',
  'Odisha',
  'Chhattisgarh',
  'Jharkhand',
  'Assam',
  'Uttarakhand',
  'Himachal Pradesh',
];

function readableColor(hex) {
  const channels = hex.match(/[0-9a-f]{2}/gi).map((part) => parseInt(part, 16) / 255);
  const luminance = channels
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  return luminance > 0.42 ? '#0F172A' : '#FFFFFF';
}

export function AppearancePanel({ strings }) {
  const { mode, setMode, brandColor, presets, setBrandColor, resetBrandColor } = useTheme();
  const [hexValue, setHexValue] = useState(brandColor);
  const [hexError, setHexError] = useState('');
  const isValidHex = /^#[0-9a-fA-F]{6}$/.test(hexValue);
  const previewColor = isValidHex ? hexValue : brandColor;
  const previewForeground = readableColor(previewColor);

  useEffect(() => setHexValue(brandColor), [brandColor]);

  function applyHex() {
    if (!/^#[0-9a-fA-F]{6}$/.test(hexValue)) {
      setHexError(strings.invalidHex);
      return;
    }
    setBrandColor(hexValue);
    setHexError('');
  }

  return (
    <section className="mb-5 rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4">
        <h2 className="text-base font-bold text-slate-900">{strings.appearance}</h2>
        <p className="mt-1 text-xs text-slate-500">{strings.appearanceHint}</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700">{strings.mode}</p>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              {['light', 'dark'].map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    mode === value ? 'bg-[#0F3D91] text-white shadow-sm' : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  {strings[value]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700">{strings.brandColor}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {presets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => {
                    setBrandColor(preset.value);
                    setHexError('');
                  }}
                  title={preset.name}
                  aria-label={`${strings.presets[preset.key]} ${preset.value}`}
                  aria-pressed={brandColor === preset.value}
                  className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-xs font-medium transition-colors ${
                    brandColor === preset.value
                      ? 'border-slate-400 bg-slate-100 dark:bg-slate-700'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-700'
                  }`}
                >
                  <span className="h-4 w-4 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: preset.value }} />
                  <span>{strings.presets[preset.key]}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="custom-brand-hex" className="mb-1.5 block text-xs font-semibold text-slate-700">
              {strings.customHex}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="color"
                aria-label={strings.customHex}
                value={isValidHex ? hexValue : brandColor}
                onChange={(event) => {
                  setHexValue(event.target.value.toUpperCase());
                  setHexError('');
                }}
                className="h-9 w-12 cursor-pointer rounded-lg border border-slate-300 bg-white p-1"
              />
              <input
                id="custom-brand-hex"
                value={hexValue}
                onChange={(event) => {
                  setHexValue(event.target.value);
                  setHexError('');
                }}
                onKeyDown={(event) => event.key === 'Enter' && applyHex()}
                maxLength={7}
                placeholder="#0F3D91"
                className="w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs uppercase"
              />
              <button type="button" onClick={applyHex} className="rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white">
                {strings.apply}
              </button>
              <button
                type="button"
                onClick={() => {
                  resetBrandColor();
                  setHexError('');
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {strings.reset}
              </button>
            </div>
            {hexError && <p className="mt-1.5 text-xs font-medium text-rose-600" role="alert">{hexError}</p>}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-700">{strings.preview}</p>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-3 py-2">
              <span className="text-xs font-bold text-slate-900">{strings.previewTitle}</span>
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
            </div>
            <div className="space-y-3 p-3" style={{ backgroundColor: 'var(--surface-background)' }}>
              <p className="text-xs text-slate-600">{strings.previewBody}</p>
              <div className="grid grid-cols-2 gap-2">
                {[strings.previewSales, strings.previewStock].map((label, index) => (
                  <div key={label} className="rounded-lg border border-slate-200 bg-white p-2" style={{ borderTop: `2px solid ${previewColor}` }}>
                    <p className="text-[10px] text-slate-500">{label}</p>
                    <p className="text-sm font-bold text-slate-900">{index === 0 ? '₹24,500' : '18'}</p>
                  </div>
                ))}
              </div>
              <input
                readOnly
                value={strings.previewInput}
                className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
                style={{ borderColor: previewColor, boxShadow: `0 0 0 2px color-mix(in srgb, ${previewColor} 18%, transparent)` }}
              />
              <div className="flex gap-2">
                <button type="button" className="rounded-lg px-3 py-1.5 text-xs font-semibold" style={{ backgroundColor: previewColor, color: previewForeground }}>
                  {strings.sampleAction}
                </button>
                <button type="button" className="rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: previewColor, color: previewColor }}>
                  {strings.previewSecondary}
                </button>
              </div>
              <table className="w-full border-collapse text-left text-[10px]">
                <tbody>
                  <tr style={{ backgroundColor: `color-mix(in srgb, ${previewColor} 9%, transparent)` }}>
                    <td className="border border-slate-200 px-2 py-1">{strings.previewTableItem}</td>
                    <td className="border border-slate-200 px-2 py-1">{strings.previewTableAmount}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const SIDEBAR_VISIBILITY_OPTIONS = [
  { to: '/dashboard', label: 'Dashboard', protected: true },
  { to: '/sales/new', label: 'POS Billing (F2)' },
  { to: '/sales', label: 'Sales & Invoices' },
  { to: '/masters', label: 'Masters' },
  { to: '/suppliers', label: 'Suppliers' },
  { to: '/purchases', label: 'Purchases (F4)' },
  { to: '/stock', label: 'Stock & Frame No.' },
  { to: '/customers', label: 'Customers' },
  { to: '/ledger', label: 'Ledger & Payments' },
  { to: '/gst', label: 'GST & Accounting' },
  { to: '/reports', label: 'Reports & Analytics' },
  { to: '/firms', label: 'Firm Management' },
  { to: '/staff', label: 'Staff & Roles', protected: true },
  { to: '/sync', label: 'Offline Sync' },
  { to: '/license', label: 'License & Plan' },
  { to: '/security', label: 'Backup & Security' },
  { to: '/help', label: 'Help & Video Guide' },
  { to: '/profile', label: 'My Profile' },
  { to: '/settings', label: 'Settings', protected: true },
];

export function ExperienceAudioPanel({ preferences, canManage, onSave, saving }) {
  const [form, setForm] = useState(preferences || {});
  const audio = form.audio || {};
  const shortcuts = form.shortcuts || {};
  const hiddenSidebarItems = Array.isArray(form.hidden_sidebar_items) ? form.hidden_sidebar_items : [];
  const functionKeys = Array.from({ length: 12 }, (_, index) => `F${index + 1}`);

  useEffect(() => setForm(preferences || {}), [preferences]);

  function toggleSidebarItem(route, isVisible) {
    setForm((current) => {
      const prev = Array.isArray(current.hidden_sidebar_items) ? current.hidden_sidebar_items : [];
      const next = isVisible
        ? prev.filter((item) => item !== route)
        : [...new Set([...prev, route])];
      return { ...current, hidden_sidebar_items: next };
    });
  }

  function resetSidebarVisibility() {
    setForm((current) => ({ ...current, hidden_sidebar_items: [] }));
  }

  function updateAudio(key, value) {
    setForm((current) => ({
      ...current,
      audio: {
        startup_chime: current.audio?.startup_chime !== false,
        login_voice: current.audio?.login_voice !== false,
        greeting_name: current.audio?.greeting_name === 'owner' ? 'owner' : 'shop',
        ...current.audio,
        [key]: value,
      },
    }));
  }

  function updateShortcut(key, value) {
    setForm((current) => ({
      ...current,
      shortcuts: {
        new_bill: current.shortcuts?.new_bill || 'F2',
        save_print: current.shortcuts?.save_print || 'F4',
        save_estimation: current.shortcuts?.save_estimation || 'F8',
        ...current.shortcuts,
        [key]: value,
      },
    }));
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(form); }} className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 border-b border-slate-200 pb-3">
          <h2 className="text-base font-bold text-slate-900">Experience &amp; Audio</h2>
          <p className="mt-1 text-xs text-slate-500">Choose the welcome sound, greeting, and shop-wide POS shortcuts.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs">
            <span>Startup Branding Chime</span>
            <input type="checkbox" disabled={!canManage} checked={audio.startup_chime !== false} onChange={(event) => updateAudio('startup_chime', event.target.checked)} />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs">
            <span>Login Voice Welcome</span>
            <input type="checkbox" disabled={!canManage} checked={audio.login_voice !== false} onChange={(event) => updateAudio('login_voice', event.target.checked)} />
          </label>
          <label className="rounded-lg border border-slate-200 p-3 text-xs md:col-span-2">
            <span className="mb-1.5 block font-semibold text-slate-700">Welcome speaks</span>
            <select disabled={!canManage} value={audio.greeting_name || 'shop'} onChange={(event) => updateAudio('greeting_name', event.target.value)} className="w-full rounded border border-slate-300 bg-white px-3 py-2">
              <option value="shop">Shop Name</option>
              <option value="owner">Owner Name</option>
            </select>
          </label>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-base font-bold text-slate-900">Experience &amp; Shortcuts</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ['new_bill', 'New POS Bill'],
            ['save_print', 'Save & Print Bill'],
            ['save_estimation', 'Save Estimation'],
          ].map(([key, label]) => (
            <label key={key} className="text-xs font-semibold text-slate-700">
              {label}
              <select disabled={!canManage} value={shortcuts[key] || ({ new_bill: 'F2', save_print: 'F4', save_estimation: 'F8' }[key])} onChange={(event) => updateShortcut(key, event.target.value)} className="mt-1.5 w-full rounded border border-slate-300 bg-white px-3 py-2 font-mono">
                {functionKeys.map((functionKey) => <option key={functionKey}>{functionKey}</option>)}
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Sidebar Visibility (Shop Owner)</h2>
            <p className="mt-1 text-xs text-slate-500">
              Hide optional sidebar buttons to simplify navigation. Dashboard, Settings, and Staff &amp; Roles always stay visible.
            </p>
          </div>
          <button
            type="button"
            disabled={!canManage || hiddenSidebarItems.length === 0}
            onClick={resetSidebarVisibility}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            Reset to default
          </button>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {SIDEBAR_VISIBILITY_OPTIONS.map((item) => {
            const isHidden = !item.protected && hiddenSidebarItems.includes(item.to);
            return (
              <label
                key={item.to}
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                  item.protected ? 'border-slate-200 bg-slate-50 text-slate-500' : 'border-slate-200 bg-white text-slate-800'
                }`}
              >
                <span className="font-medium truncate">{item.label}</span>
                {item.protected ? (
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 shrink-0">
                    Required
                  </span>
                ) : (
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={!isHidden}
                    onChange={(event) => toggleSidebarItem(item.to, event.target.checked)}
                  />
                )}
              </label>
            );
          })}
        </div>
        <button type="submit" disabled={!canManage || saving} className="mt-4 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer">
          {saving ? 'Saving…' : 'Save Experience Settings'}
        </button>
      </section>
    </form>
  );
}

export function GeneralSettingsPanel({ data, canManage, onSave, saving }) {
  const { locale } = useLanguage();
  const strings = locale.settings.generalPanel;
  const [form, setForm] = useState(data || {});
  const [autoStatus, setAutoStatus] = useState(null);

  useEffect(() => {
    setForm(data || {});
  }, [data]);

  useEffect(() => {
    apiClient
      .get('/system/auto-status')
      .then((res) => setAutoStatus(res.data))
      .catch(() => {});
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(form);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Settings2 className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">{strings.title}</h2>
            <p className="text-xs text-slate-500">{strings.subtitle}</p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? locale.settings.saving : strings.save}
        </button>
      </div>

      {autoStatus && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {strings.autoUpdate}: {autoStatus.auto_updater?.manifest_configured ? strings.active : strings.notConfigured} (v
            {autoStatus.current_version || '1.0.0'})
          </span>
          {autoStatus.shop_account_type === 'REGISTERED' &&
          autoStatus.license_status === 'ACTIVE' &&
          autoStatus.vps_backup?.vps_configured ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 font-semibold text-indigo-700">
              <Cloud className="w-3.5 h-3.5" />
              {strings.vpsAutoBackup}: {strings.active}
              {autoStatus.vps_backup?.last_auto_backup_at
                ? ` (${strings.lastAutoSynced}: ${new Date(autoStatus.vps_backup.last_auto_backup_at).toLocaleDateString()})`
                : ''}
            </span>
          ) : autoStatus.shop_account_type === 'REGISTERED' && autoStatus.license_status === 'ACTIVE' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-semibold text-amber-800">
              {strings.vpsAutoBackup}: {strings.notConfigured}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-semibold text-amber-800">
              {strings.localBackupOnly}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.defaultStartup}</label>
          <select
            disabled={!canManage}
            value={form.startup_screen || '/dashboard'}
            onChange={(e) => setForm({ ...form, startup_screen: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="/dashboard">{locale.nav.items['/dashboard']} (/dashboard)</option>
            <option value="/sales/new">{locale.nav.items['/sales/new']} (/sales/new)</option>
            <option value="/sales">{locale.nav.items['/sales']} (/sales)</option>
            <option value="/purchases">{locale.nav.items['/purchases']} (/purchases)</option>
            <option value="/ledger">{locale.nav.items['/ledger']} (/ledger)</option>
            <option value="/gst">{locale.nav.items['/gst']} (/gst)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.financialYear}</label>
          <select
            disabled={!canManage}
            value={form.default_financial_year || '2026-27'}
            onChange={(e) => setForm({ ...form, default_financial_year: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="2025-26">FY 2025-26 (Apr 2025 – Mar 2026)</option>
            <option value="2026-27">FY 2026-27 (Apr 2026 – Mar 2027)</option>
            <option value="2027-28">FY 2027-28 (Apr 2027 – Mar 2028)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.scannerMode}</label>
          <select
            disabled={!canManage}
            value={form.barcode_scanner_mode || 'USB_HID'}
            onChange={(e) => setForm({ ...form, barcode_scanner_mode: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="USB_HID">{strings.usbScanner}</option>
            <option value="CAMERA">{strings.cameraScanner}</option>
            <option value="MANUAL">{strings.manualScanner}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            {strings.autoLogout}
          </label>
          <input
            type="number"
            min="0"
            max="480"
            disabled={!canManage}
            placeholder="0"
            value={form.auto_logout_minutes === 0 ? '' : (form.auto_logout_minutes ?? '')}
            onChange={(e) => setForm({ ...form, auto_logout_minutes: e.target.value.replace(/^0+(?=\d)/, '') })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.inventoryUnit}</label>
          <input
            type="text"
            readOnly
            value={strings.inventoryUnitValue}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.currency}</label>
          <input
            type="text"
            readOnly
            value={strings.currencyValue}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
          />
        </div>
      </div>
    </form>
  );
}

export function ShopProfilePanel({ profile, canManage, onSave, saving }) {
  const { locale } = useLanguage();
  const strings = locale.settings.profilePanel;
  const [form, setForm] = useState(profile || {});

  useEffect(() => {
    setForm(profile || {});
  }, [profile]);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      alert(strings.logoTooLarge);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, logo_url: String(reader.result || '') }));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(form);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-[#0F3D91]" />
          <div>
            <h2 className="text-base font-bold text-slate-900">{strings.title}</h2>
            <p className="text-xs text-slate-500">{strings.subtitle}</p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? locale.settings.saving : strings.save}
        </button>
      </div>

      {/* Logo Uploader */}
      <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
        <div className="w-20 h-20 rounded-xl border border-slate-300 bg-white flex items-center justify-center overflow-hidden">
          {form.logo_url ? (
            <img src={form.logo_url} alt={strings.logoAlt} className="w-full h-full object-contain" />
          ) : (
            <ImagePlus className="w-6 h-6 text-slate-400" />
          )}
        </div>
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-800">{strings.logoTitle}</div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100">
              <ImagePlus className="w-3.5 h-3.5" />
              {strings.uploadLogo}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={!canManage}
                onChange={handleLogoUpload}
                className="hidden"
              />
            </label>
            {form.logo_url && canManage && (
              <button
                type="button"
                onClick={() => setForm({ ...form, logo_url: '' })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-xs text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="w-3.5 h-3.5" /> {strings.removeLogo}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.shopCode}</label>
          <input
            type="text"
            readOnly
            value={form.shop_code || form.code || ''}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.displayName}</label>
          <input
            type="text"
            required
            disabled={!canManage}
            value={form.shop_name || form.name || ''}
            onChange={(e) => setForm({ ...form, shop_name: e.target.value, name: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.legalName}</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.legal_name || ''}
            onChange={(e) => setForm({ ...form, legal_name: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.ownerMobile}</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.phone || ''}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.ownerEmail}</label>
          <input
            type="email"
            disabled={!canManage}
            placeholder="vaibhavpawase143@gmail.com"
            value={form.owner_email || form.email || ''}
            onChange={(e) => setForm({ ...form, owner_email: e.target.value, email: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.whatsapp}</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.whatsapp_no || ''}
            onChange={(e) => setForm({ ...form, whatsapp_no: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.email}</label>
          <input
            type="email"
            disabled={!canManage}
            value={form.email || ''}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.address}</label>
          <textarea
            rows={2}
            disabled={!canManage}
            value={form.address || ''}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.city}</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.city || ''}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.district}</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.district || ''}
            onChange={(e) => setForm({ ...form, district: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.pincode}</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.pincode || ''}
            onChange={(e) => setForm({ ...form, pincode: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.state}</label>
          <select
            disabled={!canManage}
            value={form.state || 'Maharashtra'}
            onChange={(e) => setForm({ ...form, state: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {strings.states[st] || st}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.gstStatus}</label>
          <select
            disabled={!canManage}
            value={form.gst_status || 'Regular'}
            onChange={(e) => setForm({ ...form, gst_status: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="Regular">{strings.regularGst}</option>
            <option value="Composition">{strings.composition}</option>
            <option value="Non-GST">{strings.nonGst}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.gstin}</label>
          <input
            type="text"
            maxLength={15}
            disabled={!canManage || form.gst_status === 'Non-GST'}
            placeholder="27AABCP1234F1Z5"
            value={form.gstin || ''}
            onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.pan}</label>
          <input
            type="text"
            maxLength={10}
            disabled={!canManage}
            placeholder="ABCDE1234F"
            value={form.pan_number || ''}
            onChange={(e) => setForm({ ...form, pan_number: e.target.value.toUpperCase() })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">{strings.aadhar}</label>
          <input
            type="text"
            maxLength={12}
            disabled={!canManage}
            placeholder="123456789012"
            value={form.aadhar_number || ''}
            onChange={(e) => setForm({ ...form, aadhar_number: e.target.value.replace(/\D/g, '') })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
          />
        </div>
      </div>
    </form>
  );
}
