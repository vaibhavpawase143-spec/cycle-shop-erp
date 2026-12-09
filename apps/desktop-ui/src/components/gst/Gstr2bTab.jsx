import { useState } from 'react';
import { CheckCircle2, PlusCircle, Upload, X } from 'lucide-react';
import { formatINR, formatIndianDate } from '../../utils/formatters';

const STATUS_BADGE = {
  MATCHED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  MISMATCHED: 'bg-amber-100 text-amber-800 border-amber-200',
  MISSING_IN_BOOKS: 'bg-rose-100 text-rose-800 border-rose-200',
  MISSING_IN_2B: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  PENDING: 'bg-slate-100 text-slate-700 border-slate-200',
};

export default function Gstr2bTab({
  data,
  strings,
  defaultPeriod,
  onImport2b,
  onUpdateEligibility,
  onCreatePurchase,
}) {
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [showImportModal, setShowImportModal] = useState(false);
  const [returnPeriod, setReturnPeriod] = useState(
    /^\d{2}-\d{4}$/.test(defaultPeriod) ? defaultPeriod : `${String(new Date().getMonth() + 1).padStart(2, '0')}-${new Date().getFullYear()}`
  );
  const [jsonText, setJsonText] = useState('');
  const [importing, setImporting] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const records = data?.records || [];
  const counts = data?.counts || {};
  const filtered =
    filterStatus === 'ALL' ? records : records.filter((r) => r.match_status === filterStatus);

  const handleLoadSample = () => {
    const sample = {
      return_period: returnPeriod,
      entries: [
        {
          supplier_gstin: '27AABCH1234M1Z5',
          supplier_name: 'Hero Cycles Ltd (Sample Distributor)',
          invoice_no: 'HC-2026-088',
          invoice_date: `${returnPeriod.slice(3)}-${returnPeriod.slice(0, 2)}-14`,
          taxable_amount: 120000,
          cgst: 7200,
          sgst: 7200,
          igst: 0,
        },
      ],
    };
    setJsonText(JSON.stringify(sample, null, 2));
  };

  const handleFilePick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setJsonText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    if (!jsonText.trim()) return;
    setImporting(true);
    try {
      const parsed = JSON.parse(jsonText);
      const payload = Array.isArray(parsed)
        ? { return_period: returnPeriod, entries: parsed }
        : { return_period: parsed.return_period || returnPeriod, ...parsed };
      await onImport2b(payload);
      setShowImportModal(false);
      setJsonText('');
    } catch (err) {
      alert(err?.response?.data?.message || err.message || strings.invalidJson);
    } finally {
      setImporting(false);
    }
  };

  const handleEligChange = async (id, val) => {
    setBusyId(id);
    try {
      await onUpdateEligibility(id, { itc_eligibility: val });
    } finally {
      setBusyId(null);
    }
  };

  const handleCreatePur = async (id) => {
    setBusyId(id);
    try {
      await onCreatePurchase(id);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'ALL', label: 'All', count: records.length },
            { key: 'MATCHED', label: strings.statusMatched, count: counts.MATCHED || 0 },
            { key: 'MISMATCHED', label: strings.statusMismatched, count: counts.MISMATCHED || 0 },
            { key: 'MISSING_IN_BOOKS', label: strings.statusMissingInBooks, count: counts.MISSING_IN_BOOKS || 0 },
            { key: 'MISSING_IN_2B', label: strings.statusMissingIn2b, count: counts.MISSING_IN_2B || 0 },
          ].map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setFilterStatus(pill.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${
                filterStatus === pill.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span>{pill.label}</span>
              <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-bold">
                {pill.count}
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowImportModal(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-xs font-medium text-white hover:bg-indigo-700"
        >
          <Upload className="w-3.5 h-3.5" />
          {strings.upload2bBtn}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3 text-left">{strings.supplierGstin}</th>
                <th className="px-4 py-3 text-left">Invoice</th>
                <th className="px-4 py-3 text-right">Portal 2B (Taxable / GST)</th>
                <th className="px-4 py-3 text-right">Books (Taxable / GST)</th>
                <th className="px-4 py-3 text-center">{strings.matchStatus}</th>
                <th className="px-4 py-3 text-center">{strings.itcEligibility}</th>
                <th className="px-4 py-3 text-right">{strings.action}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    {strings.noData}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const portalGst =
                    Number(r.portal_igst || 0) + Number(r.portal_cgst || 0) + Number(r.portal_sgst || 0);
                  const booksGst =
                    Number(r.books_igst || 0) + Number(r.books_cgst || 0) + Number(r.books_sgst || 0);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800">{r.supplier_name || '-'}</div>
                        <div className="font-mono text-xs text-slate-500">{r.supplier_gstin}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{r.invoice_no}</div>
                        <div className="text-xs text-slate-500">
                          {formatIndianDate(r.invoice_date)} · {r.return_period}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <div>{formatINR(r.portal_taxable_amount)}</div>
                        <div className="text-xs text-slate-500">Tax: {formatINR(portalGst)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        <div>{formatINR(r.books_taxable_amount)}</div>
                        <div className="text-xs text-slate-500">Tax: {formatINR(booksGst)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-xs font-semibold ${
                            STATUS_BADGE[r.match_status] || STATUS_BADGE.PENDING
                          }`}
                        >
                          {r.match_status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <select
                          value={r.itc_eligibility || 'HOLD'}
                          disabled={busyId === r.id}
                          onChange={(e) => handleEligChange(r.id, e.target.value)}
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs bg-white"
                        >
                          <option value="ELIGIBLE">ELIGIBLE</option>
                          <option value="HOLD">HOLD</option>
                          <option value="INELIGIBLE">INELIGIBLE</option>
                        </select>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {r.match_status === 'MISSING_IN_BOOKS' && !r.purchase_id ? (
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => handleCreatePur(r.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            {strings.createPurchaseBtn}
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Linked
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleImportSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-semibold text-slate-800">{strings.upload2bBtn}</h3>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Return Period (MM-YYYY)
                  </label>
                  <input
                    type="text"
                    required
                    pattern="\d{2}-\d{4}"
                    value={returnPeriod}
                    onChange={(e) => setReturnPeriod(e.target.value)}
                    placeholder="04-2026"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Or Upload GSTN JSON File
                  </label>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFilePick}
                    className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-medium hover:file:bg-slate-200"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-600">GSTR-2B JSON Payload</label>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="text-xs text-indigo-600 hover:underline font-medium"
                  >
                    {strings.loadSample2b}
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  placeholder={strings.paste2bPlaceholder}
                  className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
                  required
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importing}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {importing ? 'Reconciling...' : strings.runImport2b}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
