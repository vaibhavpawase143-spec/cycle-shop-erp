import { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeftRight, CheckCircle2, FileText, Plus, Trash2, Upload, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';
import { compressImageIfNeeded } from '../../utils/imageCompress';
import { useLanguage } from '../../i18n/LanguageContext';
import { useNotifications } from '../../context/NotificationContext';

export default function PaymentEntryModal({
  open,
  onClose,
  onSaved,
  initialMode = 'RECEIPT', // 'RECEIPT' | 'PAYMENT' | 'CONTRA'
  initialPartyId = '',
  accounts = [],
  customers = [],
  suppliers = [],
}) {
  const { language } = useLanguage();
  const { pushToast } = useNotifications();
  const mr = language === 'mr';
  const [mode, setMode] = useState(initialMode);
  const [partyId, setPartyId] = useState(initialPartyId);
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
  const [allocationsMap, setAllocationsMap] = useState({});
  const [rrnUtrNo, setRrnUtrNo] = useState('');
  const [receiptDoc, setReceiptDoc] = useState(null);
  const [receiptUploading, setReceiptUploading] = useState(false);
  const [udharSummary, setUdharSummary] = useState(null);
  const [loadingUdhar, setLoadingUdhar] = useState(false);
  const [supplierSummary, setSupplierSummary] = useState(null);
  const [loadingSupplier, setLoadingSupplier] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setMode(initialMode);
    setPartyId(initialPartyId || '');
    setSelectedBillId('');
    setPendingBills([]);
    setAllocationsMap({});
    setRrnUtrNo('');
    setReceiptDoc(null);
    setUdharSummary(null);
    setSupplierSummary(null);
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
  }, [open, initialMode, initialPartyId, accounts]);

  useEffect(() => {
    if (!open || mode === 'CONTRA' || !partyId) {
      setPendingBills([]);
      setSelectedBillId('');
      setUdharSummary(null);
      setSupplierSummary(null);
      return;
    }
    const partyType = mode === 'RECEIPT' ? 'CUSTOMER' : 'SUPPLIER';
    apiClient
      .get('/ledger/pending-bills', { params: { partyType, partyId } })
      .then(({ data }) => setPendingBills(data.bills || []))
      .catch(() => setPendingBills([]));

    if (mode === 'RECEIPT') {
      setSupplierSummary(null);
      setLoadingUdhar(true);
      apiClient
        .get(`/ledger/customers/${partyId}/udhar-summary`)
        .then(({ data }) => setUdharSummary(data))
        .catch(() => setUdharSummary(null))
        .finally(() => setLoadingUdhar(false));
    } else if (mode === 'PAYMENT') {
      setUdharSummary(null);
      setLoadingSupplier(true);
      apiClient
        .get(`/suppliers/${partyId}/ledger`)
        .then(({ data }) => setSupplierSummary(data))
        .catch(() => setSupplierSummary(null))
        .finally(() => setLoadingSupplier(false));
    } else {
      setUdharSummary(null);
      setSupplierSummary(null);
    }
  }, [open, mode, partyId]);

  if (!open) return null;

  function updateSplit(idx, patch) {
    setSplits((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const paidNow = splits.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    if (
      mode === 'RECEIPT' &&
      !isAdvance &&
      udharSummary &&
      paidNow > Number(udharSummary.total_pending_udhar || 0) + 0.01
    ) {
      setError(
        mr
          ? `जमा रक्कम (${formatINR(paidNow)}) एकूण थकित उधारापेक्षा (${formatINR(udharSummary.total_pending_udhar)}) जास्त असू शकत नाही.`
          : `Recovery amount (${formatINR(paidNow)}) cannot exceed total pending Udhar (${formatINR(udharSummary.total_pending_udhar)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'RECEIPT' && !isAdvance && splits.length === 1 && !selectedBillId) {
        const { data } = await apiClient.post('/ledger/udhar-recovery', {
          customer_id: partyId,
          amount: Number(splits[0].amount) || 0,
          payment_mode: splits[0].payment_mode,
          account_id: splits[0].account_id || undefined,
          payment_date: paymentDate,
          reference_number: splits[0].transaction_ref_no || undefined,
          notes: remarks,
        });
        pushToast({
          type: 'success',
          title: mr ? 'उधार रक्कम जमा झाली!' : 'Due Recovered!',
          message: mr
            ? `${formatINR(data.recovered_amount)} जमा • उर्वरित उधार: ${formatINR(data.remaining_udhar)}`
            : `Recovered ${formatINR(data.recovered_amount)} • Remaining Due: ${formatINR(data.remaining_udhar)}`,
        });
        window.dispatchEvent(new Event('cyclepro:data-updated'));
        onSaved?.();
        onClose();
        return;
      }

      const paymentType =
        mode === 'CONTRA' ? 'CONTRA' : mode === 'PAYMENT' ? 'PAYMENT' : isAdvance ? 'ADVANCE' : 'RECEIPT';

      const explicitAllocs =
        mode === 'PAYMENT'
          ? Object.entries(allocationsMap)
              .filter(([, v]) => v?.checked && Number(v.amount) > 0)
              .map(([purchaseId, v]) => ({ purchase_id: purchaseId, id: purchaseId, amount: Number(v.amount) }))
          : [];

      const payload = {
        payment_type: paymentType,
        party_type: mode === 'CONTRA' ? 'SELF_ACCOUNT' : mode === 'PAYMENT' ? 'SUPPLIER' : 'CUSTOMER',
        party_id: mode === 'CONTRA' ? undefined : partyId,
        reference_id: explicitAllocs.length === 0 ? selectedBillId || undefined : undefined,
        allocations: explicitAllocs.length > 0 ? explicitAllocs : undefined,
        rrn_utr_no: rrnUtrNo.trim() || undefined,
        receipt_doc_id: receiptDoc?.id || undefined,
        to_account_id: mode === 'CONTRA' ? toAccountId : undefined,
        payment_date: paymentDate,
        remarks,
        splits: splits.map((s) => ({
          account_id: s.account_id,
          payment_mode: s.payment_mode,
          amount: Number(s.amount) || 0,
          transaction_ref_no: s.transaction_ref_no || rrnUtrNo.trim() || undefined,
        })),
      };

      await apiClient.post('/ledger/payments', payload);
      pushToast({
        type: 'success',
        title: mr ? 'व्यवहार जतन झाला!' : 'Transaction Recorded!',
        message: mr ? `एकूण रक्कम: ${formatINR(paidNow)}` : `Recorded ${formatINR(paidNow)} successfully.`,
      });
      window.dispatchEvent(new Event('cyclepro:data-updated'));
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || (mr ? 'देयक नोंदवता आले नाही' : 'Failed to record payment'));
    } finally {
      setSubmitting(false);
    }
  }

  const totalSplitAmount = splits.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const previousUdhar = Number(udharSummary?.total_pending_udhar || 0);
  const remainingUdharLive = Math.max(0, previousUdhar - totalSplitAmount);
  const isOverpayingUdhar = mode === 'RECEIPT' && !isAdvance && udharSummary && totalSplitAmount > previousUdhar + 0.01;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-2xl text-xs"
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

          {mode === 'RECEIPT' && partyId && (
            <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase text-amber-800">
                    {mr ? 'पायरी १: एकूण मागील थकित उधार' : 'Step 1: Total Previous Pending Due'}
                  </p>
                  <p className="text-lg font-extrabold text-rose-700">
                    {loadingUdhar ? (mr ? 'लोड होत आहे...' : 'Loading...') : formatINR(previousUdhar)}
                  </p>
                </div>
                {previousUdhar > 0 && (
                  <button
                    type="button"
                    onClick={() => updateSplit(0, { amount: String(previousUdhar) })}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {mr ? 'पूर्ण रक्कम भरा' : 'Full Due'} ({formatINR(previousUdhar)})
                  </button>
                )}
              </div>

              {udharSummary?.pending_invoices?.length > 0 && (
                <div className="bg-white rounded-lg border border-amber-200 overflow-hidden">
                  <div className="px-2.5 py-1.5 bg-amber-100/60 text-[10px] font-bold uppercase text-amber-900">
                    {mr ? 'थकित बिले यादी (जुने बिल प्रथम)' : 'All Pending Bills (Oldest First)'}
                  </div>
                  <div className="max-h-32 overflow-y-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-2 py-1">{mr ? 'बिल क्र.' : 'Invoice #'}</th>
                          <th className="px-2 py-1">{mr ? 'तारीख' : 'Date'}</th>
                          <th className="px-2 py-1 text-right">{mr ? 'एकूण' : 'Total'}</th>
                          <th className="px-2 py-1 text-right">{mr ? 'जमा' : 'Paid'}</th>
                          <th className="px-2 py-1 text-right">{mr ? 'बाकी ₹' : 'Pending ₹'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {udharSummary.pending_invoices.map((inv) => (
                          <tr key={inv.id}>
                            <td className="px-2 py-1 font-mono font-semibold text-[#0F3D91]">{inv.invoice_number}</td>
                            <td className="px-2 py-1 text-slate-600">{formatIndianDate(inv.invoice_date)}</td>
                            <td className="px-2 py-1 text-right">{formatINR(inv.grand_total)}</td>
                            <td className="px-2 py-1 text-right text-emerald-700">{formatINR(inv.paid_amount)}</td>
                            <td className="px-2 py-1 text-right font-bold text-rose-700">{formatINR(inv.pending_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {udharSummary?.recent_recoveries?.length > 0 && (
                <div className="text-[11px] text-slate-600 flex flex-wrap gap-2 items-center">
                  <span className="font-semibold text-slate-700">
                    {mr ? 'मागील जमा नोंदी:' : 'Recent Recoveries:'}
                  </span>
                  {udharSummary.recent_recoveries.slice(0, 3).map((rec) => (
                    <span key={rec.id} className="rounded bg-white border border-slate-200 px-2 py-0.5 font-mono">
                      {formatIndianDate(rec.payment_date)} • {formatINR(rec.amount)} ({rec.payment_mode})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {mode === 'PAYMENT' && partyId && (
            <div className="sm:col-span-2 rounded-xl border border-blue-200 bg-blue-50/60 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1 min-w-0 text-xs">
                  <div className="rounded-lg bg-white border border-blue-100 px-2.5 py-1.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">
                      {mr ? 'प्रारंभिक बाकी' : 'Opening Balance'}
                    </p>
                    <p className="font-bold text-slate-900">
                      {loadingSupplier ? '...' : formatINR(supplierSummary?.opening_balance || 0)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-blue-100 px-2.5 py-1.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">
                      {mr ? 'एकूण खरेदी बिल' : 'Total Billed'}
                    </p>
                    <p className="font-bold text-slate-900">
                      {loadingSupplier ? '...' : formatINR(supplierSummary?.total_billed || 0)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-blue-100 px-2.5 py-1.5">
                    <p className="text-[10px] font-bold uppercase text-slate-500">
                      {mr ? 'आधी दिलेले' : 'Already Paid'}
                    </p>
                    <p className="font-bold text-emerald-700">
                      {loadingSupplier ? '...' : formatINR(supplierSummary?.total_paid || 0)}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-rose-200 px-2.5 py-1.5">
                    <p className="text-[10px] font-bold uppercase text-rose-700">
                      {mr ? 'आधीची बाकी (देणे)' : 'Current Pending Due'}
                    </p>
                    <p className="text-sm font-extrabold text-rose-700">
                      {loadingSupplier
                        ? '...'
                        : Number(supplierSummary?.current_due || 0) < 0
                          ? `${formatINR(Math.abs(supplierSummary.current_due))} (Adv. Credit)`
                          : formatINR(supplierSummary?.current_due || 0)}
                    </p>
                  </div>
                </div>
                {Number(supplierSummary?.current_due || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => updateSplit(0, { amount: String(supplierSummary.current_due) })}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0c3176] cursor-pointer shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {mr ? 'पूर्ण बाकी भरा' : 'Pay Full Due'} ({formatINR(supplierSummary.current_due)})
                  </button>
                )}
              </div>

              {supplierSummary?.history?.length > 0 && (
                <div className="bg-white rounded-lg border border-blue-200 overflow-hidden">
                  <div className="px-2.5 py-1.5 bg-blue-100/60 text-[10px] font-bold uppercase text-[#0F3D91]">
                    {mr ? 'पुरवठादार खरेदी व पेमेंट इतिहास' : 'Supplier Purchase & Payment History'}
                  </div>
                  <div className="max-h-36 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-2 py-1">{mr ? 'तारीख' : 'Date'}</th>
                          <th className="px-2 py-1">{mr ? 'संदर्भ' : 'Ref / Voucher'}</th>
                          <th className="px-2 py-1">{mr ? 'पद्धत' : 'Mode'}</th>
                          <th className="px-2 py-1 text-right">{mr ? 'बिल ₹' : 'Billed'}</th>
                          <th className="px-2 py-1 text-right">{mr ? 'दिलेले ₹' : 'Paid'}</th>
                          <th className="px-2 py-1 text-right">{mr ? 'बाकी ₹' : 'Running Bal'}</th>
                          <th className="px-2 py-1">{mr ? 'नोंद' : 'Remarks'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {supplierSummary.history.map((h) => (
                          <tr
                            key={`${h.entry_type}-${h.id}`}
                            className={h.entry_type === 'OPENING_BALANCE' ? 'bg-amber-50/70 font-medium' : ''}
                          >
                            <td className="px-2 py-1 whitespace-nowrap text-slate-600">
                              {h.date ? formatIndianDate(h.date) : '—'}
                            </td>
                            <td className="px-2 py-1 font-mono font-semibold text-[#0F3D91]">{h.reference_no}</td>
                            <td className="px-2 py-1 text-slate-600">{h.payment_mode}</td>
                            <td className="px-2 py-1 text-right">{h.billed_amount > 0 ? formatINR(h.billed_amount) : '—'}</td>
                            <td className="px-2 py-1 text-right text-emerald-700 font-semibold">{h.paid_amount > 0 ? formatINR(h.paid_amount) : '—'}</td>
                            <td className="px-2 py-1 text-right font-bold text-slate-900">{formatINR(h.running_balance)}</td>
                            <td className="px-2 py-1 text-slate-500 truncate max-w-[140px]">{h.remarks || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'PAYMENT' && pendingBills.length > 0 && (
            <div className="sm:col-span-2 rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-800 text-xs">
                  {mr ? 'बिलानुसार रक्कम वाटप (ऐच्छिक)' : 'Bill-Wise Allocation (Select Exact Bills to Settle)'}
                </label>
                <span className="text-[11px] font-semibold text-[#0F3D91]">
                  Allocated:{' '}
                  {formatINR(
                    Object.values(allocationsMap).reduce(
                      (s, v) => s + (v?.checked ? Number(v.amount) || 0 : 0),
                      0
                    )
                  )}
                </span>
              </div>
              <div className="max-h-40 overflow-y-auto rounded-lg border border-blue-100 bg-white divide-y divide-slate-100">
                {pendingBills.map((b) => {
                  const row = allocationsMap[b.id] || { checked: false, amount: String(b.balance_amount) };
                  return (
                    <div key={b.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={Boolean(row.checked)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setAllocationsMap((prev) => {
                              const next = {
                                ...prev,
                                [b.id]: {
                                  checked,
                                  amount: prev[b.id]?.amount || String(b.balance_amount),
                                },
                              };
                              const allocSum = Object.values(next).reduce(
                                (s, v) => s + (v?.checked ? Number(v.amount) || 0 : 0),
                                0
                              );
                              if (!splitMode && allocSum > 0) {
                                updateSplit(0, { amount: String(allocSum) });
                              }
                              return next;
                            });
                          }}
                        />
                        <span className="font-bold text-slate-800 truncate">
                          {b.supplier_inv_no || b.bill_no}
                        </span>
                        <span className="text-slate-500 shrink-0">({formatIndianDate(b.bill_date)})</span>
                        <span className="text-rose-700 font-semibold shrink-0">
                          Due: {formatINR(b.balance_amount)}
                        </span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={Number(b.balance_amount)}
                        step="0.01"
                        disabled={!row.checked}
                        value={row.amount}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAllocationsMap((prev) => {
                            const next = {
                              ...prev,
                              [b.id]: { checked: true, amount: val },
                            };
                            const allocSum = Object.values(next).reduce(
                              (s, v) => s + (v?.checked ? Number(v.amount) || 0 : 0),
                              0
                            );
                            if (!splitMode && allocSum > 0) {
                              updateSplit(0, { amount: String(allocSum) });
                            }
                            return next;
                          });
                        }}
                        className="w-24 rounded border border-slate-300 px-2 py-1 text-right text-xs disabled:bg-slate-100"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {mode === 'PAYMENT' && (
            <>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {mr ? 'RRN / UTR क्रमांक' : 'RRN / UTR No. (UPI / NEFT / RTGS)'}
                </label>
                <input
                  type="text"
                  value={rrnUtrNo}
                  onChange={(e) => setRrnUtrNo(e.target.value)}
                  placeholder="e.g. 412345678901"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {mr ? 'पेमेंट पावती / स्क्रीनशॉट' : 'Payment Receipt / Screenshot (JPG/PNG/PDF)'}
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {receiptUploading
                      ? 'Uploading...'
                      : receiptDoc
                      ? receiptDoc.file_name.slice(0, 20)
                      : 'Attach Receipt'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={async (e) => {
                        const rawFile = e.target.files?.[0];
                        if (!rawFile) return;
                        setReceiptUploading(true);
                        setError('');
                        try {
                          const processed = await compressImageIfNeeded(rawFile);
                          const fd = new FormData();
                          fd.append('file', processed);
                          fd.append('doc_type', 'PAYMENT_RECEIPT');
                          if (partyId) fd.append('supplier_id', partyId);
                          const { data } = await apiClient.post('/suppliers/docs/upload', fd, {
                            headers: { 'Content-Type': 'multipart/form-data' },
                          });
                          setReceiptDoc(data.doc);
                        } catch (err) {
                          setError(err.response?.data?.error || 'Failed to upload receipt');
                        } finally {
                          setReceiptUploading(false);
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                  {receiptDoc && (
                    <button
                      type="button"
                      onClick={() => setReceiptDoc(null)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" /> Clear
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {mode !== 'CONTRA' && mode !== 'PAYMENT' && pendingBills.length > 0 && (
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

        {/* Prominent Paying / Receiving Amount Input */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <label htmlFor="modal-primary-paying-amount" className="block text-xs font-bold text-slate-800">
              {mode === 'RECEIPT'
                ? (mr ? 'जमा होणारी रक्कम (₹) *' : 'Receiving Amount (₹) *')
                : mode === 'PAYMENT'
                  ? (mr ? 'देय रक्कम / Paying Amount (₹) *' : 'Paying Amount (₹) *')
                  : (mr ? 'हस्तांतरण रक्कम (₹) *' : 'Transfer Amount (₹) *')}
            </label>
            <p className="text-[11px] text-slate-500">
              {splitMode
                ? (mr ? 'विभागलेल्या रकमेची एकूण बेरीज खालील खात्यांतून घेतली आहे' : 'Auto-summed from split payment rows below')
                : (mr ? 'खालील देयक खात्याशी थेट जोडलेले' : 'Synced directly with the payment account below')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">₹</span>
              <input
                id="modal-primary-paying-amount"
                type="number"
                min={0.01}
                step="0.01"
                readOnly={splitMode}
                value={splitMode ? (totalSplitAmount > 0 ? String(totalSplitAmount) : '') : splits[0]?.amount ?? ''}
                onChange={(e) => {
                  if (!splitMode) {
                    updateSplit(0, { amount: e.target.value.replace(/^0+(?=\d)/, '') });
                  }
                }}
                placeholder="0.00"
                className="w-44 rounded-lg border-2 border-[#0F3D91]/40 bg-white pl-7 pr-3 py-2 text-base font-extrabold text-right text-[#0F3D91] focus:border-[#0F3D91] focus:outline-none"
              />
            </div>
            {mode === 'PAYMENT' && Number(supplierSummary?.current_due || 0) > 0 && (
              <button
                type="button"
                onClick={() => updateSplit(0, { amount: String(supplierSummary.current_due) })}
                className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-2 text-[11px] font-bold text-[#0F3D91] hover:bg-blue-100 cursor-pointer whitespace-nowrap"
              >
                {mr ? 'पूर्ण बाकी' : 'Full Due'}
              </button>
            )}
          </div>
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

        <div className="sticky bottom-0 bg-white border-t border-slate-200 pt-3 pb-1 -mx-5 px-5 z-10 space-y-2.5">
          {mode === 'RECEIPT' && partyId && udharSummary && (
            <div
              className={`rounded-xl border px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                isOverpayingUdhar
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              }`}
            >
              <span className="font-semibold">
                {mr ? 'पायरी २: थेट उधार हिशोब' : 'Step 2: Live Due Calculation'}
              </span>
              <span className="font-mono font-bold">
                {mr ? 'मागील उधार' : 'Previous'} ({formatINR(previousUdhar)}) − {mr ? 'आता जमा' : 'Paid Now'} ({formatINR(totalSplitAmount)}) ={' '}
                <span className={remainingUdharLive > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                  {mr ? 'उर्वरित' : 'Remaining'} ({formatINR(remainingUdharLive)})
                </span>
              </span>
            </div>
          )}

          {mode === 'PAYMENT' && partyId && supplierSummary && (() => {
            const prevDue = Number(supplierSummary.current_due || 0);
            const remainingAfter = Number((prevDue - totalSplitAmount).toFixed(2));
            const isAdvanceCredit = remainingAfter < 0;
            return (
              <div
                className={`rounded-xl border px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                  isAdvanceCredit
                    ? 'border-blue-300 bg-blue-50 text-blue-950'
                    : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                }`}
              >
                <span className="font-semibold">
                  {mr ? 'उर्वरित शिल्लक (पेमेंटनंतर)' : 'Remaining Balance After Payment'}
                </span>
                <span className="font-mono font-bold">
                  {mr ? 'आधीची बाकी' : 'Due'} ({formatINR(prevDue)}) − {mr ? 'आता पेमेंट' : 'Paying'} ({formatINR(totalSplitAmount)}) ={' '}
                  {isAdvanceCredit ? (
                    <span className="text-[#0F3D91]">
                      {mr ? 'पुरवठादाराकडे आगाऊ जमा:' : 'Advance Credit with Supplier:'} {formatINR(Math.abs(remainingAfter))}
                    </span>
                  ) : (
                    <span className={remainingAfter > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                      {mr ? 'उर्वरित बाकी:' : 'Remaining Due:'} {formatINR(remainingAfter)}
                    </span>
                  )}
                </span>
              </div>
            );
          })()}

          <div className="flex items-center justify-between">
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
                {submitting
                  ? (mr ? 'जतन होत आहे...' : 'Saving...')
                  : mode === 'PAYMENT'
                    ? (mr ? 'पेमेंट जतन करा' : 'Save Payment')
                    : (mr ? 'व्यवहार जतन करा' : 'Save Transaction')}
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
