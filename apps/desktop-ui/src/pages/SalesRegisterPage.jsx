import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  FileText,
  IndianRupee,
  Languages,
  LayoutTemplate,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { formatINR, formatINRCompact, formatDateTime } from '../utils/formatters';
import { buildWhatsAppInvoiceUrl } from '../utils/barcodeAndWhatsapp';
import { SALES_STRINGS } from '../i18n/salesStrings';
import InvoicePrintModal from '../components/sales/InvoicePrintModal';
import SalesReturnModal from '../components/sales/SalesReturnModal';
import WarrantyCheckDrawer from '../components/sales/WarrantyCheckDrawer';

function SalesRegisterContent({ activeShop }) {
  const [lang, setLang] = useState('en');
  const t = SALES_STRINGS[lang];
  const shopId = activeShop?.id || '';

  const [invoices, setInvoices] = useState([]);
  const [kpis, setKpis] = useState({
    invoices_count: 0,
    total_sales: 0,
    cash_collected: 0,
    upi_bank_collected: 0,
    new_credit_udhar: 0,
    returns_count: 0,
  });
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [payFilter, setPayFilter] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [printOpen, setPrintOpen] = useState(false);
  const [printInvoice, setPrintInvoice] = useState(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnInvoiceId, setReturnInvoiceId] = useState(null);
  const [warrantyOpen, setWarrantyOpen] = useState(false);

  const loadInvoices = useCallback(
    async ({ append = false, cursor = null } = {}) => {
      if (!shopId) return;
      setLoading(true);
      try {
        const { data } = await apiClient.get('/sales/invoices', {
          params: {
            q: q.trim() || undefined,
            invoice_type: typeFilter !== 'ALL' ? typeFilter : undefined,
            payment_status: payFilter !== 'ALL' ? payFilter : undefined,
            from: from || undefined,
            to: to || undefined,
            cursor: cursor || undefined,
            limit: 25,
          },
        });
        setInvoices((prev) => (append ? [...prev, ...(data.invoices || [])] : data.invoices || []));
        if (data.kpis) setKpis(data.kpis);
        setNextCursor(data.next_cursor || null);
        setHasMore(Boolean(data.has_more));
      } catch (_err) {
        if (!append) setInvoices([]);
      } finally {
        setLoading(false);
      }
    },
    [shopId, q, typeFilter, payFilter, from, to]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      loadInvoices({ append: false, cursor: null });
    }, 180);
    return () => clearTimeout(timer);
  }, [loadInvoices]);

  async function handleViewPrint(id) {
    try {
      const { data } = await apiClient.get(`/sales/invoices/${id}`);
      setPrintInvoice(data.invoice);
      setPrintOpen(true);
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to load invoice');
    }
  }

  async function handleCancelInvoice(inv) {
    const reason = window.prompt(`Cancel invoice ${inv.invoice_no}? Enter cancellation reason:`);
    if (reason === null) return;
    try {
      await apiClient.post(`/sales/invoices/${inv.id}/cancel`, { reason });
      loadInvoices({ append: false, cursor: null });
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to cancel invoice');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F3D91]/10 text-[#0F3D91] flex items-center justify-center">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">{t.registerTitle}</h2>
            <p className="text-xs text-slate-500">{t.registerSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setLang((l) => (l === 'en' ? 'mr' : 'en'))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-[#0F3D91]" />
            {lang === 'en' ? 'EN / मराठी' : 'मराठी / EN'}
          </button>

          <button
            type="button"
            onClick={() => setWarrantyOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#0F3D91]" />
            {t.warrantyCheck}
          </button>

          <Link
            to="/sales/quotations"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileText className="w-3.5 h-3.5 text-[#0F3D91]" />
            {t.quotations}
          </Link>

          <Link
            to="/sales/templates"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LayoutTemplate className="w-3.5 h-3.5 text-[#0F3D91]" />
            {t.templates}
          </Link>

          <Link
            to="/sales/new"
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white hover:bg-[#0c3176]"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.newBill.replace('+ ', '')}
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.kpis.totalSales}</span>
            <IndianRupee className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(kpis.total_sales)}</p>
          <p className="text-[11px] text-slate-500">{kpis.invoices_count} bill(s)</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.kpis.cashCollected}</span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(kpis.cash_collected)}</p>
          <p className="text-[11px] text-slate-500">{formatINR(kpis.cash_collected)}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.kpis.upiBank}</span>
            <Receipt className="w-4 h-4 text-sky-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(kpis.upi_bank_collected)}</p>
          <p className="text-[11px] text-slate-500">{formatINR(kpis.upi_bank_collected)}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.kpis.creditUdhar}</span>
            <IndianRupee className="w-4 h-4 text-red-500" />
          </div>
          <p className="text-xl font-bold text-red-700">{formatINRCompact(kpis.new_credit_udhar)}</p>
          <p className="text-[11px] text-slate-500">Customer receivable</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.kpis.returns}</span>
            <RotateCcw className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{kpis.returns_count}</p>
          <p className="text-[11px] text-slate-500">Processed returns</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs">
        <div className="md:col-span-4 relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search Invoice #, Frame No., Customer Name or Mobile..."
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2"
          />
        </div>
        <div className="md:col-span-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="ALL">Type: All</option>
            <option value="RETAIL">Retail (RET)</option>
            <option value="WHOLESALE">Wholesale (WHO)</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={payFilter}
            onChange={(e) => setPayFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="ALL">Payment: All</option>
            <option value="PAID">Paid</option>
            <option value="PARTIAL">Partial</option>
            <option value="UNPAID">Unpaid (Udhar)</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2" />
        </div>
        <div className="md:col-span-2">
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2" />
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading && invoices.length === 0 ? (
          <p className="text-xs text-slate-500 p-10 text-center">Loading sales invoices...</p>
        ) : invoices.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 space-y-3">
            <p>No sales invoices recorded yet.</p>
            <Link
              to="/sales/new"
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white"
            >
              <Plus className="w-3.5 h-3.5" /> Create First Sale Bill
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Invoice No. &amp; Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Frame Numbers</th>
                  <th className="py-3 px-4 text-right">Grand Total</th>
                  <th className="py-3 px-4 text-right">Balance</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => handleViewPrint(inv.id)}
                        className="font-mono font-bold text-[#0F3D91] hover:underline cursor-pointer"
                      >
                        {inv.invoice_no || inv.invoice_number}
                      </button>
                      <p className="text-[11px] text-slate-500">{formatDateTime(inv.invoice_date)}</p>
                    </td>

                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{inv.customer_name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">{inv.customer_mobile}</p>
                    </td>

                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {(inv.frames || []).map((f) => (
                          <span key={f} className="rounded bg-blue-50 text-[#0F3D91] px-1.5 py-0.5 font-mono text-[10px] font-bold">
                            {f}
                          </span>
                        ))}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right font-bold text-slate-900">
                      {formatINR(inv.grand_total)}
                    </td>

                    <td className="py-3 px-4 text-right font-semibold text-red-700">
                      {Number(inv.balance_amount) > 0 ? formatINR(inv.balance_amount) : '—'}
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          inv.status === 'CANCELLED'
                            ? 'bg-red-50 text-red-700'
                            : inv.payment_status === 'PAID'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {inv.status === 'CONFIRMED' ? inv.payment_status : inv.status}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <a
                          href={buildWhatsAppInvoiceUrl(inv, activeShop?.name)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Send Bill on WhatsApp"
                          className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          title="View / Reprint"
                          onClick={() => handleViewPrint(inv.id)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-[#0F3D91] cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {inv.status !== 'CANCELLED' && inv.status !== 'RETURNED' && (
                          <>
                            <button
                              type="button"
                              title="Sales Return / Exchange"
                              onClick={() => {
                                setReturnInvoiceId(inv.id);
                                setReturnOpen(true);
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-amber-50 hover:text-amber-700 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Cancel Bill"
                              onClick={() => handleCancelInvoice(inv)}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasMore && (
          <div className="p-3 border-t border-slate-100 flex justify-center">
            <button
              type="button"
              disabled={loading}
              onClick={() => loadInvoices({ append: true, cursor: nextCursor })}
              className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {loading ? 'Loading...' : 'Load More Invoices'}
            </button>
          </div>
        )}
      </div>

      <InvoicePrintModal open={printOpen} onClose={() => setPrintOpen(false)} invoice={printInvoice} />
      <SalesReturnModal
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        invoiceId={returnInvoiceId}
        onSaved={() => loadInvoices({ append: false, cursor: null })}
      />
      <WarrantyCheckDrawer open={warrantyOpen} onClose={() => setWarrantyOpen(false)} />
    </div>
  );
}

export default function SalesRegisterPage() {
  return (
    <AppShell>
      {({ activeShop }) => <SalesRegisterContent activeShop={activeShop} />}
    </AppShell>
  );
}
