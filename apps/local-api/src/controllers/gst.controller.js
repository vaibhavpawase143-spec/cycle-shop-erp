const gstService = require('../services/gst.service');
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
  console.error(`${fallbackMessage}:`, err);
  return res.status(500).json({ error: fallbackMessage });
}

async function getSummary(req, res) {
  try {
    const data = await gstService.getGstSummary({
      shopId: req.user.shop_id,
      fy: req.query.fy || null,
      period: req.query.period || null,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load GST summary');
  }
}

async function getGstr1(req, res) {
  try {
    const data = await gstService.getGstr1({
      shopId: req.user.shop_id,
      fy: req.query.fy || null,
      period: req.query.period || null,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to generate GSTR-1 report');
  }
}

async function exportGstr1Json(req, res) {
  try {
    const meta = getRequestMeta(req);
    const json = await gstService.exportGstr1Json({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      fy: req.query.fy || null,
      period: req.query.period || null,
      from: req.query.from || null,
      to: req.query.to || null,
      ...meta,
    });
    res.setHeader('Content-Disposition', `attachment; filename="GSTR1_${json.fp}.json"`);
    return res.json(json);
  } catch (err) {
    return handleError(res, err, 'Failed to export GSTR-1 JSON');
  }
}

async function getGstr3b(req, res) {
  try {
    const data = await gstService.getGstr3b({
      shopId: req.user.shop_id,
      fy: req.query.fy || null,
      period: req.query.period || null,
      month: req.query.month || null,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to compute GSTR-3B summary');
  }
}

async function importGstr2b(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await gstService.importGstr2b({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to import & reconcile GSTR-2B');
  }
}

async function listGstr2b(req, res) {
  try {
    const data = await gstService.listGstr2b({
      shopId: req.user.shop_id,
      fy: req.query.fy || null,
      period: req.query.period || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load GSTR-2B reconciliations');
  }
}

async function updateGstr2bEntry(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid reconciliation id' });
    const meta = getRequestMeta(req);
    const data = await gstService.updateGstr2bEntry({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      entryId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) return res.status(404).json({ error: 'Reconciliation entry not found' });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update GSTR-2B ITC status');
  }
}

async function createPurchaseFrom2b(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid reconciliation id' });
    const meta = getRequestMeta(req);
    const data = await gstService.createPurchaseFrom2b({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      entryId: id,
      ...meta,
    });
    if (!data) return res.status(404).json({ error: 'Reconciliation entry not found' });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to create purchase bill from GSTR-2B');
  }
}

async function getExpenseItc(req, res) {
  try {
    const data = await gstService.getExpenseItcRegister({
      shopId: req.user.shop_id,
      fy: req.query.fy || null,
      period: req.query.period || null,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load expense ITC register');
  }
}

async function listRates(req, res) {
  try {
    const data = await gstService.listGstRates({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load GST rates');
  }
}

async function saveRate(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await gstService.saveGstRate({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to save GST rate');
  }
}

async function updateRate(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid rate id' });
    const meta = getRequestMeta(req);
    const data = await gstService.saveGstRate({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      payload: { ...(req.body || {}), id },
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update GST rate');
  }
}

async function deleteRate(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) return res.status(400).json({ error: 'Invalid rate id' });
    const meta = getRequestMeta(req);
    const ok = await gstService.deleteGstRate({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      rateId: id,
      ...meta,
    });
    if (!ok) return res.status(404).json({ error: 'GST rate not found' });
    return res.json({ success: true });
  } catch (err) {
    return handleError(res, err, 'Failed to delete GST rate');
  }
}

async function getTrialBalance(req, res) {
  try {
    const data = await gstService.getTrialBalance({
      shopId: req.user.shop_id,
      fy: req.query.fy || null,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to generate trial balance');
  }
}

async function getProfitAndLoss(req, res) {
  try {
    const data = await gstService.getProfitAndLoss({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      fy: req.query.fy || null,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to generate Profit & Loss statement');
  }
}

async function getAuditTrail(req, res) {
  try {
    const data = await gstService.getFinancialAuditTrail({
      shopId: req.user.shop_id,
      limit: req.query.limit || 50,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load financial audit trail');
  }
}

async function previewEInvoiceJson(req, res) {
  try {
    const { invoiceId } = req.params;
    if (!UUID_REGEX.test(invoiceId)) return res.status(400).json({ error: 'Invalid invoiceId' });
    const data = await gstService.previewEInvoiceJson({
      shopId: req.user.shop_id,
      invoiceId,
    });
    if (!data) return res.status(404).json({ error: 'Sales invoice not found' });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to generate E-Invoice JSON preview');
  }
}

module.exports = {
  getSummary,
  getGstr1,
  exportGstr1Json,
  getGstr3b,
  importGstr2b,
  listGstr2b,
  updateGstr2bEntry,
  createPurchaseFrom2b,
  getExpenseItc,
  listRates,
  saveRate,
  updateRate,
  deleteRate,
  getTrialBalance,
  getProfitAndLoss,
  getAuditTrail,
  previewEInvoiceJson,
};
