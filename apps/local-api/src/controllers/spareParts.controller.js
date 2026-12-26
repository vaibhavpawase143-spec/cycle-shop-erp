const sparePartsService = require('../services/spareParts.service');
const sparePartsSalesService = require('../services/sparePartsSales.service');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function handleErr(res, err, fallback) {
  if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (err?.code === '23505') return res.status(409).json({ error: 'Duplicate SKU or movement key' });
  return res.status(500).json({ error: fallback });
}

async function listSpareParts(req, res) {
  try {
    const items = await sparePartsService.listSpareParts({
      shopId: req.user.shop_id,
      firmId: req.query.firm_id || req.user.firm_id || null,
      role: req.user.role,
      search: req.query.search,
    });
    return res.json({ items });
  } catch (err) {
    return handleErr(res, err, 'Failed to load spare parts');
  }
}

async function createSparePart(req, res) {
  try {
    const item = await sparePartsService.createSparePart({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      role: req.user.role,
      payload: req.body,
    });
    return res.status(201).json({ item });
  } catch (err) {
    return handleErr(res, err, 'Failed to create spare part');
  }
}

async function updateSparePart(req, res) {
  const { id } = req.params;
  if (!UUID_REGEX.test(String(id || ''))) {
    return res.status(400).json({ error: 'Invalid spare part id' });
  }
  try {
    const item = await sparePartsService.updateSparePart({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      role: req.user.role,
      sparePartId: id,
      payload: req.body,
    });
    return res.json({ item });
  } catch (err) {
    return handleErr(res, err, 'Failed to update spare part');
  }
}

async function splitPair(req, res) {
  const { id } = req.params;
  if (!UUID_REGEX.test(String(id || ''))) {
    return res.status(400).json({ error: 'Invalid spare part id' });
  }
  try {
    const out = await sparePartsService.splitPairOrIssue({
      shopId: req.user.shop_id,
      role: req.user.role,
      sparePartId: id,
      payload: req.body,
    });
    return res.json(out);
  } catch (err) {
    return handleErr(res, err, 'Failed to split/issue spare part');
  }
}

async function createSale(req, res) {
  try {
    const out = await sparePartsSalesService.createSparePartsSale({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      firmId: req.user.firm_id,
      role: req.user.role,
      payload: req.body,
    });
    return res.status(out.idempotent_replay ? 200 : 201).json(out);
  } catch (err) {
    return handleErr(res, err, 'Failed to create spare parts sale');
  }
}

module.exports = {
  listSpareParts,
  createSparePart,
  updateSparePart,
  splitPair,
  createSale,
};
