import { matchesPeriod } from './format';

export function buildPaymentModeBadge(invoice, invPayments = []) {
  const paid = Number(invoice?.paid_amount || 0);
  const bal = Number(invoice?.balance_amount || 0);
  const modes = Array.from(
    new Set(
      invPayments
        .map((p) => {
          const m = String(p.payment_mode || '').toUpperCase();
          if (m === 'BANK_TRANSFER' || m === 'CARD') return 'BANK';
          return m;
        })
        .filter(Boolean)
    )
  );
  if (bal > 0 && paid <= 0) {
    return { label: 'DUE', key: 'DUE', detail: 'Unpaid / Udhaari' };
  }
  if (modes.length > 1) {
    const parts = invPayments.map((p) => `${p.payment_mode}: ₹${Number(p.amount || 0).toLocaleString('en-IN')}`);
    return { label: 'SPLIT', key: 'SPLIT', detail: parts.join(' • ') };
  }
  if (modes.length === 1) {
    const label = bal > 0 ? `${modes[0]}+DUE` : modes[0];
    return { label, key: modes[0], detail: bal > 0 ? `Partial ${modes[0]} + Due` : modes[0] };
  }
  if (bal > 0) return { label: 'PARTIAL', key: 'DUE', detail: 'Partial Due' };
  return { label: String(invoice?.payment_status || 'PAID').toUpperCase(), key: 'CASH', detail: 'Paid' };
}

export function computePeriodMetrics({
  invoices = [],
  salesItems = [],
  payments = [],
  expenses = [],
  customers = [],
  variants = [],
  period = 'today',
}) {
  const itemsMap = new Map();
  for (const it of salesItems) {
    if (!it?.invoice_id) continue;
    const arr = itemsMap.get(it.invoice_id) || [];
    arr.push(it);
    itemsMap.set(it.invoice_id, arr);
  }

  const paymentMap = new Map();
  for (const p of payments) {
    if (!p?.sales_invoice_id) continue;
    const arr = paymentMap.get(p.sales_invoice_id) || [];
    arr.push(p);
    paymentMap.set(p.sales_invoice_id, arr);
  }

  const filteredInvoices = invoices.filter((inv) => {
    const st = String(inv.status || '').toUpperCase();
    if (st === 'CANCELLED') return false;
    return matchesPeriod(inv.invoice_date, period);
  });

  const filteredInvoiceIds = new Set(filteredInvoices.map((i) => i.id));
  const totalSale = filteredInvoices.reduce((s, b) => s + Number(b.grand_total || 0), 0);
  const billCount = filteredInvoices.length;

  let profitEstimate = 0;
  let costKnownItems = 0;
  const modelMap = new Map();

  for (const it of salesItems) {
    if (!filteredInvoiceIds.has(it.invoice_id)) continue;
    const qty = Math.max(1, Number(it.qty || 1));
    const revenue = Number(it.line_total || Number(it.selling_price || 0) * qty);
    const costPerUnit = Number(it.cost_price || 0);
    if (costPerUnit > 0) {
      profitEstimate += revenue - costPerUnit * qty;
      costKnownItems += 1;
    }
    const modelTitle = [it.brand_name, it.model_name].filter(Boolean).join(' ').trim() || 'Cycle Unit';
    const prev = modelMap.get(modelTitle) || { name: modelTitle, qty: 0, revenue: 0 };
    prev.qty += qty;
    prev.revenue += revenue;
    modelMap.set(modelTitle, prev);
  }

  let cashTotal = 0;
  let upiTotal = 0;
  let bankTotal = 0;
  const customerReceipts = payments.filter((p) => {
    const pt = String(p.party_type || '').toUpperCase();
    const t = String(p.payment_type || 'RECEIPT').toUpperCase();
    if (pt !== 'CUSTOMER' || t !== 'RECEIPT') return false;
    return matchesPeriod(p.payment_date, period);
  });
  for (const p of customerReceipts) {
    const mode = String(p.payment_mode || '').toUpperCase();
    const amt = Number(p.amount || 0);
    if (mode === 'CASH') cashTotal += amt;
    else if (mode === 'UPI') upiTotal += amt;
    else bankTotal += amt;
  }

  const expenseTotal = expenses
    .filter((e) => matchesPeriod(e.expense_date, period))
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const staffMap = new Map();
  for (const inv of filteredInvoices) {
    const staffName = String(inv.staff_name || 'Owner').trim() || 'Owner';
    const prev = staffMap.get(staffName) || { name: staffName, count: 0, total: 0 };
    prev.count += 1;
    prev.total += Number(inv.grand_total || 0);
    staffMap.set(staffName, prev);
  }

  const staffRanking = Array.from(staffMap.values()).sort((a, b) => b.total - a.total);
  const topModels = Array.from(modelMap.values()).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);

  // Live totals (always independent of period filter)
  const udhaariTotal = customers.reduce((s, c) => s + Number(c.current_balance || 0), 0);
  const lowStock = variants.filter((v) => Number(v.bulk_qty || 0) <= 2).length;

  return {
    totalSale,
    billCount,
    cashTotal,
    upiTotal,
    bankTotal,
    collectedTotal: cashTotal + upiTotal + bankTotal,
    profitEstimate,
    hasCostData: costKnownItems > 0,
    expenseTotal,
    udhaariTotal,
    lowStock,
    filteredInvoices,
    itemsMap,
    paymentMap,
    staffRanking,
    topModels,
  };
}

export function computeAccountBalances(accounts = []) {
  let cash = 0;
  let upi = 0;
  let bank = 0;
  for (const a of accounts) {
    const t = String(a.account_type || '').toUpperCase();
    const bal = Number(a.current_balance || 0);
    if (t === 'CASH') cash += bal;
    else if (t === 'UPI') upi += bal;
    else bank += bal;
  }
  return { cash, upi, bank, total: cash + upi + bank };
}
