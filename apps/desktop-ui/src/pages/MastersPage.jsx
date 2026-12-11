import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import CreatableSelectField from '../components/masters/CreatableSelectField';
import apiClient from '../api/client';
import { sanitizeNumericInput } from '../utils/numericInput';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const TABS = [
  { id: 'categories', label: 'Categories', singular: 'Category' },
  { id: 'companies', label: 'Companies', singular: 'Company' },
  { id: 'brands', label: 'Brands', singular: 'Brand' },
  { id: 'models', label: 'Cycle Models', singular: 'Cycle Model' },
  { id: 'variants', label: 'Variants (Size & Color)', singular: 'Variant' },
  { id: 'attributes', label: 'Other Attributes', singular: 'Attribute' },
];

const ATTRIBUTE_TYPES = [
  'WHEEL_SIZE',
  'COLOUR',
  'GEAR_BRAKE',
  'GEAR',
  'BRAKE',
  'FRAME_MATERIAL',
  'SUSPENSION',
  'WHEEL_TYPE',
  'CYCLE_TYPE',
  'USAGE',
  'AGE_GROUP',
  'TARGET_AUDIENCE',
  'CONDITION',
];

const SAMPLE_7COL_CSV = [
  'Company,Brand,Model Name,Category,Size,Colour,Gear / Brake',
  'Hero Cycles,Hero Sprint,Hustler 27.5T,MTB (Mountain Bike),27.5T,Matte Black,21 Speed / Mechanical Disc',
  'TI Cycles of India,Hercules,Roadeo A75,Gear Cycles,26T,Red,21 Speed / Mechanical Disc',
  'Trek Bicycle,Trek,Marlin 5,MTB (Mountain Bike),29T,Blue,21 Speed / Hydraulic Disc',
  'Giant Bicycles,Giant,Escape 3,Hybrid / Road,700C,Grey,21 Speed / V-Brake',
].join('\n');

function MastersContent() {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].masters;
  const tr = (value) => remainingText(s, value);
  const [activeTab, setActiveTab] = useState('categories');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [categories, setCategories] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [brands, setBrands] = useState([]);
  const [models, setModels] = useState([]);
  const [variants, setVariants] = useState([]);
  const [attributes, setAttributes] = useState([]);
  const [attrFilter, setAttrFilter] = useState('WHEEL_SIZE');
  const [seedingDefaults, setSeedingDefaults] = useState(false);
  const [inlineAttrValue, setInlineAttrValue] = useState('');
  const [addingInlineAttr, setAddingInlineAttr] = useState(false);
  const [companySearch, setCompanySearch] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);

  // Slide-over Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({});

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadAllMasters() {
    try {
      const [catRes, compRes, brRes, modRes, varRes, attrRes] = await Promise.all([
        apiClient.get('/masters/categories'),
        apiClient.get('/masters/companies'),
        apiClient.get('/masters/brands'),
        apiClient.get('/masters/models'),
        apiClient.get('/masters/variants'),
        apiClient.get('/masters/attributes'),
      ]);
      setCategories(catRes.data.categories || []);
      setCompanies(compRes.data.companies || []);
      setBrands(brRes.data.brands || []);
      setModels(modRes.data.models || []);
      setVariants(varRes.data.variants || []);
      setAttributes(attrRes.data.attributes || []);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load catalog masters"));
    }
  }

  useEffect(() => {
    loadAllMasters();
  }, []);

  function attrOptions(type) {
    return attributes.filter((a) => a.attribute_type === type && a.is_active);
  }

  function attrValues(type) {
    return attrOptions(type).map((a) => a.value);
  }

  async function handleSeedDefaults() {
    setSeedingDefaults(true);
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/masters/seed-defaults');
      await loadAllMasters();
      notify(
        'success',
        language === 'mr'
          ? `मानक भारतीय सायकल यादी लोड झाली (+${data.categories_added || 0} प्रकार, +${data.companies_added || 0} कंपन्या, +${data.brands_added || 0} ब्रँड, +${data.attributes_added || 0} गुणधर्म).`
          : `Standard Indian cycle catalog loaded (+${data.categories_added || 0} categories, +${data.companies_added || 0} companies, +${data.brands_added || 0} brands, +${data.attributes_added || 0} attributes).`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr('Failed to load standard cycle catalog'));
    } finally {
      setSeedingDefaults(false);
    }
  }

  async function handleInlineAddAttribute(e) {
    e.preventDefault();
    const val = inlineAttrValue.trim();
    if (!val) return;
    setAddingInlineAttr(true);
    setFeedback({ type: '', text: '' });
    try {
      await apiClient.post('/masters/attributes', {
        attribute_type: attrFilter,
        value: val,
      });
      setInlineAttrValue('');
      await loadAllMasters();
      notify('success', language === 'mr' ? `"${val}" जोडले.` : `Added "${val}" to ${attrFilter.replace('_', ' ')}.`);
    } catch (err) {
      notify('error', err.response?.data?.error || tr('Failed to save record'));
    } finally {
      setAddingInlineAttr(false);
    }
  }

  function handleDownloadSampleCsv() {
    const blob = new Blob([SAMPLE_7COL_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'CyclePro_7Column_Master_Catalog_Template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function handleImportCsvSubmit(e) {
    e.preventDefault();
    if (!csvText.trim()) {
      notify('error', 'Please select a CSV file or paste 7-column CSV rows.');
      return;
    }
    setImportingCsv(true);
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/masters/import-csv', { csv_text: csvText });
      setCsvModalOpen(false);
      setCsvText('');
      await loadAllMasters();
      notify(
        'success',
        `Imported CSV: ${data.created_models || 0} models, ${data.created_variants || 0} variants (${data.skipped_existing || 0} existing skipped).`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to import CSV.');
    } finally {
      setImportingCsv(false);
    }
  }

  function openAddDrawer() {
    setEditingId(null);
    setCompanySearch('');
    if (activeTab === 'categories') {
      setForm({ name: '', description: '', is_e_cycle_category: false });
    } else if (activeTab === 'companies') {
      setForm({ name: '', description: '' });
    } else if (activeTab === 'brands') {
      setForm({
        company_id: companies.find((c) => c.is_active)?.id || '',
        inline_new_company: false,
        new_company_name: '',
        name: '',
        description: '',
      });
    } else if (activeTab === 'models') {
      const firstBrand = brands.find((b) => b.is_active);
      const firstCat = categories.find((c) => c.is_active);
      setForm({
        company_id: firstBrand?.company_id || companies[0]?.id || '',
        inline_new_company: false,
        new_company_name: '',
        brand_id: firstBrand?.id || '',
        inline_new_brand: false,
        new_brand_name: '',
        category_id: firstCat?.id || '',
        inline_new_category: false,
        new_category_name: '',
        name: '',
        hsn_code: '87120010',
        gst_rate: '5.00',
        is_electric: false,
        warranty_months: '12',
        gear_spec: '',
        brake_spec: '',
        gear_brake: '',
        frame_material: '',
        suspension_spec: '',
        wheel_type: '',
        age_group: '',
        condition_type: 'New',
        variant_size: '',
        variant_color: '',
        gear_type: 'SINGLE_SPEED',
      });
    } else if (activeTab === 'variants') {
      const firstModel = models.find((m) => m.is_active);
      setForm({
        model_id: firstModel?.id || '',
        size: '27.5T',
        color: '',
        sku_code: '',
        default_selling_price: '',
        mrp: '',
        min_stock_alert: '2',
      });
    } else if (activeTab === 'attributes') {
      setForm({ attribute_type: attrFilter, value: '' });
    }
    setDrawerOpen(true);
  }

  function openEditDrawer(item) {
    setEditingId(item.id);
    if (activeTab === 'categories') {
      setForm({
        name: item.name,
        description: item.description || '',
        is_e_cycle_category: Boolean(item.is_e_cycle_category),
      });
    } else if (activeTab === 'companies') {
      setForm({ name: item.name, description: item.description || '' });
    } else if (activeTab === 'brands') {
      setForm({
        company_id: item.company_id,
        name: item.name,
        description: item.description || '',
      });
    } else if (activeTab === 'models') {
      setForm({
        company_id: item.company_id || '',
        brand_id: item.brand_id,
        category_id: item.category_id,
        name: item.name,
        hsn_code: item.hsn_code || '87120010',
        gst_rate: String(item.gst_rate ?? '5.00'),
        is_electric: Boolean(item.is_electric),
        warranty_months: String(item.warranty_months ?? '12'),
        gear_spec: item.gear_spec || '',
        brake_spec: item.brake_spec || '',
        frame_material: item.frame_material || '',
        suspension_spec: item.suspension_spec || '',
        wheel_type: item.wheel_type || '',
        age_group: item.age_group || '',
        condition_type: item.condition_type || 'New',
        variant_size: item.variant_size || '',
        variant_color: item.variant_color || '',
        gear_type: item.gear_type || 'SINGLE_SPEED',
      });
    } else if (activeTab === 'variants') {
      setForm({
        model_id: item.model_id,
        size: item.size || item.wheel_size || '',
        color: item.color || '',
        sku_code: item.sku_code || item.sku || '',
        default_selling_price: String(item.default_selling_price ?? ''),
        mrp: String(item.mrp ?? ''),
        min_stock_alert: String(item.min_stock_alert ?? '2'),
      });
    } else if (activeTab === 'attributes') {
      setForm({ attribute_type: item.attribute_type, value: item.value });
    }
    setDrawerOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setFeedback({ type: '', text: '' });

    try {
      const endpoint = `/masters/${activeTab}`;
      if (editingId) {
        await apiClient.put(`${endpoint}/${editingId}`, form);
        notify('success', tr("Master record updated."));
      } else {
        const payload = { ...form };
        if (activeTab === 'brands') {
          if (payload.inline_new_company) {
            payload.company_id = null;
          } else {
            payload.new_company_name = '';
          }
        }
        if (activeTab === 'models') {
          if (payload.inline_new_brand) {
            payload.brand_id = null;
          } else {
            payload.new_brand_name = '';
            payload.new_company_name = '';
          }
          if (payload.inline_new_category) {
            payload.category_id = null;
          } else {
            payload.new_category_name = '';
          }
        }
        const { data } = await apiClient.post(endpoint, payload);
        if (activeTab === 'models' && data?.variant) {
          notify(
            'success',
            language === 'mr'
              ? 'मॉडेल आणि प्राथमिक व्हेरिएंट तयार झाले.'
              : 'Cycle model & initial variant created.'
          );
        } else {
          notify('success', tr("Master record created."));
        }
      }
      setDrawerOpen(false);
      await loadAllMasters();
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to save record"));
    } finally {
      setSaving(false);
    }
  }

  async function handleSoftDelete(id) {
    try {
      await apiClient.delete(`/masters/${activeTab}/${id}`);
      await loadAllMasters();
      notify('success', tr("Record deactivated."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to deactivate record"));
    }
  }

  function autoGenerateSku(nextForm) {
    const model = models.find((m) => m.id === nextForm.model_id);
    if (!model || !nextForm.size || !nextForm.color) return '';
    const mPart = model.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
    const sPart = nextForm.size.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    const cPart = nextForm.color.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
    return `${mPart}-${sPart}-${cPart}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {language === 'mr' ? 'कॅटलॉग मास्टर' : 'Catalog Masters'} <span className="text-sm font-medium text-[#0F3D91]">{language === 'mr' ? '(पूर्ण सायकली आणि ई-सायकली — PCS)' : '(Complete Bicycles & E-Cycles — PCS Only)'}</span>
          </h2>
          <p className="text-sm text-slate-500">
            {s.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={seedingDefaults}
            onClick={handleSeedDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            {seedingDefaults
              ? language === 'mr'
                ? 'लोड होत आहे...'
                : 'Loading...'
              : 'Load Pan-India Catalog'}
          </button>
          <button
            type="button"
            onClick={handleDownloadSampleCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download 7-Column Master CSV
          </button>
          <button
            type="button"
            onClick={() => setCsvModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={openAddDrawer}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-4 h-4" />{tr("Add")} {tr(TABS.find((t) => t.id === activeTab)?.singular || '')}
          </button>
        </div>
      </div>

      {feedback.text && (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 6 Horizontal Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-semibold border-b-2 transition cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#0F3D91] text-[#0F3D91]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr(tab.label)}
          </button>
        ))}
      </div>

      {/* TAB 1: Categories */}
      {activeTab === 'categories' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{tr("Category Name")}</th>
                <th className="px-4 py-3">{tr("E-Cycle Category")}</th>
                <th className="px-4 py-3">{tr("Status")}</th>
                <th className="px-4 py-3 text-right">{tr("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {categories.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{c.name}</td>
                  <td className="px-4 py-3 text-xs">
                    {c.is_e_cycle_category ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-800">
                        <Zap className="w-3 h-3" />{tr("E-Cycle")}</span>
                    ) : (
                      tr("Standard")
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {c.is_active ? tr("Active") : tr("Inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => openEditDrawer(c)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                    {c.is_active && <button type="button" onClick={() => handleSoftDelete(c.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: Companies */}
      {activeTab === 'companies' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{tr("Company / Manufacturer")}</th>
                <th className="px-4 py-3">{tr("Description")}</th>
                <th className="px-4 py-3">{tr("Status")}</th>
                <th className="px-4 py-3 text-right">{tr("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companies.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{c.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{c.description || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {c.is_active ? tr("Active") : tr("Inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => openEditDrawer(c)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                    {c.is_active && <button type="button" onClick={() => handleSoftDelete(c.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: Brands */}
      {activeTab === 'brands' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{tr("Brand Name")}</th>
                <th className="px-4 py-3">{tr("Company")}</th>
                <th className="px-4 py-3">{tr("Status")}</th>
                <th className="px-4 py-3 text-right">{tr("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {brands.map((b) => (
                <tr key={b.id}>
                  <td className="px-4 py-3 font-semibold text-slate-900">{b.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{b.company_name}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {b.is_active ? tr("Active") : tr("Inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => openEditDrawer(b)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                    {b.is_active && <button type="button" onClick={() => handleSoftDelete(b.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: Cycle Models (7-Column Catalog) */}
      {activeTab === 'models' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Search across Company, Brand, Model Name, Category, Size, Colour, Gear / Brake..."
              className="w-full text-sm outline-none bg-transparent"
            />
            {catalogSearch && (
              <button type="button" onClick={() => setCatalogSearch('')} className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-3">Company</th>
                  <th className="px-3 py-3">Brand</th>
                  <th className="px-3 py-3">Model Name</th>
                  <th className="px-3 py-3">Category</th>
                  <th className="px-3 py-3">Size</th>
                  <th className="px-3 py-3">Colour</th>
                  <th className="px-3 py-3">Gear / Brake</th>
                  <th className="px-3 py-3">{tr("Status")}</th>
                  <th className="px-3 py-3 text-right">{tr("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {models
                  .filter((m) => {
                    const q = catalogSearch.trim().toLowerCase();
                    if (!q) return true;
                    return [
                      m.company_name,
                      m.brand_name,
                      m.name,
                      m.category_name,
                      m.variant_size || m.wheel_type,
                      m.variant_color,
                      m.gear_brake || m.gear_spec || m.brake_spec,
                    ]
                      .filter(Boolean)
                      .some((v) => String(v).toLowerCase().includes(q));
                  })
                  .map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-3 text-xs text-slate-600">{m.company_name || '—'}</td>
                      <td className="px-3 py-3 text-xs font-medium text-slate-800">{m.brand_name}</td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          {m.name}
                          {m.is_electric && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              <Zap className="w-3 h-3" />{tr("E-Cycle")}</span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400">HSN {m.hsn_code} &bull; {m.gst_rate}%</p>
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">{m.category_name}</td>
                      <td className="px-3 py-3 text-xs text-slate-700">{m.variant_size || m.wheel_type || '—'}</td>
                      <td className="px-3 py-3 text-xs text-slate-700">{m.variant_color || '—'}</td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        {m.gear_brake || [m.gear_spec, m.brake_spec].filter(Boolean).join(' / ') || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${m.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                          {m.is_active ? tr("Active") : tr("Inactive")}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right space-x-2">
                        <button type="button" onClick={() => openEditDrawer(m)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                        {m.is_active && <button type="button" onClick={() => handleSoftDelete(m.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: Variants (7-Column Catalog + SKU & Stock) */}
      {activeTab === 'variants' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Search variants across Company, Brand, Model Name, Category, Size, Colour, Gear / Brake, SKU..."
              className="w-full text-sm outline-none bg-transparent"
            />
            {catalogSearch && (
              <button type="button" onClick={() => setCatalogSearch('')} className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-3">Company</th>
                  <th className="px-3 py-3">Brand</th>
                  <th className="px-3 py-3">Model Name</th>
                  <th className="px-3 py-3">Category</th>
                  <th className="px-3 py-3">Size</th>
                  <th className="px-3 py-3">Colour</th>
                  <th className="px-3 py-3">Gear / Brake</th>
                  <th className="px-3 py-3">{tr("SKU Code")}</th>
                  <th className="px-3 py-3">{tr("Selling Price / MRP")}</th>
                  <th className="px-3 py-3">{tr("Available Stock")}</th>
                  <th className="px-3 py-3 text-right">{tr("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {variants
                  .filter((v) => {
                    const q = catalogSearch.trim().toLowerCase();
                    if (!q) return true;
                    return [
                      v.company_name,
                      v.brand_name,
                      v.model_name,
                      v.category_name,
                      v.size || v.wheel_size,
                      v.color,
                      v.gear_brake,
                      v.sku_code,
                    ]
                      .filter(Boolean)
                      .some((val) => String(val).toLowerCase().includes(q));
                  })
                  .map((v) => (
                    <tr key={v.id}>
                      <td className="px-3 py-3 text-xs text-slate-600">{v.company_name || '—'}</td>
                      <td className="px-3 py-3 text-xs font-medium text-slate-800">{v.brand_name}</td>
                      <td className="px-3 py-3 font-semibold text-slate-900">{v.model_name}</td>
                      <td className="px-3 py-3 text-xs text-slate-600">{v.category_name}</td>
                      <td className="px-3 py-3 text-xs text-slate-700">{v.size || v.wheel_size || '—'}</td>
                      <td className="px-3 py-3 text-xs text-slate-700">{v.color || '—'}</td>
                      <td className="px-3 py-3 text-xs text-slate-600">{v.gear_brake || '—'}</td>
                      <td className="px-3 py-3 text-xs font-mono text-slate-700">{v.sku_code}</td>
                      <td className="px-3 py-3 text-xs">
                        <span className="font-bold text-slate-900">
                          ₹{Number(v.default_selling_price || 0).toLocaleString('en-IN')}
                        </span>{' '}
                        <span className="text-slate-400">
                          (MRP ₹{Number(v.mrp || 0).toLocaleString('en-IN')})
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${v.available_stock <= v.min_stock_alert ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                          {v.available_stock} PCS
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right space-x-2">
                        <button type="button" onClick={() => openEditDrawer(v)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                        {v.is_active && <button type="button" onClick={() => handleSoftDelete(v.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: Other Attributes */}
      {activeTab === 'attributes' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              aria-label={tr("Filter Attribute Type")}
              value={attrFilter}
              onChange={(e) => setAttrFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
            >
              {ATTRIBUTE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.replace('_', ' ')}
                </option>
              ))}
            </select>

            <form onSubmit={handleInlineAddAttribute} className="flex items-center gap-2">
              <input
                type="text"
                value={inlineAttrValue}
                onChange={(e) => setInlineAttrValue(e.target.value)}
                placeholder={
                  language === 'mr'
                    ? `${attrFilter.replace('_', ' ')} मध्ये नवीन मूल्य जोडा...`
                    : `Add custom ${attrFilter.replace('_', ' ').toLowerCase()}...`
                }
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm w-60"
              />
              <button
                type="submit"
                disabled={addingInlineAttr || !inlineAttrValue.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {language === 'mr' ? 'जोडा' : 'Add Value'}
              </button>
            </form>
          </div>
          <div className="flex flex-wrap gap-2">
            {attributes
              .filter((a) => a.attribute_type === attrFilter)
              .map((a) => (
                <span
                  key={a.id}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                    a.is_active
                      ? 'bg-slate-50 border-slate-200 text-slate-800'
                      : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                  }`}
                >
                  {a.value}
                  {a.is_active && (
                    <button
                      type="button"
                      onClick={() => handleSoftDelete(a.id)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Right Slide-over Drawer for Add / Edit */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <h3 className="text-lg font-bold text-slate-900">
                  {editingId ? tr("Edit") : tr("Add")} {tr(TABS.find((t) => t.id === activeTab)?.label || '')}
                </h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form id="master-drawer-form" onSubmit={handleSave} className="mt-5 space-y-4">
                {activeTab === 'categories' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Category Name *")}</label>
                      <input type="text" required value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input type="checkbox" checked={Boolean(form.is_e_cycle_category)} onChange={(e) => setForm({ ...form, is_e_cycle_category: e.target.checked })} />{tr("E-Cycle Category")}</label>
                  </>
                )}

                {activeTab === 'companies' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Company Name *")}</label>
                      <input type="text" required value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr("e.g. Hero Cycles, Ninety One")} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Description")}</label>
                      <input type="text" value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                  </>
                )}

                {activeTab === 'brands' && (
                  <>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-700">{tr("Company *")}</label>
                        {!editingId && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                inline_new_company: !prev.inline_new_company,
                                new_company_name: '',
                              }))
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {form.inline_new_company
                              ? language === 'mr'
                                ? 'विद्यमान कंपनी निवडा'
                                : 'Select Existing Company'
                              : language === 'mr'
                                ? '+ नवीन कंपनी जोडा'
                                : '+ Add New Company'}
                          </button>
                        )}
                      </div>

                      {form.inline_new_company && !editingId ? (
                        <input
                          type="text"
                          required
                          value={form.new_company_name || ''}
                          onChange={(e) => setForm({ ...form, new_company_name: e.target.value })}
                          placeholder={language === 'mr' ? 'नवीन कंपनीचे नाव (उदा. Hero Cycles)' : 'Enter new company name (e.g. Hero Cycles)'}
                          className="w-full rounded-lg border border-blue-300 bg-blue-50/30 px-3 py-2 text-sm"
                        />
                      ) : (
                        <div className="space-y-1.5">
                          <input
                            type="text"
                            value={companySearch}
                            onChange={(e) => setCompanySearch(e.target.value)}
                            placeholder={language === 'mr' ? 'कंपनी शोधा...' : 'Search company...'}
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-slate-50"
                          />
                          <select
                            required
                            value={form.company_id || ''}
                            onChange={(e) => setForm({ ...form, company_id: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                          >
                            <option value="">{tr("Select")}</option>
                            {companies
                              .filter(
                                (c) =>
                                  c.is_active &&
                                  (!companySearch.trim() ||
                                    c.name.toLowerCase().includes(companySearch.trim().toLowerCase()))
                              )
                              .map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Brand Name *")}</label>
                      <input type="text" required value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr("e.g. Meraki")} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                  </>
                )}

                {activeTab === 'models' && (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-slate-700">{tr("Company *")}</label>
                        {!editingId && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                inline_new_company: !prev.inline_new_company,
                                new_company_name: '',
                              }))
                            }
                            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            {form.inline_new_company ? 'List' : 'Add New'}
                          </button>
                        )}
                      </div>
                      {form.inline_new_company && !editingId ? (
                        <input
                          type="text"
                          value={form.new_company_name || ''}
                          onChange={(e) => setForm({ ...form, new_company_name: e.target.value })}
                          placeholder="Enter new company name (e.g. Hero Cycles)"
                          className="w-full rounded-lg border border-blue-300 bg-blue-50/30 px-3 py-2 text-sm"
                        />
                      ) : (
                        <select
                          value={form.company_id || ''}
                          onChange={(e) => {
                            const compId = e.target.value;
                            const firstBrandForComp = brands.find((b) => b.is_active && b.company_id === compId);
                            setForm({
                              ...form,
                              company_id: compId,
                              brand_id: firstBrandForComp?.id || form.brand_id,
                            });
                          }}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                        >
                          <option value="">All Companies</option>
                          {companies.filter((c) => c.is_active).map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Model Name *")}</label>
                      <input type="text" required value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr("e.g. Meraki 27.5T E-Cycle")} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-medium text-slate-700">{tr("Brand *")}</label>
                          {!editingId && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  inline_new_brand: !prev.inline_new_brand,
                                  new_brand_name: '',
                                }))
                              }
                              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              {form.inline_new_brand ? 'List' : 'Add New'}
                            </button>
                          )}
                        </div>
                        {form.inline_new_brand && !editingId ? (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              required
                              value={form.new_brand_name || ''}
                              onChange={(e) => setForm({ ...form, new_brand_name: e.target.value })}
                              placeholder={language === 'mr' ? 'नवीन ब्रँड नाव' : 'New brand name'}
                              className="w-full rounded-lg border border-blue-300 bg-blue-50/30 px-3 py-2 text-sm"
                            />
                            <input
                              type="text"
                              value={form.new_company_name || ''}
                              onChange={(e) => setForm({ ...form, new_company_name: e.target.value })}
                              placeholder={language === 'mr' ? 'कंपनी नाव (ऐच्छिक)' : 'Company name (optional)'}
                              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                            />
                          </div>
                        ) : (
                          <select required value={form.brand_id || ''} onChange={(e) => setForm({ ...form, brand_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                            <option value="">{tr("Select")}</option>
                            {brands.filter((b) => b.is_active).map((b) => (
                              <option key={b.id} value={b.id}>{b.name} ({b.company_name})</option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-medium text-slate-700">{tr("Category *")}</label>
                          {!editingId && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm((prev) => ({
                                  ...prev,
                                  inline_new_category: !prev.inline_new_category,
                                  new_category_name: '',
                                }))
                              }
                              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              {form.inline_new_category ? 'List' : 'Add New'}
                            </button>
                          )}
                        </div>
                        {form.inline_new_category && !editingId ? (
                          <input
                            type="text"
                            required
                            value={form.new_category_name || ''}
                            onChange={(e) => setForm({ ...form, new_category_name: e.target.value })}
                            placeholder={language === 'mr' ? 'नवीन प्रकार नाव' : 'New category name'}
                            className="w-full rounded-lg border border-blue-300 bg-blue-50/30 px-3 py-2 text-sm"
                          />
                        ) : (
                          <select required value={form.category_id || ''} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                            <option value="">{tr("Select")}</option>
                            {categories.filter((c) => c.is_active).map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <CreatableSelectField
                        label="Size"
                        value={form.variant_size || ''}
                        options={attrValues('WHEEL_SIZE')}
                        quickPills={['20T', '24T', '26T', '27.5T', '29T', '700C']}
                        placeholder={tr("e.g. 27.5T / 29T")}
                        selectPlaceholder={tr("Select")}
                        onChange={(val) => setForm({ ...form, variant_size: val })}
                      />
                      <CreatableSelectField
                        label={tr("Colour")}
                        value={form.variant_color || ''}
                        options={attrValues('COLOUR')}
                        quickPills={['Matte Black', 'Red', 'Blue', 'White']}
                        placeholder={tr("e.g. Matte Black")}
                        selectPlaceholder={tr("Select")}
                        onChange={(val) => setForm({ ...form, variant_color: val })}
                      />
                    </div>

                    <CreatableSelectField
                      label="Gear / Brake"
                      value={form.gear_brake || ''}
                      options={attrValues('GEAR_BRAKE')}
                      placeholder="e.g. 21 Speed / Hydraulic Disc"
                      selectPlaceholder={tr("Select")}
                      onChange={(val) => setForm({ ...form, gear_brake: val })}
                    />

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Gear Type")}</label>
                      <select
                        value={form.gear_type || 'SINGLE_SPEED'}
                        onChange={(e) => setForm({ ...form, gear_type: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                      >
                        <option value="SINGLE_SPEED">{tr("Single Speed")}</option>
                        <option value="MULTI_GEAR">{tr("Multi Gear (21/24 Speed)")}</option>
                        <option value="ELECTRIC">{tr("Electric (E-Cycle)")}</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("HSN Code")}</label>
                        <input type="text" value={form.hsn_code || '87120010'} onChange={(e) => setForm({ ...form, hsn_code: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("GST %")}</label>
                        <input type="number" step="0.01" placeholder="5.00" value={form.gst_rate ?? ''} onChange={(e) => setForm({ ...form, gst_rate: sanitizeNumericInput(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Warranty (Mo)")}</label>
                        <input type="number" placeholder="12" value={form.warranty_months ?? ''} onChange={(e) => setForm({ ...form, warranty_months: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      <input type="checkbox" checked={Boolean(form.is_electric)} onChange={(e) => setForm({ ...form, is_electric: e.target.checked })} />{tr("Electric Cycle (E-Cycle) — Enables Battery/Charger/Motor Serial Tracking")}</label>
                    <div className="grid grid-cols-2 gap-3">
                      <CreatableSelectField
                        label={tr("Gear")}
                        value={form.gear_spec || ''}
                        options={attrValues('GEAR')}
                        placeholder="e.g. 21 Speed"
                        selectPlaceholder={tr("Select")}
                        onChange={(val) => setForm({ ...form, gear_spec: val })}
                      />
                      <CreatableSelectField
                        label={tr("Brake")}
                        value={form.brake_spec || ''}
                        options={attrValues('BRAKE')}
                        placeholder="e.g. Hydraulic Disc"
                        selectPlaceholder={tr("Select")}
                        onChange={(val) => setForm({ ...form, brake_spec: val })}
                      />
                      <CreatableSelectField
                        label={tr("Frame Material")}
                        value={form.frame_material || ''}
                        options={attrValues('FRAME_MATERIAL')}
                        placeholder="e.g. Alloy (6061 Aluminium)"
                        selectPlaceholder={tr("Select")}
                        onChange={(val) => setForm({ ...form, frame_material: val })}
                      />
                      <CreatableSelectField
                        label={tr("Suspension")}
                        value={form.suspension_spec || ''}
                        options={attrValues('SUSPENSION')}
                        placeholder="e.g. Front Suspension"
                        selectPlaceholder={tr("Select")}
                        onChange={(val) => setForm({ ...form, suspension_spec: val })}
                      />
                    </div>
                  </>
                )}

                {activeTab === 'variants' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Cycle Model *")}</label>
                      <select
                        required
                        value={form.model_id || ''}
                        onChange={(e) => {
                          const next = { ...form, model_id: e.target.value };
                          next.sku_code = autoGenerateSku(next);
                          setForm(next);
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                      >
                        {models.filter((m) => m.is_active).map((m) => (
                          <option key={m.id} value={m.id}>{m.name} ({m.brand_name})</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Wheel / Frame Size *")}</label>
                        <input
                          type="text"
                          required
                          value={form.size || ''}
                          onChange={(e) => {
                            const next = { ...form, size: e.target.value };
                            if (!editingId) next.sku_code = autoGenerateSku(next);
                            setForm(next);
                          }}
                          placeholder={tr("e.g. 27.5T")}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Color *")}</label>
                        <input
                          type="text"
                          required
                          value={form.color || ''}
                          onChange={(e) => {
                            const next = { ...form, color: e.target.value };
                            if (!editingId) next.sku_code = autoGenerateSku(next);
                            setForm(next);
                          }}
                          placeholder={tr("e.g. Matte Black")}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("SKU Code (Auto-generated, Unit: PCS)")}</label>
                      <input type="text" value={form.sku_code || ''} onChange={(e) => setForm({ ...form, sku_code: e.target.value.toUpperCase() })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase" />
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Selling Price (₹)")}</label>
                        <input type="number" required placeholder="0.00" value={form.default_selling_price || ''} onChange={(e) => setForm({ ...form, default_selling_price: sanitizeNumericInput(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("MRP (₹)")}</label>
                        <input type="number" placeholder="0.00" value={form.mrp || ''} onChange={(e) => setForm({ ...form, mrp: sanitizeNumericInput(e.target.value) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Min Alert")}</label>
                        <input type="number" placeholder="2" value={form.min_stock_alert ?? ''} onChange={(e) => setForm({ ...form, min_stock_alert: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                      </div>
                    </div>
                  </>
                )}

                {activeTab === 'attributes' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Attribute Type")}</label>
                      <select value={form.attribute_type || attrFilter} onChange={(e) => setForm({ ...form, attribute_type: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                        {ATTRIBUTE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Value *")}</label>
                      <input type="text" required value={form.value || ''} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder={tr("e.g. Hydraulic Disc")} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                  </>
                )}
              </form>
            </div>

            <div className="pt-4 border-t border-slate-200 flex gap-3">
              <button type="button" onClick={() => setDrawerOpen(false)} className="flex-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer">{tr("Cancel")}</button>
              <button type="submit" form="master-drawer-form" disabled={saving} className="flex-1 rounded-lg bg-[#0F3D91] px-4 py-2 text-sm font-semibold text-white cursor-pointer">
                {saving ? tr("Saving...") : tr("Save")}
              </button>
            </div>
          </div>
        </div>
      )}
      {csvModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setCsvModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">Import 7-Column Cycle Master CSV</h3>
              <button type="button" onClick={() => setCsvModalOpen(false)} className="p-1 text-slate-500 hover:bg-slate-200 rounded-lg cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleImportCsvSubmit} className="p-5 space-y-4">
              <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                <p className="font-semibold text-slate-800 mb-1">Required Header Format:</p>
                <code className="text-[11px] font-mono text-[#0F3D91]">
                  Company,Brand,Model Name,Category,Size,Colour,Gear / Brake
                </code>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Upload .csv File</label>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) setCsvText(await file.text());
                  }}
                  className="text-xs text-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Or Paste CSV Rows</label>
                <textarea
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={SAMPLE_7COL_CSV}
                  className="w-full rounded-lg border border-slate-300 p-3 text-xs font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCsvModalOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={importingCsv} className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-60">
                  {importingCsv ? 'Importing...' : 'Import Catalog CSV'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function MastersPage() {
  return (
    <AppShell>
      {() => <MastersContent />}
    </AppShell>
  );
}
