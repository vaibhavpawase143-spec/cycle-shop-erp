const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog, enqueueSync } = require('../utils/auditLogger');
const { getExistingTables, columnExists } = require('../utils/schemaHelpers');
const { IFSC_REGEX } = require('../utils/indianTaxValidators');
const { resolveActiveFinancialYear } = require('./financialYears.service');

const DEFAULT_EXPENSE_CATEGORIES = [
  'Shop Rent',
  'Electricity Bill',
  'Staff Salary & Tea/Snacks',
  'Transport & Hamali',
  'Cycle Fitting & Puncture/Tools',
  'Marketing & Printing',
  'Telephone & Internet',
  'Miscellaneous',
];

function toNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

/**
 * Computes Indian Financial Year (1 April - 31 March), e.g. '2026-27'.
 */
function computeFinancialYear(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1..12
  if (month >= 4) {
    return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
  }
  return `${year - 1}-${String(year % 100).padStart(2, '0')}`;
}

function getFinancialYearBounds(fyStr) {
  const m = String(fyStr || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) {
    const cur = computeFinancialYear(new Date());
    const [startYear] = cur.split('-').map(Number);
    return { fy: cur, from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` };
  }
  const startYear = Number(m[1]);
  return { fy: fyStr, from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` };
}

function addRecurrenceInterval(dateStr, rule) {
  const d = new Date(dateStr || new Date().toISOString().slice(0, 10));
  if (rule === 'YEARLY') {
    d.setFullYear(d.getFullYear() + 1);
  } else if (rule === 'QUARTERLY') {
    d.setMonth(d.getMonth() + 3);
  } else {
    d.setMonth(d.getMonth() + 1);
  }
  return d.toISOString().slice(0, 10);
}

async function resolveFirmId(client, shopId, preferredFirmId) {
  if (preferredFirmId) return preferredFirmId;
  const res = await client.query(
    `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1`,
    [shopId]
  );
  return res.rows[0]?.firm_id || null;
}

async function generatePaymentNo(client, shopId, paymentType, dateInput) {
  const dateStr =
    dateInput && /^\d{4}-\d{2}-\d{2}$/.test(String(dateInput).trim())
      ? String(dateInput).trim()
      : new Date().toISOString().slice(0, 10);
  const compact = dateStr.replace(/-/g, '');
  const prefixTag =
    paymentType === 'RECEIPT' || paymentType === 'ADVANCE'
      ? 'REC'
      : paymentType === 'CONTRA'
      ? 'CNT'
      : 'PAY';
  const prefix = `${prefixTag}-${compact}-`;

  const res = await client.query(
    `SELECT payment_no FROM payments
     WHERE shop_id = $1 AND payment_no LIKE $2
     ORDER BY payment_no DESC LIMIT 1`,
    [shopId, `${prefix}%`]
  );
  let seq = 1;
  if (res.rows.length > 0) {
    const parsed = parseInt(String(res.rows[0].payment_no).slice(prefix.length), 10);
    if (Number.isFinite(parsed) && parsed >= 1) seq = parsed + 1;
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

async function ensureDefaultExpenseCategories(client, shopId) {
  const cntRes = await client.query(
    `SELECT COUNT(*)::int AS cnt FROM expense_categories WHERE shop_id = $1`,
    [shopId]
  );
  if ((cntRes.rows[0]?.cnt || 0) === 0) {
    for (const catName of DEFAULT_EXPENSE_CATEGORIES) {
      await client.query(
        `INSERT INTO expense_categories (id, shop_id, category_name, is_default, is_active, sync_status)
         VALUES ($1, $2, $3, TRUE, TRUE, 'PENDING')
         ON CONFLICT (shop_id, category_name) DO NOTHING`,
        [crypto.randomUUID(), shopId, catName]
      );
    }
  }
}

// ============================================================================
// Top Summary Strip
// ============================================================================

async function getLedgerSummary({ shopId, firmId = null }) {
  return withShopRls(shopId, async (client) => {
    const activeFirmId = firmId || null;
    const tables = await getExistingTables(client, [
      'accounts',
      'customers',
      'suppliers',
      'sales_invoices',
      'purchases',
      'payments',
      'expenses',
    ]);

    let cashInHand = 0;
    let bankUpiBalance = 0;
    if (tables.accounts) {
      const accRes = await client.query(
        `SELECT
           COALESCE(SUM(CASE WHEN account_type = 'CASH' THEN current_balance ELSE 0 END), 0) AS cash_total,
           COALESCE(SUM(CASE WHEN account_type IN ('BANK', 'UPI', 'CARD') THEN current_balance ELSE 0 END), 0) AS bank_upi_total
         FROM accounts
         WHERE shop_id = $1 AND is_active = TRUE
           AND ($2::uuid IS NULL OR firm_id = $2::uuid)`,
        [shopId, activeFirmId]
      );
      cashInHand = toNumber(accRes.rows[0]?.cash_total);
      bankUpiBalance = toNumber(accRes.rows[0]?.bank_upi_total);
    }

    let customerReceivable = 0;
    if (tables.sales_invoices) {
      const hasBalCol = await columnExists(client, 'sales_invoices', 'balance_amount');
      const expr = hasBalCol
        ? 'COALESCE(balance_amount, GREATEST(total_amount - paid_amount, 0))'
        : 'GREATEST(total_amount - paid_amount, 0)';
      const r = await client.query(
        `SELECT COALESCE(SUM(${expr}), 0) AS receivable
         FROM sales_invoices
         WHERE shop_id = $1 AND COALESCE(is_active, TRUE) = TRUE
           AND ($2::uuid IS NULL OR firm_id = $2::uuid)`,
        [shopId, activeFirmId]
      );
      customerReceivable = toNumber(r.rows[0]?.receivable);
    }

    let supplierPayable = 0;
    if (tables.suppliers) {
      const [hasOpenCol, hasBalType, hasSupFirm] = await Promise.all([
        columnExists(client, 'suppliers', 'opening_balance'),
        columnExists(client, 'suppliers', 'balance_type'),
        columnExists(client, 'suppliers', 'firm_id'),
      ]);
      if (hasOpenCol) {
        const sRes = await client.query(
          `SELECT COALESCE(SUM(${hasBalType ? "CASE WHEN balance_type = 'PAYABLE' THEN opening_balance ELSE -opening_balance END" : 'opening_balance'}), 0) AS net_open
           FROM suppliers WHERE shop_id = $1 AND is_active = TRUE
             ${hasSupFirm ? 'AND ($2::uuid IS NULL OR firm_id = $2::uuid OR firm_id IS NULL)' : ''}`,
          hasSupFirm ? [shopId, activeFirmId] : [shopId]
        );
        supplierPayable = toNumber(sRes.rows[0]?.net_open);
      }
      if (tables.purchases) {
        const pRes = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS pur_total
           FROM purchases
           WHERE shop_id = $1
             AND ($2::uuid IS NULL OR firm_id = $2::uuid)`,
          [shopId, activeFirmId]
        );
        supplierPayable = toNumber(supplierPayable + toNumber(pRes.rows[0]?.pur_total));
      }
      if (tables.payments) {
        const payRes = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS paid_total
           FROM payments
           WHERE shop_id = $1 AND party_type = 'SUPPLIER'
             AND ($2::uuid IS NULL OR firm_id = $2::uuid)`,
          [shopId, activeFirmId]
        );
        supplierPayable = toNumber(Math.max(0, supplierPayable - toNumber(payRes.rows[0]?.paid_total)));
      }
    }

    let todayExpenses = 0;
    if (tables.expenses) {
      const hasTotalCol = await columnExists(client, 'expenses', 'total_amount');
      const amtExpr = hasTotalCol ? 'COALESCE(total_amount, amount)' : 'amount';
      const eRes = await client.query(
        `SELECT COALESCE(SUM(${amtExpr}), 0) AS today_exp
         FROM expenses
         WHERE shop_id = $1 AND expense_date = CURRENT_DATE AND COALESCE(is_active, TRUE) = TRUE
           AND ($2::uuid IS NULL OR firm_id = $2::uuid)`,
        [shopId, activeFirmId]
      );
      todayExpenses = toNumber(eRes.rows[0]?.today_exp);
    }

    let cashCollected = 0;
    let upiCollected = 0;
    let cardCollected = 0;
    let bankCollected = 0;
    if (tables.payments) {
      const colRes = await client.query(
        `SELECT
           COALESCE(SUM(CASE WHEN payment_mode = 'CASH' THEN amount ELSE 0 END), 0) AS cash_collected,
           COALESCE(SUM(CASE WHEN payment_mode = 'UPI' THEN amount ELSE 0 END), 0) AS upi_collected,
           COALESCE(SUM(CASE WHEN payment_mode = 'CARD' THEN amount ELSE 0 END), 0) AS card_collected,
           COALESCE(SUM(CASE WHEN payment_mode IN ('BANK_TRANSFER', 'BANK', 'CHEQUE') THEN amount ELSE 0 END), 0) AS bank_collected
         FROM payments
         WHERE shop_id = $1 AND party_type = 'CUSTOMER'
           AND ($2::uuid IS NULL OR firm_id = $2::uuid)`,
        [shopId, activeFirmId]
      );
      cashCollected = toNumber(colRes.rows[0]?.cash_collected);
      upiCollected = toNumber(colRes.rows[0]?.upi_collected);
      cardCollected = toNumber(colRes.rows[0]?.card_collected);
      bankCollected = toNumber(colRes.rows[0]?.bank_collected);
    }

    return {
      cash_in_hand: cashInHand,
      bank_upi_balance: bankUpiBalance,
      cash_collected: cashCollected,
      upi_collected: upiCollected,
      card_collected: cardCollected,
      bank_collected: bankCollected,
      total_collected: toNumber(cashCollected + upiCollected + cardCollected + bankCollected),
      total_customer_receivable: customerReceivable,
      total_supplier_payable: Math.max(0, supplierPayable),
      today_expenses: todayExpenses,
      current_fy: computeFinancialYear(new Date()),
    };
  });
}

// ============================================================================
// Cash, Bank & UPI Accounts CRUD
// ============================================================================

async function listAccounts({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT *, COALESCE(account_name, name) AS display_name
       FROM accounts
       WHERE shop_id = $1 AND is_active = TRUE
       ORDER BY is_default DESC, (account_type = 'CASH') DESC, account_type ASC, created_at ASC`,
      [shopId]
    );
    const accounts = res.rows;
    let cashTotal = 0;
    let bankTotal = 0;
    let upiTotal = 0;
    for (const a of accounts) {
      const bal = toNumber(a.current_balance);
      if (a.account_type === 'CASH') cashTotal += bal;
      else if (a.account_type === 'UPI') upiTotal += bal;
      else bankTotal += bal;
    }
    return {
      accounts,
      liquidity: {
        cash_total: toNumber(cashTotal),
        bank_total: toNumber(bankTotal),
        upi_total: toNumber(upiTotal),
        total_liquidity: toNumber(cashTotal + bankTotal + upiTotal),
      },
    };
  });
}

async function createAccount({ shopId, userId, firmId, payload, ipAddress, deviceId }) {
  const accountName = String(payload.account_name || payload.name || '').trim();
  const accountType = String(payload.account_type || 'CASH').trim().toUpperCase();
  const ifscCode = payload.ifsc_code ? String(payload.ifsc_code).trim().toUpperCase() : null;
  const openingBalance = toNumber(payload.opening_balance || 0);

  if (!accountName) {
    const err = new Error('account_name is required');
    err.statusCode = 400;
    throw err;
  }
  if (!['CASH', 'BANK', 'UPI'].includes(accountType)) {
    const err = new Error('account_type must be CASH, BANK, or UPI');
    err.statusCode = 400;
    throw err;
  }
  if (ifscCode && !IFSC_REGEX.test(ifscCode)) {
    const err = new Error('Invalid IFSC code format (e.g. HDFC0000123)');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const resolvedFirmId = await resolveFirmId(client, shopId, payload.firm_id || firmId);
    if (!resolvedFirmId) {
      const err = new Error('Active legal firm context is required');
      err.statusCode = 400;
      throw err;
    }

    if (payload.is_default) {
      await client.query(`UPDATE accounts SET is_default = FALSE WHERE shop_id = $1`, [shopId]);
    }

    const id = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO accounts (
         id, shop_id, firm_id, name, account_name, account_type,
         bank_name, account_no, ifsc_code, upi_id,
         opening_balance, current_balance, is_default, is_active, sync_status
       )
       VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $10, $11, TRUE, 'PENDING')
       RETURNING *`,
      [
        id,
        shopId,
        resolvedFirmId,
        accountName,
        accountType,
        payload.bank_name ? String(payload.bank_name).trim() : null,
        payload.account_no ? String(payload.account_no).trim() : null,
        ifscCode,
        payload.upi_id ? String(payload.upi_id).trim() : null,
        openingBalance,
        Boolean(payload.is_default),
      ]
    );
    const created = res.rows[0];

    if (openingBalance !== 0) {
      const today = new Date().toISOString().slice(0, 10);
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, entry_date, financial_year,
           party_type, party_id, reference_type, reference_id,
           debit_amount, credit_amount, balance_after, narration, description, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'ACCOUNT', $4, 'OPENING', NULL, $7, $8, $9, $10, $10, 'PENDING')`,
        [
          crypto.randomUUID(),
          shopId,
          resolvedFirmId,
          id,
          today,
          computeFinancialYear(today),
          openingBalance > 0 ? openingBalance : 0,
          openingBalance < 0 ? Math.abs(openingBalance) : 0,
          openingBalance,
          `Opening balance for ${accountName}`,
        ]
      );
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'accounts',
      entityId: id,
      operation: 'INSERT',
      payload: created,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'LEDGER',
      actionType: 'CREATE_ACCOUNT',
      recordId: id,
      newValue: created,
      ipAddress,
      deviceId,
    });

    return { account: created };
  });
}

async function updateAccount({ shopId, userId, accountId, payload, ipAddress, deviceId }) {
  const ifscCode = payload.ifsc_code !== undefined
    ? (payload.ifsc_code ? String(payload.ifsc_code).trim().toUpperCase() : null)
    : undefined;

  if (ifscCode && !IFSC_REGEX.test(ifscCode)) {
    const err = new Error('Invalid IFSC code format');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const prevRes = await client.query(
      `SELECT * FROM accounts WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [accountId, shopId]
    );
    if (prevRes.rows.length === 0) return null;
    const prev = prevRes.rows[0];

    if (payload.is_default === true) {
      await client.query(`UPDATE accounts SET is_default = FALSE WHERE shop_id = $1`, [shopId]);
    }

    const nextName = payload.account_name !== undefined ? String(payload.account_name).trim() : prev.account_name || prev.name;
    const updRes = await client.query(
      `UPDATE accounts
       SET name = $1,
           account_name = $1,
           bank_name = COALESCE($2, bank_name),
           account_no = COALESCE($3, account_no),
           ifsc_code = $4,
           upi_id = COALESCE($5, upi_id),
           is_default = COALESCE($6, is_default),
           is_active = COALESCE($7, is_active),
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $8 AND shop_id = $9
       RETURNING *`,
      [
        nextName,
        payload.bank_name !== undefined ? payload.bank_name || null : null,
        payload.account_no !== undefined ? payload.account_no || null : null,
        ifscCode !== undefined ? ifscCode : prev.ifsc_code,
        payload.upi_id !== undefined ? payload.upi_id || null : null,
        typeof payload.is_default === 'boolean' ? payload.is_default : null,
        typeof payload.is_active === 'boolean' ? payload.is_active : null,
        accountId,
        shopId,
      ]
    );
    const updated = updRes.rows[0];

    await enqueueSync(client, {
      shopId,
      entityType: 'accounts',
      entityId: accountId,
      operation: 'UPDATE',
      payload: updated,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'LEDGER',
      actionType: 'UPDATE_ACCOUNT',
      recordId: accountId,
      oldValue: prev,
      newValue: updated,
      ipAddress,
      deviceId,
    });

    return { account: updated };
  });
}

// ============================================================================
// Pending Bills Lookup & Unified Payments / Split / Contra
// ============================================================================

async function listPendingBills({ shopId, partyType, partyId }) {
  return withShopRls(shopId, async (client) => {
    if (partyType === 'CUSTOMER') {
      const hasBalCol = await columnExists(client, 'sales_invoices', 'balance_amount');
      const hasInvNoCol = await columnExists(client, 'sales_invoices', 'invoice_no');
      const balExpr = hasBalCol ? 'COALESCE(balance_amount, GREATEST(total_amount - paid_amount, 0))' : 'GREATEST(total_amount - paid_amount, 0)';
      const noExpr = hasInvNoCol ? 'COALESCE(invoice_no, invoice_number)' : 'invoice_number';

      const res = await client.query(
        `SELECT id, ${noExpr} AS bill_no, invoice_date AS bill_date,
                total_amount AS bill_total, paid_amount, ${balExpr} AS balance_amount, payment_status
         FROM sales_invoices
         WHERE shop_id = $1 AND customer_id = $2
           AND payment_status IN ('UNPAID', 'PARTIAL')
           AND COALESCE(is_active, TRUE) = TRUE
         ORDER BY invoice_date ASC`,
        [shopId, partyId]
      );
      return { bills: res.rows };
    }

    if (partyType === 'SUPPLIER') {
      const hasBalCol = await columnExists(client, 'purchases', 'balance_amount');
      const hasPurNoCol = await columnExists(client, 'purchases', 'internal_pur_no');
      const balExpr = hasBalCol ? 'COALESCE(balance_amount, total_amount)' : 'total_amount';
      const noExpr = hasPurNoCol ? 'COALESCE(internal_pur_no, invoice_number)' : 'invoice_number';

      const res = await client.query(
        `SELECT id, ${noExpr} AS bill_no, invoice_number AS supplier_inv_no, purchase_date AS bill_date,
                total_amount AS bill_total, COALESCE(paid_amount, 0) AS paid_amount, ${balExpr} AS balance_amount, payment_status
         FROM purchases
         WHERE shop_id = $1 AND supplier_id = $2
           AND payment_status IN ('UNPAID', 'PARTIAL')
         ORDER BY purchase_date ASC`,
        [shopId, partyId]
      );
      return { bills: res.rows };
    }

    return { bills: [] };
  });
}

async function recordPayment({ shopId, userId, firmId, payload, ipAddress, deviceId }) {
  const paymentType = String(payload.payment_type || 'RECEIPT').trim().toUpperCase();
  const paymentDate = String(payload.payment_date || new Date().toISOString().slice(0, 10)).trim();
  if (!['RECEIPT', 'PAYMENT', 'EXPENSE', 'CONTRA', 'ADVANCE', 'REFUND'].includes(paymentType)) {
    const err = new Error('Invalid payment_type');
    err.statusCode = 400;
    throw err;
  }

  const splits = Array.isArray(payload.splits) && payload.splits.length > 0
    ? payload.splits
    : [
        {
          account_id: payload.account_id,
          payment_mode: payload.payment_mode || 'CASH',
          amount: payload.amount,
          transaction_ref_no: payload.transaction_ref_no || null,
        },
      ];

  const validSplits = splits
    .map((s) => ({
      account_id: s.account_id,
      payment_mode: String(s.payment_mode || 'CASH').trim().toUpperCase(),
      amount: toNumber(s.amount),
      transaction_ref_no: s.transaction_ref_no ? String(s.transaction_ref_no).trim() : null,
    }))
    .filter((s) => s.amount > 0);

  if (validSplits.length === 0) {
    const err = new Error('Payment amount must be greater than zero');
    err.statusCode = 400;
    throw err;
  }

  const totalAmount = toNumber(validSplits.reduce((acc, s) => acc + s.amount, 0));

  return withShopRls(shopId, async (client) => {
    const resolvedFirmId = await resolveFirmId(client, shopId, payload.firm_id || firmId);
    const activeFy = await resolveActiveFinancialYear(client, shopId);
    const financialYearId = payload.financial_year_id || activeFy?.id || null;
    const fy = computeFinancialYear(paymentDate);
    const partyType =
      paymentType === 'CONTRA'
        ? 'SELF_ACCOUNT'
        : paymentType === 'PAYMENT'
        ? 'SUPPLIER'
        : payload.party_type || 'CUSTOMER';
    const partyId = payload.party_id || null;
    const referenceId = payload.reference_id || null;

    if (paymentType === 'CONTRA') {
      const fromAccId = validSplits[0].account_id;
      const toAccId = payload.to_account_id;
      if (!fromAccId || !toAccId || fromAccId === toAccId) {
        const err = new Error('Contra transfer requires distinct source account_id and destination to_account_id');
        err.statusCode = 400;
        throw err;
      }

      const [fromRes, toRes] = await Promise.all([
        client.query(`SELECT * FROM accounts WHERE id = $1 AND shop_id = $2 FOR UPDATE`, [fromAccId, shopId]),
        client.query(`SELECT * FROM accounts WHERE id = $1 AND shop_id = $2 FOR UPDATE`, [toAccId, shopId]),
      ]);
      if (fromRes.rows.length === 0 || toRes.rows.length === 0) {
        const err = new Error('Source or destination account not found');
        err.statusCode = 404;
        throw err;
      }
      const fromAcc = fromRes.rows[0];
      const toAcc = toRes.rows[0];

      const paymentNo = payload.payment_no || (await generatePaymentNo(client, shopId, 'CONTRA', paymentDate));
      const payId = crypto.randomUUID();
      const payRes = await client.query(
        `INSERT INTO payments (
           id, shop_id, firm_id, account_id, to_account_id,
           payment_no, payment_type, party_type, party_id,
           payment_date, payment_mode, amount, transaction_ref_no, reference_number,
           remarks, notes, created_by, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'CONTRA', 'SELF_ACCOUNT', $5, $7, $8, $9, $10, $10, $11, $11, $12, 'PENDING')
         RETURNING *`,
        [
          payId,
          shopId,
          resolvedFirmId,
          fromAccId,
          toAccId,
          paymentNo,
          paymentDate,
          validSplits[0].payment_mode,
          totalAmount,
          validSplits[0].transaction_ref_no,
          payload.remarks || `Contra: ${fromAcc.account_name || fromAcc.name} -> ${toAcc.account_name || toAcc.name}`,
          userId,
        ]
      );

      const newFromBal = toNumber(toNumber(fromAcc.current_balance) - totalAmount);
      const newToBal = toNumber(toNumber(toAcc.current_balance) + totalAmount);
      await client.query(`UPDATE accounts SET current_balance = $1, updated_at = NOW() WHERE id = $2`, [newFromBal, fromAccId]);
      await client.query(`UPDATE accounts SET current_balance = $1, updated_at = NOW() WHERE id = $2`, [newToBal, toAccId]);

      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, entry_date, financial_year, party_type, party_id,
           reference_type, reference_id, debit_amount, credit_amount, balance_after, narration, description, sync_status
         )
         VALUES
           ($1, $2, $3, $4, $5, $6, 'ACCOUNT', $4, 'CONTRA', $7, 0, $8, $9, $10, $10, 'PENDING'),
           ($11, $2, $3, $12, $5, $6, 'ACCOUNT', $12, 'CONTRA', $7, $8, 0, $13, $14, $14, 'PENDING')`,
        [
          crypto.randomUUID(), shopId, resolvedFirmId, fromAccId, paymentDate, fy, payId, totalAmount, newFromBal,
          `Contra Out (${paymentNo}) to ${toAcc.account_name || toAcc.name}`,
          crypto.randomUUID(), toAccId, newToBal,
          `Contra In (${paymentNo}) from ${fromAcc.account_name || fromAcc.name}`,
        ]
      );

      await enqueueSync(client, { shopId, entityType: 'payments', entityId: payId, operation: 'INSERT', payload: payRes.rows[0] });
      await recordAuditLog(client, {
        shopId, userId, moduleName: 'LEDGER', actionType: 'CONTRA_TRANSFER', recordId: payId, newValue: payRes.rows[0], ipAddress, deviceId,
      });

      return { payments: [payRes.rows[0]], total_amount: totalAmount };
    }

    // RECEIPT / ADVANCE / PAYMENT / REFUND (supports multi-split)
    if (!partyId) {
      const err = new Error('party_id (Customer or Supplier) is required');
      err.statusCode = 400;
      throw err;
    }

    const isCustomerIn = partyType === 'CUSTOMER' && ['RECEIPT', 'ADVANCE'].includes(paymentType);
    const isSupplierOut = partyType === 'SUPPLIER' && ['PAYMENT', 'ADVANCE'].includes(paymentType);

    const recordedPayments = [];
    for (let idx = 0; idx < validSplits.length; idx += 1) {
      const leg = validSplits[idx];
      if (!leg.account_id) {
        const err = new Error(`Split ${idx + 1}: account_id is required`);
        err.statusCode = 400;
        throw err;
      }

      const accRes = await client.query(
        `SELECT * FROM accounts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [leg.account_id, shopId]
      );
      if (accRes.rows.length === 0) {
        const err = new Error('Selected account not found');
        err.statusCode = 404;
        throw err;
      }
      const acc = accRes.rows[0];
      const delta = isCustomerIn ? leg.amount : -leg.amount;
      const nextAccBal = toNumber(toNumber(acc.current_balance) + delta);

      await client.query(`UPDATE accounts SET current_balance = $1, updated_at = NOW() WHERE id = $2`, [nextAccBal, acc.id]);

      const payId = crypto.randomUUID();
      const baseNo = payload.payment_no || (await generatePaymentNo(client, shopId, paymentType, paymentDate));
      const paymentNo = validSplits.length > 1 ? `${baseNo}-${idx + 1}` : baseNo;

      const payRes = await client.query(
        `INSERT INTO payments (
           id, shop_id, firm_id, account_id, financial_year_id,
           payment_no, payment_type, party_type, party_id,
           customer_id, supplier_id, sales_invoice_id, purchase_id, reference_id,
           payment_date, payment_mode, amount, transaction_ref_no, reference_number, rrn_utr_no,
           remarks, notes, created_by, sync_status
         )
         VALUES (
           $1, $2, $3, $4, $20,
           $5, $6, $7, $8,
           $9, $10, $11, $12, $13,
           $14, $15, $16, $17, $17, $21,
           $18, $18, $19, 'PENDING'
         )
         RETURNING *`,
        [
          payId,
          shopId,
          resolvedFirmId,
          acc.id,
          paymentNo,
          paymentType,
          partyType,
          partyId,
          partyType === 'CUSTOMER' ? partyId : null,
          partyType === 'SUPPLIER' ? partyId : null,
          partyType === 'CUSTOMER' ? referenceId : null,
          partyType === 'SUPPLIER' ? referenceId : null,
          referenceId,
          paymentDate,
          leg.payment_mode,
          leg.amount,
          leg.transaction_ref_no,
          payload.remarks || `${paymentType} via ${leg.payment_mode}`,
          userId,
          financialYearId,
          payload.rrn_utr_no ? String(payload.rrn_utr_no).trim() : leg.transaction_ref_no,
        ]
      );
      recordedPayments.push(payRes.rows[0]);

      if (idx === 0 && payload.receipt_doc_id && partyType === 'SUPPLIER') {
        await client.query(
          `UPDATE supplier_documents
           SET entity_type = 'PAYMENT', entity_id = $1, supplier_id = COALESCE(supplier_id, $2)
           WHERE id = $3 AND shop_id = $4`,
          [payId, partyId, payload.receipt_doc_id, shopId]
        );
      }

      // Account ledger entry
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, entry_date, financial_year, party_type, party_id,
           reference_type, reference_id, debit_amount, credit_amount, balance_after, narration, description, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'ACCOUNT', $4, $7, $8, $9, $10, $11, $12, $12, 'PENDING')`,
        [
          crypto.randomUUID(),
          shopId,
          resolvedFirmId,
          acc.id,
          paymentDate,
          fy,
          isCustomerIn ? 'PAYMENT_IN' : 'PAYMENT_OUT',
          payId,
          isCustomerIn ? leg.amount : 0,
          isCustomerIn ? 0 : leg.amount,
          nextAccBal,
          `${paymentNo} (${leg.payment_mode})`,
        ]
      );

      // Party ledger entry
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, entry_date, financial_year, party_type, party_id,
           reference_type, reference_id, debit_amount, credit_amount, balance_after, narration, description, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, $13, $13, 'PENDING')`,
        [
          crypto.randomUUID(),
          shopId,
          resolvedFirmId,
          acc.id,
          paymentDate,
          fy,
          partyType,
          partyId,
          isCustomerIn ? 'PAYMENT_IN' : 'PAYMENT_OUT',
          payId,
          isSupplierOut ? leg.amount : 0,
          isCustomerIn ? leg.amount : 0,
          `${paymentNo} (${leg.payment_mode})`,
        ]
      );
    }

    // Settle allocated bills & update customer/supplier balances
    if (isCustomerIn) {
      let remaining = totalAmount;
      const allocs = Array.isArray(payload.allocations) && payload.allocations.length > 0
        ? payload.allocations
        : referenceId
        ? [{ id: referenceId, amount: totalAmount }]
        : [];

      for (const alloc of allocs) {
        if (remaining <= 0) break;
        const invRes = await client.query(
          `SELECT id, total_amount, paid_amount, COALESCE(balance_amount, total_amount - paid_amount) AS bal
           FROM sales_invoices WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
          [alloc.id, shopId]
        );
        if (invRes.rows.length > 0) {
          const inv = invRes.rows[0];
          const applyAmt = Math.min(remaining, toNumber(alloc.amount || inv.bal), toNumber(inv.bal));
          if (applyAmt > 0) {
            const nextPaid = toNumber(toNumber(inv.paid_amount) + applyAmt);
            const nextBal = toNumber(Math.max(0, toNumber(inv.bal) - applyAmt));
            const nextStatus = nextBal === 0 ? 'PAID' : 'PARTIAL';
            await client.query(
              `UPDATE sales_invoices
               SET paid_amount = $1, balance_amount = $2, payment_status = $3, updated_at = NOW()
               WHERE id = $4`,
              [nextPaid, nextBal, nextStatus, inv.id]
            );
            remaining = toNumber(remaining - applyAmt);
          }
        }
      }

      // FIFO auto-reconciliation when no specific bill was selected for a customer RECEIPT
      if (paymentType === 'RECEIPT' && allocs.length === 0 && remaining > 0) {
        const fifoRes = await client.query(
          `SELECT id, COALESCE(grand_total, total_amount) AS grand_total, paid_amount,
                  COALESCE(balance_amount, COALESCE(grand_total, total_amount) - paid_amount) AS bal
           FROM sales_invoices
           WHERE shop_id = $1
             AND customer_id = $2
             AND status NOT IN ('CANCELLED', 'RETURNED')
             AND COALESCE(balance_amount, COALESCE(grand_total, total_amount) - paid_amount) > 0.01
           ORDER BY invoice_date ASC, created_at ASC
           FOR UPDATE`,
          [shopId, partyId]
        );
        for (const inv of fifoRes.rows) {
          if (remaining <= 0) break;
          const invBal = toNumber(inv.bal);
          const applyAmt = Math.min(remaining, invBal);
          if (applyAmt > 0) {
            const nextPaid = toNumber(toNumber(inv.paid_amount) + applyAmt);
            const nextBal = toNumber(Math.max(0, invBal - applyAmt));
            const nextStatus = nextBal <= 0.01 ? 'PAID' : 'PARTIAL';
            await client.query(
              `UPDATE sales_invoices
               SET paid_amount = $1, balance_amount = $2, payment_status = $3, updated_at = NOW()
               WHERE id = $4`,
              [nextPaid, nextBal, nextStatus, inv.id]
            );
            remaining = toNumber(remaining - applyAmt);
          }
        }
      }

      const hasCustBal = await columnExists(client, 'customers', 'current_balance');
      if (hasCustBal) {
        const custRes = await client.query(
          `SELECT current_balance FROM customers WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
          [partyId, shopId]
        );
        if (custRes.rows.length > 0) {
          const curBal = toNumber(custRes.rows[0].current_balance);
          const reduceUdhar = Math.min(curBal, totalAmount);
          const addAdvance = paymentType === 'ADVANCE' ? totalAmount : toNumber(totalAmount - reduceUdhar);
          await client.query(
            `UPDATE customers
             SET current_balance = GREATEST(current_balance - $1, 0),
                 advance_balance = advance_balance + $2,
                 updated_at = NOW()
             WHERE id = $3`,
            [paymentType === 'ADVANCE' ? 0 : reduceUdhar, addAdvance, partyId]
          );
        }
      }

      // Update daily_shop_summaries cash/upi collection
      const hasExtSummary = await columnExists(client, 'daily_shop_summaries', 'cash_collected');
      if (hasExtSummary) {
        const cashIn = validSplits.filter((s) => s.payment_mode === 'CASH').reduce((a, b) => a + b.amount, 0);
        const upiBankIn = totalAmount - cashIn;
        await client.query(
          `INSERT INTO daily_shop_summaries (
             id, shop_id, firm_id, summary_date, cash_collected, upi_bank_collected, cash_in_hand, sync_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $5, 'PENDING')
           ON CONFLICT (shop_id, firm_id, summary_date)
           DO UPDATE SET
             cash_collected = daily_shop_summaries.cash_collected + EXCLUDED.cash_collected,
             upi_bank_collected = daily_shop_summaries.upi_bank_collected + EXCLUDED.upi_bank_collected,
             cash_in_hand = daily_shop_summaries.cash_in_hand + EXCLUDED.cash_in_hand,
             updated_at = NOW()`,
          [crypto.randomUUID(), shopId, resolvedFirmId, paymentDate, toNumber(cashIn), toNumber(upiBankIn)]
        );
      }
    } else if (isSupplierOut) {
      let remaining = totalAmount;
      const allocs = Array.isArray(payload.allocations) && payload.allocations.length > 0
        ? payload.allocations
        : referenceId
        ? [{ id: referenceId, amount: totalAmount }]
        : [];

      const primaryPaymentId = recordedPayments[0]?.id || null;
      for (const alloc of allocs) {
        if (remaining <= 0) break;
        const targetPurchaseId = alloc.purchase_id || alloc.id;
        if (!targetPurchaseId) continue;
        const purRes = await client.query(
          `SELECT id, total_amount, COALESCE(paid_amount, 0) AS paid_amount, COALESCE(balance_amount, total_amount) AS bal
           FROM purchases WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
          [targetPurchaseId, shopId]
        );
        if (purRes.rows.length > 0) {
          const pur = purRes.rows[0];
          const applyAmt = Math.min(remaining, toNumber(alloc.amount ?? pur.bal), toNumber(pur.bal));
          if (applyAmt > 0) {
            const nextPaid = toNumber(toNumber(pur.paid_amount) + applyAmt);
            const nextBal = toNumber(Math.max(0, toNumber(pur.bal) - applyAmt));
            const nextStatus = nextBal === 0 ? 'PAID' : 'PARTIAL';
            await client.query(
              `UPDATE purchases
               SET paid_amount = $1, balance_amount = $2, payment_status = $3, updated_at = NOW()
               WHERE id = $4`,
              [nextPaid, nextBal, nextStatus, pur.id]
            );
            if (primaryPaymentId) {
              await client.query(
                `INSERT INTO supplier_payment_allocations (id, shop_id, payment_id, purchase_id, allocated_amount)
                 VALUES ($1, $2, $3, $4, $5)`,
                [crypto.randomUUID(), shopId, primaryPaymentId, pur.id, applyAmt]
              );
            }
            remaining = toNumber(remaining - applyAmt);
          }
        }
      }
    }

    for (const p of recordedPayments) {
      await enqueueSync(client, { shopId, entityType: 'payments', entityId: p.id, operation: 'INSERT', payload: p });
    }
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'LEDGER',
      actionType: paymentType,
      recordId: recordedPayments[0]?.id,
      newValue: { payment_type: paymentType, party_type: partyType, party_id: partyId, total_amount: totalAmount, splits: validSplits },
      ipAddress,
      deviceId,
    });

    return { payments: recordedPayments, total_amount: totalAmount };
  });
}

async function listPayments({
  shopId,
  from = '',
  to = '',
  paymentType = '',
  partyType = '',
  accountId = '',
  paymentMode = '',
  q = '',
  cursor = null,
  limit = 25,
}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));

  return withShopRls(shopId, async (client) => {
    const hasCustCode = await columnExists(client, 'customers', 'customer_code');
    const hasSupName = await columnExists(client, 'suppliers', 'supplier_name');
    const custNameExpr = hasCustCode ? 'COALESCE(c.full_name, c.name)' : 'c.name';
    const supNameExpr = hasSupName ? 'COALESCE(s.supplier_name, s.name)' : 's.name';

    const conditions = ['p.shop_id = $1', 'COALESCE(p.is_active, TRUE) = TRUE'];
    const params = [shopId];

    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`p.payment_date >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`p.payment_date <= $${params.length}::date`);
    }
    if (paymentType && paymentType !== 'ALL') {
      params.push(paymentType.toUpperCase());
      conditions.push(`p.payment_type = $${params.length}`);
    }
    if (partyType && partyType !== 'ALL') {
      params.push(partyType.toUpperCase());
      conditions.push(`p.party_type = $${params.length}`);
    }
    if (accountId) {
      params.push(accountId);
      conditions.push(`(p.account_id = $${params.length} OR p.to_account_id = $${params.length})`);
    }
    if (paymentMode && paymentMode !== 'ALL') {
      params.push(paymentMode.toUpperCase());
      conditions.push(`p.payment_mode = $${params.length}`);
    }

    const cleanQ = String(q || '').trim();
    if (cleanQ) {
      params.push(`%${cleanQ}%`);
      const pIdx = params.length;
      conditions.push(`(
        COALESCE(p.payment_no, '') ILIKE $${pIdx}
        OR COALESCE(p.transaction_ref_no, p.reference_number, '') ILIKE $${pIdx}
        OR COALESCE(${custNameExpr}, '') ILIKE $${pIdx}
        OR COALESCE(${supNameExpr}, '') ILIKE $${pIdx}
      )`);
    }

    if (cursor) {
      try {
        const decoded = Buffer.from(String(cursor), 'base64').toString('utf8');
        const [cDate, cId] = decoded.split('|');
        if (cDate && cId) {
          params.push(cDate, cId);
          conditions.push(`(p.payment_date, p.id) < ($${params.length - 1}::date, $${params.length}::uuid)`);
        }
      } catch (_err) {
        // ignore
      }
    }

    params.push(safeLimit + 1);
    const res = await client.query(
      `SELECT p.*,
              COALESCE(a.account_name, a.name) AS account_name,
              a.account_type,
              COALESCE(ta.account_name, ta.name) AS to_account_name,
              COALESCE(${custNameExpr}, ${supNameExpr}, 'Self / Expense') AS party_name
       FROM payments p
       JOIN accounts a ON a.id = p.account_id
       LEFT JOIN accounts ta ON ta.id = p.to_account_id
       LEFT JOIN customers c ON c.id = COALESCE(p.customer_id, CASE WHEN p.party_type = 'CUSTOMER' THEN p.party_id END)
       LEFT JOIN suppliers s ON s.id = COALESCE(p.supplier_id, CASE WHEN p.party_type = 'SUPPLIER' THEN p.party_id END)
       WHERE ${conditions.join(' AND ')}
       ORDER BY p.payment_date DESC, p.created_at DESC, p.id DESC
       LIMIT $${params.length}`,
      params
    );

    const hasMore = res.rows.length > safeLimit;
    const payments = hasMore ? res.rows.slice(0, safeLimit) : res.rows;

    let nextCursor = null;
    if (hasMore && payments.length > 0) {
      const last = payments[payments.length - 1];
      nextCursor = Buffer.from(`${new Date(last.payment_date).toISOString().slice(0, 10)}|${last.id}`).toString('base64');
    }

    return { payments, next_cursor: nextCursor, has_more: hasMore };
  });
}

// ============================================================================
// Customer & Supplier Ledger Statement (with Opening Balance & Indian FY)
// ============================================================================

async function getPartyStatement({ shopId, partyType, partyId, from = null, to = null, financialYear = null }) {
  const cleanType = String(partyType || '').toUpperCase();
  if (!['CUSTOMER', 'SUPPLIER'].includes(cleanType) || !partyId) {
    const err = new Error('Valid partyType (CUSTOMER|SUPPLIER) and partyId are required');
    err.statusCode = 400;
    throw err;
  }

  const fyBounds = getFinancialYearBounds(financialYear || computeFinancialYear(new Date()));
  const startDate = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : fyBounds.from;
  const endDate = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : fyBounds.to;

  return withShopRls(shopId, async (client) => {
    const tables = await getExistingTables(client, ['sales_invoices', 'sales_returns', 'purchases', 'purchase_returns', 'payments']);

    let partyInfo = null;
    let initialOpening = 0;

    if (cleanType === 'CUSTOMER') {
      const hasCustCode = await columnExists(client, 'customers', 'customer_code');
      const res = await client.query(
        `SELECT id, ${hasCustCode ? 'COALESCE(full_name, name)' : 'name'} AS name,
                ${hasCustCode ? 'COALESCE(mobile, phone)' : 'phone'} AS mobile,
                ${hasCustCode ? 'COALESCE(opening_balance, 0)' : '0'} AS opening_balance,
                ${hasCustCode ? 'COALESCE(advance_balance, 0)' : '0'} AS advance_balance
         FROM customers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [partyId, shopId]
      );
      if (res.rows.length === 0) return null;
      partyInfo = res.rows[0];
      initialOpening = toNumber(partyInfo.opening_balance);
    } else {
      const [hasOpen, hasSupName, hasSupMobile, hasBalType] = await Promise.all([
        columnExists(client, 'suppliers', 'opening_balance'),
        columnExists(client, 'suppliers', 'supplier_name'),
        columnExists(client, 'suppliers', 'mobile'),
        columnExists(client, 'suppliers', 'balance_type'),
      ]);
      const res = await client.query(
        `SELECT id, ${hasSupName ? 'COALESCE(supplier_name, name)' : 'name'} AS name,
                ${hasSupMobile ? 'COALESCE(mobile, phone)' : 'phone'} AS mobile,
                ${hasOpen ? 'COALESCE(opening_balance, 0)' : '0'} AS opening_balance,
                ${hasBalType ? 'balance_type' : "'PAYABLE'"} AS balance_type
         FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [partyId, shopId]
      );
      if (res.rows.length === 0) return null;
      partyInfo = res.rows[0];
      initialOpening =
        partyInfo.balance_type === 'ADVANCE'
          ? -toNumber(partyInfo.opening_balance)
          : toNumber(partyInfo.opening_balance);
    }

    let openingPrior = initialOpening;
    const txRows = [];

    if (cleanType === 'CUSTOMER') {
      if (tables.sales_invoices) {
        const pre = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS tot FROM sales_invoices
           WHERE shop_id = $1 AND customer_id = $2 AND invoice_date::date < $3::date AND COALESCE(is_active, TRUE) = TRUE`,
          [shopId, partyId, startDate]
        );
        openingPrior = toNumber(openingPrior + toNumber(pre.rows[0]?.tot));

        const inRange = await client.query(
          `SELECT id, invoice_date::date AS tx_date, COALESCE(invoice_no, invoice_number) AS ref_no,
                  total_amount AS amount, 'SALE_INVOICE' AS ref_type, 'Cycle Sale Invoice' AS narration
           FROM sales_invoices
           WHERE shop_id = $1 AND customer_id = $2 AND invoice_date::date BETWEEN $3::date AND $4::date AND COALESCE(is_active, TRUE) = TRUE`,
          [shopId, partyId, startDate, endDate]
        );
        for (const r of inRange.rows) {
          txRows.push({
            id: r.id,
            entry_date: r.tx_date,
            reference_type: r.ref_type,
            voucher_no: r.ref_no,
            narration: r.narration,
            debit_amount: toNumber(r.amount),
            credit_amount: 0,
          });
        }
      }

      if (tables.payments) {
        const preP = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS tot FROM payments
           WHERE shop_id = $1 AND party_type = 'CUSTOMER' AND COALESCE(customer_id, party_id) = $2 AND payment_date < $3::date`,
          [shopId, partyId, startDate]
        );
        openingPrior = toNumber(openingPrior - toNumber(preP.rows[0]?.tot));

        const inRangeP = await client.query(
          `SELECT id, payment_date AS tx_date, COALESCE(payment_no, reference_number, payment_mode) AS ref_no,
                  amount, payment_mode, COALESCE(remarks, notes, 'Payment Received') AS narration
           FROM payments
           WHERE shop_id = $1 AND party_type = 'CUSTOMER' AND COALESCE(customer_id, party_id) = $2
             AND payment_date BETWEEN $3::date AND $4::date`,
          [shopId, partyId, startDate, endDate]
        );
        for (const r of inRangeP.rows) {
          txRows.push({
            id: r.id,
            entry_date: r.tx_date,
            reference_type: 'PAYMENT_IN',
            voucher_no: r.ref_no,
            narration: `${r.narration} (${r.payment_mode})`,
            debit_amount: 0,
            credit_amount: toNumber(r.amount),
          });
        }
      }

      if (tables.sales_returns) {
        const preR = await client.query(
          `SELECT COALESCE(SUM(refund_amount), 0) AS tot FROM sales_returns
           WHERE shop_id = $1 AND customer_id = $2 AND return_date < $3::date AND return_type = 'CREDIT_NOTE'`,
          [shopId, partyId, startDate]
        );
        openingPrior = toNumber(openingPrior - toNumber(preR.rows[0]?.tot));

        const inRangeR = await client.query(
          `SELECT id, return_date AS tx_date, return_type, refund_amount, reason
           FROM sales_returns
           WHERE shop_id = $1 AND customer_id = $2 AND return_date BETWEEN $3::date AND $4::date`,
          [shopId, partyId, startDate, endDate]
        );
        for (const r of inRangeR.rows) {
          if (r.return_type === 'CREDIT_NOTE') {
            txRows.push({
              id: r.id,
              entry_date: r.tx_date,
              reference_type: 'SALES_RETURN',
              voucher_no: 'SR-CN',
              narration: `Sales Return Credit Note: ${r.reason}`,
              debit_amount: 0,
              credit_amount: toNumber(r.refund_amount),
            });
          }
        }
      }
    } else {
      // SUPPLIER (Credit increases payable, Debit reduces payable)
      if (tables.purchases) {
        const pre = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS tot FROM purchases
           WHERE shop_id = $1 AND supplier_id = $2 AND purchase_date < $3::date`,
          [shopId, partyId, startDate]
        );
        openingPrior = toNumber(openingPrior + toNumber(pre.rows[0]?.tot));

        const inRange = await client.query(
          `SELECT id, purchase_date AS tx_date, COALESCE(internal_pur_no, invoice_number) AS ref_no,
                  total_amount AS amount
           FROM purchases
           WHERE shop_id = $1 AND supplier_id = $2 AND purchase_date BETWEEN $3::date AND $4::date`,
          [shopId, partyId, startDate, endDate]
        );
        for (const r of inRange.rows) {
          txRows.push({
            id: r.id,
            entry_date: r.tx_date,
            reference_type: 'PURCHASE_BILL',
            voucher_no: r.ref_no,
            narration: 'Purchase Invoice',
            debit_amount: 0,
            credit_amount: toNumber(r.amount),
          });
        }
      }

      if (tables.payments) {
        const preP = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS tot FROM payments
           WHERE shop_id = $1 AND party_type = 'SUPPLIER' AND COALESCE(supplier_id, party_id) = $2 AND payment_date < $3::date`,
          [shopId, partyId, startDate]
        );
        openingPrior = toNumber(openingPrior - toNumber(preP.rows[0]?.tot));

        const inRangeP = await client.query(
          `SELECT id, payment_date AS tx_date, COALESCE(payment_no, reference_number, payment_mode) AS ref_no,
                  amount, payment_mode, COALESCE(remarks, notes, 'Vendor Payment') AS narration
           FROM payments
           WHERE shop_id = $1 AND party_type = 'SUPPLIER' AND COALESCE(supplier_id, party_id) = $2
             AND payment_date BETWEEN $3::date AND $4::date`,
          [shopId, partyId, startDate, endDate]
        );
        for (const r of inRangeP.rows) {
          txRows.push({
            id: r.id,
            entry_date: r.tx_date,
            reference_type: 'PAYMENT_OUT',
            voucher_no: r.ref_no,
            narration: `${r.narration} (${r.payment_mode})`,
            debit_amount: toNumber(r.amount),
            credit_amount: 0,
          });
        }
      }

      if (tables.purchase_returns) {
        const preR = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS tot FROM purchase_returns
           WHERE shop_id = $1 AND supplier_id = $2 AND return_date < $3::date`,
          [shopId, partyId, startDate]
        );
        openingPrior = toNumber(openingPrior - toNumber(preR.rows[0]?.tot));

        const inRangeR = await client.query(
          `SELECT id, return_date AS tx_date, COALESCE(credit_note_no, 'PR-CN') AS ref_no, total_amount, reason
           FROM purchase_returns
           WHERE shop_id = $1 AND supplier_id = $2 AND return_date BETWEEN $3::date AND $4::date`,
          [shopId, partyId, startDate, endDate]
        );
        for (const r of inRangeR.rows) {
          txRows.push({
            id: r.id,
            entry_date: r.tx_date,
            reference_type: 'PURCHASE_RETURN',
            voucher_no: r.ref_no,
            narration: `Purchase Return: ${r.reason}`,
            debit_amount: toNumber(r.total_amount),
            credit_amount: 0,
          });
        }
      }
    }

    txRows.sort((a, b) => new Date(a.entry_date).getTime() - new Date(b.entry_date).getTime());

    let running = openingPrior;
    let totalDebit = 0;
    let totalCredit = 0;

    const entries = txRows.map((row) => {
      totalDebit = toNumber(totalDebit + row.debit_amount);
      totalCredit = toNumber(totalCredit + row.credit_amount);
      if (cleanType === 'CUSTOMER') {
        running = toNumber(running + row.debit_amount - row.credit_amount);
      } else {
        running = toNumber(running + row.credit_amount - row.debit_amount);
      }
      return {
        ...row,
        balance_after: Math.abs(running),
        balance_side: cleanType === 'CUSTOMER'
          ? (running >= 0 ? 'Dr' : 'Cr (Adv)')
          : (running >= 0 ? 'Cr (Payable)' : 'Dr (Adv)'),
      };
    });

    return {
      party_type: cleanType,
      party: partyInfo,
      financial_year: financialYear || computeFinancialYear(startDate),
      date_range: { from: startDate, to: endDate },
      opening_balance: Math.abs(openingPrior),
      opening_side: cleanType === 'CUSTOMER'
        ? (openingPrior >= 0 ? 'Dr' : 'Cr')
        : (openingPrior >= 0 ? 'Cr' : 'Dr'),
      total_debit: totalDebit,
      total_credit: totalCredit,
      closing_balance: Math.abs(running),
      closing_side: cleanType === 'CUSTOMER'
        ? (running >= 0 ? 'Dr' : 'Cr (Adv)')
        : (running >= 0 ? 'Cr (Payable)' : 'Dr (Adv)'),
      entries,
    };
  });
}

// ============================================================================
// Cash Book & Day Book
// ============================================================================

async function getCashBook({ shopId, accountId = null, from = null, to = null }) {
  const today = new Date().toISOString().slice(0, 10);
  const startDate = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : today;
  const endDate = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;

  return withShopRls(shopId, async (client) => {
    const accFilter = accountId
      ? 'AND id = $2'
      : "AND account_type = 'CASH'";
    const accParams = accountId ? [shopId, accountId] : [shopId];

    const accRes = await client.query(
      `SELECT id, COALESCE(account_name, name) AS account_name, account_type, opening_balance, current_balance
       FROM accounts
       WHERE shop_id = $1 AND is_active = TRUE ${accFilter}`,
      accParams
    );
    const targetIds = accRes.rows.map((a) => a.id);
    if (targetIds.length === 0) {
      return {
        date_range: { from: startDate, to: endDate },
        opening_balance: 0,
        total_inflow: 0,
        total_outflow: 0,
        closing_balance: 0,
        entries: [],
      };
    }

    const totalOpenStatic = accRes.rows.reduce((s, a) => s + toNumber(a.opening_balance), 0);

    const preRes = await client.query(
      `SELECT COALESCE(SUM(debit_amount), 0) AS pre_in,
              COALESCE(SUM(credit_amount), 0) AS pre_out
       FROM ledger_entries
       WHERE shop_id = $1 AND party_type = 'ACCOUNT' AND party_id = ANY($2::uuid[])
         AND entry_date < $3::date AND reference_type <> 'OPENING'`,
      [shopId, targetIds, startDate]
    );
    const openingBalance = toNumber(
      totalOpenStatic + toNumber(preRes.rows[0]?.pre_in) - toNumber(preRes.rows[0]?.pre_out)
    );

    const rowsRes = await client.query(
      `SELECT le.*, COALESCE(a.account_name, a.name) AS account_name
       FROM ledger_entries le
       JOIN accounts a ON a.id = le.party_id
       WHERE le.shop_id = $1 AND le.party_type = 'ACCOUNT' AND le.party_id = ANY($2::uuid[])
         AND le.entry_date BETWEEN $3::date AND $4::date
         AND le.reference_type <> 'OPENING'
       ORDER BY le.entry_date ASC, le.created_at ASC`,
      [shopId, targetIds, startDate, endDate]
    );

    let running = openingBalance;
    let totalInflow = 0;
    let totalOutflow = 0;

    const entries = rowsRes.rows.map((r) => {
      const inflow = toNumber(r.debit_amount);
      const outflow = toNumber(r.credit_amount);
      totalInflow = toNumber(totalInflow + inflow);
      totalOutflow = toNumber(totalOutflow + outflow);
      running = toNumber(running + inflow - outflow);
      return {
        ...r,
        inflow,
        outflow,
        running_balance: running,
      };
    });

    return {
      date_range: { from: startDate, to: endDate },
      accounts: accRes.rows,
      opening_balance: openingBalance,
      total_inflow: totalInflow,
      total_outflow: totalOutflow,
      closing_balance: running,
      entries,
    };
  });
}

async function getDayBook({ shopId, date = null }) {
  const targetDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10);

  return withShopRls(shopId, async (client) => {
    const tables = await getExistingTables(client, ['sales_invoices', 'purchases', 'payments', 'expenses']);
    const events = [];

    if (tables.sales_invoices) {
      const sRes = await client.query(
        `SELECT si.id, COALESCE(si.invoice_no, si.invoice_number) AS ref_no, si.invoice_type,
                si.total_amount AS amount, si.paid_amount, si.created_at, c.name AS party_name
         FROM sales_invoices si
         JOIN customers c ON c.id = si.customer_id
         WHERE si.shop_id = $1 AND si.invoice_date::date = $2::date AND COALESCE(si.is_active, TRUE) = TRUE`,
        [shopId, targetDate]
      );
      for (const r of sRes.rows) {
        events.push({
          id: r.id,
          module: 'SALE',
          voucher_no: r.ref_no,
          party: r.party_name,
          description: `${r.invoice_type || 'RETAIL'} Sale Invoice`,
          inflow: toNumber(r.paid_amount),
          outflow: 0,
          bill_amount: toNumber(r.amount),
          created_at: r.created_at,
        });
      }
    }

    if (tables.purchases) {
      const hasSupName = await columnExists(client, 'suppliers', 'supplier_name');
      const pRes = await client.query(
        `SELECT p.id, COALESCE(p.internal_pur_no, p.invoice_number) AS ref_no,
                p.total_amount AS amount, ${hasSupName ? 'COALESCE(s.supplier_name, s.name)' : 's.name'} AS party_name, p.created_at
         FROM purchases p
         JOIN suppliers s ON s.id = p.supplier_id
         WHERE p.shop_id = $1 AND p.purchase_date = $2::date`,
        [shopId, targetDate]
      );
      for (const r of pRes.rows) {
        events.push({
          id: r.id,
          module: 'PURCHASE',
          voucher_no: r.ref_no,
          party: r.party_name,
          description: 'Cycle Purchase Bill',
          inflow: 0,
          outflow: 0,
          bill_amount: toNumber(r.amount),
          created_at: r.created_at,
        });
      }
    }

    if (tables.payments) {
      const payRes = await client.query(
        `SELECT p.id, COALESCE(p.payment_no, p.payment_mode) AS ref_no, p.payment_type, p.party_type,
                p.payment_mode, p.amount, p.created_at,
                COALESCE(c.name, s.name, 'Self / Account') AS party_name,
                COALESCE(a.account_name, a.name) AS account_name
         FROM payments p
         JOIN accounts a ON a.id = p.account_id
         LEFT JOIN customers c ON c.id = COALESCE(p.customer_id, CASE WHEN p.party_type = 'CUSTOMER' THEN p.party_id END)
         LEFT JOIN suppliers s ON s.id = COALESCE(p.supplier_id, CASE WHEN p.party_type = 'SUPPLIER' THEN p.party_id END)
         WHERE p.shop_id = $1 AND p.payment_date = $2::date AND COALESCE(p.is_active, TRUE) = TRUE`,
        [shopId, targetDate]
      );
      for (const r of payRes.rows) {
        const isIn = r.payment_type === 'RECEIPT' || r.payment_type === 'ADVANCE';
        events.push({
          id: r.id,
          module: r.payment_type,
          voucher_no: r.ref_no,
          party: r.party_name,
          description: `${r.payment_type} via ${r.payment_mode} (${r.account_name})`,
          inflow: isIn ? toNumber(r.amount) : 0,
          outflow: !isIn && r.payment_type !== 'CONTRA' ? toNumber(r.amount) : 0,
          bill_amount: toNumber(r.amount),
          created_at: r.created_at,
        });
      }
    }

    if (tables.expenses) {
      const eRes = await client.query(
        `SELECT e.id, e.category, COALESCE(e.total_amount, e.amount) AS amount, e.payment_mode,
                COALESCE(e.remarks, e.description, e.category) AS descr, e.created_at
         FROM expenses e
         WHERE e.shop_id = $1 AND e.expense_date = $2::date AND COALESCE(e.is_active, TRUE) = TRUE`,
        [shopId, targetDate]
      );
      for (const r of eRes.rows) {
        events.push({
          id: r.id,
          module: 'EXPENSE',
          voucher_no: r.category,
          party: r.category,
          description: r.descr,
          inflow: 0,
          outflow: toNumber(r.amount),
          bill_amount: toNumber(r.amount),
          created_at: r.created_at,
        });
      }
    }

    events.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    return {
      date: targetDate,
      events,
      totals: {
        total_inflow: toNumber(events.reduce((s, e) => s + e.inflow, 0)),
        total_outflow: toNumber(events.reduce((s, e) => s + e.outflow, 0)),
      },
    };
  });
}

// ============================================================================
// Expense Categories & Daily / Recurring Expenses
// ============================================================================

async function listExpenseCategories({ shopId }) {
  return withShopRls(shopId, async (client) => {
    await ensureDefaultExpenseCategories(client, shopId);
    const res = await client.query(
      `SELECT * FROM expense_categories
       WHERE shop_id = $1 AND is_active = TRUE
       ORDER BY is_default DESC, category_name ASC`,
      [shopId]
    );
    return { categories: res.rows };
  });
}

async function createExpenseCategory({ shopId, userId, categoryName, ipAddress, deviceId }) {
  const clean = String(categoryName || '').trim();
  if (!clean) {
    const err = new Error('category_name is required');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const id = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO expense_categories (id, shop_id, category_name, is_default, is_active, sync_status)
       VALUES ($1, $2, $3, FALSE, TRUE, 'PENDING')
       ON CONFLICT (shop_id, category_name) DO UPDATE SET is_active = TRUE, updated_at = NOW()
       RETURNING *`,
      [id, shopId, clean]
    );
    await enqueueSync(client, { shopId, entityType: 'expense_categories', entityId: res.rows[0].id, operation: 'INSERT', payload: res.rows[0] });
    await recordAuditLog(client, {
      shopId, userId, moduleName: 'EXPENSES', actionType: 'CREATE_CATEGORY', recordId: res.rows[0].id, newValue: res.rows[0], ipAddress, deviceId,
    });
    return { category: res.rows[0] };
  });
}

async function listExpenses({ shopId, from = '', to = '', categoryId = '' }) {
  return withShopRls(shopId, async (client) => {
    const conditions = ['e.shop_id = $1', 'COALESCE(e.is_active, TRUE) = TRUE'];
    const params = [shopId];

    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`e.expense_date >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`e.expense_date <= $${params.length}::date`);
    }
    if (categoryId) {
      params.push(categoryId);
      conditions.push(`e.category_id = $${params.length}`);
    }

    const res = await client.query(
      `SELECT e.*,
              COALESCE(ec.category_name, e.category) AS category_name,
              COALESCE(a.account_name, a.name) AS account_name
       FROM expenses e
       LEFT JOIN expense_categories ec ON ec.id = e.category_id
       LEFT JOIN accounts a ON a.id = e.account_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.expense_date DESC, e.created_at DESC
       LIMIT 100`,
      params
    );
    return { expenses: res.rows };
  });
}

async function getRecurringDueExpenses({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT e.*,
              COALESCE(ec.category_name, e.category) AS category_name,
              COALESCE(a.account_name, a.name) AS account_name
       FROM expenses e
       LEFT JOIN expense_categories ec ON ec.id = e.category_id
       LEFT JOIN accounts a ON a.id = e.account_id
       WHERE e.shop_id = $1
         AND e.is_recurring = TRUE
         AND COALESCE(e.is_active, TRUE) = TRUE
         AND e.next_due_date IS NOT NULL
         AND e.next_due_date <= CURRENT_DATE + INTERVAL '14 days'
       ORDER BY e.next_due_date ASC`,
      [shopId]
    );
    return { recurring_due: res.rows };
  });
}

async function createExpense({ shopId, userId, firmId, payload, ipAddress, deviceId }) {
  const baseAmount = toNumber(payload.amount);
  if (baseAmount <= 0) {
    const err = new Error('Expense amount must be greater than zero');
    err.statusCode = 400;
    throw err;
  }

  const expenseDate = String(payload.expense_date || new Date().toISOString().slice(0, 10)).trim();
  const gstApplicable = Boolean(payload.gst_applicable);
  const gstRate = gstApplicable ? Math.max(0, toNumber(payload.gst_rate || 0)) : 0;
  const gstAmount = gstApplicable ? toNumber((baseAmount * gstRate) / 100) : 0;
  const totalAmount = toNumber(baseAmount + gstAmount);
  const paymentMode = String(payload.payment_mode || 'CASH').trim().toUpperCase();
  const isRecurring = Boolean(payload.is_recurring);
  const recurrenceRule = isRecurring && ['MONTHLY', 'QUARTERLY', 'YEARLY'].includes(String(payload.recurrence_rule || 'MONTHLY').toUpperCase())
    ? String(payload.recurrence_rule || 'MONTHLY').toUpperCase()
    : null;
  const nextDueDate = isRecurring ? (payload.next_due_date || addRecurrenceInterval(expenseDate, recurrenceRule)) : null;

  return withShopRls(shopId, async (client) => {
    const resolvedFirmId = await resolveFirmId(client, shopId, payload.firm_id || firmId);
    if (!resolvedFirmId) {
      const err = new Error('Active legal firm context is required');
      err.statusCode = 400;
      throw err;
    }

    let categoryName = String(payload.category || 'Miscellaneous').trim();
    if (payload.category_id) {
      const catRes = await client.query(
        `SELECT category_name FROM expense_categories WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [payload.category_id, shopId]
      );
      if (catRes.rows.length > 0) categoryName = catRes.rows[0].category_name;
    }

    let accountId = payload.account_id || null;
    let nextAccBal = 0;
    if (!accountId) {
      const defAcc = await client.query(
        `SELECT id, current_balance FROM accounts WHERE shop_id = $1 AND is_active = TRUE ORDER BY is_default DESC, (account_type = 'CASH') DESC LIMIT 1`,
        [shopId]
      );
      accountId = defAcc.rows[0]?.id || null;
    }

    if (accountId) {
      const accRes = await client.query(
        `SELECT current_balance FROM accounts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [accountId, shopId]
      );
      if (accRes.rows.length > 0) {
        nextAccBal = toNumber(toNumber(accRes.rows[0].current_balance) - totalAmount);
        await client.query(`UPDATE accounts SET current_balance = $1, updated_at = NOW() WHERE id = $2`, [nextAccBal, accountId]);
      }
    }

    const expId = crypto.randomUUID();
    const expRes = await client.query(
      `INSERT INTO expenses (
         id, shop_id, firm_id, account_id, category_id, category,
         expense_date, amount, gst_applicable, gst_rate, gst_amount, total_amount,
         payment_mode, vendor_gstin, invoice_ref, is_recurring, recurrence_rule, next_due_date,
         description, remarks, created_by, is_active, sync_status
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12,
         $13, $14, $15, $16, $17, $18,
         $19, $19, $20, TRUE, 'PENDING'
       )
       RETURNING *`,
      [
        expId,
        shopId,
        resolvedFirmId,
        accountId,
        payload.category_id || null,
        categoryName,
        expenseDate,
        baseAmount,
        gstApplicable,
        gstRate,
        gstAmount,
        totalAmount,
        paymentMode,
        payload.vendor_gstin ? String(payload.vendor_gstin).trim().toUpperCase() : null,
        payload.invoice_ref ? String(payload.invoice_ref).trim() : null,
        isRecurring,
        recurrenceRule,
        nextDueDate,
        payload.remarks ? String(payload.remarks).trim() : categoryName,
        userId,
      ]
    );
    const created = expRes.rows[0];

    if (accountId) {
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, entry_date, financial_year,
           party_type, party_id, reference_type, reference_id,
           debit_amount, credit_amount, balance_after, narration, description, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'ACCOUNT', $4, 'EXPENSE', $7, 0, $8, $9, $10, $10, 'PENDING')`,
        [
          crypto.randomUUID(),
          shopId,
          resolvedFirmId,
          accountId,
          expenseDate,
          computeFinancialYear(expenseDate),
          expId,
          totalAmount,
          nextAccBal,
          `Expense: ${categoryName}${payload.remarks ? ` - ${payload.remarks}` : ''}`,
        ]
      );
    }

    // Update daily_shop_summaries
    const hasExtSummary = await columnExists(client, 'daily_shop_summaries', 'total_gst');
    if (hasExtSummary) {
      await client.query(
        `INSERT INTO daily_shop_summaries (
           id, shop_id, firm_id, summary_date, total_expenses, total_gst, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
         ON CONFLICT (shop_id, firm_id, summary_date)
         DO UPDATE SET
           total_expenses = daily_shop_summaries.total_expenses + EXCLUDED.total_expenses,
           total_gst = daily_shop_summaries.total_gst + EXCLUDED.total_gst,
           updated_at = NOW(),
           sync_status = 'PENDING'`,
        [crypto.randomUUID(), shopId, resolvedFirmId, expenseDate, totalAmount, gstAmount]
      );
    }

    // If created from a recurring reminder ("Record Now"), advance the source expense's next_due_date
    if (payload.source_recurring_id) {
      const srcRes = await client.query(
        `SELECT recurrence_rule, next_due_date FROM expenses WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [payload.source_recurring_id, shopId]
      );
      if (srcRes.rows.length > 0) {
        const nextDue = addRecurrenceInterval(
          srcRes.rows[0].next_due_date || expenseDate,
          srcRes.rows[0].recurrence_rule || 'MONTHLY'
        );
        await client.query(
          `UPDATE expenses SET next_due_date = $1, updated_at = NOW() WHERE id = $2`,
          [nextDue, payload.source_recurring_id]
        );
      }
    }

    await enqueueSync(client, { shopId, entityType: 'expenses', entityId: expId, operation: 'INSERT', payload: created });
    await recordAuditLog(client, {
      shopId, userId, moduleName: 'EXPENSES', actionType: 'CREATE_EXPENSE', recordId: expId, newValue: created, ipAddress, deviceId,
    });

    return { expense: created };
  });
}

async function deleteExpense({ shopId, userId, expenseId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const prevRes = await client.query(
      `SELECT * FROM expenses WHERE id = $1 AND shop_id = $2 AND COALESCE(is_active, TRUE) = TRUE FOR UPDATE`,
      [expenseId, shopId]
    );
    if (prevRes.rows.length === 0) return false;
    const prev = prevRes.rows[0];

    const totalAmt = toNumber(prev.total_amount || prev.amount);
    if (prev.account_id) {
      await client.query(
        `UPDATE accounts SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2`,
        [totalAmt, prev.account_id]
      );
    }

    await client.query(
      `UPDATE expenses SET is_active = FALSE, updated_at = NOW(), sync_status = 'PENDING' WHERE id = $1 AND shop_id = $2`,
      [expenseId, shopId]
    );

    await enqueueSync(client, { shopId, entityType: 'expenses', entityId: expenseId, operation: 'UPDATE', payload: { ...prev, is_active: false } });
    await recordAuditLog(client, {
      shopId, userId, moduleName: 'EXPENSES', actionType: 'DELETE_EXPENSE', recordId: expenseId, oldValue: prev, ipAddress, deviceId,
    });

    return true;
  });
}

async function getCustomerUdharSummary({ shopId, customerId }) {
  return withShopRls(shopId, async (client) => {
    const custRes = await client.query(
      `SELECT id,
              COALESCE(full_name, name) AS name,
              COALESCE(mobile, phone) AS mobile,
              COALESCE(current_balance, 0) AS current_balance
       FROM customers
       WHERE id = $1 AND shop_id = $2
       LIMIT 1`,
      [customerId, shopId]
    );
    if (custRes.rows.length === 0) return null;
    const cust = custRes.rows[0];

    const invRes = await client.query(
      `SELECT id,
              COALESCE(invoice_no, invoice_number) AS invoice_number,
              invoice_date,
              COALESCE(grand_total, total_amount, 0) AS grand_total,
              COALESCE(paid_amount, 0) AS paid_amount,
              COALESCE(balance_amount, COALESCE(grand_total, total_amount, 0) - COALESCE(paid_amount, 0)) AS pending_amount
       FROM sales_invoices
       WHERE shop_id = $1
         AND customer_id = $2
         AND status NOT IN ('CANCELLED', 'RETURNED')
         AND COALESCE(balance_amount, COALESCE(grand_total, total_amount, 0) - COALESCE(paid_amount, 0)) > 0.01
       ORDER BY invoice_date ASC, created_at ASC`,
      [shopId, customerId]
    );

    const recRes = await client.query(
      `SELECT id, payment_no, payment_date, amount, payment_mode, COALESCE(notes, remarks, '') AS notes
       FROM payments
       WHERE shop_id = $1
         AND customer_id = $2
         AND party_type = 'CUSTOMER'
         AND payment_type IN ('RECEIPT', 'UDHAR_RECOVERY')
       ORDER BY payment_date DESC, created_at DESC
       LIMIT 15`,
      [shopId, customerId]
    );

    return {
      customer: {
        id: cust.id,
        name: cust.name,
        mobile: cust.mobile,
      },
      total_pending_udhar: toNumber(cust.current_balance),
      pending_invoices: invRes.rows.map((r) => ({
        ...r,
        grand_total: toNumber(r.grand_total),
        paid_amount: toNumber(r.paid_amount),
        pending_amount: toNumber(r.pending_amount),
      })),
      recent_recoveries: recRes.rows.map((r) => ({
        ...r,
        amount: toNumber(r.amount),
      })),
    };
  });
}

async function recordUdharRecovery({ shopId, userId, firmId, payload = {}, ipAddress, deviceId }) {
  const customerId = payload.customer_id || payload.party_id;
  if (!customerId) {
    const err = new Error('customer_id is required');
    err.statusCode = 400;
    throw err;
  }
  const amount = toNumber(payload.amount);
  if (amount <= 0) {
    const err = new Error('Recovery amount must be greater than zero');
    err.statusCode = 400;
    throw err;
  }

  let paymentMode = String(payload.payment_mode || 'CASH').trim().toUpperCase();
  if (paymentMode === 'BANK') paymentMode = 'BANK_TRANSFER';
  if (!['CASH', 'UPI', 'BANK_TRANSFER', 'CARD'].includes(paymentMode)) {
    const err = new Error('Invalid payment_mode');
    err.statusCode = 400;
    throw err;
  }

  // Validate customer existence, pending Udhar ceiling, and pick default account if needed
  const preCheck = await withShopRls(shopId, async (client) => {
    const custRes = await client.query(
      `SELECT id, COALESCE(full_name, name) AS name, COALESCE(current_balance, 0) AS current_balance
       FROM customers
       WHERE id = $1 AND shop_id = $2
       LIMIT 1`,
      [customerId, shopId]
    );
    if (custRes.rows.length === 0) return { notFound: true };
    const cust = custRes.rows[0];
    const totalPending = toNumber(cust.current_balance);
    if (amount > totalPending + 0.01) {
      const err = new Error(
        `Recovery amount (₹${amount.toFixed(2)}) cannot exceed total pending Udhar (₹${totalPending.toFixed(2)})`
      );
      err.statusCode = 400;
      throw err;
    }

    let accountId = payload.account_id || null;
    if (!accountId) {
      const targetType = paymentMode === 'CASH' ? 'CASH' : paymentMode === 'UPI' ? 'UPI' : 'BANK';
      const accRes = await client.query(
        `SELECT id FROM accounts
         WHERE shop_id = $1 AND is_active = TRUE
         ORDER BY (account_type = $2) DESC, is_default DESC, created_at ASC
         LIMIT 1`,
        [shopId, targetType]
      );
      accountId = accRes.rows[0]?.id || null;
    }
    return { notFound: false, totalPending, accountId };
  });

  if (preCheck.notFound) return null;

  const paymentDate = String(payload.payment_date || new Date().toISOString().slice(0, 10)).trim();
  const payResult = await recordPayment({
    shopId,
    userId,
    firmId,
    payload: {
      payment_type: 'RECEIPT',
      party_type: 'CUSTOMER',
      party_id: customerId,
      payment_date: paymentDate,
      remarks: payload.notes || payload.remarks || `Udhar recovery (${paymentMode})`,
      splits: [
        {
          account_id: preCheck.accountId,
          payment_mode: paymentMode,
          amount,
          transaction_ref_no: payload.reference_number || null,
        },
      ],
    },
    ipAddress,
    deviceId,
  });

  const updatedSummary = await getCustomerUdharSummary({ shopId, customerId });
  return {
    recovery: payResult.payments?.[0] || null,
    recovered_amount: amount,
    remaining_udhar: updatedSummary?.total_pending_udhar ?? Math.max(0, toNumber(preCheck.totalPending - amount)),
    summary: updatedSummary,
  };
}

module.exports = {
  computeFinancialYear,
  getFinancialYearBounds,
  getLedgerSummary,
  listAccounts,
  createAccount,
  updateAccount,
  listPendingBills,
  recordPayment,
  listPayments,
  getPartyStatement,
  getCashBook,
  getDayBook,
  listExpenseCategories,
  createExpenseCategory,
  listExpenses,
  getRecurringDueExpenses,
  createExpense,
  deleteExpense,
  getCustomerUdharSummary,
  recordUdharRecovery,
};
