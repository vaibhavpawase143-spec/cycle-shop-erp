const returnsService = require('../services/sparePartsReturns.service');

function handleErr(res, err, fallback) {
  if (err?.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (err?.code === '23505') return res.status(409).json({ error: 'Duplicate return idempotency key' });
  return res.status(500).json({ error: fallback });
}

async function createReturn(req, res) {
  try {
    const out = await returnsService.createSparePartReturn({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      role: req.user.role,
      payload: req.body,
    });
    return res.status(out.idempotent_replay ? 200 : 201).json(out);
  } catch (err) {
    return handleErr(res, err, 'Failed to process spare part return');
  }
}

async function listReturns(req, res) {
  try {
    const returns = await returnsService.listSparePartReturns({ shopId: req.user.shop_id });
    return res.json({ returns });
  } catch (err) {
    return handleErr(res, err, 'Failed to load spare part returns');
  }
}

module.exports = {
  createReturn,
  listReturns,
};
