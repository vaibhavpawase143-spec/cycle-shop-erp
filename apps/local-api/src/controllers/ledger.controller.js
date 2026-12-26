const ledgerService = require('../services/ledger.service');
const { UUID_REGEX } = require('../utils/schemaHelpers');

function getRequestMeta(req) {
  return {
    ipAddress: req.ip || req.socket?.remoteAddress || '127.0.0.1',
    deviceId: String(req.headers['x-device-id'] || req.headers['user-agent'] || 'desktop-app').slice(0, 150),
  };
}

function handleError(res, err, fallbackMessage) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  if (err.code === '23505') {
    return res.status(409).json({ error: 'Duplicate account or payment reference', detail: err.detail });
  }
  console.error(`${fallbackMessage}:`, err);
  return res.status(500).json({ error: fallbackMessage });
}

async function getSummary(req, res) {
  try {
    const data = await ledgerService.getLedgerSummary({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load ledger summary');
  }
}

async function listAccounts(req, res) {
  try {
    const data = await ledgerService.listAccounts({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load accounts');
  }
}

async function createAccount(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await ledgerService.createAccount({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to create account');
  }
}

async function updateAccount(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid account id' });
    const meta = getRequestMeta(req);
    const data = await ledgerService.updateAccount({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      accountId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) return res.status(404).json({ error: 'Account not found' });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update account');
  }
}

async function listPendingBills(req, res) {
  try {
    const partyType = String(req.query.partyType || '').toUpperCase();
    const partyId = req.query.partyId;
    if (!['CUSTOMER', 'SUPPLIER'].includes(partyType) || !partyId || !UUID_REGEX.test(partyId)) {
      return res.json({ bills: [] });
    }
    const data = await ledgerService.listPendingBills({
      shopId: req.user.shop_id,
      partyType,
      partyId,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load pending bills');
  }
}

async function recordPayment(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await ledgerService.recordPayment({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to record payment');
  }
}

async function listPayments(req, res) {
  try {
    const data = await ledgerService.listPayments({
      shopId: req.user.shop_id,
      from: req.query.from || '',
      to: req.query.to || '',
      paymentType: req.query.paymentType || '',
      partyType: req.query.partyType || '',
      accountId: req.query.accountId && UUID_REGEX.test(req.query.accountId) ? req.query.accountId : '',
      paymentMode: req.query.paymentMode || '',
      q: req.query.q || '',
      cursor: req.query.cursor || null,
      limit: req.query.limit || 25,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load payments register');
  }
}

async function getPartyStatement(req, res) {
  try {
    const partyId = req.query.partyId || req.query.party_id;
    if (!partyId || !UUID_REGEX.test(partyId)) {
      return res.status(400).json({ error: 'Valid partyId is required' });
    }
    const data = await ledgerService.getPartyStatement({
      shopId: req.user.shop_id,
      partyType: req.query.partyType || req.query.party_type || 'CUSTOMER',
      partyId,
      from: req.query.from || null,
      to: req.query.to || null,
      financialYear: req.query.fy || null,
    });
    if (!data) return res.status(404).json({ error: 'Party not found' });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load party ledger statement');
  }
}

async function getCashBook(req, res) {
  try {
    const data = await ledgerService.getCashBook({
      shopId: req.user.shop_id,
      accountId: req.query.accountId && UUID_REGEX.test(req.query.accountId) ? req.query.accountId : null,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load cash book');
  }
}

async function getDayBook(req, res) {
  try {
    const data = await ledgerService.getDayBook({
      shopId: req.user.shop_id,
      date: req.query.date || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load day book');
  }
}

async function listExpenseCategories(req, res) {
  try {
    const data = await ledgerService.listExpenseCategories({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load expense categories');
  }
}

async function createExpenseCategory(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await ledgerService.createExpenseCategory({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      categoryName: req.body?.category_name,
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to create expense category');
  }
}

async function listExpenses(req, res) {
  try {
    const data = await ledgerService.listExpenses({
      shopId: req.user.shop_id,
      from: req.query.from || '',
      to: req.query.to || '',
      categoryId: req.query.categoryId && UUID_REGEX.test(req.query.categoryId) ? req.query.categoryId : '',
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load expenses');
  }
}

async function getRecurringDueExpenses(req, res) {
  try {
    const data = await ledgerService.getRecurringDueExpenses({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load recurring due expenses');
  }
}

async function createExpense(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await ledgerService.createExpense({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to record expense');
  }
}

async function deleteExpense(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid expense id' });
    const meta = getRequestMeta(req);
    const ok = await ledgerService.deleteExpense({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      expenseId: id,
      ...meta,
    });
    if (!ok) return res.status(404).json({ error: 'Expense not found' });
    return res.json({ success: true });
  } catch (err) {
    return handleError(res, err, 'Failed to delete expense');
  }
}

async function getCustomerUdharSummary(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid customer id' });
    const data = await ledgerService.getCustomerUdharSummary({
      shopId: req.user.shop_id,
      customerId: id,
    });
    if (!data) return res.status(404).json({ error: 'Customer not found' });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load customer Udhar summary');
  }
}

async function recordUdharRecovery(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await ledgerService.recordUdharRecovery({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
      ...meta,
    });
    if (!data) return res.status(404).json({ error: 'Customer not found' });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to record Udhar recovery');
  }
}

module.exports = {
  getSummary,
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
