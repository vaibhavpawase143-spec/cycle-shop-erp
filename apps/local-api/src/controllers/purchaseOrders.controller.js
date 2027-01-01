const service = require('../services/purchaseOrders.service');
const { UUID_REGEX } = require('../utils/schemaHelpers');

function handleErr(res, err, fallback) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  }
  console.error(fallback, err);
  return res.status(500).json({ error: fallback });
}

async function listOrders(req, res) {
  try {
    const orders = await service.listPurchaseOrders({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      status: req.query.status || null,
    });
    return res.json({ purchase_orders: orders });
  } catch (err) {
    return handleErr(res, err, 'Failed to list purchase orders');
  }
}

async function createOrder(req, res) {
  try {
    const po = await service.createPurchaseOrder({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      userId: req.user.user_id,
      payload: req.body || {},
    });
    return res.status(201).json({ purchase_order: po });
  } catch (err) {
    return handleErr(res, err, 'Failed to create purchase order');
  }
}

async function updateOrder(req, res) {
  try {
    const poId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(poId)) {
      return res.status(400).json({ error: 'Invalid purchase order id' });
    }
    const po = await service.updatePurchaseOrder({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      poId,
      payload: req.body || {},
    });
    return res.json({ purchase_order: po });
  } catch (err) {
    return handleErr(res, err, 'Failed to update purchase order');
  }
}

async function dispatchOrder(req, res) {
  try {
    const poId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(poId)) {
      return res.status(400).json({ error: 'Invalid purchase order id' });
    }
    const result = await service.dispatchPurchaseOrder({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      poId,
      channel: req.body?.channel,
      toOverride: req.body?.to || null,
      note: req.body?.note || null,
    });
    return res.json(result);
  } catch (err) {
    return handleErr(res, err, 'Failed to dispatch purchase order');
  }
}

async function receiveOrder(req, res) {
  try {
    const poId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(poId)) {
      return res.status(400).json({ error: 'Invalid purchase order id' });
    }
    const result = await service.receivePurchaseOrder({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      userId: req.user.user_id,
      role: req.user.role,
      poId,
      payload: req.body || {},
    });
    return res.status(result.idempotent_replay ? 200 : 201).json(result);
  } catch (err) {
    return handleErr(res, err, 'Failed to receive purchase order into GRN');
  }
}

async function cancelOrder(req, res) {
  try {
    const poId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(poId)) {
      return res.status(400).json({ error: 'Invalid purchase order id' });
    }
    const result = await service.cancelPurchaseOrder({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      poId,
      reason: req.body?.reason || '',
    });
    return res.json(result);
  } catch (err) {
    return handleErr(res, err, 'Failed to cancel purchase order');
  }
}

async function deleteOrder(req, res) {
  try {
    const poId = String(req.params.id || '').trim();
    if (!UUID_REGEX.test(poId)) {
      return res.status(400).json({ error: 'Invalid purchase order id' });
    }
    const result = await service.deleteDraftPurchaseOrder({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      poId,
    });
    return res.json(result);
  } catch (err) {
    return handleErr(res, err, 'Failed to delete draft purchase order');
  }
}

module.exports = {
  listOrders,
  createOrder,
  updateOrder,
  cancelOrder,
  deleteOrder,
  dispatchOrder,
  receiveOrder,
};
