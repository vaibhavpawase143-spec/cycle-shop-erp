import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit2,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import AppShell from '../components/AppShell';
import BulkImportWizardModal from '../components/BulkImportWizardModal';
import CreatableSelectField from '../components/masters/CreatableSelectField';
import apiClient from '../api/client';
import { useAutoRefresh } from '../utils/dataSync';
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
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkActionMode, setBulkActionMode] = useState('DEACTIVATE');
  const [bulkScope, setBulkScope] = useState('SELECTED');
  const [bulkScopeId, setBulkScopeId] = useState('');
  const [bulkCascade, setBulkCascade] = useState(false);
  const [bulkPreview, setBulkPreview] = useState(null);
  const [bulkPreviewLoading, setBulkPreviewLoading] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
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
  const csvFileInputRef = useRef(null);
  const [csvFileName, setCsvFileName] = useState('');
  const [csvParsedRows, setCsvParsedRows] = useState([]);
  const [csvValidation, setCsvValidation] = useState(null);
  const [csvValidating, setCsvValidating] = useState(false);
  const [csvSummary, setCsvSummary] = useState(null);
  const [csvStatusFilter, setCsvStatusFilter] = useState('ALL');
  const [csvSearchText, setCsvSearchText] = useState('');
  const [csvError, setCsvError] = useState('');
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
      const bust = { params: { _t: Date.now() } };
      const [catRes, compRes, brRes, modRes, varRes, attrRes] = await Promise.all([
        apiClient.get('/masters/categories', bust),
        apiClient.get('/masters/companies', bust),
        apiClient.get('/masters/brands', bust),
        apiClient.get('/masters/models', bust),
        apiClient.get('/masters/variants', bust),
        apiClient.get('/masters/attributes', bust),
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

  useAutoRefresh('masters', () => loadAllMasters());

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
      const { data } = await apiClient.post('/masters/seed-defaults', { reactivate: false });
      const totalAdded =
        (data.categories_added || 0) +
        (data.companies_added || 0) +
        (data.brands_added || 0) +
        (data.attributes_added || 0);
      if (totalAdded === 0) {
        const shouldReactivate = window.confirm(
          'All standard Pan-India catalog defaults already exist in your shop (some may be Inactive). Reactivate deactivated defaults now?'
        );
        if (shouldReactivate) {
          const { data: reData } = await apiClient.post('/masters/seed-defaults', { reactivate: true });
          await loadAllMasters();
          notify(
            'success',
            `Reactivated ${reData.reactivated_total || 0} standard catalog record(s) (${reData.categories_reactivated || 0} categories, ${reData.companies_reactivated || 0} companies, ${reData.brands_reactivated || 0} brands, ${reData.attributes_reactivated || 0} attributes).`
          );
          return;
        }
      }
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

  async function handleMasterFileSelect(file) {
    if (!file) return;
    setCsvError('');
    setCsvSummary(null);
    setCsvValidation(null);
    setCsvParsedRows([]);
    setCsvFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) throw new Error('The selected workbook contains no sheets.');
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], { defval: '' });
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error('No product rows found below the header row.');
      }
      setCsvParsedRows(rows);
    } catch (err) {
      setCsvFileName('');
      setCsvError(err?.message || 'Could not read Excel/CSV file.');
    }
  }

  async function handleValidateMasterImport() {
    if (csvParsedRows.length === 0) {
      setCsvError('Choose an Excel or CSV file first (Step 2).');
      return;
    }
    setCsvValidating(true);
    setCsvError('');
    setCsvSummary(null);
    try {
      const { data } = await apiClient.post('/masters/validate-csv', { rows: csvParsedRows });
      setCsvValidation(data);
    } catch (err) {
      setCsvError(err.response?.data?.error || 'Validation failed.');
    } finally {
      setCsvValidating(false);
    }
  }

  async function handleImportCsvSubmit() {
    if (csvParsedRows.length === 0) {
      setCsvError('Choose an Excel or CSV file first (Step 2).');
      return;
    }
    if (csvSummary) {
      notify('info', 'This file has already been imported. Choose a new file or click CLEAR.');
      return;
    }

    let rowsToSend = csvParsedRows;
    const preSkippedOrError = [];
    if (csvValidation?.row_results?.length === csvParsedRows.length) {
      rowsToSend = [];
      csvValidation.row_results.forEach((vr, idx) => {
        if (vr.status === 'SKIPPED' || vr.status === 'ERROR') {
          preSkippedOrError.push(vr);
        } else {
          rowsToSend.push(csvParsedRows[idx]);
        }
      });
      if (rowsToSend.length === 0) {
        setCsvSummary({
          created_models: 0,
          created_variants: 0,
          skipped_existing: preSkippedOrError.filter((r) => r.status === 'SKIPPED').length,
          row_results: preSkippedOrError,
        });
        notify('info', 'All rows were already in catalog or had errors — skipped.');
        return;
      }
    }

    setImportingCsv(true);
    setCsvError('');
    try {
      const { data } = await apiClient.post('/masters/import-csv', { rows: rowsToSend });
      const mergedResults = preSkippedOrError.length > 0
        ? [
            ...(data.row_results || []),
            ...preSkippedOrError,
          ].sort((a, b) => a.row_number - b.row_number)
        : data.row_results || [];
      setCsvSummary({
        ...data,
        skipped_existing: (data.skipped_existing || 0) + preSkippedOrError.filter((r) => r.status === 'SKIPPED').length,
        row_results: mergedResults,
      });
      await loadAllMasters();
      notify(
        'success',
        `Imported Catalog: ${data.created_models || 0} models, ${data.created_variants || 0} variants (${data.skipped_existing || 0} existing skipped).`
      );
    } catch (err) {
      setCsvError(err.response?.data?.error || 'Failed to import catalog.');
    } finally {
      setImportingCsv(false);
    }
  }

  function handleClearMasterImport() {
    setCsvFileName('');
    setCsvParsedRows([]);
    setCsvValidation(null);
    setCsvSummary(null);
    setCsvError('');
    setCsvStatusFilter('ALL');
    setCsvSearchText('');
  }

  function handleExportMasterResults() {
    const results = csvSummary?.row_results || csvValidation?.row_results || [];
    if (results.length === 0) return;
    const csvRows = [
      ['Row', 'Company', 'Brand', 'Model_Name', 'Category', 'Size', 'Colour', 'Gear_Brake', 'Target_Action', 'Status', 'Validation_Message'],
      ...results.map((r) => [
        r.row_number,
        r.company,
        r.brand,
        r.model_name,
        r.category,
        r.size,
        r.colour,
        r.gear_brake,
        r.target_action,
        r.status,
        r.message,
      ]),
    ];
    const content = csvRows
      .map((line) => line.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CyclePro_Product_Import_Results_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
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
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      notify('success', tr("Record deactivated."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to deactivate record"));
    }
  }

  async function handleRestore(id) {
    try {
      await apiClient.post('/masters/bulk-activate', {
        entity_type: activeTab,
        ids: [id],
      });
      await loadAllMasters();
      notify('success', 'Record activated.');
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to activate record');
    }
  }

  function getVisibleRowsForTab(tab = activeTab) {
    const q = catalogSearch.trim().toLowerCase();
    const matchesStatus = (r) => {
      if (statusFilter === 'ALL') return true;
      if (statusFilter === 'INACTIVE') return r.is_active === false;
      return r.is_active !== false;
    };
    if (tab === 'categories') {
      return categories.filter(matchesStatus).filter((c) => {
        if (!q) return true;
        return [c.name, c.description, c.code, c.is_e_cycle_category ? 'e-cycle electric' : 'standard']
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      });
    }
    if (tab === 'companies') {
      return companies.filter(matchesStatus).filter((c) => {
        if (!q) return true;
        return [c.name, c.description, c.code, c.short_name]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      });
    }
    if (tab === 'brands') {
      return brands.filter(matchesStatus).filter((b) => {
        if (!q) return true;
        return [b.name, b.company_name, b.description, b.code, b.short_name]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      });
    }
    if (tab === 'models') {
      return models.filter(matchesStatus).filter((m) => {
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
      });
    }
    if (tab === 'variants') {
      return variants.filter(matchesStatus).filter((v) => {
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
      });
    }
    if (tab === 'attributes') {
      return attributes.filter((a) => a.attribute_type === attrFilter).filter(matchesStatus);
    }
    return [];
  }

  function toggleRowSelect(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllVisible(visibleRows) {
    const visibleIds = visibleRows.map((r) => r.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }

  function getScopeOptions(scope) {
    if (scope === 'COMPANY') return companies.map((c) => ({ id: c.id, label: c.name }));
    if (scope === 'BRAND') return brands.map((b) => ({ id: b.id, label: `${b.name}${b.company_name ? ` (${b.company_name})` : ''}` }));
    if (scope === 'CATEGORY') return categories.map((c) => ({ id: c.id, label: c.name }));
    if (scope === 'MODEL') return models.map((m) => ({ id: m.id, label: `${m.brand_name ? `${m.brand_name} ` : ''}${m.name}` }));
    if (scope === 'VARIANT') return variants.map((v) => ({ id: v.id, label: `${v.model_name || ''} ${v.size || ''} ${v.color || ''} [${v.sku_code || ''}]`.trim() }));
    return [];
  }

  function openBulkModal(mode) {
    setBulkActionMode(mode);
    setBulkScope('SELECTED');
    setBulkScopeId('');
    setBulkCascade(false);
    setBulkPreview(null);
    setBulkModalOpen(true);
  }

  useEffect(() => {
    if (!bulkModalOpen) return;
    if (bulkScope !== 'SELECTED' && !bulkScopeId) {
      setBulkPreview(null);
      return;
    }
    let cancelled = false;
    setBulkPreviewLoading(true);
    const isActivate = bulkActionMode === 'RESTORE';
    apiClient
      .post(isActivate ? '/masters/bulk-activate' : '/masters/bulk-deactivate', {
        entity_type: activeTab,
        ids: bulkScope === 'SELECTED' ? Array.from(selectedIds) : [],
        scope: bulkScope,
        scope_id: bulkScope === 'SELECTED' ? null : bulkScopeId,
        cascade_children: bulkScope === 'SELECTED' ? false : bulkCascade,
        dry_run: true,
      })
      .then(({ data }) => {
        if (!cancelled) setBulkPreview(data);
      })
      .catch(() => {
        if (!cancelled) setBulkPreview(null);
      })
      .finally(() => {
        if (!cancelled) setBulkPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bulkModalOpen, bulkActionMode, bulkScope, bulkScopeId, bulkCascade, activeTab, selectedIds]);

  async function handleConfirmBulkAction() {
    if (bulkScope === 'SELECTED' && selectedIds.size === 0) return;
    if (bulkScope !== 'SELECTED' && !bulkScopeId) return;
    setBulkSaving(true);
    const isActivate = bulkActionMode === 'RESTORE';
    try {
      const endpoint = isActivate ? '/masters/bulk-activate' : '/masters/bulk-deactivate';
      const { data } = await apiClient.post(endpoint, {
        entity_type: activeTab,
        ids: bulkScope === 'SELECTED' ? Array.from(selectedIds) : [],
        scope: bulkScope,
        scope_id: bulkScope === 'SELECTED' ? null : bulkScopeId,
        cascade_children: bulkScope === 'SELECTED' ? false : bulkCascade,
      });
      await loadAllMasters();
      setSelectedIds(new Set());
      setBulkModalOpen(false);
      if (isActivate) {
        notify('success', `Activated ${data.updated ?? data.restored ?? 0} record(s) (${data.skipped || 0} skipped).`);
      } else {
        notify('success', `Deactivated ${data.updated ?? data.deactivated ?? 0} record(s) (${data.skipped || 0} skipped).`);
      }
    } catch (err) {
      notify('error', err.response?.data?.error || 'Bulk action failed');
    } finally {
      setBulkSaving(false);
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
            onClick={() => setExcelImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            &uarr; Bulk Import (Excel)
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

      {/* 6 Horizontal Tabs + Show Inactive & Bulk Action Bar */}
      <div className="space-y-3">
        <div className="border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-6">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setSelectedIds(new Set());
                  setCatalogSearch('');
                }}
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
          <div className="pb-2 flex flex-wrap items-center gap-2">
            {['categories', 'companies', 'brands'].includes(activeTab) && (
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => {
                    setCatalogSearch(e.target.value);
                    setSelectedIds(new Set());
                  }}
                  placeholder={
                    activeTab === 'categories'
                      ? 'Search categories...'
                      : activeTab === 'companies'
                        ? 'Search companies...'
                        : 'Search brands...'
                  }
                  className="rounded-lg border border-slate-200 bg-white pl-8 pr-7 py-1 text-xs w-48 outline-none focus:border-[#0F3D91] focus:ring-1 focus:ring-[#0F3D91]"
                />
                {catalogSearch && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setCatalogSearch('');
                      setSelectedIds(new Set());
                    }}
                    className="absolute right-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              {[
                { id: 'ACTIVE', label: 'Active' },
                { id: 'INACTIVE', label: 'Inactive' },
                { id: 'ALL', label: 'All' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(opt.id);
                    setSelectedIds(new Set());
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold transition cursor-pointer ${
                    statusFilter === opt.id
                      ? 'bg-white text-[#0F3D91] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs">
            <span className="font-semibold text-amber-900">
              {selectedIds.size} selected in {tr(TABS.find((t) => t.id === activeTab)?.label || activeTab)}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {statusFilter !== 'INACTIVE' && (
                <button
                  type="button"
                  onClick={() => openBulkModal('DEACTIVATE')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Deactivate Selected ({selectedIds.size})
                </button>
              )}
              {statusFilter !== 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => openBulkModal('RESTORE')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Activate Selected ({selectedIds.size})
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </div>

      {/* TAB 1: Categories */}
      {activeTab === 'categories' && (() => {
        const visibleRows = getVisibleRowsForTab('categories');
        const allSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all categories"
                      checked={allSelected}
                      onChange={() => toggleSelectAllVisible(visibleRows)}
                      className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                    />
                  </th>
                  <th className="px-4 py-3">{tr("Category Name")}</th>
                  <th className="px-4 py-3">{tr("E-Cycle Category")}</th>
                  <th className="px-4 py-3">{tr("Status")}</th>
                  <th className="px-4 py-3 text-right">{tr("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((c) => (
                  <tr key={c.id} className={!c.is_active ? 'bg-slate-50/60 opacity-75' : ''}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(c.id)}
                        onChange={() => toggleRowSelect(c.id)}
                        className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                      />
                    </td>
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
                      {c.is_active ? (
                        <button type="button" onClick={() => handleSoftDelete(c.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>
                      ) : (
                        <button type="button" title="Restore" onClick={() => handleRestore(c.id)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer"><RotateCcw className="w-4 h-4 inline" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })()}

      {/* TAB 2: Companies */}
      {activeTab === 'companies' && (() => {
        const visibleRows = getVisibleRowsForTab('companies');
        const allSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all companies"
                      checked={allSelected}
                      onChange={() => toggleSelectAllVisible(visibleRows)}
                      className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                    />
                  </th>
                  <th className="px-4 py-3">{tr("Company / Manufacturer")}</th>
                  <th className="px-4 py-3">{tr("Description")}</th>
                  <th className="px-4 py-3">{tr("Status")}</th>
                  <th className="px-4 py-3 text-right">{tr("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((c) => (
                  <tr key={c.id} className={!c.is_active ? 'bg-slate-50/60 opacity-75' : ''}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(c.id)}
                        onChange={() => toggleRowSelect(c.id)}
                        className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                      />
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{c.description || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${c.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {c.is_active ? tr("Active") : tr("Inactive")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button type="button" onClick={() => openEditDrawer(c)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                      {c.is_active ? (
                        <button type="button" onClick={() => handleSoftDelete(c.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>
                      ) : (
                        <button type="button" title="Restore" onClick={() => handleRestore(c.id)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer"><RotateCcw className="w-4 h-4 inline" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })()}

      {/* TAB 3: Brands */}
      {activeTab === 'brands' && (() => {
        const visibleRows = getVisibleRowsForTab('brands');
        const allSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all brands"
                      checked={allSelected}
                      onChange={() => toggleSelectAllVisible(visibleRows)}
                      className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                    />
                  </th>
                  <th className="px-4 py-3">{tr("Brand Name")}</th>
                  <th className="px-4 py-3">{tr("Company")}</th>
                  <th className="px-4 py-3">{tr("Status")}</th>
                  <th className="px-4 py-3 text-right">{tr("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((b) => (
                  <tr key={b.id} className={!b.is_active ? 'bg-slate-50/60 opacity-75' : ''}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(b.id)}
                        onChange={() => toggleRowSelect(b.id)}
                        className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                      />
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{b.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{b.company_name}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {b.is_active ? tr("Active") : tr("Inactive")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button type="button" onClick={() => openEditDrawer(b)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                      {b.is_active ? (
                        <button type="button" onClick={() => handleSoftDelete(b.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>
                      ) : (
                        <button type="button" title="Restore" onClick={() => handleRestore(b.id)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer"><RotateCcw className="w-4 h-4 inline" /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })()}

      {/* TAB 4: Cycle Models (7-Column Catalog) */}
      {activeTab === 'models' && (() => {
        const visibleRows = getVisibleRowsForTab('models');
        const allSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));
        return (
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
                <button type="button" onClick={() => setCatalogSearch('')} className="text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-300 rounded-md px-2 py-1 shrink-0 cursor-pointer">
                  Clear Filter
                </button>
              )}
            </div>
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all cycle models"
                        checked={allSelected}
                        onChange={() => toggleSelectAllVisible(visibleRows)}
                        className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                      />
                    </th>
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
                  {visibleRows.map((m) => (
                    <tr key={m.id} className={!m.is_active ? 'bg-slate-50/60 opacity-75' : ''}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(m.id)}
                          onChange={() => toggleRowSelect(m.id)}
                          className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                        />
                      </td>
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
                        {m.is_active ? (
                          <button type="button" onClick={() => handleSoftDelete(m.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>
                        ) : (
                          <button type="button" title="Restore" onClick={() => handleRestore(m.id)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer"><RotateCcw className="w-4 h-4 inline" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* TAB 5: Variants (7-Column Catalog + SKU & Stock) */}
      {activeTab === 'variants' && (() => {
        const visibleRows = getVisibleRowsForTab('variants');
        const allSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));
        return (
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
                <button type="button" onClick={() => setCatalogSearch('')} className="text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-300 rounded-md px-2 py-1 shrink-0 cursor-pointer">
                  Clear Filter
                </button>
              )}
            </div>
            <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all variants"
                        checked={allSelected}
                        onChange={() => toggleSelectAllVisible(visibleRows)}
                        className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                      />
                    </th>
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
                  {visibleRows.map((v) => (
                    <tr key={v.id} className={!v.is_active ? 'bg-slate-50/60 opacity-75' : ''}>
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(v.id)}
                          onChange={() => toggleRowSelect(v.id)}
                          className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                        />
                      </td>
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
                        {Number(v.bdp || v.purchase_rate || 0) > 0 && (
                          <span className="block text-[10px] text-indigo-700 font-semibold">
                            BDP ₹{Number(v.bdp || v.purchase_rate).toLocaleString('en-IN')}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${v.available_stock <= v.min_stock_alert ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                          {v.available_stock} PCS
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right space-x-2">
                        <button type="button" onClick={() => openEditDrawer(v)} className="text-slate-500 hover:text-[#0F3D91] cursor-pointer"><Edit2 className="w-4 h-4 inline" /></button>
                        {v.is_active ? (
                          <button type="button" onClick={() => handleSoftDelete(v.id)} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-4 h-4 inline" /></button>
                        ) : (
                          <button type="button" title="Restore" onClick={() => handleRestore(v.id)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer"><RotateCcw className="w-4 h-4 inline" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* TAB 6: Other Attributes */}
      {activeTab === 'attributes' && (() => {
        const visibleRows = getVisibleRowsForTab('attributes');
        const allSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));
        return (
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label={tr("Filter Attribute Type")}
                  value={attrFilter}
                  onChange={(e) => {
                    setAttrFilter(e.target.value);
                    setSelectedIds(new Set());
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                >
                  {ATTRIBUTE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t.replace('_', ' ')}
                    </option>
                  ))}
                </select>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    aria-label="Select all attributes"
                    checked={allSelected}
                    onChange={() => toggleSelectAllVisible(visibleRows)}
                    className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                  />
                  Select All ({visibleRows.length})
                </label>
              </div>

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
              {visibleRows.map((a) => (
                <span
                  key={a.id}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
                    a.is_active
                      ? selectedIds.has(a.id)
                        ? 'bg-blue-50 border-[#0F3D91] text-[#0F3D91]'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                      : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedIds.has(a.id)}
                    onChange={() => toggleRowSelect(a.id)}
                    className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                  />
                  {a.value}
                  {a.is_active ? (
                    <button
                      type="button"
                      onClick={() => handleSoftDelete(a.id)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      title="Restore"
                      onClick={() => handleRestore(a.id)}
                      className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        );
      })()}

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
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={companySearch}
                              onChange={(e) => setCompanySearch(e.target.value)}
                              placeholder={language === 'mr' ? 'कंपनी शोधा...' : 'Search company...'}
                              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-slate-50"
                            />
                            {companySearch && (
                              <button
                                type="button"
                                onClick={() => setCompanySearch('')}
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 shrink-0 cursor-pointer"
                              >
                                Clear Filter
                              </button>
                            )}
                          </div>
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
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-amber-900">
                          {tr("Cycle Type")}
                        </span>
                        <div className="inline-flex rounded-lg border border-amber-300 bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                is_electric: false,
                                hsn_code: prev.hsn_code === '87116010' ? '87120010' : prev.hsn_code,
                              }))
                            }
                            className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                              !form.is_electric
                                ? 'bg-slate-800 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {tr("Normal Cycle")}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                is_electric: true,
                                hsn_code: !prev.hsn_code || prev.hsn_code === '87120010' ? '87116010' : prev.hsn_code,
                              }))
                            }
                            className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                              form.is_electric
                                ? 'bg-amber-600 text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {tr("E-Cycle")}
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-amber-800">
                        {form.is_electric
                          ? tr("E-Cycle mode enabled — tracks Battery, Motor, Charger & Controller serials (HSN 87116010).")
                          : tr("Standard bicycle mode (HSN 87120010). Switch to E-Cycle for electric bikes.")}
                      </p>
                    </div>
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
      {csvModalOpen && (() => {
        const activeResults = csvSummary?.row_results || csvValidation?.row_results || null;
        const previewFallbackRows = !activeResults && csvParsedRows.length > 0
          ? csvParsedRows.map((row, idx) => ({
              row_number: idx + 1,
              company: String(row.Company || row.company || '—').trim(),
              brand: String(row.Brand || row.brand || '—').trim(),
              model_name: String(row['Model Name'] || row.model_name || '—').trim(),
              category: String(row.Category || row.category || '—').trim(),
              size: String(row.Size || row.size || 'Standard').trim(),
              colour: String(row.Colour || row.colour || row.Color || row.color || 'Standard').trim(),
              gear_brake: String(row['Gear / Brake'] || row.gear_brake || '—').trim(),
              target_action: 'PENDING_CHECK',
              status: 'PENDING',
              message: 'Click "3 VALIDATE AND PREVIEW" to check catalog',
            }))
          : [];
        const displayRows = activeResults || previewFallbackRows;

        const counts = csvSummary
          ? {
              new: csvSummary.created_variants || 0,
              models: csvSummary.created_models || 0,
              skipped: csvSummary.skipped_existing || 0,
              warnings: 0,
              errors: 0,
            }
          : {
              new: csvValidation?.counts?.new || 0,
              models: 0,
              skipped: csvValidation?.counts?.skipped || 0,
              warnings: csvValidation?.counts?.warnings || 0,
              errors: csvValidation?.counts?.errors || 0,
            };

        const filteredRows = displayRows.filter((r) => {
          if (csvStatusFilter !== 'ALL' && r.status !== csvStatusFilter) return false;
          if (csvSearchText.trim()) {
            const q = csvSearchText.trim().toLowerCase();
            return (
              String(r.company || '').toLowerCase().includes(q) ||
              String(r.brand || '').toLowerCase().includes(q) ||
              String(r.model_name || '').toLowerCase().includes(q) ||
              String(r.category || '').toLowerCase().includes(q) ||
              String(r.message || '').toLowerCase().includes(q)
            );
          }
          return true;
        });

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            onClick={() => setCsvModalOpen(false)}
          >
            <div
              className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
                <div>
                  <h3 className="text-lg font-extrabold tracking-wide uppercase text-slate-900">
                    PRODUCT / CATALOG EXCEL IMPORT
                  </h3>
                  <p className="text-xs text-slate-500">
                    7-Column Master Catalog (`Company, Brand, Model Name, Category, Size, Colour, Gear / Brake`) • Template v1.1
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCsvModalOpen(false)}
                  className="p-1 text-slate-500 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {/* 4-Step Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="h-11 rounded-md border border-slate-300 bg-white px-4 text-xs font-bold tracking-wide text-slate-800 hover:border-[#0F3D91] hover:bg-blue-50 hover:text-[#0F3D91] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    1 DOWNLOAD SAMPLE
                  </button>

                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    className="h-11 rounded-md border border-slate-300 bg-white px-4 text-xs font-bold tracking-wide text-slate-800 hover:border-[#0F3D91] hover:bg-blue-50 hover:text-[#0F3D91] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    2 CHOOSE EXCEL / CSV
                  </button>
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    onChange={(e) => {
                      handleMasterFileSelect(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  <button
                    type="button"
                    onClick={handleValidateMasterImport}
                    disabled={csvParsedRows.length === 0 || csvValidating}
                    className="h-11 rounded-md border border-slate-300 bg-white px-4 text-xs font-bold tracking-wide text-slate-800 hover:border-[#0F3D91] hover:bg-blue-50 hover:text-[#0F3D91] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#0F3D91]" />
                    {csvValidating ? 'VALIDATING...' : '3 VALIDATE AND PREVIEW'}
                  </button>

                  <button
                    type="button"
                    onClick={handleImportCsvSubmit}
                    disabled={csvParsedRows.length === 0 || importingCsv || Boolean(csvSummary)}
                    className="h-11 rounded-md bg-[#0F3D91] px-4 text-xs font-bold tracking-wide text-white hover:bg-[#0c3176] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    {importingCsv ? 'IMPORTING...' : csvSummary ? '4 IMPORTED ✓' : '4 IMPORT PRODUCTS'}
                  </button>
                </div>

                {/* Selected File Bar */}
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-bold uppercase text-slate-700 shrink-0">SELECTED</span>
                  <div className="flex-1 rounded border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 truncate">
                    {csvFileName ? `${csvFileName} (${csvParsedRows.length} rows)` : 'No file chosen — click "2 CHOOSE EXCEL / CSV"'}
                  </div>
                </div>

                {/* Counters & Filter Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-200 py-2.5 text-xs font-bold">
                  <div className="flex flex-wrap items-center gap-5">
                    <span className="text-emerald-700">
                      {csvSummary ? 'CREATED VARIANTS' : 'NEW'}: {counts.new}
                    </span>
                    {csvSummary && (
                      <span className="text-blue-700">CREATED MODELS: {counts.models}</span>
                    )}
                    <span className="text-amber-700">SKIPPED: {counts.skipped}</span>
                    <span className="text-orange-600">WARNINGS: {counts.warnings}</span>
                    <span className="text-red-600">ERRORS: {counts.errors}</span>
                    <span className="text-slate-700 font-semibold">
                      DATABASE: {csvSummary ? 'IMPORTED' : csvValidation?.database_checked ? 'CHECKED' : 'NOT CHECKED'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={csvSearchText}
                      onChange={(e) => setCsvSearchText(e.target.value)}
                      placeholder="Search Model / Brand..."
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-normal w-44"
                    />
                    <select
                      value={csvStatusFilter}
                      onChange={(e) => setCsvStatusFilter(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                    >
                      <option value="ALL">All Status</option>
                      <option value="NEW">NEW</option>
                      <option value="IMPORTED">IMPORTED</option>
                      <option value="SKIPPED">SKIPPED</option>
                      <option value="WARNING">WARNING</option>
                      <option value="ERROR">ERROR</option>
                    </select>
                    {(csvSearchText || csvStatusFilter !== 'ALL') && (
                      <button
                        type="button"
                        onClick={() => {
                          setCsvSearchText('');
                          setCsvStatusFilter('ALL');
                        }}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Clear Filter
                      </button>
                    )}
                  </div>
                </div>

                {csvError && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    <AlertCircle className="mt-0.5 w-4 h-4 shrink-0" />
                    <span>{csvError}</span>
                  </div>
                )}

                {/* Validation & Preview Table */}
                <div className="border border-slate-400 rounded-sm overflow-x-auto min-h-[240px] max-h-[380px] overflow-y-auto bg-white">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-[#0F2942] text-white sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2 border-r border-slate-600 w-14">Row</th>
                        <th className="px-3 py-2 border-r border-slate-600">Company / Brand</th>
                        <th className="px-3 py-2 border-r border-slate-600">Product / Model</th>
                        <th className="px-3 py-2 border-r border-slate-600">Size / Colour / Gear</th>
                        <th className="px-3 py-2 border-r border-slate-600">Target Action</th>
                        <th className="px-3 py-2 border-r border-slate-600 w-24">Status</th>
                        <th className="px-3 py-2">Validation Message</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-14 text-center text-xs text-slate-400">
                            {csvParsedRows.length === 0
                              ? 'Click "1 DOWNLOAD SAMPLE" or "2 CHOOSE EXCEL / CSV" to begin.'
                              : 'No rows match the selected filter.'}
                          </td>
                        </tr>
                      ) : (
                        filteredRows.map((r) => (
                          <tr
                            key={r.row_number}
                            className={
                              r.status === 'ERROR'
                                ? 'bg-red-50/50'
                                : r.status === 'SKIPPED'
                                  ? 'bg-amber-50/50'
                                  : r.status === 'IMPORTED'
                                    ? 'bg-emerald-50/40'
                                    : 'hover:bg-slate-50'
                            }
                          >
                            <td className="px-3 py-2 font-mono font-semibold text-slate-700 border-r border-slate-100">
                              {r.row_number}
                            </td>
                            <td className="px-3 py-2 text-slate-700 border-r border-slate-100">
                              <span className="font-semibold text-slate-900">{r.brand}</span>
                              <span className="block text-[10px] text-slate-500">{r.company}</span>
                            </td>
                            <td className="px-3 py-2 border-r border-slate-100">
                              <span className="font-bold text-[#0F3D91]">{r.model_name}</span>
                              <span className="block text-[10px] text-slate-500">{r.category}</span>
                            </td>
                            <td className="px-3 py-2 text-slate-700 border-r border-slate-100">
                              {r.size} / {r.colour}
                              <span className="block text-[10px] text-slate-500">{r.gear_brake}</span>
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] font-semibold text-slate-700 border-r border-slate-100">
                              {r.target_action}
                            </td>
                            <td className="px-3 py-2 border-r border-slate-100">
                              <span
                                className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  r.status === 'IMPORTED' || r.status === 'NEW'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : r.status === 'SKIPPED'
                                      ? 'bg-amber-100 text-amber-800'
                                      : r.status === 'WARNING'
                                        ? 'bg-orange-100 text-orange-800'
                                        : r.status === 'ERROR'
                                          ? 'bg-red-100 text-red-800'
                                          : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-slate-700">{r.message}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Bottom Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
                  <span className="text-slate-600">
                    {csvSummary
                      ? `Completed: Created ${csvSummary.created_models || 0} models, ${csvSummary.created_variants || 0} variants, Skipped ${csvSummary.skipped_existing || 0}.`
                      : csvValidation
                        ? `Validated ${csvValidation.row_results?.length || 0} row(s). Ready for "4 IMPORT PRODUCTS".`
                        : csvParsedRows.length > 0
                          ? `Loaded ${csvParsedRows.length} row(s). Click "3 VALIDATE AND PREVIEW".`
                          : 'Download the sample to begin.'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleClearMasterImport}
                      className="rounded border border-slate-300 bg-white px-4 py-1.5 text-xs font-bold uppercase text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      CLEAR
                    </button>
                    <button
                      type="button"
                      onClick={() => setCsvModalOpen(false)}
                      className="rounded border border-slate-300 bg-white px-4 py-1.5 text-xs font-bold uppercase text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      CANCEL
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMasterResults}
                      disabled={!activeResults || activeResults.length === 0}
                      className="rounded border border-slate-300 bg-white px-4 py-1.5 text-xs font-bold uppercase text-slate-800 hover:bg-blue-50 hover:border-[#0F3D91] hover:text-[#0F3D91] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      EXPORT RESULTS
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      <BulkImportWizardModal
        open={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        moduleName="MASTERS"
        title="Masters Catalog Bulk Import (Excel)"
        onImported={loadAllMasters}
      />
      {bulkModalOpen && (() => {
        const scopeOpts = getScopeOptions(bulkScope);
        const canCascade = ['COMPANY', 'BRAND', 'CATEGORY', 'MODEL'].includes(bulkScope);
        const affectedTotal = bulkPreview ? bulkPreview.updated : (bulkScope === 'SELECTED' ? selectedIds.size : 0);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div
                  className={`rounded-lg p-2 ${
                    bulkActionMode === 'RESTORE'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-red-50 text-red-700'
                  }`}
                >
                  {bulkActionMode === 'RESTORE' ? (
                    <RotateCcw className="w-5 h-5" />
                  ) : (
                    <AlertCircle className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {bulkActionMode === 'RESTORE'
                      ? 'Bulk Activate Master Records'
                      : 'Bulk Deactivate Master Records'}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    {bulkActionMode === 'RESTORE'
                      ? 'Selected records will be marked active (is_active = true) strictly within your shop.'
                      : 'Records will be soft-deleted (is_active = false) strictly within your shop — NO hard DELETE. Existing stock, invoices, and other shops/firms stay safe.'}
                  </p>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Target Scope</label>
                  <select
                    value={bulkScope}
                    onChange={(e) => {
                      setBulkScope(e.target.value);
                      setBulkScopeId('');
                      setBulkCascade(false);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                  >
                    <option value="SELECTED">
                      Selected rows only ({selectedIds.size} in {tr(TABS.find((t) => t.id === activeTab)?.label || activeTab)})
                    </option>
                    <option value="COMPANY">Company</option>
                    <option value="BRAND">Brand</option>
                    <option value="CATEGORY">Category</option>
                    <option value="MODEL">Model</option>
                    <option value="VARIANT">Variant</option>
                  </select>
                </div>

                {bulkScope !== 'SELECTED' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Select {bulkScope.charAt(0) + bulkScope.slice(1).toLowerCase()}
                    </label>
                    <select
                      value={bulkScopeId}
                      onChange={(e) => setBulkScopeId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="">-- Choose target --</option>
                      {scopeOpts.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                )}

                {canCascade && (
                  <label className="flex items-start gap-2 cursor-pointer select-none pt-1">
                    <input
                      type="checkbox"
                      checked={bulkCascade}
                      onChange={(e) => setBulkCascade(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                    />
                    <span className="text-slate-700">
                      <span className="font-semibold">Also cascade to child models &amp; variants</span>
                      <span className="block text-[11px] text-slate-500">
                        Optional (off by default). Updates child brands/models/variants inside your shop only.
                      </span>
                    </span>
                  </label>
                )}

                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700">
                  {bulkPreviewLoading ? (
                    <span>Calculating exact affected count...</span>
                  ) : bulkScope !== 'SELECTED' && !bulkScopeId ? (
                    <span>Select a target to preview exact affected counts.</span>
                  ) : (
                    <div className="space-y-0.5">
                      <p className="font-bold text-slate-900">
                        Affected records to {bulkActionMode === 'RESTORE' ? 'activate' : 'deactivate'}: {affectedTotal}
                      </p>
                      {bulkPreview?.affected_counts && (
                        <p className="text-slate-500">
                          {Object.entries(bulkPreview.affected_counts)
                            .filter(([, cnt]) => cnt > 0)
                            .map(([k, cnt]) => `${k}: ${cnt}`)
                            .join(' • ') || 'No matching rows need status change.'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={bulkSaving}
                  onClick={() => setBulkModalOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    bulkSaving ||
                    bulkPreviewLoading ||
                    (bulkScope === 'SELECTED' && selectedIds.size === 0) ||
                    (bulkScope !== 'SELECTED' && !bulkScopeId)
                  }
                  onClick={handleConfirmBulkAction}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60 ${
                    bulkActionMode === 'RESTORE'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {bulkSaving
                    ? 'Processing...'
                    : bulkActionMode === 'RESTORE'
                      ? `Activate (${affectedTotal})`
                      : `Deactivate (${affectedTotal})`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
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
