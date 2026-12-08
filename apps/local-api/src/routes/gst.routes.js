const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/gst.controller');

const router = express.Router();

router.use(authenticateJwt);

// Summary & Statutory Returns
router.get('/summary', controller.getSummary);
router.get('/gstr1', controller.getGstr1);
router.get('/gstr1/export-json', controller.exportGstr1Json);
router.get('/gstr3b', controller.getGstr3b);

// GSTR-2B ITC Reconciliation
router.get('/gstr2b', controller.listGstr2b);
router.post('/gstr2b/import', controller.importGstr2b);
router.patch('/gstr2b/:id', controller.updateGstr2bEntry);
router.post('/gstr2b/:id/create-purchase', controller.createPurchaseFrom2b);

// Expense ITC & HSN Master Rates
router.get('/expense-itc', controller.getExpenseItc);
router.get('/rates', controller.listRates);
router.post('/rates', controller.saveRate);
router.put('/rates/:id', controller.updateRate);
router.delete('/rates/:id', controller.deleteRate);

// Accounting Statements & Audit Trail
router.get('/accounting/trial-balance', controller.getTrialBalance);
router.get('/accounting/pnl', controller.getProfitAndLoss);
router.get('/audit-trail', controller.getAuditTrail);

// Future-Ready NIC E-Invoice & E-Way Bill Preview
router.get('/einvoice/:invoiceId/preview-json', controller.previewEInvoiceJson);

module.exports = router;
