const suppliersService = require('../services/suppliers.service');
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

async function listSuppliers(req, res) {
  try {
    const data = await suppliersService.listSuppliers({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      q: req.query.q || '',
      state: req.query.state || '',
      supplierType: req.query.supplier_type || '',
      companyId: req.query.companyId && UUID_REGEX.test(req.query.companyId) ? req.query.companyId : '',
      brandId: req.query.brandId && UUID_REGEX.test(req.query.brandId) ? req.query.brandId : '',
      isActive: req.query.is_active !== undefined ? String(req.query.is_active) : 'true',
      cursor: req.query.cursor || null,
      limit: req.query.limit || 25,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load suppliers');
  }
}

async function createSupplier(req, res) {
  try {
    const meta = getRequestMeta(req);
    const supplier = await suppliersService.createSupplier({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json({ supplier });
  } catch (err) {
    return handleError(res, err, 'Failed to create supplier');
  }
}

async function getSupplierById(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid supplier id' });
    }
    const data = await suppliersService.getSupplierById({
      shopId: req.user.shop_id,
      supplierId: id,
      userId: req.user.user_id,
    });
    if (!data) {
      return res.status(404).json({ error: 'Supplier not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load supplier profile');
  }
}

async function updateSupplier(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid supplier id' });
    }
    const meta = getRequestMeta(req);
    const supplier = await suppliersService.updateSupplier({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      supplierId: id,
      payload: req.body || {},
      ...meta,
    });
    if (!supplier) {
      return res.status(404).json({ error: 'Supplier not found' });
    }
    return res.json({ supplier });
  } catch (err) {
    return handleError(res, err, 'Failed to update supplier');
  }
}

async function updateSupplierStatus(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid supplier id' });
    }
    if (typeof req.body?.is_active !== 'boolean') {
      return res.status(400).json({ error: 'Boolean is_active field is required' });
    }
    const meta = getRequestMeta(req);
    const supplier = await suppliersService.updateSupplierStatus({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      supplierId: id,
      isActive: req.body.is_active,
      ...meta,
    });
    if (!supplier) {
      return res.status(404).json({ error: 'Supplier not found' });
    }
    return res.json({ supplier });
  } catch (err) {
    return handleError(res, err, 'Failed to update supplier status');
  }
}

async function addSupplierBrandMap(req, res) {
  try {
    const { id } = req.params;
    const companyId = req.body?.company_id || '';
    const brandId = req.body?.brand_id || '';
    if (!UUID_REGEX.test(id) || !UUID_REGEX.test(brandId)) {
      return res.status(400).json({ error: 'Valid supplier id and brand_id are required' });
    }
    if (companyId && !UUID_REGEX.test(companyId)) {
      return res.status(400).json({ error: 'Invalid company_id' });
    }
    const meta = getRequestMeta(req);
    const mapping = await suppliersService.addSupplierBrandMap({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      supplierId: id,
      companyId,
      brandId,
      ...meta,
    });
    return res.status(201).json({ mapping });
  } catch (err) {
    return handleError(res, err, 'Failed to map brand to supplier');
  }
}

async function removeSupplierBrandMap(req, res) {
  try {
    const { id, mapId } = req.params;
    if (!UUID_REGEX.test(id) || !UUID_REGEX.test(mapId)) {
      return res.status(400).json({ error: 'Invalid supplier or mapping id' });
    }
    const meta = getRequestMeta(req);
    const removed = await suppliersService.removeSupplierBrandMap({
      shopId: req.user.shop_id,
      userId: req.user.user_id,
      supplierId: id,
      mapId,
      ...meta,
    });
    if (!removed) {
      return res.status(404).json({ error: 'Brand mapping not found' });
    }
    return res.json({ success: true });
  } catch (err) {
    return handleError(res, err, 'Failed to remove brand mapping');
  }
}

async function findSuppliersByBrand(req, res) {
  try {
    const companyId = req.query.companyId && UUID_REGEX.test(req.query.companyId) ? req.query.companyId : '';
    const brandId = req.query.brandId && UUID_REGEX.test(req.query.brandId) ? req.query.brandId : '';
    const suppliers = await suppliersService.findSuppliersByBrand({
      shopId: req.user.shop_id,
      companyId,
      brandId,
    });
    return res.json({ suppliers });
  } catch (err) {
    return handleError(res, err, 'Failed to look up suppliers by brand');
  }
}

async function getSupplierRateHistory(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid supplier id' });
    }
    const data = await suppliersService.getSupplierRateHistory({
      shopId: req.user.shop_id,
      supplierId: id,
      userId: req.user.user_id,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load supplier rate history');
  }
}

async function getSupplierFrames(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid supplier id' });
    }
    const data = await suppliersService.getSupplierFrames({
      shopId: req.user.shop_id,
      supplierId: id,
      q: req.query.q || '',
      userId: req.user.user_id,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load supplier cycle frames');
  }
}

async function getSupplierStatement(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid supplier id' });
    }
    const data = await suppliersService.getSupplierStatement({
      shopId: req.user.shop_id,
      supplierId: id,
      from: req.query.from || null,
      to: req.query.to || null,
    });
    if (!data) {
      return res.status(404).json({ error: 'Supplier not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load supplier statement');
  }
}

async function getSuppliersOutstandingReport(req, res) {
  try {
    const data = await suppliersService.getSuppliersOutstandingReport({
      shopId: req.user.shop_id,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load supplier outstanding report');
  }
}

module.exports = {
  listSuppliers,
  createSupplier,
  getSupplierById,
  updateSupplier,
  updateSupplierStatus,
  addSupplierBrandMap,
  removeSupplierBrandMap,
  findSuppliersByBrand,
  getSupplierRateHistory,
  getSupplierFrames,
  getSupplierStatement,
  getSuppliersOutstandingReport,
};
