import { useEffect, useState } from 'react';
import { CheckCircle2, LayoutTemplate, Plus, Receipt, Save, ShieldAlert, Star, Trash2 } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { useLanguage } from '../../i18n/LanguageContext';
import { SETTINGS_COMPONENT_STRINGS } from '../../i18n/settingsComponentStrings';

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
  ['show_frame_no', 'frameToggle'],
  ['show_e_cycle_serials', 'serialToggle'],
  ['show_hsn', 'hsnToggle'],
  ['show_discount_column', 'discountToggle'],
  ['show_gst_breakdown', 'gstToggle'],
  ['show_customer_gstin', 'gstinToggle'],
  ['show_customer_address', 'addressToggle'],
  ['show_bank_details', 'bankToggle'],
  ['show_upi_qr', 'qrToggle'],
  ['show_warranty', 'warrantyToggle'],
  ['show_signatory', 'signatoryToggle'],
  ['bilingual_labels', 'bilingualToggle'],
];

export default function BillingInvoicePanel({
  billing,
  approvalRules,
  templates,
  shopProfile,
  canManage,
  onSaveBilling,
  customBillFields = [],
  onSaveCustomBillFields,
  onSaveApprovals,
  onCreateTemplate,
  onUpdateTemplate,
  onSetDefaultTemplate,
  onDeleteTemplate,
  saving,
}) {
  const { language } = useLanguage();
  const s = SETTINGS_COMPONENT_STRINGS[language] || SETTINGS_COMPONENT_STRINGS.en;
  const [billForm, setBillForm] = useState(billing || {});
  const [appForm, setAppForm] = useState(approvalRules || {});
  const [customFields, setCustomFields] = useState(customBillFields || []);
  const [selectedTplId, setSelectedTplId] = useState('');
  const [tplForm, setTplForm] = useState({
    id: null,
    template_name: s.standardTemplate,
    paper_size: 'A4',
    is_default: true,
    logo_config_json: { show_logo: true, position: 'LEFT', logo_size: 'MEDIUM' },
    visible_fields_json: DEFAULT_VISIBLE,
    header_footer_json: {
      header_title: s.taxHeader,
      header_subtitle: s.cycleSubtitle,
      tagline: s.tagline,
      jurisdiction_text: s.jurisdiction,
      footer_note: s.thankYou,
      signatory_label: s.authorizedSignatory,
    },
    terms_and_conditions:
      s.standardTerms,
  });

  useEffect(() => {
    setBillForm(billing || {});
  }, [billing]);

  useEffect(() => {
    setAppForm(approvalRules || {});
  }, [approvalRules]);

  useEffect(() => {
    setCustomFields(customBillFields || []);
  }, [customBillFields]);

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
          header_title: s.taxHeader,
          header_subtitle: s.cycleSubtitle,
          tagline: '',
          jurisdiction_text: s.jurisdiction,
          footer_note: s.thankYou,
          signatory_label: s.authorizedSignatory,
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
      template_name: s.thermalTemplate,
      paper_size: '80MM',
      is_default: false,
      logo_config_json: { show_logo: true, position: 'CENTER', logo_size: 'SMALL' },
      visible_fields_json: { ...DEFAULT_VISIBLE, show_bank_details: false },
      header_footer_json: {
        header_title: s.retailHeader,
        header_subtitle: s.bicycleSubtitle,
        tagline: '',
        jurisdiction_text: s.jurisdiction,
        footer_note: s.visitAgain,
        signatory_label: s.forShowroom,
      },
      terms_and_conditions: s.exchangeTerms,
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
              <h2 className="text-base font-bold text-slate-900">{s.billingTitle}</h2>
              <p className="text-xs text-slate-500">{s.billingSubtitle}</p>
            </div>
          </div>
          <button
            type="submit"
            disabled={!canManage || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3174] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> {s.saveBilling}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{s.defaultBillingMode}</label>
            <select
              disabled={!canManage}
              value={billForm.default_billing_mode || 'GST'}
              onChange={(e) => setBillForm({ ...billForm, default_billing_mode: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="GST">{s.regularGst}</option>
              <option value="COMPOSITION">{s.compositionBill}</option>
              <option value="NON_GST">{s.nonGstBill}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{s.defaultInvoiceType}</label>
            <select
              disabled={!canManage}
              value={billForm.default_invoice_type || 'RETAIL'}
              onChange={(e) => setBillForm({ ...billForm, default_invoice_type: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="RETAIL">{s.retailPos}</option>
              <option value="WHOLESALE">{s.wholesale}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{s.roundOffRule}</label>
            <select
              disabled={!canManage}
              value={billForm.round_off_rule || 'NEAREST'}
              onChange={(e) => setBillForm({ ...billForm, round_off_rule: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="NEAREST">{s.nearestRupee}</option>
              <option value="UP">{s.roundUp}</option>
              <option value="DOWN">{s.roundDown}</option>
              <option value="NONE">{s.exactPaise}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">{s.defaultWarranty}</label>
            <input
              type="number"
              min="0"
              max="120"
              disabled={!canManage}
              placeholder="12"
              value={billForm.default_warranty_months === 0 ? '' : (billForm.default_warranty_months ?? '')}
              onChange={(e) => setBillForm({ ...billForm, default_warranty_months: e.target.value.replace(/^0+(?=\d)/, '') })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {[
            ['retail', s.retailPrefix],
            ['wholesale', s.wholesalePrefix],
            ['purchase', s.purchasePrefix],
            ['quotation', s.quotationPrefix],
          ].map(([doc, label]) => (
            <div key={doc}>
              <label className="block text-xs font-medium text-slate-600 mb-1">{label}</label>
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
            {s.mandatoryFrame}
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={billForm.walkin_customer_default !== false}
              onChange={(e) => setBillForm({ ...billForm, walkin_customer_default: e.target.checked })}
            />
            {s.walkinDefault}
          </label>
          <label className="inline-flex items-center gap-2 font-medium text-slate-400">
            <input type="checkbox" checked={false} readOnly disabled />
            {s.negativeStock}
          </label>
        </div>
      </form>

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Custom Dynamic Bill Fields</h2>
            <p className="mt-1 text-xs text-slate-500">
              Add shop-specific details to billing and optionally print them on A4 and thermal receipts.
            </p>
          </div>
          <button
            type="button"
            disabled={!canManage || saving}
            onClick={() => onSaveCustomBillFields(customFields)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Save Fields
          </button>
        </div>

        <div className="space-y-3">
          {customFields.map((field, index) => (
            <div key={field.id} className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 lg:grid-cols-[1.4fr_1fr_1.4fr_auto]">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Label</label>
                <input
                  disabled={!canManage}
                  value={field.label || ''}
                  onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, label: event.target.value } : item))}
                  maxLength={100}
                  className="w-full rounded border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Type</label>
                <select
                  disabled={!canManage}
                  value={field.field_type || 'text'}
                  onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, field_type: event.target.value } : item))}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {['text', 'number', 'select', 'date'].map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </div>
              {field.field_type === 'select' ? (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">Options (comma separated)</label>
                  <input
                    disabled={!canManage}
                    value={(field.options || []).join(', ')}
                    onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, options: event.target.value.split(',').map((option) => option.trim()).filter(Boolean) } : item))}
                    placeholder="Yes, No"
                    className="w-full rounded border border-slate-300 px-2.5 py-2 text-xs"
                  />
                </div>
              ) : (
                <div className="flex items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={Boolean(field.required)}
                      onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, required: event.target.checked } : item))}
                    />
                    Required
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={Boolean(field.show_on_print)}
                      onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, show_on_print: event.target.checked } : item))}
                    />
                    Show on Print
                  </label>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {field.field_type === 'select' && (
                  <>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" disabled={!canManage} checked={Boolean(field.required)} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, required: event.target.checked } : item))} />
                      Required
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" disabled={!canManage} checked={Boolean(field.show_on_print)} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, show_on_print: event.target.checked } : item))} />
                      Print
                    </label>
                  </>
                )}
                <label className="inline-flex items-center gap-1.5">
                  <input type="checkbox" disabled={!canManage} checked={field.active !== false} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, active: event.target.checked } : item))} />
                  Active
                </label>
                <button type="button" disabled={!canManage || index === 0} onClick={() => setCustomFields((fields) => fields.map((item, i) => i === index - 1 ? fields[index] : i === index ? fields[index - 1] : item))} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40" aria-label="Move field up">↑</button>
                <button type="button" disabled={!canManage || index === customFields.length - 1} onClick={() => setCustomFields((fields) => fields.map((item, i) => i === index + 1 ? fields[index] : i === index ? fields[index + 1] : item))} className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40" aria-label="Move field down">↓</button>
                <button type="button" disabled={!canManage} onClick={() => setCustomFields((fields) => fields.filter((_, i) => i !== index))} className="rounded border border-rose-200 p-1.5 text-rose-600 disabled:opacity-40" aria-label="Delete field"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
          {customFields.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">No custom bill fields yet.</p>}
        </div>
        <button
          type="button"
          disabled={!canManage || customFields.length >= 30}
          onClick={() => setCustomFields((fields) => [...fields, {
            id: globalThis.crypto?.randomUUID?.() || `bill-field-${Date.now()}`,
            label: '',
            field_type: 'text',
            options: [],
            required: false,
            show_on_print: true,
            active: true,
          }])}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" /> Add Custom Field
        </button>
      </section>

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
              <h2 className="text-base font-bold text-slate-900">{s.approvalTitle}</h2>
              <p className="text-xs text-slate-500">{s.approvalSubtitle}</p>
            </div>
          </div>
          <button
            type="submit"
            disabled={!canManage || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> {s.saveGuardrails}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {[
            ['require_owner_bill_cancel', s.billCancel],
            ['require_owner_high_discount', s.highDiscount],
            ['require_owner_stock_adjustment', s.stockAdjustment],
            ['require_owner_backdated_entry', s.backdatedEntry],
            ['require_owner_purchase_return_edit', s.purchaseReturnEdit],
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
            <span className="font-medium text-slate-800">{s.staffMaxDiscount}</span>
            <input
              type="number"
              min="0"
              max="100"
              disabled={!canManage}
              placeholder="10"
              value={appForm.high_discount_threshold_percent === 0 ? '' : (appForm.high_discount_threshold_percent ?? '')}
              onChange={(e) =>
                setAppForm({ ...appForm, high_discount_threshold_percent: e.target.value.replace(/^0+(?=\d)/, '') })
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
                {s.customizerTitle}
              </h2>
              <p className="text-xs text-slate-500">
                {s.customizerSubtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/sales/templates"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F3D91] text-white text-xs font-semibold hover:bg-[#0c3176]"
            >
              <LayoutTemplate className="w-3.5 h-3.5" /> {s.openCustomizer} &rarr;
            </a>
            <button
              type="button"
              disabled={!canManage}
              onClick={startNewTemplate}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" /> {s.newTemplate}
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
                    title={s.setDefault}
                    className="text-slate-500 hover:text-amber-600"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    title={s.deleteTemplate}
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
                <label className="block font-medium text-slate-600 mb-1">{s.templateName}</label>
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
                <label className="block font-medium text-slate-600 mb-1">{s.paperSwitcher}</label>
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
                {s.showLogo}
              </label>
              <select
                disabled={!canManage}
                value={logoCfg.position || 'LEFT'}
                onChange={(e) =>
                  setTplForm({ ...tplForm, logo_config_json: { ...logoCfg, position: e.target.value } })
                }
                className="rounded border border-slate-300 px-2 py-1.5 bg-white"
              >
                <option value="LEFT">{s.logoLeft}</option>
                <option value="CENTER">{s.logoCenter}</option>
                <option value="RIGHT">{s.logoRight}</option>
              </select>
              <select
                disabled={!canManage}
                value={logoCfg.logo_size || 'MEDIUM'}
                onChange={(e) =>
                  setTplForm({ ...tplForm, logo_config_json: { ...logoCfg, logo_size: e.target.value } })
                }
                className="rounded border border-slate-300 px-2 py-1.5 bg-white"
              >
                <option value="SMALL">{s.sizeSmall}</option>
                <option value="MEDIUM">{s.sizeMedium}</option>
                <option value="LARGE">{s.sizeLarge}</option>
              </select>
            </div>

            <div>
              <div className="font-semibold text-slate-700 mb-2">{s.visibleFields}</div>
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
                    <span>{s[label]}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-600 mb-1">{s.headerTitle}</label>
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
                <label className="block font-medium text-slate-600 mb-1">{s.taglineSubtitle}</label>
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
                <label className="block font-medium text-slate-600 mb-1">{s.jurisdictionText}</label>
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
                <label className="block font-medium text-slate-600 mb-1">{s.thankFooter}</label>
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
              <label className="block font-medium text-slate-600 mb-1">{s.termsConditions}</label>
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
                {s.setDefaultTemplate}
              </label>

              <button
                type="submit"
                disabled={!canManage || saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {tplForm.id ? s.updateTemplate : s.createTemplate}
              </button>
            </div>
          </form>

          {/* Right Live Preview */}
          <div className="xl:col-span-6 bg-slate-100 rounded-xl p-4 flex flex-col items-center justify-start border border-slate-200">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-3">
              {s.livePreview} {paper} {s.preview}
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
                {hf.header_title || s.taxInvoice} {vis.bilingual_labels ? (language === 'mr' ? '/ TAX INVOICE' : '/ कर बीजक') : ''}
              </div>

              {/* Customer & Invoice Info */}
              <div className="py-2 border-b border-slate-200 flex justify-between gap-2 text-[11px]">
                <div>
                  <div className="font-semibold">
                    {vis.bilingual_labels ? s.customerBilingual : s.customer} Rajesh Patil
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
                  <span>{s.itemPcs}</span>
                  <span>{s.total}</span>
                </div>
                <div className="flex justify-between">
                  <div>
                    <div className="font-semibold">Hero Lectro C5 E-Cycle (1 PCS)</div>
                    {vis.show_hsn && <div className="text-[10px] text-slate-500">HSN: 87116010</div>}
                    {vis.show_frame_no && (
                      <div className="text-[10px] font-mono">{s.frameLabel} HL-2026-99812</div>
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
                      <div className="text-[10px] text-emerald-700">-₹500 {s.discLabel}</div>
                    )}
                  </div>
                </div>
              </div>

              {/* GST Breakdown */}
              {vis.show_gst_breakdown && (
                <div className="py-1.5 border-b border-slate-200 text-[10px] space-y-0.5 text-slate-600">
                  <div className="flex justify-between">
                    <span>{s.taxableValue}</span>
                    <span>{formatINR(28125)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{s.gstBreakdown}</span>
                    <span>{formatINR(3375)}</span>
                  </div>
                </div>
              )}

              <div className="py-1.5 flex justify-between font-bold text-sm border-b border-slate-300">
                <span>{vis.bilingual_labels ? (language === 'mr' ? 'एकूण रक्कम / Grand Total' : 'Grand Total / एकूण') : s.grandTotal}</span>
                <span>{formatINR(31500)}</span>
              </div>

              {/* Footer */}
              <div className="pt-2 space-y-1.5 text-[10px] text-slate-600">
                {vis.show_warranty && (
                  <div className="text-emerald-800 font-medium">
                    {s.warrantyCoverage}
                  </div>
                )}
                <div className="flex justify-between items-end gap-2">
                  <div className="space-y-0.5">
                    {vis.show_bank_details && <div>{s.bankLabel} HDFC Current A/c · IFSC HDFC0001234</div>}
                    {hf.jurisdiction_text && <div className="italic">{hf.jurisdiction_text}</div>}
                  </div>
                  {vis.show_upi_qr && (
                    <div className="w-10 h-10 border border-slate-400 flex items-center justify-center text-[8px] font-bold">
                      {s.upiQr}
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
                      {hf.signatory_label || s.authorizedSignatory}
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
