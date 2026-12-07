const purchasesService = require('../services/purchases.service');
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
    return res.status(409).json({
      error: 'Duplicate invoice number or duplicate cycle frame number detected',
      detail: err.detail || err.message,
    });
  }
  console.error(`${fallbackMessage}:`, err);
  return res.status(500).json({ error: fallbackMessage });
}

async function getNextNumber(req, res) {
  try {
    const data = await purchasesService.getNextPurchaseNumber({
      shopId: req.user.shop_id,
      date: req.query.date || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to generate next purchase number');
  }
}

async function listPurchases(req, res) {
  try {
    const data = await purchasesService.listPurchases({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      q: req.query.q || '',
      supplierId: req.query.supplierId && UUID_REGEX.test(req.query.supplierId) ? req.query.supplierId : '',
      from: req.query.from || '',
      to: req.query.to || '',
      status: req.query.status || '',
      podStatus: req.query.podStatus || '',
      shortOnly: req.query.shortOnly === 'true',
      cursor: req.query.cursor || null,
      limit: req.query.limit || 25,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load purchases register');
  }
}

async function getPurchaseById(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid purchase id' });
    }
    const data = await purchasesService.getPurchaseById({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      purchaseId: id,
    });
    if (!data) {
      return res.status(404).json({ error: 'Purchase bill not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load purchase details');
  }
}

async function createPurchase(req, res) {
  try {
    const meta = getRequestMeta(req);
    const purchase = await purchasesService.createPurchase({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id || null,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json({ purchase });
  } catch (err) {
    return handleError(res, err, 'Failed to save purchase bill');
  }
}

async function updatePurchase(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid purchase id' });
    }
    const meta = getRequestMeta(req);
    const purchase = await purchasesService.updatePurchase({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      purchaseId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!purchase) {
      return res.status(404).json({ error: 'Purchase bill not found' });
    }
    return res.json({ purchase });
  } catch (err) {
    return handleError(res, err, 'Failed to update purchase bill');
  }
}

async function updatePodStatus(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid purchase id' });
    }
    const meta = getRequestMeta(req);
    const transport = await purchasesService.updatePodStatus({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      purchaseId: id,
      podStatus: req.body?.pod_status,
      podDate: req.body?.pod_date || null,
      ...meta,
    });
    if (!transport) {
      return res.status(404).json({ error: 'Purchase bill not found' });
    }
    return res.json({ transport });
  } catch (err) {
    return handleError(res, err, 'Failed to update POD status');
  }
}

async function createPurchaseReturn(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid purchase id' });
    }
    const meta = getRequestMeta(req);
    const result = await purchasesService.createPurchaseReturn({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      purchaseId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!result) {
      return res.status(404).json({ error: 'Purchase bill not found' });
    }
    return res.status(201).json(result);
  } catch (err) {
    return handleError(res, err, 'Failed to record purchase return');
  }
}

async function listPurchaseReturns(req, res) {
  try {
    const data = await purchasesService.listPurchaseReturns({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      supplierId: req.query.supplierId && UUID_REGEX.test(req.query.supplierId) ? req.query.supplierId : '',
      from: req.query.from || '',
      to: req.query.to || '',
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load purchase returns');
  }
}

module.exports = {
  getNextNumber,
  listPurchases,
  getPurchaseById,
  createPurchase,
  updatePurchase,
  updatePodStatus,
  createPurchaseReturn,
  listPurchaseReturns,
};
