const grnService = require('../services/sparePartsGrn.service');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function handleErr(res, err, fallback) {
  if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (err?.code === '23505') return res.status(409).json({ error: 'Duplicate GRN number or idempotency key' });
  return res.status(500).json({ error: fallback });
}

async function createGrn(req, res) {
  try {
    const out = await grnService.createGrn({
      shopId: req.user.shop_id,
      firmId: req.user.firm_id || null,
      userId: req.user.user_id,
      role: req.user.role,
      payload: req.body,
    });
    return res.status(out.idempotent_replay ? 200 : 201).json(out);
  } catch (err) {
    return handleErr(res, err, 'Failed to create spare parts GRN');
  }
}

async function listGrns(req, res) {
  try {
    const grns = await grnService.listGrns({
      shopId: req.user.shop_id,
      firmId: req.query.firm_id || req.user.firm_id || null,
      role: req.user.role,
    });
    return res.json({ grns });
  } catch (err) {
    return handleErr(res, err, 'Failed to load spare parts GRNs');
  }
}

async function getGrnById(req, res) {
  const { id } = req.params;
  if (!UUID_REGEX.test(String(id || ''))) {
    return res.status(400).json({ error: 'Invalid GRN id' });
  }
  try {
    const data = await grnService.getGrnById({
      shopId: req.user.shop_id,
      grnId: id,
      role: req.user.role,
    });
    if (!data) return res.status(404).json({ error: 'GRN not found' });
    return res.json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to load spare parts GRN');
  }
}

module.exports = {
  createGrn,
  listGrns,
  getGrnById,
};
