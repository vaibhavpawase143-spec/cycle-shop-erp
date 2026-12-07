import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Edit2,
  Eye,
  FileText,
  IndianRupee,
  Languages,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { formatINR, formatINRCompact, formatIndianDate } from '../utils/formatters';
import { PURCHASE_STRINGS } from '../i18n/purchaseStrings';
import PurchaseEntryModal from '../components/purchases/PurchaseEntryModal';
import PurchaseDetailModal from '../components/purchases/PurchaseDetailModal';

function PurchasesContent({ activeShop }) {
  const [lang, setLang] = useState('en');
  const t = PURCHASE_STRINGS[lang];

  const [tab, setTab] = useState('register'); // 'register' | 'returns'
  const [purchases, setPurchases] = useState([]);
  const [returnsList, setReturnsList] = useState([]);
  const [kpis, setKpis] = useState({
    total_bills_count: 0,
    total_purchases_amount: 0,
    total_gst_itc: 0,
    pending_payable: 0,
    short_received_count: 0,
    pending_pod_count: 0,
    price_restricted: false,
  });
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  // Reference data
  const [suppliers, setSuppliers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [brands, setBrands] = useState([]);
  const [models, setModels] = useState([]);
  const [variants, setVariants] = useState([]);

  // Filters
  const [q, setQ] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [podFilter, setPodFilter] = useState('ALL');
  const [shortOnly, setShortOnly] = useState(false);

  // Modals
  const [entryOpen, setEntryOpen] = useState(false);
  const [editPurchaseId, setEditPurchaseId] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedPurchaseId, setSelectedPurchaseId] = useState(null);

  const shopId = activeShop?.id || '';

  const loadReferenceData = useCallback(async () => {
    if (!shopId) return;
    try {
      const [supRes, compRes, brRes, modRes, varRes] = await Promise.all([
        apiClient.get('/suppliers', { params: { limit: 100 } }),
        apiClient.get('/masters/companies'),
        apiClient.get('/masters/brands'),
        apiClient.get('/masters/models'),
        apiClient.get('/masters/variants'),
      ]);
      setSuppliers(supRes.data.suppliers || []);
      setCompanies(compRes.data.companies || []);
      setBrands(brRes.data.brands || []);
      setModels(modRes.data.models || []);
      setVariants(varRes.data.variants || []);
    } catch (_err) {
      // Ignore partial reference errors
    }
  }, [shopId]);

  const loadPurchases = useCallback(
    async ({ append = false, cursor = null } = {}) => {
      if (!shopId) return;
      setLoading(true);
      try {
        const { data } = await apiClient.get('/purchases', {
          params: {
            q: q.trim() || undefined,
            supplierId: supplierFilter || undefined,
            from: from || undefined,
            to: to || undefined,
            podStatus: podFilter !== 'ALL' ? podFilter : undefined,
            shortOnly: shortOnly ? 'true' : undefined,
            cursor: cursor || undefined,
            limit: 25,
          },
        });
        setPurchases((prev) => (append ? [...prev, ...(data.purchases || [])] : data.purchases || []));
        if (data.kpis) setKpis(data.kpis);
        setNextCursor(data.next_cursor || null);
        setHasMore(Boolean(data.has_more));
      } catch (_err) {
        if (!append) setPurchases([]);
      } finally {
        setLoading(false);
      }
    },
    [shopId, q, supplierFilter, from, to, podFilter, shortOnly]
  );

  const loadReturns = useCallback(async () => {
    if (!shopId) return;
    try {
      const { data } = await apiClient.get('/purchases/returns', {
        params: {
          supplierId: supplierFilter || undefined,
          from: from || undefined,
          to: to || undefined,
        },
      });
      setReturnsList(data.returns || []);
    } catch (_err) {
      setReturnsList([]);
    }
  }, [shopId, supplierFilter, from, to]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (tab === 'register') {
        loadPurchases({ append: false, cursor: null });
      } else {
        loadReturns();
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [tab, loadPurchases, loadReturns]);

  function openNewModal() {
    setEditPurchaseId(null);
    setEntryOpen(true);
  }

  function openEditModal(id) {
    setEditPurchaseId(id);
    setEntryOpen(true);
  }

  function openDetail(id) {
    setSelectedPurchaseId(id);
    setDetailOpen(true);
  }

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F3D91]/10 text-[#0F3D91] flex items-center justify-center">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">{t.title}</h2>
            <p className="text-xs text-slate-500">{t.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLang((l) => (l === 'en' ? 'mr' : 'en'))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-[#0F3D91]" />
            {lang === 'en' ? 'EN / मराठी' : 'मराठी / EN'}
          </button>

          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.newPurchase.replace('+ ', '')}
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.totalPurchases}</span>
            <IndianRupee className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {kpis.price_restricted ? 'Masked' : formatINRCompact(kpis.total_purchases_amount)}
          </p>
          <p className="text-[11px] text-slate-500">{kpis.total_bills_count} purchase bill(s)</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.gstInput}</span>
            <FileText className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {kpis.price_restricted ? 'Masked' : formatINRCompact(kpis.total_gst_itc)}
          </p>
          <p className="text-[11px] text-slate-500">CGST + SGST + IGST</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.pendingPayable}</span>
            <ShoppingBag className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {kpis.price_restricted ? 'Masked' : formatINRCompact(kpis.pending_payable)}
          </p>
          <p className="text-[11px] text-slate-500">Unpaid / Partial bills</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.shortAndPod}</span>
            <Truck className="w-4 h-4 text-red-500" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {kpis.short_received_count} / {kpis.pending_pod_count}
          </p>
          <p className="text-[11px] text-slate-500">Short bills &bull; Pending POD</p>
        </div>
      </div>

      {/* Tabs + Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('register')}
              className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                tab === 'register' ? 'bg-[#0F3D91] text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {t.tabs.register}
            </button>
            <button
              type="button"
              onClick={() => setTab('returns')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                tab === 'returns' ? 'bg-[#0F3D91] text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t.tabs.returns}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          <div className="md:col-span-4 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2"
            />
          </div>
          <div className="md:col-span-2">
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
            >
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.supplier_name}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2 py-2"
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2 py-2"
            />
          </div>
          <div className="md:col-span-2">
            <select
              value={podFilter}
              onChange={(e) => setPodFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
            >
              <option value="ALL">POD: All</option>
              <option value="PENDING">POD: Pending</option>
              <option value="RECEIVED">POD: Received</option>
              <option value="DISPUTED">POD: Disputed</option>
            </select>
          </div>
          <div className="md:col-span-12">
            <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={shortOnly}
                onChange={(e) => setShortOnly(e.target.checked)}
              />
              {t.shortOnly}
            </label>
          </div>
        </div>
      </div>

      {/* Register Table or Returns Table */}
      {tab === 'register' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {loading && purchases.length === 0 ? (
            <p className="text-xs text-slate-500 p-10 text-center">Loading purchase register...</p>
          ) : purchases.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 space-y-3">
              <p>No purchase bills found for the current filters.</p>
              <button
                type="button"
                onClick={openNewModal}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Create First Purchase Bill
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="py-3 px-4">PUR No. &amp; Date</th>
                    <th className="py-3 px-4">Supplier &amp; State</th>
                    <th className="py-3 px-4">Supplier Inv No.</th>
                    <th className="py-3 px-4">Qty (Inv / Rec / Short)</th>
                    <th className="py-3 px-4 text-right">Grand Total</th>
                    <th className="py-3 px-4 text-right">Balance</th>
                    <th className="py-3 px-4">POD Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchases.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => openDetail(p.id)}
                          className="font-mono font-bold text-[#0F3D91] hover:underline cursor-pointer"
                        >
                          {p.internal_pur_no}
                        </button>
                        <p className="text-[11px] text-slate-500">{formatIndianDate(p.effective_invoice_date)}</p>
                      </td>

                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{p.supplier_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {p.place_of_supply || p.supplier_state} &bull; {p.status}
                        </p>
                      </td>

                      <td className="py-3 px-4">
                        <p className="font-mono font-medium text-slate-800">{p.supplier_invoice_no}</p>
                        {p.gr_rr_gcn_no && (
                          <p className="text-[11px] text-slate-500">GCN: {p.gr_rr_gcn_no}</p>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <span className="font-semibold text-slate-800">
                          {p.total_invoiced_qty} / {p.total_received_qty} PCS
                        </span>
                        {p.total_short_qty > 0 && (
                          <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-amber-50 text-amber-800 px-1.5 py-0.5 text-[10px] font-bold">
                            <AlertTriangle className="w-3 h-3" /> {p.total_short_qty} Short
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right font-bold text-slate-900">
                        {p.price_restricted ? 'Masked' : formatINR(p.grand_total)}
                      </td>

                      <td className="py-3 px-4 text-right font-semibold text-slate-700">
                        {p.price_restricted ? 'Masked' : formatINR(p.balance_amount)}
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            p.pod_status === 'RECEIVED'
                              ? 'bg-emerald-50 text-emerald-700'
                              : p.pod_status === 'DISPUTED'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {p.pod_status}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="View / POD / Return"
                            onClick={() => openDetail(p.id)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-[#0F3D91] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Edit Bill"
                            onClick={() => openEditModal(p.id)}
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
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
                onClick={() => loadPurchases({ append: true, cursor: nextCursor })}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {loading ? 'Loading...' : 'Load More Purchases'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {returnsList.length === 0 ? (
            <p className="text-xs text-slate-500 p-10 text-center">No purchase returns / credit notes recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="py-3 px-4">Credit Note #</th>
                    <th className="py-3 px-4">Return Date</th>
                    <th className="py-3 px-4">PUR No. / Supplier</th>
                    <th className="py-3 px-4">Frame No. &amp; Model</th>
                    <th className="py-3 px-4">Reason</th>
                    <th className="py-3 px-4 text-right">Return Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {returnsList.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-bold text-[#0F3D91]">{r.credit_note_no || '—'}</td>
                      <td className="py-3 px-4">{formatIndianDate(r.return_date)}</td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{r.supplier_name}</p>
                        <p className="text-[11px] text-slate-500 font-mono">{r.internal_pur_no}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-mono font-semibold">{r.frame_number}</p>
                        <p className="text-[11px] text-slate-500">{r.model_name} ({r.sku})</p>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{r.reason}</td>
                      <td className="py-3 px-4 text-right font-bold text-slate-900">
                        {r.price_restricted ? 'Masked' : formatINR(r.return_amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <PurchaseEntryModal
        open={entryOpen}
        onClose={() => setEntryOpen(false)}
        onSaved={() => loadPurchases({ append: false, cursor: null })}
        editPurchaseId={editPurchaseId}
        suppliers={suppliers}
        companies={companies}
        brands={brands}
        models={models}
        variants={variants}
      />

      <PurchaseDetailModal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        purchaseId={selectedPurchaseId}
        onChanged={() => {
          loadPurchases({ append: false, cursor: null });
          if (tab === 'returns') loadReturns();
        }}
      />
    </div>
  );
}

export default function PurchasesPage() {
  return (
    <AppShell>
      {({ activeShop }) => <PurchasesContent activeShop={activeShop} />}
    </AppShell>
  );
}
