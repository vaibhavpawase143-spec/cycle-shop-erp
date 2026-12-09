import { useEffect, useState } from 'react';
import { CheckCircle2, LayoutTemplate, Plus, Receipt, Save, ShieldAlert, Star, Trash2 } from 'lucide-react';
import { formatINR } from '../../utils/formatters';

const DEFAULT_VISIBLE = {
  show_frame_no: true,
  show_e_cycle_serials: true,
  show_hsn: true,
  show_discount_column: true,
  show_gst_breakdown: true,
  show_customer_gstin: true,
  show_customer_address: true,
  show_bank_details: true,
  show_upi_qr: true,
  show_warranty: true,
  show_signatory: true,
  show_payment_split: true,
  bilingual_labels: true,
};

const VISIBLE_TOGGLE_LABELS = [
  ['show_frame_no', 'Cycle Frame / Chassis No.'],
  ['show_e_cycle_serials', 'E-Cycle Battery / Motor / Charger Serials'],
  ['show_hsn', 'HSN Code (87120010 / 87116010)'],
  ['show_discount_column', 'Discount Column'],
  ['show_gst_breakdown', 'CGST / SGST / IGST Tax Breakdown'],
  ['show_customer_gstin', 'Customer GSTIN (B2B)'],
  ['show_customer_address', 'Customer Address'],
  ['show_bank_details', 'Shop Bank Account Details'],
  ['show_upi_qr', 'UPI Payment QR Block'],
  ['show_warranty', 'OEM Warranty Note'],
  ['show_signatory', 'Authorized Signatory Box'],
  ['bilingual_labels', 'Marathi + English Labels (मराठी/EN)'],
];

export default function BillingInvoicePanel({
  billing,
  approvalRules,
  templates,
  shopProfile,
  canManage,
  onSaveBilling,
  onSaveApprovals,
  onCreateTemplate,
  onUpdateTemplate,
  onSetDefaultTemplate,
  onDeleteTemplate,
  saving,
}) {
  const [billForm, setBillForm] = useState(billing || {});
  const [appForm, setAppForm] = useState(approvalRules || {});
  const [selectedTplId, setSelectedTplId] = useState('');
  const [tplForm, setTplForm] = useState({
    id: null,
    template_name: 'Standard A4 Tax Invoice',
    paper_size: 'A4',
    is_default: true,
    logo_config_json: { show_logo: true, position: 'LEFT', logo_size: 'MEDIUM' },
    visible_fields_json: DEFAULT_VISIBLE,
    header_footer_json: {
      header_title: 'TAX INVOICE',
      header_subtitle: 'Complete Bicycles & E-Cycles Showroom',
      tagline: 'Authorized Multi-Brand Cycle Showroom',
      jurisdiction_text: 'Subject to Local Jurisdiction',
      footer_note: 'Thank you for riding with us!',
      signatory_label: 'Authorized Signatory',
    },
    terms_and_conditions:
      '1. Complete bicycles & e-cycles sold in PCS only.\n2. Warranty valid per OEM manufacturer terms.',
  });

  useEffect(() => {
    setBillForm(billing || {});
  }, [billing]);

  useEffect(() => {
    setAppForm(approvalRules || {});
  }, [approvalRules]);

  useEffect(() => {
    if (templates && templates.length > 0) {
      const current = templates.find((t) => t.id === selectedTplId) || templates[0];
      setSelectedTplId(current.id);
      setTplForm({
        id: current.id,
        template_name: current.template_name,
        paper_size: current.paper_size || 'A4',
        is_default: Boolean(current.is_default),
        logo_config_json: { show_logo: true, position: 'LEFT', logo_size: 'MEDIUM', ...(current.logo_config_json || {}) },
        visible_fields_json: { ...DEFAULT_VISIBLE, ...(current.visible_fields_json || {}) },
        header_footer_json: {
          header_title: 'TAX INVOICE',
          header_subtitle: 'Complete Bicycles & E-Cycles Showroom',
          tagline: '',
          jurisdiction_text: 'Subject to Local Jurisdiction',
          footer_note: 'Thank you for riding with us!',
          signatory_label: 'Authorized Signatory',
          ...(current.header_footer_json || {}),
        },
        terms_and_conditions: current.terms_and_conditions || '',
      });
    }
  }, [templates]);

  const selectTemplate = (tpl) => {
    setSelectedTplId(tpl.id);
    setTplForm({
      id: tpl.id,
      template_name: tpl.template_name,
      paper_size: tpl.paper_size || 'A4',
      is_default: Boolean(tpl.is_default),
      logo_config_json: { show_logo: true, position: 'LEFT', logo_size: 'MEDIUM', ...(tpl.logo_config_json || {}) },
      visible_fields_json: { ...DEFAULT_VISIBLE, ...(tpl.visible_fields_json || {}) },
      header_footer_json: tpl.header_footer_json || {},
      terms_and_conditions: tpl.terms_and_conditions || '',
    });
  };

  const startNewTemplate = () => {
    setSelectedTplId('NEW');
    setTplForm({
      id: null,
      template_name: 'Thermal 80mm Receipt',
      paper_size: '80MM',
      is_default: false,
      logo_config_json: { show_logo: true, position: 'CENTER', logo_size: 'SMALL' },
      visible_fields_json: { ...DEFAULT_VISIBLE, show_bank_details: false },
      header_footer_json: {
        header_title: 'RETAIL BILL',
        header_subtitle: 'Bicycles & E-Cycles',
        tagline: '',
        jurisdiction_text: 'Subject to Local Jurisdiction',
        footer_note: 'Visit again! Free 30-day service checkup.',
        signatory_label: 'For Showroom',
      },
      terms_and_conditions: '1. Exchange within 7 days in unused condition.',
    });
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    if (tplForm.id) {
      await onUpdateTemplate(tplForm.id, tplForm);
    } else {
      await onCreateTemplate(tplForm);
    }
  };

  const paper = tplForm.paper_size || 'A4';
  const vis = tplForm.visible_fields_json || DEFAULT_VISIBLE;
  const hf = tplForm.header_footer_json || {};
  const logoCfg = tplForm.logo_config_json || {};

  return (
    <div className="space-y-6">
      {/* Billing Configuration */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveBilling(billForm);
        }}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[#0F3D91]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">3A. Billing Rules &amp; Document Numbering</h2>
              <p className="text-xs text-slate-500">Prefixes, round-off logic, strict Frame No. enforcement &amp; warranty default</p>
            </div>
          </div>
          <button
            type="submit"
            disabled={!canManage || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Billing Rules
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Default Billing Mode</label>
            <select
              disabled={!canManage}
              value={billForm.default_billing_mode || 'GST'}
              onChange={(e) => setBillForm({ ...billForm, default_billing_mode: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="GST">Regular Tax Invoice (GST)</option>
              <option value="COMPOSITION">Composition Bill of Supply</option>
              <option value="NON_GST">Non-GST Bill</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Default Invoice Type</label>
            <select
              disabled={!canManage}
              value={billForm.default_invoice_type || 'RETAIL'}
              onChange={(e) => setBillForm({ ...billForm, default_invoice_type: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="RETAIL">Retail POS (B2C)</option>
              <option value="WHOLESALE">Wholesale B2B</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Round-Off Rule</label>
            <select
              disabled={!canManage}
              value={billForm.round_off_rule || 'NEAREST'}
              onChange={(e) => setBillForm({ ...billForm, round_off_rule: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="NEAREST">Nearest Rupee (Standard GST)</option>
              <option value="UP">Round Up (Ceiling)</option>
              <option value="DOWN">Round Down (Floor)</option>
              <option value="NONE">Exact Paise (No Round-off)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Default Warranty (Months)</label>
            <input
              type="number"
              min="0"
              max="120"
              disabled={!canManage}
              value={billForm.default_warranty_months ?? 12}
              onChange={(e) => setBillForm({ ...billForm, default_warranty_months: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {['retail', 'wholesale', 'purchase', 'quotation'].map((doc) => (
            <div key={doc}>
              <label className="block text-xs font-medium text-slate-600 mb-1 capitalize">{doc} Prefix</label>
              <input
                type="text"
                disabled={!canManage}
                value={billForm.prefixes?.[doc] || ''}
                onChange={(e) =>
                  setBillForm({
                    ...billForm,
                    prefixes: { ...(billForm.prefixes || {}), [doc]: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-4 pt-2 text-xs">
          <label className="inline-flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={billForm.mandatory_frame_no !== false}
              onChange={(e) => setBillForm({ ...billForm, mandatory_frame_no: e.target.checked })}
            />
            Mandatory Cycle Frame No. Scan Before Billing
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={billForm.walkin_customer_default !== false}
              onChange={(e) => setBillForm({ ...billForm, walkin_customer_default: e.target.checked })}
            />
            Quick Walk-in Customer Default in Retail POS
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-400">
            <input type="checkbox" checked={false} readOnly disabled />
            Negative Stock Disallowed (Locked for Frame-level Accuracy)
          </label>
        </div>
      </form>

      {/* Owner Approval Rules */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveApprovals(appForm);
        }}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-amber-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">3B. Owner Approval Guardrails</h2>
              <p className="text-xs text-slate-500">Require explicit Owner approval on sensitive showroom transactions</p>
            </div>
          </div>
          <button
            type="submit"
            disabled={!canManage || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Guardrails
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {[
            ['require_owner_bill_cancel', 'Bill / Invoice Cancellation'],
            ['require_owner_high_discount', 'High Discount Beyond Threshold %'],
            ['require_owner_stock_adjustment', 'Manual Stock / Frame Adjustment'],
            ['require_owner_backdated_entry', 'Backdated Voucher / Bill Entry'],
            ['require_owner_purchase_return_edit', 'Purchase Return / Purchase Edit'],
          ].map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer"
            >
              <span className="font-medium text-slate-800">{label}</span>
              <input
                type="checkbox"
                disabled={!canManage}
                checked={Boolean(appForm[key])}
                onChange={(e) => setAppForm({ ...appForm, [key]: e.target.checked })}
                className="w-4 h-4 accent-[#0F3D91]"
              />
            </label>
          ))}
          <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <span className="font-medium text-slate-800">Staff Max Discount %</span>
            <input
              type="number"
              min="0"
              max="100"
              disabled={!canManage}
              value={appForm.high_discount_threshold_percent ?? 10}
              onChange={(e) =>
                setAppForm({ ...appForm, high_discount_threshold_percent: Number(e.target.value) })
              }
              className="w-20 rounded border border-slate-300 px-2 py-1 text-right font-semibold"
            />
          </div>
        </div>
      </form>

      {/* Visual Logo-to-Footer Invoice Customizer */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="w-5 h-5 text-[#0F3D91]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                3C. Logo-to-Footer Visual Invoice Customizer (A4 / 80mm / 58mm)
              </h2>
              <p className="text-xs text-slate-500">
                Live preview updates as you toggle Frame No., E-Cycle Serials, HSN, UPI QR &amp; Marathi/English headers
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/sales/templates"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3176]"
            >
              <LayoutTemplate className="w-3.5 h-3.5" /> Open Full Visual Customizer &rarr;
            </a>
            <button
              type="button"
              disabled={!canManage}
              onClick={startNewTemplate}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" /> New Template
            </button>
          </div>
        </div>

        {/* Saved Templates Chips */}
        <div className="flex flex-wrap gap-2">
          {(templates || []).map((tpl) => (
            <div
              key={tpl.id}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs ${
                selectedTplId === tpl.id
                  ? 'border-[#0F3D91] bg-blue-50 text-[#0F3D91] font-semibold'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <button type="button" onClick={() => selectTemplate(tpl)} className="flex items-center gap-1.5">
                {tpl.is_default && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />}
                <span>{tpl.template_name}</span>
                <span className="px-1.5 py-0.5 rounded bg-white text-[10px] font-mono">{tpl.paper_size}</span>
              </button>
              {canManage && !tpl.is_default && (
                <>
                  <button
                    type="button"
                    onClick={() => onSetDefaultTemplate(tpl.id)}
                    title="Set Default"
                    className="text-slate-500 hover:text-amber-600"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    title="Delete Template"
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left Editor */}
          <form onSubmit={handleSaveTemplate} className="xl:col-span-6 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Template Name</label>
                <input
                  type="text"
                  required
                  disabled={!canManage}
                  value={tplForm.template_name}
                  onChange={(e) => setTplForm({ ...tplForm, template_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Paper Format Switcher</label>
                <div className="grid grid-cols-3 gap-1">
                  {['A4', '80MM', '58MM'].map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setTplForm({ ...tplForm, paper_size: sz })}
                      className={`py-2 rounded-lg font-semibold border ${
                        paper === sz
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={logoCfg.show_logo !== false}
                  onChange={(e) =>
                    setTplForm({
                      ...tplForm,
                      logo_config_json: { ...logoCfg, show_logo: e.target.checked },
                    })
                  }
                />
                Show Shop Logo
              </label>
              <select
                disabled={!canManage}
                value={logoCfg.position || 'LEFT'}
                onChange={(e) =>
                  setTplForm({ ...tplForm, logo_config_json: { ...logoCfg, position: e.target.value } })
                }
                className="rounded border border-slate-300 px-2 py-1.5 bg-white"
              >
                <option value="LEFT">Logo: Left</option>
                <option value="CENTER">Logo: Center</option>
                <option value="RIGHT">Logo: Right</option>
              </select>
              <select
                disabled={!canManage}
                value={logoCfg.logo_size || 'MEDIUM'}
                onChange={(e) =>
                  setTplForm({ ...tplForm, logo_config_json: { ...logoCfg, logo_size: e.target.value } })
                }
                className="rounded border border-slate-300 px-2 py-1.5 bg-white"
              >
                <option value="SMALL">Size: Small</option>
                <option value="MEDIUM">Size: Medium</option>
                <option value="LARGE">Size: Large</option>
              </select>
            </div>

            <div>
              <div className="font-semibold text-slate-700 mb-2">Visible Invoice Fields</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {VISIBLE_TOGGLE_LABELS.map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={Boolean(vis[key])}
                      onChange={() =>
                        setTplForm({
                          ...tplForm,
                          visible_fields_json: { ...vis, [key]: !vis[key] },
                        })
                      }
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 mb-1">Header Title</label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={hf.header_title || ''}
                  onChange={(e) =>
                    setTplForm({ ...tplForm, header_footer_json: { ...hf, header_title: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Tagline / Subtitle</label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={hf.tagline || hf.header_subtitle || ''}
                  onChange={(e) =>
                    setTplForm({ ...tplForm, header_footer_json: { ...hf, tagline: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Jurisdiction Text</label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={hf.jurisdiction_text || ''}
                  onChange={(e) =>
                    setTplForm({ ...tplForm, header_footer_json: { ...hf, jurisdiction_text: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Thank-You Footer</label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={hf.footer_note || ''}
                  onChange={(e) =>
                    setTplForm({ ...tplForm, header_footer_json: { ...hf, footer_note: e.target.value } })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-600 mb-1">Terms &amp; Conditions</label>
              <textarea
                rows={3}
                disabled={!canManage}
                value={tplForm.terms_and_conditions || ''}
                onChange={(e) => setTplForm({ ...tplForm, terms_and_conditions: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={Boolean(tplForm.is_default)}
                  onChange={(e) => setTplForm({ ...tplForm, is_default: e.target.checked })}
                />
                Set as Default Template
              </label>

              <button
                type="submit"
                disabled={!canManage || saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {tplForm.id ? 'Update Template' : 'Create Template'}
              </button>
            </div>
          </form>

          {/* Right Live Preview */}
          <div className="xl:col-span-6 bg-slate-100 rounded-xl p-4 flex flex-col items-center justify-start border border-slate-200">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-3">
              Live {paper} Preview
            </div>

            <div
              className={`bg-white text-slate-900 shadow-md border border-slate-300 p-4 transition-all ${
                paper === '58MM'
                  ? 'w-[240px] font-mono text-[10px]'
                  : paper === '80MM'
                  ? 'w-[310px] font-mono text-[11px]'
                  : 'w-full text-xs'
              }`}
            >
              {/* Header */}
              <div
                className={`border-b border-slate-300 pb-2 flex gap-3 ${
                  logoCfg.position === 'CENTER'
                    ? 'flex-col items-center text-center'
                    : logoCfg.position === 'RIGHT'
                    ? 'flex-row-reverse justify-between text-right'
                    : 'items-start justify-between'
                }`}
              >
                {logoCfg.show_logo !== false && (
                  <div
                    className={`rounded border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0 ${
                      logoCfg.logo_size === 'LARGE'
                        ? 'w-14 h-14'
                        : logoCfg.logo_size === 'SMALL'
                        ? 'w-8 h-8'
                        : 'w-11 h-11'
                    }`}
                  >
                    {shopProfile?.logo_url ? (
                      <img src={shopProfile.logo_url} alt="Logo" className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-[9px] font-bold text-slate-400">LOGO</span>
                    )}
                  </div>
                )}
                <div>
                  <div className="font-bold text-sm uppercase tracking-wide">
                    {shopProfile?.shop_name || 'Pawar Cycle Works'}
                  </div>
                  <div className="text-[11px] text-slate-600">{hf.tagline || hf.header_subtitle}</div>
                  {shopProfile?.gstin && (
                    <div className="text-[10px] font-mono">GSTIN: {shopProfile.gstin}</div>
                  )}
                </div>
              </div>

              <div className="text-center font-bold py-1.5 border-b border-slate-200 uppercase">
                {hf.header_title || 'TAX INVOICE'} {vis.bilingual_labels ? '/ कर बीजक' : ''}
              </div>

              {/* Customer & Invoice Info */}
              <div className="py-2 border-b border-slate-200 flex justify-between gap-2 text-[11px]">
                <div>
                  <div className="font-semibold">
                    {vis.bilingual_labels ? 'Customer / ग्राहक:' : 'Customer:'} Rajesh Patil
                  </div>
                  {vis.show_customer_address && (
                    <div className="text-slate-600">Main Road, Sangamner</div>
                  )}
                  {vis.show_customer_gstin && (
                    <div className="font-mono text-[10px]">GSTIN: 27AADCR1234F1Z2</div>
                  )}
                </div>
                <div className="text-right">
                  <div className="font-semibold">RET-20261207-001</div>
                  <div className="text-slate-600">07/12/2026</div>
                </div>
              </div>

              {/* Sample Line Item */}
              <div className="py-2 border-b border-slate-200 space-y-1">
                <div className="flex justify-between font-semibold border-b border-slate-100 pb-1">
                  <span>Item (PCS)</span>
                  <span>Total</span>
                </div>
                <div className="flex justify-between">
                  <div>
                    <div className="font-semibold">Hero Lectro C5 E-Cycle (1 PCS)</div>
                    {vis.show_hsn && <div className="text-[10px] text-slate-500">HSN: 87116010</div>}
                    {vis.show_frame_no && (
                      <div className="text-[10px] font-mono">Frame: HL-2026-99812</div>
                    )}
                    {vis.show_e_cycle_serials && (
                      <div className="text-[10px] font-mono text-slate-600">
                        Bat: BAT-7712 · Motor: MOT-4410
                      </div>
                    )}
                  </div>
                  <div className="text-right tabular-nums">
                    <div>{formatINR(32000)}</div>
                    {vis.show_discount_column && (
                      <div className="text-[10px] text-emerald-700">-₹500 Disc</div>
                    )}
                  </div>
                </div>
              </div>

              {/* GST Breakdown */}
              {vis.show_gst_breakdown && (
                <div className="py-1.5 border-b border-slate-200 text-[10px] space-y-0.5 text-slate-600">
                  <div className="flex justify-between">
                    <span>Taxable Value</span>
                    <span>{formatINR(28125)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>CGST (6%) + SGST (6%)</span>
                    <span>{formatINR(3375)}</span>
                  </div>
                </div>
              )}

              <div className="py-1.5 flex justify-between font-bold text-sm border-b border-slate-300">
                <span>{vis.bilingual_labels ? 'Grand Total / एकूण' : 'Grand Total'}</span>
                <span>{formatINR(31500)}</span>
              </div>

              {/* Footer */}
              <div className="pt-2 space-y-1.5 text-[10px] text-slate-600">
                {vis.show_warranty && (
                  <div className="text-emerald-800 font-medium">
                    Warranty: 12 Months OEM Frame &amp; Battery Coverage
                  </div>
                )}
                <div className="flex justify-between items-end gap-2">
                  <div className="space-y-0.5">
                    {vis.show_bank_details && <div>Bank: HDFC Current A/c · IFSC HDFC0001234</div>}
                    {hf.jurisdiction_text && <div className="italic">{hf.jurisdiction_text}</div>}
                  </div>
                  {vis.show_upi_qr && (
                    <div className="w-10 h-10 border border-slate-400 flex items-center justify-center text-[8px] font-bold">
                      UPI QR
                    </div>
                  )}
                </div>
                {tplForm.terms_and_conditions && (
                  <div className="whitespace-pre-line border-t border-slate-100 pt-1 text-[9px]">
                    {tplForm.terms_and_conditions}
                  </div>
                )}
                <div className="flex justify-between items-end pt-2">
                  <span className="font-medium text-slate-800">{hf.footer_note}</span>
                  {vis.show_signatory && (
                    <span className="border-t border-slate-400 pt-0.5 font-semibold">
                      {hf.signatory_label || 'Authorized Signatory'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
