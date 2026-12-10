import { useState } from 'react';
import { Edit2, Plus, Trash2, X } from 'lucide-react';
import { formatINR, formatIndianDate } from '../../utils/formatters';

export default function HsnExpenseItcTab({
  rates,
  expenseItc,
  strings,
  onSaveRate,
  onDeleteRate,
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    id: null,
    hsn_code: '87120010',
    rate_name: '',
    description: '',
    igst_percent: 12,
  });

  const openAdd = () => {
    setForm({
      id: null,
      hsn_code: '87120010',
      rate_name: '',
      description: '',
      igst_percent: 12,
    });
    setModalOpen(true);
  };

  const openEdit = (rate) => {
    setForm({
      id: rate.id,
      hsn_code: rate.hsn_code,
      rate_name: rate.rate_name,
      description: rate.description || '',
      igst_percent: Number(rate.igst_percent || 0),
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const igst = Number(form.igst_percent || 0);
      await onSaveRate({
        id: form.id,
        hsn_code: form.hsn_code,
        rate_name: form.rate_name,
        description: form.description,
        igst_percent: igst,
        cgst_percent: Number((igst / 2).toFixed(2)),
        sgst_percent: Number((igst - Number((igst / 2).toFixed(2))).toFixed(2)),
      });
      setModalOpen(false);
    } catch (err) {
      alert(err?.response?.data?.message || err.message || 'Failed to save HSN rate');
    } finally {
      setSaving(false);
    }
  };

  const expenses = expenseItc?.expenses || [];
  const expTotals = expenseItc?.totals || {};

  return (
    <div className="space-y-6">
      {/* HSN Master */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm text-slate-800">{strings.hsnMasterTitle}</h3>
            <p className="text-xs text-slate-500">
              Complete Bicycles (87120010) & Electric Cycles (87116010) · Unit = PCS
            </p>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            {strings.addHsnBtn}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">HSN Code</th>
                <th className="px-4 py-2.5 text-left">Rate Name</th>
                <th className="px-4 py-2.5 text-left">Description</th>
                <th className="px-4 py-2.5 text-right">CGST %</th>
                <th className="px-4 py-2.5 text-right">SGST %</th>
                <th className="px-4 py-2.5 text-right">IGST %</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(rates || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                    {strings.noData}
                  </td>
                </tr>
              ) : (
                (rates || []).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono font-semibold text-indigo-700">{r.hsn_code}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{r.rate_name}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{r.description || '-'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.cgst_percent}%</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.sgst_percent}%</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{r.igst_percent}%</td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRate(r.id)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                          title="Deactivate"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Expense ITC Register */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-sm text-slate-800">{strings.expenseItcTitle}</h3>
          <div className="flex flex-wrap gap-3 text-xs font-medium text-slate-700">
            <span>Taxable: {formatINR(expTotals.taxable)}</span>
            <span>CGST: {formatINR(expTotals.cgst)}</span>
            <span>SGST: {formatINR(expTotals.sgst)}</span>
            <span>IGST: {formatINR(expTotals.igst)}</span>
            <span className="text-emerald-700 font-bold">Total ITC: {formatINR(expTotals.total_itc)}</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Category</th>
                <th className="px-4 py-2.5 text-left">Vendor GSTIN / Ref</th>
                <th className="px-4 py-2.5 text-right">Taxable</th>
                <th className="px-4 py-2.5 text-right">CGST</th>
                <th className="px-4 py-2.5 text-right">SGST</th>
                <th className="px-4 py-2.5 text-right">IGST</th>
                <th className="px-4 py-2.5 text-right">Total Expense</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    {strings.noData}
                  </td>
                </tr>
              ) : (
                expenses.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">{formatIndianDate(ex.expense_date)}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{ex.category_name || '-'}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-xs">{ex.vendor_gstin || 'Local / Unreg'}</div>
                      <div className="text-xs text-slate-500">{ex.invoice_ref || ex.remarks || '-'}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(ex.taxable_amount)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(ex.cgst_amount)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(ex.sgst_amount)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(ex.igst_amount)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(ex.total_amount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-semibold text-slate-800">
                {form.id ? 'Edit HSN Rate' : strings.addHsnBtn}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">HSN Code</label>
                <input
                  type="text"
                  required
                  value={form.hsn_code}
                  onChange={(e) => setForm({ ...form, hsn_code: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Rate Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Bicycles GST 12%"
                  value={form.rate_name}
                  onChange={(e) => setForm({ ...form, rate_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Total IGST % (CGST/SGST split 50/50)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="28"
                  required
                  placeholder="0"
                  value={form.igst_percent}
                  onChange={(e) => setForm({ ...form, igst_percent: e.target.value.replace(/^0+(?=\d)/, '') })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Description</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-slate-900 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Rate'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
