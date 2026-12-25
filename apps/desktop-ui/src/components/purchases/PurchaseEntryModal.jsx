import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bike,
  ChevronDown,
  ChevronUp,
  FileText,
  Plus,
  Trash2,
  Truck,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import apiClient from '../../api/client';
import { compressImageIfNeeded } from '../../utils/imageCompress';
import QuickAddModelModal from '../masters/QuickAddModelModal';
import { formatINR } from '../../utils/formatters';
import { sanitizeNumericInput } from '../../utils/numericInput';
import { INDIAN_STATES_AND_UTS } from '../../utils/indianStates';
import { useLanguage } from '../../i18n/LanguageContext';
import { REMAINING_STRINGS } from '../../i18n/remainingStrings';

function makeEmptyItem() {
  return {
    key: Math.random().toString(36).slice(2),
    company_id: '',
    brand_id: '',
    model_id: '',
    variant_id: '',
    hsn_code: '87120010',
    invoiced_qty: 1,
    received_qty: 1,
    list_price: '',
    discount_percent: '',
    purchase_rate: '',
    gst_rate: '5',
    is_electric: false,
    unitsExpanded: false,
    units: [],
  };
}

export default function PurchaseEntryModal({
  open,
  onClose,
  onSaved,
  editPurchaseId = null,
  suppliers = [],
  companies = [],
  brands = [],
  models = [],
  variants = [],
}) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].purchases;
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [shopState, setShopState] = useState('Maharashtra');

  const [eInvoiceOpen, setEInvoiceOpen] = useState(false);
  const [transportOpen, setTransportOpen] = useState(false);
  const [quickAddRowIdx, setQuickAddRowIdx] = useState(null);
  const [liveCatalog, setLiveCatalog] = useState(null);

  const activeCompanies = liveCatalog?.companies || companies;
  const activeBrands = liveCatalog?.brands || brands;
  const activeModels = liveCatalog?.models || models;
  const activeVariants = liveCatalog?.variants || variants;

  const [header, setHeader] = useState({
    internal_pur_no: '',
    supplier_id: '',
    supplier_invoice_no: '',
    invoice_date: new Date().toISOString().slice(0, 10),
    place_of_supply: 'Maharashtra',
    reverse_charge: false,
    irn: '',
    ack_no: '',
    ack_date: '',
    eway_bill_no: '',
    discount_amount: '',
    freight_forwarding_charges: '',
    freight_gst_rate: '',
    cd_days: '',
    cd_slab_note: '',
    round_off: '',
    payment_terms: 'Credit',
    paid_amount: '',
    status: 'CONFIRMED',
    notes: '',
  });
  const [billDoc, setBillDoc] = useState(null);
  const [billDocUploading, setBillDocUploading] = useState(false);

  const [items, setItems] = useState([makeEmptyItem()]);

  const [transport, setTransport] = useState({
    transporter_name: '',
    gr_rr_gcn_no: '',
    booking_id: '',
    vehicle_no: '',
    station: '',
    pvt_marka: '',
    nag_packages: '',
    actual_weight: '',
    volumetric_weight: '',
    charged_weight: '',
    freight_mode: 'To-Pay',
    pod_status: 'PENDING',
    pod_date: '',
  });

  useEffect(() => {
    if (!open) return;
    setError('');
    setEInvoiceOpen(false);
    setTransportOpen(false);

    async function initForm() {
      setLoading(true);
      try {
        const nextRes = await apiClient.get('/purchases/next-number');
        const resolvedShopState = nextRes.data.shop_state || 'Maharashtra';
        setShopState(resolvedShopState);

        if (editPurchaseId) {
          const { data } = await apiClient.get(`/purchases/${editPurchaseId}`);
          const p = data.purchase;
          setHeader({
            internal_pur_no: p.internal_pur_no || '',
            supplier_id: p.supplier_id || '',
            supplier_invoice_no: p.supplier_invoice_no || p.invoice_number || '',
            invoice_date: String(p.invoice_date || p.purchase_date).slice(0, 10),
            place_of_supply: p.place_of_supply || resolvedShopState,
            reverse_charge: Boolean(p.reverse_charge),
            irn: p.irn || '',
            ack_no: p.ack_no || '',
            ack_date: p.ack_date ? String(p.ack_date).slice(0, 10) : '',
            eway_bill_no: p.eway_bill_no || '',
            discount_amount: Number(p.discount_amount) || 0,
            freight_forwarding_charges: Number(p.freight_forwarding_charges) || 0,
            round_off: Number(p.round_off) || 0,
            payment_terms: p.payment_terms || 'Credit',
            paid_amount: Number(p.paid_amount) || 0,
            status: p.status || 'CONFIRMED',
            notes: p.notes || '',
          });

          if (p.irn || p.eway_bill_no || p.ack_no) setEInvoiceOpen(true);

          if (Array.isArray(p.items) && p.items.length > 0) {
            setItems(
              p.items.map((it) => {
                const variantObj = variants.find((v) => v.id === it.variant_id);
                const modelObj = models.find((m) => m.id === variantObj?.model_id);
                return {
                  key: it.id || Math.random().toString(36).slice(2),
                  company_id: modelObj?.company_id || '',
                  brand_id: modelObj?.brand_id || '',
                  model_id: modelObj?.id || '',
                  variant_id: it.variant_id,
                  hsn_code: it.hsn_code || '87120010',
                  invoiced_qty: it.invoiced_qty,
                  received_qty: it.received_qty,
                  list_price: Number(it.list_price) || 0,
                  discount_percent: Number(it.discount_percent) || 0,
                  purchase_rate: Number(it.purchase_rate) || 0,
                  gst_rate: Number(it.gst_rate) || 5,
                  is_electric: Boolean(it.is_electric || modelObj?.is_electric),
                  unitsExpanded: false,
                  units: [],
                };
              })
            );
          }

          if (p.transport) {
            setTransportOpen(true);
            setTransport({
              transporter_name: p.transport.transporter_name || '',
              gr_rr_gcn_no: p.transport.gr_rr_gcn_no || p.transport.lr_gr_number || '',
              booking_id: p.transport.booking_id || p.transport.order_id || '',
              vehicle_no: p.transport.vehicle_no || p.transport.vehicle_number || '',
              station: p.transport.station || p.transport.destination_city || '',
              pvt_marka: p.transport.pvt_marka || '',
              nag_packages: p.transport.nag_packages || '',
              actual_weight: p.transport.actual_weight || '',
              volumetric_weight: p.transport.volumetric_weight || '',
              charged_weight: p.transport.charged_weight || '',
              freight_mode: p.transport.freight_mode || 'To-Pay',
              pod_status: p.transport.pod_status || 'PENDING',
              pod_date: p.transport.pod_date ? String(p.transport.pod_date).slice(0, 10) : '',
            });
          }
        } else {
          const firstSup = suppliers.find((s) => s.is_active !== false);
          setHeader({
            internal_pur_no: nextRes.data.internal_pur_no,
            supplier_id: firstSup?.id || '',
            supplier_invoice_no: '',
            invoice_date: new Date().toISOString().slice(0, 10),
            place_of_supply: firstSup?.state || resolvedShopState,
            reverse_charge: false,
            irn: '',
            ack_no: '',
            ack_date: '',
            eway_bill_no: '',
            discount_amount: 0,
            freight_forwarding_charges: 0,
            round_off: 0,
            payment_terms: 'Credit',
            paid_amount: 0,
            status: 'CONFIRMED',
            notes: '',
          });
          setItems([makeEmptyItem()]);
          setTransport({
            transporter_name: '',
            gr_rr_gcn_no: '',
            booking_id: '',
            vehicle_no: '',
            station: '',
            pvt_marka: '',
            nag_packages: '',
            actual_weight: '',
            volumetric_weight: '',
            charged_weight: '',
            freight_mode: 'To-Pay',
            pod_status: 'PENDING',
            pod_date: '',
          });
        }
      } catch (_err) {
        setError('Failed to initialize purchase form');
      } finally {
        setLoading(false);
      }
    }

    initForm();
  }, [open, editPurchaseId]);

  if (!open) return null;

  const selectedSupplier = suppliers.find((s) => s.id === header.supplier_id);
  const intraState =
    shopState.trim().toLowerCase() === String(header.place_of_supply || '').trim().toLowerCase();

  function handleSupplierChange(supId) {
    const sup = suppliers.find((s) => s.id === supId);
    setHeader((h) => ({
      ...h,
      supplier_id: supId,
      place_of_supply: sup?.state || h.place_of_supply,
    }));
  }

  function updateItem(idx, patch) {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };

        // Auto-sync units array size when unitsExpanded is active
        if (patch.received_qty !== undefined && next.units.length > 0) {
          const targetLen = Math.max(0, parseInt(next.received_qty, 10) || 0);
          if (next.units.length < targetLen) {
            const extra = Array.from({ length: targetLen - next.units.length }, () => ({
              frame_number: '',
              battery_no: '',
              charger_no: '',
              motor_no: '',
              fitting_cost: 0,
              accessories_cost: 0,
            }));
            next.units = [...next.units, ...extra];
          } else if (next.units.length > targetLen) {
            next.units = next.units.slice(0, targetLen);
          }
        }
        return next;
      })
    );
  }

  function toggleUnitsPanel(idx) {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const opening = !row.unitsExpanded;
        let units = row.units;
        if (opening && units.length === 0) {
          const qty = Math.max(0, parseInt(row.received_qty, 10) || 0);
          units = Array.from({ length: qty }, () => ({
            frame_number: '',
            battery_no: '',
            charger_no: '',
            motor_no: '',
            fitting_cost: 0,
            accessories_cost: 0,
          }));
        }
        return { ...row, unitsExpanded: opening, units };
      })
    );
  }

  function updateUnitField(itemIdx, unitIdx, field, value) {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== itemIdx) return row;
        const nextUnits = row.units.map((u, ui) => (ui === unitIdx ? { ...u, [field]: value } : u));
        return { ...row, units: nextUnits };
      })
    );
  }

  // Live totals calculation
  let subtotal = 0;
  let rawItemGst = 0;
  let totalReceivedUnits = 0;
  for (const it of items) {
    const rQty = Math.max(0, parseInt(it.received_qty, 10) || 0);
    const rate = Number(it.purchase_rate) || 0;
    const gstPct = Number(it.gst_rate) || 0;
    const base = rQty * rate;
    subtotal += base;
    rawItemGst += (base * gstPct) / 100;
    totalReceivedUnits += rQty;
  }
  const discountAmt = Math.max(0, Number(header.discount_amount) || 0);
  const freightAmt = Math.max(0, Number(header.freight_forwarding_charges) || 0);
  const freightGstRate = Math.max(0, Number(header.freight_gst_rate) || 0);
  const freightGstAmt = (freightAmt * freightGstRate) / 100;
  const taxableAmt = Math.max(0, subtotal - discountAmt) + freightAmt;
  const discountRatio = subtotal > 0 ? Math.max(0, subtotal - discountAmt) / subtotal : 1;
  const totalGst = rawItemGst * discountRatio + freightGstAmt;
  const cgstAmt = intraState ? totalGst / 2 : 0;
  const sgstAmt = intraState ? totalGst / 2 : 0;
  const igstAmt = intraState ? 0 : totalGst;
  const roundOffVal = Number(header.round_off) || 0;
  const grandTotal = taxableAmt + totalGst + roundOffVal;
  const paidAmt = Math.min(grandTotal, Math.max(0, Number(header.paid_amount) || 0));
  const balanceAmt = Math.max(0, grandTotal - paidAmt);
  const perUnitFreight = totalReceivedUnits > 0 ? freightAmt / totalReceivedUnits : 0;

  async function handleBillDocUpload(e) {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setBillDocUploading(true);
    setError('');
    try {
      const processed = await compressImageIfNeeded(rawFile);
      const fd = new FormData();
      fd.append('file', processed);
      fd.append('doc_type', 'SUPPLIER_BILL');
      if (header.supplier_id) fd.append('supplier_id', header.supplier_id);
      const { data } = await apiClient.post('/suppliers/docs/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setBillDoc(data.doc);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to upload supplier bill document');
    } finally {
      setBillDocUploading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        ...header,
        discount_amount: discountAmt,
        freight_forwarding_charges: freightAmt,
        freight_gst_rate: freightGstRate,
        cd_days: header.cd_days ? parseInt(header.cd_days, 10) : null,
        cd_slab_note: header.cd_slab_note || null,
        bill_doc_id: billDoc?.id || undefined,
        round_off: roundOffVal,
        paid_amount: paidAmt,
        items: items.map((it) => {
          const units = (it.units || []).map((unit) => ({
            ...unit,
            frame_number: String(unit.frame_number || '').trim(),
          }));
          return {
            variant_id: it.variant_id,
            hsn_code: it.hsn_code || '87120010',
            invoiced_qty: parseInt(it.invoiced_qty, 10) || 1,
            received_qty: parseInt(it.received_qty, 10) || 0,
            list_price: Number(it.list_price) || 0,
            discount_percent: Number(it.discount_percent) || 0,
            purchase_rate: Number(it.purchase_rate) || 0,
            gst_rate: Number(it.gst_rate) || 5,
            units,
          };
        }),
      };

      const hasTransportInput =
        transport.transporter_name || transport.gr_rr_gcn_no || transport.vehicle_no || transport.station;
      if (transportOpen || hasTransportInput) {
        payload.transport = transport;
      }

      if (editPurchaseId) {
        await apiClient.put(`/purchases/${editPurchaseId}`, payload);
      } else {
        await apiClient.post('/purchases', payload);
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save purchase bill');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 max-w-6xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Top Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {editPurchaseId ? `Edit Purchase Bill (${header.internal_pur_no})` : 'New Cycle / E-Cycle Purchase Bill'}
            </h3>
            <p className="text-xs text-slate-500">
              Complete Bicycles &amp; E-Cycles (Unit: PCS) &bull; Place of Supply Tax:{' '}
              <span className="font-bold text-[#0F3D91]">
                {intraState ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}
              </span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <p className="text-center text-slate-500 py-10">Loading purchase workspace...</p>
          ) : (
            <>
              {/* 1. Header Section */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 bg-slate-50/60 border border-slate-200 rounded-xl p-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Internal PUR No.</label>
                  <input
                    value={header.internal_pur_no}
                    onChange={(e) => setHeader({ ...header, internal_pur_no: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono font-bold text-[#0F3D91]"
                    required
                  />
                </div>

                <div className="lg:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Supplier *</label>
                  <select
                    required
                    value={header.supplier_id}
                    onChange={(e) => handleSupplierChange(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    <option value="">Select Supplier</option>
                    {suppliers.filter((s) => s.is_active !== false).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.supplier_name} {s.branch_name ? `(${s.branch_name})` : ''} — {s.state}
                      </option>
                    ))}
                  </select>
                  {selectedSupplier && (
                    <p className="text-[10px] text-slate-500 mt-1">
                      GSTIN: {selectedSupplier.gstin || 'Unregistered'} &bull; {selectedSupplier.state}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Supplier Inv No. *</label>
                  <input
                    required
                    value={header.supplier_invoice_no}
                    onChange={(e) => setHeader({ ...header, supplier_invoice_no: e.target.value })}
                    placeholder="e.g. INV-2026-0412"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Invoice Date *</label>
                  <input
                    type="date"
                    required
                    value={header.invoice_date}
                    onChange={(e) => setHeader({ ...header, invoice_date: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Place of Supply</label>
                  <select
                    value={header.place_of_supply}
                    onChange={(e) => setHeader({ ...header, place_of_supply: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                  >
                    {INDIAN_STATES_AND_UTS.map((s) => (
                      <option key={s.code} value={s.name}>{s.name}</option>
                    ))}
                  </select>
                </div>

                <div className="lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={header.reverse_charge}
                      onChange={(e) => setHeader({ ...header, reverse_charge: e.target.checked })}
                    />
                    Reverse Charge Applicable (RCM)
                  </label>

                  <button
                    type="button"
                    onClick={() => setEInvoiceOpen((o) => !o)}
                    className="inline-flex items-center gap-1 font-semibold text-[#0F3D91] cursor-pointer"
                  >
                    {eInvoiceOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    E-Invoice &amp; E-Way Bill Details (Optional)
                  </button>
                </div>

                {eInvoiceOpen && (
                  <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200">
                    <input
                      value={header.irn}
                      onChange={(e) => setHeader({ ...header, irn: e.target.value })}
                      placeholder="IRN (64-char hash)"
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                    />
                    <input
                      value={header.ack_no}
                      onChange={(e) => setHeader({ ...header, ack_no: e.target.value })}
                      placeholder="Ack No."
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <input
                      type="date"
                      value={header.ack_date}
                      onChange={(e) => setHeader({ ...header, ack_date: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                    <input
                      value={header.eway_bill_no}
                      onChange={(e) => setHeader({ ...header, eway_bill_no: e.target.value })}
                      placeholder="E-Way Bill No."
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                    />
                  </div>
                )}
              </div>

              {/* 2. Multi-Variant Line Items Grid */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900">Cycle Line Items (PCS Only)</h4>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => [...prev, makeEmptyItem()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] px-2.5 py-1 font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Cycle Row
                  </button>
                </div>

                {items.map((row, idx) => {
                  const shortQty = (parseInt(row.invoiced_qty, 10) || 0) - (parseInt(row.received_qty, 10) || 0);
                  const rowBase = (parseInt(row.received_qty, 10) || 0) * (Number(row.purchase_rate) || 0);
                  const rowGst = (rowBase * (Number(row.gst_rate) || 0)) / 100;
                  const rowTotal = rowBase + rowGst;

                  const filteredBrands = row.company_id
                    ? activeBrands.filter((b) => b.company_id === row.company_id && b.is_active !== false)
                    : activeBrands.filter((b) => b.is_active !== false);
                  const filteredModels = activeModels.filter(
                    (m) => m.is_active !== false && (!row.brand_id || m.brand_id === row.brand_id)
                  );
                  const filteredVariants = activeVariants.filter(
                    (v) => v.is_active !== false && (!row.model_id || v.model_id === row.model_id)
                  );

                  return (
                    <div key={row.key} className="border border-slate-200 rounded-xl p-3 space-y-2.5 bg-white">
                      {/* Row Selectors: Company -> Brand -> Model -> Variant */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">Company</label>
                          <select
                            value={row.company_id}
                            onChange={(e) => updateItem(idx, { company_id: e.target.value, brand_id: '', model_id: '', variant_id: '' })}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          >
                            <option value="">All Companies</option>
                            {activeCompanies.filter((c) => c.is_active !== false).map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">Brand</label>
                          <select
                            value={row.brand_id}
                            onChange={(e) => updateItem(idx, { brand_id: e.target.value, model_id: '', variant_id: '' })}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          >
                            <option value="">All Brands</option>
                            {filteredBrands.map((b) => (
                              <option key={b.id} value={b.id}>{b.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-3">
                          <div className="flex items-center justify-between gap-1 mb-0.5">
                            <label className="block text-[11px] font-semibold text-slate-500">Cycle Model</label>
                            <button
                              type="button"
                              onClick={() => setQuickAddRowIdx(idx)}
                              className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                            >
                              <Plus className="w-2.5 h-2.5" />
                              Add New
                            </button>
                          </div>
                          <select
                            value={row.model_id}
                            onChange={(e) => {
                              const mId = e.target.value;
                              const mod = activeModels.find((m) => m.id === mId);
                              const firstVar = activeVariants.find((v) => v.model_id === mId && v.is_active !== false);
                              updateItem(idx, {
                                model_id: mId,
                                variant_id: firstVar?.id || '',
                                hsn_code: mod?.hsn_code || '87120010',
                                gst_rate: Number(mod?.gst_rate ?? firstVar?.default_gst_rate ?? 5),
                                is_electric: Boolean(mod?.is_electric || mod?.is_e_cycle),
                                list_price: Number(firstVar?.mrp || 0),
                              });
                            }}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          >
                            <option value="">All Models</option>
                            {filteredModels.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name} {m.is_electric ? '⚡' : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-semibold text-slate-500 mb-0.5">Variant (Size &amp; Color) *</label>
                          <select
                            required
                            value={row.variant_id}
                            onChange={(e) => {
                              const vObj = activeVariants.find((v) => v.id === e.target.value);
                              const modObj = activeModels.find((m) => m.id === vObj?.model_id);
                              updateItem(idx, {
                                variant_id: e.target.value,
                                model_id: vObj?.model_id || row.model_id,
                                hsn_code: vObj?.hsn_code || modObj?.hsn_code || '87120010',
                                gst_rate: Number(vObj?.default_gst_rate ?? modObj?.gst_rate ?? 5),
                                is_electric: Boolean(vObj?.is_electric || modObj?.is_electric),
                                list_price: Number(vObj?.mrp || 0),
                              });
                            }}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-medium"
                          >
                            <option value="">Select Variant</option>
                            {filteredVariants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.model_name} — {v.sku_code || v.sku} ({v.size || v.wheel_size} / {v.color})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-1 text-right">
                          {items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Qty, Pricing, GST & Totals Row */}
                      <div className="grid grid-cols-2 sm:grid-cols-9 gap-2 items-end">
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">HSN</label>
                          <input
                            value={row.hsn_code}
                            onChange={(e) => updateItem(idx, { hsn_code: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">Invoiced Qty</label>
                          <input
                            type="number"
                            min={1}
                            required
                            placeholder="1"
                            value={row.invoiced_qty}
                            onChange={(e) => updateItem(idx, { invoiced_qty: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">Received Qty</label>
                          <input
                            type="number"
                            min={0}
                            required
                            placeholder="0"
                            value={row.received_qty}
                            onChange={(e) => updateItem(idx, { received_qty: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">List Price</label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="0.00"
                            value={row.list_price}
                            onChange={(e) => {
                              const clean = sanitizeNumericInput(e.target.value);
                              const lp = Number(clean) || 0;
                              const disc = Number(row.discount_percent) || 0;
                              updateItem(idx, {
                                list_price: clean,
                                purchase_rate: clean === '' ? '' : Number((lp * (1 - disc / 100)).toFixed(2)),
                              });
                            }}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">Disc %</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.01"
                            placeholder="0"
                            value={row.discount_percent}
                            onChange={(e) => {
                              const clean = sanitizeNumericInput(e.target.value);
                              const disc = Number(clean) || 0;
                              const lp = Number(row.list_price) || 0;
                              updateItem(idx, {
                                discount_percent: clean,
                                purchase_rate: lp > 0 ? Number((lp * (1 - disc / 100)).toFixed(2)) : row.purchase_rate,
                              });
                            }}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">Pur. Rate *</label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            required
                            placeholder="0.00"
                            value={row.purchase_rate}
                            onChange={(e) => updateItem(idx, { purchase_rate: sanitizeNumericInput(e.target.value) })}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5 font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">GST %</label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="5"
                            value={row.gst_rate}
                            onChange={(e) => updateItem(idx, { gst_rate: sanitizeNumericInput(e.target.value) })}
                            className="w-full rounded-lg border border-slate-300 px-2 py-1.5"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-500 mb-0.5">Line Total</label>
                          <div className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5 font-bold text-slate-900 text-right">
                            {formatINR(rowTotal)}
                          </div>
                        </div>
                        <div>
                          {!editPurchaseId && (
                            <button
                              type="button"
                              onClick={() => toggleUnitsPanel(idx)}
                              className={`w-full inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 font-semibold cursor-pointer ${
                                row.unitsExpanded
                                  ? 'bg-[#0F3D91] text-white'
                                  : 'border border-[#0F3D91] text-[#0F3D91] hover:bg-blue-50'
                              }`}
                            >
                              <Bike className="w-3.5 h-3.5" />
                              Frames ({row.units.filter((u) => u.frame_number).length}/{row.received_qty || 0})
                            </button>
                          )}
                        </div>
                      </div>

                      {shortQty > 0 && (
                        <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Short Received Alert: {shortQty} PCS short against supplier invoice
                        </div>
                      )}

                      {/* Expandable Frame Number & E-Cycle Serial Entry Panel */}
                      {row.unitsExpanded && !editPurchaseId && (
                        <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50/30 p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <p className="font-bold text-[#0F3D91] flex items-center gap-1.5">
                              <Bike className="w-3.5 h-3.5" />
                              Register Frame Numbers ({row.received_qty} PCS)
                              {row.is_electric && (
                                <span className="inline-flex items-center gap-1 rounded bg-emerald-100 text-emerald-800 px-1.5 py-0.5 text-[10px]">
                                  <Zap className="w-3 h-3" /> E-Cycle Serials Enabled
                                </span>
                              )}
                            </p>
                            <span className="text-[11px] text-slate-500">
                              Apportioned Freight/Unit: {formatINR(perUnitFreight)}
                            </span>
                          </div>

                          {row.units.length === 0 ? (
                            <p className="text-[11px] text-slate-500">Set Received Qty &gt; 0 to register frame numbers.</p>
                          ) : (
                            <div className="space-y-1.5">
                              {row.units.map((u, uIdx) => {
                                const unitGst = (Number(row.purchase_rate) * Number(row.gst_rate || 0)) / 100;
                                const previewLanding =
                                  (Number(row.purchase_rate) || 0) +
                                  unitGst +
                                  perUnitFreight +
                                  (Number(u.fitting_cost) || 0) +
                                  (Number(u.accessories_cost) || 0);

                                return (
                                  <div key={uIdx} className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-center bg-white p-2 rounded-lg border border-slate-200">
                                    <input
                                      value={u.frame_number}
                                      onChange={(e) => updateUnitField(idx, uIdx, 'frame_number', e.target.value.toUpperCase())}
                                      placeholder={`Frame #${uIdx + 1}`}
                                      className="rounded border border-slate-300 px-2 py-1 font-mono uppercase"
                                    />
                                    {row.is_electric && (
                                      <>
                                        <input
                                          value={u.battery_no}
                                          onChange={(e) => updateUnitField(idx, uIdx, 'battery_no', e.target.value)}
                                          placeholder="Battery No."
                                          className="rounded border border-slate-300 px-2 py-1 font-mono"
                                        />
                                        <input
                                          value={u.charger_no}
                                          onChange={(e) => updateUnitField(idx, uIdx, 'charger_no', e.target.value)}
                                          placeholder="Charger No."
                                          className="rounded border border-slate-300 px-2 py-1 font-mono"
                                        />
                                        <input
                                          value={u.motor_no}
                                          onChange={(e) => updateUnitField(idx, uIdx, 'motor_no', e.target.value)}
                                          placeholder="Motor No."
                                          className="rounded border border-slate-300 px-2 py-1 font-mono"
                                        />
                                      </>
                                    )}
                                    <input
                                      type="number"
                                      min={0}
                                      value={u.fitting_cost}
                                      onChange={(e) => updateUnitField(idx, uIdx, 'fitting_cost', sanitizeNumericInput(e.target.value))}
                                      placeholder="Fitting ₹"
                                      title="Fitting Cost"
                                      className="rounded border border-slate-300 px-2 py-1"
                                    />
                                    <input
                                      type="number"
                                      min={0}
                                      value={u.accessories_cost}
                                      onChange={(e) => updateUnitField(idx, uIdx, 'accessories_cost', sanitizeNumericInput(e.target.value))}
                                      placeholder="Lock/Bell ₹"
                                      title="Lock/Bell/Accessories Cost"
                                      className="rounded border border-slate-300 px-2 py-1"
                                    />
                                    <div className="text-[11px] font-bold text-emerald-700 text-right">
                                      Landed: {formatINR(previewLanding)}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 3. Transport / GCN Details Accordion */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setTransportOpen((o) => !o)}
                  className="w-full px-4 py-3 bg-slate-50 flex items-center justify-between font-bold text-slate-800 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Truck className="w-4 h-4 text-[#0F3D91]" />
                    Transport / LR / GCN &amp; POD Details
                  </span>
                  {transportOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {transportOpen && (
                  <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white">
                    <input
                      value={transport.transporter_name}
                      onChange={(e) => setTransport({ ...transport, transporter_name: e.target.value })}
                      placeholder="Transporter Name"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      value={transport.gr_rr_gcn_no}
                      onChange={(e) => setTransport({ ...transport, gr_rr_gcn_no: e.target.value })}
                      placeholder="GR / RR / LR / GCN No."
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                    <input
                      value={transport.booking_id}
                      onChange={(e) => setTransport({ ...transport, booking_id: e.target.value })}
                      placeholder="Booking ID"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      value={transport.vehicle_no}
                      onChange={(e) => setTransport({ ...transport, vehicle_no: e.target.value.toUpperCase() })}
                      placeholder="Vehicle No. (MH12...)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono uppercase"
                    />
                    <input
                      value={transport.station}
                      onChange={(e) => setTransport({ ...transport, station: e.target.value })}
                      placeholder="Destination Station"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      value={transport.pvt_marka}
                      onChange={(e) => setTransport({ ...transport, pvt_marka: e.target.value })}
                      placeholder="PVT MARKA"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      min={0}
                      value={transport.nag_packages}
                      onChange={(e) => setTransport({ ...transport, nag_packages: e.target.value })}
                      placeholder="NAG (Packages)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <select
                      value={transport.freight_mode}
                      onChange={(e) => setTransport({ ...transport, freight_mode: e.target.value })}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    >
                      <option value="To-Pay">Freight: To-Pay</option>
                      <option value="Paid">Freight: Paid</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      value={transport.actual_weight}
                      onChange={(e) => setTransport({ ...transport, actual_weight: e.target.value })}
                      placeholder="Actual Wt (kg)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={transport.volumetric_weight}
                      onChange={(e) => setTransport({ ...transport, volumetric_weight: e.target.value })}
                      placeholder="Volumetric Wt (kg)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={transport.charged_weight}
                      onChange={(e) => setTransport({ ...transport, charged_weight: e.target.value })}
                      placeholder="Charged Wt (kg)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                    <div className="flex gap-2">
                      <select
                        value={transport.pod_status}
                        onChange={(e) => setTransport({ ...transport, pod_status: e.target.value })}
                        className="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5"
                      >
                        <option value="PENDING">POD: Pending</option>
                        <option value="RECEIVED">POD: Received</option>
                        <option value="DISPUTED">POD: Disputed</option>
                      </select>
                      <input
                        type="date"
                        value={transport.pod_date}
                        onChange={(e) => setTransport({ ...transport, pod_date: e.target.value })}
                        className="w-1/2 rounded-lg border border-slate-300 px-2 py-1.5"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Totals & Payment Footer */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="md:col-span-6 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Payment Terms</label>
                      <select
                        value={header.payment_terms}
                        onChange={(e) => setHeader({ ...header, payment_terms: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      >
                        <option value="Credit">Credit</option>
                        <option value="Cash">Cash</option>
                        <option value="Advance Adjusted">Advance Adjusted</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Initial Paid Amount (₹)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0.00"
                        value={header.paid_amount}
                        onChange={(e) => setHeader({ ...header, paid_amount: sanitizeNumericInput(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                    <textarea
                      rows={2}
                      value={header.notes}
                      onChange={(e) => setHeader({ ...header, notes: e.target.value })}
                      placeholder="Delivery instructions or supplier credit remarks..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>

                <div className="md:col-span-6 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Subtotal:</span>
                    <span className="font-semibold">{formatINR(subtotal)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Bill Discount (-):</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="0.00"
                      value={header.discount_amount}
                      onChange={(e) => setHeader({ ...header, discount_amount: sanitizeNumericInput(e.target.value) })}
                      className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-right"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Freight / Forwarding (+):</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0.00"
                        value={header.freight_forwarding_charges}
                        onChange={(e) => setHeader({ ...header, freight_forwarding_charges: sanitizeNumericInput(e.target.value) })}
                        className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-right"
                      />
                      <select
                        title="Freight GST %"
                        value={header.freight_gst_rate}
                        onChange={(e) => setHeader({ ...header, freight_gst_rate: e.target.value })}
                        className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                      >
                        <option value="">0% GST</option>
                        <option value="5">5%</option>
                        <option value="12">12%</option>
                        <option value="18">18%</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">CD Days / Slab Note:</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        placeholder="Days"
                        value={header.cd_days}
                        onChange={(e) => setHeader({ ...header, cd_days: sanitizeNumericInput(e.target.value) })}
                        className="w-16 rounded border border-slate-300 bg-white px-2 py-1 text-right"
                      />
                      <input
                        type="text"
                        placeholder="e.g. 2% within 7d"
                        value={header.cd_slab_note}
                        onChange={(e) => setHeader({ ...header, cd_slab_note: e.target.value })}
                        className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-slate-600 font-semibold">Supplier Bill Photo / PDF:</span>
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {billDocUploading ? 'Uploading...' : billDoc ? billDoc.file_name.slice(0, 18) : 'Attach Bill'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        onChange={handleBillDocUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {billDoc && (
                    <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] text-emerald-800">
                      <span className="inline-flex items-center gap-1 truncate">
                        <FileText className="w-3.5 h-3.5 shrink-0" /> {billDoc.file_name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setBillDoc(null)}
                        className="text-rose-600 hover:underline font-semibold ml-2 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-600">Taxable Amount:</span>
                    <span className="font-semibold">{formatINR(taxableAmt)}</span>
                  </div>
                  {intraState ? (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>CGST:</span>
                        <span>{formatINR(cgstAmt)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>SGST:</span>
                        <span>{formatINR(sgstAmt)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between text-slate-600">
                      <span>IGST:</span>
                      <span>{formatINR(igstAmt)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Round Off:</span>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={header.round_off}
                      onChange={(e) => setHeader({ ...header, round_off: sanitizeNumericInput(e.target.value, { allowNegative: true }) })}
                      className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-right"
                    />
                  </div>
                  <div className="pt-2 border-t border-slate-300 flex justify-between text-sm font-bold text-slate-900">
                    <span>Grand Total:</span>
                    <span>{formatINR(grandTotal)}</span>
                  </div>
                  <div className="flex justify-between text-xs font-bold text-[#0F3D91]">
                    <span>Balance Payable:</span>
                    <span>{formatINR(balanceAmt)}</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || loading}
            className="rounded-lg bg-[#0F3D91] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving Bill...' : editPurchaseId ? 'Update Purchase Bill' : 'Save & Confirm Purchase'}
          </button>
        </div>
      </form>

      <QuickAddModelModal
        isOpen={quickAddRowIdx !== null}
        onClose={() => setQuickAddRowIdx(null)}
        onCreated={async (created) => {
          const [coRes, brRes, modRes, varRes] = await Promise.all([
            apiClient.get('/masters/companies'),
            apiClient.get('/masters/brands'),
            apiClient.get('/masters/models'),
            apiClient.get('/masters/variants'),
          ]);
          setLiveCatalog({
            companies: coRes.data?.companies || [],
            brands: brRes.data?.brands || [],
            models: modRes.data?.models || [],
            variants: varRes.data?.variants || [],
          });
          if (quickAddRowIdx !== null && created?.model) {
            updateItem(quickAddRowIdx, {
              company_id: created.model.company_id || '',
              brand_id: created.model.brand_id || '',
              model_id: created.model.id,
              variant_id: created.variant?.id || '',
              hsn_code: created.model.hsn_code || '87120010',
              gst_rate: Number(created.model.gst_rate ?? 5),
              is_electric: Boolean(created.model.is_electric),
            });
          }
        }}
      />
    </div>
  );
}
