import { Component, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Lock,
  Mail,
  MessageCircle,
  PackageCheck,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import apiClient from '../../api/client';

const UNIT_OPTIONS = ['PC', 'PR', 'ST', 'UNIT'];

class GrnModalErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected GRN modal error.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl border border-red-200 shadow-2xl max-w-md w-full p-5 space-y-3 text-center">
            <AlertTriangle className="w-6 h-6 text-red-600 mx-auto" />
            <h3 className="text-sm font-bold text-slate-900">GRN Review Error</h3>
            <p className="text-xs text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (this.props.onClose) this.props.onClose();
              }}
              className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Close Modal
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function makeIdempKey(prefix = 'po-grn') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function emptyPoItem(scope = 'SPARE_PARTS') {
  return {
    item_scope: scope === 'CYCLE' ? 'CYCLE' : 'SPARE_PARTS',
    spare_part_id: '',
    sku: '',
    item_name: '',
    hsn_code: scope === 'CYCLE' ? '87120010' : '87149990',
    unit_code: 'PC',
    ordered_qty: '1',
    unit_rate: '',
    gst_rate: scope === 'CYCLE' ? '5' : '18',
    selling_price: '',
  };
}

export default function PurchaseOrdersPanel({ suppliers = [], spareCatalog = [], activeFirm = null, onGrnPosted }) {
  const safeSuppliers = Array.isArray(suppliers) ? suppliers : [];
  const safeCatalog = Array.isArray(spareCatalog) ? spareCatalog : [];

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });

  // Create PO form
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [enableBothForPo, setEnableBothForPo] = useState(true);
  const [poForm, setPoForm] = useState({
    supplier_id: safeSuppliers[0]?.id || '',
    scope: 'SPARE_PARTS',
    status: 'DRAFT',
    gst_mode: 'REGULAR',
    supplier_phone: safeSuppliers[0]?.phone || '',
    supplier_email: safeSuppliers[0]?.email || '',
    notes: '',
    items: [emptyPoItem('SPARE_PARTS')],
  });

  // Receive / Validate PO modal
  const [receivePo, setReceivePo] = useState(null);
  const [receiveLines, setReceiveLines] = useState([]);
  const [receiveInvNo, setReceiveInvNo] = useState('');
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveKey, setReceiveKey] = useState('');
  const [enableBothForGrn, setEnableBothForGrn] = useState(true);
  const [receiving, setReceiving] = useState(false);

  async function loadOrders() {
    setLoading(true);
    try {
      const { data } = await apiClient.get('/purchases/orders');
      setOrders(Array.isArray(data?.purchase_orders) ? data.purchase_orders : []);
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.error || 'Failed to load purchase orders' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOrders();
  }, [activeFirm?.id]);

  const selectedPoSupplier = useMemo(
    () => safeSuppliers.find((s) => s.id === poForm.supplier_id) || null,
    [safeSuppliers, poForm.supplier_id]
  );
  const poNeedsSpareScope =
    poForm.scope !== 'CYCLE' || poForm.items.some((it) => it.item_scope === 'SPARE_PARTS');
  const poSupplierNeedsUpgrade = Boolean(
    selectedPoSupplier &&
      poNeedsSpareScope &&
      !['SPARE_PARTS', 'BOTH'].includes(String(selectedPoSupplier.supply_scope || 'CYCLE').toUpperCase())
  );

  function handleSupplierChange(supplierId) {
    const sup = safeSuppliers.find((s) => s.id === supplierId);
    setPoForm((prev) => ({
      ...prev,
      supplier_id: supplierId,
      supplier_phone: sup?.phone || '',
      supplier_email: sup?.email || '',
    }));
  }

  function updatePoItem(idx, patch) {
    setPoForm((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)),
    }));
  }

  async function handleSavePo(e) {
    e.preventDefault();
    setSaving(true);
    setNotice({ type: '', text: '' });
    try {
      const payload = {
        ...poForm,
        enable_supplier_both: poSupplierNeedsUpgrade ? enableBothForPo : false,
        items: poForm.items.map((it) => ({
          ...it,
          ordered_qty: Number(it.ordered_qty),
          unit_rate: Number(it.unit_rate || 0),
          gst_rate: Number(it.gst_rate || 0),
          selling_price: Number(it.selling_price || 0),
        })),
      };
      const { data } = await apiClient.post('/purchases/orders', payload);
      setNotice({
        type: 'success',
        text: `PO ${data?.purchase_order?.po_no || ''} saved (${data?.purchase_order?.status || 'DRAFT'}). No stock changed until GRN validation.`,
      });
      setShowForm(false);
      setPoForm((prev) => ({ ...prev, notes: '', items: [emptyPoItem(prev.scope)] }));
      await loadOrders();
      if (poSupplierNeedsUpgrade && enableBothForPo && onGrnPosted) onGrnPosted();
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.error || 'Failed to save PO' });
    } finally {
      setSaving(false);
    }
  }

  async function handleDispatch(po, channel) {
    setNotice({ type: '', text: '' });
    let popup = null;
    if (channel === 'WHATSAPP') {
      popup = window.open('about:blank', '_blank', 'noopener,noreferrer');
    }
    try {
      const { data } = await apiClient.post(`/purchases/orders/${po.id}/dispatch`, { channel });
      if (channel === 'WHATSAPP' && data.wa_url) {
        if (popup) popup.location.href = data.wa_url;
        else window.open(data.wa_url, '_blank', 'noopener,noreferrer');
        setNotice({ type: 'success', text: `PO ${po.po_no} ready on WhatsApp and logged as SENT.` });
      } else if (channel === 'EMAIL') {
        if (data.mode === 'SMTP') {
          setNotice({ type: 'success', text: `PO ${po.po_no} emailed via SMTP to ${data.to}.` });
        } else if (data.mailto_url) {
          window.location.href = data.mailto_url;
          setNotice({ type: 'success', text: `SMTP not configured; opened mail client fallback for ${data.to}.` });
        }
      }
      await loadOrders();
    } catch (err) {
      if (popup) popup.close();
      setNotice({ type: 'error', text: err.response?.data?.error || `Failed to dispatch PO via ${channel}` });
    }
  }

  async function handleCopyPoText(po) {
    const lines = [
      `PO: ${po.po_no} | Supplier: ${po.supplier_name}`,
      ...(Array.isArray(po.items) ? po.items : []).map(
        (it, i) =>
          `${i + 1}. ${it.item_name}${it.sku ? ` [${it.sku}]` : ''} - ${it.ordered_qty} ${it.unit_code}${it.unit_code === 'PR' ? ` (${it.ordered_qty * 2} PC)` : ''} @ Rs.${it.unit_rate} (GST ${it.gst_rate}%)`
      ),
      `Total: Rs.${Number(po.total_amount || 0).toFixed(2)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setNotice({ type: 'success', text: `Copied PO ${po.po_no} text to clipboard.` });
    } catch {
      setNotice({ type: 'error', text: 'Could not copy to clipboard.' });
    }
  }

  function openReceiveModal(po) {
    const items = Array.isArray(po?.items) ? po.items : [];
    setReceivePo(po);
    setReceiveInvNo(`${po?.po_no || 'PO'}-INV`);
    setReceiveNotes('');
    setReceiveKey(makeIdempKey('po-grn'));
    setEnableBothForGrn(true);
    setReceiveLines(
      items.map((it) => {
        const ordered = Number(it.ordered_qty || 0);
        const already = Number(it.received_qty || 0) + Number(it.damaged_qty || 0);
        const remaining = Math.max(0, ordered - already);
        return {
          po_item_id: it.id,
          item_name: it.item_name || 'Item',
          item_scope: it.item_scope || 'SPARE_PARTS',
          spare_part_id: it.spare_part_id || '',
          sku: it.sku || '',
          unit_code: it.unit_code || 'PC',
          ordered_qty: ordered,
          already_received: Number(it.received_qty || 0),
          already_damaged: Number(it.damaged_qty || 0),
          received_qty: String(remaining),
          damaged_qty: '0',
          unit_rate: String(it.unit_rate ?? 0),
          gst_rate: String(it.gst_rate ?? 0),
          selling_price: String(it.selling_price ?? 0),
        };
      })
    );
  }

  const grnSupplierScope = String(receivePo?.supplier_supply_scope || 'CYCLE').toUpperCase();
  const grnNeedsSpareScope = receiveLines.some(
    (l) => l.item_scope === 'SPARE_PARTS' && Number(l.received_qty || 0) > 0
  );
  const grnSupplierNeedsUpgrade = Boolean(
    receivePo && grnNeedsSpareScope && !['SPARE_PARTS', 'BOTH'].includes(grnSupplierScope)
  );

  const lineValidationErrors = useMemo(() => {
    return receiveLines.map((l) => {
      const errs = [];
      const rec = Number(l.received_qty);
      const dmg = Number(l.damaged_qty);
      const rate = Number(l.unit_rate);
      const gst = Number(l.gst_rate);
      if (!Number.isInteger(rec) || rec < 0) errs.push('Received qty must be integer >= 0');
      if (!Number.isInteger(dmg) || dmg < 0) errs.push('Damaged qty must be integer >= 0');
      if (!Number.isFinite(rate) || rate < 0) errs.push('Rate must be >= 0');
      if (!Number.isFinite(gst) || gst < 0 || gst > 100) errs.push('GST % must be 0-100');
      if (l.item_scope === 'SPARE_PARTS' && rec > 0 && !l.spare_part_id && !String(l.sku || '').trim()) {
        errs.push('Select a Spare Part or enter SKU');
      }
      return errs;
    });
  }, [receiveLines]);

  const hasGrnErrors =
    lineValidationErrors.some((e) => e.length > 0) ||
    (grnSupplierNeedsUpgrade && !enableBothForGrn) ||
    receiveLines.length === 0;

  async function handleConfirmGrn(e) {
    e.preventDefault();
    if (!receivePo || hasGrnErrors) return;
    setReceiving(true);
    setNotice({ type: '', text: '' });
    try {
      const { data } = await apiClient.post(`/purchases/orders/${receivePo.id}/receive`, {
        idempotency_key: receiveKey,
        invoice_number: receiveInvNo,
        notes: receiveNotes,
        enable_supplier_both: grnSupplierNeedsUpgrade ? enableBothForGrn : false,
        items: receiveLines.map((l) => ({
          po_item_id: l.po_item_id,
          spare_part_id: l.spare_part_id || null,
          sku: String(l.sku || '').trim() || null,
          unit_code: l.unit_code,
          received_qty: Number(l.received_qty || 0),
          damaged_qty: Number(l.damaged_qty || 0),
          unit_rate: Number(l.unit_rate || 0),
          gst_rate: Number(l.gst_rate || 0),
          selling_price: Number(l.selling_price || 0),
        })),
      });
      setNotice({
        type: 'success',
        text: data.idempotent_replay
          ? `GRN already processed for PO ${receivePo.po_no} (idempotent replay, no duplicate stock added).`
          : `GRN posted for PO ${receivePo.po_no} — status is now ${data.po?.status}. Stock updated!`,
      });
      setReceivePo(null);
      await loadOrders();
      if (onGrnPosted) onGrnPosted();
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.error || 'Failed to confirm GRN stock-in' });
    } finally {
      setReceiving(false);
    }
  }

  const poSubtotal = poForm.items.reduce((acc, it) => acc + Number(it.ordered_qty || 0) * Number(it.unit_rate || 0), 0);
  const poGst =
    poForm.gst_mode === 'REGULAR'
      ? poForm.items.reduce(
          (acc, it) => acc + (Number(it.ordered_qty || 0) * Number(it.unit_rate || 0) * Number(it.gst_rate || 0)) / 100,
          0
        )
      : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Purchase Orders (PO → GRN Validation)</h2>
          <p className="text-xs text-slate-500">
            Active Firm: <strong>{activeFirm?.legal_name || 'Default Firm'}</strong> — Saving or sending a PO does <strong>not</strong> change stock. Stock updates only after GRN validation.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!showForm && !poForm.supplier_id && safeSuppliers[0]) {
              handleSupplierChange(safeSuppliers[0].id);
            }
            setShowForm((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
        >
          {showForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {showForm ? 'Close Form' : 'New Purchase Order'}
        </button>
      </div>

      {notice.text && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
            notice.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {notice.text}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSavePo} className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier *</label>
              <select
                required
                value={poForm.supplier_id}
                onChange={(e) => handleSupplierChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">Select Supplier</option>
                {safeSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.supplier_name || s.name} ({s.supply_scope || 'CYCLE'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Scope</label>
              <select
                value={poForm.scope}
                onChange={(e) => setPoForm({ ...poForm, scope: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="SPARE_PARTS">Spare Part</option>
                <option value="CYCLE">Cycle</option>
                <option value="BOTH">Both</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Status</label>
              <select
                value={poForm.status}
                onChange={(e) => setPoForm({ ...poForm, status: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="DRAFT">DRAFT</option>
                <option value="SENT">SENT</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier Phone</label>
              <input
                type="text"
                value={poForm.supplier_phone}
                onChange={(e) => setPoForm({ ...poForm, supplier_phone: e.target.value })}
                placeholder="+91 98XXXXXXXX"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier Email</label>
              <input
                type="email"
                value={poForm.supplier_email}
                onChange={(e) => setPoForm({ ...poForm, supplier_email: e.target.value })}
                placeholder="supplier@example.com"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          {poSupplierNeedsUpgrade && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>
                  <strong>{selectedPoSupplier?.supplier_name || selectedPoSupplier?.name}</strong> is currently <strong>CYCLE-only</strong>. Enable <strong>BOTH</strong> scope to allow Spare Parts PO & GRN stock-in.
                </span>
              </span>
              <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableBothForPo}
                  onChange={(e) => setEnableBothForPo(e.target.checked)}
                />
                Enable BOTH scope on save
              </label>
            </div>
          )}

          <div className="space-y-2">
            {poForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-end border border-slate-200 rounded-lg p-2.5 bg-slate-50/50">
                <div className="col-span-2 md:col-span-2">
                  <label className="block text-[10px] font-semibold text-slate-500">Item Type</label>
                  <select
                    value={it.item_scope}
                    onChange={(e) => updatePoItem(idx, { item_scope: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    <option value="SPARE_PARTS">Spare Part</option>
                    <option value="CYCLE">Cycle</option>
                  </select>
                </div>
                <div className="col-span-2 md:col-span-2">
                  <label className="block text-[10px] font-semibold text-slate-500">SKU</label>
                  <input
                    list="po-spare-skus"
                    value={it.sku}
                    onChange={(e) => {
                      const val = e.target.value;
                      const match = safeCatalog.find((p) => String(p.sku || '').toLowerCase() === val.toLowerCase());
                      updatePoItem(
                        idx,
                        match
                          ? {
                              sku: match.sku,
                              spare_part_id: match.id,
                              item_name: match.name,
                              unit_code: match.unit_code || 'PC',
                              unit_rate: String(match.purchase_price ?? ''),
                              selling_price: String(match.selling_price ?? ''),
                              gst_rate: String(match.gst_rate ?? 18),
                              hsn_code: match.hsn_code || '87149990',
                            }
                          : { sku: val, spare_part_id: '' }
                      );
                    }}
                    placeholder="SKU"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div className="col-span-2 md:col-span-3">
                  <label className="block text-[10px] font-semibold text-slate-500">Item Name *</label>
                  <input
                    required
                    value={it.item_name}
                    onChange={(e) => updatePoItem(idx, { item_name: e.target.value })}
                    placeholder="Part / Cycle name"
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div className="md:col-span-1">
                  <label className="block text-[10px] font-semibold text-slate-500">Unit</label>
                  <select
                    value={it.unit_code}
                    onChange={(e) => updatePoItem(idx, { unit_code: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-1">
                  <label className="block text-[10px] font-semibold text-slate-500">
                    {it.unit_code === 'PR' ? `Qty (${Number(it.ordered_qty || 0) * 2} PC)` : 'Qty *'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={it.ordered_qty}
                    onChange={(e) => updatePoItem(idx, { ordered_qty: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div className="md:col-span-1">
                  <label className="block text-[10px] font-semibold text-slate-500">Rate ₹</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={it.unit_rate}
                    onChange={(e) => updatePoItem(idx, { unit_rate: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div className="md:col-span-1">
                  <label className="block text-[10px] font-semibold text-slate-500">GST %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={it.gst_rate}
                    onChange={(e) => updatePoItem(idx, { gst_rate: e.target.value })}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div className="md:col-span-1 flex justify-end">
                  {poForm.items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPoForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}
                      className="p-1.5 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <datalist id="po-spare-skus">
              {safeCatalog.map((sp) => (
                <option key={sp.id} value={sp.sku}>{`${sp.name} (${sp.unit_code || 'PC'}, Stock: ${sp.stock_qty ?? 0})`}</option>
              ))}
            </datalist>
            <button
              type="button"
              onClick={() => setPoForm((p) => ({ ...p, items: [...p.items, emptyPoItem(p.scope)] }))}
              className="text-xs font-semibold text-[#0F3D91] hover:underline cursor-pointer"
            >
              + Add PO Line Item
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <input
              value={poForm.notes}
              onChange={(e) => setPoForm({ ...poForm, notes: e.target.value })}
              placeholder="Delivery notes / payment terms..."
              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <div className="flex items-center gap-3 text-xs">
              <span className="text-slate-600">
                Sub: ₹{poSubtotal.toFixed(2)} | GST: ₹{poGst.toFixed(2)} | <strong>Total: ₹{(poSubtotal + poGst).toFixed(2)}</strong>
              </span>
              <button
                type="submit"
                disabled={saving || (poSupplierNeedsUpgrade && !enableBothForPo)}
                className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : `Save PO (${poForm.status})`}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-3 py-2 font-semibold">PO No.</th>
              <th className="px-3 py-2 font-semibold">Supplier</th>
              <th className="px-3 py-2 font-semibold">Items</th>
              <th className="px-3 py-2 font-semibold">Total</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              <th className="px-3 py-2 font-semibold">Dispatch Log</th>
              <th className="px-3 py-2 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">Loading purchase orders...</td></tr>
            )}
            {!loading && orders.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">No purchase orders yet. Create a PO above.</td></tr>
            )}
            {orders.map((po) => {
              const logs = Array.isArray(po.dispatch_logs) ? po.dispatch_logs : [];
              const lastLog = logs[logs.length - 1];
              return (
                <tr key={po.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2 font-mono font-semibold text-slate-900">{po.po_no}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-slate-800">{po.supplier_name}</div>
                    <div className="text-[10px] text-slate-500">{po.supplier_phone || '-'} · {po.supplier_email || '-'} · {po.supplier_supply_scope || 'CYCLE'}</div>
                  </td>
                  <td className="px-3 py-2 text-slate-700">{(Array.isArray(po.items) ? po.items : []).length} line(s)</td>
                  <td className="px-3 py-2 font-semibold text-slate-900">₹{Number(po.total_amount || 0).toFixed(2)}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      po.status === 'RECEIVED' ? 'bg-emerald-100 text-emerald-700' :
                      po.status === 'PARTIAL' ? 'bg-amber-100 text-amber-800' :
                      po.status === 'SENT' ? 'bg-blue-100 text-[#0F3D91]' :
                      'bg-slate-100 text-slate-700'
                    }`}>
                      {po.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-[10px] text-slate-500">
                    {lastLog ? `${lastLog.channel}: ${lastLog.status}` : 'Not dispatched'}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDispatch(po, 'WHATSAPP')}
                        title="Send PO via WhatsApp"
                        className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                      >
                        <MessageCircle className="w-3 h-3" /> WA
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyPoText(po)}
                        title="Copy PO Text"
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <ClipboardCopy className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDispatch(po, 'EMAIL')}
                        title="Send PO via Email"
                        className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[10px] font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                      >
                        <Mail className="w-3 h-3" /> Mail
                      </button>
                      {po.status !== 'RECEIVED' && po.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() => openReceiveModal(po)}
                          className="inline-flex items-center gap-1 rounded bg-[#0F3D91] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                        >
                          <PackageCheck className="w-3 h-3" /> Receive / Validate GRN
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {receivePo && (
        <GrnModalErrorBoundary onClose={() => setReceivePo(null)}>
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <form onSubmit={handleConfirmGrn} className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Receive / Validate PO {receivePo.po_no} → GRN Stock-In</h3>
                  <p className="text-[11px] text-slate-500">
                    Review short/excess/damaged quantities before confirming. Note: <strong>1 PR = 2 PC</strong> base stock conversion.
                  </p>
                </div>
                <button type="button" onClick={() => setReceivePo(null)} className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 overflow-y-auto space-y-3 flex-1">
                {/* Locked supplier banner — zero supplier re-selection */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 text-slate-800">
                    <Lock className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />
                    <span>
                      Supplier (locked from PO): <strong>{receivePo.supplier_name || 'Supplier'}</strong>
                      <span className="ml-2 rounded bg-white border border-blue-200 px-1.5 py-0.5 text-[10px] font-bold text-[#0F3D91]">
                        {grnSupplierScope}
                      </span>
                    </span>
                  </span>
                  <span className="text-[11px] text-slate-600">
                    {receivePo.supplier_phone || '-'} · {receivePo.supplier_email || '-'}
                  </span>
                </div>

                {grnSupplierNeedsUpgrade && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>This supplier is <strong>CYCLE-only</strong>. Enable <strong>BOTH</strong> scope to complete this SPARE_PARTS GRN.</span>
                    </span>
                    <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enableBothForGrn}
                        onChange={(e) => setEnableBothForGrn(e.target.checked)}
                      />
                      Auto-enable BOTH scope on confirm
                    </label>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier Invoice No.</label>
                    <input value={receiveInvNo} onChange={(e) => setReceiveInvNo(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Idempotency Key</label>
                    <input value={receiveKey} readOnly className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-mono text-slate-600" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Validation Notes</label>
                    <input value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} placeholder="Short/damaged remarks" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                  </div>
                </div>

                <datalist id="grn-spare-picker">
                  {safeCatalog.map((sp) => (
                    <option key={sp.id} value={sp.sku}>{`${sp.name} (${sp.unit_code || 'PC'}, Stock: ${sp.stock_qty ?? 0})`}</option>
                  ))}
                </datalist>

                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-2 py-2 text-left">Item / Searchable Spare Part Picker</th>
                        <th className="px-2 py-2 text-center">Unit</th>
                        <th className="px-2 py-2 text-center">Ordered</th>
                        <th className="px-2 py-2 text-center">Received</th>
                        <th className="px-2 py-2 text-center">Damaged</th>
                        <th className="px-2 py-2 text-center">Short</th>
                        <th className="px-2 py-2 text-center">Rate ₹</th>
                        <th className="px-2 py-2 text-center">GST %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {receiveLines.map((l, idx) => {
                        const shortQty = l.ordered_qty - l.already_received - l.already_damaged - Number(l.received_qty || 0) - Number(l.damaged_qty || 0);
                        const errs = lineValidationErrors[idx] || [];
                        const linkedPart = safeCatalog.find((p) => p.id === l.spare_part_id) || null;
                        return (
                          <tr key={l.po_item_id || idx} className={errs.length > 0 ? 'bg-red-50/40' : ''}>
                            <td className="px-2 py-2 min-w-[230px]">
                              <div className="font-semibold text-slate-800">{l.item_name}</div>
                              {l.item_scope === 'SPARE_PARTS' && (
                                <div className="mt-1 space-y-1">
                                  <select
                                    value={l.spare_part_id || ''}
                                    onChange={(e) => {
                                      const part = safeCatalog.find((p) => p.id === e.target.value);
                                      setReceiveLines((prev) =>
                                        prev.map((r, i) =>
                                          i === idx
                                            ? part
                                              ? { ...r, spare_part_id: part.id, sku: part.sku || r.sku, unit_code: part.unit_code || r.unit_code }
                                              : { ...r, spare_part_id: '' }
                                            : r
                                        )
                                      );
                                    }}
                                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px]"
                                  >
                                    <option value="">-- Match existing part (or type SKU below) --</option>
                                    {safeCatalog.map((sp) => (
                                      <option key={sp.id} value={sp.id}>
                                        {sp.sku} — {sp.name} ({sp.unit_code || 'PC'}, Stock: {sp.stock_qty ?? 0})
                                      </option>
                                    ))}
                                  </select>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      list="grn-spare-picker"
                                      value={l.sku}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        const match = safeCatalog.find((p) => String(p.sku || '').toLowerCase() === val.toLowerCase());
                                        setReceiveLines((prev) =>
                                          prev.map((r, i) =>
                                            i === idx
                                              ? { ...r, sku: val, spare_part_id: match ? match.id : '' }
                                              : r
                                          )
                                        );
                                      }}
                                      placeholder="Search or enter SKU..."
                                      className="w-36 rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-mono"
                                    />
                                    <span className={`text-[9px] font-semibold ${linkedPart ? 'text-emerald-700' : String(l.sku || '').trim() ? 'text-blue-700' : 'text-red-600'}`}>
                                      {linkedPart ? 'Linked' : String(l.sku || '').trim() ? 'New SKU' : 'SKU required'}
                                    </span>
                                  </div>
                                </div>
                              )}
                              {errs.length > 0 && (
                                <p className="mt-1 text-[10px] font-semibold text-red-600">{errs.join(' · ')}</p>
                              )}
                            </td>
                            <td className="px-2 py-2 text-center font-semibold">
                              {l.unit_code}
                              {l.unit_code === 'PR' && <div className="text-[9px] text-amber-700">={Number(l.received_qty || 0) * 2} PC</div>}
                            </td>
                            <td className="px-2 py-2 text-center">{l.ordered_qty}</td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                value={l.received_qty}
                                onChange={(e) =>
                                  setReceiveLines((prev) => prev.map((r, i) => (i === idx ? { ...r, received_qty: e.target.value } : r)))
                                }
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                value={l.damaged_qty}
                                onChange={(e) =>
                                  setReceiveLines((prev) => prev.map((r, i) => (i === idx ? { ...r, damaged_qty: e.target.value } : r)))
                                }
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                            <td className={`px-2 py-2 text-center font-bold ${shortQty > 0 ? 'text-amber-700' : shortQty < 0 ? 'text-blue-700' : 'text-emerald-700'}`}>
                              {shortQty > 0 ? `${shortQty} short` : shortQty < 0 ? `+${Math.abs(shortQty)} excess` : 'Exact'}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={l.unit_rate}
                                onChange={(e) =>
                                  setReceiveLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unit_rate: e.target.value } : r)))
                                }
                                className="w-20 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                value={l.gst_rate}
                                onChange={(e) =>
                                  setReceiveLines((prev) => prev.map((r, i) => (i === idx ? { ...r, gst_rate: e.target.value } : r)))
                                }
                                className="w-14 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
                <span className="text-[11px] text-slate-600">
                  {hasGrnErrors ? 'Fix highlighted line/scope items before confirming.' : 'All lines validated — ready to post stock-in.'}
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setReceivePo(null)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={receiving || hasGrnErrors} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {receiving ? 'Posting GRN...' : 'Confirm GRN Stock-In'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </GrnModalErrorBoundary>
      )}
    </div>
  );
}
