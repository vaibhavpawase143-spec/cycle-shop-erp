import { useEffect, useState } from 'react';
import { AlertCircle, Bike, CheckCircle2, Printer, RotateCcw, Truck, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';

export default function PurchaseDetailModal({ open, onClose, purchaseId, onChanged }) {
  const [loading, setLoading] = useState(true);
  const [purchase, setPurchase] = useState(null);

  const [podStatus, setPodStatus] = useState('PENDING');
  const [podDate, setPodDate] = useState('');
  const [savingPod, setSavingPod] = useState(false);

  const [returnUnitId, setReturnUnitId] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [returnAmount, setReturnAmount] = useState('');
  const [creditNoteNo, setCreditNoteNo] = useState('');
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  async function loadPurchase() {
    if (!purchaseId) return;
    setLoading(true);
    try {
      const { data } = await apiClient.get(`/purchases/${purchaseId}`);
      const p = data.purchase;
      setPurchase(p);
      setPodStatus(p.transport?.pod_status || 'PENDING');
      setPodDate(p.transport?.pod_date ? String(p.transport.pod_date).slice(0, 10) : '');
      const avail = (p.units || []).find((u) => u.status === 'AVAILABLE');
      setReturnUnitId(avail?.id || '');
      if (avail && avail.purchase_price !== null) {
        setReturnAmount(String(Number(avail.purchase_price) + Number(avail.gst_amount || 0)));
      }
    } catch (_err) {
      setPurchase(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open && purchaseId) {
      setFeedback({ type: '', text: '' });
      loadPurchase();
    }
  }, [open, purchaseId]);

  if (!open) return null;

  async function handleUpdatePod() {
    setSavingPod(true);
    setFeedback({ type: '', text: '' });
    try {
      await apiClient.patch(`/purchases/${purchaseId}/pod`, {
        pod_status: podStatus,
        pod_date: podDate || null,
      });
      setFeedback({ type: 'success', text: 'Transport POD status updated.' });
      await loadPurchase();
      onChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Failed to update POD' });
    } finally {
      setSavingPod(false);
    }
  }

  async function handleCreateReturn(e) {
    e.preventDefault();
    if (!returnUnitId || !returnReason.trim()) return;
    setSubmittingReturn(true);
    setFeedback({ type: '', text: '' });
    try {
      await apiClient.post(`/purchases/${purchaseId}/returns`, {
        cycle_unit_id: returnUnitId,
        reason: returnReason.trim(),
        return_amount: returnAmount !== '' ? Number(returnAmount) : undefined,
        credit_note_no: creditNoteNo.trim() || undefined,
      });
      setReturnReason('');
      setCreditNoteNo('');
      setFeedback({ type: 'success', text: 'Purchase Return & Credit Note recorded.' });
      await loadPurchase();
      onChanged?.();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Return failed' });
    } finally {
      setSubmittingReturn(false);
    }
  }

  const availableUnits = (purchase?.units || []).filter((u) => u.status === 'AVAILABLE');

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Purchase Bill: {purchase?.internal_pur_no || '...'}
            </h3>
            <p className="text-xs text-slate-500">
              {purchase?.supplier_name} &bull; Supplier Inv: {purchase?.supplier_invoice_no} &bull;{' '}
              {formatIndianDate(purchase?.invoice_date)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button type="button" onClick={onClose} className="p-1.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {feedback.text && (
            <div
              className={`flex items-center gap-2 rounded-lg border p-3 ${
                feedback.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              <span>{feedback.text}</span>
            </div>
          )}

          {loading ? (
            <p className="text-center text-slate-500 py-10">Loading purchase breakdown...</p>
          ) : !purchase ? (
            <p className="text-center text-red-600 py-10">Purchase bill not found.</p>
          ) : (
            <>
              {/* Invoice & Tax Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-[11px] text-slate-500">Grand Total</p>
                  <p className="text-sm font-bold text-slate-900">
                    {purchase.price_restricted ? 'Masked' : formatINR(purchase.grand_total)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-[11px] text-slate-500">GST (CGST+SGST / IGST)</p>
                  <p className="text-sm font-bold text-slate-900">
                    {purchase.price_restricted
                      ? 'Masked'
                      : formatINR(Number(purchase.cgst_amount || 0) + Number(purchase.sgst_amount || 0) + Number(purchase.igst_amount || 0))}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 p-3">
                  <p className="text-[11px] text-slate-500">Paid Amount</p>
                  <p className="text-sm font-bold text-emerald-700">
                    {purchase.price_restricted ? 'Masked' : formatINR(purchase.paid_amount)}
                  </p>
                </div>
                <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                  <p className="text-[11px] text-[#0F3D91] font-semibold">Balance ({purchase.status})</p>
                  <p className="text-sm font-bold text-[#0F3D91]">
                    {purchase.price_restricted ? 'Masked' : formatINR(purchase.balance_amount)}
                  </p>
                </div>
              </div>

              {/* Line Items Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                    <tr>
                      <th className="py-2 px-3">Model &amp; Variant</th>
                      <th className="py-2 px-3">HSN</th>
                      <th className="py-2 px-3 text-right">Invoiced</th>
                      <th className="py-2 px-3 text-right">Received</th>
                      <th className="py-2 px-3 text-right">Short</th>
                      <th className="py-2 px-3 text-right">Rate</th>
                      <th className="py-2 px-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(purchase.items || []).map((it) => (
                      <tr key={it.id}>
                        <td className="py-2 px-3">
                          <p className="font-semibold text-slate-900">{it.model_name}</p>
                          <p className="text-[11px] text-slate-500">{it.brand_name} &bull; {it.sku} ({it.size} / {it.color})</p>
                        </td>
                        <td className="py-2 px-3 font-mono">{it.hsn_code}</td>
                        <td className="py-2 px-3 text-right">{it.invoiced_qty}</td>
                        <td className="py-2 px-3 text-right font-semibold">{it.received_qty}</td>
                        <td className="py-2 px-3 text-right">
                          {it.short_qty > 0 ? (
                            <span className="rounded bg-amber-50 text-amber-800 px-1.5 py-0.5 font-bold">
                              {it.short_qty} Short
                            </span>
                          ) : (
                            '0'
                          )}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {purchase.price_restricted ? 'Masked' : formatINR(it.purchase_rate)}
                        </td>
                        <td className="py-2 px-3 text-right font-bold">
                          {purchase.price_restricted ? 'Masked' : formatINR(it.line_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Transport POD Tracker */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-[#0F3D91]" />
                    Transport &amp; POD Status
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    {purchase.transport?.transporter_name || 'No transporter'} &bull; GCN/LR:{' '}
                    {purchase.transport?.gr_rr_gcn_no || purchase.transport?.lr_gr_number || '—'} &bull; Vehicle:{' '}
                    {purchase.transport?.vehicle_no || purchase.transport?.vehicle_number || '—'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={podStatus}
                    onChange={(e) => setPodStatus(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="RECEIVED">RECEIVED</option>
                    <option value="DISPUTED">DISPUTED</option>
                  </select>
                  <input
                    type="date"
                    value={podDate}
                    onChange={(e) => setPodDate(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                  <button
                    type="button"
                    disabled={savingPod}
                    onClick={handleUpdatePod}
                    className="rounded-lg bg-[#0F3D91] px-3 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                  >
                    {savingPod ? 'Saving...' : 'Update POD'}
                  </button>
                </div>
              </div>

              {/* Registered Cycle Units (Frames) */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Bike className="w-4 h-4 text-[#0F3D91]" />
                  Registered Cycle Frame Numbers ({purchase.units?.length || 0})
                </h4>
                {(purchase.units || []).length === 0 ? (
                  <p className="text-slate-500">No individual frame numbers registered with this purchase bill yet.</p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[11px]">
                        <tr>
                          <th className="py-2 px-3">Frame No.</th>
                          <th className="py-2 px-3">Model / SKU</th>
                          <th className="py-2 px-3">E-Cycle Serials</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Landing Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {purchase.units.map((u) => (
                          <tr key={u.id}>
                            <td className="py-2 px-3 font-mono font-semibold">{u.frame_number}</td>
                            <td className="py-2 px-3">{u.model_name} ({u.sku})</td>
                            <td className="py-2 px-3 text-[11px] text-slate-500">
                              {u.battery_no ? `Bat: ${u.battery_no} ` : ''}
                              {u.motor_no ? `• Mot: ${u.motor_no}` : '—'}
                            </td>
                            <td className="py-2 px-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  u.status === 'AVAILABLE'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : u.status === 'RETURNED'
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-blue-50 text-[#0F3D91]'
                                }`}
                              >
                                {u.status}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-right font-semibold">
                              {purchase.price_restricted ? 'Masked' : formatINR(u.landing_cost)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Create Purchase Return / Credit Note */}
              {availableUnits.length > 0 && (
                <form onSubmit={handleCreateReturn} className="rounded-xl border border-amber-200 bg-amber-50/30 p-4 space-y-3">
                  <h4 className="font-bold text-amber-900 flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4" />
                    Create Purchase Return / Credit Note
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <select
                      required
                      value={returnUnitId}
                      onChange={(e) => {
                        setReturnUnitId(e.target.value);
                        const u = availableUnits.find((item) => item.id === e.target.value);
                        if (u && u.purchase_price !== null) {
                          setReturnAmount(String(Number(u.purchase_price) + Number(u.gst_amount || 0)));
                        }
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      {availableUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.frame_number} ({u.model_name})
                        </option>
                      ))}
                    </select>
                    <input
                      value={creditNoteNo}
                      onChange={(e) => setCreditNoteNo(e.target.value)}
                      placeholder="Credit Note # (auto if blank)"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={returnAmount}
                      onChange={(e) => setReturnAmount(e.target.value.replace(/^0+(?=\d)/, ''))}
                      placeholder="Return Amount ₹"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <input
                      required
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="Reason (Damaged / Wrong Spec)"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingReturn}
                      className="rounded-lg bg-amber-700 px-4 py-1.5 font-semibold text-white hover:bg-amber-800 cursor-pointer"
                    >
                      {submittingReturn ? 'Processing...' : 'Confirm Return & Issue Credit Note'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
