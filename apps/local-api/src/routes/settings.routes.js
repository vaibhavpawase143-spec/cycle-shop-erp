const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/settings.controller');

const router = express.Router();

router.use(authenticateJwt);

// Shop-level Settings & Profile
router.get('/shop', controller.getShopSettings);
router.put('/', controller.updateUnifiedSettings);
router.patch('/shop/:section', controller.updateShopSection);
router.put('/shop-profile', controller.updateShopProfile);

// Invoice Templates CRUD (Full Visual Bill Customizer: A4 / A5 / Thermal 80mm)
router.get('/invoice-templates', controller.listInvoiceTemplates);
router.post('/invoice-templates', controller.createInvoiceTemplate);
router.put('/invoice-templates/:id', controller.updateInvoiceTemplate);
router.post('/invoice-templates/:id/set-default', controller.setDefaultInvoiceTemplate);
router.patch('/invoice-templates/:id/set-default', controller.setDefaultInvoiceTemplate);
router.delete('/invoice-templates/:id', controller.deleteInvoiceTemplate);

// Personal User Preferences (per logged-in user)
router.get('/user-preferences', controller.getUserPreferences);
router.put('/user-preferences', controller.saveUserPreferences);

// Diagnostics & Local Printer Detection
router.get('/system-info', controller.getSystemInfo);
router.post('/system-info/clear-cache', controller.clearSyncCache);
router.post('/reset-transactional-data', controller.resetTransactionalData);

module.exports = router;
