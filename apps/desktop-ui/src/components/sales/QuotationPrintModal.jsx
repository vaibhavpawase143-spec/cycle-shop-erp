import { useEffect } from 'react';
import { Printer, X } from 'lucide-react';
import { formatINR, formatIndianDate } from '../../utils/formatters';
import { useLanguage } from '../../i18n/LanguageContext';

export default function QuotationPrintModal({
  open,
  onClose,
  data,
  activeShop,
  autoPrint = false,
}) {
  const { language } = useLanguage();
  const isMr = language === 'mr';

  useEffect(() => {
    if (!open || !data || !autoPrint) return undefined;
    const timer = setTimeout(() => {
      window.print();
    }, 180);
    return () => clearTimeout(timer);
  }, [open, data, autoPrint]);

  if (!open || !data) return null;

  const docNo = data.estimate_no || data.quotation_no || 'EST-001';
  const docDate = data.estimate_date || data.quotation_date || data.created_at;
  const validUntil = data.valid_until || null;
  const shopName = data.firm_trade_name || data.firm_legal_name || data.shop_name || activeShop?.name || 'CyclePro Shop';
  const shopAddress = [
    data.firm_address || data.shop_address || activeShop?.address,
    data.shop_city || activeShop?.city,
    data.shop_state || activeShop?.state,
    data.shop_pincode || activeShop?.pincode,
  ]
    .filter(Boolean)
    .join(', ');
  const shopPhone = data.shop_phone || activeShop?.phone || '';
  const shopGstin = data.firm_gstin || data.shop_gstin || activeShop?.gstin || '';
  const logoUrl = data.shop_logo_url || activeShop?.logo_url || '';

  const rawItems = Array.isArray(data.items)
    ? data.items
    : Array.isArray(data.items_json)
    ? data.items_json
    : [];

  const subtotal = Number(data.subtotal || 0);
  const discountAmount = Number(data.discount_amount || 0);
  const taxAmount = Number(data.tax_amount || data.gst_amount || 0);
  const grandTotal = Number(data.grand_total || 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4 quotation-print-backdrop"
      onClick={onClose}
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #quotation-print-sheet,
          #quotation-print-sheet * {
            visibility: visible !important;
          }
          #quotation-print-sheet {
            position: fixed !important;
            inset: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 16mm !important;
            background: #ffffff !important;
            box-shadow: none !important;
            border: none !important;
            z-index: 99999 !important;
          }
          .quotation-no-print {
            display: none !important;
          }
        }
      `}</style>

      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="quotation-no-print px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <h3 className="text-sm font-bold text-slate-900">
            {isMr ? 'कच्चे बिल / कोटेशन प्रिव्ह्यू' : 'Quotation / Estimation Preview'} — {docNo}
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              {isMr ? 'कोटेशन प्रिंट करा' : 'Print Quotation'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              {isMr ? 'बंद करा' : 'Close'}
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-5 bg-slate-100/70">
          <div
            id="quotation-print-sheet"
            className="bg-white border border-slate-300 rounded-lg p-6 text-xs text-slate-900 space-y-5 shadow-sm"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b-2 border-[#0F3D91] pb-4">
              <div className="flex items-start gap-3">
                {logoUrl && (
                  <img
                    src={logoUrl}
                    alt={shopName}
                    className="w-14 h-14 object-contain rounded border border-slate-200"
                  />
                )}
                <div>
                  <h2 className="text-lg font-extrabold text-[#0F3D91] uppercase tracking-tight">
                    {shopName}
                  </h2>
                  {shopAddress && <p className="text-slate-600 mt-0.5 max-w-md">{shopAddress}</p>}
                  <div className="flex flex-wrap gap-3 mt-1 text-slate-700">
                    {shopPhone && (
                      <span>
                        <strong>{isMr ? 'मोबाईल:' : 'Mobile:'}</strong> {shopPhone}
                      </span>
                    )}
                    {shopGstin && (
                      <span>
                        <strong>GSTIN:</strong> <span className="font-mono">{shopGstin}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="inline-block rounded bg-[#0F3D91] text-white px-3 py-1 text-[11px] font-bold tracking-wide">
                  {isMr ? 'कच्चे बिल / कोटेशन' : 'QUOTATION / ESTIMATION'}
                </span>
                <p className="font-mono font-bold text-sm text-slate-900 mt-2">{docNo}</p>
                <p className="text-slate-600 mt-0.5">
                  {isMr ? 'दिनांक:' : 'Date:'} {docDate ? formatIndianDate(docDate) : '—'}
                </p>
                {validUntil && (
                  <p className="text-slate-600">
                    {isMr ? 'वैध दिनांक:' : 'Valid Until:'} {formatIndianDate(validUntil)}
                  </p>
                )}
              </div>
            </div>

            {/* Customer Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 rounded-lg p-3 border border-slate-200">
              <div>
                <p className="text-[10px] font-bold uppercase text-slate-500">
                  {isMr ? 'ग्राहक तपशील (Customer)' : 'Customer Details'}
                </p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">
                  {data.customer_name || (isMr ? 'रोख ग्राहक' : 'Walk-in Customer')}
                </p>
                {data.customer_mobile && (
                  <p className="text-slate-700 font-mono">{data.customer_mobile}</p>
                )}
                {(data.customer_address || data.customer_city) && (
                  <p className="text-slate-600">
                    {[data.customer_address, data.customer_city].filter(Boolean).join(', ')}
                  </p>
                )}
              </div>
              <div className="sm:text-right">
                <p className="text-[10px] font-bold uppercase text-slate-500">
                  {isMr ? 'स्थिती' : 'Status'}
                </p>
                <p className="font-bold text-indigo-700 mt-0.5">{data.status || 'OPEN'}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {isMr
                    ? 'ही कर पावती नाही (केवळ अंदाजपत्रक / कोटेशन)'
                    : 'Not a Tax Invoice — Estimate / Quotation Only'}
                </p>
              </div>
            </div>

            {/* Items Table */}
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-700 uppercase text-[10px]">
                  <th className="border border-slate-300 px-2.5 py-2 text-center w-10">#</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">
                    {isMr ? 'सायकल मॉडेल / तपशील' : 'Cycle Model / Description'}
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">
                    {isMr ? 'फ्रेम नं.' : 'Frame No.'}
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-center">
                    {isMr ? 'नग' : 'Qty'}
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">
                    {isMr ? 'दर (₹)' : 'Rate (₹)'}
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">
                    {isMr ? 'सूट' : 'Disc'}
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">
                    {isMr ? 'GST %' : 'GST %'}
                  </th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">
                    {isMr ? 'एकूण (₹)' : 'Total (₹)'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rawItems.map((it, idx) => {
                  const qty = Number(it.qty || 1);
                  const rate = Number(it.unit_price ?? it.selling_price ?? 0);
                  const disc = Number(it.discount || 0);
                  const gstRate = Number(it.gst_rate || 0);
                  const lineTotal =
                    it.line_total != null
                      ? Number(it.line_total)
                      : Math.max(0, rate * qty - disc);
                  const desc =
                    it.description ||
                    [it.brand_name, it.model_name].filter(Boolean).join(' ') ||
                    it.sku ||
                    'Cycle';
                  return (
                    <tr key={it.id || idx}>
                      <td className="border border-slate-300 px-2.5 py-2 text-center">{idx + 1}</td>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold">
                        {desc}
                        {it.color ? ` (${it.color})` : ''}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 font-mono text-[11px]">
                        {it.frame_number || '—'}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-center">{qty}</td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right">{formatINR(rate)}</td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right">
                        {disc > 0 ? formatINR(disc) : '—'}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right">{gstRate}%</td>
                      <td className="border border-slate-300 px-2.5 py-2 text-right font-bold">
                        {formatINR(lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Totals & Notes */}
            <div className="flex flex-col sm:flex-row justify-between gap-4 pt-2">
              <div className="flex-1 space-y-2 text-[11px] text-slate-600">
                {data.notes && (
                  <p>
                    <strong className="text-slate-800">{isMr ? 'टीप:' : 'Notes:'}</strong> {data.notes}
                  </p>
                )}
                <p>
                  <strong>{isMr ? 'अटी व शर्ती:' : 'Terms:'}</strong>{' '}
                  {isMr
                    ? 'किंमती व स्टॉक उपलब्धता कोटेशन वैधतेनुसार बदलू शकतात.'
                    : 'Prices and stock availability are subject to confirmation at the time of final billing.'}
                </p>
              </div>
              <div className="w-full sm:w-64 space-y-1.5 border border-slate-200 rounded-lg p-3 bg-slate-50">
                {subtotal > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">{isMr ? 'उपएकूण:' : 'Subtotal:'}</span>
                    <span>{formatINR(subtotal)}</span>
                  </div>
                )}
                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>{isMr ? 'सूट:' : 'Discount:'}</span>
                    <span>-{formatINR(discountAmount)}</span>
                  </div>
                )}
                {taxAmount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">{isMr ? 'GST कर:' : 'GST Tax:'}</span>
                    <span>{formatINR(taxAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-extrabold text-[#0F3D91]">
                  <span>{isMr ? 'अंदाजे एकूण:' : 'Grand Total:'}</span>
                  <span>{formatINR(grandTotal)}</span>
                </div>
              </div>
            </div>

            {/* Signature Footer */}
            <div className="flex items-end justify-between pt-8 border-t border-slate-200 text-[11px] text-slate-600">
              <span>{isMr ? 'ग्राहक स्वाक्षरी' : 'Customer Signature'}</span>
              <span className="font-semibold text-slate-800">
                {isMr ? `करिता ${shopName}` : `For ${shopName}`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
