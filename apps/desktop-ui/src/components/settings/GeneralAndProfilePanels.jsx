import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Cloud, ImagePlus, Save, Settings2, Trash2 } from 'lucide-react';
import apiClient from '../../api/client';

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

export function GeneralSettingsPanel({ data, canManage, onSave, saving }) {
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
            <h2 className="text-base font-bold text-slate-900">1. General Showroom Defaults</h2>
            <p className="text-xs text-slate-500">Startup navigation, barcode reader mode & idle security lock</p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save General'}
        </button>
      </div>

      {autoStatus && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Auto-Update: {autoStatus.auto_updater?.manifest_configured ? 'Active' : 'Not Configured'} (v
            {autoStatus.current_version || '1.0.0'})
          </span>
          {autoStatus.shop_account_type === 'REGISTERED' &&
          autoStatus.license_status === 'ACTIVE' &&
          autoStatus.vps_backup?.vps_configured ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 font-semibold text-indigo-700">
              <Cloud className="w-3.5 h-3.5" />
              Oracle VPS Auto-Backup: Active
              {autoStatus.vps_backup?.last_auto_backup_at
                ? ` (${new Date(autoStatus.vps_backup.last_auto_backup_at).toLocaleDateString()})`
                : ''}
            </span>
          ) : autoStatus.shop_account_type === 'REGISTERED' && autoStatus.license_status === 'ACTIVE' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-semibold text-amber-800">
              Oracle VPS Auto-Backup: Not Configured
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-semibold text-amber-800">
              Local Auto-Backup Only
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Default Startup Screen</label>
          <select
            disabled={!canManage}
            value={form.startup_screen || '/dashboard'}
            onChange={(e) => setForm({ ...form, startup_screen: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="/dashboard">Dashboard Overview (/dashboard)</option>
            <option value="/sales/new">POS Counter Billing (/sales/new)</option>
            <option value="/sales">Sales Register (/sales)</option>
            <option value="/purchases">Purchase Management (/purchases)</option>
            <option value="/ledger">Ledger &amp; Payments (/ledger)</option>
            <option value="/gst">GST &amp; Accounting (/gst)</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Default Indian Financial Year</label>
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
          <label className="block text-xs font-medium text-slate-600 mb-1">Barcode / Frame Scanner Mode</label>
          <select
            disabled={!canManage}
            value={form.barcode_scanner_mode || 'USB_HID'}
            onChange={(e) => setForm({ ...form, barcode_scanner_mode: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="USB_HID">USB / 2.4GHz Plug-and-Play Keyboard Wedge</option>
            <option value="CAMERA">Webcam / Mobile Barcode Scanner</option>
            <option value="MANUAL">Manual Frame Number Entry Only</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Auto-Logout Idle Timer (Minutes, 0 = Disabled)
          </label>
          <input
            type="number"
            min="0"
            max="480"
            disabled={!canManage}
            value={form.auto_logout_minutes ?? 0}
            onChange={(e) => setForm({ ...form, auto_logout_minutes: Number(e.target.value) })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Inventory Base Unit (Locked)</label>
          <input
            type="text"
            readOnly
            value="PCS (Complete Bicycles & E-Cycles Only)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Primary Currency (Locked)</label>
          <input
            type="text"
            readOnly
            value="INR (₹ Indian Rupee)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
          />
        </div>
      </div>
    </form>
  );
}

export function ShopProfilePanel({ profile, canManage, onSave, saving }) {
  const [form, setForm] = useState(profile || {});

  useEffect(() => {
    setForm(profile || {});
  }, [profile]);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      alert('Logo image must be smaller than 1 MB');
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
            <h2 className="text-base font-bold text-slate-900">2. Shop Profile &amp; Business Identity</h2>
            <p className="text-xs text-slate-500">Showroom address, state (place of supply), GSTIN &amp; invoice logo</p>
          </div>
        </div>
        <button
          type="submit"
          disabled={!canManage || saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save Profile'}
        </button>
      </div>

      {/* Logo Uploader */}
      <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
        <div className="w-20 h-20 rounded-xl border border-slate-300 bg-white flex items-center justify-center overflow-hidden">
          {form.logo_url ? (
            <img src={form.logo_url} alt="Shop Logo" className="w-full h-full object-contain" />
          ) : (
            <ImagePlus className="w-6 h-6 text-slate-400" />
          )}
        </div>
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-800">Showroom Logo (Printed on A4 &amp; Thermal Bills)</div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100">
              <ImagePlus className="w-3.5 h-3.5" />
              Upload Logo (PNG/JPG &lt; 1MB)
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
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Shop Code (Read-Only)</label>
          <input
            type="text"
            readOnly
            value={form.shop_code || form.code || ''}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-500"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Shop Display Name *</label>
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
          <label className="block text-xs font-medium text-slate-600 mb-1">Legal Entity Name</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.legal_name || ''}
            onChange={(e) => setForm({ ...form, legal_name: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Owner Mobile Number</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.phone || ''}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Owner Email (Login &amp; Password Reset)</label>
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
          <label className="block text-xs font-medium text-slate-600 mb-1">WhatsApp Business No.</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.whatsapp_no || ''}
            onChange={(e) => setForm({ ...form, whatsapp_no: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Email Address</label>
          <input
            type="email"
            disabled={!canManage}
            value={form.email || ''}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="md:col-span-3">
          <label className="block text-xs font-medium text-slate-600 mb-1">Full Showroom Address</label>
          <textarea
            rows={2}
            disabled={!canManage}
            value={form.address || ''}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">City / Taluka</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.city || ''}
            onChange={(e) => setForm({ ...form, city: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">District</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.district || ''}
            onChange={(e) => setForm({ ...form, district: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Pincode</label>
          <input
            type="text"
            disabled={!canManage}
            value={form.pincode || ''}
            onChange={(e) => setForm({ ...form, pincode: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">State (GST Place of Supply)</label>
          <select
            disabled={!canManage}
            value={form.state || 'Maharashtra'}
            onChange={(e) => setForm({ ...form, state: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">GST Registration Status</label>
          <select
            disabled={!canManage}
            value={form.gst_status || 'Regular'}
            onChange={(e) => setForm({ ...form, gst_status: e.target.value })}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="Regular">Regular GST Dealer</option>
            <option value="Composition">Composition Dealer</option>
            <option value="Non-GST">Non-GST / Unregistered</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">15-Digit GSTIN</label>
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
          <label className="block text-xs font-medium text-slate-600 mb-1">PAN Number (10-Char)</label>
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
          <label className="block text-xs font-medium text-slate-600 mb-1">Aadhar Number (12-Digit)</label>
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
