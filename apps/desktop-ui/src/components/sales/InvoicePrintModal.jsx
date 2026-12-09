import { MessageCircle, Printer, X } from 'lucide-react';
import { formatINR, formatDateTime, formatIndianDate } from '../../utils/formatters';
import { buildWhatsAppInvoiceUrl } from '../../utils/barcodeAndWhatsapp';

export default function InvoicePrintModal({ open, onClose, invoice, paperSizeOverride = null }) {
  if (!open || !invoice) return null;

  const tpl = invoice.default_template || {};
  const visible = tpl.visible_fields_json || {
    show_hsn: true,
    show_frame_no: true,
    show_e_cycle_serials: true,
    show_warranty: true,
    show_bank_details: true,
    show_upi_qr: true,
    show_payment_split: true,
    bilingual_labels: true,
  };
  const headerFooter = tpl.header_footer_json || {
    header_title: 'TAX INVOICE',
    header_subtitle: 'Complete Bicycles & E-Cycles Showroom',
    footer_note: 'Thank you for riding with us!',
    signatory_label: 'Authorized Signatory',
  };
  const paperSize = paperSizeOverride || tpl.paper_size || 'A4';
  const isThermal = paperSize === '80MM' || paperSize === '58MM';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Invoice Preview — {invoice.invoice_no} ({paperSize})
            </h3>
            <p className="text-[11px] text-slate-500">
              Mode: {invoice.billing_mode} &bull; Type: {invoice.invoice_type}
            </p>
          </div>
          <div className="flex items-center gap-2">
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
            <button type="button" onClick={onClose} className="p-1.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 bg-slate-100 flex justify-center">
          <div
            className={`bg-white border border-slate-300 shadow-sm p-6 text-slate-900 ${
              paperSize === '58MM'
                ? 'w-[280px] text-[10px] p-3'
                : paperSize === '80MM'
                ? 'w-[360px] text-[11px] p-4'
                : 'w-full max-w-[780px] text-xs'
            }`}
          >
            {/* Header */}
            <div className={`border-b border-slate-300 pb-3 mb-3 ${isThermal ? 'text-center' : 'flex justify-between items-start'}`}>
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
                  {invoice.shop_address || invoice.shop_city || ''} {invoice.shop_state ? `• ${invoice.shop_state}` : ''}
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
                  <th className="py-1.5 pr-2">Cycle / Variant</th>
                  {visible.show_hsn && !isThermal && <th className="py-1.5 pr-2">HSN</th>}
                  <th className="py-1.5 pr-2 text-right">Price</th>
                  {!isThermal && <th className="py-1.5 pr-2 text-right">GST</th>}
                  <th className="py-1.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(invoice.items || []).map((it) => (
                  <tr key={it.id}>
                    <td className="py-2 pr-2">
                      <p className="font-bold text-slate-900">
                        {it.brand_name ? `${it.brand_name} ` : ''}{it.model_name}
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
                    {visible.show_hsn && !isThermal && <td className="py-2 pr-2 font-mono">{it.hsn_code}</td>}
                    <td className="py-2 pr-2 text-right">{formatINR(it.selling_price)}</td>
                    {!isThermal && (
                      <td className="py-2 pr-2 text-right">
                        {it.gst_rate}% ({formatINR(it.gst_amount)})
                      </td>
                    )}
                    <td className="py-2 text-right font-bold">{formatINR(it.line_total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals & Payment Split */}
            <div className="border-t border-slate-300 pt-2.5 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal:</span>
                <span>{formatINR(invoice.subtotal)}</span>
              </div>
              {Number(invoice.discount_amount) > 0 && (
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
              {Number(invoice.cgst_amount) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>CGST + SGST:</span>
                  <span>{formatINR(Number(invoice.cgst_amount) + Number(invoice.sgst_amount))}</span>
                </div>
              )}
              {Number(invoice.igst_amount) > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>IGST:</span>
                  <span>{formatINR(invoice.igst_amount)}</span>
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

            {visible.show_bank_details && (invoice.firm_bank_name || invoice.firm_upi_id) && !isThermal && (
              <div className="mt-3 pt-2 border-t border-slate-200 text-[10px] text-slate-600 flex justify-between">
                <div>
                  <p className="font-bold text-slate-800">Bank &amp; UPI Details:</p>
                  {invoice.firm_bank_name && (
                    <p>
                      {invoice.firm_bank_name} &bull; A/c: {invoice.firm_account_no} &bull; IFSC: {invoice.firm_ifsc_code}
                    </p>
                  )}
                  {invoice.firm_upi_id && <p>UPI ID: {invoice.firm_upi_id}</p>}
                </div>
                <div className="text-right">
                  <p className="mt-4 border-t border-slate-400 pt-1 font-semibold">
                    {headerFooter.signatory_label || 'Authorized Signatory'}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-3 pt-2 border-t border-slate-200 text-[10px] text-slate-500">
              {(invoice.terms_snapshot || tpl.terms_and_conditions) && (
                <p className="whitespace-pre-line mb-1">{invoice.terms_snapshot || tpl.terms_and_conditions}</p>
              )}
              <p className="text-center font-semibold text-slate-700 mt-1">
                {headerFooter.footer_note}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
