import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Barcode,
  CheckCircle2,
  CreditCard,
  MessageCircle,
  Printer,
  Trash2,
  UserPlus,
  Zap,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { formatINR } from '../utils/formatters';
import { buildWhatsAppInvoiceUrl } from '../utils/barcodeAndWhatsapp';
import InvoicePrintModal from '../components/sales/InvoicePrintModal';

function PosBillingContent({ activeShop }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopId = activeShop?.id || '';

  const [invoiceType, setInvoiceType] = useState('RETAIL');
  const [billingMode, setBillingMode] = useState('GST');
  const [paperSize, setPaperSize] = useState('A4');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [shopState, setShopState] = useState('Maharashtra');
  const [accounts, setAccounts] = useState([]);

  // Customer selection / Walk-in / Quick Create
  const [customerMode, setCustomerMode] = useState('walkin'); // 'walkin' | 'existing' | 'new'
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerOptions, setCustomerOptions] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [newCustomer, setNewCustomer] = useState({
    full_name: '',
    mobile: '',
    city: '',
    state: 'Maharashtra',
    gstin: '',
  });

  // Frame scanner / search
  const [frameQuery, setFrameQuery] = useState('');
  const [availableUnits, setAvailableUnits] = useState([]);
  const [cart, setCart] = useState([]);

  // Totals & Split Payment
  const [discountType, setDiscountType] = useState('FLAT');
  const [discountValue, setDiscountValue] = useState(0);
  const [additionalCharges, setAdditionalCharges] = useState(0);
  const [roundOff, setRoundOff] = useState(0);
  const [advanceAdjusted, setAdvanceAdjusted] = useState(0);
  const [splitPayments, setSplitPayments] = useState({
    cash_amount: 0,
    upi_amount: 0,
    upi_account_id: '',
    bank_amount: 0,
    bank_account_id: '',
    card_amount: 0,
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdInvoice, setCreatedInvoice] = useState(null);
  const [printOpen, setPrintOpen] = useState(false);

  const loadBillingContext = useCallback(
    async (type = invoiceType) => {
      if (!shopId) return;
      try {
        const { data } = await apiClient.get('/sales/next-number', { params: { type } });
        setInvoiceNo(data.next_number || '');
        setShopState(data.shop_state || 'Maharashtra');
        setBillingMode(data.default_billing_mode || 'GST');
        setAccounts(data.accounts || []);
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
    [shopId, invoiceType]
  );

  useEffect(() => {
    loadBillingContext(invoiceType);
  }, [shopId, invoiceType]);

  useEffect(() => {
    if (!shopId) return;
    const timer = setTimeout(async () => {
      try {
        const { data } = await apiClient.get('/sales/available-units', {
          params: { q: frameQuery.trim() || undefined },
        });
        setAvailableUnits(data.units || []);
      } catch (_err) {
        setAvailableUnits([]);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [shopId, frameQuery]);

  useEffect(() => {
    if (!shopId || customerMode !== 'existing') return;
    const timer = setTimeout(async () => {
      try {
        const { data } = await apiClient.get('/sales/customers-quick', {
          params: { q: customerQuery.trim() || undefined },
        });
        setCustomerOptions(data.customers || []);
      } catch (_err) {
        setCustomerOptions([]);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [shopId, customerMode, customerQuery]);

  function addUnitToCart(unit) {
    if (cart.some((c) => c.cycle_unit_id === unit.id)) {
      setError(`Frame ${unit.frame_number} is already in the cart`);
      return;
    }
    setError('');
    setCart((prev) => [
      ...prev,
      {
        cycle_unit_id: unit.id,
        frame_number: unit.frame_number,
        model_name: unit.model_name,
        brand_name: unit.brand_name,
        sku: unit.sku,
        size: unit.size,
        color: unit.color,
        is_electric: unit.is_electric,
        battery_no: unit.battery_no,
        motor_no: unit.motor_no,
        hsn_code: unit.hsn_code || '87120010',
        selling_price: Number(unit.selling_price || unit.mrp || 0),
        item_discount: 0,
        gst_rate: Number(unit.gst_rate ?? 5),
      },
    ]);
    setFrameQuery('');
  }

  async function handleBarcodeEnter(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = frameQuery.trim().toUpperCase();
    if (!q) return;

    let exact = availableUnits.find((u) => u.frame_number.toUpperCase() === q);
    if (!exact) {
      try {
        const { data } = await apiClient.get('/sales/available-units', { params: { q } });
        const units = data.units || [];
        exact = units.find((u) => u.frame_number.toUpperCase() === q) || (units.length === 1 ? units[0] : null);
      } catch {
        // ignore
      }
    }

    if (exact) {
      addUnitToCart(exact);
      setError('');
    } else if (availableUnits.length === 1) {
      addUnitToCart(availableUnits[0]);
      setError('');
    } else {
      setError(`Frame number "${q}" is not available or already sold.`);
    }
  }

  // Auto-add frame from ?frame=... URL param (e.g. from Stock Barcode Label Modal)
  useEffect(() => {
    const frameParam = searchParams.get('frame');
    if (!frameParam || !shopId) return;
    const cleanFrame = frameParam.trim().toUpperCase();
    apiClient
      .get('/sales/available-units', { params: { q: cleanFrame } })
      .then(({ data }) => {
        const match = (data.units || []).find(
          (u) => u.frame_number.toUpperCase() === cleanFrame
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

  // Live billing totals
  let subtotal = 0;
  let itemDiscounts = 0;
  let rawGst = 0;
  for (const row of cart) {
    const sp = Math.max(0, Number(row.selling_price) || 0);
    const idisc = Math.min(sp, Math.max(0, Number(row.item_discount) || 0));
    const net = sp - idisc;
    const gstPct = billingMode === 'GST' ? Math.max(0, Number(row.gst_rate) || 0) : 0;
    subtotal += sp;
    itemDiscounts += idisc;
    rawGst += (net * gstPct) / 100;
  }
  const afterItemDisc = Math.max(0, subtotal - itemDiscounts);
  const billDisc =
    discountType === 'PERCENT'
      ? (afterItemDisc * Math.min(100, Math.max(0, Number(discountValue) || 0))) / 100
      : Math.min(afterItemDisc, Math.max(0, Number(discountValue) || 0));
  const taxableAmount = Math.max(0, afterItemDisc - billDisc) + Math.max(0, Number(additionalCharges) || 0);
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
  const grandTotal = Math.max(0, taxableAmount + totalTax + (Number(roundOff) || 0));

  const paidNow =
    (Number(splitPayments.cash_amount) || 0) +
    (Number(splitPayments.upi_amount) || 0) +
    (Number(splitPayments.bank_amount) || 0) +
    (Number(splitPayments.card_amount) || 0) +
    (Number(advanceAdjusted) || 0);
  const creditUdhar = Math.max(0, grandTotal - paidNow);

  async function handleSaveInvoice(e) {
    e.preventDefault();
    if (cart.length === 0) {
      setError('Add at least one cycle unit by Frame Number');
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
        is_walkin: customerMode === 'walkin',
        customer_id: customerMode === 'existing' ? selectedCustomer?.id : undefined,
        new_customer: customerMode === 'new' ? newCustomer : undefined,
        items: cart.map((c) => ({
          cycle_unit_id: c.cycle_unit_id,
          hsn_code: c.hsn_code,
          selling_price: Number(c.selling_price),
          item_discount: Number(c.item_discount) || 0,
          gst_rate: Number(c.gst_rate) || 0,
        })),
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
      };

      const { data } = await apiClient.post('/sales/invoices', payload);
      const detailRes = await apiClient.get(`/sales/invoices/${data.invoice.id}`);
      setCreatedInvoice(detailRes.data.invoice);
      setPrintOpen(true);
      setCart([]);
      setSplitPayments((sp) => ({ ...sp, cash_amount: 0, upi_amount: 0, bank_amount: 0, card_amount: 0 }));
      setDiscountValue(0);
      window.dispatchEvent(new Event('cyclepro:data-updated'));
      loadBillingContext(invoiceType);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save invoice');
    } finally {
      setSubmitting(false);
    }
  }

  const upiAccounts = accounts.filter((a) => a.account_type === 'UPI');
  const bankAccounts = accounts.filter((a) => a.account_type === 'BANK');

  return (
    <div className="space-y-4">
      {/* Top POS Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/sales" className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h2 className="text-base font-bold text-slate-900">POS &amp; Cycle Billing ({invoiceNo})</h2>
            <p className="text-xs text-slate-500">
              Complete Bicycles &amp; E-Cycles (PCS) &bull; Concurrency-locked Frame Selection
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Retail / Wholesale Switch */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 font-semibold">
            {['RETAIL', 'WHOLESALE'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setInvoiceType(t)}
                className={`px-3 py-1 rounded-md cursor-pointer ${
                  invoiceType === t ? 'bg-[#0F3D91] text-white' : 'text-slate-600'
                }`}
              >
                {t === 'RETAIL' ? 'Retail (RET)' : 'Wholesale (WHO)'}
              </button>
            ))}
          </div>

          <select
            value={billingMode}
            onChange={(e) => setBillingMode(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
          >
            <option value="GST">GST Tax Invoice</option>
            <option value="COMPOSITION">Composition Bill</option>
            <option value="NON_GST">Non-GST Bill</option>
          </select>

          <select
            value={paperSize}
            onChange={(e) => setPaperSize(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
          >
            <option value="A4">Print: A4 Invoice</option>
            <option value="A5">Print: A5 Half-Page</option>
            <option value="80MM">Print: 80mm Thermal</option>
            <option value="58MM">Print: 58mm Thermal</option>
          </select>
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
            <a
              href={buildWhatsAppInvoiceUrl(createdInvoice, activeShop?.name)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" /> Send Bill on WhatsApp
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

      <form onSubmit={handleSaveInvoice} className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
        {/* Left 8 Cols: Customer Bar, Frame Scanner, Cart */}
        <div className="lg:col-span-8 space-y-4">
          {/* Customer Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800">Customer Details</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 font-semibold">
                {[
                  { id: 'walkin', label: 'Walk-in' },
                  { id: 'existing', label: 'Search Existing' },
                  { id: 'new', label: '+ Quick New Customer' },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCustomerMode(m.id)}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      customerMode === m.id ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {customerMode === 'existing' && (
              <div className="space-y-2">
                <input
                  value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  placeholder="Search Customer by Name, Mobile, or CUS-000001..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                {customerOptions.length > 0 && (
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {customerOptions.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomer(c);
                          setCustomerOptions([]);
                        }}
                        className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-blue-50 cursor-pointer"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{c.full_name}</span>{' '}
                          <span className="text-slate-500">({c.mobile})</span>
                        </div>
                        <div className="text-[11px]">
                          {Number(c.current_balance) > 0 && (
                            <span className="text-red-600 font-semibold mr-2">
                              Udhar: {formatINR(c.current_balance)}
                            </span>
                          )}
                          {Number(c.advance_balance) > 0 && (
                            <span className="text-emerald-700 font-semibold">
                              Adv: {formatINR(c.advance_balance)}
                            </span>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {selectedCustomer && (
                  <div className="rounded-lg bg-blue-50/50 border border-blue-200 p-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-bold text-[#0F3D91]">
                        {selectedCustomer.full_name} ({selectedCustomer.mobile})
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {selectedCustomer.state || shopState} &bull; Udhar:{' '}
                        <strong>{formatINR(selectedCustomer.current_balance)}</strong> &bull; Advance:{' '}
                        <strong>{formatINR(selectedCustomer.advance_balance)}</strong>
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {customerMode === 'new' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  required
                  value={newCustomer.full_name}
                  onChange={(e) => setNewCustomer({ ...newCustomer, full_name: e.target.value })}
                  placeholder="Full Name *"
                  className="rounded-lg border border-slate-300 px-2.5 py-2"
                />
                <input
                  required
                  value={newCustomer.mobile}
                  onChange={(e) => setNewCustomer({ ...newCustomer, mobile: e.target.value })}
                  placeholder="10-digit Mobile *"
                  className="rounded-lg border border-slate-300 px-2.5 py-2"
                />
                <input
                  value={newCustomer.city}
                  onChange={(e) => setNewCustomer({ ...newCustomer, city: e.target.value })}
                  placeholder="City / Village"
                  className="rounded-lg border border-slate-300 px-2.5 py-2"
                />
                <input
                  value={newCustomer.gstin}
                  onChange={(e) => setNewCustomer({ ...newCustomer, gstin: e.target.value.toUpperCase() })}
                  placeholder="Customer GSTIN (B2B)"
                  className="rounded-lg border border-slate-300 px-2.5 py-2 font-mono uppercase"
                />
              </div>
            )}
          </div>

          {/* Frame Number Barcode Scanner & Picker */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Barcode className="w-4 h-4 text-[#0F3D91]" />
              <span className="font-bold text-slate-800">Scan or Select Available Cycle Frame Number</span>
            </div>
            <input
              value={frameQuery}
              onChange={(e) => setFrameQuery(e.target.value)}
              onKeyDown={handleBarcodeEnter}
              placeholder="Scan barcode or type Frame No, Model, Brand, or Battery No (Press Enter to add)..."
              className="w-full rounded-lg border border-blue-300 bg-blue-50/20 px-3 py-2.5 text-sm font-mono focus:border-[#0F3D91] focus:outline-none"
            />
            <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
              {availableUnits.slice(0, 8).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => addUnitToCart(u)}
                  className="text-left rounded-lg border border-slate-200 p-2.5 hover:border-[#0F3D91] hover:bg-blue-50/40 transition cursor-pointer flex items-center justify-between"
                >
                  <div>
                    <p className="font-mono font-bold text-[#0F3D91] flex items-center gap-1">
                      {u.frame_number}
                      {u.is_electric && <Zap className="w-3 h-3 text-emerald-600" />}
                    </p>
                    <p className="font-semibold text-slate-900">
                      {u.brand_name} {u.model_name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {u.size || ''} {u.color ? `• ${u.color}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-slate-900">{formatINR(u.selling_price)}</p>
                    <span className="text-[10px] font-semibold text-emerald-700">+ Add</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Billing Cart Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-bold text-slate-800">
              Billing Cart ({cart.length} {cart.length === 1 ? 'Cycle' : 'Cycles'} • PCS)
            </div>
            {cart.length === 0 ? (
              <p className="p-8 text-center text-slate-400">
                Scan or select an available Frame Number above to start billing.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                    <tr>
                      <th className="py-2 px-3">Frame &amp; Model</th>
                      <th className="py-2 px-3">HSN</th>
                      <th className="py-2 px-3">Selling Price</th>
                      <th className="py-2 px-3">Discount</th>
                      <th className="py-2 px-3">GST %</th>
                      <th className="py-2 px-3 text-right">Line Total</th>
                      <th className="py-2 px-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cart.map((row, idx) => {
                      const net = Math.max(0, (Number(row.selling_price) || 0) - (Number(row.item_discount) || 0));
                      const gstAmt = billingMode === 'GST' ? (net * (Number(row.gst_rate) || 0)) / 100 : 0;
                      const lineTotal = net + gstAmt;

                      return (
                        <tr key={row.cycle_unit_id}>
                          <td className="py-2.5 px-3">
                            <span className="inline-block rounded bg-blue-50 px-1.5 py-0.5 font-mono font-bold text-[#0F3D91]">
                              {row.frame_number}
                            </span>
                            <p className="font-semibold text-slate-900 mt-0.5">
                              {row.brand_name} {row.model_name}
                            </p>
                            {row.battery_no && (
                              <p className="text-[10px] text-slate-500 font-mono">
                                Bat: {row.battery_no} {row.motor_no ? `• Mot: ${row.motor_no}` : ''}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono">{row.hsn_code}</td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.selling_price}
                              onChange={(e) => updateCartRow(idx, { selling_price: e.target.value })}
                              className="w-24 rounded border border-slate-300 px-2 py-1 font-semibold"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.item_discount}
                              onChange={(e) => updateCartRow(idx, { item_discount: e.target.value })}
                              className="w-20 rounded border border-slate-300 px-2 py-1"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={billingMode !== 'GST'}
                              value={billingMode === 'GST' ? row.gst_rate : 0}
                              onChange={(e) => updateCartRow(idx, { gst_rate: e.target.value })}
                              className="w-16 rounded border border-slate-300 px-2 py-1 disabled:bg-slate-100"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                            {formatINR(lineTotal)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Right 4 Cols: Totals & Split Payment Settlement */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
              <CreditCard className="w-4 h-4 text-[#0F3D91]" />
              Bill Summary &amp; Split Payment
            </h3>

            <div className="space-y-2 border-b border-slate-200 pb-3">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal:</span>
                <span className="font-semibold">{formatINR(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Bill Discount:</span>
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
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className="w-20 rounded border border-slate-300 px-2 py-1 text-right"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Fitting / Delivery (+):</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={additionalCharges}
                  onChange={(e) => setAdditionalCharges(e.target.value)}
                  className="w-24 rounded border border-slate-300 px-2 py-1 text-right"
                />
              </div>
              {billingMode === 'GST' && (
                <div className="flex justify-between text-slate-600">
                  <span>{intraState ? 'CGST + SGST:' : 'IGST:'}</span>
                  <span>{formatINR(intraState ? cgstAmt + sgstAmt : igstAmt)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Round Off:</span>
                <input
                  type="number"
                  step="0.01"
                  value={roundOff}
                  onChange={(e) => setRoundOff(e.target.value)}
                  className="w-24 rounded border border-slate-300 px-2 py-1 text-right"
                />
              </div>
              <div className="flex justify-between text-base font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                <span>Grand Total:</span>
                <span>{formatINR(grandTotal)}</span>
              </div>
            </div>

            {/* Split Payments */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700">Payment Split</span>
                <button
                  type="button"
                  onClick={() =>
                    setSplitPayments((sp) => ({
                      ...sp,
                      cash_amount: Number(grandTotal.toFixed(2)),
                      upi_amount: 0,
                      bank_amount: 0,
                      card_amount: 0,
                    }))
                  }
                  className="text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
                >
                  Fill Full Cash
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Cash (₹):</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={splitPayments.cash_amount}
                  onChange={(e) => setSplitPayments({ ...splitPayments, cash_amount: e.target.value })}
                  className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-semibold"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">UPI (₹):</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={splitPayments.upi_amount}
                    onChange={(e) => setSplitPayments({ ...splitPayments, upi_amount: e.target.value })}
                    className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-semibold"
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
                  <span className="text-slate-600">Bank Transfer (₹):</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={splitPayments.bank_amount}
                    onChange={(e) => setSplitPayments({ ...splitPayments, bank_amount: e.target.value })}
                    className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-semibold"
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
                  <span className="text-emerald-700">Adjust Advance (₹):</span>
                  <input
                    type="number"
                    min={0}
                    max={Number(selectedCustomer.advance_balance)}
                    step="0.01"
                    value={advanceAdjusted}
                    onChange={(e) => setAdvanceAdjusted(e.target.value)}
                    className="w-28 rounded border border-emerald-300 px-2 py-1 text-right font-semibold"
                  />
                </div>
              )}

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex justify-between font-bold">
                <span className={creditUdhar > 0 ? 'text-red-700' : 'text-emerald-700'}>
                  {creditUdhar > 0 ? 'Credit / Udhar Balance:' : 'Fully Settled'}
                </span>
                <span className={creditUdhar > 0 ? 'text-red-700' : 'text-emerald-700'}>
                  {formatINR(creditUdhar)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || cart.length === 0}
              className="w-full rounded-xl bg-[#0F3D91] py-2.5 text-sm font-bold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Generating Bill...' : 'Complete Sale & Print Invoice'}
            </button>
          </div>
        </div>
      </form>

      <InvoicePrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        invoice={createdInvoice}
        paperSizeOverride={paperSize}
      />
    </div>
  );
}

export default function PosBillingPage() {
  return (
    <AppShell>
      {({ activeShop }) => <PosBillingContent activeShop={activeShop} />}
    </AppShell>
  );
}
