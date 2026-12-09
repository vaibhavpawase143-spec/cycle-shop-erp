import { useEffect, useState } from 'react';
import { MessageCircle, Printer, X } from 'lucide-react';
import { formatINR, formatDateTime, formatIndianDate } from '../../utils/formatters';
import { buildWhatsAppInvoiceUrl } from '../../utils/barcodeAndWhatsapp';

export const DEFAULT_COLUMN_HEADERS = {
  item: 'Cycle / Variant',
  hsn: 'HSN',
  mrp: 'MRP',
  rate: 'Rate',
  discount: 'Disc.',
  gst: 'GST',
  total: 'Total',
};

function UpiQrBox({ upiId, shopName, amount }) {
  // Deterministic geometric QR-style matrix SVG for offline UPI display alongside UPI ID
  const seed = `${upiId || ''}:${amount || 0}`;
  const cells = [];
  for (let r = 0; r < 11; r += 1) {
    for (let c = 0; c < 11; c += 1) {
      const isCorner =
        (r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3);
      const hash = (seed.charCodeAt((r * 11 + c) % Math.max(1, seed.length)) + r * 7 + c * 13) % 3;
      if (isCorner || hash === 0) {
        cells.push({ r, c });
      }
    }
  }
  return (
    <div className="inline-flex flex-col items-center border border-slate-300 rounded-lg p-1.5 bg-white">
      <svg viewBox="0 0 11 11" className="w-14 h-14" aria-label={`UPI QR ${upiId}`}>
        <rect x="0" y="0" width="11" height="11" fill="#ffffff" />
        {cells.map((cell, i) => (
          <rect key={i} x={cell.c} y={cell.r} width="0.9" height="0.9" fill="#0f172a" />
        ))}
      </svg>
      <p className="text-[9px] font-mono font-bold text-slate-700 mt-0.5 truncate max-w-[96px]">
        {upiId || shopName}
      </p>
    </div>
  );
}

export function InvoiceDocument({ invoice, templateOverride = null, paperSizeOverride = null }) {
  if (!invoice) return null;

  const tpl = templateOverride || invoice.default_template || {};
  const visible = {
    show_hsn: true,
    show_frame_no: true,
    show_e_cycle_serials: true,
    show_mrp: true,
    show_discount: true,
    show_gst_split: true,
    show_warranty: true,
    show_bank_details: true,
    show_upi_qr: true,
    show_payment_split: true,
    bilingual_labels: true,
    filler_rows_count: 0,
    ...(tpl.visible_fields_json || {}),
  };
  const headerFooter = {
    header_title: 'TAX INVOICE',
    header_subtitle: 'Complete Bicycles & E-Cycles Showroom',
    footer_note: 'Thank you for riding with us!',
    signatory_label: 'Authorized Signatory',
    ...(tpl.header_footer_json || {}),
  };
  const colHeaders = {
    ...DEFAULT_COLUMN_HEADERS,
    ...(headerFooter.column_headers || {}),
  };

  const paperSize = paperSizeOverride || tpl.paper_size || 'A4';
  const isThermal = paperSize === '80MM' || paperSize === '58MM';
  const fillerCount = isThermal ? 0 : Math.max(0, Math.min(10, Number(visible.filler_rows_count) || 0));

  return (
    <div
      className={`bg-white border border-slate-300 shadow-sm text-slate-900 ${
        paperSize === '58MM'
          ? 'w-[280px] text-[10px] p-3'
          : paperSize === '80MM'
            ? 'w-[360px] text-[11px] p-4'
            : paperSize === 'A5'
              ? 'w-full max-w-[540px] text-[11px] p-5'
              : 'w-full max-w-[780px] text-xs p-6'
      }`}
    >
      {/* Header */}
      <div
        className={`border-b border-slate-300 pb-3 mb-3 ${
          isThermal ? 'text-center' : 'flex justify-between items-start gap-4'
        }`}
      >
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#0F3D91]">
            {headerFooter.header_title || 'TAX INVOICE'}
            {visible.bilingual_labels ? ' / कर बीजक' : ''}
          </p>
          <h2 className="text-base font-extrabold text-slate-900 mt-0.5">
            {invoice.firm_legal_name || invoice.shop_name}
          </h2>
          <p className="text-[11px] text-slate-600">{headerFooter.header_subtitle}</p>
          <p className="text-[11px] text-slate-500">
            {invoice.shop_address || invoice.shop_city || ''}{' '}
            {invoice.shop_state ? `• ${invoice.shop_state}` : ''}
            {invoice.shop_phone ? ` • Ph: ${invoice.shop_phone}` : ''}
          </p>
          {invoice.firm_gstin && (
            <p className="font-mono text-[11px] font-semibold text-slate-800 mt-0.5">
              GSTIN: {invoice.firm_gstin}
            </p>
          )}
        </div>

        <div className={isThermal ? 'mt-2 pt-2 border-t border-dashed border-slate-300' : 'text-right'}>
          <p className="font-mono font-bold text-sm text-[#0F3D91]">{invoice.invoice_no}</p>
          <p className="text-[11px] text-slate-600">{formatDateTime(invoice.invoice_date)}</p>
          <span className="inline-block mt-1 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold">
            {invoice.invoice_type} &bull; {invoice.payment_status}
          </span>
        </div>
      </div>

      {/* Customer */}
      <div className="mb-3 pb-2 border-b border-slate-200 flex flex-wrap justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase text-slate-400">Billed To</p>
          <p className="font-bold text-slate-900">{invoice.customer_name}</p>
          <p className="text-[11px] text-slate-600">
            Mob: {invoice.customer_mobile}
            {invoice.customer_city ? ` • ${invoice.customer_city}` : ''}
          </p>
          {invoice.customer_gstin && (
            <p className="font-mono text-[11px] text-slate-600">GSTIN: {invoice.customer_gstin}</p>
          )}
        </div>
      </div>

      {/* Line Items */}
      <table className="w-full text-left border-collapse mb-3">
        <thead>
          <tr className="border-b border-slate-300 text-[10px] uppercase text-slate-500">
            <th className="py-1.5 pr-2">{colHeaders.item}</th>
            {visible.show_hsn && !isThermal && <th className="py-1.5 pr-2">{colHeaders.hsn}</th>}
            {visible.show_mrp && !isThermal && <th className="py-1.5 pr-2 text-right">{colHeaders.mrp}</th>}
            <th className="py-1.5 pr-2 text-right">{colHeaders.rate}</th>
            {visible.show_discount && !isThermal && (
              <th className="py-1.5 pr-2 text-right">{colHeaders.discount}</th>
            )}
            {!isThermal && <th className="py-1.5 pr-2 text-right">{colHeaders.gst}</th>}
            <th className="py-1.5 text-right">{colHeaders.total}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {(invoice.items || []).map((it) => (
            <tr key={it.id}>
              <td className="py-2 pr-2">
                <p className="font-bold text-slate-900">
                  {it.brand_name ? `${it.brand_name} ` : ''}
                  {it.model_name}
                </p>
                <p className="text-[10px] text-slate-500">
                  {it.sku} {it.size ? `(${it.size})` : ''} {it.color ? `• ${it.color}` : ''} &bull; 1 PCS
                </p>
                {visible.show_frame_no && (
                  <p className="font-mono text-[10px] font-bold text-[#0F3D91]">
                    Frame: {it.frame_number_snapshot}
                  </p>
                )}
                {visible.show_e_cycle_serials && it.e_cycle_serials_json && (
                  <p className="font-mono text-[10px] text-slate-600">
                    {it.e_cycle_serials_json.battery_no ? `Bat: ${it.e_cycle_serials_json.battery_no} ` : ''}
                    {it.e_cycle_serials_json.motor_no ? `• Mot: ${it.e_cycle_serials_json.motor_no} ` : ''}
                    {it.e_cycle_serials_json.charger_no ? `• Chg: ${it.e_cycle_serials_json.charger_no}` : ''}
                  </p>
                )}
              </td>
              {visible.show_hsn && !isThermal && (
                <td className="py-2 pr-2 font-mono">{it.hsn_code || '87120010'}</td>
              )}
              {visible.show_mrp && !isThermal && (
                <td className="py-2 pr-2 text-right text-slate-500">
                  {formatINR(it.mrp || it.selling_price)}
                </td>
              )}
              <td className="py-2 pr-2 text-right">{formatINR(it.selling_price)}</td>
              {visible.show_discount && !isThermal && (
                <td className="py-2 pr-2 text-right text-emerald-700">
                  {Number(it.item_discount || 0) > 0 ? formatINR(it.item_discount) : '—'}
                </td>
              )}
              {!isThermal && (
                <td className="py-2 pr-2 text-right">
                  {it.gst_rate}% ({formatINR(it.gst_amount)})
                </td>
              )}
              <td className="py-2 text-right font-bold">{formatINR(it.line_total)}</td>
            </tr>
          ))}
          {Array.from({ length: fillerCount }).map((_, idx) => (
            <tr key={`filler-${idx}`} className="h-6">
              <td className="py-2">&nbsp;</td>
              {visible.show_hsn && !isThermal && <td />}
              {visible.show_mrp && !isThermal && <td />}
              <td />
              {visible.show_discount && !isThermal && <td />}
              {!isThermal && <td />}
              <td />
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="border-t border-slate-300 pt-2.5 space-y-1">
        <div className="flex justify-between">
          <span className="text-slate-600">Subtotal:</span>
          <span>{formatINR(invoice.subtotal)}</span>
        </div>
        {visible.show_discount && Number(invoice.discount_amount) > 0 && (
          <div className="flex justify-between text-emerald-700">
            <span>Discount (-):</span>
            <span>{formatINR(invoice.discount_amount)}</span>
          </div>
        )}
        {Number(invoice.additional_charges) > 0 && (
          <div className="flex justify-between">
            <span>Additional Charges:</span>
            <span>{formatINR(invoice.additional_charges)}</span>
          </div>
        )}
        {visible.show_gst_split && Number(invoice.cgst_amount) > 0 && (
          <>
            <div className="flex justify-between text-slate-600">
              <span>CGST:</span>
              <span>{formatINR(invoice.cgst_amount)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>SGST:</span>
              <span>{formatINR(invoice.sgst_amount)}</span>
            </div>
          </>
        )}
        {visible.show_gst_split && Number(invoice.igst_amount) > 0 && (
          <div className="flex justify-between text-slate-600">
            <span>IGST:</span>
            <span>{formatINR(invoice.igst_amount)}</span>
          </div>
        )}
        {!visible.show_gst_split && Number(invoice.cgst_amount) + Number(invoice.sgst_amount) + Number(invoice.igst_amount) > 0 && (
          <div className="flex justify-between text-slate-600">
            <span>Total GST:</span>
            <span>
              {formatINR(
                Number(invoice.cgst_amount || 0) +
                  Number(invoice.sgst_amount || 0) +
                  Number(invoice.igst_amount || 0)
              )}
            </span>
          </div>
        )}
        <div className="flex justify-between font-extrabold text-sm border-t border-slate-200 pt-1.5">
          <span>Grand Total:</span>
          <span>{formatINR(invoice.grand_total)}</span>
        </div>
        <div className="flex justify-between text-[11px]">
          <span>Paid / Settled:</span>
          <span className="font-semibold text-emerald-700">{formatINR(invoice.paid_amount)}</span>
        </div>
        {Number(invoice.balance_amount) > 0 && (
          <div className="flex justify-between text-[11px] font-bold text-red-700">
            <span>Credit Balance (Udhar):</span>
            <span>{formatINR(invoice.balance_amount)}</span>
          </div>
        )}
      </div>

      {/* Payment Split & Warranty */}
      {visible.show_payment_split && (invoice.payments || []).length > 0 && (
        <div className="mt-3 pt-2 border-t border-dashed border-slate-200 text-[10px] text-slate-600">
          <span className="font-bold">Payment Split: </span>
          {invoice.payments.map((p) => `${p.payment_mode}: ${formatINR(p.amount)}`).join(' • ')}
        </div>
      )}

      {visible.show_warranty && (invoice.warranties || []).length > 0 && (
        <div className="mt-2 pt-2 border-t border-dashed border-slate-200 text-[10px] text-slate-600">
          <p className="font-bold text-slate-800">Warranty Coverage:</p>
          {invoice.warranties.map((w) => (
            <p key={w.id}>
              {w.frame_number} ({w.warranty_type.replace(/_/g, ' ')}) — Valid until{' '}
              {formatIndianDate(w.end_date || w.expiry_date)}
            </p>
          ))}
        </div>
      )}

      {(visible.show_bank_details || visible.show_upi_qr) && (
        <div className="mt-3 pt-2 border-t border-slate-200 text-[10px] text-slate-600 flex flex-wrap justify-between items-end gap-3">
          {visible.show_bank_details && (invoice.firm_bank_name || invoice.firm_upi_id) && (
            <div>
              <p className="font-bold text-slate-800">Bank &amp; UPI Details:</p>
              {invoice.firm_bank_name && (
                <p>
                  {invoice.firm_bank_name} &bull; A/c: {invoice.firm_account_no} &bull; IFSC:{' '}
                  {invoice.firm_ifsc_code}
                </p>
              )}
              {invoice.firm_upi_id && <p>UPI ID: {invoice.firm_upi_id}</p>}
            </div>
          )}
          <div className="flex items-end gap-4 ml-auto">
            {visible.show_upi_qr && (invoice.firm_upi_id || invoice.shop_name) && (
              <UpiQrBox
                upiId={invoice.firm_upi_id || 'shop@upi'}
                shopName={invoice.shop_name}
                amount={invoice.grand_total}
              />
            )}
            {!isThermal && (
              <div className="text-right">
                <p className="mt-4 border-t border-slate-400 pt-1 font-semibold">
                  {headerFooter.signatory_label || 'Authorized Signatory'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="mt-3 pt-2 border-t border-slate-200 text-[10px] text-slate-500">
        {(invoice.terms_snapshot || tpl.terms_and_conditions) && (
          <p className="whitespace-pre-line mb-1">
            {invoice.terms_snapshot || tpl.terms_and_conditions}
          </p>
        )}
        <p className="text-center font-semibold text-slate-700 mt-1">
          {headerFooter.footer_note}
        </p>
      </div>
    </div>
  );
}

export default function InvoicePrintModal({ open, onClose, invoice, paperSizeOverride = null }) {
  const [livePaperSize, setLivePaperSize] = useState(paperSizeOverride || 'A4');

  useEffect(() => {
    setLivePaperSize(paperSizeOverride || invoice?.default_template?.paper_size || 'A4');
  }, [paperSizeOverride, invoice?.id]);

  if (!open || !invoice) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Invoice Preview — {invoice.invoice_no} ({livePaperSize})
            </h3>
            <p className="text-[11px] text-slate-500">
              Mode: {invoice.billing_mode} &bull; Type: {invoice.invoice_type}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={livePaperSize}
              onChange={(e) => setLivePaperSize(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="A4">A4 Full Page</option>
              <option value="A5">A5 Half Page</option>
              <option value="80MM">80mm Thermal</option>
              <option value="58MM">58mm Thermal</option>
            </select>
            <a
              href={buildWhatsAppInvoiceUrl(invoice)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" /> Send Bill on WhatsApp
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 bg-slate-100 flex justify-center">
          <InvoiceDocument invoice={invoice} paperSizeOverride={livePaperSize} />
        </div>
      </div>
    </div>
  );
}
