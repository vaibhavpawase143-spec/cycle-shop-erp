import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit2,
  Plus,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import AppShell from '../components/AppShell';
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
  const [attrFilter, setAttrFilter] = useState('GEAR');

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

  function openAddDrawer() {
    setEditingId(null);
    if (activeTab === 'categories') {
      setForm({ name: '', description: '', is_e_cycle_category: false });
    } else if (activeTab === 'companies') {
      setForm({ name: '', description: '' });
    } else if (activeTab === 'brands') {
      setForm({
        company_id: companies.find((c) => c.is_active)?.id || '',
        name: '',
        description: '',
      });
    } else if (activeTab === 'models') {
      const firstBrand = brands.find((b) => b.is_active);
      const firstCat = categories.find((c) => c.is_active);
      setForm({
        company_id: firstBrand?.company_id || companies[0]?.id || '',
        brand_id: firstBrand?.id || '',
        category_id: firstCat?.id || '',
        name: '',
        hsn_code: '87120010',
        gst_rate: '5.00',
        is_electric: false,
        warranty_months: '12',
        gear_spec: '',
        brake_spec: '',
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
        await apiClient.post(endpoint, form);
        notify('success', tr("Master record created."));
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
        <button
          type="button"
          onClick={openAddDrawer}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
        >
          <Plus className="w-4 h-4" />{tr("Add")} {tr(TABS.find((t) => t.id === activeTab)?.singular || '')}
        </button>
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

      {/* TAB 4: Cycle Models */}
      {activeTab === 'models' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{tr("Model Name")}</th>
                <th className="px-4 py-3">{tr("Brand / Category")}</th>
                <th className="px-4 py-3">{tr("HSN / GST / UQC")}</th>
                <th className="px-4 py-3">{tr("Specs")}</th>
                <th className="px-4 py-3">{tr("Status")}</th>
                <th className="px-4 py-3 text-right">{tr("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {models.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      {m.name}
                      {m.is_electric && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          <Zap className="w-3 h-3" />{tr("E-Cycle")}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">{tr("Warranty:")}{' '}{m.warranty_months} mo</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {m.brand_name} &bull; {m.category_name}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    HSN {m.hsn_code} &bull; {m.gst_rate}% &bull; <strong>{m.unit_uqc}</strong>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {[m.gear_spec, m.brake_spec, m.frame_material].filter(Boolean).join(' • ') || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${m.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {m.is_active ? tr("Active") : tr("Inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => openEditDrawer(m)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                    {m.is_active && <button type="button" onClick={() => handleSoftDelete(m.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: Variants */}
      {activeTab === 'variants' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{tr("Model & Variant")}</th>
                <th className="px-4 py-3">{tr("SKU Code")}</th>
                <th className="px-4 py-3">{tr("Selling Price / MRP")}</th>
                <th className="px-4 py-3">{tr("Available Stock")}</th>
                <th className="px-4 py-3 text-right">{tr("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {variants.map((v) => (
                <tr key={v.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">
                      {v.model_name} — {v.size} / {v.color}
                    </p>
                    <p className="text-xs text-slate-500">
                      {v.brand_name} &bull; {v.category_name} &bull; Unit: {v.unit_uqc}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-slate-700">{v.sku_code}</td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-bold text-slate-900">
                      ₹{Number(v.default_selling_price || 0).toLocaleString('en-IN')}
                    </span>{' '}
                    <span className="text-slate-400">
                      (MRP ₹{Number(v.mrp || 0).toLocaleString('en-IN')})
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${v.available_stock <= v.min_stock_alert ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                      {v.available_stock} PCS
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => openEditDrawer(v)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                    {v.is_active && <button type="button" onClick={() => handleSoftDelete(v.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Company *")}</label>
                      <select required value={form.company_id || ''} onChange={(e) => setForm({ ...form, company_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                        {companies.filter((c) => c.is_active).map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Brand Name *")}</label>
                      <input type="text" required value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr("e.g. Meraki")} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                  </>
                )}

                {activeTab === 'models' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Model Name *")}</label>
                      <input type="text" required value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr("e.g. Meraki 27.5T E-Cycle")} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Brand *")}</label>
                        <select required value={form.brand_id || ''} onChange={(e) => setForm({ ...form, brand_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                          {brands.filter((b) => b.is_active).map((b) => (
                            <option key={b.id} value={b.id}>{b.name} ({b.company_name})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Category *")}</label>
                        <select required value={form.category_id || ''} onChange={(e) => setForm({ ...form, category_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                          {categories.filter((c) => c.is_active).map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Wheel Size")}</label>
                        <input
                          type="text"
                          value={form.variant_size || ''}
                          onChange={(e) => setForm({ ...form, variant_size: e.target.value })}
                          placeholder={tr("e.g. 27.5T / 29T")}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Colour")}</label>
                        <input
                          type="text"
                          value={form.variant_color || ''}
                          onChange={(e) => setForm({ ...form, variant_color: e.target.value })}
                          placeholder={tr("e.g. Matte Black")}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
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
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Gear")}</label>
                        <select value={form.gear_spec || ''} onChange={(e) => setForm({ ...form, gear_spec: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                          <option value="">{tr("Select")}</option>
                          {attrOptions('GEAR').map((a) => <option key={a.id} value={a.value}>{a.value}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Brake")}</label>
                        <select value={form.brake_spec || ''} onChange={(e) => setForm({ ...form, brake_spec: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                          <option value="">{tr("Select")}</option>
                          {attrOptions('BRAKE').map((a) => <option key={a.id} value={a.value}>{a.value}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Frame Material")}</label>
                        <select value={form.frame_material || ''} onChange={(e) => setForm({ ...form, frame_material: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                          <option value="">{tr("Select")}</option>
                          {attrOptions('FRAME_MATERIAL').map((a) => <option key={a.id} value={a.value}>{a.value}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Suspension")}</label>
                        <select value={form.suspension_spec || ''} onChange={(e) => setForm({ ...form, suspension_spec: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                          <option value="">{tr("Select")}</option>
                          {attrOptions('SUSPENSION').map((a) => <option key={a.id} value={a.value}>{a.value}</option>)}
                        </select>
                      </div>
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
