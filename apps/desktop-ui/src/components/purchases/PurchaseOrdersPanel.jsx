import { Component, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bike,
  CheckCircle2,
  ClipboardCopy,
  Lock,
  Mail,
  MessageCircle,
  PackageCheck,
  Pencil,
  Plus,
  Trash2,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import apiClient from '../../api/client';

const UNIT_OPTIONS = ['PC', 'PR', 'ST', 'UNIT'];
const ADD_CUSTOM_VARIANT_VALUE = '__ADD_CUSTOM__';
const ADD_CUSTOM_BRAND_VALUE = '__ADD_CUSTOM_BRAND__';
const COMMON_CYCLE_SIZES = ['12T', '14T', '16T', '20T', '24T', '26T', '27.5T', '29T', '700C'];

function emptyCustomVariantForm() {
  return {
    brand_name: '',
    model_name: '',
    size: '26T',
    color: 'Black',
    cycle_type: 'NORMAL',
    hsn_code: '87120010',
    gst_rate: '5',
    sku_code: '',
  };
}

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
  const isCycle = scope === 'CYCLE';
  return {
    id: null,
    item_scope: isCycle ? 'CYCLE' : 'SPARE_PARTS',
    spare_part_id: '',
    variant_id: '',
    sku: '',
    item_name: '',
    hsn_code: isCycle ? '87120010' : '87149990',
    unit_code: 'PC',
    ordered_qty: '1',
    unit_rate: '',
    gst_rate: isCycle ? '5' : '18',
    selling_price: '',
  };
}

function emptyTransport() {
  return {
    transporter_name: '',
    gr_rr_gcn_no: '',
    gr_rr_date: new Date().toISOString().slice(0, 10),
    booking_id: '',
    origin_city: '',
    destination_city: '',
    vehicle_no: '',
    pvt_marka: '',
    nag_packages: '',
    charged_weight: '',
    dimensions_lbh: '',
    transit_risk: 'Carrier Risk',
    freight_mode: 'TO_PAY',
    freight_amount: '',
    pod_status: 'PENDING',
    pod_date: '',
  };
}

function formatVariantLabel(v) {
  if (!v) return '';
  const brand = String(v.brand_name || '').trim();
  const model = String(v.model_name || '').trim();
  let title = model || brand || 'Cycle';
  if (brand && model) {
    const modelLower = model.toLowerCase();
    const brandLower = brand.toLowerCase();
    if (modelLower === brandLower || modelLower.startsWith(`${brandLower} `)) {
      title = model;
    } else {
      title = `${brand} ${model}`;
    }
  }
  const spec = [v.size, v.color].filter(Boolean).join(' · ');
  const sku = v.sku_code ? ` [${v.sku_code}]` : '';
  return `${title}${spec ? ` — ${spec}` : ''}${sku}`;
}

function SearchableVariantCombobox({
  variants = [],
  value = '',
  onSelect,
  onAddCustom,
  placeholder = 'Search variant, brand, model, SKU...',
  compact = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef(null);

  const selectedVariant = useMemo(
    () => variants.find((v) => v.id === value) || null,
    [variants, value]
  );

  useEffect(() => {
    function handleOutside(e) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
        setQuery('');
      }
    }
    if (open) document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const filtered = useMemo(() => {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return variants;
    return variants.filter((v) => {
      const hay = [
        v.brand_name,
        v.model_name,
        v.size,
        v.color,
        v.sku_code,
        v.is_electric ? 'e-cycle electric' : 'normal',
        formatVariantLabel(v),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [variants, query]);

  const displayText = open
    ? query
    : selectedVariant
      ? `${formatVariantLabel(selectedVariant)}${selectedVariant.is_electric ? ' (E-Cycle)' : ''}`
      : '';

  return (
    <div ref={wrapperRef} className="relative">
      <input
        type="text"
        value={displayText}
        placeholder={selectedVariant ? formatVariantLabel(selectedVariant) : placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery('');
        }}
        onChange={(e) => {
          setOpen(true);
          setQuery(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOpen(false);
            setQuery('');
          }
        }}
        className={`w-full rounded border border-slate-300 bg-white px-2 ${compact ? 'py-1 text-[11px]' : 'py-1 text-xs mb-1'}`}
      />
      {open && (
        <div className="absolute z-40 mt-0.5 w-full max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setOpen(false);
              setQuery('');
              if (onAddCustom) onAddCustom();
            }}
            className="w-full text-left px-2.5 py-1.5 text-[11px] font-semibold text-[#0F3D91] bg-blue-50/70 hover:bg-blue-100 border-b border-slate-200 cursor-pointer"
          >
            + Add Custom Variant...
          </button>
          {value && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setOpen(false);
                setQuery('');
                if (onSelect) onSelect(null);
              }}
              className="w-full text-left px-2.5 py-1 text-[10px] text-slate-500 hover:bg-slate-50 border-b border-slate-100 cursor-pointer"
            >
              Clear selection
            </button>
          )}
          {filtered.length === 0 ? (
            <div className="px-2.5 py-2 text-[11px] text-slate-500">
              No matching variant. Click <strong>+ Add Custom Variant</strong> above.
            </div>
          ) : (
            filtered.map((v) => (
              <button
                key={v.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  setQuery('');
                  if (onSelect) onSelect(v);
                }}
                className={`w-full text-left px-2.5 py-1.5 text-[11px] hover:bg-slate-100 cursor-pointer ${
                  v.id === value ? 'bg-blue-50 font-semibold text-[#0F3D91]' : 'text-slate-800'
                }`}
              >
                {formatVariantLabel(v)}
                {v.is_electric ? ' (E-Cycle)' : ''}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function resizeUnits(existingUnits, targetCount) {
  const count = Math.max(0, Number.isInteger(targetCount) ? targetCount : 0);
  const next = Array.isArray(existingUnits) ? existingUnits.slice(0, count) : [];
  while (next.length < count) {
    next.push({ frame_number: '', battery_no: '', charger_no: '', motor_no: '' });
  }
  return next;
}

export default function PurchaseOrdersPanel({
  suppliers = [],
  spareCatalog = [],
  variants = [],
  activeFirm = null,
  onGrnPosted,
  onVariantCreated,
}) {
  const safeSuppliers = Array.isArray(suppliers) ? suppliers : [];
  const safeCatalog = Array.isArray(spareCatalog) ? spareCatalog : [];
  const [extraVariants, setExtraVariants] = useState([]);
  const safeVariants = useMemo(() => {
    const map = new Map();
    for (const v of Array.isArray(variants) ? variants : []) {
      if (v?.id) map.set(v.id, v);
    }
    for (const v of extraVariants) {
      if (v?.id && !map.has(v.id)) map.set(v.id, v);
    }
    return Array.from(map.values());
  }, [variants, extraVariants]);

  // Quick Add Custom Cycle Variant modal (usable from Create/Edit PO or GRN modal)
  const [customVarTarget, setCustomVarTarget] = useState(null); // { mode: 'po' | 'grn', lineIdx: number } | null
  const [customVarForm, setCustomVarForm] = useState(emptyCustomVariantForm());
  const [customVarHsnEdited, setCustomVarHsnEdited] = useState(false);
  const [customVarSaving, setCustomVarSaving] = useState(false);
  const [customVarError, setCustomVarError] = useState('');
  const [masterBrands, setMasterBrands] = useState([]);
  const [brandSearch, setBrandSearch] = useState('');
  const [addingCustomBrand, setAddingCustomBrand] = useState(false);

  const brandOptions = useMemo(() => {
    const map = new Map();
    for (const b of Array.isArray(masterBrands) ? masterBrands : []) {
      const name = String(b?.name || b || '').trim();
      if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), name);
    }
    for (const v of safeVariants) {
      const name = String(v?.brand_name || '').trim();
      if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), name);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [masterBrands, safeVariants]);

  const filteredBrandOptions = useMemo(() => {
    const q = String(brandSearch || '').trim().toLowerCase();
    if (!q) return brandOptions;
    return brandOptions.filter((name) => name.toLowerCase().includes(q));
  }, [brandOptions, brandSearch]);

  useEffect(() => {
    setExtraVariants([]);
    setMasterBrands([]);
  }, [activeFirm?.id]);

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });

  // Create / Edit PO form
  const [showForm, setShowForm] = useState(false);
  const [editingPoId, setEditingPoId] = useState(null);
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
  const [receiveInvDate, setReceiveInvDate] = useState(new Date().toISOString().slice(0, 10));
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveKey, setReceiveKey] = useState('');
  const [receiveTransport, setReceiveTransport] = useState(emptyTransport());
  const [enableBothForGrn, setEnableBothForGrn] = useState(true);
  const [receiving, setReceiving] = useState(false);

  // Cancel PO modal
  const [cancelPo, setCancelPo] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  async function handleConfirmCancelPo(e) {
    e.preventDefault();
    if (!cancelPo) return;
    setCancelling(true);
    setNotice({ type: '', text: '' });
    try {
      await apiClient.post(`/purchases/orders/${cancelPo.id}/cancel`, { reason: cancelReason });
      setNotice({ type: 'success', text: `PO ${cancelPo.po_no} cancelled.` });
      setCancelPo(null);
      setCancelReason('');
      await loadOrders();
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.error || 'Failed to cancel PO' });
    } finally {
      setCancelling(false);
    }
  }

  async function handleDeleteDraftPo(po) {
    if (!window.confirm(`Permanently delete DRAFT PO ${po.po_no}?`)) return;
    setNotice({ type: '', text: '' });
    try {
      await apiClient.delete(`/purchases/orders/${po.id}`);
      setNotice({ type: 'success', text: `Draft PO ${po.po_no} deleted.` });
      await loadOrders();
    } catch (err) {
      setNotice({ type: 'error', text: err.response?.data?.error || 'Failed to delete draft PO' });
    }
  }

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

  function resetNewPoForm(scope = 'SPARE_PARTS') {
    setEditingPoId(null);
    const firstSup = safeSuppliers[0] || null;
    setPoForm({
      supplier_id: firstSup?.id || '',
      scope,
      status: 'DRAFT',
      gst_mode: 'REGULAR',
      supplier_phone: firstSup?.phone || firstSup?.mobile || '',
      supplier_email: firstSup?.email || '',
      notes: '',
      items: [emptyPoItem(scope)],
    });
    setEnableBothForPo(true);
  }

  function openEditPo(po) {
    setEditingPoId(po.id);
    const poItems = Array.isArray(po.items) && po.items.length > 0 ? po.items : [emptyPoItem(po.scope)];
    setPoForm({
      supplier_id: po.supplier_id || '',
      scope: po.scope || 'SPARE_PARTS',
      status: po.status || 'DRAFT',
      gst_mode: po.gst_mode || 'REGULAR',
      supplier_phone: po.supplier_phone || '',
      supplier_email: po.supplier_email || '',
      notes: po.notes || '',
      items: poItems.map((it) => ({
        id: it.id || null,
        item_scope: it.item_scope || (po.scope === 'CYCLE' ? 'CYCLE' : 'SPARE_PARTS'),
        spare_part_id: it.spare_part_id || '',
        variant_id: it.variant_id || '',
        sku: it.sku || '',
        item_name: it.item_name || '',
        hsn_code: it.hsn_code || (it.item_scope === 'CYCLE' ? '87120010' : '87149990'),
        unit_code: it.unit_code || 'PC',
        ordered_qty: String(it.ordered_qty ?? 1),
        unit_rate: it.unit_rate !== undefined && it.unit_rate !== null ? String(it.unit_rate) : '',
        gst_rate: String(it.gst_rate ?? (it.item_scope === 'CYCLE' ? 5 : 18)),
        selling_price: it.selling_price !== undefined && it.selling_price !== null ? String(it.selling_price) : '',
        received_qty: Number(it.received_qty || 0),
        damaged_qty: Number(it.damaged_qty || 0),
      })),
    });
    setEnableBothForPo(true);
    setShowForm(true);
    setNotice({ type: '', text: '' });
  }

  function handleSupplierChange(supplierId) {
    const sup = safeSuppliers.find((s) => s.id === supplierId);
    setPoForm((prev) => ({
      ...prev,
      supplier_id: supplierId,
      supplier_phone: sup?.phone || sup?.mobile || '',
      supplier_email: sup?.email || '',
    }));
  }

  function handlePoScopeChange(nextScope) {
    setPoForm((prev) => {
      const nextItems = prev.items.map((it) => {
        if (nextScope === 'CYCLE' && !it.spare_part_id && !it.item_name && !it.sku) {
          return { ...it, item_scope: 'CYCLE', hsn_code: '87120010', gst_rate: '5', unit_code: 'PC' };
        }
        if (nextScope === 'SPARE_PARTS' && !it.variant_id && !it.item_name && !it.sku) {
          return { ...it, item_scope: 'SPARE_PARTS', hsn_code: '87149990', gst_rate: '18' };
        }
        return it;
      });
      return { ...prev, scope: nextScope, items: nextItems };
    });
  }

  function updatePoItem(idx, patch) {
    setPoForm((prev) => ({
      ...prev,
      items: prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)),
    }));
  }

  function openCustomVariantModal(mode, lineIdx) {
    setCustomVarForm(emptyCustomVariantForm());
    setCustomVarHsnEdited(false);
    setCustomVarError('');
    setBrandSearch('');
    setAddingCustomBrand(false);
    setCustomVarTarget({ mode, lineIdx });
    apiClient
      .get('/masters/brands')
      .then(({ data }) => {
        if (Array.isArray(data?.brands)) setMasterBrands(data.brands);
      })
      .catch(() => {
        // Keep brands derived from existing variants if endpoint unavailable
      });
  }

  async function handleSaveCustomVariant(e) {
    e.preventDefault();
    e.stopPropagation();
    const modelName = String(customVarForm.model_name || '').trim();
    const size = String(customVarForm.size || '').trim();
    const color = String(customVarForm.color || '').trim();
    if (!modelName || !size || !color) {
      setCustomVarError('Model Name, Size, and Color are required.');
      return;
    }
    const isElectric = customVarForm.cycle_type === 'E_CYCLE';
    const hsnCode = String(customVarForm.hsn_code || '').trim() || (isElectric ? '87116010' : '87120010');
    const gstRate = customVarForm.gst_rate === '' ? 5 : Number(customVarForm.gst_rate);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      setCustomVarError('GST % must be between 0 and 100.');
      return;
    }

    setCustomVarSaving(true);
    setCustomVarError('');
    try {
      const { data } = await apiClient.post('/masters/variants', {
        brand_name: String(customVarForm.brand_name || '').trim() || undefined,
        model_name: modelName,
        category_name: isElectric ? 'E-Cycle' : 'Cycles',
        is_electric: isElectric,
        size,
        color,
        hsn_code: hsnCode,
        gst_rate: gstRate,
        sku_code: String(customVarForm.sku_code || '').trim() || undefined,
      });
      const rawCreated = data?.variant;
      if (!rawCreated?.id) throw new Error('Variant creation did not return an ID');
      const enriched = {
        ...rawCreated,
        brand_name: rawCreated.brand_name || String(customVarForm.brand_name || '').trim() || 'General',
        model_name: rawCreated.model_name || modelName,
        sku_code: rawCreated.sku_code || rawCreated.sku || '',
        size: rawCreated.size || rawCreated.wheel_size || size,
        color: rawCreated.color || color,
        hsn_code: rawCreated.hsn_code || hsnCode,
        gst_rate: rawCreated.gst_rate ?? gstRate,
        is_electric: Boolean(rawCreated.is_electric ?? isElectric),
      };
      setExtraVariants((prev) => [...prev.filter((v) => v.id !== enriched.id), enriched]);
      const savedBrand = String(enriched.brand_name || '').trim();
      if (savedBrand) {
        setMasterBrands((prev) => {
          const exists = prev.some((b) => String(b?.name || b || '').trim().toLowerCase() === savedBrand.toLowerCase());
          return exists ? prev : [...prev, { name: savedBrand }];
        });
      }

      if (customVarTarget?.mode === 'po') {
        updatePoItem(customVarTarget.lineIdx, {
          variant_id: enriched.id,
          sku: enriched.sku_code || '',
          item_name: formatVariantLabel(enriched),
          hsn_code: enriched.hsn_code,
          gst_rate: String(enriched.gst_rate ?? 5),
          selling_price: String(enriched.default_selling_price || enriched.mrp || ''),
        });
      } else if (customVarTarget?.mode === 'grn') {
        updateReceiveLine(customVarTarget.lineIdx, {
          variant_id: enriched.id,
          sku: enriched.sku_code || '',
          hsn_code: enriched.hsn_code,
          gst_rate: String(enriched.gst_rate ?? 5),
          selling_price: String(enriched.default_selling_price || enriched.mrp || ''),
          mrp: String(enriched.mrp || ''),
        });
      }

      if (onVariantCreated) onVariantCreated(enriched);
      setNotice({
        type: 'success',
        text: `Custom variant "${formatVariantLabel(enriched)}" saved to Masters and selected.`,
      });
      setCustomVarTarget(null);
    } catch (err) {
      setCustomVarError(err.response?.data?.error || err.message || 'Failed to create custom variant.');
    } finally {
      setCustomVarSaving(false);
    }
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
          id: it.id || undefined,
          item_scope: it.item_scope,
          spare_part_id: it.item_scope === 'SPARE_PARTS' ? it.spare_part_id || null : null,
          variant_id: it.item_scope === 'CYCLE' ? it.variant_id || null : null,
          sku: String(it.sku || '').trim() || null,
          item_name: String(it.item_name || '').trim(),
          hsn_code: String(it.hsn_code || '').trim() || undefined,
          unit_code: it.unit_code || 'PC',
          ordered_qty: Number(it.ordered_qty),
          unit_rate: Number(it.unit_rate || 0),
          gst_rate: Number(it.gst_rate || 0),
          selling_price: Number(it.selling_price || 0),
        })),
      };
      const { data } = editingPoId
        ? await apiClient.patch(`/purchases/orders/${editingPoId}`, payload)
        : await apiClient.post('/purchases/orders', payload);
      const savedPo = data?.purchase_order;
      setNotice({
        type: 'success',
        text: `PO ${savedPo?.po_no || ''} ${editingPoId ? 'updated' : 'saved'} (${savedPo?.status || 'DRAFT'}) — Total ₹${Number(savedPo?.total_amount || 0).toFixed(2)}. No stock changed until GRN validation.`,
      });
      setShowForm(false);
      resetNewPoForm(poForm.scope);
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
    try {
      const { data } = await apiClient.post(`/purchases/orders/${po.id}/dispatch`, { channel });
      if (channel === 'WHATSAPP') {
        if (data.mode === 'META_CLOUD' || data.mode === 'RELAY') {
          setNotice({
            type: 'success',
            text: `PO ${po.po_no} sent via WhatsApp (${data.mode}) to +${data.to}.`,
          });
        } else if (data.wa_url && /^https?:\/\//i.test(String(data.wa_url))) {
          const opened = window.open(data.wa_url, '_blank', 'noopener,noreferrer');
          setNotice({
            type: 'success',
            text: opened
              ? `PO ${po.po_no} ready on WhatsApp and logged as SENT.`
              : `PO ${po.po_no} is ready to send on WhatsApp (popup blocked — allow popups or use Copy PO Text).`,
          });
        } else {
          setNotice({
            type: 'success',
            text: `PO ${po.po_no} logged as ${data.status || 'READY_TO_SEND'}. No WhatsApp link returned; use Copy PO Text to share manually.`,
          });
        }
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
      setNotice({ type: 'error', text: err.response?.data?.error || `Failed to dispatch PO via ${channel}` });
    }
  }

  async function handleCopyPoText(po) {
    const useGst = String(po.gst_mode || 'REGULAR').toUpperCase() === 'REGULAR';
    const isPartial = String(po.status || '').toUpperCase() === 'PARTIAL';
    const sep = '--------------------';
    const dateStr = po.created_at ? new Date(po.created_at).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const lines = [
      `Purchase Order: ${po.po_no}`,
      `Status: ${po.status || 'DRAFT'} | GST Mode: ${po.gst_mode || 'REGULAR'} | Date: ${dateStr}`,
      sep,
      `From: ${activeFirm?.legal_name || po.firm_legal_name || 'CyclePro Showroom'}`,
      ...(activeFirm?.gstin ? [`GSTIN: ${activeFirm.gstin}`] : []),
      '',
      `Supplier: ${po.supplier_name || 'Supplier'}`,
      ...(po.supplier_phone ? [`Supplier Phone: ${po.supplier_phone}`] : []),
      ...(po.supplier_email ? [`Supplier Email: ${po.supplier_email}`] : []),
      sep,
      'Items:',
      ...(Array.isArray(po.items) ? po.items : []).flatMap((it, i) => {
        const ordered = Number(it.ordered_qty || 0);
        const received = Number(it.received_qty || 0);
        const damaged = Number(it.damaged_qty || 0);
        const pending = Math.max(0, ordered - received - damaged);
        const rate = Number(it.unit_rate || 0);
        const gst = useGst ? Number(it.gst_rate || 0) : 0;
        const unitLabel = it.unit_code === 'PR' ? `PR (${ordered * 2} PC)` : it.unit_code || 'PC';
        const lineSub = ordered * rate;
        const lineTotal = lineSub + (lineSub * gst) / 100;
        const row = [
          `${i + 1}. ${it.item_name}${it.sku ? ` [${it.sku}]` : ''} (${it.item_scope || 'ITEM'}) - ${ordered} ${unitLabel} @ Rs.${rate.toFixed(2)} (GST ${gst}%) = Rs.${lineTotal.toFixed(2)}`,
        ];
        if (isPartial || (received > 0 && pending > 0) || (damaged > 0 && pending > 0)) {
          row.push(`   Received: ${received} | Damaged: ${damaged} | Pending: ${pending}`);
        }
        return row;
      }),
      sep,
      `Subtotal: Rs.${Number(po.subtotal || 0).toFixed(2)}`,
      `GST Total: Rs.${Number(po.gst_total || 0).toFixed(2)}`,
      `Total Amount: Rs.${Number(po.total_amount || 0).toFixed(2)}`,
      ...(po.notes ? [`Notes: ${po.notes}`] : []),
      '',
      'Please confirm availability & dispatch.',
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n').replace(/\*/g, ''));
      setNotice({ type: 'success', text: `Copied PO ${po.po_no} text to clipboard.` });
    } catch {
      setNotice({ type: 'error', text: 'Could not copy to clipboard.' });
    }
  }

  function openReceiveModal(po) {
    const items = Array.isArray(po?.items) ? po.items : [];
    const invSuffix = po?.status === 'PARTIAL' ? `GRN-${String(Date.now()).slice(-4)}` : 'GRN';
    setReceivePo(po);
    setReceiveInvNo(`${po?.po_no || 'PO'}-${invSuffix}`);
    setReceiveInvDate(new Date().toISOString().slice(0, 10));
    setReceiveNotes('');
    setReceiveKey(makeIdempKey('po-grn'));
    setReceiveTransport(emptyTransport());
    setEnableBothForGrn(true);
    setReceiveLines(
      items.map((it) => {
        const ordered = Number(it.ordered_qty || 0);
        const already = Number(it.received_qty || 0) + Number(it.damaged_qty || 0);
        const remaining = Math.max(0, ordered - already);
        const matchedVariant = it.variant_id ? safeVariants.find((v) => v.id === it.variant_id) : null;
        const defaultSell =
          Number(it.selling_price || 0) > 0
            ? String(it.selling_price)
            : matchedVariant
              ? String(matchedVariant.default_selling_price || matchedVariant.mrp || '')
              : '';
        return {
          po_item_id: it.id,
          item_name: it.item_name || 'Item',
          item_scope: it.item_scope || (po.scope === 'CYCLE' ? 'CYCLE' : 'SPARE_PARTS'),
          spare_part_id: it.spare_part_id || '',
          variant_id: it.variant_id || '',
          sku: it.sku || matchedVariant?.sku_code || '',
          hsn_code: it.hsn_code || matchedVariant?.hsn_code || (it.item_scope === 'CYCLE' ? '87120010' : '87149990'),
          unit_code: it.unit_code || 'PC',
          ordered_qty: ordered,
          already_received: Number(it.received_qty || 0),
          already_damaged: Number(it.damaged_qty || 0),
          received_qty: String(remaining),
          damaged_qty: '0',
          unit_rate: it.unit_rate !== undefined && it.unit_rate !== null && Number(it.unit_rate) > 0 ? String(it.unit_rate) : '',
          gst_rate: String(it.gst_rate ?? (it.item_scope === 'CYCLE' ? 5 : 18)),
          selling_price: defaultSell,
          selling_price_cleared: false,
          mrp: matchedVariant?.mrp && Number(matchedVariant.mrp) > 0 ? String(matchedVariant.mrp) : '',
          transport_cost_per_unit: '',
          fitting_cost_per_unit: '',
          accessories_cost_per_unit: '',
          units: it.item_scope === 'CYCLE' || po.scope === 'CYCLE' ? resizeUnits([], remaining) : [],
        };
      })
    );
  }

  function updateReceiveLine(idx, patch) {
    setReceiveLines((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (next.item_scope === 'CYCLE' && patch.received_qty !== undefined) {
          const qty = Number(patch.received_qty);
          if (Number.isInteger(qty) && qty >= 0 && qty <= 200) {
            next.units = resizeUnits(row.units, qty);
          }
        }
        return next;
      })
    );
  }

  function updateReceiveUnit(lineIdx, unitIdx, field, value) {
    setReceiveLines((prev) =>
      prev.map((row, i) => {
        if (i !== lineIdx) return row;
        const units = (Array.isArray(row.units) ? row.units : []).map((u, ui) =>
          ui === unitIdx ? { ...u, [field]: value } : u
        );
        return { ...row, units };
      })
    );
  }

  const grnSupplierScope = String(receivePo?.supplier_supply_scope || 'CYCLE').toUpperCase();
  const grnNeedsSpareScope = receiveLines.some(
    (l) => l.item_scope === 'SPARE_PARTS' && Number(l.received_qty || 0) > 0
  );
  const grnHasCycleReceipt = receiveLines.some(
    (l) => l.item_scope === 'CYCLE' && Number(l.received_qty || 0) > 0
  );
  const grnSupplierNeedsUpgrade = Boolean(
    receivePo && grnNeedsSpareScope && !['SPARE_PARTS', 'BOTH'].includes(grnSupplierScope)
  );

  const { frameCounts, batteryCounts, motorCounts } = useMemo(() => {
    const fCounts = new Map();
    const bCounts = new Map();
    const mCounts = new Map();
    for (const l of receiveLines) {
      if (l.item_scope !== 'CYCLE') continue;
      for (const u of Array.isArray(l.units) ? l.units : []) {
        const fn = String(u?.frame_number || '').trim().toUpperCase();
        const bn = String(u?.battery_no || '').trim().toUpperCase();
        const mn = String(u?.motor_no || '').trim().toUpperCase();
        if (fn) fCounts.set(fn, (fCounts.get(fn) || 0) + 1);
        if (bn) bCounts.set(bn, (bCounts.get(bn) || 0) + 1);
        if (mn) mCounts.set(mn, (mCounts.get(mn) || 0) + 1);
      }
    }
    return { frameCounts: fCounts, batteryCounts: bCounts, motorCounts: mCounts };
  }, [receiveLines]);

  const lineValidationErrors = useMemo(() => {
    return receiveLines.map((l) => {
      const errs = [];
      const rec = Number(l.received_qty);
      const dmg = Number(l.damaged_qty);
      const rate = Number(l.unit_rate);
      const gst = Number(l.gst_rate);
      const sell = Number(l.selling_price || 0);
      if (!Number.isInteger(rec) || rec < 0) errs.push('Received qty must be integer >= 0');
      if (!Number.isInteger(dmg) || dmg < 0) errs.push('Damaged qty must be integer >= 0');
      if (!Number.isFinite(rate) || rate < 0) errs.push('Rate must be >= 0');
      if (!Number.isFinite(gst) || gst < 0 || gst > 100) errs.push('GST % must be 0-100');
      if (!Number.isFinite(sell) || sell < 0) errs.push('Selling price must be >= 0');
      if (l.item_scope === 'SPARE_PARTS' && rec > 0 && !l.spare_part_id && !String(l.sku || '').trim()) {
        errs.push('Select a Spare Part or enter SKU');
      }
      if (l.item_scope === 'CYCLE' && rec > 0) {
        if (!l.variant_id) errs.push('Select a Cycle Variant');
        const matchedV = safeVariants.find((v) => v.id === l.variant_id);
        const isElectric = Boolean(matchedV?.is_electric);
        const units = Array.isArray(l.units) ? l.units : [];
        if (units.length !== rec) {
          if (isElectric) errs.push(`Enter ${rec} Frame / Chassis No.`);
        } else {
          if (isElectric) {
            const missing = units.filter((u) => !String(u?.frame_number || '').trim()).length;
            if (missing > 0) errs.push(`${missing} Frame / Chassis No. missing (E-Cycle)`);
          }
          const dupes = units.filter((u) => {
            const fn = String(u?.frame_number || '').trim().toUpperCase();
            return fn && (frameCounts.get(fn) || 0) > 1;
          });
          if (dupes.length > 0) errs.push('Duplicate Frame / Chassis No. in GRN');
          if (isElectric) {
            const missingBat = units.filter((u) => !String(u?.battery_no || '').trim()).length;
            const missingMot = units.filter((u) => !String(u?.motor_no || '').trim()).length;
            if (missingBat > 0) errs.push(`${missingBat} Battery No. missing (E-Cycle)`);
            if (missingMot > 0) errs.push(`${missingMot} Motor No. missing (E-Cycle)`);
          }
          const dupBats = units.filter((u) => {
            const bn = String(u?.battery_no || '').trim().toUpperCase();
            return bn && (batteryCounts.get(bn) || 0) > 1;
          });
          if (dupBats.length > 0) errs.push('Duplicate Battery No. in GRN');
          const dupMots = units.filter((u) => {
            const mn = String(u?.motor_no || '').trim().toUpperCase();
            return mn && (motorCounts.get(mn) || 0) > 1;
          });
          if (dupMots.length > 0) errs.push('Duplicate Motor No. in GRN');
        }
      }
      return errs;
    });
  }, [receiveLines, frameCounts, batteryCounts, motorCounts, safeVariants]);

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
      const payload = {
        idempotency_key: receiveKey,
        invoice_number: receiveInvNo,
        invoice_date: receiveInvDate,
        notes: receiveNotes,
        enable_supplier_both: grnSupplierNeedsUpgrade ? enableBothForGrn : false,
        items: receiveLines.map((l) => {
          const base = {
            po_item_id: l.po_item_id,
            spare_part_id: l.spare_part_id || null,
            variant_id: l.variant_id || null,
            sku: String(l.sku || '').trim() || null,
            hsn_code: l.hsn_code || null,
            unit_code: l.unit_code,
            received_qty: Number(l.received_qty || 0),
            damaged_qty: Number(l.damaged_qty || 0),
            unit_rate: Number(l.unit_rate || 0),
            gst_rate: Number(l.gst_rate || 0),
            selling_price: Number(l.selling_price || 0),
          };
          if (l.item_scope === 'CYCLE' && Number(l.received_qty || 0) > 0) {
            base.mrp = l.mrp !== '' ? Number(l.mrp) : undefined;
            base.transport_cost_per_unit = Number(l.transport_cost_per_unit || 0);
            base.fitting_cost_per_unit = Number(l.fitting_cost_per_unit || 0);
            base.accessories_cost_per_unit = Number(l.accessories_cost_per_unit || 0);
            base.units = (Array.isArray(l.units) ? l.units : []).map((u) => ({
              frame_number: String(u.frame_number || '').trim().toUpperCase(),
              battery_no: String(u.battery_no || '').trim() || undefined,
              charger_no: String(u.charger_no || '').trim() || undefined,
              motor_no: String(u.motor_no || '').trim() || undefined,
            }));
          }
          return base;
        }),
      };
      if (grnHasCycleReceipt) {
        payload.transport = receiveTransport;
      }
      const { data } = await apiClient.post(`/purchases/orders/${receivePo.id}/receive`, payload);
      const cycleCount = Array.isArray(data.cycle_units) ? data.cycle_units.length : 0;
      setNotice({
        type: 'success',
        text: data.idempotent_replay
          ? `GRN already processed for PO ${receivePo.po_no} (idempotent replay, no duplicate stock added).`
          : `GRN posted for PO ${receivePo.po_no} — status ${data.po?.status}${cycleCount > 0 ? `, ${cycleCount} cycle(s) added as AVAILABLE in Stock & Frame No.` : ''}.`,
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
            if (showForm) {
              setShowForm(false);
              setEditingPoId(null);
            } else {
              resetNewPoForm('SPARE_PARTS');
              setShowForm(true);
            }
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
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 className="text-xs font-bold text-slate-900">
              {editingPoId ? 'Edit Purchase Order' : 'Create Purchase Order'}
            </h3>
            {editingPoId && (
              <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                Editing existing PO — totals recalculate on save
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-7 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier *</label>
              <select
                required
                disabled={Boolean(editingPoId)}
                value={poForm.supplier_id}
                onChange={(e) => handleSupplierChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-100"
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
                onChange={(e) => handlePoScopeChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="SPARE_PARTS">Spare Part</option>
                <option value="CYCLE">Cycle</option>
                <option value="BOTH">Both</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">GST Mode</label>
              <select
                value={poForm.gst_mode}
                onChange={(e) => setPoForm({ ...poForm, gst_mode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="REGULAR">REGULAR</option>
                <option value="COMPOSITION">COMPOSITION</option>
                <option value="NON_GST">NON_GST</option>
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
                {editingPoId && poForm.status === 'PARTIAL' && <option value="PARTIAL">PARTIAL</option>}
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
            {poForm.items.map((it, idx) => {
              const lineSub = Number(it.ordered_qty || 0) * Number(it.unit_rate || 0);
              const lineGst = poForm.gst_mode === 'REGULAR' ? (lineSub * Number(it.gst_rate || 0)) / 100 : 0;
              return (
                <div key={it.id || idx} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-end border border-slate-200 rounded-lg p-2.5 bg-slate-50/50">
                  <div className="col-span-2 md:col-span-2">
                    <label className="block text-[10px] font-semibold text-slate-500">Item Type</label>
                    <select
                      value={it.item_scope}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        updatePoItem(idx, {
                          item_scope: nextType,
                          variant_id: nextType === 'CYCLE' ? it.variant_id : '',
                          spare_part_id: nextType === 'SPARE_PARTS' ? it.spare_part_id : '',
                          hsn_code: nextType === 'CYCLE' ? '87120010' : '87149990',
                          gst_rate: nextType === 'CYCLE' ? '5' : '18',
                          unit_code: nextType === 'CYCLE' ? 'PC' : it.unit_code || 'PC',
                        });
                      }}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      <option value="SPARE_PARTS">Spare Part</option>
                      <option value="CYCLE">Cycle</option>
                    </select>
                  </div>

                  {it.item_scope === 'CYCLE' ? (
                    <div className="col-span-2 md:col-span-4">
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <label className="block text-[10px] font-semibold text-slate-500">Cycle Variant / Model *</label>
                        <button
                          type="button"
                          onClick={() => openCustomVariantModal('po', idx)}
                          className="text-[10px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                        >
                          + Add Custom Variant
                        </button>
                      </div>
                      <SearchableVariantCombobox
                        variants={safeVariants}
                        value={it.variant_id || ''}
                        onAddCustom={() => openCustomVariantModal('po', idx)}
                        onSelect={(v) => {
                          if (v) {
                            updatePoItem(idx, {
                              variant_id: v.id,
                              sku: v.sku_code || '',
                              item_name: formatVariantLabel(v),
                              hsn_code: v.hsn_code || (v.is_electric ? '87116010' : '87120010'),
                              gst_rate: String(v.gst_rate ?? 5),
                              selling_price: String(v.default_selling_price || v.mrp || ''),
                            });
                          } else {
                            updatePoItem(idx, { variant_id: '' });
                          }
                        }}
                      />
                      <input
                        required
                        value={it.item_name}
                        onChange={(e) => updatePoItem(idx, { item_name: e.target.value })}
                        placeholder="Cycle Model / Variant name"
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                    </div>
                  ) : (
                    <>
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
                      <div className="col-span-2 md:col-span-2">
                        <label className="block text-[10px] font-semibold text-slate-500">Item Name *</label>
                        <input
                          required
                          value={it.item_name}
                          onChange={(e) => updatePoItem(idx, { item_name: e.target.value })}
                          placeholder="Part name"
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </div>
                    </>
                  )}

                  <div className="md:col-span-1">
                    <label className="block text-[10px] font-semibold text-slate-500">Unit</label>
                    <select
                      value={it.unit_code}
                      onChange={(e) => updatePoItem(idx, { unit_code: e.target.value })}
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
                    >
                      {(it.item_scope === 'CYCLE' ? ['PC'] : UNIT_OPTIONS).map((u) => (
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
                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-semibold text-slate-500">Rate ₹ (Purchase)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={it.unit_rate}
                      onChange={(e) => updatePoItem(idx, { unit_rate: e.target.value })}
                      placeholder="0.00"
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="md:col-span-1">
                    <label className="block text-[10px] font-semibold text-slate-500">GST %</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={it.gst_rate}
                      onChange={(e) => updatePoItem(idx, { gst_rate: e.target.value })}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="md:col-span-1 flex items-center justify-between gap-1">
                    <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap">
                      ₹{(lineSub + lineGst).toFixed(0)}
                    </span>
                    {poForm.items.length > 1 && !(Number(it.received_qty || 0) > 0 || Number(it.damaged_qty || 0) > 0) && (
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
              );
            })}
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
                {saving ? 'Saving...' : editingPoId ? 'Update PO' : `Save PO (${poForm.status})`}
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
              const poItems = Array.isArray(po.items) ? po.items : [];
              return (
                <tr key={po.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                    <div>{po.po_no}</div>
                    <div className="text-[10px] font-sans font-semibold text-slate-500">{po.scope || 'BOTH'}</div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-slate-800">{po.supplier_name}</div>
                    <div className="text-[10px] text-slate-500">{po.supplier_phone || '-'} · {po.supplier_email || '-'} · {po.supplier_supply_scope || 'CYCLE'}</div>
                  </td>
                  <td className="px-3 py-2 text-slate-700">{poItems.length} line(s)</td>
                  <td className="px-3 py-2 font-semibold text-slate-900">₹{Number(po.total_amount || 0).toFixed(2)}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      po.status === 'RECEIVED' ? 'bg-emerald-100 text-emerald-700' :
                      po.status === 'PARTIAL' ? 'bg-amber-100 text-amber-800' :
                      po.status === 'SENT' ? 'bg-blue-100 text-[#0F3D91]' :
                      po.status === 'CANCELLED' ? 'bg-rose-100 text-rose-700' :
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
                      {['DRAFT', 'SENT', 'PARTIAL'].includes(po.status) && (
                        <button
                          type="button"
                          onClick={() => openEditPo(po)}
                          title="Edit PO rates & items"
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      )}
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
                      {['DRAFT', 'SENT'].includes(po.status) && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelPo(po);
                            setCancelReason('');
                          }}
                          title="Cancel PO"
                          className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <Ban className="w-3 h-3" /> Cancel PO
                        </button>
                      )}
                      {po.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={() => handleDeleteDraftPo(po)}
                          title="Delete Draft PO"
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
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
            <form onSubmit={handleConfirmGrn} className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Receive / Validate PO {receivePo.po_no} → GRN Stock-In</h3>
                  <p className="text-[11px] text-slate-500">
                    For <strong>CYCLE</strong> lines, enter Variant + Frame / Chassis No. per unit to create <strong>AVAILABLE</strong> stock in Stock &amp; Frame No. For <strong>SPARE_PARTS</strong>, 1 PR = 2 PC.
                  </p>
                </div>
                <button type="button" onClick={() => setReceivePo(null)} className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 overflow-y-auto space-y-3 flex-1">
                {/* Locked supplier banner */}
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

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Supplier Invoice No.</label>
                    <input value={receiveInvNo} onChange={(e) => setReceiveInvNo(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Invoice / Receipt Date</label>
                    <input type="date" value={receiveInvDate} onChange={(e) => setReceiveInvDate(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs" />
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
                        <th className="px-2 py-2 text-left">Item / Variant / Spare Picker</th>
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
                        const matchedVariant = safeVariants.find((v) => v.id === l.variant_id) || null;
                        const isElectric = Boolean(matchedVariant?.is_electric);
                        const rateNum = Number(l.unit_rate || 0);
                        const gstPerUnit = receivePo.gst_mode === 'REGULAR' ? (rateNum * Number(l.gst_rate || 0)) / 100 : 0;
                        const landingPerUnit =
                          rateNum +
                          gstPerUnit +
                          Number(l.transport_cost_per_unit || 0) +
                          Number(l.fitting_cost_per_unit || 0) +
                          Number(l.accessories_cost_per_unit || 0);

                        return (
                          <tr key={l.po_item_id || idx} className={errs.length > 0 ? 'bg-red-50/40' : ''}>
                            <td className="px-2 py-2 min-w-[290px] align-top">
                              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                                {l.item_scope === 'CYCLE' && <Bike className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />}
                                <span>{l.item_name}</span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600">{l.item_scope}</span>
                                {l.item_scope === 'CYCLE' && isElectric && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                    <Zap className="w-2.5 h-2.5" /> E-Cycle
                                  </span>
                                )}
                              </div>

                              {l.item_scope === 'CYCLE' && (
                                <div className="mt-1.5 space-y-2 rounded-lg border border-blue-100 bg-blue-50/40 p-2">
                                  <div>
                                    <div className="flex items-center justify-between gap-2 mb-0.5">
                                      <label className="block text-[10px] font-semibold text-slate-600">Cycle Variant / Model *</label>
                                      <button
                                        type="button"
                                        onClick={() => openCustomVariantModal('grn', idx)}
                                        className="text-[10px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                                      >
                                        + Add Custom Variant
                                      </button>
                                    </div>
                                    <SearchableVariantCombobox
                                      compact
                                      variants={safeVariants}
                                      value={l.variant_id || ''}
                                      onAddCustom={() => openCustomVariantModal('grn', idx)}
                                      onSelect={(v) => {
                                        updateReceiveLine(
                                          idx,
                                          v
                                            ? {
                                                variant_id: v.id,
                                                sku: v.sku_code || l.sku,
                                                hsn_code: v.hsn_code || (v.is_electric ? '87116010' : '87120010'),
                                                selling_price:
                                                  l.selling_price_cleared || l.selling_price !== ''
                                                    ? l.selling_price
                                                    : String(v.default_selling_price || v.mrp || ''),
                                                mrp: l.mrp !== '' ? l.mrp : v.mrp && Number(v.mrp) > 0 ? String(v.mrp) : '',
                                              }
                                            : { variant_id: '' }
                                        );
                                      }}
                                    />
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                                    <div>
                                      <label className="block text-[9px] font-semibold text-slate-500">Selling ₹</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={l.selling_price}
                                        onChange={(e) =>
                                          updateReceiveLine(idx, {
                                            selling_price: e.target.value,
                                            selling_price_cleared: e.target.value === '',
                                          })
                                        }
                                        placeholder="0"
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[9px] font-semibold text-slate-500">MRP ₹</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={l.mrp}
                                        onChange={(e) => updateReceiveLine(idx, { mrp: e.target.value })}
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[9px] font-semibold text-slate-500">Trans./u ₹</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={l.transport_cost_per_unit}
                                        onChange={(e) => updateReceiveLine(idx, { transport_cost_per_unit: e.target.value })}
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[9px] font-semibold text-slate-500">Fitting/u ₹</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={l.fitting_cost_per_unit}
                                        onChange={(e) => updateReceiveLine(idx, { fitting_cost_per_unit: e.target.value })}
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[9px] font-semibold text-slate-500">Acc./u ₹</label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        value={l.accessories_cost_per_unit}
                                        onChange={(e) => updateReceiveLine(idx, { accessories_cost_per_unit: e.target.value })}
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                      />
                                    </div>
                                  </div>
                                  <div className="text-[10px] font-semibold text-[#0F3D91]">
                                    Landing Cost / Unit: ₹{landingPerUnit.toFixed(2)} (Rate ₹{rateNum.toFixed(2)} + GST ₹{gstPerUnit.toFixed(2)} + Add-ons)
                                  </div>

                                  {Number(l.received_qty || 0) > 0 && (
                                    <div className="space-y-1.5 pt-1 border-t border-blue-100">
                                      <div className="text-[10px] font-semibold text-slate-700">
                                        {isElectric
                                          ? `E-Cycle Units — Unique Frame, Battery & Motor No. required (${(l.units || []).length})`
                                          : `Cycle Units — Frame / Chassis No. optional (auto-generated if blank) (${(l.units || []).length})`}
                                      </div>
                                      {(Array.isArray(l.units) ? l.units : []).map((u, uIdx) => {
                                        const upperFn = String(u.frame_number || '').trim().toUpperCase();
                                        const upperBn = String(u.battery_no || '').trim().toUpperCase();
                                        const upperMn = String(u.motor_no || '').trim().toUpperCase();
                                        const isDup = upperFn && (frameCounts.get(upperFn) || 0) > 1;
                                        const isBatDup = upperBn && (batteryCounts.get(upperBn) || 0) > 1;
                                        const isMotDup = upperMn && (motorCounts.get(upperMn) || 0) > 1;
                                        return (
                                          <div key={uIdx} className="grid grid-cols-1 sm:grid-cols-4 gap-1.5 items-center">
                                            <input
                                              required={isElectric}
                                              value={u.frame_number}
                                              onChange={(e) => updateReceiveUnit(idx, uIdx, 'frame_number', e.target.value.toUpperCase())}
                                              placeholder={isElectric ? `Frame / Chassis #${uIdx + 1} *` : `Frame / Chassis #${uIdx + 1} (opt)`}
                                              className={`rounded border px-1.5 py-1 text-[11px] font-mono bg-white ${isDup ? 'border-red-500 ring-1 ring-red-300' : 'border-slate-300'}`}
                                            />
                                            <input
                                              required={isElectric}
                                              value={u.battery_no}
                                              onChange={(e) => updateReceiveUnit(idx, uIdx, 'battery_no', e.target.value.toUpperCase())}
                                              placeholder={isElectric ? 'Battery No. *' : 'Battery No. (opt)'}
                                              className={`rounded border px-1.5 py-1 text-[11px] font-mono bg-white ${isBatDup || (isElectric && !upperBn) ? 'border-red-400' : 'border-slate-300'}`}
                                            />
                                            <input
                                              required={isElectric}
                                              value={u.motor_no}
                                              onChange={(e) => updateReceiveUnit(idx, uIdx, 'motor_no', e.target.value.toUpperCase())}
                                              placeholder={isElectric ? 'Motor No. *' : 'Motor No. (opt)'}
                                              className={`rounded border px-1.5 py-1 text-[11px] font-mono bg-white ${isMotDup || (isElectric && !upperMn) ? 'border-red-400' : 'border-slate-300'}`}
                                            />
                                            <input
                                              value={u.charger_no}
                                              onChange={(e) => updateReceiveUnit(idx, uIdx, 'charger_no', e.target.value.toUpperCase())}
                                              placeholder="Charger No. (opt)"
                                              className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-mono"
                                            />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}

                              {l.item_scope === 'SPARE_PARTS' && (
                                <div className="mt-1 space-y-1">
                                  <select
                                    value={l.spare_part_id || ''}
                                    onChange={(e) => {
                                      const part = safeCatalog.find((p) => p.id === e.target.value);
                                      updateReceiveLine(
                                        idx,
                                        part
                                          ? { spare_part_id: part.id, sku: part.sku || l.sku, unit_code: part.unit_code || l.unit_code }
                                          : { spare_part_id: '' }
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
                                        updateReceiveLine(idx, { sku: val, spare_part_id: match ? match.id : '' });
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
                            <td className="px-2 py-2 text-center font-semibold align-top">
                              {l.unit_code}
                              {l.unit_code === 'PR' && <div className="text-[9px] text-amber-700">={Number(l.received_qty || 0) * 2} PC</div>}
                            </td>
                            <td className="px-2 py-2 text-center align-top">{l.ordered_qty}</td>
                            <td className="px-2 py-2 text-center align-top">
                              <input
                                type="number"
                                min="0"
                                value={l.received_qty}
                                onChange={(e) => updateReceiveLine(idx, { received_qty: e.target.value })}
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                            <td className="px-2 py-2 text-center align-top">
                              <input
                                type="number"
                                min="0"
                                value={l.damaged_qty}
                                onChange={(e) => updateReceiveLine(idx, { damaged_qty: e.target.value })}
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                            <td className={`px-2 py-2 text-center font-bold align-top ${shortQty > 0 ? 'text-amber-700' : shortQty < 0 ? 'text-blue-700' : 'text-emerald-700'}`}>
                              {shortQty > 0 ? `${shortQty} short` : shortQty < 0 ? `+${Math.abs(shortQty)} excess` : 'Exact'}
                            </td>
                            <td className="px-2 py-2 text-center align-top">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={l.unit_rate}
                                onChange={(e) => updateReceiveLine(idx, { unit_rate: e.target.value })}
                                className="w-20 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                            <td className="px-2 py-2 text-center align-top">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="0.01"
                                value={l.gst_rate}
                                onChange={(e) => updateReceiveLine(idx, { gst_rate: e.target.value })}
                                className="w-14 rounded border border-slate-300 px-1.5 py-1 text-xs text-center"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {grnHasCycleReceipt && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <Truck className="w-3.5 h-3.5 text-[#0F3D91]" />
                      Transport / LR / POD Details (Logged in Transport &amp; POD)
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-2">
                      <input
                        value={receiveTransport.transporter_name}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, transporter_name: e.target.value }))}
                        placeholder="Transporter Name"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        value={receiveTransport.gr_rr_gcn_no}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, gr_rr_gcn_no: e.target.value }))}
                        placeholder="LR / GR / GCN No."
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        type="date"
                        value={receiveTransport.gr_rr_date}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, gr_rr_date: e.target.value }))}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        value={receiveTransport.vehicle_no}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, vehicle_no: e.target.value.toUpperCase() }))}
                        placeholder="Vehicle No."
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        value={receiveTransport.booking_id}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, booking_id: e.target.value }))}
                        placeholder="Booking / Order ID"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        value={receiveTransport.origin_city}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, origin_city: e.target.value }))}
                        placeholder="Origin City"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        value={receiveTransport.destination_city}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, destination_city: e.target.value }))}
                        placeholder="Destination City"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        value={receiveTransport.pvt_marka}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, pvt_marka: e.target.value }))}
                        placeholder="Pvt Marka"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        type="number"
                        min="0"
                        value={receiveTransport.nag_packages}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, nag_packages: e.target.value }))}
                        placeholder="Packages (Nag)"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={receiveTransport.freight_amount}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, freight_amount: e.target.value }))}
                        placeholder="Freight ₹"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <select
                        value={receiveTransport.freight_mode}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, freight_mode: e.target.value }))}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="TO_PAY">Freight: To Pay</option>
                        <option value="PAID">Freight: Paid</option>
                        <option value="BILLED">Freight: Billed</option>
                      </select>
                      <select
                        value={receiveTransport.pod_status}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, pod_status: e.target.value }))}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="PENDING">POD: Pending</option>
                        <option value="RECEIVED">POD: Received</option>
                        <option value="DISPUTED">POD: Disputed</option>
                      </select>
                      {receiveTransport.pod_status === 'RECEIVED' && (
                        <input
                          type="date"
                          value={receiveTransport.pod_date}
                          onChange={(e) => setReceiveTransport((t) => ({ ...t, pod_date: e.target.value }))}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      )}
                      <input
                        value={receiveTransport.charged_weight}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, charged_weight: e.target.value }))}
                        placeholder="Charged Weight (kg)"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        value={receiveTransport.dimensions_lbh}
                        onChange={(e) => setReceiveTransport((t) => ({ ...t, dimensions_lbh: e.target.value }))}
                        placeholder="Dimensions (L×B×H)"
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
                <span className="text-[11px] text-slate-600">
                  {hasGrnErrors ? 'Fix highlighted line/frame/scope items before confirming.' : 'All lines validated — ready to post stock-in.'}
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

      {cancelPo && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !cancelling) setCancelPo(null);
          }}
        >
          <form
            onSubmit={handleConfirmCancelPo}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900">Cancel PO {cancelPo.po_no}</h3>
              </div>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelPo(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-600">
                Cancelling marks <strong>{cancelPo.po_no}</strong> as <strong>CANCELLED</strong> with no stock impact. Received POs cannot be cancelled.
              </p>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Reason (optional)</label>
                <textarea
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Supplier out of stock / revised quotation"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-end gap-2 bg-slate-50">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => setCancelPo(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Keep PO
              </button>
              <button
                type="submit"
                disabled={cancelling}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                {cancelling ? 'Cancelling...' : 'Confirm Cancel PO'}
              </button>
            </div>
          </form>
        </div>
      )}

      {customVarTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !customVarSaving) setCustomVarTarget(null);
          }}
        >
          <form
            onSubmit={handleSaveCustomVariant}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !customVarSaving) setCustomVarTarget(null);
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Bike className="w-4 h-4 text-[#0F3D91]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Add Custom Cycle Variant</h3>
                  <p className="text-[10px] text-slate-500">
                    Saves directly to Masters and auto-selects on this {customVarTarget.mode === 'grn' ? 'GRN' : 'PO'} line.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={customVarSaving}
                onClick={() => setCustomVarTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {customVarError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
                  {customVarError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-semibold text-slate-600">Brand</label>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingCustomBrand((v) => {
                          const next = !v;
                          if (next) setCustomVarForm((f) => ({ ...f, brand_name: '' }));
                          return next;
                        });
                      }}
                      className="text-[10px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                    >
                      {addingCustomBrand ? 'Pick Existing Brand' : '+ Add Custom Brand'}
                    </button>
                  </div>
                  {!addingCustomBrand ? (
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={brandSearch}
                        onChange={(e) => setBrandSearch(e.target.value)}
                        placeholder="Search brands..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px]"
                      />
                      <select
                        value={
                          brandOptions.some((b) => b.toLowerCase() === String(customVarForm.brand_name || '').trim().toLowerCase())
                            ? customVarForm.brand_name
                            : ''
                        }
                        onChange={(e) => {
                          if (e.target.value === ADD_CUSTOM_BRAND_VALUE) {
                            setAddingCustomBrand(true);
                            setCustomVarForm((f) => ({ ...f, brand_name: brandSearch.trim() }));
                            return;
                          }
                          setCustomVarForm((f) => ({ ...f, brand_name: e.target.value }));
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">-- Select Brand (optional) --</option>
                        <option value={ADD_CUSTOM_BRAND_VALUE}>+ Add Custom Brand...</option>
                        {filteredBrandOptions.map((bName) => (
                          <option key={bName} value={bName}>
                            {bName}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <input
                      autoFocus
                      value={customVarForm.brand_name}
                      onChange={(e) => setCustomVarForm((f) => ({ ...f, brand_name: e.target.value }))}
                      placeholder="Enter custom brand (e.g. Hero, Firefox)"
                      className="w-full rounded-lg border border-[#0F3D91] px-2.5 py-1.5 text-xs"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Model Name *</label>
                  <input
                    required
                    autoFocus
                    value={customVarForm.model_name}
                    onChange={(e) => setCustomVarForm((f) => ({ ...f, model_name: e.target.value }))}
                    placeholder="e.g. Ranger Pro"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Size *</label>
                  <input
                    required
                    list="po-common-cycle-sizes"
                    value={customVarForm.size}
                    onChange={(e) => setCustomVarForm((f) => ({ ...f, size: e.target.value }))}
                    placeholder="e.g. 26T / 27.5T / 29T"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <datalist id="po-common-cycle-sizes">
                    {COMMON_CYCLE_SIZES.map((sz) => (
                      <option key={sz} value={sz} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Color *</label>
                  <input
                    required
                    value={customVarForm.color}
                    onChange={(e) => setCustomVarForm((f) => ({ ...f, color: e.target.value }))}
                    placeholder="e.g. Matte Black"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Cycle Type</label>
                  <select
                    value={customVarForm.cycle_type}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setCustomVarForm((f) => ({
                        ...f,
                        cycle_type: nextType,
                        hsn_code: customVarHsnEdited ? f.hsn_code : nextType === 'E_CYCLE' ? '87116010' : '87120010',
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="NORMAL">NORMAL</option>
                    <option value="E_CYCLE">E_CYCLE</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">HSN Code</label>
                  <input
                    value={customVarForm.hsn_code}
                    onChange={(e) => {
                      setCustomVarHsnEdited(true);
                      setCustomVarForm((f) => ({ ...f, hsn_code: e.target.value }));
                    }}
                    placeholder="87120010"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">GST %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={customVarForm.gst_rate}
                    onChange={(e) => setCustomVarForm((f) => ({ ...f, gst_rate: e.target.value }))}
                    placeholder="5"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">SKU (optional)</label>
                  <input
                    value={customVarForm.sku_code}
                    onChange={(e) => setCustomVarForm((f) => ({ ...f, sku_code: e.target.value }))}
                    placeholder="Auto-generated if blank"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-end gap-2 bg-slate-50">
              <button
                type="button"
                disabled={customVarSaving}
                onClick={() => setCustomVarTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={customVarSaving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {customVarSaving ? 'Saving...' : 'Save & Select Variant'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
