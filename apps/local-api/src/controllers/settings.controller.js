const settingsService = require('../services/settings.service');
const { UUID_REGEX } = require('../utils/schemaHelpers');

function getRequestMeta(req) {
  return {
    ipAddress: req.ip || req.socket?.remoteAddress || '127.0.0.1',
    deviceId: String(req.headers['x-device-id'] || req.headers['user-agent'] || 'desktop-app').slice(0, 150),
  };
}

function getUserId(req) {
  return req.user.user_id || req.user.userId || req.user.id || null;
}

function handleError(res, err, fallbackMessage) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  console.error(`${fallbackMessage}:`, err);
  return res.status(500).json({ error: fallbackMessage });
}

async function getShopSettings(req, res) {
  try {
    const data = await settingsService.getShopSettingsAndProfile({
      shopId: req.user.shop_id,
      userId: getUserId(req),
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to fetch shop settings');
  }
}

async function updateShopSection(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.updateShopSection({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      section: String(req.params.section || '').trim(),
      payload: req.body || {},
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update settings section');
  }
}

async function updateShopProfile(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.updateShopProfile({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      payload: req.body || {},
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update shop profile');
  }
}

async function listInvoiceTemplates(req, res) {
  try {
    const data = await settingsService.listInvoiceTemplates({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to list invoice templates');
  }
}

async function createInvoiceTemplate(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.createInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to create invoice template');
  }
}

async function updateInvoiceTemplate(req, res) {
  try {
    if (!UUID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template id' });
    }
    const meta = getRequestMeta(req);
    const data = await settingsService.updateInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      templateId: req.params.id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Invoice template not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update invoice template');
  }
}

async function setDefaultInvoiceTemplate(req, res) {
  try {
    if (!UUID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template id' });
    }
    const meta = getRequestMeta(req);
    const data = await settingsService.setDefaultInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      templateId: req.params.id,
      firmId: req.body?.firm_id !== undefined ? req.body.firm_id : undefined,
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Invoice template not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to set default template');
  }
}

async function deleteInvoiceTemplate(req, res) {
  try {
    if (!UUID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template id' });
    }
    const meta = getRequestMeta(req);
    const ok = await settingsService.deleteInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      templateId: req.params.id,
      ...meta,
    });
    if (!ok) {
      return res.status(404).json({ error: 'Invoice template not found' });
    }
    return res.json({ deleted: true });
  } catch (err) {
    return handleError(res, err, 'Failed to delete invoice template');
  }
}

async function getUserPreferences(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(400).json({ error: 'User identity not present in token' });
    }
    const data = await settingsService.getUserPreferences({
      shopId: req.user.shop_id,
      userId,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load user preferences');
  }
}

async function saveUserPreferences(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(400).json({ error: 'User identity not present in token' });
    }
    const meta = getRequestMeta(req);
    const data = await settingsService.saveUserPreferences({
      shopId: req.user.shop_id,
      userId,
      payload: req.body || {},
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to save user preferences');
  }
}

async function getSystemInfo(req, res) {
  try {
    const data = await settingsService.getSystemInfo({
      shopId: req.user.shop_id,
      userId: getUserId(req),
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to inspect system info');
  }
}

async function clearSyncCache(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.clearSyncCache({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to clear sync cache');
  }
}

module.exports = {
  getShopSettings,
  updateShopSection,
  updateShopProfile,
  listInvoiceTemplates,
  createInvoiceTemplate,
  updateInvoiceTemplate,
  setDefaultInvoiceTemplate,
  deleteInvoiceTemplate,
  getUserPreferences,
  saveUserPreferences,
  getSystemInfo,
  clearSyncCache,
};
