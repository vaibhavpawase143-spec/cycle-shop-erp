import { useEffect, useState } from 'react';
import { Eye, Plus, Search, Trash2, X } from 'lucide-react';
import apiClient from '../../api/client';

function makeIdempKey(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function SparePartsGrnPanel({ isOwner, parts = [], onStockChanged }) {
  const [grns, setGrns] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Create GRN form (OWNER only)
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [gstMode, setGstMode] = useState('REGULAR');
  const [freightTotal, setFreightTotal] = useState('0');
  const [paidAmount, setPaidAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [lineItems, setLineItems] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  // Detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState(null);

  async function loadGrns() {
    setLoading(true);
    try {
      const reqs = [apiClient.get('/spare-parts/grns')];
      if (isOwner) {
        reqs.push(apiClient.get('/suppliers', { params: { type: 'SPARE_PARTS' } }));
      }
      const [grnRes, supRes] = await Promise.all(reqs);
      setGrns(Array.isArray(grnRes.data?.grns) ? grnRes.data.grns : []);
      if (supRes) {
        const list = supRes.data?.suppliers || [];
        setSuppliers(list);
        if (!supplierId && list.length > 0) setSupplierId(list[0].id);
      }
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to load GRNs');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadGrns();
  }, [isOwner]);

  function addPartToGrn(part) {
    setError('');
    setLineItems((prev) => {
      if (prev.some((x) => x.spare_part_id === part.id)) return prev;
      return [
        ...prev,
        {
          spare_part_id: part.id,
          sku: part.sku,
          name: part.name,
          unit_code: part.unit_code || 'PC',
          qty: '1',
          free_qty: '0',
          purchase_price: String(part.purchase_price ?? 0),
          discount_amount: '0',
          gst_rate: '18',
        },
      ];
    });
  }

  async function openGrnDetail(grnId) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    try {
      const { data } = await apiClient.get(`/spare-parts/grns/${grnId}`);
      setDetailData(data);
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to load GRN details');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleCreateGrn(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!supplierId) return setError('Select a Spare Parts / Both supplier.');
    if (!invoiceNumber.trim()) return setError('Supplier invoice number is required.');
    if (lineItems.length === 0) return setError('Add at least one spare part line item.');

    setSubmitting(true);
    try {
      const payload = {
        supplier_id: supplierId,
        invoice_number: invoiceNumber.trim(),
        gst_mode: gstMode,
        freight_total: Number(freightTotal || 0),
        paid_amount: Number(paidAmount || 0),
        notes: notes.trim() || undefined,
        idempotency_key: makeIdempKey('grn'),
        items: lineItems.map((it) => ({
          spare_part_id: it.spare_part_id,
          unit_code: it.unit_code,
          qty: Number(it.qty || 1),
          free_qty: Number(it.free_qty || 0),
          purchase_price: Number(it.purchase_price || 0),
          discount_amount: Number(it.discount_amount || 0),
          gst_rate: Number(it.gst_rate || 0),
        })),
      };
      const { data } = await apiClient.post('/spare-parts/grns', payload);
      setSuccess(`GRN ${data?.grn?.grn_no || ''} posted and stock updated.`);
      setInvoiceNumber('');
      setNotes('');
      setLineItems([]);
      await loadGrns();
      onStockChanged?.();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to post GRN');
    } finally {
      setSubmitting(false);
    }
  }

  const filteredParts = parts.filter((p) => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.sku || '').toLowerCase().includes(q) ||
      String(p.alias || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      {error && <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">{error}</div>}
      {success && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">{success}</div>}

      {isOwner && (
        <form onSubmit={handleCreateGrn} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-900">New Spare Parts GRN (Stock-In)</h3>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <div className="md:col-span-2">
              <label className="block font-medium text-slate-600 mb-0.5">Spare Parts Supplier *</label>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full border rounded-lg px-2.5 py-1.5 bg-white">
                <option value="">-- Select Supplier --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.supply_scope || 'CYCLE'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-0.5">Supplier Invoice No *</label>
              <input required value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="INV-1001" className="w-full border rounded-lg px-2.5 py-1.5" />
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-0.5">GST Mode</label>
              <select value={gstMode} onChange={(e) => setGstMode(e.target.value)} className="w-full border rounded-lg px-2.5 py-1.5 bg-white">
                <option value="REGULAR">REGULAR</option>
                <option value="COMPOSITION">COMPOSITION</option>
                <option value="NON_GST">NON_GST</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-600 mb-0.5">Freight ₹ / Paid ₹</label>
              <div className="grid grid-cols-2 gap-1">
                <input type="number" min="0" value={freightTotal} onChange={(e) => setFreightTotal(e.target.value)} className="w-full border rounded-lg px-2 py-1.5" title="Freight" />
                <input type="number" min="0" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} className="w-full border rounded-lg px-2 py-1.5" title="Paid" />
              </div>
            </div>
          </div>

          {/* Scanner-free item picker */}
          <div className="border-t pt-3 space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Search part by SKU, name, or alias to add..."
                  className="w-full pl-8 pr-2.5 py-1 border rounded-lg"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {filteredParts.slice(0, 12).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addPartToGrn(p)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-slate-700 cursor-pointer"
                >
                  <Plus className="w-3 h-3 text-[#0F3D91]" />
                  <span>{p.name}</span>
                  <span className="text-[10px] text-slate-400">({p.sku})</span>
                </button>
              ))}
            </div>
          </div>

          {lineItems.length > 0 && (
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b">
                  <tr>
                    <th className="text-left p-2">Part</th>
                    <th className="text-left p-2">Unit</th>
                    <th className="text-right p-2">Qty</th>
                    <th className="text-right p-2">Free</th>
                    <th className="text-right p-2">Rate ₹</th>
                    <th className="text-right p-2">GST %</th>
                    <th className="p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {lineItems.map((it, idx) => (
                    <tr key={it.spare_part_id} className="border-b last:border-0">
                      <td className="p-2 font-medium">{it.name} <span className="text-slate-400">({it.sku})</span></td>
                      <td className="p-2">
                        <select value={it.unit_code} onChange={(e) => setLineItems((prev) => prev.map((x, i) => (i === idx ? { ...x, unit_code: e.target.value } : x)))} className="border rounded px-1.5 py-1">
                          <option value="PC">PC</option>
                          <option value="PR">PR</option>
                          <option value="ST">ST</option>
                          <option value="UNIT">UNIT</option>
                        </select>
                      </td>
                      <td className="p-2 text-right"><input type="number" min="1" value={it.qty} onChange={(e) => setLineItems((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))} className="w-16 border rounded px-1.5 py-1 text-right" /></td>
                      <td className="p-2 text-right"><input type="number" min="0" value={it.free_qty} onChange={(e) => setLineItems((prev) => prev.map((x, i) => (i === idx ? { ...x, free_qty: e.target.value } : x)))} className="w-14 border rounded px-1.5 py-1 text-right" /></td>
                      <td className="p-2 text-right"><input type="number" min="0" step="0.01" value={it.purchase_price} onChange={(e) => setLineItems((prev) => prev.map((x, i) => (i === idx ? { ...x, purchase_price: e.target.value } : x)))} className="w-20 border rounded px-1.5 py-1 text-right" /></td>
                      <td className="p-2 text-right"><input type="number" min="0" step="0.01" value={it.gst_rate} onChange={(e) => setLineItems((prev) => prev.map((x, i) => (i === idx ? { ...x, gst_rate: e.target.value } : x)))} className="w-14 border rounded px-1.5 py-1 text-right" /></td>
                      <td className="p-2 text-right">
                        <button type="button" onClick={() => setLineItems((prev) => prev.filter((_, i) => i !== idx))} className="text-red-500 hover:text-red-700 cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional GRN notes" className="flex-1 border rounded-lg px-2.5 py-1.5" />
            <button disabled={submitting} type="submit" className="px-4 py-1.5 bg-[#0F3D91] text-white font-semibold rounded-lg disabled:opacity-60 cursor-pointer">
              {submitting ? 'Posting GRN...' : 'Post GRN & Update Stock'}
            </button>
          </div>
        </form>
      )}

      {/* GRN List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b">
            <tr>
              <th className="text-left p-2.5">GRN No</th>
              <th className="text-left p-2.5">Supplier / Invoice</th>
              <th className="text-left p-2.5">Date</th>
              <th className="text-left p-2.5">Status</th>
              {isOwner && <th className="text-right p-2.5">Total ₹</th>}
              <th className="text-right p-2.5">Detail</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={isOwner ? 6 : 5} className="p-4 text-center text-slate-400">Loading GRNs...</td></tr>
            ) : grns.length === 0 ? (
              <tr><td colSpan={isOwner ? 6 : 5} className="p-4 text-center text-slate-400">No spare part GRNs recorded yet.</td></tr>
            ) : (
              grns.map((g) => (
                <tr key={g.id} className="border-b last:border-0 hover:bg-slate-50">
                  <td className="p-2.5 font-mono font-semibold text-slate-900">{g.grn_no}</td>
                  <td className="p-2.5">
                    <div className="font-medium text-slate-800">{g.supplier_name || '-'}</div>
                    <div className="text-[11px] text-slate-500">{g.invoice_number}</div>
                  </td>
                  <td className="p-2.5">{g.received_date ? String(g.received_date).slice(0, 10) : '-'}</td>
                  <td className="p-2.5">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold text-[10px]">{g.status}</span>
                  </td>
                  {isOwner && (
                    <td className="p-2.5 text-right font-semibold">
                      {g.total_amount !== undefined ? `₹${Number(g.total_amount).toFixed(2)}` : '-'}
                    </td>
                  )}
                  <td className="p-2.5 text-right">
                    <button type="button" onClick={() => openGrnDetail(g.id)} className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-50 text-[#0F3D91] font-medium cursor-pointer">
                      <Eye className="w-3 h-3" /> View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {detailOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setDetailOpen(false)}>
          <div className="bg-white rounded-xl border border-slate-200 max-w-xl w-full p-4 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b pb-2">
              <h4 className="font-bold text-sm text-slate-900">{detailData?.grn?.grn_no || 'GRN Detail'}</h4>
              <button type="button" onClick={() => setDetailOpen(false)} className="p-1 rounded hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {detailLoading ? (
              <div className="py-6 text-center text-slate-400">Loading GRN items...</div>
            ) : detailData ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-lg">
                  <div><span className="text-slate-500">Supplier:</span> <strong>{detailData.grn?.supplier_name || '-'}</strong></div>
                  <div><span className="text-slate-500">Invoice:</span> <strong>{detailData.grn?.invoice_number || '-'}</strong></div>
                  {detailData.grn?.total_amount !== undefined && (
                    <div><span className="text-slate-500">Total:</span> <strong>₹{Number(detailData.grn.total_amount).toFixed(2)}</strong></div>
                  )}
                  <div><span className="text-slate-500">Status:</span> <strong>{detailData.grn?.status}</strong></div>
                </div>
                <table className="w-full text-xs border rounded-lg overflow-hidden">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="text-left p-2">Part</th>
                      <th className="text-left p-2">Unit</th>
                      <th className="text-right p-2">Qty (+Free)</th>
                      {detailData.items?.[0]?.purchase_price !== undefined && <th className="text-right p-2">Rate / Total</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(detailData.items || []).map((it) => (
                      <tr key={it.id} className="border-b last:border-0">
                        <td className="p-2">{it.name} <span className="text-slate-400">({it.sku})</span></td>
                        <td className="p-2">{it.unit_code}</td>
                        <td className="p-2 text-right">{it.qty}{it.free_qty ? ` (+${it.free_qty})` : ''}</td>
                        {it.purchase_price !== undefined && (
                          <td className="p-2 text-right">₹{Number(it.purchase_price).toFixed(2)} / ₹{Number(it.line_total || 0).toFixed(2)}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
