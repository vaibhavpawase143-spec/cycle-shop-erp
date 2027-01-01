import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import apiClient from '../api/client';
import { useNotifications } from '../context/NotificationContext';
import TrinityImportModal from './masters/TrinityImportModal';

export default function BulkImportWizardModal({ open, onClose, moduleName, title, onImported }) {
  const { pushToast } = useNotifications();
  const [step, setStep] = useState(1);
  const [importPreset, setImportPreset] = useState('STANDARD');
  const [meta, setMeta] = useState(null);
  const [file, setFile] = useState(null);
  const [skipSampleRows, setSkipSampleRows] = useState(true);
  const [allowNewMasters, setAllowNewMasters] = useState(false);
  const [duplicateStrategy, setDuplicateStrategy] = useState('SKIP');
  const [previewData, setPreviewData] = useState(null);
  const [editableRows, setEditableRows] = useState([]);
  const [commitResult, setCommitResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setImportPreset('STANDARD');
    setFile(null);
    setPreviewData(null);
    setEditableRows([]);
    setCommitResult(null);
    setError('');
    apiClient
      .get(`/bulk-import/${moduleName}/meta`)
      .then(({ data }) => setMeta(data))
      .catch(() => setMeta(null));
  }, [open, moduleName]);

  if (!open) return null;

  const handleDownloadTemplate = async (variant = '') => {
    setBusy(true);
    setError('');
    try {
      const qs = moduleName === 'STOCK' && variant === 'ecycle' ? '?variant=ecycle' : '';
      const res = await apiClient.get(`/bulk-import/${moduleName}/template${qs}`, { responseType: 'blob' });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const suffix = moduleName === 'STOCK' && variant === 'ecycle' ? '-ecycle' : '';
      a.download = `CyclePro-${moduleName.toLowerCase()}${suffix}-template.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ type: 'success', title: 'Template Downloaded', message: 'Fill Import_Data and upload in Step 2.' });
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to download template');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAndPreview = async (selectedFile) => {
    const f = selectedFile || file;
    if (!f) {
      setError('Please select a .xlsx or .csv file.');
      return;
    }
    setFile(f);
    setBusy(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('skip_sample_rows', String(skipSampleRows));
      fd.append('allow_new_masters', String(allowNewMasters));
      const { data } = await apiClient.post(`/bulk-import/${moduleName}/preview`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setPreviewData(data);
      setEditableRows(data.rows || []);
      setStep(3);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to validate uploaded spreadsheet');
    } finally {
      setBusy(false);
    }
  };

  const handleInlineCellEdit = (rowIdx, field, val) => {
    setEditableRows((prev) =>
      prev.map((r, idx) =>
        idx === rowIdx
          ? {
              ...r,
              normalized: { ...r.normalized, [field]: val },
              raw: { ...r.raw, [field]: val },
            }
          : r
      )
    );
  };

  const handleRevalidateEdited = async (rowsOverride = null) => {
    const targetRows = Array.isArray(rowsOverride) ? rowsOverride : editableRows;
    setBusy(true);
    setError('');
    try {
      const { data } = await apiClient.post(`/bulk-import/${moduleName}/preview`, {
        rows: targetRows.map((r) => r.normalized || r.raw),
        skip_sample_rows: false,
        allow_new_masters: allowNewMasters,
      });
      setPreviewData(data);
      setEditableRows(data.rows || []);
    } catch (err) {
      setError(err.response?.data?.error || 'Re-validation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFixFromModel = (rowIdx, mv) => {
    if (!mv) return;
    const nextRows = editableRows.map((r, idx) =>
      idx === rowIdx
        ? {
            ...r,
            normalized: {
              ...r.normalized,
              brand: mv.brand,
              category: mv.category,
              size: mv.size,
              color: mv.color || r.normalized?.color || 'Standard',
            },
            raw: {
              ...r.raw,
              brand: mv.brand,
              category: mv.category,
              size: mv.size,
              color: mv.color || r.raw?.color || 'Standard',
            },
          }
        : r
    );
    setEditableRows(nextRows);
    handleRevalidateEdited(nextRows);
  };

  const handleFixAllFromModel = () => {
    const nextRows = editableRows.map((r) => {
      const mv = r.matched_variant;
      const n = r.normalized || {};
      const hasMismatch =
        mv &&
        ((n.brand && mv.brand && n.brand.toLowerCase() !== mv.brand.toLowerCase()) ||
          (n.category && mv.category && n.category.toLowerCase() !== mv.category.toLowerCase()) ||
          (n.size && mv.size && n.size.toLowerCase() !== mv.size.toLowerCase()));
      if (!hasMismatch) return r;
      return {
        ...r,
        normalized: {
          ...n,
          brand: mv.brand,
          category: mv.category,
          size: mv.size,
          color: mv.color || n.color || 'Standard',
        },
        raw: {
          ...r.raw,
          brand: mv.brand,
          category: mv.category,
          size: mv.size,
          color: mv.color || r.raw?.color || 'Standard',
        },
      };
    });
    setEditableRows(nextRows);
    handleRevalidateEdited(nextRows);
  };

  const handleSwitchToBulk = (rowIdx) => {
    const nextRows = editableRows.map((r, idx) =>
      idx === rowIdx
        ? {
            ...r,
            normalized: {
              ...r.normalized,
              entry_type: 'BULK',
              frame_number: '',
              quantity: r.normalized?.quantity || r.raw?.quantity || 1,
            },
            raw: {
              ...r.raw,
              entry_type: 'BULK',
              frame_number: '',
              quantity: r.normalized?.quantity || r.raw?.quantity || 1,
            },
          }
        : r
    );
    setEditableRows(nextRows);
    handleRevalidateEdited(nextRows);
  };

  const handleCommitValidOnly = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await apiClient.post(`/bulk-import/${moduleName}/commit`, {
        rows: editableRows,
        duplicate_strategy: duplicateStrategy,
        allow_new_masters: allowNewMasters,
        template_version: previewData?.template_catalog_version || meta?.catalog_version,
      });
      setCommitResult(data);
      setStep(4);
      onImported?.();
      pushToast({
        type: 'success',
        title: 'Bulk Import Complete',
        message: `Imported ${data.inserted_count} record(s), Updated ${data.updated_count}.`,
      });
    } catch (err) {
      setError(err.response?.data?.error || 'Bulk import failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadErrors = async () => {
    const errRows = commitResult?.error_rows || editableRows.filter((r) => r.status === 'ERROR');
    if (errRows.length === 0) return;
    try {
      const res = await apiClient.post(
        `/bulk-import/${moduleName}/error-rows`,
        { error_rows: errRows },
        { responseType: 'blob' }
      );
      const url = URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `CyclePro-${moduleName.toLowerCase()}-Error_Rows.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Failed to download Error_Rows.xlsx');
    }
  };

  const handleUndoBatch = async () => {
    if (!commitResult?.batch_id) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.post(`/bulk-import/batches/${commitResult.batch_id}/undo`);
      pushToast({ type: 'success', title: 'Import Undone', message: 'Last bulk import batch was rolled back.' });
      setCommitResult((prev) => ({ ...prev, undone: true }));
      onImported?.();
    } catch (err) {
      setError(err.response?.data?.error || 'Cannot undo this import batch');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl max-h-[90vh] rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#0F3D91]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">{title || `${moduleName} Bulk Import (Excel)`}</h3>
              <p className="text-[11px] text-slate-500">
                Step {step} of 4 &bull; Live Firm-Scoped Catalog Dropdowns
                {meta?.catalog_version ? ` • Catalog v${meta.catalog_version}` : ''}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {moduleName === 'MASTERS' && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <label htmlFor="bulk-import-preset" className="font-bold text-slate-700">
                Import Format / Preset:
              </label>
              <select
                id="bulk-import-preset"
                value={importPreset}
                onChange={(e) => {
                  setImportPreset(e.target.value);
                  setError('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800"
              >
                <option value="STANDARD">Standard Excel Template (.xlsx)</option>
                <option value="WH-MULTI-V1">WH-MULTI-V1 — Multi-Sheet Warehouse Stock List</option>
              </select>
            </div>
          )}

          {moduleName === 'MASTERS' && importPreset === 'WH-MULTI-V1' ? (
            <TrinityImportModal
              isOpen
              embedded
              onClose={onClose}
              onImported={async (data) => {
                pushToast({
                  type: 'success',
                  title: 'WH-MULTI-V1 Import Complete',
                  message: `${data?.counts?.created || 0} created, ${data?.counts?.updated || 0} updated, ${data?.counts?.skipped || 0} skipped.`,
                });
                await onImported?.(data);
              }}
            />
          ) : (
            <>
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs text-slate-700 space-y-1.5">
                <p className="font-bold text-[#0F3D91]">
                  {moduleName === 'SUPPLIERS'
                    ? 'Strict Supplier Rules: ALL fields except Branch Name are compulsory.'
                    : 'Download your live firm-scoped Excel template with built-in catalog dropdowns.'}
                </p>
                <p>
                  Red columns (<code>*</code>) are compulsory; Grey columns are optional. Hidden{' '}
                  <code>_Lookups</code> &amp; <code>_Meta</code> sheets keep your firm&apos;s dropdowns synced.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDownloadTemplate()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0F3D91] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  {busy ? 'Generating...' : 'Download Fresh Template (.xlsx)'}
                </button>
                {moduleName === 'STOCK' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDownloadTemplate('ecycle')}
                    className="inline-flex items-center gap-2 rounded-xl border border-amber-400 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-amber-700" />
                    {busy ? 'Generating...' : 'Download E-Cycle Stock Template (.xlsx)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  I Already Have a Filled File &rarr; Upload
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 hover:border-[#0F3D91] cursor-pointer">
                <Upload className="w-8 h-8 text-[#0F3D91] mb-2" />
                <span className="text-sm font-bold text-slate-800">
                  {file ? file.name : 'Click or drop filled .xlsx / .csv file (Max 5 MB)'}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => handleUploadAndPreview(e.target.files?.[0])}
                  className="hidden"
                />
              </label>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipSampleRows}
                    onChange={(e) => setSkipSampleRows(e.target.checked)}
                  />
                  Skip sample rows (recommended)
                </label>
                {moduleName === 'MASTERS' && (
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowNewMasters}
                      onChange={(e) => setAllowNewMasters(e.target.checked)}
                    />
                    Create new Brand / Category if not in catalog
                  </label>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  &larr; Back
                </button>
                <button
                  type="button"
                  disabled={!file || busy}
                  onClick={() => handleUploadAndPreview()}
                  className="rounded-xl bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Validating...' : 'Validate & Preview'}
                </button>
              </div>
            </div>
          )}

          {step === 3 && previewData && (
            <div className="space-y-3">
              {previewData.is_stale_template && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  Catalog updated since download — review highlighted dropdowns or download a fresh template.
                </div>
              )}
              {previewData.skipped_sample_count > 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-[#0F3D91]">
                  {previewData.skipped_sample_count} sample row(s) skipped automatically (containing [SAMPLE]). Uncheck &quot;Skip sample rows&quot; in Step 2 only if you intentionally edited them.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-1 font-bold">
                    Valid: {previewData.counts?.valid || 0}
                  </span>
                  <span className="rounded-full bg-amber-100 text-amber-800 px-2.5 py-1 font-bold">
                    Duplicate: {previewData.counts?.duplicate || 0}
                  </span>
                  <span className="rounded-full bg-rose-100 text-rose-800 px-2.5 py-1 font-bold">
                    Error: {previewData.counts?.error || 0}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={duplicateStrategy}
                    onChange={(e) => setDuplicateStrategy(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-semibold"
                  >
                    <option value="SKIP">Duplicates: Skip</option>
                    <option value="UPDATE_EMPTY">Duplicates: Update Empty Fields</option>
                    <option value="OVERWRITE">Duplicates: Overwrite</option>
                  </select>
                  {moduleName === 'STOCK' &&
                    editableRows.some((r) => {
                      const mv = r.matched_variant;
                      const n = r.normalized || {};
                      return (
                        mv &&
                        ((n.brand && mv.brand && n.brand.toLowerCase() !== mv.brand.toLowerCase()) ||
                          (n.category && mv.category && n.category.toLowerCase() !== mv.category.toLowerCase()) ||
                          (n.size && mv.size && n.size.toLowerCase() !== mv.size.toLowerCase()))
                      );
                    }) && (
                      <button
                        type="button"
                        onClick={handleFixAllFromModel}
                        disabled={busy}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        Fix All from Model
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={handleRevalidateEdited}
                    disabled={busy}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Re-Validate
                  </button>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-72">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                    <tr>
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2.5">
                        {moduleName === 'STOCK'
                          ? 'Model / Variant'
                          : moduleName === 'SUPPLIERS'
                          ? 'Supplier Name'
                          : moduleName === 'MASTERS'
                          ? 'Model Name'
                          : 'Customer Name'}
                      </th>
                      <th className="py-2 px-2.5">
                        {moduleName === 'STOCK'
                          ? 'Entry Type / Frame No. / Qty'
                          : moduleName === 'SUPPLIERS'
                          ? 'GSTIN / Mobile'
                          : moduleName === 'MASTERS'
                          ? 'Brand / MRP'
                          : 'Mobile No.'}
                      </th>
                      <th className="py-2 px-2.5">Validation Message</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {editableRows.map((r, idx) => {
                      const n = r.normalized || {};
                      const mv = r.matched_variant || null;
                      const hasVariantMismatch =
                        moduleName === 'STOCK' &&
                        mv &&
                        ((n.brand && mv.brand && n.brand.toLowerCase() !== mv.brand.toLowerCase()) ||
                          (n.category && mv.category && n.category.toLowerCase() !== mv.category.toLowerCase()) ||
                          (n.size && mv.size && n.size.toLowerCase() !== mv.size.toLowerCase()));
                      const primaryField =
                        moduleName === 'SUPPLIERS'
                          ? 'supplier_name'
                          : moduleName === 'CUSTOMERS'
                          ? 'customer_name'
                          : moduleName === 'MASTERS'
                          ? 'model_name'
                          : 'model_key';
                      const detailField =
                        moduleName === 'SUPPLIERS'
                          ? 'gstin'
                          : moduleName === 'CUSTOMERS'
                          ? 'mobile'
                          : moduleName === 'MASTERS'
                          ? 'mrp'
                          : n.entry_type === 'BULK'
                          ? 'quantity'
                          : 'frame_number';
                      const modelKeys = previewData?.lookups?.model_keys || [];
                      const brands = previewData?.lookups?.brands || [];
                      const categories = previewData?.lookups?.categories || [];
                      const sizes = previewData?.lookups?.sizes || [];
                      return (
                        <tr
                          key={r.row_number || idx}
                          className={
                            r.status === 'VALID'
                              ? 'bg-emerald-50/30'
                              : r.status === 'DUPLICATE'
                              ? 'bg-amber-50/40'
                              : 'bg-rose-50/40'
                          }
                        >
                          <td className="py-1.5 px-2.5 font-mono align-top">{r.row_number}</td>
                          <td className="py-1.5 px-2.5 font-bold align-top">
                            {r.status === 'VALID' && <span className="text-emerald-700">VALID</span>}
                            {r.status === 'DUPLICATE' && <span className="text-amber-700">DUPLICATE</span>}
                            {r.status === 'ERROR' && <span className="text-rose-700">ERROR</span>}
                          </td>
                          <td className="py-1.5 px-2.5 align-top">
                            {moduleName === 'STOCK' ? (
                              <div className="space-y-1 min-w-[240px]">
                                <select
                                  value={n.model_key ?? ''}
                                  onChange={(e) => handleInlineCellEdit(idx, 'model_key', e.target.value)}
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-xs bg-white font-medium"
                                >
                                  {n.model_key && !modelKeys.includes(n.model_key) && (
                                    <option value={n.model_key}>{n.model_key}</option>
                                  )}
                                  {modelKeys.map((mk) => (
                                    <option key={mk} value={mk}>
                                      {mk}
                                    </option>
                                  ))}
                                </select>
                                <div className="grid grid-cols-3 gap-1">
                                  <select
                                    value={n.brand ?? ''}
                                    onChange={(e) => handleInlineCellEdit(idx, 'brand', e.target.value)}
                                    title="Brand"
                                    className={`rounded border px-1.5 py-0.5 text-[11px] bg-white ${
                                      mv && n.brand && mv.brand && n.brand.toLowerCase() !== mv.brand.toLowerCase()
                                        ? 'border-rose-400 text-rose-700 font-semibold'
                                        : 'border-slate-300 text-slate-700'
                                    }`}
                                  >
                                    <option value="">Brand</option>
                                    {n.brand && !brands.includes(n.brand) && (
                                      <option value={n.brand}>{n.brand}</option>
                                    )}
                                    {brands.map((b) => (
                                      <option key={b} value={b}>
                                        {b}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={n.category ?? ''}
                                    onChange={(e) => handleInlineCellEdit(idx, 'category', e.target.value)}
                                    title="Category"
                                    className={`rounded border px-1.5 py-0.5 text-[11px] bg-white ${
                                      mv && n.category && mv.category && n.category.toLowerCase() !== mv.category.toLowerCase()
                                        ? 'border-rose-400 text-rose-700 font-semibold'
                                        : 'border-slate-300 text-slate-700'
                                    }`}
                                  >
                                    <option value="">Category</option>
                                    {n.category && !categories.includes(n.category) && (
                                      <option value={n.category}>{n.category}</option>
                                    )}
                                    {categories.map((c) => (
                                      <option key={c} value={c}>
                                        {c}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    value={n.size ?? ''}
                                    onChange={(e) => handleInlineCellEdit(idx, 'size', e.target.value)}
                                    title="Size"
                                    className={`rounded border px-1.5 py-0.5 text-[11px] bg-white ${
                                      mv && n.size && mv.size && n.size.toLowerCase() !== mv.size.toLowerCase()
                                        ? 'border-rose-400 text-rose-700 font-semibold'
                                        : 'border-slate-300 text-slate-700'
                                    }`}
                                  >
                                    <option value="">Size</option>
                                    {n.size && !sizes.includes(n.size) && (
                                      <option value={n.size}>{n.size}</option>
                                    )}
                                    {sizes.map((s) => (
                                      <option key={s} value={s}>
                                        {s}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                            ) : (
                              <input
                                value={n[primaryField] ?? ''}
                                onChange={(e) => handleInlineCellEdit(idx, primaryField, e.target.value)}
                                className="w-full rounded border border-slate-300 px-2 py-1 text-xs bg-white"
                              />
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 align-top">
                            {moduleName === 'STOCK' ? (
                              <div className="space-y-1 min-w-[210px]">
                                <div className="grid grid-cols-[88px_1fr_64px] gap-1">
                                  <select
                                    value={n.entry_type || 'FRAME'}
                                    onChange={(e) => handleInlineCellEdit(idx, 'entry_type', e.target.value)}
                                    title="Entry Type"
                                    className="rounded border border-slate-300 px-1.5 py-1 text-xs bg-white font-semibold"
                                  >
                                    <option value="FRAME">FRAME</option>
                                    <option value="BULK">BULK</option>
                                  </select>
                                  <input
                                    value={n.frame_number ?? ''}
                                    onChange={(e) => handleInlineCellEdit(idx, 'frame_number', e.target.value)}
                                    placeholder={n.entry_type === 'BULK' ? '(blank)' : 'Frame No.'}
                                    title="Frame No."
                                    className="w-full rounded border border-slate-300 px-2 py-1 text-xs bg-white font-mono"
                                  />
                                  <input
                                    type="number"
                                    min="1"
                                    value={n.quantity ?? ''}
                                    onChange={(e) => handleInlineCellEdit(idx, 'quantity', e.target.value)}
                                    placeholder="Qty"
                                    title="Qty"
                                    className={`w-full rounded border px-1.5 py-1 text-xs bg-white font-mono ${
                                      r.suggest_switch_to_bulk
                                        ? 'border-rose-400 text-rose-700 font-bold'
                                        : 'border-slate-300'
                                    }`}
                                  />
                                </div>
                                <div className="grid grid-cols-3 gap-1 pt-1">
                                  <input
                                    value={n.hsn_code ?? ''}
                                    onChange={(e) => handleInlineCellEdit(idx, 'hsn_code', e.target.value)}
                                    placeholder="HSN"
                                    title="HSN Code"
                                    className="w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-mono"
                                  />
                                  <input
                                    type="number"
                                    min="0"
                                    value={n.gst_amount ?? 0}
                                    onChange={(e) => handleInlineCellEdit(idx, 'gst_amount', e.target.value)}
                                    placeholder="GST ₹"
                                    title="GST Amount (₹)"
                                    className="w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-mono"
                                  />
                                  <input
                                    type="number"
                                    min="0"
                                    value={n.transport_cost ?? 0}
                                    onChange={(e) => handleInlineCellEdit(idx, 'transport_cost', e.target.value)}
                                    placeholder="Trans ₹"
                                    title="Transport Cost (₹)"
                                    className="w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-mono"
                                  />
                                  <input
                                    type="number"
                                    min="0"
                                    value={n.fitting_cost ?? 0}
                                    onChange={(e) => handleInlineCellEdit(idx, 'fitting_cost', e.target.value)}
                                    placeholder="Fit ₹"
                                    title="Fitting Cost (₹)"
                                    className="w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-mono"
                                  />
                                  <input
                                    type="number"
                                    min="0"
                                    value={n.lock_bell_cost ?? 0}
                                    onChange={(e) => handleInlineCellEdit(idx, 'lock_bell_cost', e.target.value)}
                                    placeholder="Lock ₹"
                                    title="Lock/Bell Cost (₹)"
                                    className="w-full rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-mono"
                                  />
                                  <span
                                    title="Auto: Total Landing Cost"
                                    className="inline-flex items-center justify-center rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-[#0F3D91]"
                                  >
                                    Land ₹
                                    {(
                                      (Number(n.purchase_rate) || 0) +
                                      (Number(n.gst_amount) || 0) +
                                      (Number(n.transport_cost) || 0) +
                                      (Number(n.fitting_cost) || 0) +
                                      (Number(n.lock_bell_cost) || 0)
                                    ).toLocaleString('en-IN')}
                                  </span>
                                </div>
                                {n.entry_type !== 'BULK' &&
                                  (n.is_electric || n.battery_no || n.motor_no || n.charger_no || n.controller_no) && (
                                    <div className="grid grid-cols-2 gap-1 pt-1">
                                      <input
                                        value={n.battery_no ?? ''}
                                        onChange={(e) => handleInlineCellEdit(idx, 'battery_no', e.target.value)}
                                        placeholder="Battery Serial"
                                        title="Battery Serial No."
                                        className="w-full rounded border border-amber-300 bg-amber-50/40 px-1.5 py-0.5 text-[11px] font-mono"
                                      />
                                      <input
                                        value={n.motor_no ?? ''}
                                        onChange={(e) => handleInlineCellEdit(idx, 'motor_no', e.target.value)}
                                        placeholder="Motor Serial"
                                        title="Motor Serial No."
                                        className="w-full rounded border border-amber-300 bg-amber-50/40 px-1.5 py-0.5 text-[11px] font-mono"
                                      />
                                      <input
                                        value={n.charger_no ?? ''}
                                        onChange={(e) => handleInlineCellEdit(idx, 'charger_no', e.target.value)}
                                        placeholder="Charger Serial"
                                        title="Charger Serial No."
                                        className="w-full rounded border border-amber-300 bg-amber-50/40 px-1.5 py-0.5 text-[11px] font-mono"
                                      />
                                      <input
                                        value={n.controller_no ?? ''}
                                        onChange={(e) => handleInlineCellEdit(idx, 'controller_no', e.target.value)}
                                        placeholder="Controller No."
                                        title="Controller No."
                                        className="w-full rounded border border-amber-300 bg-amber-50/40 px-1.5 py-0.5 text-[11px] font-mono"
                                      />
                                    </div>
                                  )}
                              </div>
                            ) : (
                              <input
                                value={n[detailField] ?? ''}
                                onChange={(e) => handleInlineCellEdit(idx, detailField, e.target.value)}
                                className="w-full rounded border border-slate-300 px-2 py-1 text-xs bg-white font-mono"
                              />
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-[11px] align-top">
                            {Array.isArray(r.errors) && r.errors.length > 0 ? (
                              <div className="space-y-1">
                                <ul className="list-disc pl-4 space-y-0.5 text-rose-700">
                                  {r.errors.map((msg, eIdx) => (
                                    <li key={eIdx}>{msg}</li>
                                  ))}
                                </ul>
                                <div className="flex flex-wrap gap-1.5">
                                  {r.suggest_switch_to_bulk && (
                                    <button
                                      type="button"
                                      onClick={() => handleSwitchToBulk(idx)}
                                      disabled={busy}
                                      className="inline-flex items-center rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-blue-700 cursor-pointer"
                                    >
                                      Switch to BULK
                                    </button>
                                  )}
                                  {hasVariantMismatch && (
                                    <button
                                      type="button"
                                      onClick={() => handleFixFromModel(idx, mv)}
                                      disabled={busy}
                                      className="inline-flex items-center rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                                    >
                                      Fix from Model
                                    </button>
                                  )}
                                </div>
                              </div>
                            ) : Array.isArray(r.warnings) && r.warnings.length > 0 ? (
                              <span className="text-amber-700 font-semibold">Warning: {r.warnings.join('; ')}</span>
                            ) : (
                              <span className="text-emerald-700">Ready</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  &larr; Upload Different File
                </button>
                <div className="flex items-center gap-2">
                  {(previewData.counts?.error || 0) > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadErrors}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Download Error Rows (.xlsx)
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || (previewData.counts?.valid || 0) === 0}
                    onClick={handleCommitValidOnly}
                    className="rounded-xl bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Importing...' : `Import ${previewData.counts?.valid || 0} Valid Rows Only`}
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 4 && commitResult && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-bold text-emerald-900 text-sm">Import Summary</p>
                  <p className="text-emerald-800">
                    Inserted: <strong>{commitResult.inserted_count}</strong> &bull; Updated:{' '}
                    <strong>{commitResult.updated_count}</strong> &bull; Skipped:{' '}
                    <strong>{commitResult.skipped_count}</strong> &bull; Errors:{' '}
                    <strong>{commitResult.error_count}</strong>
                  </p>
                  {commitResult.undone && (
                    <p className="text-amber-700 font-bold">This batch has been rolled back (Undone).</p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {(commitResult.error_count || 0) > 0 && (
                    <button
                      type="button"
                      onClick={handleDownloadErrors}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Download Error Rows (.xlsx)
                    </button>
                  )}
                  {!commitResult.undone && commitResult.batch_id && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleUndoBatch}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Undo Last Import
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
