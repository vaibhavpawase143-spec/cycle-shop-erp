import { useEffect, useState } from 'react';
import { BookOpen, MessageCircle, Printer } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';

export default function PartyLedgerTab({ customers = [], suppliers = [], currentFy = '2026-27' }) {
  const [partyType, setPartyType] = useState('CUSTOMER');
  const [partyId, setPartyId] = useState('');
  const [fy, setFy] = useState(currentFy);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [statement, setStatement] = useState(null);
  const [loading, setLoading] = useState(false);

  const parties = partyType === 'CUSTOMER' ? customers : suppliers;

  useEffect(() => {
    if (parties.length > 0 && !parties.some((p) => p.id === partyId)) {
      setPartyId(parties[0].id);
    } else if (parties.length === 0) {
      setPartyId('');
    }
  }, [partyType, customers, suppliers]);

  async function loadStatement() {
    if (!partyId) {
      setStatement(null);
      return;
    }
    setLoading(true);
    try {
      const { data } = await apiClient.get('/ledger/party-statement', {
        params: {
          partyType,
          partyId,
          fy,
          from: from || undefined,
          to: to || undefined,
        },
      });
      setStatement(data);
    } catch (_err) {
      setStatement(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatement();
  }, [partyType, partyId, fy, from, to]);

  function handleWhatsAppShare() {
    if (!statement?.party) return;
    const phone = String(statement.party.mobile || '').replace(/\D/g, '');
    const msg = encodeURIComponent(
      `Namaste ${statement.party.name},\nYour CyclePro Khata Statement (${statement.financial_year}):\nClosing Balance: ${formatINR(statement.closing_balance)} (${statement.closing_side}).\nThank you!`
    );
    window.open(`https://wa.me/${phone ? `91${phone.slice(-10)}` : ''}?text=${msg}`, '_blank');
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-2">
          <label className="block font-semibold text-slate-700 mb-1">Party Type</label>
          <select
            value={partyType}
            onChange={(e) => setPartyType(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="CUSTOMER">Customer Khata</option>
            <option value="SUPPLIER">Supplier Khata</option>
          </select>
        </div>

        <div className="md:col-span-4">
          <label className="block font-semibold text-slate-700 mb-1">Select Party</label>
          <select
            value={partyId}
            onChange={(e) => setPartyId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            {parties.length === 0 && <option value="">No parties found</option>}
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name || p.supplier_name || p.name} ({p.mobile || p.phone || ''})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block font-semibold text-slate-700 mb-1">Indian FY</label>
          <select
            value={fy}
            onChange={(e) => {
              setFy(e.target.value);
              setFrom('');
              setTo('');
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="2026-27">FY 2026-27</option>
            <option value="2025-26">FY 2025-26</option>
            <option value="2024-25">FY 2024-25</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block font-semibold text-slate-700 mb-1">From</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
        </div>

        <div className="md:col-span-2 flex gap-1.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-2.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
          <button
            type="button"
            onClick={handleWhatsAppShare}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-2 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" /> WA
          </button>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-500">
          Loading ledger statement...
        </div>
      ) : !statement ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-500">
          Select a customer or supplier above to view their Khata statement.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] text-slate-500">Opening Balance ({statement.opening_side})</p>
              <p className="text-base font-bold text-slate-900">{formatINR(statement.opening_balance)}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] text-slate-500">Total Debit (Dr)</p>
              <p className="text-base font-bold text-slate-900">{formatINR(statement.total_debit)}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-3.5">
              <p className="text-[11px] text-slate-500">Total Credit (Cr)</p>
              <p className="text-base font-bold text-emerald-700">{formatINR(statement.total_credit)}</p>
            </div>
            <div className="bg-blue-50/50 rounded-xl border border-[#0F3D91]/30 p-3.5">
              <p className="text-[11px] text-[#0F3D91] font-semibold">
                Closing Balance ({statement.closing_side})
              </p>
              <p className="text-base font-bold text-[#0F3D91]">{formatINR(statement.closing_balance)}</p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2 font-bold text-slate-800">
              <BookOpen className="w-4 h-4 text-[#0F3D91]" />
              Khata Statement — {statement.party.name} (FY {statement.financial_year})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="py-2.5 px-4">Date</th>
                    <th className="py-2.5 px-4">Voucher / Ref No.</th>
                    <th className="py-2.5 px-4">Narration</th>
                    <th className="py-2.5 px-4 text-right">Debit (Dr)</th>
                    <th className="py-2.5 px-4 text-right">Credit (Cr)</th>
                    <th className="py-2.5 px-4 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50/60 font-semibold">
                    <td className="py-2.5 px-4">{formatIndianDate(statement.date_range.from)}</td>
                    <td className="py-2.5 px-4 font-mono">OPENING</td>
                    <td className="py-2.5 px-4">Opening Balance B/F</td>
                    <td className="py-2.5 px-4 text-right">—</td>
                    <td className="py-2.5 px-4 text-right">—</td>
                    <td className="py-2.5 px-4 text-right">
                      {formatINR(statement.opening_balance)} {statement.opening_side}
                    </td>
                  </tr>
                  {(statement.entries || []).map((e) => (
                    <tr key={`${e.reference_type}-${e.id}`} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4">{formatIndianDate(e.entry_date)}</td>
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#0F3D91]">{e.voucher_no}</td>
                      <td className="py-2.5 px-4 text-slate-700">{e.narration}</td>
                      <td className="py-2.5 px-4 text-right">
                        {e.debit_amount > 0 ? formatINR(e.debit_amount) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right text-emerald-700">
                        {e.credit_amount > 0 ? formatINR(e.credit_amount) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-slate-900">
                        {formatINR(e.balance_after)} {e.balance_side}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
