import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  LayoutTemplate,
  Plus,
  Printer,
  Save,
  Sparkles,
  Star,
  Upload,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import DynamicInvoiceRenderer from '../components/sales/DynamicInvoiceRenderer';
import {
  BUILTIN_PRESETS,
  COLUMN_DEFINITIONS,
  buildSamplePreviewInvoice,
  normalizeTemplateState,
} from '../utils/invoiceTemplateDefaults';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const ACCENT_SWATCHES = ['#0F3D91', '#7C2D12', '#047857', '#1E293B', '#B91C1C', '#4338CA'];

function AccordionSection({ title, subtitle, isOpen, onToggle, children }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
      >
        <div>
          <p className="text-xs font-bold text-slate-900">{title}</p>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        {isOpen ? (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
        )}
      </button>
      {isOpen && <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3">{children}</div>}
    </div>
  );
}

function InvoiceTemplatesContent({ activeShop }) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].invoiceTemplates;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const shopId = activeShop?.id || '';
  const [templates, setTemplates] = useState([]);
  const [firms, setFirms] = useState([]);
  const [shopProfile, setShopProfile] = useState(null);
  const [latestInvoice, setLatestInvoice] = useState(null);
  const [useRealInvoice, setUseRealInvoice] = useState(false);

  const [form, setForm] = useState(() => normalizeTemplateState(BUILTIN_PRESETS[0]));
  const [openSections, setOpenSections] = useState({
    general: true,
    branding: false,
    header_customer: false,
    columns: true,
    footer: false,
  });

  const [zoom, setZoom] = useState(0.75);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadData = useCallback(async () => {
    if (!shopId) return;
    setLoading(true);
    try {
      const [tplRes, invListRes] = await Promise.all([
        apiClient.get('/settings/invoice-templates'),
        apiClient.get('/sales/invoices', { params: { limit: 1 } }).catch(() => ({ data: { invoices: [] } })),
      ]);

      const list = tplRes.data?.templates || [];
      setTemplates(list);
      setFirms(tplRes.data?.firms || []);
      setShopProfile(tplRes.data?.shop_profile || null);

      if (list.length > 0) {
        const defTpl = list.find((t) => t.is_default) || list[0];
        setForm(normalizeTemplateState(defTpl));
      }

      const firstInvId = invListRes.data?.invoices?.[0]?.id;
      if (firstInvId) {
        const detail = await apiClient.get(`/sales/invoices/${firstInvId}`).catch(() => null);
        if (detail?.data?.invoice) {
          setLatestInvoice(detail.data.invoice);
        }
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to load invoice templates');
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedFirm = useMemo(
    () => firms.find((f) => f.id === form.firm_id) || firms[0] || null,
    [firms, form.firm_id]
  );

  const previewInvoice = useMemo(() => {
    if (useRealInvoice && latestInvoice) return latestInvoice;
    return buildSamplePreviewInvoice(shopProfile || activeShop, selectedFirm);
  }, [useRealInvoice, latestInvoice, shopProfile, activeShop, selectedFirm]);

  const toggleSection = (key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const updateConfig = (section, patch) => {
    setForm((prev) => ({
      ...prev,
      config_json: {
        ...prev.config_json,
        [section]: {
          ...prev.config_json[section],
          ...patch,
        },
      },
    }));
  };

  const updateColumn = (colKey, patch) => {
    setForm((prev) => ({
      ...prev,
      config_json: {
        ...prev.config_json,
        columns: {
          ...prev.config_json.columns,
          [colKey]: {
            ...prev.config_json.columns[colKey],
            ...patch,
          },
        },
      },
    }));
  };

  const handleLoadPreset = (presetKey) => {
    const preset = BUILTIN_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    const norm = normalizeTemplateState(preset);
    setForm((prev) => ({
      ...norm,
      id: prev.id,
      firm_id: prev.firm_id,
      is_default: prev.is_default,
    }));
    setStatusMsg(
      tr('Loaded "{{name}}" preset — click Save to keep changes.', { name: preset.template_name })
    );
    setErrorMsg('');
  };

  const handleNewBlank = () => {
    setForm({
      ...normalizeTemplateState(BUILTIN_PRESETS[0]),
      id: null,
      template_name: `Custom Bill Format ${templates.length + 1}`,
      is_default: false,
    });
    setStatusMsg('Started a new custom template.');
    setErrorMsg('');
  };

  const handleLogoFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 250 * 1024) {
      setErrorMsg('Logo image must be under 250 KB for fast thermal/A4 printing.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      updateConfig('branding', {
        logo_url: String(reader.result || ''),
        logo_position: form.config_json.branding.logo_position === 'NONE' ? 'LEFT' : form.config_json.branding.logo_position,
      });
    };
    reader.readAsDataURL(file);
  };

  const persistTemplate = async ({ setAsDefault = false } = {}) => {
    if (!form.template_name?.trim()) {
      setErrorMsg('Please enter a Template Name');
      return;
    }
    setSaving(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const payload = {
        ...form,
        is_default: setAsDefault ? true : form.is_default,
      };
      let savedTpl;
      if (form.id) {
        const res = await apiClient.put(`/settings/invoice-templates/${form.id}`, payload);
        savedTpl = res.data.template;
      } else {
        const res = await apiClient.post('/settings/invoice-templates', payload);
        savedTpl = res.data.template;
      }
      if (setAsDefault && savedTpl?.id) {
        const defRes = await apiClient.post(`/settings/invoice-templates/${savedTpl.id}/set-default`, {
          firm_id: form.firm_id || null,
        });
        savedTpl = defRes.data?.template || savedTpl;
      }
      await loadData();
      if (savedTpl) setForm(normalizeTemplateState(savedTpl));
      setStatusMsg(
        setAsDefault
          ? tr('"{{name}}" saved and set as Active Default template!', {
              name: savedTpl?.template_name,
            })
          : tr('"{{name}}" saved cleanly.', { name: savedTpl?.template_name })
      );
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to save invoice template');
    } finally {
      setSaving(false);
    }
  };

  const triggerTestPrint = () => {
    if (!previewModalOpen) {
      setPreviewModalOpen(true);
      setTimeout(() => window.print(), 250);
    } else {
      window.print();
    }
  };

  const cfg = form.config_json;

  return (
    <div className="space-y-4">
      {/* Top Action Header */}
      <div className="no-print bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/sales" className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <LayoutTemplate className="w-4 h-4 text-[#0F3D91]" />
              {language === 'mr' ? 'दृश्य चलन आणि बिल सानुकूलक' : 'Visual Invoice & Bill Customizer'}
            </h2>
            <p className="text-xs text-slate-500">
              {s.subtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handleNewBlank}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />{tr("New Template")}</button>

          <button
            type="button"
            onClick={() => setPreviewModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3D91] text-[#0F3D91] px-3 py-1.5 font-semibold hover:bg-blue-50 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />{tr("Print Preview")}</button>

          <button
            type="button"
            onClick={triggerTestPrint}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />{tr("Test Print")}</button>

          <button
            type="button"
            disabled={saving || loading}
            onClick={() => persistTemplate({ setAsDefault: false })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />{tr("Save Draft")}</button>

          <button
            type="button"
            disabled={saving || loading}
            onClick={() => persistTemplate({ setAsDefault: true })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer disabled:opacity-50"
          >
            <Star className="w-3.5 h-3.5" />
            {saving ? tr("Saving...") : tr("Save & Set Default")}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="no-print flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="no-print rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 font-medium">
          {errorMsg}
        </div>
      )}

      {/* Split-Screen Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL: Controls Accordion */}
        <div className="no-print xl:col-span-5 space-y-3 text-xs">
          {/* Template Selector & Presets Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Saved Templates (")}{templates.length})</label>
                <select
                  value={form.id || ''}
                  onChange={(e) => {
                    const found = templates.find((t) => t.id === e.target.value);
                    if (found) {
                      setForm(normalizeTemplateState(found));
                      setStatusMsg('');
                      setErrorMsg('');
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-medium"
                >
                  {!form.id && <option value="">{tr("Unsaved New Template")}</option>}
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.template_name} ({t.paper_size}){t.is_default ? tr(" ★ Default") : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />{tr("Load Starter Preset")}</label>
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleLoadPreset(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="">{tr("Apply preset layout...")}</option>
                  {BUILTIN_PRESETS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.template_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 1. General & Paper Size */}
          <AccordionSection
            title={tr("1. Template Name, Paper Size & Layout Style")}
            subtitle={`${form.paper_size} • ${form.layout_style}`}
            isOpen={openSections.general}
            onToggle={() => toggleSection('general')}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Template Name")}</label>
                <input
                  value={form.template_name}
                  onChange={(e) => setForm({ ...form, template_name: e.target.value })}
                  placeholder={tr("e.g. Pawar Cycles Vyapari A4")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Apply To Firm (Optional)")}</label>
                <select
                  value={form.firm_id || ''}
                  onChange={(e) => setForm({ ...form, firm_id: e.target.value || null })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="">{tr("All Firms (Shop Default)")}</option>
                  {firms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.legal_name} ({f.gst_registration_type})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">{tr("Paper Size")}</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['A4', 'A4 (210mm Full)'],
                  ['A5', 'A5 (148mm Half)'],
                  ['THERMAL_80MM', '80mm Thermal'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setForm((prev) => ({
                        ...prev,
                        paper_size: val,
                        config_json: {
                          ...prev.config_json,
                          columns: {
                            ...prev.config_json.columns,
                            min_filler_rows: val === 'THERMAL_80MM' ? 0 : prev.config_json.columns.min_filler_rows,
                          },
                        },
                      }));
                    }}
                    className={`rounded-lg border px-2 py-2 font-semibold cursor-pointer ${
                      form.paper_size === val || (val === 'THERMAL_80MM' && form.paper_size === '80MM')
                        ? 'border-[#0F3D91] bg-[#0F3D91] text-white'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">{tr("Layout Style")}</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['CLASSIC_BOXED', 'Classic Boxed'],
                  ['TRADITIONAL_VYAPARI', 'Vyapari Book'],
                  ['MODERN_CLEAN', 'Modern Clean'],
                ].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, layout_style: val }))}
                    className={`rounded-lg border px-2 py-2 font-semibold cursor-pointer ${
                      form.layout_style === val
                        ? 'border-[#0F3D91] bg-blue-50 text-[#0F3D91]'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </AccordionSection>

          {/* 2. Branding, Logo & Typography */}
          <AccordionSection
            title={tr("2. Branding, Logo, Borders & Typography")}
            subtitle={tr('Logo {{position}} • {{font}} • {{border}}', {
              position: cfg.branding.logo_position,
              font: cfg.branding.font_family,
              border: cfg.branding.border_style,
            })}
            isOpen={openSections.branding}
            onToggle={() => toggleSection('branding')}
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Logo Position")}</label>
                <select
                  value={cfg.branding.logo_position}
                  onChange={(e) => updateConfig('branding', { logo_position: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                >
                  <option value="LEFT">{tr("Left of Firm Name")}</option>
                  <option value="CENTER">{tr("Center Above Title")}</option>
                  <option value="RIGHT">{tr("Right Side")}</option>
                  <option value="NONE">{tr("Hide Logo")}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Upload Logo Image")}</label>
                <label className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {cfg.branding.logo_url ? tr("Change Logo") : tr("Upload PNG / JPG")}
                  <input type="file" accept="image/*" onChange={handleLogoFileUpload} className="hidden" />
                </label>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{tr("Showroom Subtitle / Tagline")}</label>
              <input
                value={cfg.branding.dealer_subtitle}
                onChange={(e) => updateConfig('branding', { dealer_subtitle: e.target.value })}
                placeholder={tr("Complete Bicycles & E-Cycles Showroom")}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Border Style")}</label>
                <select
                  value={cfg.branding.border_style}
                  onChange={(e) => updateConfig('branding', { border_style: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  <option value="SOLID">{tr("Solid Grid")}</option>
                  <option value="DOUBLE">{tr("Double (Vyapari)")}</option>
                  <option value="NONE">{tr("Clean Borderless")}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Font Family")}</label>
                <select
                  value={cfg.branding.font_family}
                  onChange={(e) => updateConfig('branding', { font_family: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  <option value="SANS">{tr("Modern Sans")}</option>
                  <option value="SERIF">{tr("Traditional Serif")}</option>
                  <option value="MONO">{tr("Receipt Mono")}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Font Size")}</label>
                <select
                  value={cfg.branding.font_scale}
                  onChange={(e) => updateConfig('branding', { font_scale: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                >
                  <option value="SMALL">{tr("Compact")}</option>
                  <option value="MEDIUM">{tr("Standard")}</option>
                  <option value="LARGE">{tr("Large Print")}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">{tr("Accent Colour")}</label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => updateConfig('branding', { accent_color: col })}
                    style={{ backgroundColor: col }}
                    className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                      cfg.branding.accent_color === col ? 'border-slate-900 scale-110' : 'border-white'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  value={cfg.branding.accent_color}
                  onChange={(e) => updateConfig('branding', { accent_color: e.target.value })}
                  className="w-8 h-7 p-0 rounded border border-slate-300 cursor-pointer"
                />
                <span className="font-mono text-[11px] text-slate-500">{cfg.branding.accent_color}</span>
              </div>
            </div>
          </AccordionSection>

          {/* 3. Header & Customer Fields */}
          <AccordionSection
            title={tr("3. Header & Customer Fields")}
            subtitle={tr('Title: "{{title}}"', { title: cfg.header_fields.invoice_title })}
            isOpen={openSections.header_customer}
            onToggle={() => toggleSection('header_customer')}
          >
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{tr("Invoice Heading Title")}</label>
              <div className="flex gap-2">
                <input
                  value={cfg.header_fields.invoice_title}
                  onChange={(e) => updateConfig('header_fields', { invoice_title: e.target.value })}
                  placeholder={tr("TAX INVOICE")}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold"
                />
                {['TAX INVOICE', 'CASH MEMO', 'ESTIMATE'].map((presetTitle) => (
                  <button
                    key={presetTitle}
                    type="button"
                    onClick={() => updateConfig('header_fields', { invoice_title: presetTitle })}
                    className="rounded border border-slate-200 px-2 py-1 text-[10px] font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    {presetTitle}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="font-semibold text-slate-700 mb-1.5">{tr("Showroom Header Toggles")}</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['show_gstin', 'Show GSTIN'],
                  ['show_pan', 'Show Firm PAN'],
                  ['show_email', 'Show Email'],
                  ['show_second_phone', 'Show WhatsApp / 2nd Phone'],
                  ['show_state_code', 'Show State & Code'],
                ].map(([k, label]) => (
                  <label key={k} className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(cfg.header_fields[k])}
                      onChange={() => updateConfig('header_fields', { [k]: !cfg.header_fields[k] })}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <p className="font-semibold text-slate-700 mb-1.5">{tr("Customer & Meta Toggles")}</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['show_customer_address', 'Customer Address'],
                  ['show_customer_gstin', 'Customer GSTIN'],
                  ['show_salesman', 'Salesman Name'],
                  ['show_payment_mode', 'Payment Mode Split'],
                  ['show_delivery_note', 'Delivery / Fitting Note'],
                ].map(([k, label]) => (
                  <label key={k} className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(cfg.customer_fields[k])}
                      onChange={() => updateConfig('customer_fields', { [k]: !cfg.customer_fields[k] })}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </AccordionSection>

          {/* 4. Line-Item Columns, Custom Headings & Filler Rows */}
          <AccordionSection
            title={tr("4. Columns, Custom Headings & Filler Rows")}
            subtitle={tr('{{count}} visible cols • {{rows}} filler rows', {
              count: COLUMN_DEFINITIONS.filter((c) => cfg.columns[c.key]?.visible).length,
              rows: cfg.columns.min_filler_rows,
            })}
            isOpen={openSections.columns}
            onToggle={() => toggleSection('columns')}
          >
            <div className="space-y-1.5">
              <div className="grid grid-cols-12 text-[10px] font-bold uppercase text-slate-400 px-1">
                <span className="col-span-6">{tr("Show Column")}</span>
                <span className="col-span-6">{tr("Printed Column Heading")}</span>
              </div>
              {COLUMN_DEFINITIONS.map((colDef) => {
                const colCfg = cfg.columns[colDef.key] || { visible: true, label: colDef.title };
                return (
                  <div
                    key={colDef.key}
                    className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-100 px-2 py-1.5 bg-slate-50/60"
                  >
                    <label className="col-span-6 inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(colCfg.visible)}
                        onChange={() => updateColumn(colDef.key, { visible: !colCfg.visible })}
                      />
                      {colDef.title}
                    </label>
                    <input
                      value={colCfg.label}
                      disabled={!colCfg.visible}
                      onChange={(e) => updateColumn(colDef.key, { label: e.target.value })}
                      className="col-span-6 rounded border border-slate-300 px-2 py-1 text-[11px] disabled:opacity-50"
                    />
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold text-slate-700">{tr("Minimum Table Rows (Stationery Height)")}</label>
                <span className="font-mono font-bold text-[#0F3D91]">{cfg.columns.min_filler_rows}{' '}{tr("rows")}</span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                value={cfg.columns.min_filler_rows}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    config_json: {
                      ...prev.config_json,
                      columns: { ...prev.config_json.columns, min_filler_rows: Number(e.target.value) },
                    },
                  }))
                }
                className="w-full"
              />
              <p className="text-[10px] text-slate-500">{tr("Pads blank bordered lines on half-empty A4/A5 bills so the printed frame keeps full stationery height.")}</p>
            </div>
          </AccordionSection>

          {/* 5. Footer, UPI QR, Bank & Terms */}
          <AccordionSection
            title={tr("5. Footer, UPI QR, Bank, Udhar & Terms")}
            subtitle="Signatures, Amount in Words, HSN Summary & Payment QR"
            isOpen={openSections.footer}
            onToggle={() => toggleSection('footer')}
          >
            <div className="grid grid-cols-2 gap-2">
              {[
                ['show_amount_in_words', 'Amount in Words'],
                ['show_hsn_summary', 'HSN Tax Summary Table'],
                ['show_bank_details', 'Show Bank & IFSC'],
                ['show_upi_qr', 'Show Dynamic UPI QR'],
                ['show_previous_udhar', 'Show Customer Total Udhar'],
                ['show_customer_sign', "Customer's Signature"],
                ['show_auth_sign', 'Authorized Signatory'],
              ].map(([k, label]) => (
                <label key={k} className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(cfg.footer[k])}
                    onChange={() => updateConfig('footer', { [k]: !cfg.footer[k] })}
                  />
                  {label}
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Custom UPI ID (for QR)")}</label>
                <input
                  value={cfg.footer.upi_id}
                  onChange={(e) => updateConfig('footer', { upi_id: e.target.value })}
                  placeholder={selectedFirm?.upi_id || 'Leave blank to use Firm UPI ID'}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Signatory Label")}</label>
                <input
                  value={cfg.footer.auth_sign_label}
                  onChange={(e) => updateConfig('footer', { auth_sign_label: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{tr("Terms & Conditions (one per line)")}</label>
              <textarea
                rows={3}
                value={(cfg.footer.terms_lines || []).join('\n')}
                onChange={(e) =>
                  updateConfig('footer', {
                    terms_lines: e.target.value.split(/\r?\n/),
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{tr("Footer Greeting")}</label>
              <input
                value={cfg.footer.footer_greeting}
                onChange={(e) => updateConfig('footer', { footer_greeting: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
              />
            </div>
          </AccordionSection>
        </div>

        {/* RIGHT PANEL: Live Real-Time Bill Preview */}
        <div className="no-print xl:col-span-7 xl:sticky xl:top-4 space-y-3">
          <div className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-slate-800">
              <Eye className="w-4 h-4 text-[#0F3D91]" />
              <span>{tr("Live Bill Preview (")}{form.paper_size})</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {latestInvoice && (
                <button
                  type="button"
                  onClick={() => setUseRealInvoice((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1 font-semibold cursor-pointer ${
                    useRealInvoice
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {useRealInvoice
                    ? tr('Real Bill: {{number}}', { number: latestInvoice.invoice_no })
                    : tr("Using Sample Data")}
                </button>
              )}

              <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                {[
                  [0.65, '65%'],
                  [0.75, '75%'],
                  [0.9, '90%'],
                  [1, '100%'],
                ].map(([zVal, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setZoom(zVal)}
                    className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                      zoom === zVal ? 'bg-[#0F3D91] text-white' : 'text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="bg-slate-200/80 rounded-xl border border-slate-300 p-4 overflow-auto max-h-[82vh] flex justify-center items-start">
            <div style={{ marginBottom: zoom < 1 ? '-140px' : '0px' }}>
              <DynamicInvoiceRenderer
                invoice={previewInvoice}
                templateConfig={form}
                printable={!previewModalOpen}
                previewZoom={zoom}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Full-Scale Print Preview Modal (Before Printing) */}
      {previewModalOpen && (
        <div
          className="print-modal-backdrop fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setPreviewModalOpen(false)}
        >
          <div
            className="print-modal-shell bg-white rounded-2xl border border-slate-200 max-w-5xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{tr("Full Print Preview —")}{form.template_name} ({form.paper_size})
                </h3>
                <p className="text-[11px] text-slate-500">{tr("Verify alignment, columns, and QR code before printing")}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />{tr("Print / Save PDF")}</button>
                <button
                  type="button"
                  onClick={() => setPreviewModalOpen(false)}
                  className="p-1.5 rounded text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="print-modal-scroll flex-1 overflow-y-auto p-6 bg-slate-200 flex justify-center items-start">
              <DynamicInvoiceRenderer invoice={previewInvoice} templateConfig={form} printable />
            </div>
          </div>
        </div>
      )}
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
