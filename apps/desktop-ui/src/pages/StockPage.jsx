import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Plus,
  QrCode,
  Search,
  SlidersHorizontal,
  Upload,
  Table2,
  X,
  Zap,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import AppShell from '../components/AppShell';
import { emitDataUpdated, useAutoRefresh } from '../utils/dataSync';
import apiClient from '../api/client';
import { sanitizeNumericInput } from '../utils/numericInput';
import { useLanguage } from '../i18n/LanguageContext';
import { STOCK_STRINGS } from '../i18n/stockStrings';
import BulkStockModal from '../components/stock/BulkStockModal';
import BulkQrPrintModal from '../components/stock/BulkQrPrintModal';

const TABS = [
  { id: 'available', label: 'Available Stock' },
  { id: 'tracker', label: 'Frame & E-Cycle Tracker' },
  { id: 'damaged', label: 'Damaged / Returned' },
  { id: 'reconcile', label: 'Physical Reconciliation' },
  { id: 'bulk', label: 'Bulk Import' },
];

function StockContent({ activeShop }) {
  const [searchParams] = useSearchParams();
  const { language } = useLanguage();
  const t = STOCK_STRINGS[language] || STOCK_STRINGS.en;
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'available');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [bulkStockOpen, setBulkStockOpen] = useState(false);
  const [bulkQrUnits, setBulkQrUnits] = useState([]);
  const [labelPrintMode, setLabelPrintMode] = useState('qr');
  const [selectedUnitIds, setSelectedUnitIds] = useState([]);

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && TABS.some((item) => item.id === tab)) setActiveTab(tab);
  }, [searchParams]);

  // Available Stock & KPIs
  const [canViewCost, setCanViewCost] = useState(false);
  const [kpis, setKpis] = useState({
    total_available_pcs: 0,
    low_stock_variants: 0,
    ageing_60_plus: 0,
    total_valuation: 0,
  });
  const [variantSummary, setVariantSummary] = useState([]);
  const [ageingFilter, setAgeingFilter] = useState('ALL');

  // Units Tracker & Damaged/Returned
  const [units, setUnits] = useState([]);
  const [unitSearch, setUnitSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [adjustments, setAdjustments] = useState([]);

  // Unit Detail Drawer + E-Cycle Part Replacement
  const [selectedUnit, setSelectedUnit] = useState(null);
  const [unitEdit, setUnitEdit] = useState({
    selling_price: '',
    hsn_code: '87120010',
    battery_no: '',
    charger_no: '',
    motor_no: '',
    notes: '',
  });
  const [replacements, setReplacements] = useState([]);
  const [replaceModalOpen, setReplaceModalOpen] = useState(false);
  const [replaceForm, setReplaceForm] = useState({
    part_type: 'CHARGER',
    new_serial: '',
    replacement_date: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  // Modals: + Opening Stock & Adjust Stock
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [openingForm, setOpeningForm] = useState({
    variant_id: '',
    entry_mode: 'manual',
    frame_number: '',
    frame_numbers_text: '',
    frame_prefix: '',
    quantity: '1',
    hsn_code: '87120010',
    battery_no: '',
    charger_no: '',
    motor_no: '',
    purchase_price: '0',
    gst_amount: '0',
    transport_cost: '0',
    fitting_cost: '0',
    accessories_cost: '0',
    selling_price: '0',
    mrp: '0',
  });

  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustForm, setAdjustForm] = useState({
    cycle_unit_id: '',
    adjustment_type: 'DAMAGED',
    new_status: 'DAMAGED',
    reason: '',
  });

  // Physical Reconciliation
  const [scanText, setScanText] = useState('');
  const [reconcileResult, setReconcileResult] = useState(null);

  // Bulk Import
  const [masterVariants, setMasterVariants] = useState([]);
  const [autoCreateMissing, setAutoCreateMissing] = useState(false);
  const [bulkRows, setBulkRows] = useState([]);
  const [bulkHeaders, setBulkHeaders] = useState([]);
  const [bulkSummary, setBulkSummary] = useState(null);
  const [bulkFileName, setBulkFileName] = useState('');
  const [bulkFileError, setBulkFileError] = useState('');
  const [bulkDragActive, setBulkDragActive] = useState(false);
  const [bulkImporting, setBulkImporting] = useState(false);

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadStockData() {
    try {
      const [availRes, unitsRes, adjRes, masterVarRes] = await Promise.all([
        apiClient.get('/stock/available'),
        apiClient.get('/stock/units', {
          params: {
            search: unitSearch || undefined,
            status: statusFilter || undefined,
          },
        }),
        apiClient.get('/stock/adjustments'),
        apiClient.get('/masters/variants').catch(() => ({ data: { variants: [] } })),
      ]);
      setCanViewCost(availRes.data.can_view_cost);
      setKpis(availRes.data.kpis);
      setVariantSummary(availRes.data.variants || []);
      setMasterVariants((masterVarRes.data?.variants || []).filter((v) => v.is_active !== false));
      setUnits(unitsRes.data.units || []);
      setAdjustments(adjRes.data.adjustments || []);

      if (!openingForm.variant_id && availRes.data.variants?.length > 0) {
        const first = availRes.data.variants[0];
        setOpeningForm((prev) => ({
          ...prev,
          variant_id: first.variant_id,
          selling_price: String(first.default_selling_price || 0),
        }));
      }
      if (!adjustForm.cycle_unit_id && unitsRes.data.units?.length > 0) {
        const availUnit = unitsRes.data.units.find((u) => u.status === 'AVAILABLE');
        if (availUnit) {
          setAdjustForm((prev) => ({ ...prev, cycle_unit_id: availUnit.id }));
        }
      }
    } catch (err) {
      notify('error', err.response?.data?.error || (language === 'mr' ? 'साठा माहिती लोड करता आली नाही' : 'Failed to load stock data'));
    }
  }

  useEffect(() => {
    loadStockData();
  }, []);

  useAutoRefresh(['stock', 'sales', 'purchases'], loadStockData);

  async function handleSearchUnits(e) {
    if (e) e.preventDefault();
    await loadStockData();
  }

  async function loadReplacements(unitId) {
    try {
      const { data } = await apiClient.get(`/stock/units/${unitId}/replacements`);
      setReplacements(data.replacements || []);
    } catch {
      setReplacements([]);
    }
  }

  function openUnitDrawer(unit) {
    setSelectedUnit(unit);
    setUnitEdit({
      selling_price: String(unit.selling_price || ''),
      hsn_code: unit.hsn_code || '87120010',
      battery_no: unit.battery_serial || unit.battery_no || '',
      charger_no: unit.charger_serial || unit.charger_no || '',
      motor_no: unit.motor_serial || unit.motor_no || '',
      notes: unit.notes || '',
    });
    loadReplacements(unit.id);
  }

  async function handleUpdateUnit(e) {
    e.preventDefault();
    if (!selectedUnit) return;
    try {
      await apiClient.patch(`/stock/units/${selectedUnit.id}`, {
        selling_price: Number(unitEdit.selling_price) || 0,
        hsn_code: unitEdit.hsn_code || '87120010',
        battery_no: unitEdit.battery_no,
        charger_no: unitEdit.charger_no,
        motor_no: unitEdit.motor_no,
        notes: unitEdit.notes,
      });
      setSelectedUnit(null);
      await loadStockData();
      notify('success', `Unit ${selectedUnit.frame_number} updated.`);
    } catch (err) {
      notify('error', err.response?.data?.error || (language === 'mr' ? 'सायकल नग अद्ययावत करता आला नाही' : 'Failed to update unit'));
    }
  }

  async function handleReplacePart(e) {
    e.preventDefault();
    if (!selectedUnit) return;
    try {
      const { data } = await apiClient.post(`/stock/units/${selectedUnit.id}/replace-part`, replaceForm);
      setSelectedUnit((prev) => (prev ? { ...prev, ...data.unit } : prev));
      setUnitEdit((prev) => ({
        ...prev,
        battery_no: data.unit.battery_serial || data.unit.battery_no || '',
        charger_no: data.unit.charger_serial || data.unit.charger_no || '',
        motor_no: data.unit.motor_serial || data.unit.motor_no || '',
      }));
      setReplaceModalOpen(false);
      setReplaceForm({
        part_type: 'CHARGER',
        new_serial: '',
        replacement_date: new Date().toISOString().slice(0, 10),
        reason: '',
      });
      await Promise.all([loadReplacements(selectedUnit.id), loadStockData()]);
      notify('success', `${replaceForm.part_type} replaced for ${selectedUnit.frame_number}.`);
    } catch (err) {
      notify('error', err.response?.data?.error || (language === 'mr' ? 'भाग बदलता आला नाही' : 'Failed to replace part'));
    }
  }

  async function handleAddOpeningStock(e) {
    e.preventDefault();
    try {
      const { entry_mode: entryMode, frame_numbers_text: frameText, ...formValues } = openingForm;
      const payload = entryMode === 'auto'
        ? {
            ...formValues,
            frame_number: '',
            quantity: Number(openingForm.quantity),
            frame_prefix: openingForm.frame_prefix,
          }
        : {
            ...formValues,
            quantity: 1,
            frame_numbers: frameText.split(/[\r\n,;]+/).map((frame) => frame.trim()).filter(Boolean),
          };
      const { data } = await apiClient.post('/stock/opening', payload);
      setOpeningModalOpen(false);
      setOpeningForm((prev) => ({
        ...prev,
        frame_number: '',
        frame_numbers_text: '',
        quantity: '1',
        battery_no: '',
        charger_no: '',
        motor_no: '',
      }));
      await loadStockData();
      emitDataUpdated('stock');
      const duplicates = data.skipped_duplicates || [];
      notify(
        'success',
        `Added ${data.inserted_count} opening stock unit(s).${duplicates.length ? ` Skipped duplicates: ${duplicates.join(', ')}` : ''}`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || (language === 'mr' ? 'प्रारंभिक साठा जोडता आला नाही' : 'Failed to add opening stock'));
    }
  }

  async function handleAdjustStock(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/stock/adjust', adjustForm);
      setAdjustModalOpen(false);
      setAdjustForm((prev) => ({ ...prev, reason: '' }));
      await loadStockData();
      emitDataUpdated('stock');
      notify(
        'success',
        `Stock adjustment recorded (${data.adjustment.approval_status}).`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || (language === 'mr' ? 'साठा समायोजित करता आला नाही' : 'Failed to adjust stock'));
    }
  }

  async function handleReconcile(e) {
    e.preventDefault();
    const frames = scanText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const { data } = await apiClient.post('/stock/reconcile', { frame_numbers: frames });
      setReconcileResult(data);
    } catch (err) {
      notify('error', err.response?.data?.error || 'Reconciliation failed');
    }
  }

  function csvCell(value) {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function downloadBulkTemplate(isEcycle) {
    const headers = isEcycle
      ? [
          'Cycle_Model_or_SKU',
          'Frame_Number',
          'Quantity',
          'Buy_Price_Total',
          'Customer_Selling_Price',
          'E_Cycle_Battery_No',
          'E_Cycle_Motor_No',
          'E_Cycle_Charger_No',
        ]
      : [
          'Cycle_Model_or_SKU',
          'Frame_Number',
          'Quantity',
          'Buy_Price_Total',
          'Customer_Selling_Price',
        ];

    const sourcePool = masterVariants.length > 0 ? masterVariants : variantSummary;
    const preferredPool = isEcycle
      ? [...sourcePool.filter((v) => v.is_electric || v.is_e_cycle), ...sourcePool.filter((v) => !v.is_electric && !v.is_e_cycle)]
      : sourcePool;

    if (preferredPool.length === 0) {
      notify(
        'error',
        'No cycle models/SKUs found in Masters yet. Load presets in Masters first, or enable "Auto-create missing Model/SKU" before importing.'
      );
    }

    const firstVariant = preferredPool[0];
    const secondVariant = preferredPool[1] || firstVariant;
    const firstSku = firstVariant?.sku_code || firstVariant?.sku || firstVariant?.model_name || 'DEMO-CYCLE-26T';
    const secondSku = secondVariant?.sku_code || secondVariant?.sku || secondVariant?.model_name || firstSku;
    const buy1 = String(Number(firstVariant?.default_purchase_price) || 12000);
    const sell1 = String(Number(firstVariant?.default_selling_price) || 16500);
    const buy2 = String(Number(secondVariant?.default_purchase_price) || 12500);
    const sell2 = String(Number(secondVariant?.default_selling_price) || 17000);
    const prefix = String(firstSku).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12) || 'CYCLE';
    const batchTag = String(Date.now()).slice(-4);
    const rows = [
      [firstSku, `${prefix}-FR-${batchTag}1`, '1', buy1, sell1, ...(isEcycle ? [`BAT-${batchTag}1`, `MOT-${batchTag}1`, `CHG-${batchTag}1`] : [])],
      [secondSku, `${prefix}-FR-${batchTag}2`, '1', buy2, sell2, ...(isEcycle ? [`BAT-${batchTag}2`, `MOT-${batchTag}2`, `CHG-${batchTag}2`] : [])],
      [firstSku, '', '10', buy1, sell1, ...(isEcycle ? ['', '', ''] : [])],
    ];
    const csv = [headers.join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\r\n');
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isEcycle ? 'e_cycle_stock_template.csv' : 'standard_cycle_stock_template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleBulkFile(file) {
    if (!file) return;
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!['csv', 'xlsx', 'xls'].includes(extension)) {
      setBulkFileName('');
      setBulkRows([]);
      setBulkHeaders([]);
      setBulkSummary(null);
      setBulkFileError('Unsupported file. Choose a .csv, .xlsx, or .xls stock file.');
      return;
    }

    setBulkFileError('');
    setBulkSummary(null);
    setBulkRows([]);
    setBulkHeaders([]);
    setBulkFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
      if (!workbook.SheetNames?.length) {
        throw new Error('The workbook contains no sheets.');
      }
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const matrix = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        raw: true,
        defval: '',
        blankrows: false,
      });
      if (!Array.isArray(matrix) || matrix.length < 2) {
        throw new Error('No data rows found. Add at least one stock row below the column headings.');
      }

      const rawHeaders = matrix[0].map((header) =>
        String(header ?? '').replace(/^\ufeff/, '').trim()
      );
      let lastHeaderIndex = rawHeaders.length - 1;
      while (lastHeaderIndex >= 0 && !rawHeaders[lastHeaderIndex]) lastHeaderIndex -= 1;
      const headers = rawHeaders.slice(0, lastHeaderIndex + 1);
      if (headers.length === 0 || headers.some((header) => !header)) {
        throw new Error('The first row must contain a label for every non-empty column.');
      }

      const parsed = matrix.slice(1).map((cells) => {
        const row = {};
        headers.forEach((header, index) => {
          row[header] = String(cells[index] ?? '').trim();
        });

        // Keep the original spreadsheet labels while adding compatibility keys
        // for the existing stock import API.
        if (Object.hasOwn(row, 'Cycle_Model_or_SKU')) {
          row.sku = row.Cycle_Model_or_SKU;
        }
        if (Object.hasOwn(row, 'Frame_Number')) row.frame_number = row.Frame_Number;
        if (Object.hasOwn(row, 'Quantity')) row.quantity = row.Quantity;
        if (Object.hasOwn(row, 'Buy_Price_Total')) row.purchase_price = row.Buy_Price_Total;
        if (Object.hasOwn(row, 'Customer_Selling_Price')) row.selling_price = row.Customer_Selling_Price;
        if (Object.hasOwn(row, 'E_Cycle_Battery_No')) row.battery_no = row.E_Cycle_Battery_No;
        if (Object.hasOwn(row, 'E_Cycle_Motor_No')) row.motor_no = row.E_Cycle_Motor_No;
        if (Object.hasOwn(row, 'E_Cycle_Charger_No')) row.charger_no = row.E_Cycle_Charger_No;
        return row;
      }).filter((row) => Object.values(row).some((value) => String(value).trim()));

      if (parsed.length === 0) {
        throw new Error('No stock rows found below the column headings.');
      }
      setBulkHeaders(headers);
      setBulkRows(parsed);
    } catch (err) {
      setBulkRows([]);
      setBulkFileError(err?.message || 'Could not read this stock file. Check that the file is a valid CSV or Excel workbook.');
    }
  }

  function handleBulkFileUpload(e) {
    handleBulkFile(e.target.files?.[0]);
    e.target.value = '';
  }

  async function handleBulkImport() {
    if (bulkRows.length === 0) {
      setBulkFileError('Select a valid file and wait for the preview before importing.');
      return;
    }
    setBulkImporting(true);
    setBulkFileError('');
    try {
      const { data } = await apiClient.post('/stock/import-bulk', {
        rows: bulkRows,
        auto_create_missing: autoCreateMissing,
      });
      setBulkSummary(data);
      await loadStockData();
      emitDataUpdated('stock');
      notify('success', `Imported ${data.inserted_count} opening stock unit(s).`);
    } catch (err) {
      const message = err.response?.data?.error || 'Bulk import failed';
      setBulkFileError(message);
      notify('error', message);
    } finally {
      setBulkImporting(false);
    }
  }

  const filteredVariants = variantSummary.filter((v) => {
    if (ageingFilter === '0-30') return v.age_0_30 > 0;
    if (ageingFilter === '31-60') return v.age_31_60 > 0;
    if (ageingFilter === '61-90') return v.age_61_90 > 0;
    if (ageingFilter === '90+') return v.age_90_plus > 0;
    return true;
  });

  const damagedReturnedUnits = units.filter(
    (u) => u.status === 'DAMAGED' || u.status === 'RETURNED'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {t.title} <span className="text-sm font-medium text-[#0F3D91]">({t.pcsOnly})</span>
          </h2>
          <p className="text-sm text-slate-500">
            {t.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setBulkStockOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3D91] bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            {t.bulkAdd}
          </button>
          <button
            type="button"
            onClick={() => setAdjustModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
            {t.adjustStock}
          </button>
          <button
            type="button"
            onClick={() => setOpeningModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t.openingStock}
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

      {/* 5 Horizontal Tabs */}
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
            {t[tab.id]}
          </button>
        ))}
      </div>

      {/* TAB 1: Available Stock */}
      {activeTab === 'available' && (
        <div className="space-y-4">
          <div className={`grid grid-cols-1 gap-4 ${canViewCost ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{t.totalAvailable}</p>
              <p className="text-2xl font-bold text-[#0F3D91] mt-1">{kpis.total_available_pcs} PCS</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{t.lowStock}</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">{kpis.low_stock_variants}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{t.ageing}</p>
              <p className="text-2xl font-bold text-slate-900 mt-1">{kpis.ageing_60_plus} PCS</p>
            </div>
            {canViewCost && (
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <p className="text-xs font-medium text-slate-500 uppercase">{t.valuation}</p>
                <p className="text-2xl font-bold text-emerald-700 mt-1">
                  ₹{Number(kpis.total_valuation || 0).toLocaleString('en-IN')}
                </p>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <div className="flex gap-1.5">
              {['ALL', '0-30', '31-60', '61-90', '90+'].map((age) => (
                <button
                  key={age}
                  type="button"
                  onClick={() => setAgeingFilter(age)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                    ageingFilter === age
                      ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  {age === 'ALL' ? t.allAgeing : `${age}${language === 'mr' ? ' दिवस' : 'd'}`}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{t.modelVariant}</th>
                  <th className="px-4 py-3">{t.sku}</th>
                  <th className="px-4 py-3">{t.availableQty}</th>
                  <th className="px-4 py-3">{t.ageingColumns}</th>
                  {canViewCost && <th className="px-4 py-3">{t.valuation}</th>}
                  <th className="px-4 py-3 text-right">Labels</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVariants.map((v) => (
                  <tr key={v.variant_id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {v.model_name} — {v.size} / {v.color}
                      </p>
                      <p className="text-xs text-slate-500">
                        {v.brand_name} &bull; {v.category_name}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{v.sku_code}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          v.low_stock
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {v.available_count} PCS
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {v.age_0_30} / {v.age_31_60} / {v.age_61_90} / {v.age_90_plus}
                    </td>
                    {canViewCost && (
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        ₹{Number(v.variant_valuation || 0).toLocaleString('en-IN')}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={!Number(v.available_count)}
                          onClick={async () => {
                            try {
                              const { data } = await apiClient.get('/stock/units', {
                                params: { variant_id: v.variant_id, status: 'AVAILABLE' },
                              });
                              const available = (data.units || []).filter((unit) => unit.status === 'AVAILABLE');
                              if (available.length === 0) {
                                notify('error', 'No available cycle units to print.');
                                return;
                              }
                              setLabelPrintMode('qr');
                              setBulkQrUnits(available);
                            } catch (err) {
                              notify('error', err.response?.data?.error || 'Failed to load QR labels for this variant.');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#0F3D91] hover:border-blue-300 disabled:opacity-50 cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          QR ({v.available_count})
                        </button>
                        <button
                          type="button"
                          disabled={!Number(v.available_count)}
                          onClick={async () => {
                            try {
                              const { data } = await apiClient.get('/stock/units', {
                                params: { variant_id: v.variant_id, status: 'AVAILABLE' },
                              });
                              const available = (data.units || []).filter((unit) => unit.status === 'AVAILABLE');
                              if (available.length === 0) {
                                notify('error', 'No available cycle units to print.');
                                return;
                              }
                              setLabelPrintMode('barcode');
                              setBulkQrUnits(available);
                            } catch (err) {
                              notify('error', err.response?.data?.error || 'Failed to load barcode labels for this variant.');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#0F3D91] hover:border-blue-300 disabled:opacity-50 cursor-pointer"
                        >
                          <Barcode className="w-3.5 h-3.5" />
                          Barcode ({v.available_count})
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Frame & E-Cycle Tracker */}
      {activeTab === 'tracker' && (
        <div className="space-y-4">
          <form onSubmit={handleSearchUnits} className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
                placeholder={t.frameSearch}
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">{t.allStatuses}</option>
              <option value="AVAILABLE">AVAILABLE</option>
              <option value="SOLD">SOLD</option>
              <option value="DAMAGED">DAMAGED</option>
              <option value="RETURNED">RETURNED</option>
            </select>
            <button
              type="submit"
              className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {t.filter}
            </button>
            {selectedUnitIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const picked = units.filter((u) => selectedUnitIds.includes(u.id));
                  setLabelPrintMode('qr');
                  setBulkQrUnits(picked);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                {language === 'mr' ? `QR / बारकोड प्रिंट (${selectedUnitIds.length})` : `Print QR / Barcode (${selectedUnitIds.length})`}
              </button>
            )}
          </form>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label={t.selectAllUnits}
                      checked={
                        units.some((u) => u.status === 'AVAILABLE') &&
                        units
                          .filter((u) => u.status === 'AVAILABLE')
                          .every((u) => selectedUnitIds.includes(u.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedUnitIds(
                            units.filter((u) => u.status === 'AVAILABLE').map((u) => u.id)
                          );
                        } else {
                          setSelectedUnitIds([]);
                        }
                      }}
                    />
                  </th>
                  <th className="px-4 py-3">{t.frameSerials}</th>
                  <th className="px-4 py-3">{t.cycleVariant}</th>
                  <th className="px-4 py-3">{t.age}</th>
                  {canViewCost && <th className="px-4 py-3">{t.landingCost}</th>}
                  <th className="px-4 py-3">{t.sellingPrice}</th>
                  <th className="px-4 py-3">{t.status}</th>
                  <th className="px-4 py-3 text-right">{t.label}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {units.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => openUnitDrawer(u)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td
                      className="px-3 py-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {u.status === 'AVAILABLE' && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${u.frame_number}`}
                          checked={selectedUnitIds.includes(u.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedUnitIds((prev) => [...prev, u.id]);
                            } else {
                              setSelectedUnitIds((prev) => prev.filter((id) => id !== u.id));
                            }
                          }}
                        />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-mono font-bold text-[#0F3D91]">
                        {u.frame_number}
                        {u.is_electric && <Zap className="w-3.5 h-3.5 text-amber-500" />}
                      </div>
                      {(u.battery_serial || u.battery_no || u.charger_serial || u.charger_no || u.motor_serial || u.motor_no) && (
                        <p className="text-[11px] text-slate-500">
                          Bat: {u.battery_serial || u.battery_no || '—'} &bull; Chg:{' '}
                          {u.charger_serial || u.charger_no || '—'} &bull; Mot:{' '}
                          {u.motor_serial || u.motor_no || '—'}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {u.model_name} ({u.size} / {u.color})
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{u.age_days}d</td>
                    {canViewCost && (
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        ₹{Number(u.landing_cost || 0).toLocaleString('en-IN')}
                      </td>
                    )}
                    <td className="px-4 py-3 text-slate-800">
                      ₹{Number(u.selling_price || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          u.status === 'AVAILABLE'
                            ? 'bg-emerald-50 text-emerald-700'
                            : u.status === 'SOLD'
                            ? 'bg-blue-50 text-blue-700'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {u.status === 'AVAILABLE' && (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLabelPrintMode('qr');
                              setBulkQrUnits([u]);
                            }}
                            title="Print QR Sticker"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#0F3D91] hover:border-blue-300 cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            QR
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLabelPrintMode('barcode');
                              setBulkQrUnits([u]);
                            }}
                            title={t.printBarcode}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:text-[#0F3D91] hover:border-blue-300 cursor-pointer"
                          >
                            <Barcode className="w-3.5 h-3.5" />
                            Barcode
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Damaged / Returned */}
      {activeTab === 'damaged' && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-slate-900">
              {t.damagedReturnedTitle} ({damagedReturnedUnits.length})
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t.frameNumber}</th>
                  <th className="px-4 py-2.5">{t.modelVariant}</th>
                  <th className="px-4 py-2.5">{t.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {damagedReturnedUnits.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-xs text-slate-500">
                      {t.noDamaged}
                    </td>
                  </tr>
                ) : (
                  damagedReturnedUnits.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">{u.frame_number}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {u.model_name} ({u.size} / {u.color})
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                          {u.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 text-sm font-bold text-slate-900">
              {t.adjustmentHistory}
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t.frameNumber}</th>
                  <th className="px-4 py-2.5">{t.typeStatusChange}</th>
                  <th className="px-4 py-2.5">{t.reason}</th>
                  <th className="px-4 py-2.5">{t.approval}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adjustments.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{a.frame_number}</td>
                    <td className="px-4 py-3 text-xs">
                      {a.adjustment_type}: {a.previous_status} → <strong>{a.new_status}</strong>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{a.reason}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                        {a.approval_status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Physical Reconciliation */}
      {activeTab === 'reconcile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleReconcile} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">{t.scanFrames}</h3>
            <p className="text-xs text-slate-500">
              {t.reconciliationInstruction}
            </p>
            <textarea
              rows={8}
              value={scanText}
              onChange={(e) => setScanText(e.target.value)}
              placeholder={"FRAME-MRK-001\nFRAME-MRK-002\nEXTRA-999"}
              className="w-full rounded-lg border border-slate-300 p-3 text-xs font-mono uppercase"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#0F3D91] px-5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {t.runReconciliation}
            </button>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">{t.reconciliationReport}</h3>
            {!reconcileResult ? (
              <p className="text-xs text-slate-500">{t.reconciliationHint}</p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg bg-emerald-50 p-3 text-emerald-800">
                    <p className="font-bold text-lg">{reconcileResult.matched.length}</p>
                    <p>{t.matched}</p>
                  </div>
                  <div className="rounded-lg bg-red-50 p-3 text-red-800">
                    <p className="font-bold text-lg">{reconcileResult.missing_in_shop.length}</p>
                    <p>{t.missing}</p>
                  </div>
                  <div className="rounded-lg bg-amber-50 p-3 text-amber-800">
                    <p className="font-bold text-lg">{reconcileResult.unrecorded.length}</p>
                    <p>{t.unrecorded}</p>
                  </div>
                </div>
                {reconcileResult.missing_in_shop.length > 0 && (
                  <div>
                    <p className="font-bold text-red-700 mb-1">{t.missingInShop}</p>
                    <p className="font-mono text-slate-700">
                      {reconcileResult.missing_in_shop.map((m) => m.frame_number).join(', ')}
                    </p>
                  </div>
                )}
                {reconcileResult.unrecorded.length > 0 && (
                  <div>
                    <p className="font-bold text-amber-700 mb-1">{t.unrecordedFrames}</p>
                    <p className="font-mono text-slate-700">
                      {reconcileResult.unrecorded.map((u) => `${u.frame_number} (${u.system_status})`).join(', ')}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: Bulk Import */}
      {activeTab === 'bulk' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">{t.bulkImport}</h3>
              <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600">
                Add many cycle units at once. Each imported row creates cycle stock units.
                Use a blank Frame Number with Quantity 10 to let the system create 10 serial numbers.
              </p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.42fr)]">
            <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">1. Download a template</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => downloadBulkTemplate(false)}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 hover:border-[#0F3D91] hover:bg-blue-50 hover:text-[#0F3D91] cursor-pointer"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    Download Standard Cycle Excel/CSV (5 Columns)
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBulkTemplate(true)}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-800 hover:border-[#0F3D91] hover:bg-blue-50 hover:text-[#0F3D91] cursor-pointer"
                  >
                    <Zap className="w-4 h-4 shrink-0 text-amber-600" />
                    Download E-Cycle Excel/CSV (8 Columns)
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                  Before upload / अपलोडपूर्वी
                </p>
                <ol className="mt-1.5 grid gap-1 text-[11px] leading-4 text-slate-700 sm:grid-cols-3 sm:gap-3">
                  <li><span className="font-bold text-[#0F3D91]">1.</span> Download a template / नमुना डाउनलोड करा</li>
                  <li><span className="font-bold text-[#0F3D91]">2.</span> Fill one row per cycle / सायकलनुसार एक ओळ भरा</li>
                  <li><span className="font-bold text-[#0F3D91]">3.</span> Upload and preview / अपलोड करून तपासा</li>
                </ol>
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCreateMissing}
                  onChange={(e) => setAutoCreateMissing(e.target.checked)}
                />
                <span>Auto-create missing Model/SKU in Masters if not found</span>
              </label>

              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">2. Upload and preview</p>
                <label
                  onDragEnter={(e) => { e.preventDefault(); setBulkDragActive(true); }}
                  onDragOver={(e) => { e.preventDefault(); setBulkDragActive(true); }}
                  onDragLeave={(e) => { e.preventDefault(); setBulkDragActive(false); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setBulkDragActive(false);
                    handleBulkFile(e.dataTransfer.files?.[0]);
                  }}
                  className={`mt-3 flex min-h-28 items-center justify-center rounded-xl border-2 border-dashed px-5 py-6 text-center cursor-pointer transition ${
                    bulkDragActive
                      ? 'border-[#0F3D91] bg-blue-50'
                      : 'border-slate-300 bg-slate-50/60 hover:border-[#0F3D91] hover:bg-blue-50/40'
                  }`}
                >
                  <input type="file" accept=".csv,.xlsx,.xls" onChange={handleBulkFileUpload} className="hidden" />
                  <div className="flex flex-col items-center">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white border border-slate-200 text-[#0F3D91] shadow-sm">
                      {bulkFileName ? <FileSpreadsheet className="w-5 h-5" /> : <Upload className="w-5 h-5" />}
                    </span>
                    {bulkFileName ? (
                      <>
                        <span className="mt-2 text-xs font-bold text-slate-800">{bulkFileName}</span>
                        <span className="mt-1 text-[11px] text-slate-500">
                          {bulkRows.length > 0 ? `${bulkRows.length} row(s) ready to preview` : 'Choose a different file'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="mt-2 text-xs font-bold text-slate-800">Drop CSV or Excel file here</span>
                        <span className="mt-1 text-[11px] text-slate-500">or click to browse · .csv, .xlsx, .xls</span>
                      </>
                    )}
                  </div>
                </label>
              </div>

              {bulkFileError && (
                <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 w-4 h-4 shrink-0" />
                  <span>{bulkFileError}</span>
                </div>
              )}

              {bulkRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{bulkRows.length} {t.rowsReady}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleBulkImport}
                      disabled={bulkImporting}
                      className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#12377e] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                    >
                      {bulkImporting ? 'Importing…' : t.importOpening}
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="min-w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          {bulkHeaders.map((header) => (
                            <th
                              key={header}
                              className={`whitespace-nowrap border-b border-slate-200 px-3 py-2 font-bold ${
                                header === 'Buy_Price_Total'
                                  ? 'border-t-2 border-t-amber-500 bg-amber-50 text-amber-900'
                                  : header === 'Customer_Selling_Price'
                                    ? 'border-t-2 border-t-emerald-600 bg-emerald-50 text-emerald-900'
                                    : 'text-slate-600'
                              }`}
                            >
                              {header}
                              {header === 'Buy_Price_Total' && (
                                <span className="mt-0.5 block text-[9px] font-semibold uppercase text-amber-700">Buy cost / खरेदी</span>
                              )}
                              {header === 'Customer_Selling_Price' && (
                                <span className="mt-0.5 block text-[9px] font-semibold uppercase text-emerald-700">Selling / विक्री</span>
                              )}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="bg-white text-slate-700">
                        {bulkRows.slice(0, 5).map((row, rowIndex) => (
                          <tr key={rowIndex} className="border-b border-slate-100 last:border-b-0">
                            {bulkHeaders.map((header) => (
                              <td
                                key={header}
                                className={`max-w-52 whitespace-nowrap px-3 py-2 ${
                                  header === 'Buy_Price_Total'
                                    ? 'bg-amber-50/70 font-semibold text-amber-950'
                                    : header === 'Customer_Selling_Price'
                                      ? 'bg-emerald-50/70 font-semibold text-emerald-950'
                                      : ''
                                }`}
                              >
                                {row[header] || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {bulkRows.length > 5 && (
                    <p className="text-[11px] text-slate-500">Showing the first 5 of {bulkRows.length} rows.</p>
                  )}
                </div>
              )}

              {bulkSummary && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <p className="font-bold text-slate-900">
                    <span className="text-emerald-700">Inserted:</span> {bulkSummary.inserted_count}
                  </p>
                  <p className="mt-1 font-semibold text-amber-800">
                    Skipped duplicates: {bulkSummary.skipped_duplicates?.length || 0}
                  </p>
                  <p className={`mt-1 font-semibold ${
                    (bulkSummary.errors?.length || 0) > 0 ? 'text-red-700' : 'text-slate-700'
                  }`}>
                    Import errors: {bulkSummary.errors?.length || 0}
                  </p>
                  {bulkSummary.skipped_duplicates?.length > 0 && (
                    <p className="mt-1 text-amber-800">{bulkSummary.skipped_duplicates.join(', ')}</p>
                  )}
                  {bulkSummary.errors?.length > 0 && (
                    <div className="mt-2 rounded border border-red-200 bg-red-50 px-2.5 py-2 text-red-700">
                      <p className="font-bold">Import errors</p>
                      <p className="mt-1">{bulkSummary.errors.join('; ')}</p>
                    </div>
                  )}
                </div>
              )}
            </section>

            <aside className="rounded-xl border border-slate-200 bg-slate-50 p-5">
              <div className="flex items-center gap-2">
                <Table2 className="w-4 h-4 text-[#0F3D91]" />
                <h4 className="text-xs font-bold text-slate-900">Column guide / कॉलम मार्गदर्शक</h4>
              </div>
              <dl className="mt-3 space-y-3">
                {[
                  ['Cycle_Model_or_SKU', 'Cycle model or shop SKU', 'सायकल मॉडेल किंवा दुकान SKU'],
                  ['Frame_Number', 'Frame number for one cycle; leave blank for Quantity to create auto serials', 'एक सायकलचा फ्रेम क्रमांक; Quantity असल्यास ऑटो सीरियलसाठी रिकामा ठेवा'],
                  ['Quantity', 'Number of cycles to create', 'तयार करायच्या सायकलची संख्या'],
                  ['Buy_Price_Total', 'Total amount paid for the cycle', 'प्रत्येक सायकलसाठी दिलेली एकूण खरेदी रक्कम'],
                  ['Customer_Selling_Price', 'Price charged to the customer', 'ग्राहकाला आकारायची विक्री किंमत'],
                  ['E_Cycle_Battery_No', 'E-cycle battery serial', 'ई-सायकल बॅटरी क्रमांक'],
                  ['E_Cycle_Motor_No', 'E-cycle motor serial', 'ई-सायकल मोटर क्रमांक'],
                  ['E_Cycle_Charger_No', 'E-cycle charger serial', 'ई-सायकल चार्जर क्रमांक'],
                ].map(([field, english, marathi]) => (
                  <div
                    key={field}
                    className={
                      field === 'Buy_Price_Total'
                        ? 'rounded-lg border-l-4 border-amber-500 bg-amber-50 px-2.5 py-2'
                        : field === 'Customer_Selling_Price'
                          ? 'rounded-lg border-l-4 border-emerald-600 bg-emerald-50 px-2.5 py-2'
                          : ''
                    }
                  >
                    <dt className={`font-mono text-[11px] font-bold ${
                      field === 'Buy_Price_Total'
                        ? 'text-amber-900'
                        : field === 'Customer_Selling_Price'
                          ? 'text-emerald-900'
                          : 'text-[#0F3D91]'
                    }`}>
                      {field}
                      {field === 'Buy_Price_Total' && <span className="sr-only"> — shop buy cost</span>}
                      {field === 'Customer_Selling_Price' && <span className="sr-only"> — customer selling price</span>}
                    </dt>
                    <dd className="mt-0.5 text-[11px] leading-4 text-slate-700">{english}</dd>
                    <dd className="mt-0.5 text-[11px] leading-4 text-slate-500">{marathi}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] leading-4 text-amber-900">
                <span className="font-bold text-amber-900">Buy_Price_Total:</span> total amount paid to buy the cycle.
                <span className="mt-1 block font-bold text-emerald-800">Customer_Selling_Price:</span>
                <span className="block text-emerald-900">Price charged to the customer.</span>
                <span className="mt-1 block">Buy_Price_Total म्हणजे सायकल खरेदीसाठी दिलेली रक्कम. Customer_Selling_Price म्हणजे ग्राहकाकडून आकारायची विक्री किंमत.</span>
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* Unit Landing Cost & Serials Slide-over Drawer */}
      {selectedUnit && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-mono font-bold text-slate-900">{selectedUnit.frame_number}</h3>
                <p className="text-xs text-slate-500">
                  {selectedUnit.model_name} ({selectedUnit.size} / {selectedUnit.color})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUnit(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {canViewCost && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-1">
                <p className="font-bold text-slate-700 uppercase mb-1">{t.landingCostBreakdown}</p>
                <p>{t.purchasePrice}: ₹{selectedUnit.purchase_price}</p>
                <p>{t.gstAmount}: ₹{selectedUnit.gst_amount}</p>
                <p>{t.transportCost}: ₹{selectedUnit.transport_cost}</p>
                <p>{t.fittingCost}: ₹{selectedUnit.fitting_cost}</p>
                <p>{t.lockBellCost}: ₹{selectedUnit.lock_bell_cost}</p>
                <p className="text-sm font-bold text-[#0F3D91] pt-1 border-t border-slate-200">
                  {t.totalLandingCost}: ₹{Number(selectedUnit.landing_cost).toLocaleString('en-IN')}
                </p>
              </div>
            )}

            <form onSubmit={handleUpdateUnit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t.sellingPriceLabel}</label>
                  <input
                    type="number"
                    placeholder="0.00"
                    value={unitEdit.selling_price}
                    onChange={(e) => setUnitEdit({ ...unitEdit, selling_price: sanitizeNumericInput(e.target.value) })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{t.hsnCode}</label>
                  <input
                    type="text"
                    value={unitEdit.hsn_code}
                    onChange={(e) => setUnitEdit({ ...unitEdit, hsn_code: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">{t.batterySerial}</label>
                  <button
                    type="button"
                    onClick={() => setReplaceModalOpen(true)}
                    className="text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                  >
                    {t.replaceBattery}
                  </button>
                </div>
                <input
                  type="text"
                  value={unitEdit.battery_no}
                  onChange={(e) => setUnitEdit({ ...unitEdit, battery_no: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.chargerSerial}</label>
                <input
                  type="text"
                  value={unitEdit.charger_no}
                  onChange={(e) => setUnitEdit({ ...unitEdit, charger_no: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.motorSerial}</label>
                <input
                  type="text"
                  value={unitEdit.motor_no}
                  onChange={(e) => setUnitEdit({ ...unitEdit, motor_no: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {t.updateUnit}
              </button>
            </form>

            {replacements.length > 0 && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <p className="text-xs font-bold uppercase text-slate-600">
                  {t.replacementHistory} ({replacements.length})
                </p>
                <div className="space-y-1.5">
                  {replacements.map((rep) => (
                    <div key={rep.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                      <div className="flex items-center justify-between font-semibold">
                        <span className="text-[#0F3D91]">{rep.part_type}</span>
                        <span className="text-slate-500">
                          {new Date(rep.replacement_date).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-slate-700 mt-0.5">
                        {rep.old_serial || '—'} &rarr; <strong>{rep.new_serial}</strong>
                      </p>
                      {rep.reason && <p className="text-[11px] text-slate-500">{rep.reason}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Replace E-Cycle Part Modal */}
      {replaceModalOpen && selectedUnit && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleReplacePart}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-3.5 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              {t.replacePart} — {selectedUnit.frame_number}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.partType} *</label>
              <select
                value={replaceForm.part_type}
                onChange={(e) => setReplaceForm({ ...replaceForm, part_type: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="CHARGER">{t.charger}</option>
                <option value="BATTERY">{t.battery}</option>
                <option value="MOTOR">{t.motor}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.newSerial} *</label>
              <input
                type="text"
                required
                value={replaceForm.new_serial}
                onChange={(e) => setReplaceForm({ ...replaceForm, new_serial: e.target.value.toUpperCase() })}
                placeholder="e.g. CHG-NEW-9001"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.replacementDate}</label>
              <input
                type="date"
                value={replaceForm.replacement_date}
                onChange={(e) => setReplaceForm({ ...replaceForm, replacement_date: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.reasonRequired}</label>
              <input
                type="text"
                value={replaceForm.reason}
                onChange={(e) => setReplaceForm({ ...replaceForm, reason: e.target.value })}
                placeholder="e.g. Warranty replacement due to fault"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReplaceModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {language === 'mr' ? 'रद्द करा' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {t.saveReplacement}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* + Opening Stock Modal */}
      {openingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleAddOpeningStock}
            className="bg-white rounded-xl max-w-lg w-full p-6 space-y-3.5 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">{t.openingUnit}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.cycleVariant} *</label>
              <select
                required
                value={openingForm.variant_id}
                onChange={(e) => setOpeningForm({ ...openingForm, variant_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {variantSummary.map((v) => (
                  <option key={v.variant_id} value={v.variant_id}>
                    {v.model_name} ({v.size} / {v.color})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOpeningForm((prev) => ({ ...prev, entry_mode: 'manual' }))}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${openingForm.entry_mode === 'manual' ? 'bg-[#0F3D91] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}
              >
                Enter Frame Numbers
              </button>
              <button
                type="button"
                onClick={() => setOpeningForm((prev) => ({ ...prev, entry_mode: 'auto' }))}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${openingForm.entry_mode === 'auto' ? 'bg-[#0F3D91] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}
              >
                Auto-Generate by Quantity
              </button>
            </div>
            {openingForm.entry_mode === 'manual' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Frame Numbers (one per line) *</label>
                <textarea
                  rows={3}
                  required
                  value={openingForm.frame_numbers_text}
                  onChange={(e) => setOpeningForm({ ...openingForm, frame_numbers_text: e.target.value.toUpperCase() })}
                  placeholder={'OPEN-MRK-101\nOPEN-MRK-102'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantity *</label>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    required
                    value={openingForm.quantity}
                    onChange={(e) => setOpeningForm({ ...openingForm, quantity: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Frame Prefix *</label>
                  <input
                    type="text"
                    required
                    value={openingForm.frame_prefix}
                    onChange={(e) => setOpeningForm({ ...openingForm, frame_prefix: e.target.value.toUpperCase() })}
                    placeholder="HERO-26T-"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    {openingForm.frame_prefix.replace(/-+$/g, '') || 'PREFIX'}-001 ... {openingForm.frame_prefix.replace(/-+$/g, '') || 'PREFIX'}-{String(Number(openingForm.quantity) || 0).padStart(3, '0')}
                  </p>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.hsnCode}</label>
                <input
                  type="text"
                  value={openingForm.hsn_code}
                  onChange={(e) => setOpeningForm({ ...openingForm, hsn_code: e.target.value })}
                  placeholder="87120010"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">{t.purchasePriceLabel}</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={openingForm.purchase_price}
                  onChange={(e) => setOpeningForm({ ...openingForm, purchase_price: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">{t.gstAmountLabel}</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={openingForm.gst_amount}
                  onChange={(e) => setOpeningForm({ ...openingForm, gst_amount: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">{t.sellingPriceLabel}</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={openingForm.selling_price}
                  onChange={(e) => setOpeningForm({ ...openingForm, selling_price: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">{t.batterySerialE}</label>
                <input
                  type="text"
                  value={openingForm.battery_no}
                  onChange={(e) => setOpeningForm({ ...openingForm, battery_no: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">{t.chargerSerialE}</label>
                <input
                  type="text"
                  value={openingForm.charger_no}
                  onChange={(e) => setOpeningForm({ ...openingForm, charger_no: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">{t.motorSerialE}</label>
                <input
                  type="text"
                  value={openingForm.motor_no}
                  onChange={(e) => setOpeningForm({ ...openingForm, motor_no: e.target.value.toUpperCase() })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOpeningModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {language === 'mr' ? 'रद्द करा' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {t.saveOpening}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Adjust Stock Modal */}
      {adjustModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleAdjustStock}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-3.5 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">{t.adjustStatus}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.cycleUnit} *</label>
              <select
                required
                value={adjustForm.cycle_unit_id}
                onChange={(e) => setAdjustForm({ ...adjustForm, cycle_unit_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {units
                  .filter((u) => u.status !== 'SOLD')
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.frame_number} — {u.model_name} ({u.status})
                    </option>
                  ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.adjustmentType}</label>
                <select
                  value={adjustForm.adjustment_type}
                  onChange={(e) =>
                    setAdjustForm({ ...adjustForm, adjustment_type: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                >
                  <option value="DAMAGED">{t.damaged}</option>
                  <option value="RETURNED">{t.returned}</option>
                  <option value="FOUND">{t.found}</option>
                  <option value="CORRECTION">{t.correction}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.newStatus}</label>
                <select
                  value={adjustForm.new_status}
                  onChange={(e) => setAdjustForm({ ...adjustForm, new_status: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                >
                  <option value="DAMAGED">{t.damaged}</option>
                  <option value="RETURNED">{t.returned}</option>
                  <option value="AVAILABLE">{language === 'mr' ? 'उपलब्ध' : 'AVAILABLE'}</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.reasonRequired} *</label>
              <textarea
                rows={2}
                required
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
                placeholder="e.g. Scratched frame in showroom display"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {language === 'mr' ? 'रद्द करा' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {t.saveAdjustment}
              </button>
            </div>
          </form>
        </div>
      )}
      <BulkStockModal
        isOpen={bulkStockOpen}
        onClose={() => setBulkStockOpen(false)}
        activeShop={{
          shop_name: activeShop?.shop_name || activeShop?.name || 'CyclePro Showroom',
          shop_code: activeShop?.shop_code || activeShop?.code || '',
        }}
        onSuccess={async (data, printAfterSave) => {
          setBulkStockOpen(false);
          emitDataUpdated('stock');
          await loadStockData();
          notify('success', `Added ${data.created_count} cycle unit(s) to stock.`);
          if (printAfterSave && Array.isArray(data.units) && data.units.length > 0) {
            setLabelPrintMode('qr');
            setBulkQrUnits(data.units);
          }
        }}
      />
      <BulkQrPrintModal
        units={bulkQrUnits}
        initialMode={labelPrintMode}
        activeShop={{
          shop_name: activeShop?.shop_name || activeShop?.name || 'CyclePro Showroom',
          shop_code: activeShop?.shop_code || activeShop?.code || '',
        }}
        onClose={() => setBulkQrUnits([])}
      />
    </div>
  );
}

export default function StockPage() {
  return (
    <AppShell>
      {({ activeShop }) => <StockContent activeShop={activeShop} />}
    </AppShell>
  );
}
