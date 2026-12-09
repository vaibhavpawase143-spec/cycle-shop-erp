import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, LayoutTemplate, Printer, Save } from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { DEFAULT_COLUMN_HEADERS, InvoiceDocument } from '../components/sales/InvoicePrintModal';

const DEFAULT_VISIBLE = {
  show_hsn: true,
  show_frame_no: true,
  show_e_cycle_serials: true,
  show_mrp: true,
  show_discount: true,
  show_gst_split: true,
  show_warranty: true,
  show_bank_details: true,
  show_upi_qr: true,
  show_payment_split: true,
  bilingual_labels: true,
  filler_rows_count: 2,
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
      column_headers: { ...DEFAULT_COLUMN_HEADERS },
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
        const hf = list[0].header_footer_json || {};
        setForm((prev) => ({
          id: list[0].id,
          template_name: list[0].template_name,
          paper_size: list[0].paper_size,
          is_default: list[0].is_default,
          logo_config_json: list[0].logo_config_json || prev.logo_config_json,
          visible_fields_json: { ...DEFAULT_VISIBLE, ...(list[0].visible_fields_json || {}) },
          header_footer_json: {
            ...prev.header_footer_json,
            ...hf,
            column_headers: { ...DEFAULT_COLUMN_HEADERS, ...(hf.column_headers || {}) },
          },
          terms_and_conditions: list[0].terms_and_conditions || '',
        }));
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

  const sampleInvoice = {
    invoice_no: 'RET-20261209-001',
    invoice_date: new Date().toISOString(),
    invoice_type: 'RETAIL',
    billing_mode: 'GST',
    payment_status: 'PARTIAL',
    shop_name: activeShop?.name || 'Patil Cycle Hub',
    shop_city: activeShop?.city || 'Pune',
    shop_state: activeShop?.state || 'Maharashtra',
    shop_phone: activeShop?.phone || '9876543210',
    firm_legal_name: activeShop?.name || 'Patil Cycle Hub',
    firm_gstin: activeShop?.gstin || '27AABCP1234F1Z5',
    firm_bank_name: 'HDFC Bank',
    firm_account_no: '50200012345678',
    firm_ifsc_code: 'HDFC0001234',
    firm_upi_id: 'patilcycles@hdfcbank',
    customer_name: 'Aarav Kulkarni',
    customer_mobile: '9822011223',
    customer_city: 'Pune',
    subtotal: 29000,
    discount_amount: 1000,
    additional_charges: 0,
    cgst_amount: 700,
    sgst_amount: 700,
    igst_amount: 0,
    grand_total: 29400,
    paid_amount: 20000,
    balance_amount: 9400,
    items: [
      {
        id: 'sample-1',
        brand_name: 'Hero',
        model_name: 'Lectro C5X E-Cycle',
        sku: 'LEC-C5X-275',
        size: '27.5T',
        color: 'Matte Black',
        frame_number_snapshot: 'LECTRO-C5X-2026-0001',
        e_cycle_serials_json: {
          battery_no: 'BAT-LC5X-9001',
          motor_no: 'MOT-LC5X-9001',
          charger_no: 'CHG-LC5X-9001',
        },
        hsn_code: '87120010',
        mrp: 31999,
        selling_price: 29000,
        item_discount: 1000,
        gst_rate: 5,
        gst_amount: 1400,
        line_total: 29400,
      },
    ],
    payments: [
      { payment_mode: 'CASH', amount: 12000 },
      { payment_mode: 'UPI', amount: 8000 },
    ],
    warranties: [
      {
        id: 'w-1',
        frame_number: 'LECTRO-C5X-2026-0001',
        warranty_type: 'FULL_CYCLE_AND_BATTERY',
        end_date: new Date(Date.now() + 365 * 86400000).toISOString(),
      },
    ],
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/sales" className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h2 className="text-base font-bold text-slate-900">Visual Bill Customizer &amp; Print Designer</h2>
            <p className="text-xs text-slate-500">
              Customize A4, A5 &amp; 80mm/58mm thermal bills, column headers, filler rows, HSN, Frame/E-Cycle serials &amp; UPI QR
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          Test Print Preview
        </button>
      </div>

      {savedMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4" /> {savedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 text-xs">
        <form onSubmit={handleSave} className="xl:col-span-6 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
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
                    const hf = found.header_footer_json || {};
                    setForm((prev) => ({
                      id: found.id,
                      template_name: found.template_name,
                      paper_size: found.paper_size,
                      is_default: found.is_default,
                      logo_config_json: found.logo_config_json || prev.logo_config_json,
                      visible_fields_json: { ...DEFAULT_VISIBLE, ...(found.visible_fields_json || {}) },
                      header_footer_json: {
                        ...prev.header_footer_json,
                        ...hf,
                        column_headers: { ...DEFAULT_COLUMN_HEADERS, ...(hf.column_headers || {}) },
                      },
                      terms_and_conditions: found.terms_and_conditions || '',
                    }));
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
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 bg-white"
              >
                <option value="A4">A4 Full Page</option>
                <option value="A5">A5 Half Page</option>
                <option value="80MM">80mm Thermal</option>
                <option value="58MM">58mm Thermal</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Filler Rows (A4/A5)</label>
              <input
                type="number"
                min={0}
                max={10}
                value={form.visible_fields_json.filler_rows_count ?? 0}
                onChange={(e) =>
                  setForm({
                    ...form,
                    visible_fields_json: {
                      ...form.visible_fields_json,
                      filler_rows_count: Math.max(0, Math.min(10, Number(e.target.value) || 0)),
                    },
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <p className="font-semibold text-slate-700 mb-2">Section &amp; Column Toggles</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                ['show_frame_no', 'Show Frame Number'],
                ['show_e_cycle_serials', 'Show Battery / Motor / Charger'],
                ['show_hsn', 'Show HSN Code (87120010)'],
                ['show_mrp', 'Show MRP Column'],
                ['show_discount', 'Show Discount Column & Line'],
                ['show_gst_split', 'Show CGST/SGST Split'],
                ['show_warranty', 'Show Warranty Coverage'],
                ['show_bank_details', 'Show Bank & IFSC Details'],
                ['show_upi_qr', 'Show UPI QR Code'],
                ['show_payment_split', 'Show Split Payment Breakdown'],
                ['bilingual_labels', 'Marathi / English Labels'],
              ].map(([key, label]) => (
                <label key={key} className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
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
            <p className="font-semibold text-slate-700 mb-2">Editable Table Column Headers</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                ['item', 'Item Col'],
                ['hsn', 'HSN Col'],
                ['mrp', 'MRP Col'],
                ['rate', 'Rate Col'],
                ['discount', 'Discount Col'],
                ['gst', 'GST Col'],
                ['total', 'Total Col'],
              ].map(([colKey, label]) => (
                <div key={colKey}>
                  <label className="block text-[11px] text-slate-500 mb-0.5">{label}</label>
                  <input
                    type="text"
                    value={form.header_footer_json.column_headers?.[colKey] || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        header_footer_json: {
                          ...form.header_footer_json,
                          column_headers: {
                            ...(form.header_footer_json.column_headers || DEFAULT_COLUMN_HEADERS),
                            [colKey]: e.target.value,
                          },
                        },
                      })
                    }
                    className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Terms &amp; Conditions</label>
            <textarea
              rows={2}
              value={form.terms_and_conditions}
              onChange={(e) => setForm({ ...form, terms_and_conditions: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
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

        {/* Live Print Preview */}
        <div className="xl:col-span-6 bg-slate-100 rounded-xl border border-slate-200 p-4 flex flex-col items-center overflow-x-auto">
          <div className="w-full flex items-center justify-between mb-3 text-xs text-slate-600">
            <span className="font-bold uppercase tracking-wide">Live Print Preview ({form.paper_size})</span>
            <span>Real-time updates</span>
          </div>
          <InvoiceDocument invoice={sampleInvoice} templateOverride={form} paperSizeOverride={form.paper_size} />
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
