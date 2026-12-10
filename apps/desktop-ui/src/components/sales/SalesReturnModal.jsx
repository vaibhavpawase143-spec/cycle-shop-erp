import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, RotateCcw, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR } from '../../utils/formatters';
import { sanitizeNumericInput } from '../../utils/numericInput';
import { useLanguage } from '../../i18n/LanguageContext';
import { SALES_STRINGS } from '../../i18n/salesStrings';

export default function SalesReturnModal({ open, onClose, invoiceId, onSaved }) {
  const { language } = useLanguage();
  const s = SALES_STRINGS[language] || SALES_STRINGS.en;
  const [loading, setLoading] = useState(true);
  const [invoice, setInvoice] = useState(null);
  const [cycleUnitId, setCycleUnitId] = useState('');
  const [condition, setCondition] = useState('GOOD');
  const [returnType, setReturnType] = useState('REFUND');
  const [refundMode, setRefundMode] = useState('CASH');
  const [refundAmount, setRefundAmount] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !invoiceId) return;
    setError('');
    setLoading(true);
    apiClient
      .get(`/sales/invoices/${invoiceId}`)
      .then(({ data }) => {
        const inv = data.invoice;
        setInvoice(inv);
        const activeItems = (inv.items || []).filter((it) => it.is_active !== false);
        setCycleUnitId(activeItems[0]?.cycle_unit_id || '');
        if (activeItems[0]) {
          setRefundAmount(String(activeItems[0].line_total || ''));
        }
      })
      .catch(() => setInvoice(null))
      .finally(() => setLoading(false));
  }, [open, invoiceId]);

  if (!open) return null;

  const activeItems = (invoice?.items || []).filter((it) => it.is_active !== false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!cycleUnitId || !reason.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      await apiClient.post('/sales/returns', {
        original_invoice_id: invoiceId,
        cycle_unit_id: cycleUnitId,
        condition,
        return_type: returnType,
        refund_mode: refundMode,
        refund_amount: refundAmount !== '' ? Number(refundAmount) : undefined,
        reason: reason.trim(),
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to process sales return');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-2xl text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">
              {language === 'mr' ? 'विक्री परतावा आणि बदल' : 'Sales Return & Exchange'} — {invoice?.invoice_no || '...'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <p className="text-center text-slate-500 py-8">{language === 'mr' ? 'पावतीतील वस्तू लोड होत आहेत...' : 'Loading invoice items...'}</p>
        ) : activeItems.length === 0 ? (
          <div className="text-center py-6 text-slate-500">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto mb-2" />
            {language === 'mr' ? 'या पावतीतील सर्व सायकल नग आधीच परत केलेले किंवा रद्द केलेले आहेत.' : 'All cycle units on this invoice have already been returned or cancelled.'}
          </div>
        ) : (
          <>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{language === 'mr' ? 'सायकल नग निवडा (फ्रेम क्रमांक) *' : 'Select Cycle Unit (Frame No.) *'}</label>
              <select
                required
                value={cycleUnitId}
                onChange={(e) => {
                  setCycleUnitId(e.target.value);
                  const found = activeItems.find((i) => i.cycle_unit_id === e.target.value);
                  if (found) setRefundAmount(String(found.line_total));
                }}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
              >
                {activeItems.map((it) => (
                  <option key={it.cycle_unit_id} value={it.cycle_unit_id}>
                    {it.frame_number_snapshot} — {it.model_name} ({formatINR(it.line_total)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{language === 'mr' ? 'तपासणी स्थिती' : 'Inspection Condition'}</label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="GOOD">{language === 'mr' ? 'चांगली (साठ्यात परत)' : 'GOOD (Return to Stock)'}</option>
                  <option value="DAMAGED">{language === 'mr' ? 'नुकसानग्रस्त (नुकसानग्रस्त नोंदवा)' : 'DAMAGED (Mark Damaged)'}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{language === 'mr' ? 'फेड प्रकार' : 'Settlement Type'}</label>
                <select
                  value={returnType}
                  onChange={(e) => setReturnType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="REFUND">{language === 'mr' ? 'थेट परतावा (रोख/UPI)' : 'Direct Refund (Cash/UPI)'}</option>
                  <option value="CREDIT_NOTE">{language === 'mr' ? 'क्रेडिट नोट (उधार/आगाऊ कमी)' : 'Credit Note (Reduce Udhar / Advance)'}</option>
                  <option value="EXCHANGE">{language === 'mr' ? 'दुसऱ्या सायकलशी बदल' : 'Exchange for Another Cycle'}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{language === 'mr' ? 'परतावा / क्रेडिट रक्कम (₹)' : 'Refund / Credit Amount (₹)'}</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(sanitizeNumericInput(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-semibold"
                />
              </div>
              {returnType === 'REFUND' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">{language === 'mr' ? 'परतावा देय माध्यम' : 'Refund Payout Mode'}</label>
                  <select
                    value={refundMode}
                    onChange={(e) => setRefundMode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                  >
                    <option value="CASH">{language === 'mr' ? 'रोख' : 'Cash'}</option>
                    <option value="UPI">UPI</option>
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{language === 'mr' ? 'परताव्याचे कारण *' : 'Return Reason *'}</label>
              <textarea
                required
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={language === 'mr' ? 'उदा. फ्रेमचा आकार बदल / बॅटरी खराबी / ग्राहक परतावा' : 'e.g. Frame size exchange / Battery fault / Customer return'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-3.5 py-1.5 font-semibold text-slate-700 cursor-pointer">
                {language === 'mr' ? 'रद्द करा' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                {submitting ? (language === 'mr' ? 'प्रक्रिया होत आहे...' : 'Processing...') : (language === 'mr' ? 'परतावा निश्चित करा' : 'Confirm Return')}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
