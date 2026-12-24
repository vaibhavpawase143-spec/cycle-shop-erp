const stocktakeService = require('../services/sparePartsStocktake.service');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function handleErr(res, err, fallback) {
  if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (err?.code === '23505') return res.status(409).json({ error: 'Duplicate stocktake movement' });
  return res.status(500).json({ error: fallback });
}

async function createStocktake(req, res) {
  try {
    const stocktake = await stocktakeService.createStocktake({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
    });
    return res.status(201).json({ stocktake });
  } catch (err) {
    return handleErr(res, err, 'Failed to create stocktake');
  }
}

async function submitStocktake(req, res) {
  const { id } = req.params;
  if (!UUID_REGEX.test(String(id || ''))) return res.status(400).json({ error: 'Invalid stocktake id' });
  try {
    const out = await stocktakeService.submitStocktakeCounts({
      shopId: req.user.shop_id,
      stocktakeId: id,
      items: req.body?.items,
    });
    return res.json(out);
  } catch (err) {
    return handleErr(res, err, 'Failed to submit stocktake counts');
  }
}

async function approveStocktake(req, res) {
  const { id } = req.params;
  if (!UUID_REGEX.test(String(id || ''))) return res.status(400).json({ error: 'Invalid stocktake id' });
  try {
    const out = await stocktakeService.approveStocktake({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      role: req.user.role,
      stocktakeId: id,
      idempotencyKey: req.body?.idempotency_key || req.headers['x-idempotency-key'],
    });
    return res.json(out);
  } catch (err) {
    return handleErr(res, err, 'Failed to approve stocktake');
  }
}

async function rejectStocktake(req, res) {
  const { id } = req.params;
  if (!UUID_REGEX.test(String(id || ''))) return res.status(400).json({ error: 'Invalid stocktake id' });
  try {
    const out = await stocktakeService.rejectStocktake({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      stocktakeId: id,
    });
    return res.json(out);
  } catch (err) {
    return handleErr(res, err, 'Failed to reject stocktake');
  }
}

async function listStocktakes(req, res) {
  try {
    const stocktakes = await stocktakeService.listStocktakes({
      shopId: req.user.shop_id,
      status: req.query.status,
      limit: req.query.limit,
    });
    return res.json({ stocktakes });
  } catch (err) {
    return handleErr(res, err, 'Failed to load stocktakes');
  }
}

module.exports = {
  createStocktake,
  submitStocktake,
  approveStocktake,
  rejectStocktake,
  listStocktakes,
};
