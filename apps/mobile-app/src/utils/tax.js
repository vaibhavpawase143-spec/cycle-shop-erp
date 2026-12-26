export const DEFAULT_CYCLE_GST_RATE = 5;

export function toMoney(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

/**
 * Resolves the authoritative GST rate for a cycle unit or variant.
 * Uses nullish coalescing (??) so 0% GST models remain 0% (never coerced to 5% or 12%).
 */
export function resolveUnitGstRate(unit, billingMode = 'GST') {
  const mode = String(billingMode || 'GST').toUpperCase();
  if (mode !== 'GST') return 0;
  const raw = unit?.gst_rate ?? unit?.default_gst_rate;
  if (raw === null || raw === undefined || raw === '') return DEFAULT_CYCLE_GST_RATE;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? toMoney(num) : DEFAULT_CYCLE_GST_RATE;
}

/**
 * Exact paisa-precision mirror of apps/local-api/src/services/sales.service.js#calculateSalesTotals.
 */
export function calculateBillTotals({
  items = [],
  billingMode = 'GST',
  discountType = 'PERCENT',
  discountValue = 0,
  additionalCharges = 0,
  roundOff = 0,
  autoRoundOff = false,
}) {
  const cleanMode = ['GST', 'COMPOSITION', 'NON_GST'].includes(String(billingMode || 'GST').toUpperCase())
    ? String(billingMode || 'GST').toUpperCase()
    : 'GST';

  let subtotal = 0;
  let itemDiscountsTotal = 0;
  let rawItemGst = 0;
  const rates = new Set();

  const computedItems = (Array.isArray(items) ? items : []).map((it) => {
    const qty = Math.max(1, parseInt(it.qty ?? it.quantity ?? 1, 10) || 1);
    const sellingPrice = Math.max(0, toMoney(it.selling_price ?? it.mrp ?? 0));
    const itemDiscountPerUnit = Math.min(sellingPrice, Math.max(0, toMoney(it.item_discount || 0)));
    const lineGross = toMoney(sellingPrice * qty);
    const itemDiscount = toMoney(itemDiscountPerUnit * qty);
    const netPrice = toMoney(lineGross - itemDiscount);
    const gstRate = resolveUnitGstRate(it, cleanMode);
    if (cleanMode === 'GST') rates.add(gstRate);
    const gstAmount = cleanMode === 'GST' ? toMoney((netPrice * gstRate) / 100) : 0;
    const lineTotal = toMoney(netPrice + gstAmount);

    subtotal = toMoney(subtotal + lineGross);
    itemDiscountsTotal = toMoney(itemDiscountsTotal + itemDiscount);
    rawItemGst = toMoney(rawItemGst + gstAmount);

    return {
      ...it,
      qty,
      selling_price: sellingPrice,
      item_discount: itemDiscount,
      net_price: netPrice,
      gst_rate: gstRate,
      gst_amount: gstAmount,
      line_total: lineTotal,
    };
  });

  const netAfterItemDiscounts = toMoney(subtotal - itemDiscountsTotal);
  const cleanDiscType = String(discountType || 'FLAT').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FLAT';
  const rawDiscVal = Math.max(0, toMoney(discountValue || 0));
  const billLevelDiscount =
    cleanDiscType === 'PERCENT'
      ? toMoney((netAfterItemDiscounts * Math.min(100, rawDiscVal)) / 100)
      : Math.min(netAfterItemDiscounts, rawDiscVal);

  const extraCharges = Math.max(0, toMoney(additionalCharges || 0));
  const taxableAmount = toMoney(Math.max(0, netAfterItemDiscounts - billLevelDiscount) + extraCharges);

  const ratio =
    netAfterItemDiscounts > 0 ? Math.max(0, netAfterItemDiscounts - billLevelDiscount) / netAfterItemDiscounts : 1;
  const effectiveGst = cleanMode === 'GST' ? toMoney(rawItemGst * ratio) : 0;

  // Match intra-state CGST/SGST split rounding used on server
  const cgstAmount = cleanMode === 'GST' ? toMoney(effectiveGst / 2) : 0;
  const sgstAmount = cleanMode === 'GST' ? toMoney(effectiveGst - cgstAmount) : 0;
  const totalTax = toMoney(cgstAmount + sgstAmount);
  const preRoundTotal = toMoney(Math.max(0, taxableAmount + totalTax));
  const roundOffVal = autoRoundOff
    ? toMoney(Math.round(preRoundTotal) - preRoundTotal)
    : toMoney(roundOff || 0);
  const grandTotal = toMoney(Math.max(0, preRoundTotal + roundOffVal));

  const rateList = Array.from(rates);
  const gstLabel =
    cleanMode !== 'GST'
      ? 'GST (0%)'
      : rateList.length === 0
      ? 'GST'
      : rateList.length === 1
      ? `GST (${rateList[0]}%)`
      : 'GST (Mixed)';

  return {
    billingMode: cleanMode,
    computedItems,
    subtotal,
    itemDiscountsTotal,
    discountAmount: toMoney(itemDiscountsTotal + billLevelDiscount),
    taxableAmount,
    cgstAmount,
    sgstAmount,
    gstAmount: totalTax,
    gstRateLabel: gstLabel,
    gstRates: rateList,
    preRoundTotal,
    roundOff: roundOffVal,
    grandTotal,
  };
}

/**
 * Recalculates a queued SALE draft payload using authoritative unit GST rates.
 * Preserves full-paid vs partial/Udhaari intent cleanly.
 */
export function recalculateDraftPayload(payload, updatedItems) {
  const billingMode = payload?.billing_mode || 'GST';
  const totals = calculateBillTotals({
    items: updatedItems,
    billingMode,
    discountType: payload?.discount_type || 'PERCENT',
    discountValue: payload?.discount_value || 0,
    additionalCharges: payload?.additional_charges || 0,
    roundOff: payload?.round_off || 0,
  });

  const oldGrand = toMoney(payload?.grand_total || 0);
  const oldPaid = toMoney(payload?.paid_amount || 0);
  const wasFullPaid = oldPaid > 0 && (oldGrand <= 0 || Math.abs(oldPaid - oldGrand) <= 2 || oldPaid >= oldGrand);

  const nextPaid = wasFullPaid ? totals.grandTotal : Math.min(totals.grandTotal, oldPaid);
  const oldSp = payload?.split_payments || {};
  const oldCash = toMoney(oldSp.cash_amount ?? oldSp.cash ?? 0);
  const oldUpi = toMoney(oldSp.upi_amount ?? oldSp.upi ?? 0);
  const oldBank = toMoney(oldSp.bank_amount ?? oldSp.bank ?? 0);
  const oldCard = toMoney(oldSp.card_amount ?? oldSp.card ?? 0);

  let cash = oldCash;
  let upi = oldUpi;
  let bank = oldBank;
  let card = oldCard;

  if (wasFullPaid) {
    const activeModes = [
      ['cash', oldCash],
      ['upi', oldUpi],
      ['bank', oldBank],
      ['card', oldCard],
    ].filter(([, amt]) => amt > 0);
    if (activeModes.length === 1) {
      cash = activeModes[0][0] === 'cash' ? nextPaid : 0;
      upi = activeModes[0][0] === 'upi' ? nextPaid : 0;
      bank = activeModes[0][0] === 'bank' ? nextPaid : 0;
      card = activeModes[0][0] === 'card' ? nextPaid : 0;
    } else if (oldPaid > 0 && activeModes.length > 1) {
      const ratio = nextPaid / oldPaid;
      cash = toMoney(oldCash * ratio);
      upi = toMoney(oldUpi * ratio);
      bank = toMoney(oldBank * ratio);
      card = toMoney(Math.max(0, nextPaid - cash - upi - bank));
    } else {
      cash = nextPaid;
      upi = 0;
      bank = 0;
      card = 0;
    }
  } else if (oldPaid > totals.grandTotal && oldPaid > 0) {
    const ratio = totals.grandTotal / oldPaid;
    cash = toMoney(oldCash * ratio);
    upi = toMoney(oldUpi * ratio);
    bank = toMoney(oldBank * ratio);
    card = toMoney(Math.max(0, totals.grandTotal - cash - upi - bank));
  }

  const nextPayments = [];
  if (cash > 0) nextPayments.push({ mode: 'CASH', amount: cash });
  if (upi > 0) nextPayments.push({ mode: 'UPI', amount: upi });
  if (bank > 0) nextPayments.push({ mode: 'BANK_TRANSFER', amount: bank });
  if (card > 0) nextPayments.push({ mode: 'CARD', amount: card });

  return {
    payload: {
      ...payload,
      items: totals.computedItems.map((it) => ({
        cycle_unit_id: it.cycle_unit_id,
        frame_number: it.frame_number,
        variant_id: it.variant_id,
        hsn_code: it.hsn_code || '87120010',
        selling_price: it.selling_price,
        item_discount: it.item_discount > 0 ? it.item_discount : undefined,
        gst_rate: it.gst_rate,
      })),
      grand_total: totals.grandTotal,
      paid_amount: nextPaid,
      payments: nextPayments,
      split_payments: {
        cash,
        upi,
        bank,
        card,
        cash_amount: cash,
        upi_amount: upi,
        bank_amount: bank,
        card_amount: card,
      },
    },
    totals,
    paidAmount: nextPaid,
    balanceAmount: toMoney(Math.max(0, totals.grandTotal - nextPaid)),
  };
}
