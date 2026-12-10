import { useEffect, useState } from 'react';
import { BellRing, Plus, Trash2, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';

export default function ExpensesTab({ accounts = [], onChanged }) {
  const [categories, setCategories] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [recurringDue, setRecurringDue] = useState([]);
  const [loading, setLoading] = useState(true);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    category_id: '',
    expense_date: new Date().toISOString().slice(0, 10),
    amount: '',
    gst_applicable: false,
    gst_rate: 18,
    account_id: '',
    payment_mode: 'CASH',
    vendor_gstin: '',
    invoice_ref: '',
    is_recurring: false,
    recurrence_rule: 'MONTHLY',
    remarks: '',
  });

  async function loadAll() {
    setLoading(true);
    try {
      const [cRes, eRes, rRes] = await Promise.all([
        apiClient.get('/ledger/expense-categories'),
        apiClient.get('/ledger/expenses'),
        apiClient.get('/ledger/expenses/recurring-due'),
      ]);
      const cats = cRes.data.categories || [];
      setCategories(cats);
      setExpenses(eRes.data.expenses || []);
      setRecurringDue(rRes.data.recurring_due || []);
      if (cats.length > 0 && !form.category_id) {
        setForm((f) => ({ ...f, category_id: cats[0].id }));
      }
      if (accounts.length > 0 && !form.account_id) {
        setForm((f) => ({ ...f, account_id: accounts[0].id }));
      }
    } catch (_err) {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [accounts.length]);

  async function handleAddCategory() {
    if (!newCategoryName.trim()) return;
    try {
      const { data } = await apiClient.post('/ledger/expense-categories', {
        category_name: newCategoryName.trim(),
      });
      setNewCategoryName('');
      await loadAll();
      setForm((f) => ({ ...f, category_id: data.category.id }));
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to add category');
    }
  }

  async function handleSaveExpense(e) {
    e.preventDefault();
    try {
      await apiClient.post('/ledger/expenses', {
        ...form,
        amount: Number(form.amount),
        gst_rate: form.gst_applicable ? Number(form.gst_rate) : 0,
      });
      setModalOpen(false);
      setForm((f) => ({ ...f, amount: '', remarks: '', vendor_gstin: '', invoice_ref: '' }));
      await loadAll();
      onChanged?.();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to save expense');
    }
  }

  async function handlePayRecurringNow(exp) {
    try {
      await apiClient.post('/ledger/expenses', {
        category_id: exp.category_id,
        category: exp.category_name,
        expense_date: new Date().toISOString().slice(0, 10),
        amount: Number(exp.amount),
        gst_applicable: exp.gst_applicable,
        gst_rate: Number(exp.gst_rate || 0),
        account_id: exp.account_id || accounts[0]?.id,
        payment_mode: exp.payment_mode || 'BANK_TRANSFER',
        remarks: `Recurring: ${exp.remarks || exp.category_name}`,
        is_recurring: false,
        source_recurring_id: exp.id,
      });
      await loadAll();
      onChanged?.();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to record recurring expense');
    }
  }

  async function handleDeleteExpense(id) {
    try {
      await apiClient.delete(`/ledger/expenses/${id}`);
      await loadAll();
      onChanged?.();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete expense');
    }
  }

  const gstPreview = form.gst_applicable ? (Number(form.amount || 0) * Number(form.gst_rate || 0)) / 100 : 0;

  return (
    <div className="space-y-4 text-xs">
      {/* Recurring Bills Due Banner */}
      {recurringDue.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
          <div className="flex items-center gap-2 font-bold text-amber-900">
            <BellRing className="w-4 h-4" />
            Upcoming / Due Recurring Shop Bills ({recurringDue.length})
          </div>
          <div className="space-y-1.5">
            {recurringDue.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border border-amber-200 px-3 py-2">
                <div>
                  <span className="font-bold text-slate-900">{r.category_name}</span>{' '}
                  <span className="text-slate-500">({r.recurrence_rule}) • Due {formatIndianDate(r.next_due_date)}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-900">{formatINR(r.total_amount)}</span>
                  <button
                    type="button"
                    onClick={() => handlePayRecurringNow(r)}
                    className="rounded-lg bg-[#0F3D91] px-3 py-1 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                  >
                    Pay &amp; Log
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Daily &amp; Recurring Expenses</h3>
          <p className="text-slate-500">Track rent, electricity, hamali, fitting tools &amp; GST input bills</p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> Add Expense
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <p className="p-8 text-center text-slate-500">Loading expenses...</p>
        ) : expenses.length === 0 ? (
          <p className="p-8 text-center text-slate-400">No expenses logged yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Account / Mode</th>
                  <th className="py-2.5 px-4">Remarks / Schedule</th>
                  <th className="py-2.5 px-4 text-right">GST</th>
                  <th className="py-2.5 px-4 text-right">Total Amount</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4">{formatIndianDate(e.expense_date)}</td>
                    <td className="py-2.5 px-4 font-bold text-slate-900">{e.category_name}</td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {e.account_name || 'Cash'} ({e.payment_mode})
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="text-slate-700">{e.remarks || '—'}</p>
                      {e.is_recurring && (
                        <span className="inline-block rounded bg-blue-50 text-[#0F3D91] px-1.5 py-0.5 text-[10px] font-semibold">
                          {e.recurrence_rule} • Next: {formatIndianDate(e.next_due_date)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {e.gst_applicable ? `${e.gst_rate}% (${formatINR(e.gst_amount)})` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                      {formatINR(e.total_amount || e.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteExpense(e.id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
          <form
            onSubmit={handleSaveExpense}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h4 className="text-sm font-bold text-slate-900">Add Shop Expense</h4>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Expense Category</label>
                <div className="flex gap-2">
                  <select
                    required
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                    className="flex-1 rounded-lg border border-slate-300 px-2.5 py-2"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.category_name}</option>
                    ))}
                  </select>
                  <input
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="New category..."
                    className="w-36 rounded-lg border border-slate-300 px-2 py-1.5"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="rounded-lg border border-[#0F3D91] px-2.5 font-semibold text-[#0F3D91] cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={form.expense_date}
                  onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Base Amount (₹) *</label>
                <input
                  type="number"
                  min={1}
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/^0+(?=\d)/, '') })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Paid From Account</label>
                <select
                  value={form.account_id}
                  onChange={(e) => {
                    const acc = accounts.find((a) => a.id === e.target.value);
                    setForm({
                      ...form,
                      account_id: e.target.value,
                      payment_mode: acc?.account_type === 'UPI' ? 'UPI' : acc?.account_type === 'BANK' ? 'BANK_TRANSFER' : 'CASH',
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.display_name || a.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Mode</label>
                <select
                  value={form.payment_mode}
                  onChange={(e) => setForm({ ...form, payment_mode: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="CASH">CASH</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">BANK TRANSFER</option>
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 space-y-2 bg-slate-50">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={form.gst_applicable}
                  onChange={(e) => setForm({ ...form, gst_applicable: e.target.checked })}
                />
                GST Input Applicable (Total: {formatINR(Number(form.amount || 0) + gstPreview)})
              </label>
              {form.gst_applicable && (
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={form.gst_rate}
                    onChange={(e) => setForm({ ...form, gst_rate: e.target.value })}
                    className="rounded border border-slate-300 bg-white px-2 py-1.5"
                  >
                    <option value={5}>5% GST</option>
                    <option value={12}>12% GST</option>
                    <option value={18}>18% GST</option>
                    <option value={28}>28% GST</option>
                  </select>
                  <input
                    value={form.vendor_gstin}
                    onChange={(e) => setForm({ ...form, vendor_gstin: e.target.value.toUpperCase() })}
                    placeholder="Vendor GSTIN"
                    className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono uppercase"
                  />
                  <input
                    value={form.invoice_ref}
                    onChange={(e) => setForm({ ...form, invoice_ref: e.target.value })}
                    placeholder="Bill / Inv Ref"
                    className="rounded border border-slate-300 bg-white px-2 py-1.5"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={form.is_recurring}
                  onChange={(e) => setForm({ ...form, is_recurring: e.target.checked })}
                />
                Recurring Bill
              </label>
              {form.is_recurring && (
                <select
                  value={form.recurrence_rule}
                  onChange={(e) => setForm({ ...form, recurrence_rule: e.target.value })}
                  className="rounded border border-slate-300 px-2 py-1"
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="YEARLY">Yearly</option>
                </select>
              )}
            </div>

            <input
              value={form.remarks}
              onChange={(e) => setForm({ ...form, remarks: e.target.value })}
              placeholder="Expense remarks..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-1.5 font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white cursor-pointer">
                Save Expense
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
