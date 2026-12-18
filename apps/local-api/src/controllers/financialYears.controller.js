const service = require('../services/financialYears.service');

function handleErr(res, err, fallback) {
  return res.status(err.statusCode || 500).json({ error: err.message || fallback });
}

async function list(req, res) {
  try {
    const data = await service.listFinancialYears(req.user.shop_id);
    return res.json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to load financial years');
  }
}

async function setup(req, res) {
  try {
    const data = await service.setupActiveFinancialYear(req.user.shop_id, req.user.user_id, req.body);
    return res.status(201).json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to configure active financial year');
  }
}

async function closeFy(req, res) {
  try {
    const data = await service.closeAndCarryForwardFy(
      req.user.shop_id,
      req.user.user_id,
      req.params.id,
      req.body
    );
    return res.json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to close financial year');
  }
}

async function softUnlock(req, res) {
  try {
    const data = await service.softUnlockFy(req.user.shop_id, req.user.user_id, req.params.id, req.body);
    return res.json({ ok: true, fy: data });
  } catch (err) {
    return handleErr(res, err, 'Failed to unlock financial year');
  }
}

async function auditPack(req, res) {
  try {
    const data = await service.getFyAuditPack(req.user.shop_id, req.params.id);
    return res.json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to generate FY audit pack');
  }
}

module.exports = {
  list,
  setup,
  closeFy,
  softUnlock,
  auditPack,
};
