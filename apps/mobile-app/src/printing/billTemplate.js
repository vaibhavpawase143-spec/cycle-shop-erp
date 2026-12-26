/**
 * Pure-JS Desktop-exact invoice HTML builder mirroring:
 * - apps/desktop-ui/src/components/sales/DynamicInvoiceRenderer.jsx
 * - apps/desktop-ui/src/utils/invoiceTemplateDefaults.js
 *
 * Strictly NEVER outputs purchase_price, landing_cost, cost_price, profit, or margin.
 */

const TEMPLATES_META = {
  classic_boxed_gst_a4: {
    name: 'Classic Boxed GST A4',
    layoutStyle: 'CLASSIC_BOXED',
    accentColor: '#0F3D91',
    borderStyle: 'SOLID',
    fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    dealerSubtitle: 'Complete Bicycles & E-Cycles Showroom',
    invoiceTitle: 'TAX INVOICE',
    authSignLabel: 'Authorized Signatory',
    minFillerRows: 5,
    terms: [
      '1. Complete bicycles & e-cycles sold in PCS only.',
      '2. Warranty valid on manufacturing defects as per brand terms.',
      '3. Goods once sold will not be taken back without prior inspection.',
    ],
    greeting: 'Thank you for riding with us! Visit again for free first-month tune-up.',
  },
  traditional_vyapari_a4: {
    name: 'Traditional Vyapari Stationery A4',
    layoutStyle: 'TRADITIONAL_VYAPARI',
    accentColor: '#7C2D12',
    borderStyle: 'DOUBLE',
    fontFamily: 'Georgia, Cambria, "Times New Roman", Times, serif',
    dealerSubtitle: 'Authorised Multi-Brand Bicycle & E-Cycle Dealers',
    invoiceTitle: 'CASH / CREDIT MEMO',
    authSignLabel: 'For Showroom (Proprietor)',
    minFillerRows: 7,
    terms: [
      '1. Goods once sold will not be taken back or exchanged.',
      '2. Frame & E-Cycle Battery warranty strictly as per company policy.',
      '3. Interest @ 18% p.a. will be charged on overdue bills.',
    ],
    greeting: 'Subject to Local Jurisdiction • Thank you, Visit Again!',
  },
  thermal_80mm: {
    name: '80mm Thermal POS Receipt',
    layoutStyle: 'MODERN_CLEAN',
    accentColor: '#0F172A',
    borderStyle: 'NONE',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    dealerSubtitle: 'Complete Bicycles & E-Cycles',
    invoiceTitle: 'RETAIL CASH RECEIPT',
    authSignLabel: 'Cashier',
    minFillerRows: 0,
    terms: [
      '1. Exchange within 7 days in unused condition.',
      '2. Warranty valid with original bill only.',
    ],
    greeting: 'Thank you for shopping! Ride Safe.',
  },
};

export function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoneyINR(amount, forceDecimals = false) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return forceDecimals ? '₹0.00' : '₹0';
  const showDecimals = forceDecimals || num % 1 !== 0;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBillDateTime(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }) + ', ' + d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function amountToIndianWords(num) {
  const amount = Number(num) || 0;
  if (amount <= 0) return 'Rupees Zero Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n) => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  };

  let whole = Math.floor(amount);
  let paise = Math.round((amount - whole) * 100);
  if (paise === 100) {
    whole += 1;
    paise = 0;
  }

  const parts = [];
  const crore = Math.floor(whole / 10000000);
  const lakh = Math.floor((whole % 10000000) / 100000);
  const thousand = Math.floor((whole % 100000) / 1000);
  const hundred = Math.floor((whole % 1000) / 100);
  const rem = whole % 100;

  if (crore > 0) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ones[hundred]} Hundred`);
  if (rem > 0) parts.push(twoDigits(rem));

  let result = `Rupees ${parts.join(' ').trim() || 'Zero'}`;
  if (paise > 0) result += ` and ${twoDigits(paise)} Paise`;
  return `${result} Only`;
}

function resolveShopFields(billData, shopProfile) {
  const sp = shopProfile || {};
  const firmName =
    [sp.firm_legal_name, sp.firm_trade_name, sp.legal_name, sp.name, billData.shopName].find(
      (n) => n && !/^demo$/i.test(String(n).trim())
    ) ||
    billData.shopName ||
    sp.name ||
    'CyclePro Showroom';

  const addressParts = [
    sp.firm_address || sp.address || '',
    sp.city || '',
    sp.pincode ? `- ${sp.pincode}` : '',
  ].filter(Boolean);

  return {
    firmName,
    addressLine: addressParts.join(', ').replace(', - ', ' - '),
    phone: sp.phone || '',
    altPhone: sp.whatsapp_no || '',
    email: sp.email || '',
    gstin: sp.firm_gstin || sp.gstin || '',
    pan: sp.firm_pan || sp.pan_number || '',
    state: sp.firm_state || sp.state || '',
    stateCode: sp.firm_state_code || sp.state_code || '',
    bankName: sp.firm_bank_name || '',
    accountNo: sp.firm_account_no || '',
    ifscCode: sp.firm_ifsc_code || '',
    upiId: billData.upiId || sp.firm_upi_id || '',
    jurisdictionCity: sp.firm_jurisdiction_city || sp.city || '',
    logoUrl:
      sp.logo_url && /^(https?:|data:image\/)/i.test(String(sp.logo_url).trim())
        ? String(sp.logo_url).trim()
        : '',
  };
}

function logoHtml(shop, accent, compact = false) {
  if (shop.logoUrl) {
    return `<img src="${escapeHtml(shop.logoUrl)}" alt="${escapeHtml(shop.firmName)}" style="height:${compact ? 30 : 44}px;width:auto;max-width:${compact ? 90 : 120}px;object-fit:contain;" />`;
  }
  const sz = compact ? 30 : 42;
  const iconSz = compact ? 18 : 24;
  return `<div style="width:${sz}px;height:${sz}px;border-radius:8px;background:${accent};color:#fff;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
    <svg width="${iconSz}" height="${iconSz}" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="5.5" cy="17.5" r="3.5" />
      <circle cx="18.5" cy="17.5" r="3.5" />
      <path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2" />
      <path d="M5.5 17.5L9 11h5l4.5 6.5" />
    </svg>
  </div>`;
}

function extractSafeItems(items = []) {
  return (Array.isArray(items) ? items : []).map((it) => {
    const qty = Math.max(1, parseInt(it.qty ?? it.quantity ?? 1, 10) || 1);
    const sellingPrice = Math.max(0, Number(it.selling_price ?? it.mrp ?? 0) || 0);
    const itemDiscount = Math.max(0, Number(it.item_discount ?? it.discount_amount ?? 0) || 0);
    const lineNet = Math.max(0, sellingPrice * qty - itemDiscount * (it.item_discount_is_line ? 1 : qty > 1 && it.discount_amount ? 1 : qty));
    const gstRate = Math.max(0, Number(it.gst_rate ?? 0) || 0);
    const gstAmount = Number(it.gst_amount !== undefined ? it.gst_amount : (lineNet * gstRate) / 100) || 0;
    const lineTotal = Number(it.line_total !== undefined ? it.line_total : lineNet + gstAmount) || 0;
    const serialsObj = it.e_cycle_serials_json || {};
    return {
      brand: String(it.brand_name || '').trim(),
      model: String(it.model_name || it.label || it.name || 'Cycle').trim(),
      size: String(it.size || '').trim(),
      color: String(it.color || '').trim(),
      sku: String(it.sku || '').trim(),
      hsn: String(it.hsn_code || '87120010').trim(),
      frame: String(it.frame_number_snapshot || it.frame_number || '').trim(),
      batteryNo: String(it.battery_no || serialsObj.battery_no || '').trim(),
      chargerNo: String(it.charger_no || serialsObj.charger_no || '').trim(),
      motorNo: String(it.motor_no || serialsObj.motor_no || '').trim(),
      qty,
      sellingPrice,
      itemDiscount: Math.max(0, Number((sellingPrice * qty - lineNet).toFixed(2))),
      taxable: Number(Math.max(0, lineTotal - gstAmount).toFixed(2)),
      gstRate,
      gstAmount: Number(gstAmount.toFixed(2)),
      lineTotal: Number(lineTotal.toFixed(2)),
    };
  });
}

function buildPaymentSummary(billData) {
  const sp = billData.splitPayments || billData.split_payments || {};
  const parts = [];
  const cash = Number(sp.cash_amount ?? sp.cash ?? 0) || 0;
  const upi = Number(sp.upi_amount ?? sp.upi ?? 0) || 0;
  const bank = Number(sp.bank_amount ?? sp.bank ?? 0) || 0;
  const card = Number(sp.card_amount ?? sp.card ?? 0) || 0;
  if (cash > 0) parts.push(`Cash: ${formatMoneyINR(cash, true)}`);
  if (upi > 0) parts.push(`UPI: ${formatMoneyINR(upi, true)}`);
  if (bank > 0) parts.push(`Bank: ${formatMoneyINR(bank, true)}`);
  if (card > 0) parts.push(`Card: ${formatMoneyINR(card, true)}`);
  if (parts.length > 0) return parts.join(' • ');
  if (Array.isArray(billData.payments) && billData.payments.length > 0) {
    return billData.payments
      .filter((p) => Number(p.amount || 0) > 0)
      .map((p) => `${String(p.payment_mode || p.mode || 'PAY').replace('_TRANSFER', '')}: ${formatMoneyINR(p.amount, true)}`)
      .join(' • ');
  }
  return String(billData.paymentMode || '');
}

function buildHsnGroups(safeItems) {
  const map = new Map();
  for (const it of safeItems) {
    const key = `${it.hsn}-${it.gstRate}`;
    if (!map.has(key)) {
      map.set(key, { hsn: it.hsn, rate: it.gstRate, taxable: 0, cgst: 0, sgst: 0 });
    }
    const g = map.get(key);
    g.taxable += it.taxable;
    const half = Number((it.gstAmount / 2).toFixed(2));
    g.cgst += half;
    g.sgst += Number((it.gstAmount - half).toFixed(2));
  }
  return Array.from(map.values());
}

function buildSingleCopyHtml(billData, shopProfile, settings, copyLabel = '') {
  const paperFormat = String(settings?.paperFormat || 'A4').toUpperCase();
  const is58 = paperFormat === 'THERMAL_58';
  const isThermal = is58 || paperFormat === 'THERMAL_80';
  const isA5 = paperFormat === 'A5';

  const tpl = TEMPLATES_META[settings?.templateId] || TEMPLATES_META.classic_boxed_gst_a4;
  const isVyapari = tpl.layoutStyle === 'TRADITIONAL_VYAPARI';
  const accent = tpl.accentColor;

  const billingMode = String(billData.billingMode || billData.billing_mode || 'GST').toUpperCase();
  const isNonGst = billingMode === 'NON_GST' || billingMode === 'COMPOSITION';
  const isEstimation = Boolean(billData.isEstimation || String(billData.docType || '').toUpperCase() === 'ESTIMATION');
  const isReturn = Boolean(billData.isReturn || String(billData.docType || '').toUpperCase() === 'RETURN');
  const invoiceType = String(billData.invoiceType || billData.invoice_type || 'RETAIL').toUpperCase();
  const invoiceNo = String(billData.invoiceNo || billData.invoice_no || 'DRAFT');
  const isOfflineDraft = Boolean(
    billData.isOfflineDraft || billData.is_offline_draft || /^DRAFT/i.test(invoiceNo)
  );

  const invoiceTitle = isReturn
    ? 'RETURN / CREDIT NOTE'
    : isEstimation
    ? 'ESTIMATION / QUOTATION'
    : isNonGst
    ? 'BILL OF SUPPLY'
    : tpl.invoiceTitle;

  const showEcycleSerials = settings?.showEcycleSerials !== false;
  const showGstBreakup = settings?.showGstBreakup !== false && !isNonGst;
  const showTerms = settings?.showTerms !== false;

  const shop = resolveShopFields(billData, shopProfile);
  const safeItems = extractSafeItems(billData.items);
  const hsnGroups = buildHsnGroups(safeItems);
  const paymentLine = buildPaymentSummary(billData);

  const subtotal = Number(billData.subtotal ?? safeItems.reduce((s, it) => s + it.sellingPrice * it.qty, 0)) || 0;
  const discountAmount = Number(billData.discountAmount ?? billData.discount_amount ?? 0) || 0;
  const fittingCharge = Number(billData.additionalCharges ?? billData.additional_charges ?? 0) || 0;
  const gstTotal = isNonGst ? 0 : Number(billData.gstTotal ?? billData.gstAmount ?? safeItems.reduce((s, it) => s + it.gstAmount, 0)) || 0;
  const cgstAmt = isNonGst ? 0 : Number(billData.cgstAmount ?? (gstTotal / 2).toFixed(2)) || 0;
  const sgstAmt = isNonGst ? 0 : Number(billData.sgstAmount ?? (gstTotal - cgstAmt).toFixed(2)) || 0;
  const roundOff = Number(billData.roundOff ?? billData.round_off ?? 0) || 0;
  const grandTotal = Number(billData.grandTotal ?? billData.grand_total ?? 0) || 0;
  const paidAmount = Number(billData.paidAmount ?? billData.paid_amount ?? 0) || 0;
  const balanceAmount = Math.max(0, Number(billData.balanceAmount ?? billData.balance_amount ?? grandTotal - paidAmount) || 0);

  const customerName = String(billData.customerName || billData.customer_name || 'Walk-in Customer');
  const customerPhone = String(billData.phone || billData.customer_mobile || '');
  const customerAddress = String(billData.customerAddress || billData.customer_address || '');
  const dateStr = formatBillDateTime(billData.invoiceDate || billData.invoice_date || new Date().toISOString());

  const contactLine = [
    shop.phone ? `Ph: ${escapeHtml(shop.phone)}` : '',
    shop.altPhone && shop.altPhone !== shop.phone ? `WA: ${escapeHtml(shop.altPhone)}` : '',
    shop.email ? escapeHtml(shop.email) : '',
  ].filter(Boolean).join(' • ');

  const taxIdLine = [
    shop.gstin ? `GSTIN: ${escapeHtml(shop.gstin)}` : '',
    shop.pan && !isThermal ? `PAN: ${escapeHtml(shop.pan)}` : '',
    shop.state ? `State: ${escapeHtml(shop.state)}${shop.stateCode ? ` (${escapeHtml(shop.stateCode)})` : ''}` : '',
  ].filter(Boolean).join(' | ');

  const draftBadge = isOfflineDraft
    ? `<div style="display:inline-block;background:#fef3c7;border:1px solid #d97706;color:#92400e;font-size:10px;font-weight:800;padding:2px 6px;border-radius:3px;margin-top:3px;">DRAFT - Pending Sync</div>`
    : '';

  // ===================== THERMAL 80mm / 58mm =====================
  if (isThermal) {
    const tWidth = is58 ? '58mm' : '80mm';
    const tFont = is58 ? '9.5px' : '10.5px';
    const itemsHtml = safeItems
      .map((it, idx) => {
        const title = escapeHtml([it.brand, it.model].filter(Boolean).join(' '));
        const spec = [it.size, it.color].filter(Boolean).join(' / ');
        const serials = showEcycleSerials
          ? [
              it.batteryNo ? `Bat:${escapeHtml(it.batteryNo)}` : '',
              it.motorNo ? `Mot:${escapeHtml(it.motorNo)}` : '',
              it.chargerNo ? `Chg:${escapeHtml(it.chargerNo)}` : '',
            ].filter(Boolean).join(' ')
          : '';
        return `<div style="padding:4px 0;border-bottom:1px dotted #cbd5e1;">
          <div style="display:flex;justify-content:space-between;font-weight:700;gap:6px;">
            <span>${idx + 1}. ${title}${spec ? ` (${escapeHtml(spec)})` : ''}</span>
            <span style="white-space:nowrap;">${formatMoneyINR(it.lineTotal, true)}</span>
          </div>
          <div style="font-size:0.86em;color:#334155;">
            ${it.qty} PCS × ${formatMoneyINR(it.sellingPrice)}${it.itemDiscount > 0 ? ` | Disc: -${formatMoneyINR(it.itemDiscount)}` : ''}${!isNonGst && it.gstRate > 0 ? ` | GST ${it.gstRate}%` : ''}
          </div>
          ${it.frame ? `<div style="font-size:0.85em;font-weight:700;color:${accent};">Frame: ${escapeHtml(it.frame)}</div>` : ''}
          ${serials ? `<div style="font-size:0.8em;color:#475569;">${serials}</div>` : ''}
        </div>`;
      })
      .join('');

    return `<div class="sheet" style="width:${tWidth};max-width:100%;margin:0 auto;padding:${is58 ? '6px' : '10px'};font-family:${tpl.fontFamily};font-size:${tFont};line-height:1.35;color:#0f172a;background:#fff;box-sizing:border-box;">
      <div style="text-align:center;border-bottom:1px dashed #334155;padding-bottom:6px;margin-bottom:6px;">
        <div style="margin-bottom:3px;">${logoHtml(shop, accent, true)}</div>
        <div style="font-weight:800;font-size:1.1em;color:${accent};letter-spacing:0.3px;">${invoiceTitle}</div>
        <div style="font-weight:800;font-size:1.12em;">${escapeHtml(shop.firmName)}</div>
        <div style="font-size:0.84em;color:#475569;">${escapeHtml(tpl.dealerSubtitle)}</div>
        ${shop.addressLine ? `<div style="font-size:0.82em;color:#334155;">${escapeHtml(shop.addressLine)}</div>` : ''}
        ${contactLine ? `<div style="font-size:0.8em;color:#334155;">${contactLine}</div>` : ''}
        ${taxIdLine ? `<div style="font-size:0.78em;font-weight:700;">${taxIdLine}</div>` : ''}
        ${draftBadge}
      </div>
      <div style="border-bottom:1px dashed #334155;padding-bottom:5px;margin-bottom:6px;font-size:0.9em;">
        <div style="display:flex;justify-content:space-between;font-weight:700;">
          <span>No: ${escapeHtml(invoiceNo)}</span>
          <span>${invoiceType}</span>
        </div>
        <div>Date: ${escapeHtml(dateStr)}</div>
        <div style="margin-top:2px;"><strong>${escapeHtml(customerName)}</strong>${customerPhone ? ` (${escapeHtml(customerPhone)})` : ''}</div>
        ${customerAddress ? `<div style="font-size:0.85em;color:#475569;">${escapeHtml(customerAddress)}</div>` : ''}
      </div>
      <div style="border-bottom:1px dashed #334155;padding-bottom:4px;margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;font-weight:800;font-size:0.85em;border-bottom:1px solid #cbd5e1;padding-bottom:2px;">
          <span>ITEM</span><span>AMOUNT</span>
        </div>
        ${itemsHtml || '<div style="padding:6px 0;text-align:center;">Summary Bill</div>'}
      </div>
      <div style="font-size:0.92em;border-bottom:1px dashed #334155;padding-bottom:6px;margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;"><span>Subtotal</span><span>${formatMoneyINR(subtotal, true)}</span></div>
        ${discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span>-${formatMoneyINR(discountAmount, true)}</span></div>` : ''}
        ${fittingCharge > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Fitting / Delivery</span><span>+${formatMoneyINR(fittingCharge, true)}</span></div>` : ''}
        ${showGstBreakup && gstTotal > 0 ? `<div style="display:flex;justify-content:space-between;"><span>CGST + SGST</span><span>${formatMoneyINR(gstTotal, true)}</span></div>` : ''}
        ${roundOff !== 0 ? `<div style="display:flex;justify-content:space-between;"><span>Round Off</span><span>${roundOff > 0 ? '+' : ''}${roundOff.toFixed(2)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-weight:800;font-size:1.15em;border-top:1px solid #334155;padding-top:3px;margin-top:3px;color:${accent};">
          <span>TOTAL</span><span>${formatMoneyINR(grandTotal, true)}</span>
        </div>
        ${!isEstimation ? `
        <div style="display:flex;justify-content:space-between;margin-top:2px;"><span>Paid</span><span>${formatMoneyINR(paidAmount, true)}</span></div>
        ${balanceAmount > 0 ? `<div style="display:flex;justify-content:space-between;font-weight:800;color:#b91c1c;"><span>Due (Udhaari)</span><span>${formatMoneyINR(balanceAmount, true)}</span></div>` : ''}
        ${paymentLine ? `<div style="font-size:0.8em;color:#475569;margin-top:2px;">${escapeHtml(paymentLine)}</div>` : ''}
        ` : ''}
      </div>
      ${showTerms ? `<div style="font-size:0.78em;color:#475569;margin-bottom:5px;"><strong>Terms:</strong>${tpl.terms.map((t) => `<div>${escapeHtml(t)}</div>`).join('')}</div>` : ''}
      <div style="text-align:right;font-size:0.82em;font-weight:700;margin-top:10px;">${escapeHtml(tpl.authSignLabel)}</div>
      <div style="text-align:center;font-size:0.82em;font-weight:700;border-top:1px dashed #cbd5e1;padding-top:4px;margin-top:6px;">${escapeHtml(tpl.greeting)}</div>
      ${copyLabel ? `<div style="text-align:center;font-size:0.72em;color:#64748b;margin-top:2px;">${escapeHtml(copyLabel)}</div>` : ''}
    </div>`;
  }

  // ===================== A4 / A5 STATIONERY =====================
  const outerBorder = tpl.borderStyle === 'DOUBLE' ? `4px double ${accent}` : `1.5px solid #334155`;
  const cellBorder = tpl.borderStyle === 'DOUBLE' ? '1px solid #475569' : '1px solid #94a3b8';
  const fontSize = isA5 ? '9.8px' : '11.2px';
  const pad = isA5 ? '9px 11px' : '14px 16px';
  const fillerCount = Math.max(0, (isA5 ? Math.min(3, tpl.minFillerRows) : tpl.minFillerRows) - safeItems.length);
  const colSpanCount = isNonGst ? 7 : 8;

  const itemRowsHtml = safeItems
    .map((it, idx) => {
      const title = escapeHtml([it.brand, it.model].filter(Boolean).join(' '));
      const spec = [it.size, it.color, it.sku].filter(Boolean).join(' • ');
      const serials = showEcycleSerials
        ? [
            it.batteryNo ? `Bat: ${escapeHtml(it.batteryNo)}` : '',
            it.motorNo ? `Mot: ${escapeHtml(it.motorNo)}` : '',
            it.chargerNo ? `Chg: ${escapeHtml(it.chargerNo)}` : '',
          ].filter(Boolean).join(' | ')
        : '';
      return `<tr>
        <td style="border-left:${cellBorder};border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;text-align:center;vertical-align:top;">${idx + 1}</td>
        <td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;vertical-align:top;">
          <div style="font-weight:700;">${title}</div>
          ${spec ? `<div style="font-size:0.84em;color:#475569;">${escapeHtml(spec)}</div>` : ''}
          ${serials ? `<div style="font-size:0.8em;color:#334155;font-family:monospace;margin-top:2px;">${serials}</div>` : ''}
        </td>
        <td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;text-align:center;font-family:monospace;vertical-align:top;">${escapeHtml(it.hsn)}</td>
        <td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;font-family:monospace;font-weight:700;color:${accent};font-size:0.88em;vertical-align:top;">${it.frame ? escapeHtml(it.frame) : '—'}</td>
        <td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;text-align:center;vertical-align:top;">${it.qty} PCS</td>
        <td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;text-align:right;white-space:nowrap;vertical-align:top;">${formatMoneyINR(it.sellingPrice, true)}</td>
        <td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;text-align:right;white-space:nowrap;vertical-align:top;">${it.itemDiscount > 0 ? formatMoneyINR(it.itemDiscount, true) : '—'}</td>
        ${!isNonGst ? `<td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;text-align:right;font-size:0.86em;vertical-align:top;">${it.gstRate}%<br/><span style="color:#475569;">${formatMoneyINR(it.gstAmount, true)}</span></td>` : ''}
        <td style="border-right:${cellBorder};border-bottom:1px solid #e2e8f0;padding:5px;text-align:right;font-weight:800;white-space:nowrap;vertical-align:top;">${formatMoneyINR(it.lineTotal, true)}</td>
      </tr>`;
    })
    .join('');

  const fillerRowsHtml = Array.from({ length: fillerCount })
    .map(
      (_, fi) => `<tr style="height:${isA5 ? '18px' : '22px'};">
        ${Array.from({ length: colSpanCount + 1 })
          .map(
            (__, ci) =>
              `<td style="${ci === 0 ? `border-left:${cellBorder};` : ''}border-right:${cellBorder};border-bottom:${fi === fillerCount - 1 ? cellBorder : '1px dashed #f1f5f9'};">&nbsp;</td>`
          )
          .join('')}
      </tr>`
    )
    .join('');

  const hsnTableHtml =
    showGstBreakup && hsnGroups.length > 0
      ? `<table style="width:100%;border-collapse:collapse;border:${cellBorder};font-size:0.82em;margin-top:6px;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="border:${cellBorder};padding:3px 5px;text-align:left;">HSN</th>
              <th style="border:${cellBorder};padding:3px 5px;text-align:right;">Taxable</th>
              <th style="border:${cellBorder};padding:3px 5px;text-align:right;">CGST</th>
              <th style="border:${cellBorder};padding:3px 5px;text-align:right;">SGST</th>
            </tr>
          </thead>
          <tbody>
            ${hsnGroups
              .map(
                (g) => `<tr>
                  <td style="border:${cellBorder};padding:3px 5px;font-family:monospace;">${escapeHtml(g.hsn)} (${g.rate}%)</td>
                  <td style="border:${cellBorder};padding:3px 5px;text-align:right;">${formatMoneyINR(g.taxable, true)}</td>
                  <td style="border:${cellBorder};padding:3px 5px;text-align:right;">${formatMoneyINR(g.cgst, true)}</td>
                  <td style="border:${cellBorder};padding:3px 5px;text-align:right;">${formatMoneyINR(g.sgst, true)}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : '';

  return `<div class="sheet" style="width:100%;max-width:${isA5 ? '148mm' : '210mm'};margin:0 auto;padding:${pad};border:${outerBorder};font-family:${tpl.fontFamily};font-size:${fontSize};line-height:1.38;color:#0f172a;background:#fff;box-sizing:border-box;">
    ${isVyapari ? `<div style="display:flex;justify-content:space-between;font-size:0.82em;font-weight:700;color:${accent};margin-bottom:4px;">
      <span>${shop.jurisdictionCity ? `Subject to ${escapeHtml(shop.jurisdictionCity)} Jurisdiction` : ''}</span>
      <span>॥ श्री ॥</span>
      <span>${escapeHtml(copyLabel || 'Original for Recipient')}</span>
    </div>` : copyLabel ? `<div style="text-align:right;font-size:0.78em;font-weight:700;color:#64748b;margin-bottom:3px;">${escapeHtml(copyLabel)}</div>` : ''}

    <div style="border-bottom:2px solid ${accent};padding-bottom:8px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
      <div style="display:flex;align-items:flex-start;gap:10px;flex:1;">
        ${logoHtml(shop, accent, isA5)}
        <div style="flex:1;">
          <div style="display:inline-block;background:${accent};color:#fff;font-size:0.8em;font-weight:800;letter-spacing:0.8px;padding:2px 8px;border-radius:3px;margin-bottom:3px;">${invoiceTitle}</div>
          <div style="font-size:${isA5 ? '1.3em' : '1.52em'};font-weight:900;color:#0f172a;line-height:1.15;">${escapeHtml(shop.firmName)}</div>
          <div style="font-size:0.88em;color:#475569;">${escapeHtml(tpl.dealerSubtitle)}</div>
          ${shop.addressLine ? `<div style="font-size:0.85em;color:#334155;margin-top:2px;">${escapeHtml(shop.addressLine)}</div>` : ''}
          ${contactLine ? `<div style="font-size:0.84em;color:#334155;">${contactLine}</div>` : ''}
          ${taxIdLine ? `<div style="font-size:0.84em;font-weight:700;margin-top:2px;">${taxIdLine}</div>` : ''}
        </div>
      </div>
      ${draftBadge ? `<div style="text-align:right;">${draftBadge}</div>` : ''}
    </div>

    <div style="display:flex;border:${cellBorder};margin-bottom:8px;background:${isVyapari ? '#fff' : '#f8fafc'};">
      <div style="flex:1.3;padding:7px 9px;border-right:${cellBorder};">
        <div style="font-size:0.75em;font-weight:800;text-transform:uppercase;color:${accent};">BILL TO</div>
        <div style="font-weight:800;font-size:1.06em;margin-top:2px;">${escapeHtml(customerName)}</div>
        <div style="font-size:0.9em;color:#334155;">Mobile: <strong>${escapeHtml(customerPhone || 'N/A')}</strong></div>
        ${customerAddress ? `<div style="font-size:0.85em;color:#334155;margin-top:1px;">${escapeHtml(customerAddress)}</div>` : ''}
      </div>
      <div style="flex:1;padding:7px 9px;font-size:0.88em;">
        <div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span style="color:#475569;">Bill No:</span><strong style="color:${accent};">${escapeHtml(invoiceNo)}</strong></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span style="color:#475569;">Date:</span><strong>${escapeHtml(dateStr)}</strong></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span style="color:#475569;">Type:</span><strong>${invoiceType} (${isNonGst ? 'Non-GST' : 'GST'})</strong></div>
        ${!isEstimation ? `<div style="display:flex;justify-content:space-between;"><span style="color:#475569;">Status:</span><strong style="color:${balanceAmount > 0 ? '#b45309' : '#047857'};">${balanceAmount > 0 ? (paidAmount > 0 ? 'PARTIAL' : 'UDHAARI') : 'PAID'}</strong></div>` : ''}
      </div>
    </div>

    <table style="width:100%;border-collapse:collapse;border:${cellBorder};margin-bottom:8px;">
      <thead>
        <tr style="background:${isVyapari ? '#fff7ed' : '#f1f5f9'};border-bottom:1.5px solid ${accent};font-size:0.82em;text-transform:uppercase;">
          <th style="border:${cellBorder};padding:5px;width:26px;">Sr</th>
          <th style="border:${cellBorder};padding:5px;text-align:left;">Cycle Description</th>
          <th style="border:${cellBorder};padding:5px;text-align:center;">HSN</th>
          <th style="border:${cellBorder};padding:5px;text-align:left;">Frame / Serial</th>
          <th style="border:${cellBorder};padding:5px;text-align:center;">Qty</th>
          <th style="border:${cellBorder};padding:5px;text-align:right;">Rate</th>
          <th style="border:${cellBorder};padding:5px;text-align:right;">Disc</th>
          ${!isNonGst ? `<th style="border:${cellBorder};padding:5px;text-align:right;">GST</th>` : ''}
          <th style="border:${cellBorder};padding:5px;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
        ${fillerRowsHtml}
      </tbody>
    </table>

    <div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:8px;">
      <div style="flex:1.25;">
        <div style="border:${cellBorder};padding:6px 8px;background:#f8fafc;">
          <div style="font-size:0.74em;font-weight:700;text-transform:uppercase;color:#475569;">Amount in Words</div>
          <div style="font-weight:700;margin-top:1px;">${escapeHtml(amountToIndianWords(grandTotal))}</div>
        </div>
        ${hsnTableHtml}
        ${paymentLine && !isEstimation ? `<div style="border:${cellBorder};padding:5px 8px;margin-top:6px;font-size:0.84em;color:#334155;"><strong>Payment Split:</strong> ${escapeHtml(paymentLine)}</div>` : ''}
      </div>
      <div style="flex:0.95;border:${cellBorder};padding:7px 9px;">
        <div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>Subtotal:</span><span>${formatMoneyINR(subtotal, true)}</span></div>
        ${discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;color:#047857;margin-bottom:2px;"><span>Discount:</span><span>-${formatMoneyINR(discountAmount, true)}</span></div>` : ''}
        ${fittingCharge > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>Fitting / Delivery:</span><span>+${formatMoneyINR(fittingCharge, true)}</span></div>` : ''}
        ${showGstBreakup && cgstAmt > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>CGST + SGST:</span><span>${formatMoneyINR(cgstAmt + sgstAmt, true)}</span></div>` : ''}
        ${roundOff !== 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>Round Off:</span><span>${roundOff > 0 ? '+' : ''}${roundOff.toFixed(2)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-weight:900;font-size:1.15em;border-top:1.5px solid ${accent};border-bottom:1.5px solid ${accent};padding:4px 0;margin:4px 0;color:${accent};">
          <span>Grand Total:</span><span>${formatMoneyINR(grandTotal, true)}</span>
        </div>
        ${!isEstimation ? `
        <div style="display:flex;justify-content:space-between;color:#047857;font-weight:700;"><span>Paid Received:</span><span>${formatMoneyINR(paidAmount, true)}</span></div>
        ${balanceAmount > 0 ? `<div style="display:flex;justify-content:space-between;color:#b91c1c;font-weight:800;"><span>Balance Due:</span><span>${formatMoneyINR(balanceAmount, true)}</span></div>` : ''}
        ` : ''}
      </div>
    </div>

    <div style="border-top:${cellBorder};padding-top:7px;margin-bottom:10px;font-size:0.83em;color:#334155;">
      ${shop.bankName || shop.accountNo || shop.upiId ? `<div style="margin-bottom:5px;"><strong>Bank / UPI:</strong> ${[
        shop.bankName ? escapeHtml(shop.bankName) : '',
        shop.accountNo ? `A/c: ${escapeHtml(shop.accountNo)}` : '',
        shop.ifscCode ? `IFSC: ${escapeHtml(shop.ifscCode)}` : '',
        shop.upiId ? `UPI: ${escapeHtml(shop.upiId)}` : '',
      ].filter(Boolean).join(' • ')}</div>` : ''}
      ${showTerms ? `<div><strong>Terms &amp; Conditions:</strong>${tpl.terms.map((t) => `<div>${escapeHtml(t)}</div>`).join('')}</div>` : ''}
    </div>

    <div style="display:flex;justify-content:space-between;align-items:flex-end;padding-top:14px;border-top:1px solid #e2e8f0;">
      <div style="border-top:1px solid #64748b;padding-top:3px;min-width:120px;font-size:0.85em;font-weight:600;">Customer Signature</div>
      <div style="text-align:center;font-size:0.82em;font-weight:600;color:${accent};padding:0 8px;">${escapeHtml(tpl.greeting)}</div>
      <div style="text-align:right;">
        <div style="font-size:0.8em;color:#475569;margin-bottom:18px;">For <strong>${escapeHtml(shop.firmName)}</strong></div>
        <div style="border-top:1px solid #64748b;padding-top:3px;min-width:130px;font-size:0.85em;font-weight:700;">${escapeHtml(tpl.authSignLabel)}</div>
      </div>
    </div>
  </div>`;
}

export function buildBillHtml(billData = {}, shopProfile = null, settings = {}) {
  const paperFormat = String(settings?.paperFormat || 'A4').toUpperCase();
  const copies = Number(settings?.copies) === 2 ? 2 : 1;
  const pageRule =
    paperFormat === 'THERMAL_58'
      ? '@page { size: 58mm auto; margin: 2mm; }'
      : paperFormat === 'THERMAL_80'
      ? '@page { size: 80mm auto; margin: 2.5mm; }'
      : paperFormat === 'A5'
      ? '@page { size: A5 portrait; margin: 5mm; }'
      : '@page { size: A4 portrait; margin: 6mm; }';

  const pages = [];
  for (let i = 0; i < copies; i += 1) {
    const label = copies === 2 ? (i === 0 ? 'Original — Customer Copy' : 'Duplicate — Office Copy') : '';
    pages.push(buildSingleCopyHtml(billData, shopProfile, settings, label));
  }

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      ${pageRule}
      body { margin: 0; padding: 6px; background: #ffffff; }
      .page-break { page-break-after: always; }
    </style>
  </head>
  <body>
    ${pages.map((p, idx) => `<div${idx < pages.length - 1 ? ' class="page-break"' : ''}>${p}</div>`).join('')}
  </body>
</html>`;
}
