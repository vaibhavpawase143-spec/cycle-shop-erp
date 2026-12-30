import { extractFrameNumber } from '../utils/format';

const WEB_STORE_KEY = 'cyclepro_web_sqlite_v1';

function emptyStore() {
  return {
    sync_meta: {},
    cycle_models: [],
    cycle_variants: [],
    cycle_units: [],
    customers: [],
    sales_invoices: [],
    pending_sync: [],
    suppliers_cache: [],
    conflicts_cache: [],
    sales_items_cache: [],
    accounts_cache: [],
    payments_cache: [],
    ledger_entries_cache: [],
    expenses_cache: [],
  };
}

let state = null;

function loadState() {
  if (state) return state;
  try {
    const raw = typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(WEB_STORE_KEY) : null;
    if (raw) {
      state = { ...emptyStore(), ...JSON.parse(raw) };
      return state;
    }
  } catch {
    // ignore
  }
  state = emptyStore();
  return state;
}

function persist() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(WEB_STORE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore quota errors
  }
}

function upsertBy(list, item, key = 'id') {
  const idVal = item[key];
  const idx = list.findIndex((x) => x[key] === idVal);
  if (idx >= 0) list[idx] = { ...list[idx], ...item };
  else list.push(item);
}

function toSafeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toSafeGstRate(val, fallback = 5) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function toSafeStr(val, fallback = '') {
  return val == null ? fallback : String(val);
}

function sanitizeUnitRow(row, isOwner) {
  if (!row) return null;
  if (isOwner) return row;
  const { purchase_price, landing_cost, ...safe } = row;
  return safe;
}

const mockDb = {
  async execAsync() {},
  async withTransactionAsync(fn) {
    await fn();
    persist();
  },
  async runAsync(sql, params = []) {
    const st = loadState();
    const s = String(sql).trim();
    if (/INSERT INTO pending_sync/i.test(s)) {
      upsertBy(
        st.pending_sync,
        {
          id: params[0],
          client_tx_id: params[1],
          tx_type: params[2],
          local_ref_no: params[3],
          payload_json: params[4],
          status: 'PENDING',
          retry_count: 0,
          last_error: null,
          server_ref_no: null,
          created_at: params[5],
          updated_at: params[6],
        },
        'client_tx_id'
      );
    } else if (/UPDATE pending_sync\s+SET status = \?/i.test(s)) {
      const row = st.pending_sync.find((r) => r.client_tx_id === params[5]);
      if (row) {
        row.status = params[0];
        if (params[1] != null) row.server_ref_no = params[1];
        row.last_error = params[2];
        if (params[3] === 'FAILED' || params[3] === 'CONFLICT') row.retry_count = (row.retry_count || 0) + 1;
        row.updated_at = params[4];
      }
    } else if (/UPDATE pending_sync SET status = 'PENDING'/i.test(s)) {
      const row = st.pending_sync.find((r) => r.client_tx_id === params[1]);
      if (row) {
        row.status = 'PENDING';
        row.last_error = null;
        row.updated_at = params[0];
      }
    } else if (/UPDATE pending_sync SET payload_json = \?/i.test(s)) {
      const row = st.pending_sync.find((r) => r.client_tx_id === params[2]);
      if (row) {
        row.payload_json = params[0];
        row.status = 'PENDING';
        row.last_error = null;
        row.updated_at = params[1];
      }
    } else if (/DELETE FROM pending_sync/i.test(s)) {
      st.pending_sync = st.pending_sync.filter((r) => r.client_tx_id !== params[0]);
    } else if (/INSERT OR REPLACE INTO conflicts_cache/i.test(s)) {
      upsertBy(
        st.conflicts_cache,
        {
          id: params[0],
          client_tx_id: params[1],
          tx_type: params[2],
          frame_number: params[3],
          local_ref_no: params[4],
          reason: params[5],
          status: 'OPEN',
          created_at: params[6],
        },
        'id'
      );
    } else if (/UPDATE conflicts_cache SET status = 'RESOLVED'/i.test(s)) {
      const row = st.conflicts_cache.find((r) => r.id === params[0]);
      if (row) row.status = 'RESOLVED';
    } else if (/UPDATE cycle_units SET status = 'AVAILABLE'/i.test(s) && params.length === 2) {
      const row = st.cycle_units.find((r) => r.id === params[1]);
      if (row) {
        row.status = 'AVAILABLE';
        row.updated_at = params[0];
      }
    }
    persist();
  },
  async getAllAsync(sql, params = []) {
    const st = loadState();
    const s = String(sql).trim();
    if (/FROM pending_sync/i.test(s)) {
      return st.pending_sync
        .filter((r) => ['PENDING', 'FAILED', 'CONFLICT'].includes(r.status))
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    }
    if (/FROM conflicts_cache/i.test(s)) {
      return st.conflicts_cache
        .filter((r) => r.status === 'OPEN')
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    }
    return [];
  },
  async getFirstAsync(sql) {
    const st = loadState();
    if (/COUNT\(\*\).*FROM pending_sync/i.test(String(sql))) {
      return { cnt: st.pending_sync.filter((r) => ['PENDING', 'FAILED'].includes(r.status)).length };
    }
    return null;
  },
};

export async function getDb() {
  loadState();
  return mockDb;
}

export async function initDatabase() {
  loadState();
}

export async function getMeta(key) {
  return loadState().sync_meta[key] ?? null;
}

export async function setMeta(key, value) {
  const st = loadState();
  st.sync_meta[key] = value == null ? null : String(value);
  persist();
}

export async function getCachedCounts() {
  const st = loadState();
  return {
    units: st.cycle_units.length,
    variants: st.cycle_variants.length,
    models: st.cycle_models.length,
    customers: st.customers.length,
    invoices: st.sales_invoices.length,
    salesItems: st.sales_items_cache.length,
    accounts: st.accounts_cache.length,
    payments: st.payments_cache.length,
    ledgerEntries: st.ledger_entries_cache.length,
    expenses: st.expenses_cache.length,
  };
}

export async function clearShopCache() {
  const st = loadState();
  const keptPending = st.pending_sync;
  state = { ...emptyStore(), pending_sync: keptPending };
  persist();
}

export async function upsertSyncPullData(data = {}, isOwner = false) {
  const st = loadState();
  for (const m of data.cycle_models || []) {
    if (!m?.id) continue;
    upsertBy(st.cycle_models, {
      id: toSafeStr(m.id),
      name: toSafeStr(m.name, 'Model'),
      brand_name: toSafeStr(m.brand_name),
      category_name: toSafeStr(m.category_name),
      hsn_code: toSafeStr(m.hsn_code, '87120010'),
      is_e_cycle: m.is_e_cycle ? 1 : 0,
    });
  }
  for (const v of data.cycle_variants || []) {
    if (!v?.id) continue;
    upsertBy(st.cycle_variants, {
      id: toSafeStr(v.id),
      model_id: toSafeStr(v.model_id),
      sku: toSafeStr(v.sku),
      size: toSafeStr(v.size),
      color: toSafeStr(v.color),
      mrp: toSafeNum(v.mrp, 0),
      default_gst_rate: toSafeGstRate(v.default_gst_rate, 5),
      bulk_qty: toSafeNum(v.bulk_qty, 0),
      model_name: toSafeStr(v.model_name),
      brand_name: toSafeStr(v.brand_name),
    });
  }
  for (const u of data.cycle_units || []) {
    if (!u?.id || !u?.frame_number) continue;
    st.cycle_units = st.cycle_units.filter(
      (x) => x.id === u.id || String(x.frame_number).toLowerCase() !== String(u.frame_number).toLowerCase()
    );
    upsertBy(st.cycle_units, {
      id: toSafeStr(u.id),
      variant_id: toSafeStr(u.variant_id),
      frame_number: toSafeStr(u.frame_number).trim(),
      qr_payload: toSafeStr(u.qr_payload),
      battery_no: u.battery_no ? toSafeStr(u.battery_no) : null,
      charger_no: u.charger_no ? toSafeStr(u.charger_no) : null,
      motor_no: u.motor_no ? toSafeStr(u.motor_no) : null,
      mrp: toSafeNum(u.mrp, 0),
      selling_price: toSafeNum(u.selling_price, 0),
      purchase_price: isOwner && u.purchase_price != null ? toSafeNum(u.purchase_price, 0) : null,
      landing_cost: isOwner && u.landing_cost != null ? toSafeNum(u.landing_cost, 0) : null,
      status: toSafeStr(u.status, 'AVAILABLE'),
      model_name: toSafeStr(u.model_name),
      brand_name: toSafeStr(u.brand_name),
      size: toSafeStr(u.size),
      color: toSafeStr(u.color),
      sku: toSafeStr(u.sku),
      hsn_code: toSafeStr(u.hsn_code, '87120010'),
      gst_rate: toSafeGstRate(u.gst_rate, 5),
      is_e_cycle: u.is_e_cycle ? 1 : 0,
      updated_at: u.updated_at ? toSafeStr(u.updated_at) : new Date().toISOString(),
    });
  }
  for (const c of data.customers || []) {
    if (!c?.id) continue;
    upsertBy(st.customers, {
      id: toSafeStr(c.id),
      customer_code: toSafeStr(c.customer_code),
      name: toSafeStr(c.name, 'Customer'),
      phone: toSafeStr(c.phone),
      whatsapp_no: toSafeStr(c.whatsapp_no || c.phone),
      city: toSafeStr(c.city),
      current_balance: toSafeNum(c.current_balance, 0),
      credit_limit: toSafeNum(c.credit_limit, 0),
      is_walkin: c.is_walkin ? 1 : 0,
      ageing_days: toSafeNum(c.ageing_days, 0),
    });
  }
  for (const inv of data.recent_invoices || []) {
    if (!inv?.id || !inv?.invoice_no) continue;
    const deliveryNote =
      inv.delivery_details_json && typeof inv.delivery_details_json === 'object'
        ? toSafeStr(inv.delivery_details_json.note)
        : '';
    upsertBy(st.sales_invoices, {
      id: toSafeStr(inv.id),
      invoice_no: toSafeStr(inv.invoice_no),
      invoice_date: inv.invoice_date ? toSafeStr(inv.invoice_date) : new Date().toISOString(),
      invoice_type: toSafeStr(inv.invoice_type, 'RETAIL'),
      billing_mode: toSafeStr(inv.billing_mode, 'GST'),
      subtotal: toSafeNum(inv.subtotal, 0),
      discount_amount: toSafeNum(inv.discount_amount, 0),
      additional_charges: toSafeNum(inv.additional_charges, 0),
      taxable_amount: toSafeNum(inv.taxable_amount, 0),
      cgst_amount: toSafeNum(inv.cgst_amount, 0),
      sgst_amount: toSafeNum(inv.sgst_amount, 0),
      igst_amount: toSafeNum(inv.igst_amount, 0),
      round_off: toSafeNum(inv.round_off, 0),
      terms_snapshot: toSafeStr(inv.terms_snapshot),
      delivery_note: deliveryNote,
      grand_total: toSafeNum(inv.grand_total, 0),
      paid_amount: toSafeNum(inv.paid_amount, 0),
      balance_amount: toSafeNum(inv.balance_amount, 0),
      payment_status: toSafeStr(inv.payment_status, 'PAID'),
      status: toSafeStr(inv.status, 'CONFIRMED'),
      customer_name: toSafeStr(inv.customer_name, 'Walk-in'),
      customer_id: toSafeStr(inv.customer_id),
      customer_phone: toSafeStr(inv.customer_phone),
      customer_address: toSafeStr(inv.customer_address),
      customer_city: toSafeStr(inv.customer_city),
      customer_state: toSafeStr(inv.customer_state),
      customer_state_code: toSafeStr(inv.customer_state_code),
      customer_gstin: toSafeStr(inv.customer_gstin),
      customer_current_balance: toSafeNum(inv.customer_current_balance, 0),
      created_by: toSafeStr(inv.created_by),
      staff_name: toSafeStr(inv.staff_name),
      is_offline_draft: 0,
    });
  }
  if (data.shop_profile) st.sync_meta.shop_profile_json = JSON.stringify(data.shop_profile);
  if (Array.isArray(data.invoice_templates)) {
    st.sync_meta.invoice_templates_json = JSON.stringify(data.invoice_templates);
  }
  if (Array.isArray(data.payment_accounts)) st.sync_meta.payment_accounts_json = JSON.stringify(data.payment_accounts);
  if (isOwner) {
    if (Array.isArray(data.conflicts)) st.conflicts_cache = data.conflicts;
    if (Array.isArray(data.suppliers)) st.suppliers_cache = data.suppliers;
    if (Array.isArray(data.sales_items)) st.sales_items_cache = data.sales_items;
    if (Array.isArray(data.accounts)) st.accounts_cache = data.accounts;
    if (Array.isArray(data.payments)) st.payments_cache = data.payments;
    if (Array.isArray(data.ledger_entries)) st.ledger_entries_cache = data.ledger_entries;
    if (Array.isArray(data.expenses)) st.expenses_cache = data.expenses;
    if (data.today_split) {
      st.sync_meta.today_cash = String(toSafeNum(data.today_split.cash, 0));
      st.sync_meta.today_upi = String(toSafeNum(data.today_split.upi, 0));
      st.sync_meta.today_bank = String(toSafeNum(data.today_split.bank, 0));
    }
  }
  persist();
  return { skippedCount: 0, skipped: [] };
}

export async function findUnitByFrameLocal(rawInput, isOwner = false) {
  const frameNo = extractFrameNumber(rawInput);
  if (!frameNo) return null;
  const st = loadState();
  const lo = frameNo.toLowerCase();
  const exact = st.cycle_units.find(
    (u) => String(u.frame_number).toLowerCase() === lo || String(u.qr_payload || '').toLowerCase() === String(rawInput).trim().toLowerCase()
  );
  if (exact) return sanitizeUnitRow(exact, isOwner);
  if (frameNo.length >= 4) {
    const partial = st.cycle_units.find((u) => String(u.frame_number).toLowerCase().endsWith(lo));
    if (partial) return sanitizeUnitRow(partial, isOwner);
  }
  return null;
}

export async function listCachedUnits({ search = '', statusFilter = 'ALL', isOwner = false } = {}) {
  const q = String(search || '').trim().toLowerCase();
  return loadState()
    .cycle_units.filter((u) => {
      const hay = `${u.frame_number || ''} ${u.model_name || ''} ${u.brand_name || ''}`.toLowerCase();
      if (q && !hay.includes(q)) return false;
      const s = String(u.status || '').toUpperCase();
      if (statusFilter === 'AVAILABLE') return ['AVAILABLE', 'IN_STOCK'].includes(s);
      if (statusFilter === 'SOLD') return ['SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE'].includes(s);
      if (statusFilter === 'DAMAGED') return ['DAMAGED', 'RETURNED', 'REPAIR'].includes(s);
      return true;
    })
    .map((u) => sanitizeUnitRow(u, isOwner));
}

export async function reserveLocalUnit(frameNumber) {
  const st = loadState();
  const u = st.cycle_units.find((x) => String(x.frame_number).toLowerCase() === String(frameNumber).toLowerCase());
  if (u) {
    u.status = 'RESERVED';
    u.updated_at = new Date().toISOString();
    persist();
  }
}

export async function releaseLocalUnit(frameNumber) {
  const st = loadState();
  const u = st.cycle_units.find(
    (x) => String(x.frame_number).toLowerCase() === String(frameNumber).toLowerCase() && x.status === 'RESERVED'
  );
  if (u) {
    u.status = 'AVAILABLE';
    u.updated_at = new Date().toISOString();
    persist();
  }
}

export async function deleteLocalDraftInvoice(localRefNo) {
  const st = loadState();
  st.sales_invoices = st.sales_invoices.filter(
    (inv) => !(inv.is_offline_draft && (inv.local_ref_no === localRefNo || inv.invoice_no === localRefNo))
  );
  persist();
}

export async function updateLocalDraftInvoiceTotals(localRefNo, { grand_total, paid_amount, balance_amount }) {
  const st = loadState();
  const inv = st.sales_invoices.find(
    (r) => r.is_offline_draft && (r.local_ref_no === localRefNo || r.invoice_no === localRefNo)
  );
  if (inv) {
    inv.grand_total = Number(grand_total || 0);
    inv.paid_amount = Number(paid_amount || 0);
    inv.balance_amount = Number(balance_amount || 0);
    inv.payment_status = inv.balance_amount <= 0 ? 'PAID' : inv.paid_amount > 0 ? 'PARTIAL' : 'UNPAID';
    persist();
  }
}

export async function listCachedCustomers(search = '') {
  const q = String(search || '').trim().toLowerCase();
  return loadState()
    .customers.filter((c) => !q || `${c.name || ''} ${c.phone || ''} ${c.customer_code || ''}`.toLowerCase().includes(q))
    .sort((a, b) => Number(b.current_balance || 0) - Number(a.current_balance || 0));
}

export async function applyLocalCustomerPayment(customerId, amount) {
  const st = loadState();
  const c = st.customers.find((x) => x.id === customerId);
  if (c) {
    c.current_balance = Math.max(0, Number(c.current_balance || 0) - Number(amount || 0));
    persist();
  }
}

export async function listCachedVariants() {
  return loadState().cycle_variants;
}

export async function listCachedSuppliers() {
  return loadState().suppliers_cache;
}

export async function listCachedInvoices({ createdBy = null, limit = 300 } = {}) {
  const rows = createdBy
    ? loadState().sales_invoices.filter((i) => i.created_by === createdBy)
    : loadState().sales_invoices;
  return [...rows].sort((a, b) => String(b.invoice_date || '').localeCompare(String(a.invoice_date || ''))).slice(0, limit);
}

export async function listCachedSalesItems(invoiceId = null) {
  const rows = loadState().sales_items_cache;
  return invoiceId ? rows.filter((it) => it.invoice_id === invoiceId) : rows;
}

export async function listCachedAccounts() {
  return loadState().accounts_cache;
}

export async function getCachedShopProfile() {
  const raw = await getMeta('shop_profile_json');
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function getCachedInvoiceTemplates() {
  const raw = await getMeta('invoice_templates_json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getCachedPaymentAccounts() {
  const raw = await getMeta('payment_accounts_json');
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through
    }
  }
  return listCachedAccounts();
}

export async function listCachedPayments(limit = 500) {
  return loadState().payments_cache.slice(0, limit);
}

export async function listCachedLedgerEntries(limit = 500) {
  return loadState().ledger_entries_cache.slice(0, limit);
}

export async function listCachedExpenses(limit = 300) {
  return loadState().expenses_cache.slice(0, limit);
}

export async function saveLocalDraftInvoice(draft) {
  const st = loadState();
  st.sales_invoices.unshift({
    id: draft.id,
    invoice_no: draft.local_ref_no,
    local_ref_no: draft.local_ref_no,
    invoice_date: draft.invoice_date || new Date().toISOString(),
    invoice_type: draft.invoice_type || 'RETAIL',
    billing_mode: draft.billing_mode || 'GST',
    grand_total: Number(draft.grand_total || 0),
    paid_amount: Number(draft.paid_amount || 0),
    balance_amount: Number(draft.balance_amount || 0),
    payment_status:
      Number(draft.balance_amount || 0) <= 0 ? 'PAID' : Number(draft.paid_amount || 0) > 0 ? 'PARTIAL' : 'UNPAID',
    status: 'CONFIRMED',
    customer_name: draft.customer_name || 'Walk-in',
    created_by: draft.created_by || '',
    staff_name: draft.staff_name || '',
    is_offline_draft: 1,
  });
  persist();
}

export async function updateLocalDraftToServerInvoice(localRefNo, serverInvoice) {
  if (!localRefNo || !serverInvoice?.invoice_no) return;
  const st = loadState();
  st.sales_invoices = st.sales_invoices.filter(
    (x) => !((x.local_ref_no === localRefNo || x.invoice_no === localRefNo) && x.id !== serverInvoice.id)
  );
  upsertBy(st.sales_invoices, { ...serverInvoice, local_ref_no: localRefNo, is_offline_draft: 0 });
  persist();
}
