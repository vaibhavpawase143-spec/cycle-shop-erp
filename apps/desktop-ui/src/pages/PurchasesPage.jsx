import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Plus,
  Trash2,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';

const TABS = [
  { id: 'new', label: 'New Purchase (F4)' },
  { id: 'register', label: 'Purchase Register' },
  { id: 'short', label: 'Short Received' },
  { id: 'transport', label: 'Transport & POD' },
  { id: 'returns', label: 'Purchase Returns' },
];

function createEmptyLine(variants) {
  const v = variants[0];
  return {
    variant_id: v?.id || '',
    invoiced_qty: 1,
    received_qty: 1,
    unit_price: v ? Number(v.default_selling_price) * 0.75 : 10000,
    discount_percent: 0,
    gst_rate: v ? Number(v.gst_rate) : 5,
    transport_cost_per_unit: 0,
    fitting_cost_per_unit: 0,
    accessories_cost_per_unit: 0,
    units: [{ frame_number: '', battery_no: '', charger_no: '', motor_no: '' }],
  };
}

function PurchasesContent({ activeFirm }) {
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'new');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Meta & Registers
  const [meta, setMeta] = useState({
    active_firm: null,
    suppliers: [],
    variants: [],
    available_units: [],
  });
  const [purchases, setPurchases] = useState([]);
  const [shortItems, setShortItems] = useState([]);
  const [transportList, setTransportList] = useState([]);
  const [returnsList, setReturnsList] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');

  // Quick Add Supplier Modal
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [supForm, setSupForm] = useState({
    name: '',
    branch_name: '',
    gstin: '',
    state: 'Maharashtra',
    phone: '',
    credit_days: 45,
  });

  // New Purchase Form
  const [saving, setSaving] = useState(false);
  const [header, setHeader] = useState({
    supplier_id: '',
    invoice_number: '',
    invoice_date: new Date().toISOString().slice(0, 10),
    credit_days: 45,
    shipped_to_address: '',
    irn: '',
    ack_no: '',
    eway_bill_no: '',
    paid_amount: 0,
  });
  const [lines, setLines] = useState([]);
  const [transport, setTransport] = useState({
    transporter_name: '',
    gr_rr_gcn_no: '',
    gr_rr_date: new Date().toISOString().slice(0, 10),
    booking_id: '',
    origin_city: '',
    destination_city: '',
    pvt_marka: '',
    nag_packages: '',
    charged_weight: '',
    dimensions_lbh: '',
    transit_risk: 'Carrier Risk',
    freight_amount: 0,
  });

  // Detail Drawer
  const [detailData, setDetailData] = useState(null);

  // Purchase Return Form
  const [returnForm, setReturnForm] = useState({
    cycle_unit_id: '',
    reason: '',
    return_amount: '',
    credit_note_no: '',
  });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadAll() {
    try {
      const [metaRes, purRes, shortRes, tdRes, retRes] = await Promise.all([
        apiClient.get('/purchases/meta'),
        apiClient.get('/purchases'),
        apiClient.get('/purchases/short-received'),
        apiClient.get('/purchases/transport'),
        apiClient.get('/purchases/returns'),
      ]);
      const m = metaRes.data;
      setMeta(m);
      setPurchases(purRes.data.purchases || []);
      setShortItems(shortRes.data.short_received || []);
      setTransportList(tdRes.data.transport || []);
      setReturnsList(retRes.data.returns || []);

      if (!header.supplier_id && m.suppliers?.length > 0) {
        setHeader((prev) => ({
          ...prev,
          supplier_id: m.suppliers[0].id,
          credit_days: m.suppliers[0].credit_days || 45,
        }));
      }
      if (lines.length === 0 && m.variants?.length > 0) {
        setLines([createEmptyLine(m.variants)]);
      }
      if (!returnForm.cycle_unit_id && m.available_units?.length > 0) {
        const u = m.available_units[0];
        setReturnForm((prev) => ({
          ...prev,
          cycle_unit_id: u.id,
          return_amount: String(u.landing_cost || ''),
        }));
      }
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to load purchase data');
    }
  }

  useEffect(() => {
    loadAll();
  }, [activeFirm?.id]);

  useEffect(() => {
    const tabParam = searchParams.get('tab');
    if (tabParam && TABS.some((t) => t.id === tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  // Line helpers
  function updateLine(idx, patch) {
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.variant_id) {
          const v = meta.variants.find((item) => item.id === patch.variant_id);
          if (v) {
            next.gst_rate = Number(v.gst_rate) || 5;
          }
        }
        const recQty = Math.max(0, Number(next.received_qty) || 0);
        const currentUnits = [...(next.units || [])];
        while (currentUnits.length < recQty) {
          currentUnits.push({ frame_number: '', battery_no: '', charger_no: '', motor_no: '' });
        }
        if (currentUnits.length > recQty) {
          currentUnits.length = recQty;
        }
        next.units = currentUnits;
        return next;
      })
    );
  }

  function updateUnitField(lineIdx, unitIdx, field, value) {
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== lineIdx) return line;
        const units = line.units.map((u, ui) => (ui === unitIdx ? { ...u, [field]: value } : u));
        return { ...line, units };
      })
    );
  }

  const selectedSupplier = meta.suppliers.find((s) => s.id === header.supplier_id);
  const firmState = meta.active_firm?.state || activeFirm?.state || 'Maharashtra';
  const isIntraState =
    (selectedSupplier?.state || '').trim().toLowerCase() === firmState.trim().toLowerCase();

  // Compute totals
  let subtotal = 0;
  let gstTotal = 0;
  for (const line of lines) {
    const invQty = Number(line.invoiced_qty) || 0;
    const rate = Number(line.unit_price) || 0;
    const disc = Number(line.discount_percent) || 0;
    const gstRate = Number(line.gst_rate) || 0;
    const taxable = rate * (1 - disc / 100) * invQty;
    subtotal += taxable;
    gstTotal += (taxable * gstRate) / 100;
  }
  const freightTotal = Number(transport.freight_amount) || 0;
  const grandTotal = subtotal + gstTotal + freightTotal;

  async function handleCreateSupplier(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/purchases/suppliers', supForm);
      setSupModalOpen(false);
      setSupForm({
        name: '',
        branch_name: '',
        gstin: '',
        state: 'Maharashtra',
        phone: '',
        credit_days: 45,
      });
      await loadAll();
      setHeader((prev) => ({
        ...prev,
        supplier_id: data.supplier.id,
        credit_days: data.supplier.credit_days || 45,
      }));
      notify('success', `Supplier "${data.supplier.name}" added.`);
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to add supplier');
    }
  }

  async function handleSavePurchase(e) {
    e.preventDefault();
    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/purchases', {
        ...header,
        items: lines,
        transport,
      });
      notify(
        'success',
        `Purchase ${data.purchase.internal_pur_no} saved with ${data.cycle_units.length} cycle unit(s).`
      );
      setHeader((prev) => ({
        ...prev,
        invoice_number: '',
        irn: '',
        ack_no: '',
        eway_bill_no: '',
        paid_amount: 0,
      }));
      setLines(meta.variants.length > 0 ? [createEmptyLine(meta.variants)] : []);
      await loadAll();
      setActiveTab('register');
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to save purchase');
    } finally {
      setSaving(false);
    }
  }

  async function openPurchaseDetail(id) {
    try {
      const { data } = await apiClient.get(`/purchases/${id}`);
      setDetailData(data);
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to load purchase details');
    }
  }

  async function handleMarkPod(id) {
    try {
      await apiClient.patch(`/purchases/transport/${id}/pod`, {});
      await loadAll();
      notify('success', 'POD marked as RECEIVED.');
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to update POD');
    }
  }

  async function handleCreateReturn(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/purchases/returns', returnForm);
      notify('success', `Purchase Return ${data.purchase_return.return_no} created.`);
      setReturnForm({ cycle_unit_id: '', reason: '', return_amount: '', credit_note_no: '' });
      await loadAll();
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to create purchase return');
    }
  }

  const filteredPurchases = purchases.filter(
    (p) =>
      !searchTerm ||
      p.internal_pur_no?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.invoice_number?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.supplier_name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Purchase Management</h2>
        <p className="text-sm text-slate-500">
          Multi-variant tax invoices, frame &amp; E-Cycle serial intake, short-received tracking, GCN/POD &amp; returns.
        </p>
      </div>

      {feedback.text && (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 5 Horizontal Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-semibold border-b-2 transition cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#0F3D91] text-[#0F3D91]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: New Purchase (F4) */}
      {activeTab === 'new' && (
        <form onSubmit={handleSavePurchase} className="space-y-5">
          {/* Header Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Supplier &amp; Tax Invoice Details</h3>
              <button
                type="button"
                onClick={() => setSupModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] px-2.5 py-1 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Supplier
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Supplier *</label>
                <select
                  required
                  value={header.supplier_id}
                  onChange={(e) => {
                    const sup = meta.suppliers.find((s) => s.id === e.target.value);
                    setHeader({
                      ...header,
                      supplier_id: e.target.value,
                      credit_days: sup?.credit_days || 45,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">Select Supplier</option>
                  {meta.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.branch_name ? `(${s.branch_name})` : ''} — {s.state}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Invoice No *</label>
                <input
                  type="text"
                  required
                  value={header.invoice_number}
                  onChange={(e) => setHeader({ ...header, invoice_number: e.target.value })}
                  placeholder="e.g. INV-2026-881"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date</label>
                <input
                  type="date"
                  value={header.invoice_date}
                  onChange={(e) => setHeader({ ...header, invoice_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Credit Days</label>
                <input
                  type="number"
                  value={header.credit_days}
                  onChange={(e) => setHeader({ ...header, credit_days: Number(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Shipped To Address</label>
                <input
                  type="text"
                  value={header.shipped_to_address}
                  onChange={(e) => setHeader({ ...header, shipped_to_address: e.target.value })}
                  placeholder="Warehouse / Showroom address"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">E-Invoice IRN</label>
                <input
                  type="text"
                  value={header.irn}
                  onChange={(e) => setHeader({ ...header, irn: e.target.value })}
                  placeholder="Optional IRN hash"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ack No.</label>
                <input
                  type="text"
                  value={header.ack_no}
                  onChange={(e) => setHeader({ ...header, ack_no: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">E-Way Bill No.</label>
                <input
                  type="text"
                  value={header.eway_bill_no}
                  onChange={(e) => setHeader({ ...header, eway_bill_no: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Line Items & Frame Numbers */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Cycle Line Items &amp; Frame / E-Cycle Serials (Unit: PCS)
              </h3>
              <button
                type="button"
                onClick={() => setLines([...lines, createEmptyLine(meta.variants)])}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Cycle Variant
              </button>
            </div>

            {lines.map((line, lIdx) => {
              const variant = meta.variants.find((v) => v.id === line.variant_id);
              const shortQty = Math.max(
                0,
                (Number(line.invoiced_qty) || 0) - (Number(line.received_qty) || 0)
              );
              return (
                <div key={lIdx} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/40">
                  <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5 items-end">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">Variant *</label>
                      <select
                        required
                        value={line.variant_id}
                        onChange={(e) => updateLine(lIdx, { variant_id: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      >
                        {meta.variants.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.model_name} ({v.size} / {v.color}) {v.is_electric ? '⚡' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Invoiced Qty</label>
                      <input
                        type="number"
                        min={1}
                        value={line.invoiced_qty}
                        onChange={(e) => updateLine(lIdx, { invoiced_qty: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Received Qty</label>
                      <input
                        type="number"
                        min={0}
                        max={line.invoiced_qty}
                        value={line.received_qty}
                        onChange={(e) => updateLine(lIdx, { received_qty: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Rate (₹)</label>
                      <input
                        type="number"
                        value={line.unit_price}
                        onChange={(e) => updateLine(lIdx, { unit_price: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Disc % / GST %</label>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          value={line.discount_percent}
                          onChange={(e) => updateLine(lIdx, { discount_percent: Number(e.target.value) })}
                          className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white"
                        />
                        <input
                          type="number"
                          value={line.gst_rate}
                          onChange={(e) => updateLine(lIdx, { gst_rate: Number(e.target.value) })}
                          className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      {shortQty > 0 && (
                        <span className="rounded-full bg-red-100 px-2 py-1 text-[11px] font-bold text-red-700">
                          Short: {shortQty}
                        </span>
                      )}
                      {lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((_, i) => i !== lIdx))}
                          className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Landing Cost Add-ons */}
                  <div className="grid grid-cols-3 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Transport / Unit (₹)</label>
                      <input
                        type="number"
                        value={line.transport_cost_per_unit}
                        onChange={(e) => updateLine(lIdx, { transport_cost_per_unit: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Fitting / Unit (₹)</label>
                      <input
                        type="number"
                        value={line.fitting_cost_per_unit}
                        onChange={(e) => updateLine(lIdx, { fitting_cost_per_unit: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">Lock/Bell / Unit (₹)</label>
                      <input
                        type="number"
                        value={line.accessories_cost_per_unit}
                        onChange={(e) => updateLine(lIdx, { accessories_cost_per_unit: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                  </div>

                  {/* Received Units Frame & E-Cycle Serials */}
                  {line.units.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-200">
                      <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                        Received Unit Serials ({line.units.length} PCS)
                        {variant?.is_electric && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">
                            <Zap className="w-3 h-3" /> E-Cycle Serials Required
                          </span>
                        )}
                      </p>
                      {line.units.map((u, uIdx) => (
                        <div key={uIdx} className="grid grid-cols-1 md:grid-cols-4 gap-2">
                          <input
                            type="text"
                            required
                            value={u.frame_number}
                            onChange={(e) =>
                              updateUnitField(lIdx, uIdx, 'frame_number', e.target.value.toUpperCase())
                            }
                            placeholder={`Frame No #${uIdx + 1} *`}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white uppercase font-mono"
                          />
                          {variant?.is_electric && (
                            <>
                              <input
                                type="text"
                                value={u.battery_no}
                                onChange={(e) => updateUnitField(lIdx, uIdx, 'battery_no', e.target.value)}
                                placeholder="Battery No"
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                              />
                              <input
                                type="text"
                                value={u.charger_no}
                                onChange={(e) => updateUnitField(lIdx, uIdx, 'charger_no', e.target.value)}
                                placeholder="Charger No"
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                              />
                              <input
                                type="text"
                                value={u.motor_no}
                                onChange={(e) => updateUnitField(lIdx, uIdx, 'motor_no', e.target.value)}
                                placeholder="Motor No"
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                              />
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Transport / GCN Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#0F3D91]" />
              <h3 className="text-sm font-bold text-slate-900">Transport &amp; GCN / LR Details</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                value={transport.transporter_name}
                onChange={(e) => setTransport({ ...transport, transporter_name: e.target.value })}
                placeholder="Transporter Name (e.g. VRL Logistics)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.gr_rr_gcn_no}
                onChange={(e) => setTransport({ ...transport, gr_rr_gcn_no: e.target.value })}
                placeholder="GR / RR / GCN No"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="date"
                value={transport.gr_rr_date}
                onChange={(e) => setTransport({ ...transport, gr_rr_date: e.target.value })}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.booking_id}
                onChange={(e) => setTransport({ ...transport, booking_id: e.target.value })}
                placeholder="Booking / Order ID"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.origin_city}
                onChange={(e) => setTransport({ ...transport, origin_city: e.target.value })}
                placeholder="Origin City"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.destination_city}
                onChange={(e) => setTransport({ ...transport, destination_city: e.target.value })}
                placeholder="Destination City"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.pvt_marka}
                onChange={(e) => setTransport({ ...transport, pvt_marka: e.target.value })}
                placeholder="Pvt Marka"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={transport.nag_packages}
                onChange={(e) => setTransport({ ...transport, nag_packages: e.target.value })}
                placeholder="NAG Packages"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={transport.charged_weight}
                onChange={(e) => setTransport({ ...transport, charged_weight: e.target.value })}
                placeholder="Charged Weight (kg)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.dimensions_lbh}
                onChange={(e) => setTransport({ ...transport, dimensions_lbh: e.target.value })}
                placeholder="Dimensions (L x B x H)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.transit_risk}
                onChange={(e) => setTransport({ ...transport, transit_risk: e.target.value })}
                placeholder="Transit Risk"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={transport.freight_amount}
                onChange={(e) => setTransport({ ...transport, freight_amount: Number(e.target.value) })}
                placeholder="Freight Amount (₹)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          {/* Totals & Submit */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-600 space-y-1">
              <p>
                Tax Mode: <strong>{isIntraState ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}</strong>
              </p>
              <p>
                Subtotal: ₹{subtotal.toFixed(2)} &bull; GST: ₹{gstTotal.toFixed(2)} &bull; Freight: ₹
                {freightTotal.toFixed(2)}
              </p>
              <p className="text-base font-bold text-[#0F3D91]">
                Grand Total: ₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">Paid Now (₹)</label>
                <input
                  type="number"
                  value={header.paid_amount}
                  onChange={(e) => setHeader({ ...header, paid_amount: Number(e.target.value) })}
                  className="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#0F3D91] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving Purchase...' : 'Save Purchase Invoice'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: Purchase Register */}
      {activeTab === 'register' && (
        <div className="space-y-4">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by PUR No, Supplier Invoice No, or Supplier Name..."
            className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm"
          />
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">PUR No &amp; Invoice</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Qty (Inv / Rec / Short)</th>
                  <th className="px-4 py-3">Total &amp; Status</th>
                  <th className="px-4 py-3 text-right">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0F3D91]">{p.internal_pur_no}</p>
                      <p className="text-xs text-slate-500">
                        Inv: {p.invoice_number} &bull; {p.invoice_date?.slice(0, 10)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{p.supplier_name}</td>
                    <td className="px-4 py-3 text-xs">
                      {p.total_invoiced} / {p.total_received}{' '}
                      {p.total_short > 0 && (
                        <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                          Short {p.total_short}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">
                        ₹{Number(p.total_amount).toLocaleString('en-IN')}
                      </p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          p.payment_status === 'PAID'
                            ? 'bg-emerald-50 text-emerald-700'
                            : p.payment_status === 'PARTIAL'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {p.payment_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openPurchaseDetail(p.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Short Received */}
      {activeTab === 'short' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Purchase &amp; Supplier</th>
                <th className="px-4 py-3">Cycle Variant</th>
                <th className="px-4 py-3">Invoiced</th>
                <th className="px-4 py-3">Received</th>
                <th className="px-4 py-3">Short Qty</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shortItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                    No short-received items found.
                  </td>
                </tr>
              ) : (
                shortItems.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{item.internal_pur_no}</p>
                      <p className="text-xs text-slate-500">{item.supplier_name}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {item.model_name} ({item.size} / {item.color})
                    </td>
                    <td className="px-4 py-3">{item.invoiced_qty}</td>
                    <td className="px-4 py-3">{item.received_qty}</td>
                    <td className="px-4 py-3 font-bold text-red-700">{item.short_qty} PCS</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: Transport & POD */}
      {activeTab === 'transport' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Transporter &amp; GCN</th>
                <th className="px-4 py-3">Marka / NAG / Weight</th>
                <th className="px-4 py-3">Transit Risk</th>
                <th className="px-4 py-3">POD Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transportList.map((td) => (
                <tr key={td.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{td.transporter_name}</p>
                    <p className="text-xs text-slate-500">
                      GCN: {td.gr_rr_gcn_no} &bull; {td.internal_pur_no}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">
                    {td.pvt_marka || '—'} / {td.nag_packages || 0} NAG / {td.charged_weight || 0} kg
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{td.transit_risk || '—'}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        td.pod_status === 'RECEIVED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {td.pod_status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {td.pod_status === 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => handleMarkPod(td.id)}
                        className="rounded-lg bg-[#0F3D91] px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                      >
                        Mark POD Received
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: Purchase Returns */}
      {activeTab === 'returns' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleCreateReturn}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3.5"
          >
            <h3 className="text-sm font-bold text-slate-900">Create Purchase Return</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Available Cycle Unit (Frame No) *
              </label>
              <select
                required
                value={returnForm.cycle_unit_id}
                onChange={(e) => {
                  const u = meta.available_units.find((item) => item.id === e.target.value);
                  setReturnForm({
                    ...returnForm,
                    cycle_unit_id: e.target.value,
                    return_amount: u ? String(u.landing_cost) : '',
                  });
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">Select Frame Number</option>
                {meta.available_units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.frame_number} — {u.model_name} ({u.supplier_name || 'Direct'})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Return Amount (₹)</label>
              <input
                type="number"
                required
                value={returnForm.return_amount}
                onChange={(e) => setReturnForm({ ...returnForm, return_amount: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Credit Note No.</label>
              <input
                type="text"
                value={returnForm.credit_note_no}
                onChange={(e) => setReturnForm({ ...returnForm, credit_note_no: e.target.value })}
                placeholder="Optional CN number"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason *</label>
              <textarea
                rows={2}
                required
                value={returnForm.reason}
                onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })}
                placeholder="Damaged frame in transit / wrong variant"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Submit Return &amp; Credit Note
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Return No</th>
                  <th className="px-4 py-3">Frame &amp; Model</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returnsList.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{r.return_no}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-mono font-bold">{r.frame_number}</span> — {r.model_name}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{r.supplier_name}</td>
                    <td className="px-4 py-3 font-bold text-slate-900">
                      ₹{Number(r.return_amount).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Quick Add Supplier Modal */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleCreateSupplier}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-3.5 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">Add Supplier</h3>
            <input
              type="text"
              required
              value={supForm.name}
              onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
              placeholder="Supplier / Distributor Name *"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={supForm.branch_name}
                onChange={(e) => setSupForm({ ...supForm, branch_name: e.target.value })}
                placeholder="Branch (e.g. Pune Depot)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={supForm.state}
                onChange={(e) => setSupForm({ ...supForm, state: e.target.value })}
                placeholder="State (e.g. Maharashtra)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={supForm.gstin}
                onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value.toUpperCase() })}
                placeholder="GSTIN"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
              <input
                type="text"
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                placeholder="Phone"
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSupModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                Save Supplier
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bill & Frame Details Slide-over Drawer */}
      {detailData && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-bold text-slate-900">{detailData.purchase.internal_pur_no}</h3>
                <p className="text-xs text-slate-500">
                  {detailData.purchase.supplier_name} &bull; Inv {detailData.purchase.invoice_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailData(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs space-y-1 bg-slate-50 p-3 rounded-lg">
              <p><strong>Due Date:</strong> {detailData.purchase.due_date?.slice(0, 10)}</p>
              <p><strong>CGST / SGST / IGST:</strong> ₹{detailData.purchase.cgst_total} / ₹{detailData.purchase.sgst_total} / ₹{detailData.purchase.igst_total}</p>
              <p><strong>Grand Total:</strong> ₹{Number(detailData.purchase.total_amount).toLocaleString('en-IN')}</p>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">
                Received Cycle Units ({detailData.cycle_units.length} PCS)
              </h4>
              <div className="space-y-2">
                {detailData.cycle_units.map((u) => (
                  <div key={u.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <p className="font-mono font-bold text-slate-900">{u.frame_number}</p>
                    <p className="text-slate-600">{u.model_name} ({u.size} / {u.color})</p>
                    {u.battery_no && (
                      <p className="text-amber-800">
                        Battery: {u.battery_no} &bull; Charger: {u.charger_no} &bull; Motor: {u.motor_no}
                      </p>
                    )}
                    <p className="text-slate-700 font-semibold mt-1">
                      Landing Cost: ₹{Number(u.landing_cost).toLocaleString('en-IN')} ({u.status})
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PurchasesPage() {
  return (
    <AppShell>
      {({ activeFirm }) => <PurchasesContent activeFirm={activeFirm} />}
    </AppShell>
  );
}
