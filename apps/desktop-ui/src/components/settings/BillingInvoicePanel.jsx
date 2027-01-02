import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, LayoutTemplate, Plus, Printer, Receipt, RotateCcw, Save, ShieldAlert, Star, Trash2 } from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { useLanguage } from '../../i18n/LanguageContext';
import { SETTINGS_COMPONENT_STRINGS } from '../../i18n/settingsComponentStrings';
import DynamicInvoiceRenderer from '../sales/DynamicInvoiceRenderer';

const CUSTOM_FIELD_ZONES = [
  { value: 'HEADER', label: 'Header (Shop Banner)' },
  { value: 'INVOICE_META', label: 'Invoice Meta' },
  { value: 'CUSTOMER_BLOCK', label: 'Customer / Bill To' },
  { value: 'BEFORE_TOTALS', label: 'Before Totals' },
  { value: 'FOOTER', label: 'Footer' },
];

const normalizeCustomField = (field = {}, idx = 0) => ({
  ...field,
  zone: field.zone || 'INVOICE_META',
  sort_order: Number.isInteger(Number(field.sort_order)) ? Number(field.sort_order) : idx,
  align: field.align || 'LEFT',
  width: field.width || 'HALF',
  show_label: field.show_label !== false,
  show_on_retail: field.show_on_retail !== false,
  show_on_wholesale: field.show_on_wholesale !== false,
  show_on_thermal: field.show_on_thermal !== false,
});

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
  const [customFields, setCustomFields] = useState(() => (customBillFields || []).map(normalizeCustomField));
  const [highlightedFieldId, setHighlightedFieldId] = useState(null);
  const [previewPaperSize, setPreviewPaperSize] = useState('A4');
  const [previewInvoiceType, setPreviewInvoiceType] = useState('RETAIL');
  const [selectedTplId, setSelectedTplId] = useState('');
  const previewContainerRef = useRef(null);

  const handleTestPrint = () => {
    const sheetEl = previewContainerRef.current?.querySelector('[data-invoice-sheet="true"]');
    if (!sheetEl) {
      window.print();
      return;
    }
    const pageRule =
      previewPaperSize === 'THERMAL_80MM'
        ? '@page { size: 80mm auto; margin: 2.5mm; }'
        : previewPaperSize === 'A5'
        ? '@page { size: A5 portrait; margin: 5mm; }'
        : '@page { size: A4 portrait; margin: 6mm; }';

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }
    doc.open();
    doc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Test Print Preview</title>
    <style>
      ${pageRule}
      * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      html, body { margin: 0; padding: 0; background: #ffffff; height: auto; }
      [data-invoice-sheet="true"] {
        width: 100% !important;
        max-width: 100% !important;
        min-height: 0 !important;
        height: auto !important;
        transform: none !important;
        zoom: 1 !important;
        box-shadow: none !important;
      }
      .preview-active-field-highlight {
        outline: none !important;
        background: transparent !important;
      }
    </style>
  </head>
  <body>${sheetEl.outerHTML}</body>
</html>`);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1000);
      }
    }, 150);
  };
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
    setCustomFields((customBillFields || []).map(normalizeCustomField));
  }, [customBillFields]);

  const hasUnsavedFieldChanges = useMemo(
    () => JSON.stringify(customFields.map(normalizeCustomField)) !== JSON.stringify((customBillFields || []).map(normalizeCustomField)),
    [customFields, customBillFields]
  );

  const moveFieldInZone = (fieldId, direction) => {
    setCustomFields((prev) => {
      const target = prev.find((f) => f.id === fieldId);
      if (!target) return prev;
      const targetZone = target.zone || 'INVOICE_META';
      const zoneItems = prev
        .filter((f) => (f.zone || 'INVOICE_META') === targetZone)
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      const idx = zoneItems.findIndex((f) => f.id === fieldId);
      const swapIdx = idx + direction;
      if (idx < 0 || swapIdx < 0 || swapIdx >= zoneItems.length) return prev;
      const reordered = [...zoneItems];
      [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
      const orderById = new Map(reordered.map((item, i) => [item.id, i]));
      return prev.map((item) => (orderById.has(item.id) ? { ...item, sort_order: orderById.get(item.id) } : item));
    });
  };

  const resetFieldPositions = () => {
    setCustomFields((prev) =>
      prev.map((field, idx) => ({
        ...field,
        zone: 'INVOICE_META',
        sort_order: idx,
        align: 'LEFT',
        width: 'HALF',
        show_label: true,
        show_on_retail: true,
        show_on_wholesale: true,
        show_on_thermal: true,
      }))
    );
  };

  const previewInvoice = useMemo(() => {
    const sampleValues = {};
    for (const field of customFields) {
      if (field.field_type === 'select' && field.options?.length) {
        sampleValues[field.id] = field.options[0];
      } else if (field.field_type === 'number') {
        sampleValues[field.id] = '1234';
      } else if (field.field_type === 'date') {
        sampleValues[field.id] = '2026-12-19';
      } else {
        sampleValues[field.id] = `Sample ${field.label || 'Value'}`;
      }
    }
    return {
      invoice_no: previewInvoiceType === 'WHOLESALE' ? 'WHO/26-27/0001' : 'RET/26-27/0001',
      invoice_date: new Date().toISOString(),
      invoice_type: previewInvoiceType,
      billing_mode: 'GST',
      payment_status: 'PAID',
      shop_name: shopProfile?.name || 'CyclePro Demo Shop',
      shop_legal_name: shopProfile?.legal_name || shopProfile?.name || 'CyclePro Demo Shop',
      shop_address: shopProfile?.address || 'MG Road, Station Chowk',
      shop_city: shopProfile?.city || 'Pune',
      shop_pincode: shopProfile?.pincode || '411001',
      shop_phone: shopProfile?.phone || '9876543210',
      shop_gstin: shopProfile?.gstin || '27AABCU9603R1ZM',
      shop_state: shopProfile?.state || 'Maharashtra',
      shop_state_code: shopProfile?.state_code || '27',
      customer_name: previewInvoiceType === 'WHOLESALE' ? 'Patil Cycle Agencies' : 'Rahul Deshmukh',
      customer_mobile: '9822011223',
      customer_address: 'Shop 4, Main Market',
      customer_city: 'Pune',
      customer_gstin: previewInvoiceType === 'WHOLESALE' ? '27AAACB2894G1ZN' : '',
      subtotal: 12000,
      discount_amount: 0,
      additional_charges: 0,
      cgst_amount: 300,
      sgst_amount: 300,
      igst_amount: 0,
      round_off: 0,
      grand_total: 12600,
      paid_amount: 12600,
      balance_amount: 0,
      items: [
        {
          id: 'sample-1',
          model_name: 'Hero Sprint 26T',
          brand_name: 'Hero',
          size: '26T',
          color: 'Neon Red',
          hsn_code: '87120010',
          qty: previewInvoiceType === 'WHOLESALE' ? 2 : 1,
          mrp: previewInvoiceType === 'WHOLESALE' ? 6500 : 12500,
          selling_price: previewInvoiceType === 'WHOLESALE' ? 6000 : 12000,
          gst_rate: 5,
          gst_amount: 600,
          line_total: 12600,
          frame_number_snapshot: 'HS26T9001',
        },
      ],
      custom_bill_fields: customFields,
      custom_field_values: sampleValues,
    };
  }, [customFields, previewInvoiceType, shopProfile]);

  const activePreviewTemplate = useMemo(
    () => (templates || []).find((t) => t.id === selectedTplId) || (templates || [])[0] || null,
    [templates, selectedTplId]
  );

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
          if ((billForm.customer_bill_mode || 'SYSTEM_DEFAULT') === 'CUSTOM') {
            if (!String(billForm.default_customer_name || '').trim()) {
              window.alert('Default customer name is required when Customer Bill Mode is Custom.');
              return;
            }
            const cleanPhone = String(billForm.default_customer_phone || '').replace(/\D/g, '').slice(-10);
            if (cleanPhone && !/^[6-9]\d{9}$/.test(cleanPhone)) {
              window.alert('Default customer phone must be a valid 10-digit Indian mobile number.');
              return;
            }
          }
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

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Customer Bill Mode</label>
            <select
              disabled={!canManage}
              value={billForm.customer_bill_mode || 'SYSTEM_DEFAULT'}
              onChange={(e) => setBillForm({ ...billForm, customer_bill_mode: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="SYSTEM_DEFAULT">System Default (Walk-in)</option>
              <option value="CUSTOMER_NAME">Customer Name</option>
              <option value="PHONE">Phone Number</option>
              <option value="CUSTOM">Custom Default</option>
            </select>
          </div>

          {(billForm.customer_bill_mode || 'SYSTEM_DEFAULT') === 'CUSTOM' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Default Customer Name *</label>
                <input
                  type="text"
                  required
                  disabled={!canManage}
                  placeholder="e.g. Cash Customer"
                  value={billForm.default_customer_name || ''}
                  onChange={(e) => setBillForm({ ...billForm, default_customer_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Default Customer Phone (optional)</label>
                <input
                  type="tel"
                  disabled={!canManage}
                  maxLength={10}
                  placeholder="10-digit mobile"
                  value={billForm.default_customer_phone || ''}
                  onChange={(e) =>
                    setBillForm({
                      ...billForm,
                      default_customer_phone: e.target.value.replace(/\D/g, '').slice(0, 10),
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </>
          )}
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
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">Custom Dynamic Bill Fields &amp; Print Layout</h2>
              {hasUnsavedFieldChanges && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  Unsaved changes
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Configure custom bill fields, choose their exact print zone, alignment, width, and preview live on A4, A5, or Thermal bills.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canManage || saving || customFields.length === 0}
              onClick={resetFieldPositions}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Positions to Default
            </button>
            <button
              type="button"
              disabled={!canManage || saving}
              onClick={() => onSaveCustomBillFields(customFields)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> Save Layout
            </button>
          </div>
        </div>

        <div className="grid gap-6 grid-cols-1 2xl:grid-cols-[1.05fr_0.95fr] min-w-0">
          {/* Left: Field Editor & Position Controls */}
          <div className="space-y-3 min-w-0">
            {customFields.map((field, index) => {
              const currentZone = field.zone || 'INVOICE_META';
              const zoneSiblings = customFields
                .filter((f) => (f.zone || 'INVOICE_META') === currentZone)
                .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
              const zonePos = zoneSiblings.findIndex((f) => f.id === field.id);
              const isHighlighted = highlightedFieldId === field.id;

              return (
                <div
                  key={field.id}
                  onClick={() => setHighlightedFieldId(field.id)}
                  onFocus={() => setHighlightedFieldId(field.id)}
                  className={`space-y-3 rounded-lg border p-3.5 transition-colors min-w-0 ${
                    isHighlighted ? 'border-blue-500 bg-blue-50/40' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.4fr_0.9fr_1.2fr_auto]">
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">Label</label>
                      <input
                        disabled={!canManage}
                        value={field.label || ''}
                        onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, label: event.target.value } : item))}
                        maxLength={100}
                        placeholder="e.g. Delivery Boy"
                        className="w-full min-w-[140px] rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">Type</label>
                      <select
                        disabled={!canManage}
                        value={field.field_type || 'text'}
                        onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, field_type: event.target.value } : item))}
                        className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {['text', 'number', 'select', 'date'].map((type) => <option key={type} value={type}>{type}</option>)}
                      </select>
                    </div>
                    {field.field_type === 'select' ? (
                      <div className="min-w-0">
                        <label className="mb-1 block text-[11px] font-semibold text-slate-600">Options (comma separated)</label>
                        <input
                          disabled={!canManage}
                          value={(field.options || []).join(', ')}
                          onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, options: event.target.value.split(',').map((option) => option.trim()).filter(Boolean) } : item))}
                          placeholder="Yes, No"
                          className="w-full min-w-[140px] rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3 pt-4 text-xs">
                        <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
                          <input
                            type="checkbox"
                            disabled={!canManage}
                            checked={Boolean(field.required)}
                            onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, required: event.target.checked } : item))}
                          />
                          Required
                        </label>
                        <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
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
                    <div className="flex flex-wrap items-center gap-1.5 pt-4 text-xs">
                      {field.field_type === 'select' && (
                        <>
                          <label className="inline-flex items-center gap-1 whitespace-nowrap">
                            <input type="checkbox" disabled={!canManage} checked={Boolean(field.required)} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, required: event.target.checked } : item))} />
                            Req
                          </label>
                          <label className="inline-flex items-center gap-1 whitespace-nowrap">
                            <input type="checkbox" disabled={!canManage} checked={Boolean(field.show_on_print)} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, show_on_print: event.target.checked } : item))} />
                            Print
                          </label>
                        </>
                      )}
                      <label className="inline-flex items-center gap-1 whitespace-nowrap">
                        <input type="checkbox" disabled={!canManage} checked={field.active !== false} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, active: event.target.checked } : item))} />
                        Active
                      </label>
                      <button type="button" disabled={!canManage || zonePos <= 0} onClick={() => moveFieldInZone(field.id, -1)} className="rounded border border-slate-300 bg-white px-2 py-1 disabled:opacity-40" title="Move up within zone" aria-label="Move field up">↑</button>
                      <button type="button" disabled={!canManage || zonePos === -1 || zonePos >= zoneSiblings.length - 1} onClick={() => moveFieldInZone(field.id, 1)} className="rounded border border-slate-300 bg-white px-2 py-1 disabled:opacity-40" title="Move down within zone" aria-label="Move field down">↓</button>
                      <button type="button" disabled={!canManage} onClick={() => setCustomFields((fields) => fields.filter((_, i) => i !== index))} className="rounded border border-rose-200 bg-white p-1.5 text-rose-600 disabled:opacity-40" aria-label="Delete field"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>

                  {/* Position & Visibility Row */}
                  <div className="space-y-2 border-t border-slate-200/80 pt-2.5">
                    <div className="grid gap-2.5 grid-cols-1 sm:grid-cols-3">
                      <div className="min-w-0">
                        <label className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Print Zone</label>
                        <select
                          disabled={!canManage}
                          value={currentZone}
                          onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, zone: event.target.value } : item))}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          {CUSTOM_FIELD_ZONES.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Align</label>
                        <select
                          disabled={!canManage}
                          value={field.align || 'LEFT'}
                          onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, align: event.target.value } : item))}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="LEFT">Left</option>
                          <option value="CENTER">Center</option>
                          <option value="RIGHT">Right</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">Width</label>
                        <select
                          disabled={!canManage}
                          value={field.width || 'HALF'}
                          onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, width: event.target.value } : item))}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="HALF">Half (2-col)</option>
                          <option value="FULL">Full Row</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-700">
                      <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <input type="checkbox" disabled={!canManage} checked={field.show_label !== false} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, show_label: event.target.checked } : item))} />
                        Show Label
                      </label>
                      <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <input type="checkbox" disabled={!canManage} checked={field.show_on_retail !== false} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, show_on_retail: event.target.checked } : item))} />
                        Retail
                      </label>
                      <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <input type="checkbox" disabled={!canManage} checked={field.show_on_wholesale !== false} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, show_on_wholesale: event.target.checked } : item))} />
                        Wholesale
                      </label>
                      <label className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <input type="checkbox" disabled={!canManage} checked={field.show_on_thermal !== false} onChange={(event) => setCustomFields((fields) => fields.map((item, i) => i === index ? { ...item, show_on_thermal: event.target.checked } : item))} />
                        Thermal
                      </label>
                    </div>
                  </div>
                </div>
              );
            })}
            {customFields.length === 0 && (
              <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                No custom bill fields yet. Click Add Custom Field to place custom details on your bill.
              </p>
            )}
            <button
              type="button"
              disabled={!canManage || customFields.length >= 30}
              onClick={() => {
                const newId = globalThis.crypto?.randomUUID?.() || `bill-field-${Date.now()}`;
                setCustomFields((fields) => [
                  ...fields,
                  normalizeCustomField(
                    {
                      id: newId,
                      label: '',
                      field_type: 'text',
                      options: [],
                      required: false,
                      show_on_print: true,
                      active: true,
                      sort_order: fields.length,
                    },
                    fields.length
                  ),
                ]);
                setHighlightedFieldId(newId);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" /> Add Custom Field
            </button>
          </div>

          {/* Right: Live Real-Time Bill Preview */}
          <div className="rounded-xl border border-slate-200 bg-slate-100 p-3 flex flex-col gap-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 min-w-0">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-800">Live Real-Time Bill Preview</div>
                <div className="text-[11px] text-slate-500">Click any field above/left to highlight it here.</div>
              </div>
              <button
                type="button"
                onClick={handleTestPrint}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" /> Test Print Preview
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="inline-flex flex-wrap rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
                {[
                  { id: 'A4', label: 'A4' },
                  { id: 'A5', label: 'A5' },
                  { id: 'THERMAL_80MM', label: 'Thermal 80mm' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreviewPaperSize(opt.id)}
                    className={`rounded-md px-2.5 py-1 whitespace-nowrap ${
                      previewPaperSize === opt.id ? 'bg-[#0F3D91] text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex flex-wrap rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-semibold">
                {[
                  { id: 'RETAIL', label: 'Retail (RET)' },
                  { id: 'WHOLESALE', label: 'Wholesale (WHO)' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPreviewInvoiceType(opt.id)}
                    className={`rounded-md px-2.5 py-1 whitespace-nowrap ${
                      previewInvoiceType === opt.id ? 'bg-emerald-700 text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div
              ref={previewContainerRef}
              className="max-h-[680px] overflow-auto rounded-lg border border-slate-300 bg-white p-3"
            >
              <div
                style={{
                  width: previewPaperSize === 'THERMAL_80MM' ? '320px' : 'fit-content',
                  margin: '0 auto',
                }}
              >
                <DynamicInvoiceRenderer
                  invoice={previewInvoice}
                  templateConfig={activePreviewTemplate}
                  paperSizeOverride={previewPaperSize}
                  printable={true}
                  previewZoom={1}
                  highlightedFieldId={highlightedFieldId}
                />
              </div>
            </div>
          </div>
        </div>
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
