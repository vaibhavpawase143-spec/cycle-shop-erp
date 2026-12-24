import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  ShoppingCart,
  Wrench,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import SparePartsGrnPanel from '../components/spareparts/SparePartsGrnPanel';

const MOBILE_RE = /^[6-9]\d{9}$/;

function makeIdempKey(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function SparePartsPage() {
  const { authUser } = useAuth();
  const isOwner = String(authUser?.user?.role || authUser?.role || '').toUpperCase() === 'OWNER';

  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [planBlocked, setPlanBlocked] = useState(null);
  const [banner, setBanner] = useState(null);
  const [pageMode, setPageMode] = useState('COUNTER'); // COUNTER | GRN
  const [pastReturns, setPastReturns] = useState([]);
  const [stocktakes, setStocktakes] = useState([]);
  const [rejectReason, setRejectReason] = useState('');

  // Add part (Owner only)
  const [newPart, setNewPart] = useState({
    sku: '',
    name: '',
    alias: '',
    unit_code: 'PC',
    allow_pair_split: true,
    purchase_price: '',
    selling_price: '',
    stock_qty: '',
  });

  // Counter Sale / Return state
  const [selectedPart, setSelectedPart] = useState(null);
  const [actionTab, setActionTab] = useState('SALE'); // SALE | RETURN | STOCKTAKE
  const [mobile, setMobile] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [qty, setQty] = useState('1');
  const [unitMode, setUnitMode] = useState('PC');
  const [invoiceId, setInvoiceId] = useState('');
  const [disposition, setDisposition] = useState('RESTOCK');
  const [reason, setReason] = useState('');
  const [stocktakeId, setStocktakeId] = useState('');
  const [countQty, setCountQty] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadParts(q = search) {
    setLoading(true);
    setPlanBlocked(null);
    try {
      const { data } = await apiClient.get('/spare-parts', { params: q ? { search: q } : {} });
      setItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      const resp = err?.response;
      if (resp?.status === 403 && resp?.data?.code === 'PLAN_UPGRADE_REQUIRED') {
        setPlanBlocked(resp.data);
      } else {
        setBanner({ type: 'error', text: resp?.data?.error || 'Failed to load spare parts' });
      }
    } finally {
      setLoading(false);
    }
  }

  async function loadPastReturns() {
    try {
      const { data } = await apiClient.get('/spare-parts/returns');
      setPastReturns(Array.isArray(data?.returns) ? data.returns : []);
    } catch {
      // handled cleanly by planBlocked / banner if needed
    }
  }

  async function loadStocktakes() {
    try {
      const { data } = await apiClient.get('/spare-parts/stocktakes', { params: { limit: 20 } });
      setStocktakes(Array.isArray(data?.stocktakes) ? data.stocktakes : []);
    } catch {
      // handled cleanly by planBlocked / banner if needed
    }
  }

  useEffect(() => {
    loadParts('');
    loadPastReturns();
    loadStocktakes();
  }, []);

  async function handleCreatePart(e) {
    e.preventDefault();
    setBanner(null);
    try {
      await apiClient.post('/spare-parts', {
        ...newPart,
        purchase_price: Number(newPart.purchase_price || 0),
        selling_price: Number(newPart.selling_price || 0),
        stock_qty: Number(newPart.stock_qty || 0),
      });
      setNewPart({
        sku: '',
        name: '',
        alias: '',
        unit_code: 'PC',
        allow_pair_split: true,
        purchase_price: '',
        selling_price: '',
        stock_qty: '',
      });
      setBanner({ type: 'success', text: 'Spare part added.' });
      await loadParts();
    } catch (err) {
      setBanner({ type: 'error', text: err?.response?.data?.error || 'Failed to add spare part' });
    }
  }

  async function handleSplitPair(part) {
    setBanner(null);
    try {
      const { data } = await apiClient.post(`/spare-parts/${part.id}/split-pair`, {
        qty: 1,
        unit_mode: 'PC',
        idempotency_key: makeIdempKey('split'),
        reason: 'Counter 1-PC pair split',
      });
      setBanner({
        type: 'success',
        text: `Issued 1 PC from ${part.sku}. Remaining base qty: ${data?.part?.stock_qty ?? ''}`,
      });
      await loadParts();
    } catch (err) {
      setBanner({ type: 'error', text: err?.response?.data?.error || 'Split failed' });
    }
  }

  async function handleCounterAction(e) {
    e.preventDefault();
    if (!selectedPart) return;
    setBanner(null);

    if (actionTab === 'SALE' || actionTab === 'RETURN') {
      if (!MOBILE_RE.test(mobile.trim()) || mobile.trim() === '0000000000') {
        setBanner({ type: 'error', text: 'Valid 10-digit Indian mobile number (6-9xxxxxxxxx) is compulsory.' });
        return;
      }
    }

    setSubmitting(true);
    try {
      if (actionTab === 'SALE') {
        const { data } = await apiClient.post('/spare-parts/sales', {
          customer_mobile: mobile.trim(),
          customer_name: customerName.trim() || undefined,
          idempotency_key: makeIdempKey('sale'),
          items: [{ spare_part_id: selectedPart.id, qty: Number(qty || 1), unit_mode: unitMode }],
        });
        setBanner({ type: 'success', text: `Bill ${data?.invoice?.invoice_no || ''} saved.` });
      } else if (actionTab === 'RETURN') {
        await apiClient.post('/spare-parts/returns', {
          original_invoice_id: invoiceId.trim(),
          customer_mobile: mobile.trim(),
          reason: reason.trim() || 'Counter return',
          idempotency_key: makeIdempKey('ret'),
          items: [{ spare_part_id: selectedPart.id, qty: Number(qty || 1), disposition }],
        });
        setBanner({ type: 'success', text: `Return recorded (${disposition}).` });
        await loadPastReturns();
      } else if (actionTab === 'STOCKTAKE') {
        let activeStId = stocktakeId.trim();
        if (!activeStId) {
          const created = await apiClient.post('/spare-parts/stocktakes', {});
          activeStId = created.data?.stocktake?.id || '';
          setStocktakeId(activeStId);
        }
        await apiClient.post(`/spare-parts/stocktakes/${activeStId}/submit`, {
          items: [{ spare_part_id: selectedPart.id, first_count_qty: Number(countQty || 0), reason: reason.trim() }],
        });
        setBanner({ type: 'success', text: `Stocktake ${activeStId.slice(0, 8)} submitted for Owner approval.` });
        await loadStocktakes();
      }
      await loadParts();
    } catch (err) {
      setBanner({ type: 'error', text: err?.response?.data?.error || 'Action failed' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproveStocktake(targetId = stocktakeId) {
    const cleanId = String(targetId || '').trim();
    if (!cleanId) return;
    setBanner(null);
    try {
      await apiClient.post(`/spare-parts/stocktakes/${cleanId}/approve`, {
        idempotency_key: makeIdempKey('st-app'),
      });
      setBanner({ type: 'success', text: 'Stocktake approved and stock updated.' });
      if (cleanId === stocktakeId) setStocktakeId('');
      await Promise.all([loadParts(), loadStocktakes()]);
    } catch (err) {
      setBanner({ type: 'error', text: err?.response?.data?.error || 'Approval failed' });
    }
  }

  async function handleRejectStocktake(targetId = stocktakeId) {
    const cleanId = String(targetId || '').trim();
    if (!cleanId) return;
    setBanner(null);
    try {
      await apiClient.post(`/spare-parts/stocktakes/${cleanId}/reject`, {
        reason: rejectReason.trim() || undefined,
      });
      setBanner({ type: 'success', text: 'Stocktake rejected without changing stock.' });
      if (cleanId === stocktakeId) setStocktakeId('');
      setRejectReason('');
      await Promise.all([loadParts(), loadStocktakes()]);
    } catch (err) {
      setBanner({ type: 'error', text: err?.response?.data?.error || 'Reject failed' });
    }
  }

  return (
    <AppShell>
      <div className="p-4 md:p-6 space-y-4 max-w-7xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 text-[#0F3D91]">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Spare Parts Counter</h1>
              <p className="text-xs text-slate-500">PC / PR pair split, compulsory 10-digit mobile billing, returns &amp; stocktake</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!planBlocked && (
              <div className="flex bg-slate-100 p-1 rounded-lg text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setPageMode('COUNTER')}
                  className={`px-3 py-1 rounded-md cursor-pointer ${pageMode === 'COUNTER' ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'}`}
                >
                  Counter &amp; Stock
                </button>
                <button
                  type="button"
                  onClick={() => setPageMode('GRN')}
                  className={`px-3 py-1 rounded-md cursor-pointer ${pageMode === 'GRN' ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'}`}
                >
                  GRN Stock-In
                </button>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadParts(search);
              }}
              className="flex items-center gap-2"
            >
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search SKU, name, or alias..."
                  className="pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg w-64"
                />
              </div>
              <button type="submit" className="px-3 py-1.5 text-sm font-medium bg-[#0F3D91] text-white rounded-lg">
                Search
              </button>
            </form>
          </div>
        </div>

        {planBlocked && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-amber-900">
                  Spare Parts module locked ({planBlocked.current_plan || 'PLAN_UPGRADE_REQUIRED'})
                </p>
                <p className="text-xs text-amber-800 mt-0.5">
                  {planBlocked.error || 'Upgrade to Full Suite (₹9,000/yr) to unlock Spare Parts + Mobile App.'}
                </p>
              </div>
            </div>
            <Link to="/license" className="px-3 py-1.5 text-xs font-semibold bg-amber-700 text-white rounded-lg shrink-0">
              View Plan &amp; Contact
            </Link>
          </div>
        )}

        {banner && (
          <div
            className={`rounded-lg px-3 py-2 text-xs font-medium flex items-center gap-2 border ${
              banner.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-700'
            }`}
          >
            {banner.type === 'error' ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{banner.text}</span>
          </div>
        )}

        {!planBlocked && pageMode === 'GRN' && (
          <SparePartsGrnPanel isOwner={isOwner} parts={items} onStockChanged={() => loadParts()} />
        )}

        {isOwner && !planBlocked && pageMode === 'COUNTER' && (
          <form onSubmit={handleCreatePart} className="bg-white border border-slate-200 rounded-xl p-3 grid grid-cols-2 md:grid-cols-8 gap-2 items-end">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">SKU</label>
              <input required value={newPart.sku} onChange={(e) => setNewPart({ ...newPart, sku: e.target.value })} className="w-full border rounded-lg px-2 py-1 text-xs" placeholder="SP-001" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600">Part Name</label>
              <input required value={newPart.name} onChange={(e) => setNewPart({ ...newPart, name: e.target.value })} className="w-full border rounded-lg px-2 py-1 text-xs" placeholder="Alloy Pedal Pair" />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">Unit</label>
              <select value={newPart.unit_code} onChange={(e) => setNewPart({ ...newPart, unit_code: e.target.value })} className="w-full border rounded-lg px-2 py-1 text-xs">
                <option value="PC">PC (1)</option>
                <option value="PR">PR (2)</option>
                <option value="ST">ST (Set)</option>
                <option value="UNIT">UNIT (Unit/Box)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">Purchase ₹</label>
              <input type="number" min="0" value={newPart.purchase_price} onChange={(e) => setNewPart({ ...newPart, purchase_price: e.target.value })} className="w-full border rounded-lg px-2 py-1 text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">Selling ₹</label>
              <input type="number" min="0" value={newPart.selling_price} onChange={(e) => setNewPart({ ...newPart, selling_price: e.target.value })} className="w-full border rounded-lg px-2 py-1 text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">Base Qty</label>
              <input type="number" min="0" value={newPart.stock_qty} onChange={(e) => setNewPart({ ...newPart, stock_qty: e.target.value })} className="w-full border rounded-lg px-2 py-1 text-xs" />
            </div>
            <button type="submit" className="px-3 py-1.5 text-xs font-semibold bg-[#0F3D91] text-white rounded-lg flex items-center justify-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Add Part
            </button>
          </form>
        )}

        {!planBlocked && pageMode === 'COUNTER' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b">
                <tr>
                  <th className="text-left p-2.5">SKU / Name</th>
                  <th className="text-left p-2.5">Unit</th>
                  <th className="text-right p-2.5">Stock (Base PC)</th>
                  <th className="text-right p-2.5">Selling ₹</th>
                  {isOwner && <th className="text-right p-2.5">Purchase ₹ / Margin</th>}
                  <th className="text-right p-2.5">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={isOwner ? 6 : 5} className="p-4 text-center text-slate-400">Loading spare parts...</td></tr>
                ) : items.length === 0 ? (
                  <tr><td colSpan={isOwner ? 6 : 5} className="p-4 text-center text-slate-400">No spare parts found.</td></tr>
                ) : (
                  items.map((p) => (
                    <tr key={p.id} className="border-b last:border-0 hover:bg-slate-50">
                      <td className="p-2.5">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        <div className="text-[11px] text-slate-500">{p.sku}{p.alias ? ` · ${p.alias}` : ''}</div>
                      </td>
                      <td className="p-2.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${p.unit_code === 'PR' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}`}>
                          {p.unit_code}
                        </span>
                      </td>
                      <td className="p-2.5 text-right font-semibold">{p.stock_qty}</td>
                      <td className="p-2.5 text-right">₹{Number(p.selling_price || 0).toFixed(2)}</td>
                      {isOwner && (
                        <td className="p-2.5 text-right text-slate-600">
                          ₹{Number(p.purchase_price || 0).toFixed(2)} / ₹{Number(p.margin || 0).toFixed(2)}
                        </td>
                      )}
                      <td className="p-2.5 text-right space-x-1">
                        {p.unit_code === 'PR' && p.allow_pair_split && (
                          <button
                            type="button"
                            onClick={() => handleSplitPair(p)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-purple-50 text-purple-700 hover:bg-purple-100 font-medium"
                          >
                            <Scissors className="w-3 h-3" /> Split 1 PC
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPart(p);
                            setUnitMode(p.unit_code);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-50 text-[#0F3D91] hover:bg-blue-100 font-medium"
                        >
                          Select
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex gap-1 bg-slate-100 p-1 rounded-lg text-xs font-semibold">
              {[
                { id: 'SALE', label: 'Counter Sale', icon: ShoppingCart },
                { id: 'RETURN', label: 'Return', icon: RotateCcw },
                { id: 'STOCKTAKE', label: 'Stocktake', icon: ClipboardCheck },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActionTab(t.id)}
                    className={`flex-1 py-1.5 rounded-md flex items-center justify-center gap-1 ${actionTab === t.id ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'}`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {t.label}
                  </button>
                );
              })}
            </div>

            {!selectedPart ? (
              <p className="text-xs text-slate-500 py-4 text-center">Select a spare part from the list to bill, return, or count.</p>
            ) : (
              <form onSubmit={handleCounterAction} className="space-y-2.5 text-xs">
                <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="font-semibold text-slate-900">{selectedPart.name}</div>
                  <div className="text-[11px] text-slate-500">{selectedPart.sku} · Stock: {selectedPart.stock_qty} base PC</div>
                </div>

                {(actionTab === 'SALE' || actionTab === 'RETURN') && (
                  <div>
                    <label className="block font-medium text-slate-700 mb-0.5">Customer Mobile (10-digit compulsory) *</label>
                    <input
                      required
                      maxLength={10}
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      placeholder="9876543210"
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                  </div>
                )}

                {actionTab === 'SALE' && (
                  <>
                    <div>
                      <label className="block font-medium text-slate-700 mb-0.5">Customer Name</label>
                      <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Optional" className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-medium text-slate-700 mb-0.5">Qty</label>
                        <input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5" />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-0.5">Unit Mode</label>
                        <select value={unitMode} onChange={(e) => setUnitMode(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5">
                          {selectedPart.unit_code === 'PR' ? (
                            <>
                              <option value="PC">PC</option>
                              <option value="PR">PR</option>
                            </>
                          ) : (
                            <option value={selectedPart.unit_code || 'PC'}>{selectedPart.unit_code || 'PC'}</option>
                          )}
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {actionTab === 'RETURN' && (
                  <>
                    <div>
                      <label className="block font-medium text-slate-700 mb-0.5">Original Invoice ID *</label>
                      <input required value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} placeholder="Invoice UUID" className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5" />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-medium text-slate-700 mb-0.5">Qty</label>
                        <input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5" />
                      </div>
                      <div>
                        <label className="block font-medium text-slate-700 mb-0.5">Disposition</label>
                        <select value={disposition} onChange={(e) => setDisposition(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5">
                          <option value="RESTOCK">RESTOCK</option>
                          <option value="QUARANTINE">QUARANTINE</option>
                          <option value="DAMAGED">DAMAGED</option>
                          <option value="SCRAP">SCRAP</option>
                          <option value="REPAIR">REPAIR</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-0.5">Return Reason *</label>
                      <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5" />
                    </div>
                  </>
                )}

                {actionTab === 'STOCKTAKE' && (
                  <>
                    <div>
                      <label className="block font-medium text-slate-700 mb-0.5">Physical Count Qty *</label>
                      <input required type="number" min="0" value={countQty} onChange={(e) => setCountQty(e.target.value)} className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-0.5">Variance Reason</label>
                      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Required if variance != 0" className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5" />
                    </div>
                  </>
                )}

                <button disabled={submitting} type="submit" className="w-full py-2 font-semibold bg-[#0F3D91] text-white rounded-lg disabled:opacity-60">
                  {submitting ? 'Saving...' : actionTab === 'SALE' ? 'Save Spare Part Bill' : actionTab === 'RETURN' ? 'Record Return' : 'Submit Stocktake Count'}
                </button>

                {isOwner && actionTab === 'STOCKTAKE' && stocktakeId && (
                  <div className="space-y-1.5 pt-1 border-t">
                    <button type="button" onClick={() => handleApproveStocktake(stocktakeId)} className="w-full py-2 font-semibold bg-emerald-600 text-white rounded-lg cursor-pointer">
                      Approve Stocktake ({stocktakeId.slice(0, 8)})
                    </button>
                    <input
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Optional reject reason"
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
                    />
                    <button type="button" onClick={() => handleRejectStocktake(stocktakeId)} className="w-full py-2 font-semibold bg-red-600 text-white rounded-lg cursor-pointer">
                      Reject Stocktake ({stocktakeId.slice(0, 8)})
                    </button>
                  </div>
                )}
              </form>
            )}

            {actionTab === 'STOCKTAKE' && (
              <div className="border-t pt-3 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Recent / Pending Stocktakes</div>
                {stocktakes.length === 0 ? (
                  <p className="text-[11px] text-slate-400">No stocktakes recorded yet.</p>
                ) : (
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border rounded-lg">
                    {stocktakes.map((st) => (
                      <div key={st.id} className="p-2 text-[11px] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-800">{st.id.slice(0, 8)}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            st.status === 'PENDING_APPROVAL' ? 'bg-amber-100 text-amber-800'
                              : st.status === 'APPROVED' ? 'bg-emerald-100 text-emerald-700'
                              : st.status === 'REJECTED' ? 'bg-red-100 text-red-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}>{st.status}</span>
                        </div>
                        <div className="text-slate-500 flex items-center justify-between">
                          <span>Items: {st.items_count ?? 0} (Var: {st.variance_items_count ?? 0})</span>
                          <span>{st.created_at ? String(st.created_at).slice(0, 10) : '-'}</span>
                        </div>
                        {isOwner && st.status === 'PENDING_APPROVAL' && (
                          <div className="flex gap-1.5 pt-0.5">
                            <button type="button" onClick={() => handleApproveStocktake(st.id)} className="flex-1 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer">
                              Approve
                            </button>
                            <button type="button" onClick={() => handleRejectStocktake(st.id)} className="flex-1 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer">
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {actionTab === 'RETURN' && (
              <div className="border-t pt-3 space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Past Spare Part Returns</div>
                {pastReturns.length === 0 ? (
                  <p className="text-[11px] text-slate-400">No spare part returns recorded yet.</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border rounded-lg">
                    {pastReturns.slice(0, 10).map((r) => (
                      <div key={r.id} className="p-2 text-[11px] flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-800">{r.customer_mobile || '-'}</div>
                          <div className="text-slate-500 truncate max-w-[160px]">{r.reason}</div>
                        </div>
                        <div className="text-right text-slate-500">
                          <div>{r.return_date ? String(r.return_date).slice(0, 10) : '-'}</div>
                          {r.override_by_owner && <span className="text-[10px] text-amber-700 font-semibold">Owner Override</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </AppShell>
  );
}
