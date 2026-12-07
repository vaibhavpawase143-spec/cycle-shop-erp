import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, LayoutTemplate, Save } from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';

const DEFAULT_VISIBLE = {
  show_hsn: true,
  show_frame_no: true,
  show_e_cycle_serials: true,
  show_warranty: true,
  show_bank_details: true,
  show_upi_qr: true,
  show_payment_split: true,
  bilingual_labels: true,
};

function InvoiceTemplatesContent({ activeShop }) {
  const shopId = activeShop?.id || '';
  const [templates, setTemplates] = useState([]);
  const [savedMsg, setSavedMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    id: null,
    template_name: 'Standard A4 Tax Invoice',
    paper_size: 'A4',
    is_default: true,
    logo_config_json: { show_logo: true, position: 'LEFT', logo_url: '' },
    visible_fields_json: DEFAULT_VISIBLE,
    header_footer_json: {
      header_title: 'TAX INVOICE',
      header_subtitle: 'Complete Bicycles & E-Cycles Showroom',
      footer_note: 'Thank you for riding with us!',
      signatory_label: 'Authorized Signatory',
    },
    terms_and_conditions:
      '1. Goods once sold will be exchanged/returned only per shop policy.\n2. Warranty applies to manufacturing defects per brand terms.',
  });

  async function loadTemplates() {
    if (!shopId) return;
    try {
      const { data } = await apiClient.get('/sales/templates');
      const list = data.templates || [];
      setTemplates(list);
      if (list[0]) {
        setForm({
          id: list[0].id,
          template_name: list[0].template_name,
          paper_size: list[0].paper_size,
          is_default: list[0].is_default,
          logo_config_json: list[0].logo_config_json || { show_logo: true, position: 'LEFT', logo_url: '' },
          visible_fields_json: { ...DEFAULT_VISIBLE, ...(list[0].visible_fields_json || {}) },
          header_footer_json: list[0].header_footer_json || form.header_footer_json,
          terms_and_conditions: list[0].terms_and_conditions || '',
        });
      }
    } catch (_err) {
      // ignore
    }
  }

  useEffect(() => {
    loadTemplates();
  }, [shopId]);

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      await apiClient.post('/sales/templates', form);
      setSavedMsg('Invoice template saved and synced.');
      loadTemplates();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to save template');
    } finally {
      setSaving(false);
    }
  }

  function toggleVisible(key) {
    setForm((prev) => ({
      ...prev,
      visible_fields_json: {
        ...prev.visible_fields_json,
        [key]: !prev.visible_fields_json[key],
      },
    }));
  }

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/sales" className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h2 className="text-base font-bold text-slate-900">Invoice Designer &amp; Customization</h2>
            <p className="text-xs text-slate-500">Customize A4, 80mm &amp; 58mm thermal receipts, logo, visible fields &amp; Marathi/English labels</p>
          </div>
        </div>
      </div>

      {savedMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4" /> {savedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
        <form onSubmit={handleSave} className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <LayoutTemplate className="w-4 h-4 text-[#0F3D91]" /> Template Settings
            </h3>
            {templates.length > 0 && (
              <select
                value={form.id || ''}
                onChange={(e) => {
                  const found = templates.find((t) => t.id === e.target.value);
                  if (found) {
                    setForm({
                      id: found.id,
                      template_name: found.template_name,
                      paper_size: found.paper_size,
                      is_default: found.is_default,
                      logo_config_json: found.logo_config_json || form.logo_config_json,
                      visible_fields_json: { ...DEFAULT_VISIBLE, ...(found.visible_fields_json || {}) },
                      header_footer_json: found.header_footer_json || form.header_footer_json,
                      terms_and_conditions: found.terms_and_conditions || '',
                    });
                  }
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.template_name} ({t.paper_size}) {t.is_default ? '★' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Template Name</label>
              <input
                required
                value={form.template_name}
                onChange={(e) => setForm({ ...form, template_name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Paper Size</label>
              <select
                value={form.paper_size}
                onChange={(e) => setForm({ ...form, paper_size: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value="A4">A4 Tax Invoice</option>
                <option value="80MM">80mm Thermal</option>
                <option value="58MM">58mm Thermal</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Header Title</label>
              <input
                value={form.header_footer_json.header_title}
                onChange={(e) =>
                  setForm({
                    ...form,
                    header_footer_json: { ...form.header_footer_json, header_title: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Footer Note</label>
              <input
                value={form.header_footer_json.footer_note}
                onChange={(e) =>
                  setForm({
                    ...form,
                    header_footer_json: { ...form.header_footer_json, footer_note: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <p className="font-semibold text-slate-700 mb-2">Visible Fields</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                ['show_frame_no', 'Show Frame Number'],
                ['show_e_cycle_serials', 'Show Battery / Motor Serials'],
                ['show_hsn', 'Show HSN Code (87120010)'],
                ['show_warranty', 'Show Warranty Coverage'],
                ['show_bank_details', 'Show Bank & IFSC Details'],
                ['show_upi_qr', 'Show UPI ID / QR'],
                ['show_payment_split', 'Show Split Payment Breakdown'],
                ['bilingual_labels', 'Marathi / English Bilingual Labels'],
              ].map(([key, label]) => (
                <label key={key} className="inline-flex items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(form.visible_fields_json[key])}
                    onChange={() => toggleVisible(key)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Terms &amp; Conditions</label>
            <textarea
              rows={3}
              value={form.terms_and_conditions}
              onChange={(e) => setForm({ ...form, terms_and_conditions: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={form.is_default}
              onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
            />
            Set as default invoice template for this shop
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Template'}
            </button>
          </div>
        </form>

        {/* Live Miniature Preview */}
        <div className="lg:col-span-5 bg-slate-100 rounded-xl border border-slate-200 p-5 flex justify-center items-start">
          <div
            className={`bg-white border border-slate-300 shadow-sm p-4 space-y-2 ${
              form.paper_size === '58MM' ? 'w-60 text-[10px]' : form.paper_size === '80MM' ? 'w-72 text-[11px]' : 'w-full'
            }`}
          >
            <div className="border-b border-slate-200 pb-2 text-center">
              <p className="font-bold text-[#0F3D91]">
                {form.header_footer_json.header_title}
                {form.visible_fields_json.bilingual_labels ? ' / कर बीजक' : ''}
              </p>
              <p className="font-extrabold text-sm">{activeShop?.name || 'CyclePro Showroom'}</p>
              <p className="text-[10px] text-slate-500">{form.header_footer_json.header_subtitle}</p>
            </div>
            <div className="border-b border-slate-200 pb-2">
              <p className="font-semibold">Hero Lectro C5X (1 PCS)</p>
              {form.visible_fields_json.show_frame_no && (
                <p className="font-mono text-[10px] text-[#0F3D91]">Frame: LECTRO-C5X-2026-0001</p>
              )}
              {form.visible_fields_json.show_e_cycle_serials && (
                <p className="font-mono text-[10px] text-slate-500">Bat: BAT-LC5X-9001 • Mot: MOT-LC5X-9001</p>
              )}
              {form.visible_fields_json.show_hsn && (
                <p className="font-mono text-[10px] text-slate-500">HSN: 87120010</p>
              )}
            </div>
            {form.visible_fields_json.show_warranty && (
              <p className="text-[10px] text-emerald-700">Warranty: 12 Months (Full Cycle + Battery/Motor)</p>
            )}
            <p className="text-[10px] text-slate-500 whitespace-pre-line">{form.terms_and_conditions}</p>
            <p className="text-center font-semibold text-[10px] pt-1 border-t border-slate-200">
              {form.header_footer_json.footer_note}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function InvoiceTemplatesPage() {
  return (
    <AppShell>
      {({ activeShop }) => <InvoiceTemplatesContent activeShop={activeShop} />}
    </AppShell>
  );
}
