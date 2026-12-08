import { Info } from 'lucide-react';
import { formatINR } from '../../utils/formatters';

export default function Gstr3bTab({ gstr3b, summary, strings }) {
  if (!gstr3b) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        {strings.noData}
      </div>
    );
  }

  const t31 = gstr3b.table_3_1 || {};
  const t32 = gstr3b.table_3_2 || [];
  const t4 = gstr3b.table_4 || {};
  const t61 = gstr3b.table_6_1 || summary?.net_payable || {};
  const comp = summary?.composition_summary;
  const utilized = t61.utilized || {};

  return (
    <div className="space-y-5">
      {comp?.applicable && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
          <Info className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
          <div className="text-sm text-amber-900">
            <div className="font-semibold">{strings.compositionBannerTitle}</div>
            <p className="text-xs text-amber-800 mt-0.5">{strings.compositionBannerDesc}</p>
            <div className="mt-2 flex flex-wrap gap-4 text-xs font-medium">
              <span>Turnover: {formatINR(comp.taxable_turnover)}</span>
              <span>Rate: {comp.rate_percent}%</span>
              <span>CGST: {formatINR(comp.cgst)}</span>
              <span>SGST: {formatINR(comp.sgst)}</span>
              <span className="font-bold">Total Composition Tax: {formatINR(comp.total_payable)}</span>
            </div>
          </div>
        </div>
      )}

      {/* Table 3.1 */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-semibold text-sm text-slate-800">
          {strings.table31Title}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Nature of Supplies</th>
                <th className="px-4 py-2.5 text-right">Taxable Value</th>
                <th className="px-4 py-2.5 text-right">IGST</th>
                <th className="px-4 py-2.5 text-right">CGST</th>
                <th className="px-4 py-2.5 text-right">SGST</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-4 py-2.5 font-medium text-slate-800">
                  (a) Outward taxable supplies (other than zero rated, nil rated and exempted)
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.outward_taxable_3_1_a?.taxable)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.outward_taxable_3_1_a?.igst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.outward_taxable_3_1_a?.cgst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.outward_taxable_3_1_a?.sgst)}</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-slate-700">(b) Outward taxable supplies (zero rated)</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.zero_rated_3_1_b?.taxable)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.zero_rated_3_1_b?.igst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">-</td>
                <td className="px-4 py-2.5 text-right tabular-nums">-</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-slate-700">
                  (c) Other outward supplies (Nil rated, exempted / Composition / Non-GST)
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.nil_exempt_non_gst_3_1_c?.taxable)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">-</td>
                <td className="px-4 py-2.5 text-right tabular-nums">-</td>
                <td className="px-4 py-2.5 text-right tabular-nums">-</td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 text-slate-700">(d) Inward supplies (liable to reverse charge)</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.inward_rcm_3_1_d?.taxable)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.inward_rcm_3_1_d?.igst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.inward_rcm_3_1_d?.cgst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t31.inward_rcm_3_1_d?.sgst)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 3.2 & Table 4 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-semibold text-sm text-slate-800">
            {strings.table32Title}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-2.5 text-left">Place of Supply</th>
                  <th className="px-4 py-2.5 text-right">Taxable Value</th>
                  <th className="px-4 py-2.5 text-right">IGST Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {t32.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500 text-xs">
                      No unregistered inter-state supplies in this period.
                    </td>
                  </tr>
                ) : (
                  t32.map((r) => (
                    <tr key={r.place_of_supply}>
                      <td className="px-4 py-2.5 font-medium">{r.place_of_supply}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.taxable_value)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.igst_amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-semibold text-sm text-slate-800">
            {strings.table4Title}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-2.5 text-left">Details</th>
                  <th className="px-4 py-2.5 text-right">IGST</th>
                  <th className="px-4 py-2.5 text-right">CGST</th>
                  <th className="px-4 py-2.5 text-right">SGST</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="px-4 py-2.5 text-slate-700">(A) ITC Available (Purchases + GST Expenses)</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t4.eligible_itc_4_a?.igst)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t4.eligible_itc_4_a?.cgst)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(t4.eligible_itc_4_a?.sgst)}</td>
                </tr>
                <tr>
                  <td className="px-4 py-2.5 text-rose-700">(B) ITC Reversed / Ineligible (GSTR-2B)</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">
                    -{formatINR(t4.itc_reversed_4_b?.igst)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">
                    -{formatINR(t4.itc_reversed_4_b?.cgst)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">
                    -{formatINR(t4.itc_reversed_4_b?.sgst)}
                  </td>
                </tr>
                <tr className="bg-emerald-50/50 font-semibold">
                  <td className="px-4 py-2.5 text-emerald-900">(C) Net Eligible ITC Available</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-emerald-800">{formatINR(t4.net_itc_4_c?.igst)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-emerald-800">{formatINR(t4.net_itc_4_c?.cgst)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-emerald-800">{formatINR(t4.net_itc_4_c?.sgst)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Table 6.1 Statutory Set-Off */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-900 text-white font-semibold text-sm flex items-center justify-between">
          <span>{strings.table61Title}</span>
          <span className="text-xs font-normal text-slate-300">
            Carry-Forward Credit: {formatINR(t61.carry_forward_itc?.total)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Tax Head</th>
                <th className="px-4 py-2.5 text-right">Paid via IGST ITC</th>
                <th className="px-4 py-2.5 text-right">Paid via CGST ITC</th>
                <th className="px-4 py-2.5 text-right">Paid via SGST ITC</th>
                <th className="px-4 py-2.5 text-right">Net Cash Payable (Challan)</th>
                <th className="px-4 py-2.5 text-right">ITC Carry Forward</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="px-4 py-2.5 font-semibold text-slate-800">IGST</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(utilized.igst_on_igst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-400">-</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-400">-</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-amber-700">
                  {formatINR(t61.net_cash_igst)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                  {formatINR(t61.carry_forward_itc?.igst)}
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-semibold text-slate-800">CGST</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(utilized.igst_on_cgst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(utilized.cgst_on_cgst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-400">Not Permitted</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-amber-700">
                  {formatINR(t61.net_cash_cgst)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                  {formatINR(t61.carry_forward_itc?.cgst)}
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2.5 font-semibold text-slate-800">SGST</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(utilized.igst_on_sgst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-400">Not Permitted</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(utilized.sgst_on_sgst)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-amber-700">
                  {formatINR(t61.net_cash_sgst)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                  {formatINR(t61.carry_forward_itc?.sgst)}
                </td>
              </tr>
              <tr className="bg-slate-50 font-bold">
                <td colSpan={4} className="px-4 py-3 text-right text-slate-800">
                  Total Net Cash Tax Payable (PMT-06 Challan)
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-rose-700 text-base">
                  {formatINR(t61.total_net_payable)}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                  {formatINR(t61.carry_forward_itc?.total)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
