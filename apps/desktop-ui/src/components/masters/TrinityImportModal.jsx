import { useRef, useState } from 'react';
import { Upload, X, CheckCircle2, AlertCircle, FileSpreadsheet, RefreshCw } from 'lucide-react';
import apiClient from '../../api/client';

export default function TrinityImportModal({ isOpen, onClose, onImported, embedded = false }) {
  const fileInputRef = useRef(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [companyName, setCompanyName] = useState('');
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [validation, setValidation] = useState(null);
  const [summary, setSummary] = useState(null);
  const [statusFilter, setStatusFilter] = useState('ALL');

  if (!isOpen && !embedded) return null;

  function resetState() {
    setSelectedFile(null);
    setValidation(null);
    setSummary(null);
    setError('');
    setStatusFilter('ALL');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleClose() {
    if (validating || importing) return;
    resetState();
    onClose?.();
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setValidation(null);
    setSummary(null);
    setError('');
    setValidating(true);

    try {
      const fd = new FormData();
      fd.append('file', file);
      if (companyName.trim()) fd.append('company_name', companyName.trim());
      const { data } = await apiClient.post('/masters/trinity-import/validate', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setValidation(data);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to parse warehouse Excel file.');
    } finally {
      setValidating(false);
    }
  }

  async function handleImport() {
    if (!selectedFile) return;
    setImporting(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      if (companyName.trim()) fd.append('company_name', companyName.trim());
      const { data } = await apiClient.post('/masters/trinity-import', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setSummary(data);
      if (typeof onImported === 'function') {
        await onImported(data);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to import warehouse stock list.');
    } finally {
      setImporting(false);
    }
  }

  const activeData = summary || validation;
  const counts = activeData?.counts || { created: 0, updated: 0, skipped: 0, errors: 0 };
  const rows = (activeData?.row_results || []).filter((r) => {
    if (statusFilter === 'ALL') return true;
    if (statusFilter === 'CREATE') return r.status === 'CREATE' || r.status === 'CREATED';
    if (statusFilter === 'UPDATE') return r.status === 'UPDATE' || r.status === 'UPDATED';
    if (statusFilter === 'SKIPPED') return r.status === 'SKIPPED';
    if (statusFilter === 'ERROR') return r.status === 'ERROR';
    return true;
  });

  const bodyContent = (
    <>
      <div className="space-y-4">
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[11px] text-blue-900">
          <span className="font-bold">Catalog-only import:</span> Creates or refreshes variants at{' '}
          <span className="font-semibold">0 PCS Available Stock</span>. It does{' '}
          <span className="font-semibold">not</span> create <code>cycle_units</code> serial/frame rows in the Frame &amp; E-Cycle Tracker unless entered via GRN, Bulk Add Cycles, or Opening Stock.
        </div>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={validating || importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            {selectedFile ? 'Choose Another Excel File' : 'Upload WH-MULTI-V1 Excel (.xlsx)'}
          </button>
          <input
            type="text"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Company / Supplier name (optional)"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs w-60"
          />
          {selectedFile && (
            <span className="text-xs font-medium text-slate-700 truncate max-w-sm">
              {selectedFile.name}
            </span>
          )}
          {activeData?.sheets_scanned?.length > 0 && (
            <span className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full px-2.5 py-0.5 font-semibold">
              Sheets: {activeData.sheets_scanned.join(', ')}
            </span>
          )}
          {selectedFile && (
            <button
              type="button"
              disabled={validating || importing}
              onClick={resetState}
              className="ml-auto text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {validating && (
          <div className="flex items-center gap-2 text-xs text-slate-600 py-4 justify-center">
            <RefreshCw className="w-4 h-4 animate-spin text-[#0F3D91]" />
            Parsing sheets &amp; checking existing catalog...
          </div>
        )}

        {summary && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              WH-MULTI-V1 import complete: {counts.created} created, {counts.updated} updated,{' '}
              {counts.skipped} skipped, {counts.errors} errors.
            </span>
          </div>
        )}

        {activeData && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'ALL', label: `All (${(activeData.row_results || []).length})`, cls: 'bg-slate-100 text-slate-800' },
                { id: 'CREATE', label: `${summary ? 'Created' : 'Create'} (${counts.created})`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                { id: 'UPDATE', label: `${summary ? 'Updated' : 'Update'} (${counts.updated})`, cls: 'bg-blue-50 text-blue-700 border-blue-200' },
                { id: 'SKIPPED', label: `Skipped (${counts.skipped})`, cls: 'bg-amber-50 text-amber-800 border-amber-200' },
                { id: 'ERROR', label: `Errors (${counts.errors})`, cls: 'bg-red-50 text-red-700 border-red-200' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold cursor-pointer transition ${pill.cls} ${
                    statusFilter === pill.id ? 'ring-2 ring-[#0F3D91]/40' : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-3 py-2">Sheet / Row</th>
                    <th className="px-3 py-2">Item Code</th>
                    <th className="px-3 py-2">Brand / Model</th>
                    <th className="px-3 py-2">Size / Colour</th>
                    <th className="px-3 py-2 text-right">BDP (Cost)</th>
                    <th className="px-3 py-2 text-right">MRP</th>
                    <th className="px-3 py-2">Scheme</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                        No rows match this filter.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r, idx) => (
                      <tr key={`${r.sheet}-${r.row_number}-${r.sku}-${idx}`}>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-500">
                          {r.sheet || '—'} #{r.row_number}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-700">{r.item_code || r.sku}</td>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-slate-900">
                            {r.brand} &bull; {r.model_name}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate max-w-xs" title={r.item_name}>
                            {r.item_name}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                          {r.size} / {r.color}
                          {r.gear_brake ? <span className="block text-[10px] text-slate-400">{r.gear_brake}</span> : null}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-slate-800 whitespace-nowrap">
                          ₹{Number(r.bdp || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-slate-900 whitespace-nowrap">
                          ₹{Number(r.mrp || 0).toLocaleString('en-IN')}
                        </td>
                        <td className="px-3 py-2 text-slate-600 max-w-[140px] truncate" title={[r.scheme, r.november_scheme].filter(Boolean).join(' | ')}>
                          {[r.scheme, r.november_scheme].filter(Boolean).join(' | ') || '—'}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              r.status === 'CREATE' || r.status === 'CREATED'
                                ? 'bg-emerald-50 text-emerald-700'
                                : r.status === 'UPDATE' || r.status === 'UPDATED'
                                  ? 'bg-blue-50 text-blue-700'
                                  : r.status === 'SKIPPED'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {r.status}
                          </span>
                          {r.message ? <span className="block text-[10px] text-slate-400 mt-0.5">{r.message}</span> : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          {!embedded && (
            <button
              type="button"
              onClick={handleClose}
              disabled={validating || importing}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {summary ? 'Close' : 'Cancel'}
            </button>
          )}
          {!summary && validation && (counts.created > 0 || counts.updated > 0) && (
            <button
              type="button"
              onClick={handleImport}
              disabled={importing || validating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
            >
              {importing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              {importing
                ? 'Importing...'
                : `Import WH-MULTI-V1 (${counts.created} New, ${counts.updated} Refresh)`}
            </button>
          )}
        </div>
      </div>
    </>
  );

  if (embedded) return bodyContent;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-5xl rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-700">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Multi-Sheet Warehouse Stock Import (WH-MULTI-V1)
              </h3>
              <p className="text-xs text-slate-500">
                Auto-detects header rows across multi-sheet warehouse workbooks &bull; Maps BDP &rarr; Cost, MRP &rarr; MRP
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">{bodyContent}</div>
      </div>
    </div>
  );
}
