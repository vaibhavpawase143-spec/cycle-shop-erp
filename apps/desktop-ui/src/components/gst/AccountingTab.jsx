import { Lock } from 'lucide-react';
import { formatINR } from '../../utils/formatters';

function maskedVal(val, restricted) {
  if (restricted || val === null || val === undefined) {
    return <span className="text-slate-400 italic">Restricted</span>;
  }
  return formatINR(val);
}

export default function AccountingTab({ pnl, trialBalance, strings }) {
  const tr = pnl?.trading || {};
  const restricted = Boolean(pnl?.profit_restricted);
  const tbRows = trialBalance?.rows || [];

  return (
    <div className="space-y-6">
      {restricted && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-sm text-amber-900">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{strings.profitMaskedNotice}</span>
        </div>
      )}

      {/* Profit & Loss Statement */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-900 text-white font-semibold text-sm flex items-center justify-between">
          <span>{strings.pnlTitle}</span>
          <span className="text-xs font-normal text-slate-300">
            FY {pnl?.period_bounds?.fy || ''}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {/* Debit Side (Stock, Purchases, Expenses, Net Profit) */}
          <div className="p-4 space-y-2.5 text-sm">
            <div className="text-xs font-bold uppercase text-slate-500 pb-1 border-b border-slate-100">
              Dr. Cost of Goods Sold & Indirect Expenses
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Opening Stock (Bicycles & E-Cycles)</span>
              <span className="font-medium tabular-nums">{maskedVal(tr.opening_stock, restricted)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Gross Purchases (Taxable)</span>
              <span className="font-medium tabular-nums">{maskedVal(tr.gross_purchases, restricted)}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-500 pl-3">
              <span>Less: Purchase Returns</span>
              <span className="tabular-nums">-{maskedVal(tr.purchase_returns, restricted)}</span>
            </div>
            <div className="flex justify-between font-medium border-t border-slate-100 pt-2">
              <span>Net Purchases</span>
              <span className="tabular-nums">{maskedVal(tr.net_purchases, restricted)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Cost of Goods Sold (COGS)</span>
              <span className="font-medium tabular-nums">{maskedVal(tr.cost_of_goods_sold, restricted)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Indirect Operating Expenses</span>
              <span className="font-medium tabular-nums text-rose-700">
                {formatINR(pnl?.expenses?.indirect_expenses)}
              </span>
            </div>
            <div className="flex justify-between font-bold text-base border-t-2 border-slate-200 pt-3">
              <span className="text-slate-900">Net Profit / (Loss)</span>
              <span
                className={`tabular-nums ${
                  Number(pnl?.net_profit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {maskedVal(pnl?.net_profit, restricted)}
              </span>
            </div>
          </div>

          {/* Credit Side (Sales & Closing Stock) */}
          <div className="p-4 space-y-2.5 text-sm">
            <div className="text-xs font-bold uppercase text-slate-500 pb-1 border-b border-slate-100">
              Cr. Trading Income & Closing Inventory
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Gross Sales (Taxable Turnover)</span>
              <span className="font-medium tabular-nums">{formatINR(tr.gross_sales)}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-500 pl-3">
              <span>Less: Sales Returns (Credit Notes)</span>
              <span className="tabular-nums">-{formatINR(tr.sales_returns)}</span>
            </div>
            <div className="flex justify-between font-medium border-t border-slate-100 pt-2">
              <span>Net Sales</span>
              <span className="tabular-nums text-indigo-700">{formatINR(tr.net_sales)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-700">Closing Stock (Available PCS Valuation)</span>
              <span className="font-medium tabular-nums">{maskedVal(tr.closing_stock, restricted)}</span>
            </div>
            <div className="flex justify-between font-bold text-base border-t-2 border-slate-200 pt-3">
              <span className="text-slate-900">Gross Profit</span>
              <span className="tabular-nums text-emerald-700">
                {maskedVal(tr.gross_profit, restricted)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Trial Balance */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-semibold text-sm text-slate-800">{strings.trialBalanceTitle}</h3>
          <span className="text-xs text-emerald-700 font-semibold">
            Dr = Cr ({formatINR(trialBalance?.total_debit)})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Ledger Account</th>
                <th className="px-4 py-2.5 text-left">Account Group</th>
                <th className="px-4 py-2.5 text-right">Debit (₹)</th>
                <th className="px-4 py-2.5 text-right">Credit (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tbRows.map((row) => (
                <tr key={row.ledger_name} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{row.ledger_name}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{row.group}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {Number(row.debit) > 0 ? formatINR(row.debit) : '-'}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {Number(row.credit) > 0 ? formatINR(row.credit) : '-'}
                  </td>
                </tr>
              ))}
              <tr className="bg-slate-100 font-bold">
                <td colSpan={2} className="px-4 py-3 text-right text-slate-800">
                  Grand Total
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(trialBalance?.total_debit)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatINR(trialBalance?.total_credit)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
