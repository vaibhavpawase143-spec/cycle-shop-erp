import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Bike,
  CheckCircle2,
  Eye,
  Plus,
  Trash2,
  Truck,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import { emitDataUpdated } from '../utils/dataSync';
import apiClient from '../api/client';
import SearchableStateSelect from '../components/common/SearchableStateSelect';
import SearchableBankSelect from '../components/common/SearchableBankSelect';
import PurchaseOrdersPanel from '../components/purchases/PurchaseOrdersPanel';
import { sanitizeNumericInput } from '../utils/numericInput';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const TABS = [
  { id: 'new', label: 'New Purchase (F4)' },
  { id: 'po', label: 'Purchase Orders (PO → GRN)' },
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
    frame_entry_mode: 'manual',
    frame_prefix: '',
    units: [{ frame_number: '', battery_no: '', charger_no: '', motor_no: '' }],
  };
}

function createEmptySpareLine(defaultSupplierId = '') {
  return {
    spare_part_id: '',
    sku: '',
    name: '',
    supplier_id: defaultSupplierId || '',
    hsn_code: '87149990',
    gst_rate: '18',
    unit_code: 'PC',
    purchase_price: '',
    selling_price: '',
    stock_qty: '1',
  };
}

function makeGrnIdempKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pur-sp-${crypto.randomUUID()}`;
  }
  return `pur-sp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function PurchasesContent({ activeFirm }) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].purchases;
  const tr = (value, replacements) => remainingText(s, value, replacements);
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
    supply_scope: 'CYCLE',
  });

  // Inline Custom Variant Modal
  const [customVarOpen, setCustomVarOpen] = useState(false);
  const [customVarModels, setCustomVarModels] = useState([]);
  const [customVarBrands, setCustomVarBrands] = useState([]);
  const [customVarCategories, setCustomVarCategories] = useState([]);
  const [customVarSaving, setCustomVarSaving] = useState(false);
  const [customVarLineIdx, setCustomVarLineIdx] = useState(0);
  const [customVarForm, setCustomVarForm] = useState({
    model_id: '',
    model_name: '',
    brand_name: '',
    category_name: '',
    hsn_code: '87120010',
    gst_rate: '5',
    size: '26T',
    color: 'Black',
    sku_code: '',
    mrp: '',
    default_selling_price: '',
    purchase_rate_hint: '',
    min_stock_alert: '2',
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
    paid_amount: '',
  });
  const [lines, setLines] = useState([]);
  const [entryMode, setEntryMode] = useState('CYCLE'); // 'CYCLE' | 'SPARE_PART'
  const [spareLines, setSpareLines] = useState([createEmptySpareLine('')]);
  const [spareCatalog, setSpareCatalog] = useState([]);
  const [sparePlanBlocked, setSparePlanBlocked] = useState('');
  const [enablingSupplierScope, setEnablingSupplierScope] = useState(false);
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
    freight_amount: '',
  });

  // Detail Drawer
  const [detailData, setDetailData] = useState(null);

  // Purchase Return Form
  const [returnForm, setReturnForm] = useState({
    cycle_unit_id: '',
    supplier_id: '',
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
        const firstSupId = m.suppliers[0].id;
        setHeader((prev) => ({
          ...prev,
          supplier_id: firstSupId,
          credit_days: m.suppliers[0].credit_days || 45,
        }));
        setSpareLines((prev) =>
          prev.map((sl) => (sl.supplier_id ? sl : { ...sl, supplier_id: firstSupId }))
        );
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
      notify('error', err.response?.data?.error || tr("Failed to load purchase data"));
    }
  }

  async function loadSparePartsCatalog() {
    setSparePlanBlocked('');
    try {
      const { data } = await apiClient.get('/spare-parts');
      setSpareCatalog(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      if (err?.response?.status === 403 && err?.response?.data?.code === 'PLAN_UPGRADE_REQUIRED') {
        setSparePlanBlocked(err.response.data.error || 'Upgrade to Full Suite to stock-in Spare Parts.');
        setSpareCatalog([]);
      } else {
        setSpareCatalog([]);
      }
    }
  }

  useEffect(() => {
    loadAll();
    loadSparePartsCatalog();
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

  function updateSpareLine(idx, patch) {
    setSpareLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  }

  function handleSpareSkuChange(idx, rawSku) {
    const skuClean = String(rawSku || '').trim().toLowerCase();
    const match = skuClean
      ? spareCatalog.find((p) => String(p.sku || '').trim().toLowerCase() === skuClean)
      : null;
    if (match) {
      updateSpareLine(idx, {
        spare_part_id: match.id,
        sku: match.sku,
        name: match.name || '',
        supplier_id: match.supplier_id || header.supplier_id || '',
        hsn_code: match.hsn_code || '87149990',
        gst_rate: String(match.gst_rate ?? 18),
        unit_code: match.unit_code || 'PC',
        purchase_price: match.purchase_price !== undefined ? String(match.purchase_price) : '',
        selling_price: match.selling_price !== undefined ? String(match.selling_price) : '',
      });
    } else {
      updateSpareLine(idx, { spare_part_id: '', sku: rawSku });
    }
  }

  async function handleEnableSupplierBothScope() {
    if (!header.supplier_id) return;
    setEnablingSupplierScope(true);
    try {
      await apiClient.put(`/suppliers/${header.supplier_id}`, { supply_scope: 'BOTH' });
      await loadAll();
      notify('success', 'Supplier updated to BOTH (Cycle & Spare Parts) scope.');
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to update supplier supply scope');
    } finally {
      setEnablingSupplierScope(false);
    }
  }

  const selectedSupplier = meta.suppliers.find((s) => s.id === header.supplier_id);
  const supplierSupportsSpareParts =
    !selectedSupplier ||
    ['SPARE_PARTS', 'BOTH'].includes(String(selectedSupplier.supply_scope || 'CYCLE').toUpperCase());
  const firmState = meta.active_firm?.state || activeFirm?.state || 'Maharashtra';
  const isIntraState =
    (selectedSupplier?.state || '').trim().toLowerCase() === firmState.trim().toLowerCase();

  // Compute totals
  let subtotal = 0;
  let gstTotal = 0;
  if (entryMode === 'SPARE_PART') {
    for (const sl of spareLines) {
      const qty = Math.max(0, Number(sl.stock_qty) || 0);
      const rate = Math.max(0, Number(sl.purchase_price) || 0);
      const gstRate = Math.max(0, Number(sl.gst_rate) || 0);
      const taxable = rate * qty;
      subtotal += taxable;
      gstTotal += (taxable * gstRate) / 100;
    }
  } else {
    for (const line of lines) {
      const invQty = Number(line.invoiced_qty) || 0;
      const rate = Number(line.unit_price) || 0;
      const disc = Number(line.discount_percent) || 0;
      const gstRate = Number(line.gst_rate) || 0;
      const taxable = rate * (1 - disc / 100) * invQty;
      subtotal += taxable;
      gstTotal += (taxable * gstRate) / 100;
    }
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
        supply_scope: entryMode === 'SPARE_PART' ? 'SPARE_PARTS' : 'CYCLE',
      });
      await loadAll();
      setHeader((prev) => ({
        ...prev,
        supplier_id: data.supplier.id,
        credit_days: data.supplier.credit_days || 45,
      }));
      setSpareLines((prev) =>
        prev.map((sl) => (!sl.supplier_id || sl.supplier_id === header.supplier_id ? { ...sl, supplier_id: data.supplier.id } : sl))
      );
      notify('success', tr('Supplier "{{name}}" added.', { name: data.supplier.name }));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to add supplier"));
    }
  }

  async function openCustomVariantModal(lineIdx = 0) {
    setCustomVarLineIdx(lineIdx);
    setCustomVarOpen(true);
    try {
      const [modRes, brRes, catRes] = await Promise.all([
        apiClient.get('/masters/models'),
        apiClient.get('/masters/brands'),
        apiClient.get('/masters/categories'),
      ]);
      setCustomVarModels(Array.isArray(modRes.data?.models) ? modRes.data.models : []);
      setCustomVarBrands(Array.isArray(brRes.data?.brands) ? brRes.data.brands : []);
      setCustomVarCategories(Array.isArray(catRes.data?.categories) ? catRes.data.categories : []);
    } catch {
      setCustomVarModels([]);
      setCustomVarBrands([]);
      setCustomVarCategories([]);
    }
  }

  async function handleSaveCustomVariant(e) {
    e.preventDefault();
    const typedModel = String(customVarForm.model_name || '').trim();
    const matchedModel = customVarModels.find(
      (m) =>
        m.id === customVarForm.model_id ||
        String(m.name || '').trim().toLowerCase() === typedModel.toLowerCase()
    );
    if ((!matchedModel && !typedModel) || !customVarForm.size.trim() || !customVarForm.color.trim()) {
      notify('error', 'Cycle model name, size, and color are required.');
      return;
    }
    setCustomVarSaving(true);
    try {
      const { data } = await apiClient.post('/masters/variants', {
        model_id: matchedModel ? matchedModel.id : undefined,
        model_name: !matchedModel ? typedModel : undefined,
        brand_name: customVarForm.brand_name.trim() || undefined,
        category_name: customVarForm.category_name.trim() || undefined,
        hsn_code: customVarForm.hsn_code.trim() || undefined,
        gst_rate: customVarForm.gst_rate !== '' ? Number(customVarForm.gst_rate) : undefined,
        size: customVarForm.size.trim(),
        color: customVarForm.color.trim(),
        sku_code: customVarForm.sku_code.trim() || undefined,
        mrp: Number(customVarForm.mrp || 0),
        default_selling_price: Number(customVarForm.default_selling_price || customVarForm.mrp || 0),
        min_stock_alert: Number(customVarForm.min_stock_alert || 2),
      });
      const createdVariant = data?.variant;
      const rateHint = String(customVarForm.purchase_rate_hint || '').trim();
      setCustomVarOpen(false);
      setCustomVarForm({
        model_id: '',
        model_name: '',
        brand_name: '',
        category_name: '',
        hsn_code: '87120010',
        gst_rate: '5',
        size: '26T',
        color: 'Black',
        sku_code: '',
        mrp: '',
        default_selling_price: '',
        purchase_rate_hint: '',
        min_stock_alert: '2',
      });
      emitDataUpdated('masters');
      await loadAll();
      if (createdVariant?.id) {
        setLines((prev) => {
          if (prev.length === 0) {
            return [{
              ...createEmptyLine([createdVariant]),
              variant_id: createdVariant.id,
              ...(rateHint && Number(rateHint) > 0 ? { unit_price: rateHint } : {}),
            }];
          }
          const targetIdx = Math.min(customVarLineIdx, prev.length - 1);
          return prev.map((line, i) => {
            if (i !== targetIdx) return line;
            const hasManualRate = line.unit_price !== '' && line.unit_price !== null && Number(line.unit_price) > 0;
            return {
              ...line,
              variant_id: createdVariant.id,
              hsn_code: createdVariant.hsn_code || (createdVariant.is_electric ? '87116010' : '87120010'),
              gst_rate: Number(createdVariant.gst_rate ?? line.gst_rate ?? 5),
              unit_price: !hasManualRate && rateHint && Number(rateHint) > 0 ? rateHint : line.unit_price,
            };
          });
        });
      }
      notify(
        'success',
        data?.model_created
          ? `New model "${data.model?.name}" and variant "${createdVariant?.sku_code || ''}" created and synced to Masters.`
          : `Custom variant "${createdVariant?.sku_code || createdVariant?.size || ''}" created and selected.`
      );
    } catch (err) {
      notify('error', err.response?.data?.error || 'Failed to create custom variant');
    } finally {
      setCustomVarSaving(false);
    }
  }

  async function handleSavePurchase(e) {
    e.preventDefault();
    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      if (entryMode === 'SPARE_PART') {
        if (sparePlanBlocked) {
          notify('error', sparePlanBlocked);
          return;
        }
        if (!header.supplier_id) {
          notify('error', 'Please select a supplier before saving.');
          return;
        }
        if (!supplierSupportsSpareParts) {
          notify(
            'error',
            'Selected supplier is CYCLE-only. Click "Enable BOTH Scope" above or choose a SPARE_PARTS / BOTH supplier.'
          );
          return;
        }
        if (!String(header.invoice_number || '').trim()) {
          notify('error', 'Supplier Invoice No is required.');
          return;
        }
        if (spareLines.length === 0) {
          notify('error', 'Add at least one spare part line item.');
          return;
        }
        const preparedGrnItems = [];
        const currentCatalog = [...spareCatalog];
        for (let i = 0; i < spareLines.length; i += 1) {
          const sl = spareLines[i];
          const sku = String(sl.sku || '').trim();
          const name = String(sl.name || '').trim();
          const qty = Number(sl.stock_qty);
          const purchasePrice = Number(sl.purchase_price || 0);
          const sellingPrice = Number(sl.selling_price || 0);
          const gstRate = Number(sl.gst_rate || 0);
          const unitCode = String(sl.unit_code || 'PC').trim().toUpperCase();
          if (!sku || !name) {
            notify('error', `Spare part row ${i + 1}: SKU and Part Name are required.`);
            return;
          }
          if (!Number.isInteger(qty) || qty <= 0) {
            notify('error', `Spare part row ${i + 1}: Qty must be a positive integer.`);
            return;
          }
          if (purchasePrice < 0 || sellingPrice < 0) {
            notify('error', `Spare part row ${i + 1}: Purchase ₹ and Selling ₹ must be non-negative.`);
            return;
          }

          let partId = sl.spare_part_id;
          if (!partId) {
            const existing = currentCatalog.find(
              (p) => String(p.sku || '').trim().toLowerCase() === sku.toLowerCase()
            );
            if (existing) {
              partId = existing.id;
            } else {
              const createRes = await apiClient.post('/spare-parts', {
                sku,
                name,
                supplier_id: sl.supplier_id || header.supplier_id || undefined,
                hsn_code: String(sl.hsn_code || '').trim() || undefined,
                gst_rate: gstRate,
                unit_code: unitCode,
                purchase_price: purchasePrice,
                selling_price: sellingPrice,
                mrp: sellingPrice,
                stock_qty: 0,
              });
              const createdItem = createRes.data?.item;
              partId = createdItem?.id;
              if (createdItem) currentCatalog.push(createdItem);
            }
          }
          if (!partId) {
            throw new Error(`Could not resolve spare part ID for SKU ${sku}`);
          }
          preparedGrnItems.push({
            spare_part_id: partId,
            unit_code: unitCode,
            qty,
            free_qty: 0,
            purchase_price: purchasePrice,
            discount_amount: 0,
            gst_rate: gstRate,
            hsn_code: String(sl.hsn_code || '').trim() || undefined,
          });
        }

        const { data } = await apiClient.post('/spare-parts/grns', {
          supplier_id: header.supplier_id,
          invoice_number: String(header.invoice_number).trim(),
          invoice_date: header.invoice_date,
          received_date: header.invoice_date,
          gst_mode: 'REGULAR',
          freight_total: freightTotal,
          paid_amount: Number(header.paid_amount) || 0,
          idempotency_key: makeGrnIdempKey(),
          notes: header.shipped_to_address ? `Shipped to: ${header.shipped_to_address}` : undefined,
          items: preparedGrnItems,
        });
        notify(
          'success',
          `Spare Parts GRN ${data.grn?.grn_no || ''} posted with ${preparedGrnItems.length} item(s).`
        );
        setHeader((prev) => ({
          ...prev,
          invoice_number: '',
          irn: '',
          ack_no: '',
          eway_bill_no: '',
          paid_amount: 0,
        }));
        setSpareLines([createEmptySpareLine(header.supplier_id)]);
        emitDataUpdated('purchases');
        emitDataUpdated('stock');
        emitDataUpdated('spare-parts');
        await Promise.all([loadAll(), loadSparePartsCatalog()]);
        return;
      }

      const { data } = await apiClient.post('/purchases', {
        ...header,
        items: lines.map((line) => (
          line.frame_entry_mode === 'auto'
            ? {
                ...line,
                quantity: Number(line.received_qty) || 0,
                units: [],
              }
            : line
        )),
        transport,
      });
      notify(
        'success',
        tr('Purchase {{number}} saved with {{count}} cycle unit(s).', {
          number: data.purchase.internal_pur_no,
          count: data.cycle_units.length,
        })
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
      emitDataUpdated('purchases');
      emitDataUpdated('stock');
      await loadAll();
      setActiveTab('register');
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to save purchase"));
    } finally {
      setSaving(false);
    }
  }

  async function openPurchaseDetail(id) {
    try {
      const { data } = await apiClient.get(`/purchases/${id}`);
      setDetailData(data);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load purchase details"));
    }
  }

  async function handleMarkPod(id) {
    try {
      await apiClient.patch(`/purchases/transport/${id}/pod`, {});
      await loadAll();
      notify('success', tr("POD marked as RECEIVED."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to update POD"));
    }
  }

  async function handleCreateReturn(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/purchases/returns', returnForm);
      notify(
        'success',
        tr('Purchase Return {{number}} created.', { number: data.purchase_return.return_no })
      );
      setReturnForm({ cycle_unit_id: '', supplier_id: '', reason: '', return_amount: '', credit_note_no: '' });
      await loadAll();
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to create purchase return"));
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
        <h2 className="text-2xl font-bold text-slate-900">{language === 'mr' ? 'खरेदी व्यवस्थापन' : 'Purchase Management'}</h2>
        <p className="text-sm text-slate-500">
          {language === 'mr' ? 'बहु-व्हेरियंट कर पावत्या, फ्रेम व ई-सायकल सिरीअल नोंद, कमी माल ट्रॅकिंग, GCN/POD आणि परतावा.' : 'Multi-variant tax invoices, frame & E-Cycle serial intake, short-received tracking, GCN/POD & returns.'}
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
            {tab.id === 'new' ? s.newPurchase : tab.id === 'po' ? 'Purchase Orders (PO)' : tab.id === 'register' ? s.register : tab.id === 'short' ? s.short : tab.id === 'transport' ? s.transport : s.returns}
          </button>
        ))}
      </div>

      {/* TAB: Purchase Orders (PO -> GRN Validation) */}
      {activeTab === 'po' && (
        <PurchaseOrdersPanel
          suppliers={meta.suppliers || []}
          spareCatalog={spareCatalog || []}
          variants={meta.variants || []}
          activeFirm={activeFirm || meta.active_firm}
          onVariantCreated={(createdVariant) => {
            if (createdVariant?.id) {
              setMeta((prev) => ({
                ...prev,
                variants: [...(Array.isArray(prev.variants) ? prev.variants : []).filter((v) => v.id !== createdVariant.id), createdVariant],
              }));
            }
            emitDataUpdated('masters');
            apiClient
              .get('/purchases/meta')
              .then(({ data }) => {
                if (data && Array.isArray(data.variants)) {
                  setMeta((prev) => {
                    const merged = new Map();
                    for (const v of data.variants) {
                      if (v?.id) merged.set(v.id, v);
                    }
                    if (createdVariant?.id && !merged.has(createdVariant.id)) {
                      merged.set(createdVariant.id, createdVariant);
                    }
                    return { ...data, variants: Array.from(merged.values()) };
                  });
                }
              })
              .catch(() => {
                // Keep optimistic variant merged locally
              });
          }}
          onGrnPosted={() => {
            loadSparePartsCatalog();
            loadAll();
            emitDataUpdated('stock');
            emitDataUpdated('spare-parts');
            emitDataUpdated('purchases');
          }}
        />
      )}

      {/* TAB 1: New Purchase (F4) */}
      {activeTab === 'new' && (
        <form onSubmit={handleSavePurchase} className="space-y-5">
          {/* Header Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">{tr("Supplier & Tax Invoice Details")}</h3>
              <button
                type="button"
                onClick={() => {
                  setSupForm((prev) => ({
                    ...prev,
                    supply_scope: entryMode === 'SPARE_PART' ? 'SPARE_PARTS' : 'CYCLE',
                  }));
                  setSupModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] px-2.5 py-1 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />{tr("Add Supplier")}</button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Supplier *")}</label>
                <select
                  required
                  value={header.supplier_id}
                  onChange={(e) => {
                    const nextSupId = e.target.value;
                    const prevSupId = header.supplier_id;
                    const sup = meta.suppliers.find((s) => s.id === nextSupId);
                    setHeader({
                      ...header,
                      supplier_id: nextSupId,
                      credit_days: sup?.credit_days || 45,
                    });
                    setSpareLines((prev) =>
                      prev.map((sl) => (!sl.supplier_id || sl.supplier_id === prevSupId ? { ...sl, supplier_id: nextSupId } : sl))
                    );
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">{tr("Select Supplier")}</option>
                  {meta.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.branch_name ? `(${s.branch_name})` : ''} — {s.state}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Supplier Invoice No *")}</label>
                <input
                  type="text"
                  required
                  value={header.invoice_number}
                  onChange={(e) => setHeader({ ...header, invoice_number: e.target.value })}
                  placeholder={tr("e.g. INV-2026-881")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Invoice Date")}</label>
                <input
                  type="date"
                  value={header.invoice_date}
                  onChange={(e) => setHeader({ ...header, invoice_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Credit Days")}</label>
                <input
                  type="number"
                  placeholder="45"
                  value={header.credit_days}
                  onChange={(e) => setHeader({ ...header, credit_days: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Shipped To Address")}</label>
                <input
                  type="text"
                  value={header.shipped_to_address}
                  onChange={(e) => setHeader({ ...header, shipped_to_address: e.target.value })}
                  placeholder={tr("Warehouse / Showroom address")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("E-Invoice IRN")}</label>
                <input
                  type="text"
                  value={header.irn}
                  onChange={(e) => setHeader({ ...header, irn: e.target.value })}
                  placeholder={tr("Optional IRN hash")}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Ack No.")}</label>
                <input
                  type="text"
                  value={header.ack_no}
                  onChange={(e) => setHeader({ ...header, ack_no: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("E-Way Bill No.")}</label>
                <input
                  type="text"
                  value={header.eway_bill_no}
                  onChange={(e) => setHeader({ ...header, eway_bill_no: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Line Items & Frame Numbers / Spare Parts */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setEntryMode('CYCLE')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition cursor-pointer ${
                      entryMode === 'CYCLE'
                        ? 'bg-white text-[#0F3D91] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Bike className="w-3.5 h-3.5" />
                    Cycle
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode('SPARE_PART');
                      setSpareLines((prev) =>
                        prev.map((sl) => (sl.supplier_id ? sl : { ...sl, supplier_id: header.supplier_id || '' }))
                      );
                      if (spareCatalog.length === 0 && !sparePlanBlocked) {
                        loadSparePartsCatalog();
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition cursor-pointer ${
                      entryMode === 'SPARE_PART'
                        ? 'bg-white text-[#0F3D91] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    Spare Part ({spareLines.length})
                  </button>
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  {entryMode === 'SPARE_PART'
                    ? 'Spare Parts Line Items (Stock-In / GRN)'
                    : tr("Cycle Line Items & Frame / E-Cycle Serials (Unit: PCS)")}
                </h3>
              </div>

              {entryMode === 'CYCLE' ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openCustomVariantModal(lines.length ? lines.length - 1 : 0)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />{tr("Add Custom Variant")}</button>
                  <button
                    type="button"
                    onClick={() => setLines([...lines, createEmptyLine(meta.variants)])}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />{tr("Add Cycle Variant")}</button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSpareLines((prev) => [...prev, createEmptySpareLine(header.supplier_id)])}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Spare Part
                </button>
              )}
            </div>

            {entryMode === 'SPARE_PART' && (
              <div className="space-y-3">
                {sparePlanBlocked && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 font-medium">
                    {sparePlanBlocked}
                  </div>
                )}

                {!sparePlanBlocked && selectedSupplier && !supplierSupportsSpareParts && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                    <span>
                      Supplier <strong>{selectedSupplier.name}</strong> is currently set to <strong>CYCLE</strong> scope only. Spare parts GRN requires <strong>SPARE_PARTS</strong> or <strong>BOTH</strong> scope.
                    </span>
                    <button
                      type="button"
                      disabled={enablingSupplierScope}
                      onClick={handleEnableSupplierBothScope}
                      className="rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50 cursor-pointer"
                    >
                      {enablingSupplierScope ? 'Updating...' : 'Enable BOTH Scope'}
                    </button>
                  </div>
                )}

                <datalist id="pur-sp-sku-list">
                  {spareCatalog.map((p) => (
                    <option key={p.id} value={p.sku}>
                      {p.name}
                    </option>
                  ))}
                </datalist>
                <datalist id="pur-sp-hsn-list">
                  <option value="87149510" />
                  <option value="87149990" />
                  <option value="87149400" />
                  <option value="87149600" />
                  <option value="87149100" />
                </datalist>

                {spareLines.map((sl, sIdx) => {
                  const matchedExisting = Boolean(sl.spare_part_id);
                  const qtyNum = Math.max(0, Number(sl.stock_qty) || 0);
                  const lineTaxable = Math.max(0, Number(sl.purchase_price) || 0) * qtyNum;
                  const lineGst = (lineTaxable * Math.max(0, Number(sl.gst_rate) || 0)) / 100;
                  return (
                    <div key={sIdx} className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/40 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-700">
                          Spare Part #{sIdx + 1}{' '}
                          {matchedExisting ? (
                            <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              Existing SKU (Stock-In)
                            </span>
                          ) : sl.sku ? (
                            <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-[#0F3D91]">
                              New SKU (Create + Stock-In)
                            </span>
                          ) : null}
                        </span>
                        <div className="flex items-center gap-3">
                          <span className="font-semibold text-slate-600 tabular-nums">
                            Line Total: ₹{(lineTaxable + lineGst).toFixed(2)}
                          </span>
                          {spareLines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setSpareLines((prev) => prev.filter((_, i) => i !== sIdx))}
                              className="text-red-500 hover:text-red-700 cursor-pointer"
                              title="Remove spare part row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-12 gap-2 items-end">
                        <div className="md:col-span-1">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">SKU *</label>
                          <input
                            required
                            list="pur-sp-sku-list"
                            value={sl.sku}
                            onChange={(e) => handleSpareSkuChange(sIdx, e.target.value)}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white font-mono"
                            placeholder="SP-001"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Part Name *</label>
                          <input
                            required
                            value={sl.name}
                            onChange={(e) => updateSpareLine(sIdx, { name: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white"
                            placeholder="Alloy Pedal Pair"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="flex items-center justify-between text-[11px] font-medium text-slate-600 mb-0.5">
                            <span>Supplier</span>
                            <button
                              type="button"
                              onClick={() => {
                                setSupForm((prev) => ({ ...prev, supply_scope: 'SPARE_PARTS' }));
                                setSupModalOpen(true);
                              }}
                              className="text-[10px] text-[#0F3D91] hover:underline cursor-pointer"
                            >
                              + Add
                            </button>
                          </label>
                          <select
                            value={sl.supplier_id}
                            onChange={(e) => updateSpareLine(sIdx, { supplier_id: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white"
                          >
                            <option value="">-- Optional --</option>
                            {meta.suppliers.map((sup) => (
                              <option key={sup.id} value={sup.id}>
                                {sup.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="md:col-span-1">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">HSN / SAC</label>
                          <input
                            list="pur-sp-hsn-list"
                            value={sl.hsn_code}
                            onChange={(e) => updateSpareLine(sIdx, { hsn_code: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white font-mono"
                            placeholder="87149990"
                          />
                        </div>
                        <div className="md:col-span-1">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">GST %</label>
                          <select
                            value={sl.gst_rate}
                            onChange={(e) => updateSpareLine(sIdx, { gst_rate: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white"
                          >
                            <option value="0">0%</option>
                            <option value="5">5%</option>
                            <option value="12">12%</option>
                            <option value="18">18%</option>
                            <option value="28">28%</option>
                          </select>
                        </div>
                        <div className="md:col-span-1">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Unit</label>
                          <select
                            value={sl.unit_code}
                            onChange={(e) => updateSpareLine(sIdx, { unit_code: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white"
                          >
                            <option value="PC">PC (1)</option>
                            <option value="PR">PR (2)</option>
                            <option value="ST">ST (Set)</option>
                            <option value="UNIT">UNIT (Unit/Box)</option>
                          </select>
                        </div>
                        <div className="md:col-span-1">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Purchase ₹</label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={sl.purchase_price}
                            onChange={(e) => updateSpareLine(sIdx, { purchase_price: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white tabular-nums"
                          />
                        </div>
                        <div className="md:col-span-1">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">Selling ₹</label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={sl.selling_price}
                            onChange={(e) => updateSpareLine(sIdx, { selling_price: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white tabular-nums"
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                            {sl.unit_code === 'PR' ? `Qty (Pairs) = ${qtyNum * 2} PC` : 'Base Qty *'}
                          </label>
                          <input
                            type="number"
                            required
                            min="1"
                            step="1"
                            value={sl.stock_qty}
                            onChange={(e) => updateSpareLine(sIdx, { stock_qty: e.target.value })}
                            className="w-full border border-slate-300 rounded-lg px-2 py-1.5 text-xs bg-white tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {entryMode === 'CYCLE' && lines.map((line, lIdx) => {
              const variant = meta.variants.find((v) => v.id === line.variant_id);
              const shortQty = Math.max(
                0,
                (Number(line.invoiced_qty) || 0) - (Number(line.received_qty) || 0)
              );
              return (
                <div key={lIdx} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/40">
                  <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5 items-end">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Variant *")}</label>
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
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Invoiced Qty")}</label>
                      <input
                        type="number"
                        min={1}
                        placeholder="1"
                        value={line.invoiced_qty}
                        onChange={(e) => updateLine(lIdx, { invoiced_qty: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Received Qty")}</label>
                      <input
                        type="number"
                        min={0}
                        max={line.invoiced_qty}
                        placeholder="0"
                        value={line.received_qty}
                        onChange={(e) => updateLine(lIdx, { received_qty: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label
                        className="block text-xs font-medium text-slate-700 mb-1"
                        title="Supplier purchase rate per unit (separate from catalog MRP and retail Selling Price)"
                      >
                        {tr("Rate (₹)")} <span className="text-[10px] font-normal text-slate-400">(Purchase)</span>
                      </label>
                      <input
                        type="number"
                        placeholder="0.00"
                        title="Supplier purchase rate (separate from MRP & Selling Price)"
                        value={line.unit_price}
                        onChange={(e) => updateLine(lIdx, { unit_price: sanitizeNumericInput(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      />
                      {variant && (Number(variant.last_purchase_rate || variant.purchase_price || 0) > 0 || Number(variant.mrp || 0) > 0) && (
                        <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                          {Number(variant.last_purchase_rate || variant.purchase_price || 0) > 0
                            ? `Last Rate: ₹${Number(variant.last_purchase_rate || variant.purchase_price).toLocaleString('en-IN')}`
                            : ''}
                          {Number(variant.last_purchase_rate || variant.purchase_price || 0) > 0 && Number(variant.mrp || 0) > 0 ? ' · ' : ''}
                          {Number(variant.mrp || 0) > 0 ? `MRP: ₹${Number(variant.mrp).toLocaleString('en-IN')}` : ''}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Disc % / GST %")}</label>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          placeholder="0"
                          value={line.discount_percent}
                          onChange={(e) => updateLine(lIdx, { discount_percent: sanitizeNumericInput(e.target.value) })}
                          className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white"
                        />
                        <input
                          type="number"
                          placeholder="0"
                          value={line.gst_rate}
                          onChange={(e) => updateLine(lIdx, { gst_rate: sanitizeNumericInput(e.target.value) })}
                          className="w-1/2 rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      {shortQty > 0 && (
                        <span className="rounded-full bg-red-100 px-2 py-1 text-[11px] font-bold text-red-700">{tr("Short:")}{shortQty}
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
                      <label className="block text-[11px] text-slate-500 mb-0.5">{tr("Transport / Unit (₹)")}</label>
                      <input
                        type="number"
                        placeholder="0.00"
                        value={line.transport_cost_per_unit}
                        onChange={(e) => updateLine(lIdx, { transport_cost_per_unit: sanitizeNumericInput(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">{tr("Fitting / Unit (₹)")}</label>
                      <input
                        type="number"
                        placeholder="0.00"
                        value={line.fitting_cost_per_unit}
                        onChange={(e) => updateLine(lIdx, { fitting_cost_per_unit: sanitizeNumericInput(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-0.5">{tr("Lock/Bell / Unit (₹)")}</label>
                      <input
                        type="number"
                        placeholder="0.00"
                        value={line.accessories_cost_per_unit}
                        onChange={(e) => updateLine(lIdx, { accessories_cost_per_unit: sanitizeNumericInput(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                  </div>

                  {/* Received Units Frame & E-Cycle Serials */}
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-700">
                        {tr("Received Unit Serials (")}{Number(line.received_qty) || 0} PCS)
                      </p>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => updateLine(lIdx, { frame_entry_mode: 'manual' })}
                          className={`rounded px-2.5 py-1 text-[11px] font-semibold ${line.frame_entry_mode !== 'auto' ? 'bg-[#0F3D91] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}
                        >
                          Enter Frame Numbers
                        </button>
                        <button
                          type="button"
                          onClick={() => updateLine(lIdx, { frame_entry_mode: 'auto' })}
                          className={`rounded px-2.5 py-1 text-[11px] font-semibold ${line.frame_entry_mode === 'auto' ? 'bg-[#0F3D91] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}
                        >
                          Auto-Generate by Quantity
                        </button>
                      </div>
                    </div>
                    {line.frame_entry_mode === 'auto' ? (
                      <div className="rounded-lg bg-white px-3 py-2 text-xs text-slate-600 border border-slate-200">
                        <p>
                          Blank frame numbers receive unique shop-scoped QR serials automatically.
                        </p>
                      </div>
                    ) : line.units.length > 0 && (
                    <>
                      <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">{tr("Received Unit Serials (")}{line.units.length} PCS)
                        {variant?.is_electric && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800">
                            <Zap className="w-3 h-3" />{tr("E-Cycle Serials Required")}</span>
                        )}
                      </p>
                      {line.units.map((u, uIdx) => (
                        <div key={uIdx} className="grid grid-cols-1 md:grid-cols-4 gap-2">
                          <input
                            type="text"
                            value={u.frame_number}
                            onChange={(e) =>
                              updateUnitField(lIdx, uIdx, 'frame_number', e.target.value.toUpperCase())
                            }
                            placeholder={tr('Frame No #{{number}} (optional)', { number: uIdx + 1 })}
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white uppercase font-mono"
                          />
                          {variant?.is_electric && (
                            <>
                              <input
                                type="text"
                                value={u.battery_no}
                                onChange={(e) => updateUnitField(lIdx, uIdx, 'battery_no', e.target.value)}
                                placeholder={tr("Battery No")}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                              />
                              <input
                                type="text"
                                value={u.charger_no}
                                onChange={(e) => updateUnitField(lIdx, uIdx, 'charger_no', e.target.value)}
                                placeholder={tr("Charger No")}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                              />
                              <input
                                type="text"
                                value={u.motor_no}
                                onChange={(e) => updateUnitField(lIdx, uIdx, 'motor_no', e.target.value)}
                                placeholder={tr("Motor No")}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                              />
                            </>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Transport / GCN Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#0F3D91]" />
              <h3 className="text-sm font-bold text-slate-900">{tr("Transport & GCN / LR Details")}</h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                value={transport.transporter_name}
                onChange={(e) => setTransport({ ...transport, transporter_name: e.target.value })}
                placeholder={tr("Transporter Name (e.g. VRL Logistics)")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.gr_rr_gcn_no}
                onChange={(e) => setTransport({ ...transport, gr_rr_gcn_no: e.target.value })}
                placeholder={tr("GR / RR / GCN No")}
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
                placeholder={tr("Booking / Order ID")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.origin_city}
                onChange={(e) => setTransport({ ...transport, origin_city: e.target.value })}
                placeholder={tr("Origin City")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.destination_city}
                onChange={(e) => setTransport({ ...transport, destination_city: e.target.value })}
                placeholder={tr("Destination City")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.pvt_marka}
                onChange={(e) => setTransport({ ...transport, pvt_marka: e.target.value })}
                placeholder={tr("Pvt Marka")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={transport.nag_packages}
                onChange={(e) => setTransport({ ...transport, nag_packages: e.target.value })}
                placeholder={tr("NAG Packages")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={transport.charged_weight}
                onChange={(e) => setTransport({ ...transport, charged_weight: e.target.value })}
                placeholder={tr("Charged Weight (kg)")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.dimensions_lbh}
                onChange={(e) => setTransport({ ...transport, dimensions_lbh: e.target.value })}
                placeholder={tr("Dimensions (L x B x H)")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={transport.transit_risk}
                onChange={(e) => setTransport({ ...transport, transit_risk: e.target.value })}
                placeholder={tr("Transit Risk")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                value={transport.freight_amount}
                onChange={(e) => setTransport({ ...transport, freight_amount: sanitizeNumericInput(e.target.value) })}
                placeholder={tr("Freight Amount (₹)")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          {/* Totals & Submit */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-600 space-y-1">
              <p>{tr("Tax Mode:")}<strong>{isIntraState ? tr("Intra-State (CGST + SGST)") : tr("Inter-State (IGST)")}</strong>
              </p>
              <p>{tr("Subtotal: ₹")}{subtotal.toFixed(2)} &bull; GST: ₹{gstTotal.toFixed(2)} &bull; Freight: ₹
                {freightTotal.toFixed(2)}
              </p>
              <p className="text-base font-bold text-[#0F3D91]">{tr("Grand Total: ₹")}{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">{tr("Paid Now (₹)")}</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={header.paid_amount}
                  onChange={(e) => setHeader({ ...header, paid_amount: sanitizeNumericInput(e.target.value) })}
                  className="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#0F3D91] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
              >
                {saving
                  ? entryMode === 'SPARE_PART'
                    ? 'Saving Spare Parts GRN...'
                    : tr("Saving Purchase...")
                  : entryMode === 'SPARE_PART'
                  ? 'Save Spare Parts Stock-In (GRN)'
                  : tr("Save Purchase Invoice")}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: Purchase Register */}
      {activeTab === 'register' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={tr("Search by PUR No, Supplier Invoice No, or Supplier Name...")}
              className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Clear Filter
              </button>
            )}
          </div>
          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tr("PUR No & Invoice")}</th>
                  <th className="px-4 py-3">{tr("Supplier")}</th>
                  <th className="px-4 py-3">{tr("Qty (Inv / Rec / Short)")}</th>
                  <th className="px-4 py-3">{tr("Total & Status")}</th>
                  <th className="px-4 py-3 text-right">{tr("View")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#0F3D91]">{p.internal_pur_no}</p>
                      <p className="text-xs text-slate-500">{tr("Inv:")}{p.invoice_number} &bull; {p.invoice_date?.slice(0, 10)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{p.supplier_name}</td>
                    <td className="px-4 py-3 text-xs">
                      {p.total_invoiced} / {p.total_received}{' '}
                      {p.total_short > 0 && (
                        <span className="ml-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">{tr("Short")}{p.total_short}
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
                        <Eye className="w-3.5 h-3.5" />{tr("Details")}</button>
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
                <th className="px-4 py-3">{tr("Purchase & Supplier")}</th>
                <th className="px-4 py-3">{tr("Cycle Variant")}</th>
                <th className="px-4 py-3">{tr("Invoiced")}</th>
                <th className="px-4 py-3">{tr("Received")}</th>
                <th className="px-4 py-3">{tr("Short Qty")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shortItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">{tr("No short-received items found.")}</td>
                </tr>
              ) : (
                shortItems.map((item) => (
                  <tr key={`${item.source_type || 'PUR'}-${item.id}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-slate-900">{item.internal_pur_no}</p>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.source_type === 'PO'
                              ? 'bg-indigo-50 text-indigo-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {item.source_type === 'PO' ? 'PO' : 'PUR'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">{item.supplier_name}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {item.model_name}
                      {item.size || item.color ? ` (${[item.size, item.color].filter(Boolean).join(' / ')})` : ''}
                    </td>
                    <td className="px-4 py-3">{item.invoiced_qty}</td>
                    <td className="px-4 py-3">
                      {item.received_qty}
                      {Number(item.damaged_qty || 0) > 0 && (
                        <span className="block text-[11px] text-amber-700">
                          {tr("Damaged:")} {item.damaged_qty}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-bold text-red-700">
                      {item.short_qty} {item.unit_code || 'PCS'}
                    </td>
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
                <th className="px-4 py-3">{tr("Transporter & GCN")}</th>
                <th className="px-4 py-3">{tr("Marka / NAG / Weight")}</th>
                <th className="px-4 py-3">{tr("Transit Risk")}</th>
                <th className="px-4 py-3">{tr("POD Status")}</th>
                <th className="px-4 py-3 text-right">{tr("Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transportList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                    {tr("No transport / POD entries found. Transport details appear here when entered on a purchase or Cycle GRN with received quantity > 0.")}
                  </td>
                </tr>
              ) : (
                transportList.map((td) => (
                  <tr key={td.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{td.transporter_name}</p>
                      <p className="text-xs text-slate-500">{tr("GCN:")}{td.gr_rr_gcn_no} &bull; {td.internal_pur_no}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {td.pvt_marka || '—'} / {td.nag_packages || 0}{' '}{tr("NAG /")}{' '}{td.charged_weight || 0} kg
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
                      {td.pod_date && (
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {String(td.pod_date).slice(0, 10)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {td.pod_status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => handleMarkPod(td.id)}
                          className="rounded-lg bg-[#0F3D91] px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                        >{tr("Mark POD Received")}</button>
                      )}
                    </td>
                  </tr>
                ))
              )}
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
            <h3 className="text-sm font-bold text-slate-900">{tr("Create Purchase Return")}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Available Cycle Unit (Frame No) *")}</label>
              <select
                required
                value={returnForm.cycle_unit_id}
                onChange={(e) => {
                  const u = meta.available_units.find((item) => item.id === e.target.value);
                  setReturnForm({
                    ...returnForm,
                    cycle_unit_id: e.target.value,
                    supplier_id: u?.supplier_id || meta.suppliers?.[0]?.id || '',
                    return_amount: u ? String(u.landing_cost) : '',
                  });
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">{tr("Select Frame Number")}</option>
                {meta.available_units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.frame_number} — {u.model_name} ({u.supplier_name || tr("Direct")})
                  </option>
                ))}
              </select>
            </div>
            {(() => {
              const selectedUnit = meta.available_units.find((item) => item.id === returnForm.cycle_unit_id);
              if (selectedUnit && !selectedUnit.supplier_id) {
                return (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {tr("Supplier (for Direct Stock Return) *")}
                    </label>
                    <select
                      required
                      value={returnForm.supplier_id || ''}
                      onChange={(e) => setReturnForm({ ...returnForm, supplier_id: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      <option value="">{tr("Select Supplier")}</option>
                      {meta.suppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name} ({sup.supply_scope || 'CYCLE'})
                        </option>
                      ))}
                    </select>
                  </div>
                );
              }
              return null;
            })()}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Return Amount (₹)")}</label>
              <input
                type="number"
                required
                value={returnForm.return_amount}
                onChange={(e) => setReturnForm({ ...returnForm, return_amount: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Credit Note No.")}</label>
              <input
                type="text"
                value={returnForm.credit_note_no}
                onChange={(e) => setReturnForm({ ...returnForm, credit_note_no: e.target.value })}
                placeholder={tr("Optional CN number")}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Reason *")}</label>
              <textarea
                rows={2}
                required
                value={returnForm.reason}
                onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })}
                placeholder={tr("Damaged frame in transit / wrong variant")}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >{tr("Submit Return & Credit Note")}</button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tr("Return No")}</th>
                  <th className="px-4 py-3">{tr("Frame & Model")}</th>
                  <th className="px-4 py-3">{tr("Supplier")}</th>
                  <th className="px-4 py-3">{tr("Amount")}</th>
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
            <h3 className="text-lg font-bold text-slate-900">{tr("Add Supplier")}</h3>
            <input
              type="text"
              required
              value={supForm.name}
              onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
              placeholder={tr("Supplier / Distributor Name *")}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={supForm.branch_name}
                onChange={(e) => setSupForm({ ...supForm, branch_name: e.target.value })}
                placeholder={tr("Branch (e.g. Pune Depot)")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <SearchableStateSelect
                value={supForm.state}
                onChange={(stateName) => setSupForm({ ...supForm, state: stateName })}
                placeholder={tr("State (e.g. 27 - Maharashtra)")}
              />
            </div>
            <SearchableBankSelect
              value={supForm.bank_name || ''}
              onChange={(bankName) => setSupForm({ ...supForm, bank_name: bankName })}
              placeholder={tr("Bank Name (optional)")}
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={supForm.gstin}
                onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value.toUpperCase() })}
                placeholder={tr("GSTIN (optional)")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
              <input
                type="text"
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                placeholder={tr("Phone")}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Supply Scope</label>
              <select
                value={supForm.supply_scope || 'CYCLE'}
                onChange={(e) => setSupForm({ ...supForm, supply_scope: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="CYCLE">Cycle Only</option>
                <option value="SPARE_PARTS">Spare Parts Only</option>
                <option value="BOTH">Both (Cycle &amp; Spare Parts)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSupModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >{tr("Cancel")}</button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >{tr("Save Supplier")}</button>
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
              <p><strong>{tr("Due Date:")}</strong> {detailData.purchase.due_date?.slice(0, 10)}</p>
              <p><strong>{tr("CGST / SGST / IGST:")}</strong> ₹{detailData.purchase.cgst_total} / ₹{detailData.purchase.sgst_total} / ₹{detailData.purchase.igst_total}</p>
              <p><strong>{tr("Grand Total:")}</strong> ₹{Number(detailData.purchase.total_amount).toLocaleString('en-IN')}</p>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">{tr("Received Cycle Units (")}{detailData.cycle_units.length} PCS)
              </h4>
              <div className="space-y-2">
                {detailData.cycle_units.map((u) => (
                  <div key={u.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <p className="font-mono font-bold text-slate-900">{u.frame_number}</p>
                    <p className="text-slate-600">{u.model_name} ({u.size} / {u.color})</p>
                    {u.battery_no && (
                      <p className="text-amber-800">{tr("Battery:")}{u.battery_no} &bull; Charger: {u.charger_no} &bull; Motor: {u.motor_no}
                      </p>
                    )}
                    <p className="text-slate-700 font-semibold mt-1">{tr("Landing Cost: ₹")}{Number(u.landing_cost).toLocaleString('en-IN')} ({u.status})
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {customVarOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setCustomVarOpen(false)}>
          <form
            onSubmit={handleSaveCustomVariant}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-sm font-bold text-slate-900">Add Custom Cycle Variant</h3>
              <button type="button" onClick={() => setCustomVarOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="col-span-2">
                <label className="block font-medium text-slate-600 mb-1">Cycle Model * (pick existing or type new)</label>
                <input
                  required
                  type="text"
                  list="custom-var-models-list"
                  value={customVarForm.model_name}
                  onChange={(e) => {
                    const val = e.target.value;
                    const hit = customVarModels.find(
                      (m) => String(m.name || '').trim().toLowerCase() === val.trim().toLowerCase()
                    );
                    setCustomVarForm({
                      ...customVarForm,
                      model_name: val,
                      model_id: hit ? hit.id : '',
                      hsn_code: hit?.hsn_code || customVarForm.hsn_code,
                      gst_rate: hit?.gst_rate !== undefined ? String(hit.gst_rate) : customVarForm.gst_rate,
                    });
                  }}
                  placeholder="Type new model (e.g. Atlas Gold 26T) or pick from list"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                />
                <datalist id="custom-var-models-list">
                  {customVarModels.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.brand_name ? `${m.brand_name} ` : ''}{m.name}
                    </option>
                  ))}
                </datalist>
              </div>
              {!customVarForm.model_id && (
                <>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Brand (optional)</label>
                    <input
                      type="text"
                      list="custom-var-brands-list"
                      value={customVarForm.brand_name}
                      onChange={(e) => setCustomVarForm({ ...customVarForm, brand_name: e.target.value })}
                      placeholder="Pick or type brand (e.g. Hero)"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                    />
                    <datalist id="custom-var-brands-list">
                      {customVarBrands.map((b) => (
                        <option key={b.id || b.name} value={b.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Category (optional)</label>
                    <input
                      type="text"
                      list="custom-var-categories-list"
                      value={customVarForm.category_name}
                      onChange={(e) => setCustomVarForm({ ...customVarForm, category_name: e.target.value })}
                      placeholder="Pick or type category (e.g. MTB)"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                    />
                    <datalist id="custom-var-categories-list">
                      {customVarCategories.map((c) => (
                        <option key={c.id || c.name} value={c.name} />
                      ))}
                    </datalist>
                  </div>
                </>
              )}
              <div>
                <label className="block font-medium text-slate-600 mb-1">HSN Code</label>
                <input
                  value={customVarForm.hsn_code}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, hsn_code: e.target.value })}
                  placeholder="87120010"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">GST %</label>
                <select
                  value={customVarForm.gst_rate}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, gst_rate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                >
                  <option value="0">0%</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                  <option value="28">28%</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Size *</label>
                <input
                  required
                  value={customVarForm.size}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, size: e.target.value })}
                  placeholder="26T"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Color *</label>
                <input
                  required
                  value={customVarForm.color}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, color: e.target.value })}
                  placeholder="Matte Black"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">SKU Code (optional)</label>
                <input
                  value={customVarForm.sku_code}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, sku_code: e.target.value.toUpperCase() })}
                  placeholder="Auto-generated if blank"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 uppercase"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">MRP ₹ <span className="text-[10px] text-slate-400">(Catalog)</span></label>
                <input
                  type="number"
                  min="0"
                  value={customVarForm.mrp}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, mrp: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Selling Price ₹ <span className="text-[10px] text-slate-400">(Retail)</span></label>
                <input
                  type="number"
                  min="0"
                  value={customVarForm.default_selling_price}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, default_selling_price: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label
                  className="block font-medium text-slate-600 mb-1"
                  title="Optional prefill for this purchase line's Rate (₹). Will not overwrite an existing manual rate."
                >
                  Purchase Rate ₹ <span className="text-[10px] text-slate-400">(Optional prefill)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  value={customVarForm.purchase_rate_hint}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, purchase_rate_hint: e.target.value })}
                  placeholder="Prefills line Rate if blank"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 mb-1">Min Stock Alert</label>
                <input
                  type="number"
                  min="0"
                  value={customVarForm.min_stock_alert}
                  onChange={(e) => setCustomVarForm({ ...customVarForm, min_stock_alert: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button type="button" onClick={() => setCustomVarOpen(false)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={customVarSaving || (!customVarForm.model_id && !customVarForm.model_name.trim())} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#0F3D91] text-white disabled:opacity-50 cursor-pointer">
                {customVarSaving ? 'Saving...' : 'Create & Select Variant'}
              </button>
            </div>
          </form>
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
