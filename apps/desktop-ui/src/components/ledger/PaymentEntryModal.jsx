import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeftRight, Plus, Trash2, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';
import { useLanguage } from '../../i18n/LanguageContext';

export default function PaymentEntryModal({
  open,
  onClose,
  onSaved,
  initialMode = 'RECEIPT', // 'RECEIPT' | 'PAYMENT' | 'CONTRA'
  accounts = [],
  customers = [],
  suppliers = [],
}) {
  const { language } = useLanguage();
  const mr = language === 'mr';
  const [mode, setMode] = useState(initialMode);
  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [isAdvance, setIsAdvance] = useState(false);

  const [splitMode, setSplitMode] = useState(false);
  const [splits, setSplits] = useState([
    { account_id: '', payment_mode: 'CASH', amount: '', transaction_ref_no: '' },
  ]);
  const [toAccountId, setToAccountId] = useState('');

  const [pendingBills, setPendingBills] = useState([]);
  const [selectedBillId, setSelectedBillId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setMode(initialMode);
    setPartyId('');
    setSelectedBillId('');
    setPendingBills([]);
    setRemarks('');
    setIsAdvance(false);
    setSplitMode(false);
    const defaultAcc = accounts.find((a) => a.is_default) || accounts[0];
    const secondAcc = accounts.find((a) => a.id !== defaultAcc?.id) || defaultAcc;
    setSplits([
      {
        account_id: defaultAcc?.id || '',
        payment_mode: defaultAcc?.account_type === 'UPI' ? 'UPI' : defaultAcc?.account_type === 'BANK' ? 'BANK_TRANSFER' : 'CASH',
        amount: '',
        transaction_ref_no: '',
      },
    ]);
    setToAccountId(secondAcc?.id || '');
  }, [open, initialMode, accounts]);

  useEffect(() => {
    if (!open || mode === 'CONTRA' || !partyId) {
      setPendingBills([]);
      setSelectedBillId('');
      return;
    }
    const partyType = mode === 'RECEIPT' ? 'CUSTOMER' : 'SUPPLIER';
    apiClient
      .get('/ledger/pending-bills', { params: { partyType, partyId } })
      .then(({ data }) => setPendingBills(data.bills || []))
      .catch(() => setPendingBills([]));
  }, [open, mode, partyId]);

  if (!open) return null;

  function updateSplit(idx, patch) {
    setSplits((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const paymentType =
        mode === 'CONTRA' ? 'CONTRA' : mode === 'PAYMENT' ? 'PAYMENT' : isAdvance ? 'ADVANCE' : 'RECEIPT';

      const payload = {
        payment_type: paymentType,
        party_type: mode === 'CONTRA' ? 'SELF_ACCOUNT' : mode === 'PAYMENT' ? 'SUPPLIER' : 'CUSTOMER',
        party_id: mode === 'CONTRA' ? undefined : partyId,
        reference_id: selectedBillId || undefined,
        to_account_id: mode === 'CONTRA' ? toAccountId : undefined,
        payment_date: paymentDate,
        remarks,
        splits: splits.map((s) => ({
          account_id: s.account_id,
          payment_mode: s.payment_mode,
          amount: Number(s.amount) || 0,
          transaction_ref_no: s.transaction_ref_no || undefined,
        })),
      };

      await apiClient.post('/ledger/payments', payload);
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || (mr ? 'देयक नोंदवता आले नाही' : 'Failed to record payment'));
    } finally {
      setSubmitting(false);
    }
  }

  const totalSplitAmount = splits.reduce((s, r) => s + (Number(r.amount) || 0), 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-5 space-y-4 shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="text-sm font-bold text-slate-900">{mr ? 'देयक / पावती / आंतर-खाते नोंदवा' : 'Record Payment / Receipt / Contra'}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 font-semibold">
          {[
            { id: 'RECEIPT', label: mr ? 'ग्राहक पावती' : 'Customer Receipt' },
            { id: 'PAYMENT', label: mr ? 'पुरवठादार देयक' : 'Supplier Payment' },
            { id: 'CONTRA', label: mr ? 'आंतर-खाते (रोख ↔ बँक)' : 'Contra (Cash ↔ Bank)' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setPartyId('');
                setSplitMode(false);
              }}
              className={`py-1.5 rounded-lg cursor-pointer ${
                mode === m.id ? 'bg-[#0F3D91] text-white' : 'text-slate-600'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {mode !== 'CONTRA' && (
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                {mode === 'RECEIPT' ? (mr ? 'ग्राहक निवडा *' : 'Select Customer *') : (mr ? 'पुरवठादार निवडा *' : 'Select Supplier *')}
              </label>
              <select
                required
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              >
                <option value=""> {mr ? 'निवडा' : 'Choose'} {mode === 'RECEIPT' ? (mr ? 'ग्राहक' : 'Customer') : (mr ? 'पुरवठादार' : 'Supplier')}</option>
                {(mode === 'RECEIPT' ? customers : suppliers).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name || p.supplier_name || p.name} ({p.mobile || p.phone || ''})
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode !== 'CONTRA' && pendingBills.length > 0 && (
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                {mr ? 'प्रलंबित पावती विरुद्ध समायोजित करा (वैकल्पिक)' : 'Settle Against Pending Bill (Optional)'}
              </label>
              <select
                value={selectedBillId}
                onChange={(e) => {
                  setSelectedBillId(e.target.value);
                  const b = pendingBills.find((item) => item.id === e.target.value);
                  if (b) updateSplit(0, { amount: String(b.balance_amount) });
                }}
                className="w-full rounded-lg border border-blue-200 bg-blue-50/40 px-2.5 py-2"
              >
                <option value="">{mr ? 'खाते नोंद (सामान्य खातेवही)' : 'On Account (General Ledger)'}</option>
                {pendingBills.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bill_no} ({formatIndianDate(b.bill_date)}) — {mr ? 'बाकी:' : 'Due:'} {formatINR(b.balance_amount)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">{mr ? 'तारीख *' : 'Date *'}</label>
            <input
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
            />
          </div>

          {mode === 'RECEIPT' && (
            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={isAdvance}
                  onChange={(e) => setIsAdvance(e.target.checked)}
                />
                {mr ? 'बुकिंग / आगाऊ रक्कम म्हणून नोंदवा' : 'Record as Booking / Advance Deposit'}
              </label>
            </div>
          )}

          {mode === 'CONTRA' && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1 flex items-center gap-1">
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#0F3D91]" /> {mr ? 'गंतव्य खाते *' : 'Destination Account *'}
              </label>
              <select
                required
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.display_name || a.name} ({formatINR(a.current_balance)})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Payment Splits */}
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-800">
              {mode === 'CONTRA' ? (mr ? 'स्रोत खाते आणि रक्कम' : 'Source Account & Amount') : (mr ? 'देयक खाते आणि माध्यम' : 'Payment Account(s) & Mode')}
            </span>
            {mode !== 'CONTRA' && (
              <button
                type="button"
                onClick={() => {
                  setSplitMode((s) => !s);
                  if (!splitMode && splits.length === 1) {
                    const secondAcc = accounts[1] || accounts[0];
                    setSplits((prev) => [
                      ...prev,
                      {
                        account_id: secondAcc?.id || '',
                        payment_mode: secondAcc?.account_type === 'UPI' ? 'UPI' : 'BANK_TRANSFER',
                        amount: '',
                        transaction_ref_no: '',
                      },
                    ]);
                  } else if (splitMode && splits.length > 1) {
                    setSplits((prev) => [prev[0]]);
                  }
                }}
                className="text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
              >
                {splitMode ? (mr ? 'एकच देयक माध्यम' : 'Single Payment Mode') : (mr ? '+ विभागलेले माध्यम (रोख + UPI/बँक)' : '+ Split Mode (Cash + UPI/Bank)')}
              </button>
            )}
          </div>

          {splits.map((s, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-lg border border-slate-200">
              <select
                required
                value={s.account_id}
                onChange={(e) => {
                  const acc = accounts.find((a) => a.id === e.target.value);
                  updateSplit(idx, {
                    account_id: e.target.value,
                    payment_mode: acc?.account_type === 'UPI' ? 'UPI' : acc?.account_type === 'BANK' ? 'BANK_TRANSFER' : 'CASH',
                  });
                }}
                className="col-span-4 rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.display_name || a.name}
                  </option>
                ))}
              </select>

              <select
                value={s.payment_mode}
                onChange={(e) => updateSplit(idx, { payment_mode: e.target.value })}
                className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="CASH">{mr ? 'रोख' : 'CASH'}</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">{mr ? 'बँक' : 'BANK'}</option>
                <option value="CHEQUE">{mr ? 'धनादेश' : 'CHEQUE'}</option>
                <option value="CARD">{mr ? 'कार्ड' : 'CARD'}</option>
              </select>

              <input
                type="number"
                min={0.01}
                step="0.01"
                required
                value={s.amount}
                onChange={(e) => updateSplit(idx, { amount: e.target.value.replace(/^0+(?=\d)/, '') })}
                placeholder={mr ? 'रक्कम ₹' : 'Amount ₹'}
                className="col-span-3 rounded border border-slate-300 bg-white px-2 py-1.5 font-bold text-right"
              />

              <div className="col-span-2 flex justify-end gap-1">
                {splitMode && idx === splits.length - 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSplits((prev) => [
                        ...prev,
                        { account_id: accounts[0]?.id || '', payment_mode: 'UPI', amount: '', transaction_ref_no: '' },
                      ])
                    }
                    className="p-1 rounded bg-blue-50 text-[#0F3D91] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                )}
                {splits.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSplits((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {s.payment_mode !== 'CASH' && (
                <input
                  value={s.transaction_ref_no}
                  onChange={(e) => updateSplit(idx, { transaction_ref_no: e.target.value })}
                  placeholder={mr ? 'UTR / UPI संदर्भ / धनादेश क्रमांक' : 'UTR / UPI Ref / Cheque No.'}
                  className="col-span-12 rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                />
              )}
            </div>
          ))}
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">{mr ? 'टिप्पणी / नोंद' : 'Remarks / Narration'}</label>
          <input
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder={mr ? 'वैकल्पिक देयक टीप...' : 'Optional payment note...'}
            className="w-full rounded-lg border border-slate-300 px-3 py-2"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-200">
          <span className="font-bold text-slate-900">
            {mr ? 'एकूण:' : 'Total:'} <span className="text-[#0F3D91]">{formatINR(totalSplitAmount)}</span>
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-3.5 py-1.5 font-semibold cursor-pointer">
              {mr ? 'रद्द करा' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              {submitting ? (mr ? 'जतन होत आहे...' : 'Saving...') : (mr ? 'व्यवहार जतन करा' : 'Save Transaction')}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
