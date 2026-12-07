import { useEffect, useState } from 'react';
import { Book, Calendar } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';

export default function CashBookDayBookTab({ accounts = [] }) {
  const [subTab, setSubTab] = useState('cashbook'); // 'cashbook' | 'daybook'
  const [accountId, setAccountId] = useState('');
  const [from, setFrom] = useState(new Date().toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [cashBook, setCashBook] = useState(null);

  const [dayDate, setDayDate] = useState(new Date().toISOString().slice(0, 10));
  const [dayBook, setDayBook] = useState(null);

  useEffect(() => {
    if (subTab === 'cashbook') {
      apiClient
        .get('/ledger/cash-book', { params: { accountId: accountId || undefined, from, to } })
        .then(({ data }) => setCashBook(data))
        .catch(() => setCashBook(null));
    } else {
      apiClient
        .get('/ledger/day-book', { params: { date: dayDate } })
        .then(({ data }) => setDayBook(data))
        .catch(() => setDayBook(null));
    }
  }, [subTab, accountId, from, to, dayDate]);

  return (
    <div className="space-y-4 text-xs">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 font-semibold">
          <button
            type="button"
            onClick={() => setSubTab('cashbook')}
            className={`px-3 py-1.5 rounded-md cursor-pointer flex items-center gap-1.5 ${
              subTab === 'cashbook' ? 'bg-[#0F3D91] text-white' : 'text-slate-600'
            }`}
          >
            <Book className="w-3.5 h-3.5" /> Cash Book
          </button>
          <button
            type="button"
            onClick={() => setSubTab('daybook')}
            className={`px-3 py-1.5 rounded-md cursor-pointer flex items-center gap-1.5 ${
              subTab === 'daybook' ? 'bg-[#0F3D91] text-white' : 'text-slate-600'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" /> Day Book
          </button>
        </div>

        {subTab === 'cashbook' ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
            >
              <option value="">All Cash Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.display_name || a.name} ({a.account_type})
                </option>
              ))}
            </select>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5" />
            <span className="text-slate-400">to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-1.5" />
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-600">Select Date:</span>
            <input type="date" value={dayDate} onChange={(e) => setDayDate(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
          </div>
        )}
      </div>

      {subTab === 'cashbook' && cashBook && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] text-slate-500">Opening Balance</p>
              <p className="text-base font-bold text-slate-900">{formatINR(cashBook.opening_balance)}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] text-slate-500">Receipts / Inflow (+)</p>
              <p className="text-base font-bold text-emerald-700">{formatINR(cashBook.total_inflow)}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] text-slate-500">Payments / Outflow (-)</p>
              <p className="text-base font-bold text-red-700">{formatINR(cashBook.total_outflow)}</p>
            </div>
            <div className="bg-blue-50/50 rounded-xl border border-[#0F3D91]/30 p-3.5">
              <p className="text-[11px] text-[#0F3D91] font-semibold">Closing Balance</p>
              <p className="text-base font-bold text-[#0F3D91]">{formatINR(cashBook.closing_balance)}</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Account</th>
                  <th className="py-2.5 px-4">Type / Narration</th>
                  <th className="py-2.5 px-4 text-right">Inflow (+)</th>
                  <th className="py-2.5 px-4 text-right">Outflow (-)</th>
                  <th className="py-2.5 px-4 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(cashBook.entries || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      No cash/bank movements in this period.
                    </td>
                  </tr>
                ) : (
                  cashBook.entries.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2.5 px-4">{formatIndianDate(e.entry_date)}</td>
                      <td className="py-2.5 px-4 font-semibold">{e.account_name}</td>
                      <td className="py-2.5 px-4">{e.narration || e.reference_type}</td>
                      <td className="py-2.5 px-4 text-right text-emerald-700 font-semibold">
                        {e.inflow > 0 ? formatINR(e.inflow) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right text-red-700 font-semibold">
                        {e.outflow > 0 ? formatINR(e.outflow) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold">{formatINR(e.running_balance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {subTab === 'daybook' && dayBook && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between font-bold text-slate-800">
            <span>Day Book — {formatIndianDate(dayBook.date)}</span>
            <span className="text-[11px] font-semibold">
              Inflow: <span className="text-emerald-700">{formatINR(dayBook.totals.total_inflow)}</span> &bull; Outflow:{' '}
              <span className="text-red-700">{formatINR(dayBook.totals.total_outflow)}</span>
            </span>
          </div>
          <table className="w-full text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Module</th>
                <th className="py-2.5 px-4">Voucher #</th>
                <th className="py-2.5 px-4">Party / Head</th>
                <th className="py-2.5 px-4">Details</th>
                <th className="py-2.5 px-4 text-right">Bill Value</th>
                <th className="py-2.5 px-4 text-right">Inflow</th>
                <th className="py-2.5 px-4 text-right">Outflow</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(dayBook.events || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No financial transactions recorded on {formatIndianDate(dayBook.date)}.
                  </td>
                </tr>
              ) : (
                dayBook.events.map((ev) => (
                  <tr key={`${ev.module}-${ev.id}`}>
                    <td className="py-2.5 px-4">
                      <span className="rounded bg-blue-50 text-[#0F3D91] px-2 py-0.5 text-[10px] font-bold">
                        {ev.module}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold">{ev.voucher_no}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{ev.party}</td>
                    <td className="py-2.5 px-4 text-slate-600">{ev.description}</td>
                    <td className="py-2.5 px-4 text-right font-semibold">{formatINR(ev.bill_amount)}</td>
                    <td className="py-2.5 px-4 text-right text-emerald-700 font-semibold">
                      {ev.inflow > 0 ? formatINR(ev.inflow) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right text-red-700 font-semibold">
                      {ev.outflow > 0 ? formatINR(ev.outflow) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
