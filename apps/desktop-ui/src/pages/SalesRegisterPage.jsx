import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Ban,
  Edit3,
  Eye,
  FileText,
  IndianRupee,
  LayoutTemplate,
  MessageCircle,
  MessageSquare,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import { emitDataUpdated, useAutoRefresh } from '../utils/dataSync';
import apiClient from '../api/client';
import { formatINR, formatINRCompact, formatDateTime } from '../utils/formatters';
import { emptyIfZero, sanitizeNumericInput } from '../utils/numericInput';
import { buildSmsInvoiceUrl, buildWhatsAppInvoiceUrl, shareInvoiceWhatsAppWithPdf } from '../utils/barcodeAndWhatsapp';
import { SALES_STRINGS } from '../i18n/salesStrings';
import { useLanguage } from '../i18n/LanguageContext';
import InvoicePrintModal from '../components/sales/InvoicePrintModal';
import QuotationPrintModal from '../components/sales/QuotationPrintModal';
import SalesReturnModal from '../components/sales/SalesReturnModal';
import WarrantyCheckDrawer from '../components/sales/WarrantyCheckDrawer';

function SalesRegisterContent({ activeShop }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [registerTab, setRegisterTab] = useState(
    searchParams.get('tab') === 'estimations' ? 'estimations' : 'invoices'
  );
  const [estimations, setEstimations] = useState([]);
  const [estPrintData, setEstPrintData] = useState(null);
  const [estAutoPrint, setEstAutoPrint] = useState(false);
  const { language } = useLanguage();
  const t = SALES_STRINGS[language] || SALES_STRINGS.en;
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
  const [waNotice, setWaNotice] = useState(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnInvoiceId, setReturnInvoiceId] = useState(null);
  const [warrantyOpen, setWarrantyOpen] = useState(false);

  // Update Bill & Dual-Confirmation Delete Bill
  const [editInvoice, setEditInvoice] = useState(null);
  const [editForm, setEditForm] = useState({
    customer_name: '',
    customer_mobile: '',
    customer_address: '',
    salesman_name: '',
    discount_amount: '',
    cash_amount: '',
    upi_amount: '',
    bank_amount: '',
    card_amount: '',
    notes: '',
  });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteStep, setDeleteStep] = useState(1);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');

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

  async function loadEstimations() {
    if (!shopId) return;
    try {
      const { data } = await apiClient.get('/sales/estimations');
      setEstimations(data.estimations || []);
    } catch {
      setEstimations([]);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      loadInvoices({ append: false, cursor: null });
      loadEstimations();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadInvoices]);

  useAutoRefresh(
    ['sales', 'stock', 'settings'],
    () => {
      loadInvoices({ append: false, cursor: null });
      loadEstimations();
    },
    { enabled: Boolean(shopId) }
  );

  useEffect(() => {
    const previewId = location.state?.previewInvoiceId;
    if (previewId && shopId) {
      handleViewPrint(previewId);
      navigate(location.pathname + location.search, { replace: true, state: {} });
    }
  }, [location.state?.previewInvoiceId, shopId]);

  async function handleViewPrint(id) {
    try {
      const { data } = await apiClient.get(`/sales/invoices/${id}`);
      setPrintInvoice(data.invoice);
      setPrintOpen(true);
    } catch (err) {
      alert(err.response?.data?.error || t.failedLoadInvoice);
    }
  }

  async function handleCancelInvoice(inv) {
    const reason = window.prompt(`${t.cancelPrompt} ${inv.invoice_no}? ${t.cancellationReason}`);
    if (reason === null) return;
    try {
      await apiClient.post(`/sales/invoices/${inv.id}/cancel`, { reason });
      loadInvoices({ append: false, cursor: null });
    } catch (err) {
      alert(err.response?.data?.error || t.failedCancel);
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
          <p className="text-[11px] text-slate-500">{t.customerReceivable}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.kpis.returns}</span>
            <RotateCcw className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{kpis.returns_count}</p>
          <p className="text-[11px] text-slate-500">{t.processedReturns}</p>
        </div>
      </div>

      {/* Payment Mode Collection Summary Bar */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
        <span className="font-bold text-slate-700 uppercase tracking-wide">
          Payment Mode Collection Summary
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <span>Cash: <strong className="text-emerald-700">{formatINR(kpis.cash_collected || 0)}</strong></span>
          <span>UPI: <strong className="text-sky-700">{formatINR(kpis.upi_collected || 0)}</strong></span>
          <span>Card: <strong className="text-indigo-700">{formatINR(kpis.card_collected || 0)}</strong></span>
          <span>Bank: <strong className="text-slate-800">{formatINR(kpis.bank_collected || 0)}</strong></span>
          <span className="border-l border-slate-200 pl-3">
            Total Collected: <strong className="text-[#0F3D91]">{formatINR(kpis.total_collected || 0)}</strong>
          </span>
        </div>
      </div>

      {/* Invoices vs Estimations Switcher */}
      {waNotice && (
        <div className={`rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
          waNotice.badge?.includes('API')
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}>
          <span>
            <strong>{waNotice.badge || 'WhatsApp Ready'}</strong>
            {waNotice.filePath ? ` — ${waNotice.filePath}` : ''}
          </span>
          <button type="button" onClick={() => setWaNotice(null)} className="text-[11px] font-bold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-xs">
        <button
          type="button"
          onClick={() => setRegisterTab('invoices')}
          className={`rounded-lg px-4 py-2 font-bold cursor-pointer ${
            registerTab === 'invoices' ? 'bg-[#0F3D91] text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          Sales Invoices ({invoices.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setRegisterTab('estimations');
            loadEstimations();
          }}
          className={`rounded-lg px-4 py-2 font-bold cursor-pointer ${
            registerTab === 'estimations' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700'
          }`}
        >
          Estimations / Quotations ({estimations.length})
        </button>
      </div>

      {registerTab === 'estimations' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto text-xs">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="py-3 px-4">{t.estimateNo}</th>
                <th className="py-3 px-4">{t.customer}</th>
                <th className="py-3 px-4 text-right">{t.grandTotal}</th>
                <th className="py-3 px-4">{t.status}</th>
                <th className="py-3 px-4 text-right">{t.actions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {estimations.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No estimations saved yet. Create one from POS Billing (&quot;Save Estimation&quot;).
                  </td>
                </tr>
              ) : (
                estimations.map((est) => (
                  <tr key={est.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <p className="font-mono font-bold text-indigo-700">{est.estimate_no}</p>
                      <p className="text-[11px] text-slate-500">{formatDateTime(est.created_at)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{est.customer_name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">{est.customer_mobile || 'Walk-in'}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-slate-900">
                      {formatINR(est.grand_total)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          est.status === 'CONVERTED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-indigo-50 text-indigo-700'
                        }`}
                      >
                        {est.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const { data } = await apiClient.get(`/sales/estimations/${est.id}`);
                            setEstAutoPrint(false);
                            setEstPrintData(data.estimation || est);
                          } catch {
                            setEstAutoPrint(false);
                            setEstPrintData(est);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" /> {language === 'mr' ? 'प्रिव्ह्यू' : 'Preview'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const { data } = await apiClient.get(`/sales/estimations/${est.id}`);
                            setEstAutoPrint(true);
                            setEstPrintData(data.estimation || est);
                          } catch {
                            setEstAutoPrint(true);
                            setEstPrintData(est);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" /> {language === 'mr' ? 'प्रिंट' : 'Print'}
                      </button>
                      <a
                        href={buildWhatsAppInvoiceUrl(est, activeShop?.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700"
                      >
                        <MessageCircle className="w-3 h-3" /> WhatsApp
                      </a>
                      <a
                        href={buildSmsInvoiceUrl(est, activeShop?.name)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-700"
                      >
                        <MessageSquare className="w-3 h-3" /> SMS
                      </a>
                      {est.status === 'OPEN' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiClient.post(`/sales/estimations/${est.id}/convert-to-invoice`, {});
                              await Promise.all([loadEstimations(), loadInvoices({ append: false, cursor: null })]);
                              emitDataUpdated('sales');
                              setRegisterTab('invoices');
                            } catch (err) {
                              alert(err.response?.data?.error || t.failedConvert);
                            }
                          }}
                          className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                        >
                          Convert to Bill
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          await apiClient.delete(`/sales/estimations/${est.id}`);
                          await loadEstimations();
                        }}
                        className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700 cursor-pointer"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <>
      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs">
        <div className="md:col-span-4 relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.searchInvoices}
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2"
          />
        </div>
        <div className="md:col-span-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="ALL">{t.typeAll}</option>
            <option value="RETAIL">{t.retail}</option>
            <option value="WHOLESALE">{t.wholesale}</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <select
            value={payFilter}
            onChange={(e) => setPayFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="ALL">{t.paymentAll}</option>
            <option value="PAID">{t.paid}</option>
            <option value="PARTIAL">{t.partial}</option>
            <option value="UNPAID">{t.unpaid}</option>
          </select>
        </div>
        <div className="md:col-span-2">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2" />
        </div>
        <div className="md:col-span-2">
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2" />
        </div>
        {(q || typeFilter !== 'ALL' || payFilter !== 'ALL' || from || to) && (
          <div className="md:col-span-12 flex justify-end">
            <button
              type="button"
              onClick={() => {
                setQ('');
                setTypeFilter('ALL');
                setPayFilter('ALL');
                setFrom('');
                setTo('');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Clear Filter
            </button>
          </div>
        )}
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading && invoices.length === 0 ? (
          <p className="text-xs text-slate-500 p-10 text-center">{t.loading}</p>
        ) : invoices.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 space-y-3">
            <p>{t.noInvoices}</p>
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
                  <th className="py-3 px-4">{t.invoiceDate}</th>
                  <th className="py-3 px-4">{t.customer}</th>
                  <th className="py-3 px-4">{t.frameNumbers}</th>
                  <th className="py-3 px-4 text-right">{t.grandTotal}</th>
                  <th className="py-3 px-4 text-right">{t.balance}</th>
                  <th className="py-3 px-4">{t.status}</th>
                  <th className="py-3 px-4 text-right">{t.actions}</th>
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
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await shareInvoiceWhatsAppWithPdf({ invoice: inv, shopNameFallback: activeShop?.name });
                            setWaNotice(res);
                          }}
                          title={`${t.sendWhatsapp} (PDF)`}
                          className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                        <a
                          href={buildSmsInvoiceUrl(inv, activeShop?.name)}
                          title={t.sendSms}
                          className="p-1.5 rounded-lg border border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          title={t.viewReprint}
                          onClick={() => handleViewPrint(inv.id)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-[#0F3D91] cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {inv.status !== 'CANCELLED' && inv.status !== 'RETURNED' && (
                          <>
                            <button
                              type="button"
                              title={language === 'mr' ? 'बिल संपादित करा' : 'Edit Bill'}
                              onClick={() => navigate(`/sales/edit/${inv.id}`)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-blue-50 hover:text-[#0F3D91] font-semibold text-[11px] cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" /> {language === 'mr' ? 'संपादित करा' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              title={t.salesReturn}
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
                              title={t.deleteBill}
                              onClick={() => {
                                setDeleteTarget(inv);
                                setDeleteStep(1);
                                setDeleteConfirmChecked(false);
                                setDeleteReason('');
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
              {loading ? (language === 'mr' ? 'लोड होत आहे...' : 'Loading...') : (language === 'mr' ? 'अधिक पावत्या लोड करा' : 'Load More Invoices')}
            </button>
          </div>
        )}
      </div>
        </>
      )}

      <InvoicePrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        invoice={printInvoice}
        onEdit={
          printInvoice?.id
            ? () => {
                const targetId = printInvoice.id;
                setPrintOpen(false);
                navigate(`/sales/edit/${targetId}`);
              }
            : null
        }
      />
      <SalesReturnModal
        open={returnOpen}
        onClose={() => setReturnOpen(false)}
        invoiceId={returnInvoiceId}
        onSaved={() => loadInvoices({ append: false, cursor: null })}
      />
      <WarrantyCheckDrawer open={warrantyOpen} onClose={() => setWarrantyOpen(false)} />

      {/* Update Bill Modal */}
      {editInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            className="bg-white rounded-xl max-w-md w-full max-h-[90vh] overflow-y-auto p-6 space-y-3.5 shadow-2xl text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiClient.put(`/sales/invoices/${editInvoice.id}`, {
                  customer_name: editForm.customer_name,
                  customer_mobile: editForm.customer_mobile,
                  customer_address: editForm.customer_address,
                  salesman_name: editForm.salesman_name,
                  discount_amount: Number(editForm.discount_amount || 0),
                  payment_splits: {
                    cash_amount: Number(editForm.cash_amount || 0),
                    upi_amount: Number(editForm.upi_amount || 0),
                    bank_amount: Number(editForm.bank_amount || 0),
                    card_amount: Number(editForm.card_amount || 0),
                  },
                  notes: editForm.notes,
                });
                setEditInvoice(null);
                emitDataUpdated('sales');
                await loadInvoices({ append: false, cursor: null });
              } catch (err) {
                alert(err.response?.data?.error || t.failedUpdate);
              }
            }}
          >
            <h3 className="text-base font-bold text-slate-900">
              Update Bill — {editInvoice.invoice_no || editInvoice.invoice_number}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Name</label>
                <input
                  type="text"
                  value={editForm.customer_name}
                  onChange={(e) => setEditForm({ ...editForm, customer_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mobile</label>
                <input
                  type="text"
                  value={editForm.customer_mobile}
                  onChange={(e) => setEditForm({ ...editForm, customer_mobile: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Address</label>
                <input
                  type="text"
                  value={editForm.customer_address}
                  onChange={(e) => setEditForm({ ...editForm, customer_address: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Salesman</label>
                <input
                  type="text"
                  value={editForm.salesman_name}
                  onChange={(e) => setEditForm({ ...editForm, salesman_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t.discount}</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={editForm.discount_amount}
                  onChange={(e) => setEditForm({ ...editForm, discount_amount: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t.cashPaid}</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={editForm.cash_amount}
                  onChange={(e) => setEditForm({ ...editForm, cash_amount: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t.upiPaid}</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={editForm.upi_amount}
                  onChange={(e) => setEditForm({ ...editForm, upi_amount: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{t.cardBankPaid}</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={editForm.card_amount}
                  onChange={(e) => setEditForm({ ...editForm, card_amount: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">{t.notes}</label>
              <input
                type="text"
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditInvoice(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
              >
                {language === 'mr' ? 'रद्द करा' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white cursor-pointer"
              >
                Save Bill Updates
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dual Confirmation Delete Bill Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <h3 className="text-base font-bold text-red-700">
              Delete Bill ({deleteTarget.invoice_no || deleteTarget.invoice_number}) — Step {deleteStep} of 2
            </h3>

            {deleteStep === 1 ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
                  <p className="font-bold">{t.impactSummary}</p>
                  <p>&bull; Sold cycle frame(s) {(deleteTarget.frames || []).join(', ')} will be restored to <strong>AVAILABLE</strong>.</p>
                  <p>&bull; Customer Due balance &amp; payment ledger entries ({formatINR(deleteTarget.grand_total)}) will be reversed.</p>
                  <p>&bull; An immutable <strong>INVOICE_DELETED</strong> audit log will be recorded.</p>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
                  >
                    {language === 'mr' ? 'रद्द करा' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteStep(2)}
                    className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white cursor-pointer"
                  >
                    Proceed to Final Confirmation &rarr;
                  </button>
                </div>
              </div>
            ) : (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!deleteConfirmChecked || !deleteReason.trim()) return;
                  try {
                    await apiClient.delete(`/sales/invoices/${deleteTarget.id}`, {
                      data: {
                        confirm_step_1: true,
                        confirm_step_2: true,
                        reason: deleteReason.trim(),
                      },
                    });
                    setDeleteTarget(null);
                    emitDataUpdated('sales');
                    await loadInvoices({ append: false, cursor: null });
                  } catch (err) {
                    alert(err.response?.data?.error || t.failedDelete);
                  }
                }}
              >
                <label className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-800 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteConfirmChecked}
                    onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>{t.confirmDelete}</span>
                </label>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Deletion Reason <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder={t.deleteReasonPlaceholder}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteStep(1)}
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
                  >
                    &larr; Back
                  </button>
                  <button
                    type="submit"
                    disabled={!deleteConfirmChecked || !deleteReason.trim()}
                    className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    Confirm Delete Bill
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <QuotationPrintModal
        open={Boolean(estPrintData)}
        onClose={() => {
          setEstPrintData(null);
          setEstAutoPrint(false);
        }}
        data={estPrintData}
        activeShop={activeShop}
        autoPrint={estAutoPrint}
      />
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
