import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  CreditCard,
  Eye,
  MapPin,
  MessageCircle,
  MessageSquare,
  PackageSearch,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Wrench,
  Zap,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import { emitDataUpdated, useAutoRefresh } from '../utils/dataSync';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { useNotifications } from '../context/NotificationContext';
import { POS_STRINGS } from '../i18n/posStrings';
import { formatINR } from '../utils/formatters';
import { emptyIfZero, sanitizeNumericInput } from '../utils/numericInput';
import { buildSmsInvoiceUrl, buildWhatsAppInvoiceUrl, parseScannedUnitCode, shareInvoiceWhatsAppWithPdf } from '../utils/barcodeAndWhatsapp';
import InvoicePrintModal from '../components/sales/InvoicePrintModal';
import QuotationPrintModal from '../components/sales/QuotationPrintModal';

function createEmptyManualRow(billingMode = 'GST') {
  return {
    row_key: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    cycle_unit_id: null,
    is_manual: true,
    brand_name: '',
    model_name: '',
    frame_number: '',
    size: '26T',
    color: '',
    is_electric: false,
    battery_no: '',
    motor_no: '',
    hsn_code: '87120010',
    qty: 1,
    selling_price: '',
    item_discount: '',
    gst_rate: billingMode === 'GST' ? '5' : '0',
  };
}

function PosBillingContent({ activeShop, profile }) {
  const navigate = useNavigate();
  const { id: editInvoiceId } = useParams();
  const isEditMode = Boolean(editInvoiceId);
  const { language } = useLanguage();
  const { shopSettings } = useSettings();
  const { pushToast } = useNotifications();
  const t = POS_STRINGS[language] || POS_STRINGS.en;
  const [searchParams, setSearchParams] = useSearchParams();
  const shopId = activeShop?.id || '';
  const ownerRoleStr = String(profile?.user?.role || profile?.role || profile?.access?.role || '').toUpperCase();
  const isOwner = Boolean(
    profile?.access?.isOwner ||
      profile?.access?.is_owner ||
      profile?.is_owner ||
      ['OWNER', 'SHOP_OWNER'].includes(ownerRoleStr)
  );
  const formRef = useRef(null);
  const [loadingEditInvoice, setLoadingEditInvoice] = useState(false);
  const [editingInvoiceUnits, setEditingInvoiceUnits] = useState([]);
  const customBillFields = (Array.isArray(shopSettings?.custom_bill_fields) ? shopSettings.custom_bill_fields : []).filter(
    (field) => field && field.active !== false
  );
  const posShortcuts = shopSettings?.ux_preferences?.shortcuts || {};

  const [invoiceType, setInvoiceType] = useState('RETAIL');
  const [billingMode, setBillingMode] = useState('GST');
  const [paperSize, setPaperSize] = useState('A4');
  const [invoiceTemplates, setInvoiceTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [shopProfileData, setShopProfileData] = useState(null);
  const [firmData, setFirmData] = useState(null);
  const [invoiceNo, setInvoiceNo] = useState('');
  const [shopState, setShopState] = useState('Maharashtra');
  const [accounts, setAccounts] = useState([]);

  // Customer selection / Walk-in / Quick Create
  const [customerMode, setCustomerMode] = useState('walkin'); // 'walkin' | 'existing' | 'new'
  const [editCustomerDetails, setEditCustomerDetails] = useState({
    customer_name: '',
    customer_mobile: '',
    customer_address: '',
    salesman_name: '',
  });
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerOptions, setCustomerOptions] = useState([]);
  const [customerSearchLoading, setCustomerSearchLoading] = useState(false);
  const [customerHighlightIdx, setCustomerHighlightIdx] = useState(0);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [showCustomerAddress, setShowCustomerAddress] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    full_name: '',
    mobile: '',
    address: '',
    pincode: '',
    city: '',
    state: 'Maharashtra',
    gstin: '',
  });
  const [customFieldValues, setCustomFieldValues] = useState({});

  // Cycle vs Spare Parts POS Mode
  const [posItemTab, setPosItemTab] = useState('CYCLE'); // 'CYCLE' | 'SPARE_PARTS'
  const [spareSearch, setSpareSearch] = useState('');
  const [spareResults, setSpareResults] = useState([]);
  const [spareCatalogCount, setSpareCatalogCount] = useState(0);
  const [spareShowAll, setSpareShowAll] = useState(false);
  const [spareLoading, setSpareLoading] = useState(false);
  const [cycleTypeahead, setCycleTypeahead] = useState([]);
  const [cycleTypeaheadOpen, setCycleTypeaheadOpen] = useState(false);
  const [spareCart, setSpareCart] = useState([]);
  const [sparePlanBlocked, setSparePlanBlocked] = useState('');
  const [spareSaving, setSpareSaving] = useState(false);
  const [spareActiveIdx, setSpareActiveIdx] = useState(0);
  const [showSpareStockPicker, setShowSpareStockPicker] = useState(false);
  const [spareDropdownOpen, setSpareDropdownOpen] = useState(false);

  // Inline Cart + Stock & Master Catalog Autocomplete
  const [showStockPicker, setShowStockPicker] = useState(false);
  const [frameQuery, setFrameQuery] = useState('');
  const [availableUnits, setAvailableUnits] = useState([]);
  const [masterBrands, setMasterBrands] = useState([]);
  const [catalogVariants, setCatalogVariants] = useState([]);
  const [allowBackorder, setAllowBackorder] = useState(false);
  const [swapPopoverRow, setSwapPopoverRow] = useState(null);
  const [cart, setCart] = useState(() => [createEmptyManualRow('GST')]);
  const [activeDropdown, setActiveDropdown] = useState({
    rowIdx: null,
    field: null,
    highlightIdx: 0,
    hasNavigated: false,
  });

  // Totals & Split Payment
  const [discountType, setDiscountType] = useState('FLAT');
  const [discountValue, setDiscountValue] = useState('');
  const [additionalCharges, setAdditionalCharges] = useState('');
  const [roundOff, setRoundOff] = useState('');
  const [advanceAdjusted, setAdvanceAdjusted] = useState('');
  const [paymentAutoSynced, setPaymentAutoSynced] = useState(!isEditMode);
  const [confirmClearBill, setConfirmClearBill] = useState(false);
  const [splitPayments, setSplitPayments] = useState({
    cash_amount: '',
    upi_amount: '',
    upi_account_id: '',
    bank_amount: '',
    bank_account_id: '',
    card_amount: '',
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdInvoice, setCreatedInvoice] = useState(null);
  const [waStatusNotice, setWaStatusNotice] = useState(null);
  const [createdEstimate, setCreatedEstimate] = useState(null);
  const [estimatePreviewData, setEstimatePreviewData] = useState(null);
  const [estimateAutoPrint, setEstimateAutoPrint] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [draftPreviewOpen, setDraftPreviewOpen] = useState(false);

  const loadBillingContext = useCallback(
    async (type = invoiceType) => {
      if (!shopId) return;
      try {
        const [nextRes, varRes, brandRes, tplRes] = await Promise.all([
          apiClient.get('/sales/next-number', { params: { type } }),
          apiClient.get('/masters/variants').catch(() => ({ data: { variants: [] } })),
          apiClient.get('/masters/brands').catch(() => ({ data: { brands: [] } })),
          apiClient.get('/settings/invoice-templates').catch(() => ({ data: { templates: [] } })),
        ]);
        const data = nextRes.data;
        if (!isEditMode) {
          setInvoiceNo(data.next_number || '');
          const nextMode = shopSettings?.billing?.default_billing_mode || data.default_billing_mode || 'GST';
          setBillingMode(nextMode);
        }
        setShopState(data.shop_state || 'Maharashtra');
        setAccounts(data.accounts || []);
        setCatalogVariants((varRes.data?.variants || []).filter((v) => v.is_active !== false));
        setMasterBrands((brandRes.data?.brands || []).filter((b) => b.is_active !== false));
        const tplList = tplRes.data?.templates || [];
        setInvoiceTemplates(tplList);
        if (tplRes.data?.shop_profile) setShopProfileData(tplRes.data.shop_profile);
        if (tplRes.data?.firms?.[0]) setFirmData(tplRes.data.firms[0]);
        if (tplList.length > 0 && !selectedTemplateId) {
          const defTpl = tplList.find((t) => t.is_default) || tplList[0];
          setSelectedTemplateId(defTpl.id);
          setPaperSize(defTpl.paper_size || shopSettings?.printer?.default_paper_size || 'A4');
        } else if (!selectedTemplateId && shopSettings?.printer?.default_paper_size) {
          setPaperSize(shopSettings.printer.default_paper_size);
        }
        const upiAcc = (data.accounts || []).find((a) => a.account_type === 'UPI');
        const bankAcc = (data.accounts || []).find((a) => a.account_type === 'BANK');
        setSplitPayments((sp) => ({
          ...sp,
          upi_account_id: upiAcc?.id || '',
          bank_account_id: bankAcc?.id || '',
        }));
      } catch (_err) {
        // ignore
      }
    },
    [shopId, invoiceType, isEditMode, shopSettings?.billing?.default_billing_mode, shopSettings?.printer?.default_paper_size]
  );

  useEffect(() => {
    loadBillingContext(invoiceType);
  }, [shopId, invoiceType, isEditMode]);

  useEffect(() => {
    const onSettingsUpdated = () => {
      loadBillingContext(invoiceType);
    };
    window.addEventListener('cyclepro:settings-updated', onSettingsUpdated);
    return () => window.removeEventListener('cyclepro:settings-updated', onSettingsUpdated);
  }, [loadBillingContext, invoiceType]);

  useEffect(() => {
    if (!isEditMode || !shopId || !editInvoiceId) return;
    let active = true;
    setLoadingEditInvoice(true);
    apiClient
      .get(`/sales/invoices/${editInvoiceId}`)
      .then(({ data }) => {
        if (!active || !data?.invoice) return;
        const inv = data.invoice;
        setInvoiceNo(inv.invoice_no || inv.invoice_number || '');
        setInvoiceType(inv.invoice_type || 'RETAIL');
        setBillingMode(inv.billing_mode || 'GST');
        setDiscountType(inv.discount_type || 'FLAT');
        setDiscountValue(emptyIfZero(inv.discount_value || inv.discount_amount));
        setAdditionalCharges(emptyIfZero(inv.additional_charges));
        setRoundOff(emptyIfZero(inv.round_off));
        setAdvanceAdjusted(emptyIfZero(inv.advance_adjusted));
        setCustomFieldValues(inv.custom_field_values || {});

        if (inv.customer_id && inv.customer_name && inv.customer_name !== 'Walk-in Customer') {
          setCustomerMode('existing');
          setSelectedCustomer({
            id: inv.customer_id,
            full_name: inv.customer_name,
            mobile: inv.customer_mobile || '',
            state: inv.customer_state || shopState,
            current_balance: inv.customer_current_balance || 0,
          });
          setCustomerQuery(inv.customer_name);
        } else {
          setCustomerMode('walkin');
          setSelectedCustomer(null);
          setCustomerQuery('');
        }
        setEditCustomerDetails({
          customer_name: inv.customer_name || '',
          customer_mobile: inv.customer_mobile || '',
          customer_address: inv.customer_address || '',
          salesman_name: inv.salesman_name || '',
        });

        const invItems = Array.isArray(inv.items) ? inv.items : [];
        if (invItems.length > 0) {
          setCart(
            invItems.map((it, idx) => ({
              row_key: it.id || `edit-row-${idx}`,
              cycle_unit_id: it.cycle_unit_id || null,
              is_manual: !it.cycle_unit_id,
              brand_name: it.brand_name || 'Showroom Cycle',
              model_name: it.model_name || 'Complete Bicycle',
              frame_number: it.frame_number_snapshot || it.frame_number || '',
              size: it.size || '26T',
              color: it.color || '',
              is_electric: Boolean(it.e_cycle_serials_json),
              battery_no: it.e_cycle_serials_json?.battery_no || '',
              motor_no: it.e_cycle_serials_json?.motor_no || '',
              hsn_code: it.hsn_code || '87120010',
              selling_price: emptyIfZero(it.selling_price),
              item_discount: emptyIfZero(it.item_discount),
              gst_rate: String(it.gst_rate ?? 5),
            }))
          );
          setEditingInvoiceUnits(
            invItems
              .filter((it) => it.cycle_unit_id)
              .map((it) => ({
                id: it.cycle_unit_id,
                brand_name: it.brand_name || 'Showroom Cycle',
                model_name: it.model_name || 'Complete Bicycle',
                frame_number: it.frame_number_snapshot || it.frame_number || '',
                size: it.size || '26T',
                color: it.color || '',
                is_electric: Boolean(it.e_cycle_serials_json),
                battery_no: it.e_cycle_serials_json?.battery_no || '',
                motor_no: it.e_cycle_serials_json?.motor_no || '',
                hsn_code: it.hsn_code || '87120010',
                selling_price: Number(it.selling_price || 0),
                default_gst_rate: Number(it.gst_rate ?? 5),
              }))
          );
        }

        const pays = Array.isArray(inv.payments) ? inv.payments : [];
        const sumMode = (modes) =>
          pays
            .filter((p) => modes.includes(String(p.payment_mode || '').toUpperCase()))
            .reduce((acc, p) => acc + Number(p.amount || 0), 0);
        setSplitPayments((sp) => ({
          ...sp,
          cash_amount: emptyIfZero(sumMode(['CASH'])),
          upi_amount: emptyIfZero(sumMode(['UPI'])),
          bank_amount: emptyIfZero(sumMode(['BANK', 'BANK_TRANSFER'])),
          card_amount: emptyIfZero(sumMode(['CARD'])),
        }));
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.error || 'Failed to load invoice for editing');
      })
      .finally(() => {
        if (active) setLoadingEditInvoice(false);
      });
    return () => {
      active = false;
    };
  }, [isEditMode, editInvoiceId, shopId]);

  const fetchAvailableUnits = useCallback(async () => {
    if (!shopId) return;
    try {
      const qParam = frameQuery.trim() || undefined;
      const [salesRes, availRes] = await Promise.all([
        apiClient.get('/sales/available-units', { params: { q: qParam } }).catch(() => ({ data: { units: [] } })),
        qParam ? Promise.resolve({ data: { units: [] } }) : apiClient.get('/stock/available').catch(() => ({ data: { units: [] } })),
      ]);
      const mergedMap = new Map();
      editingInvoiceUnits.forEach((u) => mergedMap.set(u.id, u));
      extractUnitsList(salesRes.data).forEach((u) => mergedMap.set(u.id, u));
      extractUnitsList(availRes.data).forEach((u) => mergedMap.set(u.id, u));
      setAvailableUnits(Array.from(mergedMap.values()));
    } catch (_err) {
      setAvailableUnits(editingInvoiceUnits);
    }
  }, [shopId, frameQuery, editingInvoiceUnits]);

  useEffect(() => {
    if (!shopId) return;
    const timer = setTimeout(() => {
      fetchAvailableUnits();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchAvailableUnits, shopId]);

  useAutoRefresh(['stock', 'sales', 'settings'], fetchAvailableUnits, { enabled: Boolean(shopId) });

  useEffect(() => {
    if (!shopId) return;
    const q = customerQuery.trim();
    if (!customerDropdownOpen && !q) {
      setCustomerOptions([]);
      setCustomerSearchLoading(false);
      setCustomerHighlightIdx(0);
      return;
    }
    const timer = setTimeout(async () => {
      setCustomerSearchLoading(true);
      try {
        const { data } = await apiClient.get('/sales/customers-quick', {
          params: { q },
        });
        setCustomerOptions(data.customers || []);
        setCustomerHighlightIdx(0);
      } catch (_err) {
        setCustomerOptions([]);
      } finally {
        setCustomerSearchLoading(false);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [shopId, customerQuery, customerDropdownOpen]);

  // Helper: Jump focus smoothly to the next enabled field inside the POS form
  function focusNextNavField(currentTarget, offset = 1) {
    const form = formRef.current;
    if (!form) return;
    const fields = Array.from(
      form.querySelectorAll('[data-pos-nav]:not(:disabled)')
    );
    const curIdx = fields.indexOf(currentTarget);
    if (curIdx >= 0 && curIdx + offset < fields.length) {
      const nextEl = fields[curIdx + offset];
      nextEl.focus();
      if (typeof nextEl.select === 'function' && nextEl.tagName === 'INPUT') {
        nextEl.select();
      }
    }
  }

  function focusElementBySelector(selector) {
    const el = formRef.current?.querySelector(selector);
    if (el && !el.disabled) {
      el.focus();
      if (typeof el.select === 'function') el.select();
      return;
    }
    requestAnimationFrame(() => {
      const deferred = formRef.current?.querySelector(selector);
      if (deferred && !deferred.disabled) {
        deferred.focus();
        if (typeof deferred.select === 'function') deferred.select();
      }
    });
  }

  function handleGenericEnterJump(e) {
    if (e.key !== 'Enter') return;
    if (e.target.tagName === 'BUTTON' && e.target.type === 'submit') return;
    e.preventDefault();
    focusNextNavField(e.target, 1);
  }

  function getRowSuggestions(row, field) {
    const brandFilter = String(row.brand_name || '').trim().toLowerCase();
    const modelFilter = String(row.model_name || '').trim().toLowerCase();

    // 1. BRAND field: Only show matching brands AFTER user types something
    if (field === 'brand') {
      if (!brandFilter) return [];
      const brandMap = new Map();
      const ensureBrand = (rawName) => {
        const clean = String(rawName || '').trim();
        if (!clean) return null;
        const key = clean.toLowerCase();
        if (!brandMap.has(key)) {
          brandMap.set(key, {
            kind: 'BRAND',
            key: `brand-${key}`,
            brand_name: clean,
            models: new Set(),
            stock_count: 0,
          });
        }
        return brandMap.get(key);
      };

      masterBrands.forEach((b) => ensureBrand(b.name));
      catalogVariants.forEach((v) => {
        const entry = ensureBrand(v.brand_name);
        if (entry && v.model_name) entry.models.add(String(v.model_name).trim().toLowerCase());
      });
      availableUnits.forEach((u) => {
        const entry = ensureBrand(u.brand_name);
        if (entry) {
          if (u.model_name) entry.models.add(String(u.model_name).trim().toLowerCase());
          entry.stock_count += 1;
        }
      });

      const matches = Array.from(brandMap.values())
        .filter((b) => {
          if (!brandFilter) return true;
          return b.brand_name.toLowerCase().includes(brandFilter);
        })
        .sort((a, b) => {
          const aLower = a.brand_name.toLowerCase();
          const bLower = b.brand_name.toLowerCase();
          const aStarts = brandFilter && aLower.startsWith(brandFilter) ? 0 : 1;
          const bStarts = brandFilter && bLower.startsWith(brandFilter) ? 0 : 1;
          if (aStarts !== bStarts) return aStarts - bStarts;
          return aLower.localeCompare(bLower);
        })
        .slice(0, 10)
        .map((b) => ({
          kind: 'BRAND',
          key: b.key,
          brand_name: b.brand_name,
          model_count: b.models.size,
          stock_count: b.stock_count,
        }));

      return matches;
    }

    // Helper: strictly match Brand when a Brand name is entered/selected
    const hasExactBrand =
      Boolean(brandFilter) &&
      (availableUnits.some((u) => String(u.brand_name || '').trim().toLowerCase() === brandFilter) ||
        catalogVariants.some((v) => String(v.brand_name || '').trim().toLowerCase() === brandFilter));

    const matchesBrand = (itemBrand) => {
      if (!brandFilter) return true;
      const b = String(itemBrand || '').trim().toLowerCase();
      return hasExactBrand ? b === brandFilter : b.includes(brandFilter);
    };

    const q = String(field === 'frame' ? row.frame_number : row.model_name)
      .trim()
      .toLowerCase();

    // Only show suggestions when something relevant has been entered
    if (field === 'frame' && !q) return [];
    if (field === 'model' && !brandFilter && !q) return [];

    const stockMatches = availableUnits
      .filter((u) => {
        if (!matchesBrand(u.brand_name)) return false;
        if (field === 'frame') {
          if (modelFilter && !String(u.model_name || '').toLowerCase().includes(modelFilter)) {
            return false;
          }
          if (!q) return true;
          return String(u.frame_number || '').toLowerCase().includes(q);
        }
        if (!q) return true;
        return (
          String(u.model_name || '').toLowerCase().includes(q) ||
          String(u.size || '').toLowerCase().includes(q) ||
          String(u.sku || '').toLowerCase().includes(q)
        );
      })
      .map((u) => ({
        kind: 'STOCK',
        key: `stk-${u.id}`,
        cycle_unit_id: u.id,
        frame_number: u.frame_number,
        purchase_price: u.purchase_price,
        brand_name: u.brand_name,
        model_name: u.model_name,
        size: u.size || '26T',
        color: u.color || '',
        is_electric: Boolean(u.is_electric),
        battery_no: u.battery_no || '',
        motor_no: u.motor_no || '',
        hsn_code: u.hsn_code || (u.is_electric ? '87116010' : '87120010'),
        selling_price: Number(u.selling_price || u.mrp || 0),
        gst_rate: Number(u.gst_rate ?? 5),
      }));

    const variantMatches =
      field === 'frame'
        ? []
        : catalogVariants
            .filter((v) => {
              if (!matchesBrand(v.brand_name)) return false;
              if (!q) return true;
              return (
                String(v.model_name || '').toLowerCase().includes(q) ||
                String(v.size || '').toLowerCase().includes(q) ||
                String(v.sku_code || '').toLowerCase().includes(q)
              );
            })
            .map((v) => ({
              kind: 'CATALOG',
              key: `cat-${v.id}`,
              cycle_unit_id: null,
              frame_number: '',
              brand_name: v.brand_name || '',
              model_name: v.model_name || '',
              size: v.size || '26T',
              color: v.color || '',
              is_electric: Boolean(v.is_electric),
              battery_no: '',
              motor_no: '',
              hsn_code: v.hsn_code || (v.is_electric ? '87116010' : '87120010'),
              selling_price: Number(v.default_selling_price || v.mrp || 0),
              gst_rate: Number(v.default_gst_rate ?? 5),
              available_stock: v.available_stock || 0,
            }));

    return [...stockMatches, ...variantMatches]
      .sort((a, b) => {
        if (!q) return 0;
        const aName = String(field === 'frame' ? a.frame_number : a.model_name).toLowerCase();
        const bName = String(field === 'frame' ? b.frame_number : b.model_name).toLowerCase();
        const aStarts = aName.startsWith(q) ? 0 : 1;
        const bStarts = bName.startsWith(q) ? 0 : 1;
        return aStarts - bStarts;
      })
      .slice(0, 10);
  }

  function applySuggestionToRow(idx, sug) {
    if (sug.kind === 'BRAND') {
      setError('');
      const currentRow = cart[idx];
      const brandChanged =
        String(currentRow?.brand_name || '').trim().toLowerCase() !==
        sug.brand_name.trim().toLowerCase();
      updateCartRow(idx, {
        brand_name: sug.brand_name,
        ...(brandChanged
          ? {
              cycle_unit_id: null,
              is_manual: true,
              model_name: '',
              frame_number: '',
            }
          : {}),
      });
      setActiveDropdown({ rowIdx: idx, field: 'model', highlightIdx: 0, hasNavigated: false });
      focusElementBySelector(`[data-row-model="${idx}"]`);
      return;
    }

    if (
      sug.cycle_unit_id &&
      cart.some((c, i) => i !== idx && c.cycle_unit_id === sug.cycle_unit_id)
    ) {
      setError(`Frame ${sug.frame_number} is already in the bill`);
      return;
    }
    setError('');
    updateCartRow(idx, {
      cycle_unit_id: sug.cycle_unit_id || null,
      is_manual: !sug.cycle_unit_id,
      brand_name: sug.brand_name,
      model_name: sug.model_name,
      frame_number: sug.frame_number || '',
      purchase_price: sug.purchase_price,
      size: sug.size || '26T',
      color: sug.color || '',
      is_electric: Boolean(sug.is_electric),
      battery_no: sug.battery_no || '',
      motor_no: sug.motor_no || '',
      hsn_code: sug.hsn_code || '87120010',
      selling_price: sug.selling_price > 0 ? String(sug.selling_price) : '',
      gst_rate: billingMode === 'GST' ? String(sug.gst_rate ?? 5) : '0',
    });
    setActiveDropdown({ rowIdx: null, field: null, highlightIdx: 0, hasNavigated: false });
    // Jump directly to Selling Price (₹) so user can verify/edit price or press Enter again!
    focusElementBySelector(`[data-row-price="${idx}"]`);
  }

  function addUnitToCart(unit) {
    if (cart.some((c) => c.cycle_unit_id === unit.id)) {
      setError(`Frame ${unit.frame_number} is already in the bill`);
      return;
    }
    setError('');
    const stockRow = {
      row_key: unit.id,
      cycle_unit_id: invoiceType === 'WHOLESALE' ? null : unit.id,
      variant_id: unit.variant_id || null,
      is_manual: false,
      frame_number: invoiceType === 'WHOLESALE' ? '' : unit.frame_number,
      purchase_price: unit.purchase_price,
      model_name: unit.model_name,
      brand_name: unit.brand_name,
      sku: unit.sku,
      size: unit.size,
      color: unit.color,
      is_electric: unit.is_electric,
      battery_no: unit.battery_no,
      motor_no: unit.motor_no,
      hsn_code: unit.hsn_code || '87120010',
      qty: 1,
      selling_price: String(Number(unit.selling_price || unit.mrp || 0) || ''),
      item_discount: '',
      gst_rate: String(Number(unit.gst_rate ?? 5)),
    };
    setCart((prev) => {
      if (
        prev.length === 1 &&
        prev[0].is_manual &&
        !prev[0].model_name &&
        !prev[0].brand_name &&
        !prev[0].frame_number &&
        !prev[0].selling_price
      ) {
        return [stockRow];
      }
      return [...prev, stockRow];
    });
    setFrameQuery('');
    setShowStockPicker(false);
  }

  async function resolveScannedQrOrFrame(rawValue) {
    const trimmed = String(rawValue || '').trim();
    if (!trimmed) return;

    // Cross-shop QR guard if CP|<shop_code>|<frame> includes a different shop code
    if (/^CP\|/i.test(trimmed) && activeShop?.shop_code) {
      const parts = trimmed.split('|');
      const scannedShop = String(parts[1] || '').trim().toUpperCase();
      const currentShop = String(activeShop.shop_code || '').trim().toUpperCase();
      if (scannedShop && currentShop && scannedShop !== currentShop) {
        const msg = `QR code belongs to another shop (${scannedShop}). Cannot add to this bill.`;
        setError(msg);
        pushToast({ type: 'error', title: 'Wrong Shop QR', message: msg });
        return;
      }
    }

    const q = parseScannedUnitCode(trimmed);
    if (!q) return;

    let exact = null;
    try {
      const { data } = await apiClient.get('/sales/available-units', { params: { q } });
      exact = extractUnitsList(data).find(
        (unit) => String(unit.frame_number || '').trim().toUpperCase() === q
      ) || null;
    } catch (err) {
      const message = err.response?.data?.error || 'Could not look up the scanned cycle unit.';
      setError(message);
      pushToast({ type: 'error', title: 'Cycle Scan Failed', message });
      return;
    }

    if (exact) {
      addUnitToCart(exact);
      setError('');
      setFrameQuery('');
      pushToast({
        type: 'success',
        title: 'Cycle Added via QR / Frame Scan',
        message: `${exact.brand_name || ''} ${exact.model_name || ''} (${exact.frame_number})`.trim(),
      });
    } else {
      const partialMatches = extractUnitsList(
        await apiClient.get('/sales/available-units', { params: { q: trimmed } }).then((r) => r.data).catch(() => ({}))
      );
      if (partialMatches.length > 0 && !/^CP\|/i.test(trimmed)) {
        setCycleTypeahead(partialMatches.slice(0, 8));
        setCycleTypeaheadOpen(true);
        setError('');
        return;
      }
      let msg = `Frame number "${q}" is already SOLD, not available, or belongs to another shop.`;
      try {
        const { data } = await apiClient.get('/stock/units', { params: { search: q } });
        const match = (data.units || []).find((u) => String(u.frame_number || '').toUpperCase() === q);
        if (match && match.status !== 'AVAILABLE') {
          msg = `Frame "${q}" is currently ${match.status} and cannot be billed again.`;
        }
      } catch {
        // ignore
      }
      setError(msg);
      pushToast({ type: 'error', title: 'QR / Frame Scan Blocked', message: msg });
    }
  }

  async function handleBarcodeEnter(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    await resolveScannedQrOrFrame(frameQuery);
  }

  async function searchSpareParts(q = spareSearch) {
    setSpareLoading(true);
    setSparePlanBlocked('');
    try {
      const { data } = await apiClient.get('/spare-parts', { params: q ? { search: q } : {} });
      const itemsList = Array.isArray(data?.items) ? data.items : [];
      setSpareResults(itemsList);
      if (!String(q || '').trim()) {
        setSpareCatalogCount(itemsList.length);
      }
      setSpareActiveIdx(0);
    } catch (err) {
      if (err?.response?.status === 403 && err?.response?.data?.code === 'PLAN_UPGRADE_REQUIRED') {
        setSparePlanBlocked(err.response.data.error || 'Upgrade to Full Suite to bill Spare Parts.');
      } else {
        setError(err?.response?.data?.error || 'Failed to search spare parts');
      }
    } finally {
      setSpareLoading(false);
    }
  }

  useEffect(() => {
    if (posItemTab !== 'SPARE_PARTS') return undefined;
    focusElementBySelector('[data-spare-search="true"]');
    const timer = setTimeout(() => {
      searchSpareParts(spareSearch);
    }, 180);
    return () => clearTimeout(timer);
  }, [posItemTab, spareSearch]);

  function addSparePartToCart(part) {
    setError('');
    const existingIdx = spareCart.findIndex((x) => x.spare_part_id === part.id);
    const targetIdx = existingIdx >= 0 ? existingIdx : spareCart.length;
    setSpareCart((prev) => {
      const idx = prev.findIndex((x) => x.spare_part_id === part.id);
      if (idx >= 0) {
        return prev.map((x, i) => (i === idx ? { ...x, qty: Number(x.qty) + 1 } : x));
      }
      return [
        ...prev,
        {
          spare_part_id: part.id,
          sku: part.sku,
          name: part.name,
          hsn_code: part.hsn_code || '8714',
          supplier_id: part.supplier_id || null,
          unit_code: part.unit_code || 'PC',
          unit_mode: part.unit_code || 'PC',
          qty: 1,
          selling_price: Number(part.selling_price || 0),
          gst_rate: Number(part.gst_rate || 0),
          stock_qty: Number(part.stock_qty || 0),
        },
      ];
    });
    setTimeout(() => focusElementBySelector(`[data-spare-qty="${targetIdx}"]`), 15);
  }

  async function handleSaveSparePartsSale() {
    setError('');
    if (spareCart.length === 0) {
      setError('Add at least one spare part to the cart.');
      return;
    }
    const mobileVal = String(
      selectedCustomer?.mobile ||
        selectedCustomer?.phone ||
        newCustomer.mobile ||
        editCustomerDetails.customer_mobile ||
        ''
    ).replace(/\D/g, '');
    const billCfg = shopSettings?.billing || {};
    const custBillMode = String(billCfg.customer_bill_mode || 'SYSTEM_DEFAULT').toUpperCase();
    const fallbackCustomPhone =
      custBillMode === 'CUSTOM' ? String(billCfg.default_customer_phone || '').replace(/\D/g, '').slice(-10) : '';
    const effectiveMobile = mobileVal || fallbackCustomPhone;
    if (!/^[6-9]\d{9}$/.test(effectiveMobile) || effectiveMobile === '0000000000') {
      setError('Valid 10-digit Indian customer mobile number is compulsory for saving a bill.');
      return;
    }
    const rawCustName =
      customerMode === 'existing'
        ? selectedCustomer?.full_name || selectedCustomer?.name || ''
        : newCustomer.full_name || editCustomerDetails.customer_name || '';
    const custName =
      rawCustName ||
      (custBillMode === 'CUSTOM' && billCfg.default_customer_name ? String(billCfg.default_customer_name).trim() : '');

    setSubmitting(true);
    setSpareSaving(true);
    try {
      const idempKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `pos-sp-${crypto.randomUUID()}`
          : `pos-sp-${Date.now()}`;
      const { data } = await apiClient.post('/spare-parts/sales', {
        customer_mobile: effectiveMobile,
        customer_name: custName || undefined,
        billing_mode: billingMode,
        place_of_supply: targetState,
        discount_type: discountType,
        discount_value: Number(discountValue) || 0,
        additional_charges: Number(additionalCharges) || 0,
        round_off: Number(roundOff) || 0,
        advance_adjusted: Number(advanceAdjusted) || 0,
        split_payments: {
          cash_amount: Number(splitPayments.cash_amount) || 0,
          upi_amount: Number(splitPayments.upi_amount) || 0,
          upi_account_id: splitPayments.upi_account_id || undefined,
          bank_amount: Number(splitPayments.bank_amount) || 0,
          bank_account_id: splitPayments.bank_account_id || undefined,
          card_amount: Number(splitPayments.card_amount) || 0,
        },
        idempotency_key: idempKey,
        items: spareCart.map((it) => ({
          spare_part_id: it.spare_part_id,
          qty: Number(it.qty || 1),
          unit_mode: it.unit_mode,
          selling_price: Number(it.selling_price || 0),
          hsn_code: it.hsn_code || '8714',
          gst_rate: billingMode === 'GST' ? Number(it.gst_rate || 0) : 0,
        })),
      });
      pushToast({
        type: 'success',
        title: 'Spare Parts Bill Saved',
        message: `Invoice ${data?.invoice?.invoice_no || ''} created.`,
      });
      let savedInvoice = data?.invoice || null;
      if (data?.invoice?.id) {
        try {
          const fullRes = await apiClient.get(`/sales/invoices/${data.invoice.id}`);
          if (fullRes?.data?.invoice) {
            savedInvoice = fullRes.data.invoice;
            setCreatedInvoice(savedInvoice);
            setPrintOpen(true);
          }
        } catch {
          // fallback: toast already shown
        }
      }
      setSpareCart([]);
      setPaymentAutoSynced(true);
      setSplitPayments((sp) => ({ ...sp, cash_amount: '', upi_amount: '', bank_amount: '', card_amount: '' }));
      setDiscountValue('');
      setAdditionalCharges('');
      setRoundOff('');
      setAdvanceAdjusted('');
      setCustomFieldValues({});
      setSelectedCustomer(null);
      setCustomerMode('walkin');
      setShowCustomerAddress(false);
      setNewCustomer({ full_name: '', mobile: '', address: '', pincode: '', city: '', state: shopState, gstin: '' });
      setCustomerQuery('');
      return savedInvoice;
      emitDataUpdated('sales');
      emitDataUpdated('stock');
      await Promise.all([searchSpareParts(spareSearch), loadBillingContext(invoiceType)]);
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to save spare parts bill');
    } finally {
      setSpareSaving(false);
      setSubmitting(false);
    }
  }

  function addManualRow() {
    setCart((prev) => {
      const next = [...prev, createEmptyManualRow(billingMode)];
      const newIdx = next.length - 1;
      focusElementBySelector(`[data-row-brand="${newIdx}"]`);
      return next;
    });
  }

  // Auto-add frame from ?frame=... URL param (e.g. from Stock Barcode Label Modal)
  useEffect(() => {
    const frameParam = searchParams.get('frame');
    if (!frameParam || !shopId) return;
    const cleanFrame = frameParam.trim().toUpperCase();
    apiClient
      .get('/sales/available-units', { params: { q: cleanFrame } })
      .then(({ data }) => {
        const match = extractUnitsList(data).find(
          (u) => String(u.frame_number || '').toUpperCase() === cleanFrame
        );
        if (match) {
          addUnitToCart(match);
        } else {
          setError(`Frame number "${cleanFrame}" is not available in stock.`);
        }
      })
      .catch(() => {})
      .finally(() => {
        searchParams.delete('frame');
        setSearchParams(searchParams, { replace: true });
      });
  }, [shopId]);

  function updateCartRow(idx, patch) {
    setCart((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function removeCartRow(idx) {
    setCart((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length > 0 ? next : [createEmptyManualRow(billingMode)];
    });
  }

  function selectCustomer(c) {
    setSelectedCustomer(c);
    setCustomerMode('existing');
    setNewCustomer({
      full_name: c.full_name || '',
      mobile: c.mobile || '',
      city: c.city || '',
      state: c.state || shopState,
      gstin: c.gstin || '',
    });
    setCustomerOptions([]);
    setCustomerDropdownOpen(false);
    setCustomerQuery('');
    focusElementBySelector('[data-row-brand="0"]');
  }

  const activeRows = cart.filter(
    (r) =>
      !r.is_manual ||
      Number(r.selling_price) > 0 ||
      String(r.model_name || '').trim() !== '' ||
      String(r.frame_number || '').trim() !== ''
  );
  const lossWarnings = activeRows.filter(
    (row) =>
      Number(row.selling_price) > 0 &&
      Number(row.purchase_price) > 0 &&
      Number(row.selling_price) < Number(row.purchase_price)
  );

  const cycleCartPcs = activeRows.reduce(
    (sum, row) => sum + (invoiceType === 'WHOLESALE' ? Math.max(1, parseInt(row.qty, 10) || 1) : 1),
    0
  );

  // Live billing totals (Cycle cart or Spare Parts cart)
  const isSparePartsMode = spareCart.length > 0 && (posItemTab === 'SPARE_PARTS' || activeRows.length === 0);
  const hasBillItems = isSparePartsMode ? spareCart.length > 0 : activeRows.length > 0;
  let subtotal = 0;
  let itemDiscounts = 0;
  let rawGst = 0;
  let totalCartPcs = 0;
  if (isSparePartsMode) {
    for (const sp of spareCart) {
      const rowQty = Math.max(1, parseInt(sp.qty, 10) || 1);
      const rate = Math.max(0, Number(sp.selling_price) || 0);
      const gross = rate * rowQty;
      const gstPct = billingMode === 'GST' ? Math.max(0, Number(sp.gst_rate) || 0) : 0;
      subtotal += gross;
      rawGst += (gross * gstPct) / 100;
      totalCartPcs += rowQty;
    }
  } else {
    for (const row of activeRows) {
      const rowQty = invoiceType === 'WHOLESALE' ? Math.max(1, parseInt(row.qty, 10) || 1) : 1;
      const sp = Math.max(0, Number(row.selling_price) || 0);
      const gross = sp * rowQty;
      const idisc = Math.min(gross, Math.max(0, Number(row.item_discount) || 0));
      const net = gross - idisc;
      const gstPct = billingMode === 'GST' ? Math.max(0, Number(row.gst_rate) || 0) : 0;
      subtotal += gross;
      itemDiscounts += idisc;
      rawGst += (net * gstPct) / 100;
      totalCartPcs += rowQty;
    }
  }
  const afterItemDisc = Math.max(0, subtotal - itemDiscounts);
  const billDisc =
    discountType === 'PERCENT'
      ? (afterItemDisc * Math.min(100, Math.max(0, Number(discountValue) || 0))) / 100
      : Math.min(afterItemDisc, Math.max(0, Number(discountValue) || 0));
  const extraCharges = Math.max(0, Number(additionalCharges) || 0);
  const taxableAmount = Math.max(0, afterItemDisc - billDisc) + extraCharges;
  const discRatio = afterItemDisc > 0 ? Math.max(0, afterItemDisc - billDisc) / afterItemDisc : 1;
  const totalTax = billingMode === 'GST' ? rawGst * discRatio : 0;
  const targetState =
    customerMode === 'existing'
      ? selectedCustomer?.state || shopState
      : customerMode === 'new'
      ? newCustomer.state || shopState
      : shopState;
  const intraState = targetState.trim().toLowerCase() === shopState.trim().toLowerCase();
  const cgstAmt = intraState ? totalTax / 2 : 0;
  const sgstAmt = intraState ? totalTax / 2 : 0;
  const igstAmt = intraState ? 0 : totalTax;
  const preRoundTotal = taxableAmount + totalTax;
  const grandTotal = Math.max(0, Number((preRoundTotal + (Number(roundOff) || 0)).toFixed(2)));

  const paidNow =
    (Number(splitPayments.cash_amount) || 0) +
    (Number(splitPayments.upi_amount) || 0) +
    (Number(splitPayments.bank_amount) || 0) +
    (Number(splitPayments.card_amount) || 0) +
    (Number(advanceAdjusted) || 0);
  const creditUdhar = Math.max(0, Number((grandTotal - paidNow).toFixed(2)));

  useEffect(() => {
    if (!paymentAutoSynced || isEditMode) return;
    const targetCash = grandTotal > 0 ? String(grandTotal.toFixed(2)) : '';
    setSplitPayments((prev) => {
      if (
        prev.cash_amount === targetCash &&
        !prev.upi_amount &&
        !prev.bank_amount &&
        !prev.card_amount
      ) {
        return prev;
      }
      return {
        ...prev,
        cash_amount: targetCash,
        upi_amount: '',
        bank_amount: '',
        card_amount: '',
      };
    });
  }, [grandTotal, paymentAutoSynced, isEditMode]);

  async function handleSaveInvoice(e) {
    if (e?.preventDefault) e.preventDefault();
    if (isSparePartsMode) {
      return await handleSaveSparePartsSale();
    }
    const activeMobileDigits = String(
      selectedCustomer ? selectedCustomer.mobile : newCustomer.mobile || ''
    ).replace(/\D/g, '');
    if (!isEditMode && activeMobileDigits.length < 10) {
      setError(
        language === 'mr'
          ? 'कृपया ग्राहकाचा १०-अंकी मोबाईल क्रमांक टाका (अनिवार्य).'
          : 'Customer Mobile No. (10 digits) is required.'
      );
      return;
    }
    if (activeRows.length === 0) {
      setError('Enter at least one cycle selling price or select a cycle from stock');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        invoice_no: invoiceNo,
        invoice_type: invoiceType,
        billing_mode: billingMode,
        place_of_supply: targetState,
        is_walkin: !selectedCustomer && !newCustomer.full_name?.trim() && !newCustomer.mobile?.trim(),
        customer_id: customerMode === 'existing' ? selectedCustomer?.id : undefined,
        new_customer:
          !selectedCustomer && (newCustomer.mobile?.trim() || newCustomer.full_name?.trim())
            ? {
                ...newCustomer,
                full_name: newCustomer.full_name?.trim() || `Customer (${newCustomer.mobile.trim()})`,
                address: [
                  newCustomer.address?.trim(),
                  newCustomer.pincode?.trim() ? `Pin: ${newCustomer.pincode.trim()}` : '',
                ]
                  .filter(Boolean)
                  .join(', '),
              }
            : undefined,
        custom_field_values: customFieldValues,
        items: (() => {
          const usedUnitIds = new Set(activeRows.map((r) => r.cycle_unit_id).filter(Boolean));
          const expandedItems = [];
          for (const c of activeRows) {
            const rowQty = invoiceType === 'WHOLESALE' ? Math.max(1, parseInt(c.qty, 10) || 1) : 1;
            const unitSp = Math.max(0, Number(c.selling_price) || 0);
            const totalDisc = Math.min(unitSp * rowQty, Math.max(0, Number(c.item_discount) || 0));
            const perUnitDisc = Number((totalDisc / rowQty).toFixed(2));
            const gstRateVal = billingMode === 'GST' ? Math.max(0, Number(c.gst_rate) || 0) : 0;
            const baseFrame = c.frame_number?.trim() || '';

            const extraStockPool = c.cycle_unit_id && rowQty > 1 && c.variant_id
              ? availableUnits.filter(
                  (u) => u.variant_id === c.variant_id && !usedUnitIds.has(u.id)
                )
              : [];

            if (invoiceType === 'WHOLESALE' && c.variant_id && !baseFrame) {
              expandedItems.push({
                variant_id: c.variant_id,
                qty: rowQty,
                selling_price: unitSp,
                item_discount: perUnitDisc,
                gst_rate: gstRateVal,
                hsn_code: c.hsn_code || (c.is_electric ? '87116010' : '87120010'),
                selected_unit_ids: Array.isArray(c.selected_unit_ids) && c.selected_unit_ids.length > 0 ? c.selected_unit_ids : undefined,
              });
              continue;
            }

            if (invoiceType === 'RETAIL' && c.variant_id && !c.cycle_unit_id && baseFrame) {
              const matchedVar = catalogVariants.find((v) => v.variant_id === c.variant_id || v.id === c.variant_id);
              const availFramesForVar = availableUnits.filter((u) => u.variant_id === c.variant_id).length;
              if (availFramesForVar === 0 && Number(matchedVar?.bulk_qty || 0) > 0) {
                expandedItems.push({
                  variant_id: c.variant_id,
                  convert_from_bulk: true,
                  frame_number: baseFrame,
                  selling_price: unitSp,
                  item_discount: perUnitDisc,
                  gst_rate: gstRateVal,
                  hsn_code: c.hsn_code || (c.is_electric ? '87116010' : '87120010'),
                });
                continue;
              }
            }

            for (let k = 0; k < rowQty; k += 1) {
              let unitIdForCopy = k === 0 ? c.cycle_unit_id || undefined : undefined;
              let manualFlag = Boolean(c.is_manual);
              let frameForCopy = k === 0 ? baseFrame || undefined : (baseFrame ? `${baseFrame}-${k + 1}` : undefined);

              if (k > 0 && c.cycle_unit_id) {
                const nextStock = extraStockPool.shift();
                if (nextStock) {
                  usedUnitIds.add(nextStock.id);
                  unitIdForCopy = nextStock.id;
                  frameForCopy = nextStock.frame_number;
                  manualFlag = false;
                } else {
                  unitIdForCopy = undefined;
                  frameForCopy = undefined;
                  manualFlag = true;
                }
              }

              expandedItems.push({
                cycle_unit_id: unitIdForCopy,
                is_manual: manualFlag,
                brand_name: c.brand_name?.trim() || 'Showroom Cycle',
                model_name:
                  c.model_name?.trim() || (c.is_electric ? 'E-Cycle (Manual)' : 'Complete Bicycle'),
                frame_number: frameForCopy,
                size: c.size?.trim() || '26T',
                color: c.color?.trim() || '',
                is_electric: Boolean(c.is_electric),
                battery_no: k === 0 ? c.battery_no?.trim() || undefined : undefined,
                motor_no: k === 0 ? c.motor_no?.trim() || undefined : undefined,
                hsn_code: c.hsn_code || (c.is_electric ? '87116010' : '87120010'),
                selling_price: unitSp,
                item_discount: k === rowQty - 1
                  ? Number((totalDisc - perUnitDisc * (rowQty - 1)).toFixed(2))
                  : perUnitDisc,
                gst_rate: gstRateVal,
              });
            }
          }
          return expandedItems;
        })(),
        discount_type: discountType,
        discount_value: Number(discountValue) || 0,
        additional_charges: Number(additionalCharges) || 0,
        round_off: Number(roundOff) || 0,
        advance_adjusted: Number(advanceAdjusted) || 0,
        allow_backorder: invoiceType === 'WHOLESALE' && allowBackorder ? true : undefined,
        split_payments: {
          cash_amount: Number(splitPayments.cash_amount) || 0,
          upi_amount: Number(splitPayments.upi_amount) || 0,
          upi_account_id: splitPayments.upi_account_id || undefined,
          bank_amount: Number(splitPayments.bank_amount) || 0,
          bank_account_id: splitPayments.bank_account_id || undefined,
          card_amount: Number(splitPayments.card_amount) || 0,
        },
      };

      if (isEditMode) {
        const editPayload = {
          ...payload,
          customer_name: editCustomerDetails.customer_name?.trim() || undefined,
          customer_mobile: editCustomerDetails.customer_mobile?.trim() || undefined,
          customer_address: editCustomerDetails.customer_address,
          salesman_name: editCustomerDetails.salesman_name,
        };
        await apiClient.put(`/sales/invoices/${editInvoiceId}`, editPayload);
        pushToast({
          type: 'success',
          title: language === 'mr' ? 'बिल अपडेट झाले!' : 'Invoice Updated!',
          message:
            language === 'mr'
              ? `${invoiceNo} यशस्वीरित्या अपडेट केले गेले.`
              : `Invoice ${invoiceNo} updated successfully.`,
        });
        emitDataUpdated('sales');
        navigate('/sales', { state: { previewInvoiceId: editInvoiceId } });
        return;
      }

      const { data } = await apiClient.post('/sales/invoices', payload);
      const detailRes = await apiClient.get(`/sales/invoices/${data.invoice.id}`);
      const savedInvoice = detailRes.data.invoice;
      setCreatedInvoice(savedInvoice);
      setPrintOpen(true);
      setCart([createEmptyManualRow(billingMode)]);
      setPaymentAutoSynced(true);
      setSplitPayments((sp) => ({ ...sp, cash_amount: '', upi_amount: '', bank_amount: '', card_amount: '' }));
      setDiscountValue('');
      setAdditionalCharges('');
      setRoundOff('');
      setAdvanceAdjusted('');
      setCustomFieldValues({});
      setSelectedCustomer(null);
      setCustomerMode('walkin');
      setShowCustomerAddress(false);
      setNewCustomer({ full_name: '', mobile: '', address: '', pincode: '', city: '', state: shopState, gstin: '' });
      setCustomerQuery('');
      emitDataUpdated('sales');
      loadBillingContext(invoiceType);
      return savedInvoice;
    } catch (err) {
      setError(err.response?.data?.error || (language === 'mr' ? 'पावती जतन करता आली नाही' : 'Failed to save invoice'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEstimation() {
    if (!hasBillItems) {
      setError(
        isSparePartsMode
          ? 'Add at least one spare part to save an estimation.'
          : 'Enter at least one cycle selling price or select a cycle from stock'
      );
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const billCfg = shopSettings?.billing || {};
      const custBillMode = String(billCfg.customer_bill_mode || 'SYSTEM_DEFAULT').toUpperCase();
      const rawEstName =
        customerMode === 'existing'
          ? selectedCustomer?.full_name || ''
          : newCustomer.full_name || '';
      const rawEstMobile =
        customerMode === 'existing'
          ? selectedCustomer?.mobile || ''
          : newCustomer.mobile || '';
      const custName =
        rawEstName ||
        (custBillMode === 'CUSTOM' && billCfg.default_customer_name
          ? String(billCfg.default_customer_name).trim()
          : custBillMode === 'PHONE' && rawEstMobile
            ? rawEstMobile
            : 'Customer');
      const custMobile =
        rawEstMobile ||
        (custBillMode === 'CUSTOM' && billCfg.default_customer_phone
          ? String(billCfg.default_customer_phone).replace(/\D/g, '').slice(-10)
          : '');
      const estPayload = {
        customer_id: customerMode === 'existing' ? selectedCustomer?.id : undefined,
        customer_name: custName,
        customer_mobile: custMobile,
        discount_amount: Number(itemDiscounts + billDisc || 0),
        items: isSparePartsMode
          ? spareCart.map((sp) => ({
              description: `${sp.name}${sp.sku ? ` (${sp.sku})` : ''} [${sp.unit_mode || 'PC'}]`,
              hsn_code: sp.hsn_code || '8714',
              frame_number: sp.sku || undefined,
              qty: Math.max(1, parseInt(sp.qty, 10) || 1),
              unit_price: Number(sp.selling_price || 0),
              discount: 0,
              gst_rate: billingMode === 'GST' ? Number(sp.gst_rate ?? 0) : 0,
            }))
          : activeRows.map((row) => ({
              unit_id: row.cycle_unit_id || undefined,
              description: [row.brand_name, row.model_name].filter(Boolean).join(' ') || row.model_name || 'Cycle',
              hsn_code: row.hsn_code || '87120010',
              frame_number: row.frame_number || undefined,
              qty: invoiceType === 'WHOLESALE' ? Math.max(1, parseInt(row.qty, 10) || 1) : 1,
              unit_price: Number(row.selling_price || 0),
              discount: Number(row.item_discount || 0),
              gst_rate: billingMode === 'GST' ? Number(row.gst_rate ?? 5) : 0,
            })),
      };
      const { data } = await apiClient.post('/sales/estimations', estPayload);
      setCreatedEstimate(data.estimation);
    } catch (err) {
      setError(err.response?.data?.error || (language === 'mr' ? 'अंदाजपत्रक जतन करता आले नाही' : 'Failed to save estimation'));
    } finally {
      setSubmitting(false);
    }
  }

  function resetBillEntries() {
    setConfirmClearBill(false);
    setCart([createEmptyManualRow(billingMode)]);
    setSpareCart([]);
    setSpareSearch('');
    setSelectedCustomer(null);
    setCustomerMode('walkin');
    setCustomerQuery('');
    setCustomerOptions([]);
    setShowCustomerAddress(false);
    setNewCustomer({ full_name: '', mobile: '', address: '', pincode: '', city: '', state: shopState, gstin: '' });
    setCustomFieldValues({});
    setPaymentAutoSynced(true);
    setSplitPayments((current) => ({ ...current, cash_amount: '', upi_amount: '', bank_amount: '', card_amount: '' }));
    setDiscountValue('');
    setAdditionalCharges('');
    setRoundOff('');
    setAdvanceAdjusted('');
    setCreatedInvoice(null);
    setCreatedEstimate(null);
    setPrintOpen(false);
    setDraftPreviewOpen(false);
    setError('');
    loadBillingContext(invoiceType);
    focusElementBySelector('[data-row-brand="0"]');
  }

  function handleNewBill() {
    if ((activeRows.length > 0 || spareCart.length > 0) && !confirmClearBill) {
      setConfirmClearBill(true);
      return;
    }
    resetBillEntries();
  }

  useEffect(() => {
    if (!isEditMode) {
      focusElementBySelector('[data-row-brand="0"]');
    }
  }, [isEditMode]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey && String(e.key || '').toLowerCase() === 'a') {
        e.preventDefault();
        addManualRow();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [billingMode]);

  useEffect(() => {
    const newBillEvent = () => handleNewBill();
    const printEvent = () => formRef.current?.requestSubmit();
    const estimateEvent = () => handleSaveEstimation();
    window.addEventListener('cyclepro:pos-new-bill', newBillEvent);
    window.addEventListener('cyclepro:pos-save-print', printEvent);
    window.addEventListener('cyclepro:pos-save-estimation', estimateEvent);
    return () => {
      window.removeEventListener('cyclepro:pos-new-bill', newBillEvent);
      window.removeEventListener('cyclepro:pos-save-print', printEvent);
      window.removeEventListener('cyclepro:pos-save-estimation', estimateEvent);
    };
  });

  useEffect(() => {
    const action = searchParams.get('shortcut');
    if (!action) return;
    const timer = window.setTimeout(() => {
      if (action === 'save-print') formRef.current?.requestSubmit();
      if (action === 'save-estimation') handleSaveEstimation();
      setSearchParams({}, { replace: true });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [searchParams, setSearchParams]);

  const upiAccounts = accounts.filter((a) => a.account_type === 'UPI');
  const bankAccounts = accounts.filter((a) => a.account_type === 'BANK');

  return (
    <div className="space-y-4">
      {isEditMode && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
          <span className="font-bold">
            {language === 'mr'
              ? `बिल बदलत आहात: ${invoiceNo || '...'}`
              : `Editing Invoice: ${invoiceNo || '...'}`}
            {loadingEditInvoice ? ' (Loading...)' : ''}
          </span>
          <Link
            to="/sales"
            className="rounded-lg border border-amber-400 bg-white px-3 py-1 font-semibold text-amber-900 hover:bg-amber-100"
          >
            {language === 'mr' ? 'संपादन रद्द करा' : 'Cancel Edit'}
          </Link>
        </div>
      )}

      {/* Top POS Bar (Responsive Wrap) */}
      <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 shrink-0">
          <Link to="/sales" className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <h2 className="text-sm font-bold text-slate-900 whitespace-nowrap">
            POS Billing ({invoiceNo})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {confirmClearBill ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1">
              <span className="font-semibold text-amber-900">Clear bill?</span>
              <button
                type="button"
                onClick={resetBillEntries}
                className="rounded bg-red-600 px-2 py-0.5 font-bold text-white hover:bg-red-700 cursor-pointer"
              >
                Yes
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearBill(false)}
                className="rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleNewBill}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              + New Bill ({posShortcuts.new_bill || 'F2'})
            </button>
          )}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 font-semibold whitespace-nowrap">
            {['RETAIL', 'WHOLESALE'].map((itemType) => (
              <button
                key={itemType}
                type="button"
                onClick={() => {
                  if (itemType === invoiceType) return;
                  setInvoiceType(itemType);
                  setSwapPopoverRow(null);
                  if (itemType === 'RETAIL') {
                    setAllowBackorder(false);
                    setCart((prev) =>
                      prev.map((r) => ({ ...r, qty: 1, selected_unit_ids: [] }))
                    );
                  } else {
                    setCart((prev) =>
                      prev.map((r) =>
                        r.variant_id
                          ? { ...r, cycle_unit_id: null, frame_number: '' }
                          : r
                      )
                    );
                  }
                }}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${
                  invoiceType === itemType ? 'bg-[#0F3D91] text-white' : 'text-slate-600'
                }`}
              >
                {itemType === 'RETAIL' ? 'Retail (RET)' : 'Wholesale (WHO)'}
              </button>
            ))}
          </div>

          <select
            value={billingMode}
            onChange={(e) => setBillingMode(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold"
          >
            <option value="GST">{t.gstInvoice}</option>
            <option value="COMPOSITION">{t.compositionBill}</option>
            <option value="NON_GST">{t.nonGstBill}</option>
          </select>

          {invoiceTemplates.length > 0 ? (
            <select
              value={selectedTemplateId}
              onChange={(e) => {
                setSelectedTemplateId(e.target.value);
                const found = invoiceTemplates.find((tpl) => tpl.id === e.target.value);
                if (found?.paper_size) setPaperSize(found.paper_size);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold max-w-[150px] xl:max-w-[205px] truncate"
            >
              {invoiceTemplates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  Print: {tpl.template_name} ({tpl.paper_size}){tpl.is_default ? ' ★' : ''}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold"
            >
              <option value="A4">{t.printA4}</option>
              <option value="A5">{t.printA5}</option>
              <option value="THERMAL_80MM">{t.printThermal}</option>
            </select>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {createdInvoice && !printOpen && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
          <span className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            Saved Invoice {createdInvoice.invoice_no} ({formatINR(createdInvoice.grand_total)})
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                const res = await shareInvoiceWhatsAppWithPdf({ invoice: createdInvoice, shopNameFallback: activeShop?.name });
                setWaStatusNotice(res);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" /> Send Bill on WhatsApp (PDF)
            </button>
            {waStatusNotice?.badge && (
              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                waStatusNotice.badge.includes('API') ? 'bg-emerald-200 text-emerald-900' : 'bg-amber-100 text-amber-800'
              }`}>
                {waStatusNotice.badge}
              </span>
            )}
            <a
              href={buildSmsInvoiceUrl(createdInvoice, activeShop?.name)}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-700 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" /> Send via SMS
            </a>
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 font-semibold text-white cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print Invoice
            </button>
            <button
              type="button"
              onClick={() => navigate('/sales')}
              className="rounded-lg border border-emerald-300 px-3 py-1 font-semibold cursor-pointer"
            >
              Go to Sales Register
            </button>
          </div>
        </div>
      )}

      {createdEstimate && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950">
          <span className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-indigo-600" />
            Saved Estimation {createdEstimate.estimate_no} ({formatINR(createdEstimate.grand_total)}) — Stock untouched
          </span>
          <div className="flex flex-wrap gap-2">
            <a
              href={buildWhatsAppInvoiceUrl(createdEstimate, activeShop?.name)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </a>
            <a
              href={buildSmsInvoiceUrl(createdEstimate, activeShop?.name)}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-700"
            >
              <MessageSquare className="w-3.5 h-3.5" /> SMS
            </a>
            <button
              type="button"
              onClick={async () => {
                try {
                  const { data } = await apiClient.get(`/sales/estimations/${createdEstimate.id}`);
                  setEstimatePreviewData(data.estimation || createdEstimate);
                  setEstimateAutoPrint(false);
                } catch {
                  setEstimatePreviewData(createdEstimate);
                  setEstimateAutoPrint(false);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" /> {language === 'mr' ? 'प्रिव्ह्यू' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  const { data } = await apiClient.get(`/sales/estimations/${createdEstimate.id}`);
                  setEstimatePreviewData(data.estimation || createdEstimate);
                  setEstimateAutoPrint(true);
                } catch {
                  setEstimatePreviewData(createdEstimate);
                  setEstimateAutoPrint(true);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> {language === 'mr' ? 'प्रिंट' : 'Print'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/sales?tab=estimations')}
              className="rounded-lg border border-indigo-300 bg-white px-3 py-1 font-semibold text-indigo-700 cursor-pointer"
            >
              View &amp; Convert in Sales
            </button>
          </div>
        </div>
      )}

      <form
        ref={formRef}
        noValidate
        onSubmit={handleSaveInvoice}
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            e.target.tagName !== 'TEXTAREA' &&
            !(e.target.tagName === 'BUTTON' && e.target.type === 'submit')
          ) {
            e.preventDefault();
          }
        }}
        className="grid grid-cols-1 min-[1100px]:grid-cols-[minmax(0,1fr)_285px] xl:grid-cols-[minmax(0,1fr)_305px] gap-3 text-xs items-start"
      >
        {/* Left Wide Panel: Customer Bar + Inline Billing Cart */}
        <div className="space-y-4 min-w-0">
          {/* Customer Details (Compact Row + Address Pin Icon) */}
          <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 space-y-2">
            <div className="space-y-2 relative">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {language === 'mr' ? 'ग्राहकाचे नाव' : 'Customer Name'}
                  </label>
                  <input
                    data-pos-nav="true"
                    value={selectedCustomer ? selectedCustomer.full_name : newCustomer.full_name}
                    onFocus={() => {
                      setCustomerDropdownOpen(true);
                      if (!selectedCustomer) setCustomerQuery(newCustomer.full_name || '');
                    }}
                    onBlur={() => setTimeout(() => setCustomerDropdownOpen(false), 180)}
                    onChange={(event) => {
                      const val = event.target.value;
                      const nextCust = { ...newCustomer, full_name: val };
                      setSelectedCustomer(null);
                      setNewCustomer(nextCust);
                      setCustomerMode(val.trim() || nextCust.mobile.trim() ? 'new' : 'walkin');
                      setCustomerQuery(val);
                      setCustomerDropdownOpen(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowDown' && customerOptions.length > 0) {
                        event.preventDefault();
                        setCustomerHighlightIdx((index) => Math.min(customerOptions.length - 1, index + 1));
                      } else if (event.key === 'ArrowUp' && customerOptions.length > 0) {
                        event.preventDefault();
                        setCustomerHighlightIdx((index) => Math.max(0, index - 1));
                      } else if (event.key === 'Enter') {
                        event.preventDefault();
                        if (customerDropdownOpen && customerOptions[customerHighlightIdx]) {
                          selectCustomer(customerOptions[customerHighlightIdx]);
                        } else {
                          focusNextNavField(event.currentTarget);
                        }
                      }
                    }}
                    placeholder={language === 'mr' ? 'ग्राहकाचे नाव किंवा शोधा...' : 'Search or enter customer name...'}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    aria-label="Customer Name"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {language === 'mr' ? 'मोबाईल क्र.' : 'Mobile No.'} <span className="text-red-600">*</span>
                  </label>
                  <input
                    data-pos-nav="true"
                    required={!isEditMode}
                    value={selectedCustomer ? selectedCustomer.mobile : newCustomer.mobile}
                    onFocus={() => {
                      setCustomerDropdownOpen(true);
                      if (!selectedCustomer) setCustomerQuery(newCustomer.mobile || '');
                    }}
                    onBlur={() => setTimeout(() => setCustomerDropdownOpen(false), 180)}
                    onChange={(event) => {
                      const val = event.target.value;
                      const nextCust = { ...newCustomer, mobile: val };
                      setSelectedCustomer(null);
                      setNewCustomer(nextCust);
                      setCustomerMode(nextCust.full_name.trim() || val.trim() ? 'new' : 'walkin');
                      setCustomerQuery(val);
                      setCustomerDropdownOpen(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowDown' && customerOptions.length > 0) {
                        event.preventDefault();
                        setCustomerHighlightIdx((index) => Math.min(customerOptions.length - 1, index + 1));
                      } else if (event.key === 'ArrowUp' && customerOptions.length > 0) {
                        event.preventDefault();
                        setCustomerHighlightIdx((index) => Math.max(0, index - 1));
                      } else if (event.key === 'Enter') {
                        event.preventDefault();
                        if (customerDropdownOpen && customerOptions[customerHighlightIdx]) {
                          selectCustomer(customerOptions[customerHighlightIdx]);
                        } else {
                          focusNextNavField(event.currentTarget);
                        }
                      }
                    }}
                    placeholder={language === 'mr' ? '१०-अंकी मोबाईल क्र. *' : '10-digit mobile number *'}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                    aria-label="Customer Mobile Number"
                  />
                </div>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowCustomerAddress((v) => !v)}
                  title={language === 'mr' ? 'पत्ता व पिनकोड जोडा' : 'Add Customer Address & Pin Code'}
                  aria-label="Toggle Customer Address and Pin Code"
                  className={`h-[30px] px-2.5 rounded-lg border inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                    showCustomerAddress || newCustomer.address || newCustomer.pincode
                      ? 'border-[#0F3D91] bg-blue-50 text-[#0F3D91]'
                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">{language === 'mr' ? 'पत्ता' : 'Address'}</span>
                </button>
              </div>

              {customerDropdownOpen && (customerOptions.length > 0 || customerSearchLoading) && (
                <div className="absolute left-0 right-0 z-20 mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-lg divide-y divide-slate-100">
                  {customerSearchLoading && (
                    <div className="px-3 py-2 text-[11px] text-slate-500">Searching old customers...</div>
                  )}
                  {customerOptions.map((customer, index) => (
                    <button
                      key={customer.id}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectCustomer(customer);
                      }}
                      className={`flex w-full items-center justify-between px-3 py-2 text-left cursor-pointer ${index === customerHighlightIdx ? 'bg-blue-50' : 'hover:bg-blue-50'}`}
                    >
                      <span>
                        <strong className="text-slate-900">{customer.full_name}</strong>{' '}
                        <span className="text-slate-500 font-mono">({customer.mobile})</span>
                      </span>
                      <span className="text-[11px]">
                        {Number(customer.current_balance) > 0 && <span className="mr-2 font-semibold text-red-600">{language === 'mr' ? 'उधार:' : 'Due:'} {formatINR(customer.current_balance)}</span>}
                        {Number(customer.advance_balance) > 0 && <span className="font-semibold text-emerald-700">Advance: {formatINR(customer.advance_balance)}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {selectedCustomer && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/50 p-2.5">
                  <div>
                    <p className="font-bold text-[#0F3D91]">
                      {language === 'mr' ? 'जुना ग्राहक:' : 'Existing Customer:'} {selectedCustomer.full_name} ({selectedCustomer.mobile})
                    </p>
                    <p className="text-[11px] text-slate-600">{selectedCustomer.state || shopState} &bull; {language === 'mr' ? 'उधार:' : 'Due:'} <strong>{formatINR(selectedCustomer.current_balance)}</strong> &bull; Advance: <strong>{formatINR(selectedCustomer.advance_balance)}</strong></p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomer(null);
                      setCustomerMode('walkin');
                      setNewCustomer({ full_name: '', mobile: '', city: '', state: shopState, gstin: '' });
                      setCustomerQuery('');
                    }}
                    className="text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                  >
                    {language === 'mr' ? 'बदला / वॉक-इन' : 'Clear / Walk-in'}
                  </button>
                </div>
              )}

              {showCustomerAddress && !selectedCustomer && (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px_110px_150px] gap-2 pt-1.5 border-t border-slate-100">
                  <input
                    data-pos-nav="true"
                    onKeyDown={handleGenericEnterJump}
                    value={newCustomer.address}
                    onChange={(e) => setNewCustomer({ ...newCustomer, address: e.target.value })}
                    placeholder={language === 'mr' ? 'पूर्ण पत्ता (Address)...' : 'Full Address...'}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    aria-label="Customer Address"
                  />
                  <input
                    data-pos-nav="true"
                    onKeyDown={handleGenericEnterJump}
                    value={newCustomer.city}
                    onChange={(e) => setNewCustomer({ ...newCustomer, city: e.target.value })}
                    placeholder={language === 'mr' ? 'गाव / शहर' : 'Village / City'}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    data-pos-nav="true"
                    onKeyDown={handleGenericEnterJump}
                    maxLength={6}
                    value={newCustomer.pincode}
                    onChange={(e) => setNewCustomer({ ...newCustomer, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                    placeholder={language === 'mr' ? 'पिनकोड' : 'Pin Code'}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                    aria-label="Customer Pin Code"
                  />
                  <input
                    data-pos-nav="true"
                    onKeyDown={handleGenericEnterJump}
                    value={newCustomer.gstin}
                    onChange={(e) => setNewCustomer({ ...newCustomer, gstin: e.target.value.toUpperCase() })}
                    placeholder="GSTIN (optional)"
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono uppercase"
                  />
                </div>
              )}

              {isEditMode && (
                <div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-0.5">
                      {language === 'mr' ? 'ग्राहकाचे नाव (संपादित करा)' : 'Edit Customer Name'}
                    </label>
                    <input
                      type="text"
                      value={editCustomerDetails.customer_name}
                      onChange={(e) => setEditCustomerDetails({ ...editCustomerDetails, customer_name: e.target.value })}
                      placeholder="Customer Name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-0.5">
                      {language === 'mr' ? 'मोबाईल क्र. (संपादित करा)' : 'Edit Mobile Number'}
                    </label>
                    <input
                      type="text"
                      value={editCustomerDetails.customer_mobile}
                      onChange={(e) => setEditCustomerDetails({ ...editCustomerDetails, customer_mobile: e.target.value })}
                      placeholder="Mobile Number"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-0.5">
                      {language === 'mr' ? 'पत्ता' : 'Edit Address'}
                    </label>
                    <input
                      type="text"
                      value={editCustomerDetails.customer_address}
                      onChange={(e) => setEditCustomerDetails({ ...editCustomerDetails, customer_address: e.target.value })}
                      placeholder="Customer Address"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold uppercase text-slate-600 mb-0.5">
                      {language === 'mr' ? 'सेल्समन नाव' : 'Salesman Name'}
                    </label>
                    <input
                      type="text"
                      value={editCustomerDetails.salesman_name}
                      onChange={(e) => setEditCustomerDetails({ ...editCustomerDetails, salesman_name: e.target.value })}
                      placeholder="Salesman Name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {customBillFields.length > 0 && (
            <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
              {customBillFields.map((field) => (
                <label key={field.id} className="text-xs font-semibold text-slate-700">
                  {field.label}{field.required && <span className="text-rose-600"> *</span>}
                  {field.field_type === 'select' ? (
                    <select
                      required={Boolean(field.required)}
                      data-pos-nav="true"
                      onKeyDown={handleGenericEnterJump}
                      value={customFieldValues[field.id] || ''}
                      onChange={(event) => setCustomFieldValues((values) => ({ ...values, [field.id]: event.target.value }))}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-normal"
                    >
                      <option value="">Select…</option>
                      {(field.options || []).map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  ) : (
                    <input
                      type={field.field_type || 'text'}
                      required={Boolean(field.required)}
                      data-pos-nav="true"
                      onKeyDown={handleGenericEnterJump}
                      value={customFieldValues[field.id] || ''}
                      onChange={(event) => setCustomFieldValues((values) => ({ ...values, [field.id]: event.target.value }))}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-normal"
                    />
                  )}
                </label>
              ))}
            </div>
          )}

          {/* Inline Billing Cart & Manual Entry with Autocomplete */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-visible min-h-[360px] flex flex-col">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 font-bold text-slate-800">
                <div className="flex bg-slate-100 p-0.5 rounded-lg text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setPosItemTab('CYCLE')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                      posItemTab === 'CYCLE' ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Bike className="w-3.5 h-3.5" />
                    Cycle ({cycleCartPcs})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPosItemTab('SPARE_PARTS');
                      if (spareResults.length === 0) searchSpareParts('');
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                      posItemTab === 'SPARE_PARTS' ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    Spare Parts ({spareCart.length})
                  </button>
                </div>
                {posItemTab === 'CYCLE' && invoiceType === 'WHOLESALE' && (
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                    Wholesale Qty Enabled
                  </span>
                )}
              </div>

              {posItemTab === 'SPARE_PARTS' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      setShowSpareStockPicker((v) => !v);
                      if (spareResults.length === 0) searchSpareParts('');
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer ${
                      showSpareStockPicker
                        ? 'border-[#0F3D91] bg-blue-50 text-[#0F3D91]'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <PackageSearch className="w-3.5 h-3.5" />
                    Select from Stock ({spareCatalogCount || spareResults.length})
                  </button>
                </div>
              )}

              {posItemTab === 'CYCLE' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowStockPicker((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold cursor-pointer ${
                    showStockPicker
                      ? 'border-[#0F3D91] bg-blue-50 text-[#0F3D91]'
                      : 'border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <PackageSearch className="w-3.5 h-3.5" />
                  {t.selectStock} ({availableUnits.length + catalogVariants.reduce((sum, v) => sum + Math.max(0, Number(v.bulk_qty || 0)), 0)})
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={addManualRow}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t.addCycle}
                </button>
              </div>
              )}
            </div>

            {posItemTab === 'SPARE_PARTS' && (
              <div className="flex-1 flex flex-col">
                {sparePlanBlocked && (
                  <div className="m-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                    {sparePlanBlocked}
                  </div>
                )}

                {/* Collapsible Spare Parts Stock Picker (opens only on "Select from Stock") */}
                {showSpareStockPicker && !sparePlanBlocked && (
                  <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                        <input
                          type="text"
                          value={spareSearch}
                          onChange={(e) => setSpareSearch(e.target.value)}
                          placeholder="Filter spare parts stock by SKU or name..."
                          className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSpareStockPicker(false)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                      {spareLoading ? (
                        <p className="text-xs text-slate-400 col-span-full py-3 text-center">Loading spare parts stock...</p>
                      ) : spareResults.length === 0 ? (
                        <p className="text-xs text-slate-400 col-span-full py-3 text-center">No matching spare parts in stock.</p>
                      ) : (
                        (spareShowAll ? spareResults : spareResults.slice(0, 24)).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => addSparePartToCart(p)}
                            className="text-left rounded-lg border border-slate-200 bg-white p-2 hover:border-[#0F3D91] hover:bg-blue-50/40 flex items-center justify-between cursor-pointer"
                          >
                            <div className="min-w-0 pr-2">
                              <div className="font-semibold text-slate-900 text-xs truncate">{p.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {p.sku} · {p.unit_code} · Stock: {p.stock_qty}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-bold text-slate-900 text-xs">{formatINR(p.selling_price)}</div>
                              <span className="text-[10px] font-semibold text-emerald-700">+ Add</span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* Clean Spare Parts Billing Table (same inline UX & Tab indexing as Cycles POS) */}
                <div className="overflow-visible flex-1">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-slate-600">
                      <tr>
                        <th className="text-left p-2.5">Spare Part (SKU / Name)</th>
                        <th className="text-left p-2.5">HSN</th>
                        <th className="text-left p-2.5">Unit</th>
                        <th className="text-right p-2.5">Qty</th>
                        <th className="text-right p-2.5">Rate ₹</th>
                        <th className="text-right p-2.5">GST %</th>
                        <th className="text-right p-2.5">Total</th>
                        <th className="p-2.5"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {spareCart.map((it, idx) => (
                        <tr key={it.spare_part_id} className="border-b">
                          <td className="p-2 font-medium">
                            {it.name} <span className="text-slate-400">({it.sku})</span>
                          </td>
                          <td className="p-2 font-mono text-[11px] text-slate-600">{it.hsn_code || '8714'}</td>
                          <td className="p-2">
                            <select
                              data-pos-nav="true"
                              data-spare-unit={idx}
                              value={it.unit_mode}
                              onKeyDown={handleGenericEnterJump}
                              onChange={(e) => setSpareCart((prev) => prev.map((x, i) => (i === idx ? { ...x, unit_mode: e.target.value } : x)))}
                              className="border rounded px-1.5 py-1 focus:border-[#0F3D91] focus:outline-none"
                            >
                              {it.unit_code === 'PR' ? (
                                <>
                                  <option value="PC">PC</option>
                                  <option value="PR">PR</option>
                                </>
                              ) : (
                                <option value={it.unit_code}>{it.unit_code}</option>
                              )}
                            </select>
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min="1"
                              data-pos-nav="true"
                              data-spare-qty={idx}
                              value={it.qty}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  focusElementBySelector(`[data-spare-rate="${idx}"]`);
                                }
                              }}
                              onChange={(e) => setSpareCart((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)))}
                              className="w-16 border rounded px-1.5 py-1 text-right focus:border-[#0F3D91] focus:outline-none"
                            />
                          </td>
                          <td className="p-2 text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              data-pos-nav="true"
                              data-spare-rate={idx}
                              value={it.selling_price}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  focusElementBySelector('[data-spare-search="true"]');
                                }
                              }}
                              onChange={(e) => setSpareCart((prev) => prev.map((x, i) => (i === idx ? { ...x, selling_price: Math.max(0, Number(e.target.value) || 0) } : x)))}
                              className="w-20 border rounded px-1.5 py-1 text-right focus:border-[#0F3D91] focus:outline-none"
                            />
                          </td>
                          <td className="p-2 text-right tabular-nums text-slate-600">
                            {billingMode === 'GST' ? `${Number(it.gst_rate || 0)}%` : '0%'}
                          </td>
                          <td className="p-2 text-right font-semibold">{formatINR(Number(it.qty) * Number(it.selling_price))}</td>
                          <td className="p-2 text-right">
                            <button type="button" onClick={() => setSpareCart((prev) => prev.filter((_, i) => i !== idx))} className="text-red-500 cursor-pointer">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}

                      {/* Inline Entry Row with Autocomplete Dropdown (only shows suggestions while typing) */}
                      <tr className="bg-blue-50/20">
                        <td className="p-2 relative" colSpan={2}>
                          <input
                            type="text"
                            data-pos-nav="true"
                            data-spare-search="true"
                            data-spare-inline-input="true"
                            value={spareSearch}
                            onFocus={() => {
                              if (spareSearch.trim()) setSpareDropdownOpen(true);
                            }}
                            onBlur={() => setTimeout(() => setSpareDropdownOpen(false), 180)}
                            onChange={(e) => {
                              const v = e.target.value;
                              setSpareSearch(v);
                              setSpareActiveIdx(0);
                              setSpareDropdownOpen(Boolean(v.trim()));
                            }}
                            onKeyDown={(e) => {
                              const visible = spareResults.slice(0, 12);
                              if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                setSpareDropdownOpen(true);
                                if (visible.length > 0) setSpareActiveIdx((prev) => (prev + 1) % visible.length);
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                setSpareDropdownOpen(true);
                                if (visible.length > 0) setSpareActiveIdx((prev) => (prev - 1 + visible.length) % visible.length);
                              } else if (e.key === 'Escape') {
                                setSpareDropdownOpen(false);
                              } else if (e.key === 'Enter') {
                                e.preventDefault();
                                e.stopPropagation();
                                if (!spareSearch.trim()) {
                                  if (spareCart.length > 0) {
                                    setSpareDropdownOpen(false);
                                    focusElementBySelector('[data-bill-discount="true"]');
                                  } else {
                                    searchSpareParts('');
                                    setSpareDropdownOpen(true);
                                  }
                                  return;
                                }
                                const picked = visible[spareActiveIdx] || visible[0];
                                if (picked) {
                                  addSparePartToCart(picked);
                                  setSpareSearch('');
                                  setSpareDropdownOpen(false);
                                } else {
                                  searchSpareParts(spareSearch);
                                  setSpareDropdownOpen(true);
                                }
                              }
                            }}
                            placeholder="Type SKU / Spare Part name (↑/↓ + Enter)..."
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#0F3D91] focus:outline-none"
                          />
                          {spareDropdownOpen && spareSearch.trim() && (
                            <div className="absolute left-2 right-2 top-full mt-0.5 z-30 rounded-lg border border-slate-200 bg-white shadow-xl max-h-52 overflow-y-auto">
                              {spareResults.length === 0 ? (
                                <div className="px-3 py-2 text-xs text-slate-400">No matching spare parts</div>
                              ) : (
                                spareResults.slice(0, 12).map((p, pIdx) => (
                                  <button
                                    key={p.id}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      addSparePartToCart(p);
                                      setSpareSearch('');
                                      setSpareDropdownOpen(false);
                                    }}
                                    className={`w-full text-left px-3 py-2 flex items-center justify-between text-xs border-b last:border-0 cursor-pointer ${
                                      pIdx === spareActiveIdx ? 'bg-blue-50 text-[#0F3D91]' : 'hover:bg-slate-50'
                                    }`}
                                  >
                                    <div>
                                      <div className="font-semibold text-slate-900">{p.name}</div>
                                      <div className="text-[10px] text-slate-500">
                                        {p.sku} · {p.unit_code} · Stock: {p.stock_qty}
                                      </div>
                                    </div>
                                    <span className="font-bold text-slate-900">{formatINR(p.selling_price)}</span>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </td>
                        <td className="p-2 text-slate-400">PC/PR</td>
                        <td className="p-2 text-right text-slate-400">1</td>
                        <td className="p-2 text-right text-slate-400">₹0</td>
                        <td className="p-2 text-right text-slate-400">{billingMode === 'GST' ? '18%' : '0%'}</td>
                        <td className="p-2 text-right text-slate-400">₹0</td>
                        <td className="p-2 text-right text-[10px] font-semibold text-[#0F3D91]">Enter ↵</td>
                      </tr>
                    </tbody>
                  </table>
                  {spareCart.length > 0 && (
                    <div className="px-3 py-2 bg-blue-50/60 border-t flex items-center justify-between text-[11px] text-slate-700">
                      <span className="font-semibold">
                        {spareCart.length} item(s) · Taxable Subtotal: {formatINR(spareCart.reduce((s, it) => s + Number(it.qty) * Number(it.selling_price), 0))}
                      </span>
                      <span className="text-[#0F3D91] font-semibold">
                        Use Bill Summary &amp; Split Payment → Preview / F8 / F4
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {posItemTab === 'CYCLE' && (
            <>

            {/* Instant QR / Barcode Scan Bar */}
            <div className="relative px-4 py-2.5 bg-blue-50/60 border-b border-slate-200 flex flex-wrap items-center gap-2">
              <QrCode className="w-4 h-4 text-[#0F3D91] shrink-0" />
              <div className="relative flex-1 min-w-[220px]">
                <input
                  type="text"
                  value={frameQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFrameQuery(val);
                    setError('');
                    const qClean = val.trim().toLowerCase();
                    if (!qClean || /^cp\|/i.test(qClean)) {
                      setCycleTypeahead([]);
                      setCycleTypeaheadOpen(false);
                      return;
                    }
                    const matches = availableUnits.filter((u) => {
                      const hay = [u.brand_name, u.model_name, u.sku, u.size, u.color, u.frame_number]
                        .filter(Boolean)
                        .join(' ')
                        .toLowerCase();
                      return hay.includes(qClean);
                    });
                    setCycleTypeahead(matches.slice(0, 8));
                    setCycleTypeaheadOpen(true);
                  }}
                  onBlur={() => setTimeout(() => setCycleTypeaheadOpen(false), 180)}
                  onKeyDown={handleBarcodeEnter}
                  onPaste={(e) => {
                    const pasted = e.clipboardData?.getData('text') || '';
                    if (/^CP\|/i.test(pasted.trim())) {
                      e.preventDefault();
                      setFrameQuery(pasted.trim());
                      setCycleTypeaheadOpen(false);
                      resolveScannedQrOrFrame(pasted.trim());
                    }
                  }}
                  placeholder={
                    language === 'mr'
                      ? 'QR कोड स्कॅन करा (CP|SHOP|FRAME) किंवा मॉडेल / फ्रेम नं. टाइप करा...'
                      : 'Scan QR (CP|SHOP|FRAME) or type Model / Brand / SKU / Frame No...'
                  }
                  aria-label="QR or Frame Scanner"
                  className="w-full rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-mono focus:border-[#0F3D91] focus:outline-none"
                />
                {cycleTypeaheadOpen && cycleTypeahead.length > 0 && (
                  <div className="absolute left-0 right-0 z-40 mt-1 rounded-lg border border-slate-200 bg-white shadow-lg max-h-60 overflow-y-auto divide-y divide-slate-100">
                    {cycleTypeahead.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          addUnitToCart(u);
                          setFrameQuery('');
                          setCycleTypeahead([]);
                          setCycleTypeaheadOpen(false);
                        }}
                        className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 flex items-center justify-between cursor-pointer"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">
                            {u.brand_name ? `${u.brand_name} ` : ''}{u.model_name}
                            <span className="ml-1 text-slate-500 font-normal">({u.size} / {u.color})</span>
                          </div>
                          <div className="text-[10px] font-mono text-[#0F3D91]">{u.frame_number}{u.sku ? ` · ${u.sku}` : ''}</div>
                        </div>
                        <span className="font-bold text-slate-900">{formatINR(u.selling_price || u.mrp)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {frameQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setFrameQuery('');
                    setCycleTypeahead([]);
                    setCycleTypeaheadOpen(false);
                    setError('');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Clear Filter
                </button>
              )}
              <button
                type="button"
                onClick={() => resolveScannedQrOrFrame(frameQuery)}
                className="rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                {language === 'mr' ? 'स्कॅन / जोडा' : 'Scan / Add'}
              </button>
            </div>

            {lossWarnings.length > 0 && (
              <div role="alert" className="mx-3 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-950">
                <p className="font-bold">Loss warning: selling price is below recorded purchase price.</p>
                <ul className="mt-1 list-inside list-disc">
                  {lossWarnings.map((row) => (
                    <li key={row.row_key}>
                      {row.frame_number || row.model_name || 'Cycle'} — Purchase {formatINR(row.purchase_price)}, selling {formatINR(row.selling_price)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {showStockPicker && (
              <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2">
                {availableUnits.length === 0 && catalogVariants.every((v) => Number(v.bulk_qty || 0) <= 0) ? (
                  <p className="py-3 text-center text-slate-500">
                    No available units in stock yet — type Brand/Model directly in the table below.
                  </p>
                ) : (
                  <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {availableUnits.slice(0, 8).map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => addUnitToCart(u)}
                        className="text-left rounded-lg border border-slate-200 bg-white p-2 hover:border-[#0F3D91] hover:bg-blue-50/40 transition cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <p className="font-mono font-bold text-[#0F3D91] flex items-center gap-1">
                            {u.frame_number}
                            {u.is_electric && <Zap className="w-3 h-3 text-emerald-600" />}
                          </p>
                          <p className="font-semibold text-slate-900">
                            {u.brand_name} {u.model_name}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold text-slate-900">{formatINR(u.selling_price)}</p>
                          <span className="text-[10px] font-semibold text-emerald-700">+ Add</span>
                        </div>
                      </button>
                    ))}
                    {catalogVariants
                      .filter((v) => Number(v.bulk_qty || 0) > 0)
                      .slice(0, 8)
                      .map((v) => {
                        const vId = v.variant_id || v.id;
                        return (
                          <button
                            key={`bulk-${vId}`}
                            type="button"
                            onClick={() =>
                              addUnitToCart({
                                id: `bulk-${vId}-${Date.now()}`,
                                variant_id: vId,
                                frame_number: '',
                                purchase_price: v.purchase_price || 0,
                                model_name: v.model_name,
                                brand_name: v.brand_name,
                                sku: v.sku,
                                size: v.size,
                                color: v.color,
                                is_electric: v.is_electric,
                                hsn_code: v.hsn_code || '87120010',
                                selling_price: v.default_selling_price || v.mrp || 0,
                                gst_rate: v.default_gst_rate ?? 5,
                              })
                            }
                            className="text-left rounded-lg border border-blue-200 bg-blue-50/30 p-2 hover:border-[#0F3D91] hover:bg-blue-50 transition cursor-pointer flex items-center justify-between"
                          >
                            <div>
                              <p className="font-mono font-bold text-[#0F3D91] text-[11px]">
                                BULK POOL &bull; {v.bulk_qty} PCS
                              </p>
                              <p className="font-semibold text-slate-900">
                                {v.brand_name} {v.model_name}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="font-bold text-slate-900">{formatINR(v.default_selling_price || v.mrp)}</p>
                              <span className="text-[10px] font-semibold text-[#0F3D91]">+ Add</span>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            <div className="overflow-x-auto overflow-y-visible flex-1">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-100 border-y border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="py-2 px-1.5 text-center w-7">#</th>
                    <th className="py-2 px-1.5 min-w-[84px]">{language === 'mr' ? 'ब्रँड' : 'Brand'}</th>
                    <th className="py-2 px-1.5 min-w-[130px]">{language === 'mr' ? 'मॉडेल / साईज' : 'Model / Size'}</th>
                    <th className="py-2 px-1.5 min-w-[120px]">{language === 'mr' ? 'फ्रेम / चेसिस नं.' : 'Frame / Serial No.'}</th>
                    {invoiceType === 'WHOLESALE' && (
                      <th className="py-2 px-1 text-center w-16 min-w-[60px]">Qty</th>
                    )}
                    <th className="py-2 px-1.5 text-right w-22 min-w-[78px]">{t.price}</th>
                    <th className="py-2 px-1 text-right w-16 min-w-[58px]">{t.discount}</th>
                    <th className="py-2 px-1 text-right w-14 min-w-[48px]">{t.gst}</th>
                    <th className="py-2 px-2 text-right w-24">{t.lineTotal}</th>
                    <th className="py-2 px-1 w-7" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cart.map((row, idx) => {
                    const rowQty = invoiceType === 'WHOLESALE' ? Math.max(1, parseInt(row.qty, 10) || 1) : 1;
                    const sp = Math.max(0, Number(row.selling_price) || 0);
                    const gross = sp * rowQty;
                    const idisc = Math.min(gross, Math.max(0, Number(row.item_discount) || 0));
                    const net = gross - idisc;
                    const gstAmt = billingMode === 'GST' ? (net * (Number(row.gst_rate) || 0)) / 100 : 0;
                    const lineTotal = net + gstAmt;

                    const isRowDropdownOpen = activeDropdown.rowIdx === idx;
                    const suggestions = isRowDropdownOpen
                      ? getRowSuggestions(row, activeDropdown.field)
                      : [];

                    const handleRowAutocompleteKeyDown = (e, field) => {
                      if (e.key === 'ArrowDown' && suggestions.length > 0) {
                        e.preventDefault();
                        setActiveDropdown((d) => ({
                          ...d,
                          highlightIdx: !d.hasNavigated
                            ? 0
                            : Math.min(suggestions.length - 1, d.highlightIdx + 1),
                          hasNavigated: true,
                        }));
                        return;
                      }
                      if (e.key === 'ArrowUp' && suggestions.length > 0) {
                        e.preventDefault();
                        setActiveDropdown((d) => ({
                          ...d,
                          highlightIdx: Math.max(0, d.highlightIdx - 1),
                          hasNavigated: true,
                        }));
                        return;
                      }
                      if (e.key === 'Escape') {
                        setActiveDropdown({ rowIdx: null, field: null, highlightIdx: 0, hasNavigated: false });
                        return;
                      }
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const typedVal = String(
                          field === 'frame'
                            ? row.frame_number
                            : field === 'brand'
                            ? row.brand_name
                            : row.model_name
                        ).trim();
                        if (
                          suggestions.length > 0 &&
                          (typedVal || activeDropdown.hasNavigated || field === 'model')
                        ) {
                          const chosen = suggestions[activeDropdown.highlightIdx] || suggestions[0];
                          applySuggestionToRow(idx, chosen);
                          return;
                        }
                        setActiveDropdown({ rowIdx: null, field: null, highlightIdx: 0, hasNavigated: false });
                        focusNextNavField(e.target, 1);
                      }
                    };

                    const renderAutocompleteDropdown = () => {
                      if (!isRowDropdownOpen || suggestions.length === 0) return null;
                      return (
                        <div className="absolute left-0 top-full min-w-[300px] z-40 mt-1 rounded-lg border border-slate-200 bg-white shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100">
                          {suggestions.map((sug, sIdx) =>
                            sug.kind === 'BRAND' ? (
                              <button
                                key={sug.key}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  applySuggestionToRow(idx, sug);
                                }}
                                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer ${
                                  sIdx === activeDropdown.highlightIdx ? 'bg-blue-50' : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 text-indigo-800">
                                    BRAND
                                  </span>
                                  <span className="font-semibold text-slate-900 truncate">{sug.brand_name}</span>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-[10px] text-slate-500">
                                    {sug.model_count} Models &bull; {sug.stock_count} Stock
                                  </div>
                                  <div className="text-[9px] text-[#0F3D91] font-semibold">Next: Model &crarr;</div>
                                </div>
                              </button>
                            ) : (
                              <button
                                key={sug.key}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  applySuggestionToRow(idx, sug);
                                }}
                                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 cursor-pointer ${
                                  sIdx === activeDropdown.highlightIdx ? 'bg-blue-50' : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                        sug.kind === 'STOCK'
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-blue-100 text-blue-800'
                                      }`}
                                    >
                                      {sug.kind === 'STOCK' ? sug.frame_number : 'CATALOG'}
                                    </span>
                                    <span className="font-semibold text-slate-900 truncate">
                                      {sug.brand_name} {sug.model_name}
                                    </span>
                                    {sug.is_electric && <Zap className="w-3 h-3 text-emerald-600 shrink-0" />}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {sug.size} {sug.color ? `• ${sug.color}` : ''} • HSN {sug.hsn_code}
                                    {sug.kind === 'CATALOG' ? ` • Stock: ${sug.available_stock} PCS` : ''}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="font-bold text-slate-900 tabular-nums">
                                    {formatINR(sug.selling_price)}
                                  </div>
                                  <div className="text-[9px] text-[#0F3D91] font-semibold">Next: Price &crarr;</div>
                                </div>
                              </button>
                            )
                          )}
                        </div>
                      );
                    };

                    return (
                      <tr key={row.row_key || row.cycle_unit_id || idx} className="align-top hover:bg-slate-50/70">
                        <td className="py-2.5 px-2 text-center font-mono text-slate-500 font-semibold pt-3">
                          {idx + 1}
                        </td>

                        {/* Brand */}
                        <td className="py-2 px-1.5 relative">
                          {row.is_manual ? (
                            <>
                              <input
                                data-pos-nav="true"
                                data-row-brand={idx}
                                value={row.brand_name}
                                onFocus={() =>
                                  setActiveDropdown({ rowIdx: idx, field: 'brand', highlightIdx: 0, hasNavigated: false })
                                }
                                onBlur={() =>
                                  setTimeout(
                                    () =>
                                      setActiveDropdown((d) =>
                                        d.rowIdx === idx && d.field === 'brand'
                                          ? { rowIdx: null, field: null, highlightIdx: 0, hasNavigated: false }
                                          : d
                                      ),
                                    150
                                  )
                                }
                                onChange={(e) => {
                                  updateCartRow(idx, { brand_name: e.target.value, cycle_unit_id: null });
                                  setActiveDropdown({ rowIdx: idx, field: 'brand', highlightIdx: 0, hasNavigated: false });
                                }}
                                onKeyDown={(e) => handleRowAutocompleteKeyDown(e, 'brand')}
                                placeholder={t.brandExample}
                                className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                              />
                              {activeDropdown.field === 'brand' && renderAutocompleteDropdown()}
                            </>
                          ) : (
                            <span className="inline-block pt-1.5 font-semibold text-slate-800">{row.brand_name}</span>
                          )}
                        </td>

                        {/* Model + Inline Size */}
                        <td className="py-2 px-1.5 relative">
                          {row.is_manual ? (
                            <div className="flex items-center gap-1">
                              <input
                                data-pos-nav="true"
                                data-row-model={idx}
                                value={row.model_name}
                                onFocus={() =>
                                  setActiveDropdown({ rowIdx: idx, field: 'model', highlightIdx: 0, hasNavigated: false })
                                }
                                onBlur={() =>
                                  setTimeout(
                                    () =>
                                      setActiveDropdown((d) =>
                                        d.rowIdx === idx && d.field === 'model'
                                          ? { rowIdx: null, field: null, highlightIdx: 0, hasNavigated: false }
                                          : d
                                      ),
                                    150
                                  )
                                }
                                onChange={(e) => {
                                  updateCartRow(idx, { model_name: e.target.value, cycle_unit_id: null });
                                  setActiveDropdown({ rowIdx: idx, field: 'model', highlightIdx: 0, hasNavigated: false });
                                }}
                                onKeyDown={(e) => handleRowAutocompleteKeyDown(e, 'model')}
                                placeholder={row.brand_name ? `${row.brand_name} Model...` : t.modelExample}
                                className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1.5 text-xs font-medium"
                              />
                              <input
                                value={row.size}
                                onChange={(e) => updateCartRow(idx, { size: e.target.value })}
                                placeholder={t.sizeExample}
                                aria-label="Cycle Size"
                                className="w-12 shrink-0 rounded border border-slate-300 px-1 py-1.5 text-[11px] text-center"
                              />
                              {activeDropdown.field === 'model' && renderAutocompleteDropdown()}
                            </div>
                          ) : (
                            <div className="pt-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-slate-900">{row.model_name}</span>
                                {row.size && (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                    {row.size}
                                  </span>
                                )}
                              </div>
                              <span className="block text-[10px] text-slate-500 font-mono">HSN: {row.hsn_code}</span>
                            </div>
                          )}
                        </td>

                        {/* Frame / Serial + E-Cycle Toggle */}
                        <td className="py-2 px-1.5 relative">
                          {row.is_manual ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1">
                                <input
                                  data-pos-nav="true"
                                  value={row.frame_number}
                                  onFocus={() =>
                                    setActiveDropdown({ rowIdx: idx, field: 'frame', highlightIdx: 0, hasNavigated: false })
                                  }
                                  onBlur={() =>
                                    setTimeout(
                                      () =>
                                        setActiveDropdown((d) =>
                                          d.rowIdx === idx && d.field === 'frame'
                                            ? { rowIdx: null, field: null, highlightIdx: 0, hasNavigated: false }
                                            : d
                                        ),
                                      150
                                    )
                                  }
                                  onChange={(e) => {
                                    updateCartRow(idx, { frame_number: e.target.value.toUpperCase() });
                                    setActiveDropdown({ rowIdx: idx, field: 'frame', highlightIdx: 0, hasNavigated: false });
                                  }}
                                  onKeyDown={(e) => handleRowAutocompleteKeyDown(e, 'frame')}
                                  placeholder={t.frameAuto}
                                  className="flex-1 min-w-[110px] rounded border border-slate-300 px-2 py-1.5 text-[11px] font-mono uppercase"
                                />
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  onClick={() =>
                                    updateCartRow(idx, {
                                      is_electric: !row.is_electric,
                                      hsn_code: !row.is_electric ? '87116010' : '87120010',
                                    })
                                  }
                                  className={`shrink-0 inline-flex items-center gap-0.5 rounded border px-1.5 py-1.5 text-[10px] font-semibold cursor-pointer ${
                                    row.is_electric
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                      : 'border-slate-300 text-slate-500 hover:text-slate-700'
                                  }`}
                                  title={t.toggleECycle}
                                >
                                  <Zap className="w-3 h-3" />
                                </button>
                              </div>
                              {activeDropdown.field === 'frame' && renderAutocompleteDropdown()}
                              {invoiceType === 'WHOLESALE' && row.variant_id && !row.frame_number && (() => {
                                const varObj = catalogVariants.find((v) => v.variant_id === row.variant_id || v.id === row.variant_id);
                                const varFrames = availableUnits.filter((u) => u.variant_id === row.variant_id);
                                const totalAvail = Number(varObj?.bulk_qty || 0) + varFrames.length;
                                return (
                                  <div className="relative flex flex-wrap items-center gap-1 pt-0.5">
                                    <span
                                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                        rowQty > totalAvail
                                          ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                          : 'bg-blue-50 text-[#0F3D91] border border-blue-200'
                                      }`}
                                    >
                                      Bulk / Auto-FIFO (Avail: {totalAvail})
                                    </span>
                                    {varFrames.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setSwapPopoverRow(swapPopoverRow === idx ? null : idx)}
                                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                      >
                                        Swap Frames
                                      </button>
                                    )}
                                    {swapPopoverRow === idx && (
                                      <div className="absolute left-0 top-full z-40 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl space-y-1 max-h-40 overflow-y-auto">
                                        <p className="text-[10px] font-bold text-slate-600">Select Specific Frames (Owner)</p>
                                        {varFrames.map((vf) => {
                                          const selIds = row.selected_unit_ids || [];
                                          const checked = selIds.includes(vf.id);
                                          return (
                                            <label key={vf.id} className="flex items-center gap-1.5 text-[11px] font-mono cursor-pointer">
                                              <input
                                                type="checkbox"
                                                checked={checked}
                                                onChange={(e) => {
                                                  const next = e.target.checked
                                                    ? [...selIds, vf.id]
                                                    : selIds.filter((id) => id !== vf.id);
                                                  updateCartRow(idx, { selected_unit_ids: next });
                                                }}
                                              />
                                              <span>{vf.frame_number}</span>
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              {invoiceType === 'RETAIL' && row.variant_id && !row.frame_number && (() => {
                                const varObj = catalogVariants.find((v) => v.variant_id === row.variant_id || v.id === row.variant_id);
                                const varFrames = availableUnits.filter((u) => u.variant_id === row.variant_id).length;
                                if (varFrames === 0 && Number(varObj?.bulk_qty || 0) > 0) {
                                  return (
                                    <p className="text-[10px] text-amber-700 font-semibold">
                                      Enter Frame No. to convert 1 Bulk unit &rarr; Retail
                                    </p>
                                  );
                                }
                                return null;
                              })()}
                              {row.is_electric && (
                                <div className="grid grid-cols-2 gap-1">
                                  <input
                                    data-pos-nav="true"
                                    onKeyDown={handleGenericEnterJump}
                                    value={row.battery_no}
                                    onChange={(e) => updateCartRow(idx, { battery_no: e.target.value })}
                                    placeholder={t.batteryOptional}
                                    className="rounded border border-slate-300 px-1.5 py-1 text-[10px] font-mono"
                                  />
                                  <input
                                    data-pos-nav="true"
                                    onKeyDown={handleGenericEnterJump}
                                    value={row.motor_no}
                                    onChange={(e) => updateCartRow(idx, { motor_no: e.target.value })}
                                    placeholder={t.motorOptional}
                                    className="rounded border border-slate-300 px-1.5 py-1 text-[10px] font-mono"
                                  />
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="pt-1">
                              <span className="inline-block rounded bg-blue-50 px-1.5 py-0.5 font-mono font-bold text-[#0F3D91]">
                                {row.frame_number}
                              </span>
                              {(row.battery_no || row.motor_no) && (
                                <span className="block text-[10px] text-slate-500 font-mono mt-0.5">
                                  {[row.battery_no ? `Bat: ${row.battery_no}` : '', row.motor_no ? `Mot: ${row.motor_no}` : ''].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Wholesale Qty */}
                        {invoiceType === 'WHOLESALE' && (
                          <td className="py-2 px-1">
                            <input
                              type="number"
                              min={1}
                              max={200}
                              step="1"
                              data-pos-nav="true"
                              onKeyDown={handleGenericEnterJump}
                              value={row.qty ?? 1}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(200, parseInt(e.target.value, 10) || 1));
                                updateCartRow(idx, { qty: val });
                              }}
                              aria-label="Wholesale Quantity"
                              className="w-16 min-w-[60px] rounded border border-indigo-300 bg-indigo-50/40 px-1 py-1.5 font-bold text-center text-[#0F3D91] tabular-nums"
                            />
                          </td>
                        )}

                        {/* Rate / Selling Price */}
                        <td className="py-2 px-1">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="0"
                            data-pos-nav="true"
                            data-row-price={idx}
                            onKeyDown={handleGenericEnterJump}
                            value={row.selling_price}
                            onChange={(e) => updateCartRow(idx, { selling_price: sanitizeNumericInput(e.target.value) })}
                            className="w-full min-w-[78px] rounded border border-slate-300 px-1.5 py-1.5 font-semibold text-right tabular-nums"
                          />
                        </td>

                        {/* Discount */}
                        <td className="py-2 px-1">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="0"
                            value={row.item_discount}
                            onChange={(e) => updateCartRow(idx, { item_discount: sanitizeNumericInput(e.target.value) })}
                            className="w-full min-w-[54px] rounded border border-slate-300 px-1.5 py-1.5 text-right tabular-nums"
                          />
                        </td>

                        {/* GST % */}
                        <td className="py-2 px-1">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="0"
                            disabled={billingMode !== 'GST'}
                            value={billingMode === 'GST' ? row.gst_rate : ''}
                            onChange={(e) => updateCartRow(idx, { gst_rate: sanitizeNumericInput(e.target.value) })}
                            className="w-full min-w-[44px] rounded border border-slate-300 px-1 py-1.5 text-right tabular-nums disabled:bg-slate-100"
                          />
                        </td>

                        {/* Line Amount */}
                        <td className="py-2 px-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap pt-3.5">
                          {formatINR(lineTotal, { decimals: 2 })}
                        </td>

                        {/* Delete */}
                        <td className="py-2 px-2 text-center pt-3">
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => removeCartRow(idx)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Remove Row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t-2 border-slate-200 text-xs font-bold text-slate-800">
                  <tr>
                    <td colSpan={invoiceType === 'WHOLESALE' ? 4 : 3} className="py-2.5 px-3">
                      {language === 'mr' ? `एकूण नग: ${totalCartPcs} PCS` : `Total Units: ${totalCartPcs} PCS`}
                    </td>
                    {invoiceType === 'WHOLESALE' && (
                      <td className="py-2.5 px-2 text-center text-[#0F3D91] tabular-nums">{totalCartPcs}</td>
                    )}
                    <td className="py-2.5 px-2 text-right tabular-nums">{formatINR(subtotal, { decimals: 2 })}</td>
                    <td className="py-2.5 px-2 text-right text-emerald-700 tabular-nums">
                      {itemDiscounts > 0 ? `-${formatINR(itemDiscounts, { decimals: 2 })}` : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-600 tabular-nums">
                      {billingMode === 'GST' ? formatINR(totalTax, { decimals: 2 }) : '0'}
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#0F3D91] tabular-nums">
                      {formatINR(preRoundTotal, { decimals: 2 })}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between text-[11px] text-slate-500">
              <button
                type="button"
                tabIndex={-1}
                onClick={addManualRow}
                className="inline-flex items-center gap-1 rounded border border-dashed border-blue-300 bg-white px-2.5 py-1 font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {language === 'mr' ? 'नवीन सायकल ओळ जोडा (Alt+A)' : 'Add Cycle Row (Alt+A)'}
              </button>
              <span className="hidden sm:inline">
                {language === 'mr' ? 'Enter = पुढचा रकाना • ↑/↓ = निवड' : 'Enter = Next Field • ↑/↓ = Select • F4 = Save & Print'}
              </span>
            </div>
            </>
            )}
          </div>
        </div>

        {/* Right Summary Panel: Compact Totals & Split Payment Settlement */}
        <div className="space-y-3 min-w-0 min-[1100px]:sticky min-[1100px]:top-4">
          <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
            <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
              <CreditCard className="w-4 h-4 text-[#0F3D91]" />
              {t.billSummary}
            </h3>

            <div className="space-y-2 border-b border-slate-200 pb-3">
              <div className="flex justify-between">
                <span className="text-slate-600">{t.subtotal}:</span>
                <span className="font-semibold tabular-nums">{formatINR(subtotal, { decimals: 2 })}</span>
              </div>
              {itemDiscounts > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>{t.itemDiscounts}:</span>
                  <span className="tabular-nums">-{formatINR(itemDiscounts, { decimals: 2 })}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">{t.billDiscount}:</span>
                <div className="flex gap-1">
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value)}
                    className="rounded border border-slate-300 px-1.5 py-1"
                  >
                    <option value="FLAT">₹</option>
                    <option value="PERCENT">%</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    data-pos-nav="true"
                    data-bill-discount="true"
                    onKeyDown={handleGenericEnterJump}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(sanitizeNumericInput(e.target.value))}
                    className="w-20 rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">{t.fittingDelivery}</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0"
                  data-pos-nav="true"
                  onKeyDown={handleGenericEnterJump}
                  value={additionalCharges}
                  onChange={(e) => setAdditionalCharges(sanitizeNumericInput(e.target.value))}
                  className="w-24 rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
                />
              </div>
              {billingMode === 'GST' && (
                <div className="flex justify-between text-slate-600">
                  <span>{intraState ? 'CGST + SGST:' : 'IGST:'}</span>
                  <span className="tabular-nums">
                    {formatINR(intraState ? cgstAmt + sgstAmt : igstAmt, { decimals: 2 })}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">{t.roundOff}:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const rounded = Math.round(preRoundTotal);
                      setRoundOff((rounded - preRoundTotal).toFixed(2));
                    }}
                    className="text-[10px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                  >
                    Auto
                  </button>
                </div>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0"
                  value={roundOff}
                  onChange={(e) => setRoundOff(sanitizeNumericInput(e.target.value, { allowNegative: true }))}
                  className="w-24 rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
                />
              </div>
              <div className="flex justify-between text-base font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                <span>{t.grandTotal}:</span>
                <span className="tabular-nums">{formatINR(grandTotal, { decimals: 2 })}</span>
              </div>
            </div>

            {/* Split Payments */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-700">{t.paymentSplit}</span>
                  {paymentAutoSynced && !isEditMode && grandTotal > 0 && (
                    <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                      Auto-Cash
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {[
                    ['cash_amount', language === 'mr' ? 'रोख' : 'Cash'],
                    ['upi_amount', 'UPI'],
                    ['bank_amount', language === 'mr' ? 'बँक' : 'Bank'],
                  ].map(([fieldKey, label]) => (
                    <button
                      key={fieldKey}
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        setPaymentAutoSynced(fieldKey === 'cash_amount');
                        setSplitPayments((sp) => ({
                          ...sp,
                          cash_amount: '',
                          upi_amount: '',
                          bank_amount: '',
                          card_amount: '',
                          [fieldKey]: grandTotal > 0 ? String(grandTotal.toFixed(2)) : '',
                        }));
                      }}
                      className="rounded border border-blue-200 bg-blue-50/70 px-2 py-0.5 text-[10px] font-bold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => {
                      setPaymentAutoSynced(false);
                      setSplitPayments((sp) => ({
                        ...sp,
                        cash_amount: '',
                        upi_amount: '',
                        bank_amount: '',
                        card_amount: '',
                      }));
                    }}
                    className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
                  >
                    {language === 'mr' ? 'उधार' : 'Due'}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">{t.cash}:</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0"
                  data-pos-nav="true"
                  onKeyDown={handleGenericEnterJump}
                  value={splitPayments.cash_amount}
                  onChange={(e) => {
                    setPaymentAutoSynced(false);
                    setSplitPayments({ ...splitPayments, cash_amount: sanitizeNumericInput(e.target.value) });
                  }}
                  className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-semibold tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">{t.upi}:</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    data-pos-nav="true"
                    onKeyDown={handleGenericEnterJump}
                    value={splitPayments.upi_amount}
                    onChange={(e) => {
                      setPaymentAutoSynced(false);
                      setSplitPayments({ ...splitPayments, upi_amount: sanitizeNumericInput(e.target.value) });
                    }}
                    className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-semibold tabular-nums"
                  />
                </div>
                {upiAccounts.length > 0 && (
                  <select
                    value={splitPayments.upi_account_id}
                    onChange={(e) => setSplitPayments({ ...splitPayments, upi_account_id: e.target.value })}
                    className="w-full rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                  >
                    {upiAccounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">{t.bank}:</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    data-pos-nav="true"
                    onKeyDown={handleGenericEnterJump}
                    value={splitPayments.bank_amount}
                    onChange={(e) => {
                      setPaymentAutoSynced(false);
                      setSplitPayments({ ...splitPayments, bank_amount: sanitizeNumericInput(e.target.value) });
                    }}
                    className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-semibold tabular-nums"
                  />
                </div>
                {bankAccounts.length > 0 && (
                  <select
                    value={splitPayments.bank_account_id}
                    onChange={(e) => setSplitPayments({ ...splitPayments, bank_account_id: e.target.value })}
                    className="w-full rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                  >
                    {bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                )}
              </div>

              {Number(selectedCustomer?.advance_balance || 0) > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-emerald-700">{t.adjustAdvance}:</span>
                  <input
                    type="number"
                    min={0}
                    max={Number(selectedCustomer.advance_balance)}
                    step="0.01"
                    placeholder="0"
                    data-pos-nav="true"
                    onKeyDown={handleGenericEnterJump}
                    value={advanceAdjusted}
                    onChange={(e) => setAdvanceAdjusted(sanitizeNumericInput(e.target.value))}
                    className="w-28 rounded border border-emerald-300 px-2 py-1 text-right font-semibold tabular-nums"
                  />
                </div>
              )}

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex justify-between font-bold">
                <span className={creditUdhar > 0 ? 'text-red-700' : 'text-emerald-700'}>
                  {creditUdhar > 0 ? t.creditBalance : t.fullySettled}
                </span>
                <span className={`tabular-nums ${creditUdhar > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                  {formatINR(creditUdhar, { decimals: 2 })}
                </span>
              </div>
            </div>

            {invoiceType === 'WHOLESALE' && isOwner && (
              <label className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowBackorder}
                  onChange={(e) => setAllowBackorder(e.target.checked)}
                />
                Allow Backorder (Owner Override if Qty &gt; Stock)
              </label>
            )}

            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!hasBillItems}
                  onClick={() => setDraftPreviewOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#0F3D91] text-[#0F3D91] py-2.5 px-2 text-xs font-bold whitespace-nowrap hover:bg-blue-50 disabled:opacity-40 cursor-pointer"
                >
                  <Eye className="w-4 h-4 shrink-0" /> Preview
                </button>
                <button
                  type="button"
                  disabled={submitting || !hasBillItems}
                  onClick={handleSaveEstimation}
                  className="inline-flex items-center justify-center rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-800 py-2.5 px-2 text-xs font-bold whitespace-nowrap hover:bg-indigo-100 disabled:opacity-40 cursor-pointer"
                >
                  Save Estimation ({posShortcuts.save_estimation || 'F8'})
                </button>
              </div>
              <button
                type="button"
                onClick={handleSaveInvoice}
                data-pos-nav="true"
                disabled={submitting || !hasBillItems}
                className="w-full rounded-xl bg-[#0F3D91] py-2.5 px-3 text-xs font-bold text-white whitespace-nowrap hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
              >
                {submitting
                  ? language === 'mr'
                    ? 'जतन होत आहे...'
                    : 'Saving...'
                  : isEditMode
                  ? language === 'mr'
                    ? 'बिल अपडेट करा (Update Invoice)'
                    : 'Update Invoice'
                  : `Save & Print Bill (${posShortcuts.save_print || 'F4'})`}
              </button>
            </div>
          </div>
        </div>
      </form>

      <InvoicePrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        invoice={createdInvoice}
        paperSizeOverride={paperSize}
        initialTemplateId={selectedTemplateId || null}
      />

      <InvoicePrintModal
        open={draftPreviewOpen}
        onClose={() => setDraftPreviewOpen(false)}
        isDraftPreview
        paperSizeOverride={paperSize}
        initialTemplateId={selectedTemplateId || null}
        onSaveBeforeWhatsapp={async () => {
          const saved = await handleSaveInvoice(null);
          if (saved?.id) setDraftPreviewOpen(false);
          return saved || null;
        }}
        invoice={
          draftPreviewOpen
            ? {
                invoice_no: invoiceNo || 'DRAFT-PREVIEW',
                invoice_type: invoiceType,
                billing_mode: billingMode,
                invoice_date: new Date().toISOString(),
                custom_field_values: customFieldValues,
                custom_bill_fields: shopSettings?.custom_bill_fields || [],
                payment_status: creditUdhar > 0 ? (paidNow > 0 ? 'PARTIAL' : 'UNPAID') : 'PAID',
                customer_name:
                  customerMode === 'existing'
                    ? selectedCustomer?.full_name || 'Customer'
                    : customerMode === 'new'
                    ? newCustomer.full_name || 'New Customer'
                    : 'Walk-in Customer',
                customer_mobile:
                  customerMode === 'existing'
                    ? selectedCustomer?.mobile || ''
                    : customerMode === 'new'
                    ? newCustomer.mobile || ''
                    : '',
                customer_address: selectedCustomer?.address || '',
                customer_city:
                  customerMode === 'existing'
                    ? selectedCustomer?.city || ''
                    : customerMode === 'new'
                    ? newCustomer.city || ''
                    : '',
                customer_state: targetState,
                customer_gstin:
                  customerMode === 'existing'
                    ? selectedCustomer?.gstin || ''
                    : customerMode === 'new'
                    ? newCustomer.gstin || ''
                    : '',
                customer_current_balance: Number(selectedCustomer?.current_balance || 0),
                shop_name: activeShop?.name || shopProfileData?.name || 'CyclePro Showroom',
                shop_legal_name: shopProfileData?.legal_name || activeShop?.name || '',
                shop_address: firmData?.address || shopProfileData?.address || '',
                shop_city: shopProfileData?.city || '',
                shop_state: shopState,
                shop_state_code: firmData?.state_code || shopProfileData?.state_code || '',
                shop_pincode: shopProfileData?.pincode || '',
                shop_phone: shopProfileData?.phone || '',
                shop_whatsapp_no: shopProfileData?.whatsapp_no || '',
                shop_email: shopProfileData?.email || '',
                shop_logo_url: shopProfileData?.logo_url || '',
                firm_legal_name: firmData?.legal_name || shopProfileData?.legal_name || activeShop?.name || '',
                firm_gstin: firmData?.gstin || shopProfileData?.gstin || '',
                firm_pan: firmData?.pan || '',
                firm_state: firmData?.state || shopState,
                firm_state_code: firmData?.state_code || '',
                firm_bank_name: firmData?.bank_name || '',
                firm_account_no: firmData?.account_no || '',
                firm_ifsc_code: firmData?.ifsc_code || '',
                firm_upi_id: firmData?.upi_id || '',
                firm_jurisdiction_city: firmData?.jurisdiction_city || '',
                subtotal,
                discount_amount: itemDiscounts + billDisc,
                additional_charges: extraCharges,
                taxable_amount: taxableAmount,
                cgst_amount: cgstAmt,
                sgst_amount: sgstAmt,
                igst_amount: igstAmt,
                round_off: Number(roundOff) || 0,
                grand_total: grandTotal,
                paid_amount: paidNow,
                balance_amount: creditUdhar,
                payments: [
                  Number(splitPayments.cash_amount) > 0 && { id: 'dc', payment_mode: 'CASH', amount: Number(splitPayments.cash_amount) },
                  Number(splitPayments.upi_amount) > 0 && { id: 'du', payment_mode: 'UPI', amount: Number(splitPayments.upi_amount) },
                  Number(splitPayments.bank_amount) > 0 && { id: 'db', payment_mode: 'BANK', amount: Number(splitPayments.bank_amount) },
                ].filter(Boolean),
                items: isSparePartsMode
                  ? spareCart.map((sp, rIdx) => {
                      const rowQty = Math.max(1, parseInt(sp.qty, 10) || 1);
                      const rate = Math.max(0, Number(sp.selling_price) || 0);
                      const net = rate * rowQty;
                      const gstPct = billingMode === 'GST' ? Math.max(0, Number(sp.gst_rate) || 0) : 0;
                      const gstAmt = (net * gstPct) / 100;
                      return {
                        id: sp.spare_part_id || rIdx,
                        brand_name: 'Spare Part',
                        model_name: sp.name || sp.sku || 'Spare Part',
                        size: sp.unit_mode || 'PC',
                        color: '',
                        hsn_code: sp.hsn_code || '8714',
                        frame_number_snapshot: sp.sku || '',
                        mrp: rate,
                        qty: rowQty,
                        selling_price: rate,
                        item_discount: 0,
                        gst_rate: gstPct,
                        gst_amount: gstAmt,
                        line_total: net + gstAmt,
                      };
                    })
                  : activeRows.map((c, rIdx) => {
                  const sp = Math.max(0, Number(c.selling_price) || 0);
                  const idisc = Math.min(sp, Math.max(0, Number(c.item_discount) || 0));
                  const net = sp - idisc;
                  const gstPct = billingMode === 'GST' ? Math.max(0, Number(c.gst_rate) || 0) : 0;
                  const gstAmt = (net * gstPct) / 100;
                  return {
                    id: c.row_key || rIdx,
                    brand_name: c.brand_name || 'Showroom Cycle',
                    model_name: c.model_name || 'Complete Bicycle',
                    size: c.size || '26T',
                    color: c.color || '',
                    hsn_code: c.hsn_code || '87120010',
                    frame_number_snapshot: c.frame_number || 'AUTO-GENERATED',
                    e_cycle_serials_json:
                      c.is_electric || c.battery_no || c.motor_no
                        ? { battery_no: c.battery_no || null, motor_no: c.motor_no || null }
                        : null,
                    mrp: sp,
                    qty: 1,
                    selling_price: sp,
                    item_discount: idisc,
                    gst_rate: gstPct,
                    gst_amount: gstAmt,
                    line_total: net + gstAmt,
                  };
                }),
              }
            : null
        }
      />

      <QuotationPrintModal
        open={Boolean(estimatePreviewData)}
        onClose={() => {
          setEstimatePreviewData(null);
          setEstimateAutoPrint(false);
        }}
        data={estimatePreviewData}
        activeShop={activeShop}
        autoPrint={estimateAutoPrint}
      />
    </div>
  );
}

function extractUnitsList(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.units)) return payload.units;
  if (Array.isArray(payload.data?.units)) return payload.data.units;
  if (Array.isArray(payload.data)) return payload.data;
  return [];
}

export default function PosBillingPage() {
  return (
    <AppShell>
      {({ activeShop, profile }) => <PosBillingContent activeShop={activeShop} profile={profile} />}
    </AppShell>
  );
}
