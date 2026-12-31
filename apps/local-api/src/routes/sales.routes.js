const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { requireOwner } = require('../middleware/roleGuard');
const controller = require('../controllers/sales.controller');

const router = express.Router();

router.use(authenticateJwt);

// Helper lookups
router.get('/next-number', controller.getNextNumber);
router.get('/available-units', controller.searchAvailableUnits);
router.get('/customers-quick', controller.searchCustomersQuick);

// Sales Invoices
router.get('/invoices', controller.listInvoices);
router.post('/invoices', controller.createInvoice);
router.get('/invoices/:id', controller.getInvoiceById);
router.get('/invoices/:id/pdf', controller.downloadInvoicePdf);
router.post('/invoices/:id/send-whatsapp', controller.sendInvoiceWhatsApp);
router.put('/invoices/:id', requireOwner, controller.updateInvoice);
router.delete('/invoices/:id', requireOwner, controller.deleteInvoice);
router.post('/invoices/:id/cancel', requireOwner, controller.cancelInvoice);

// Estimations / Quotations (no stock deduction or ledger posting)
router.get('/estimations', controller.listEstimations);
router.post('/estimations', controller.createEstimation);
router.get('/estimations/:id', controller.getEstimationById);
router.delete('/estimations/:id', controller.deleteEstimation);
router.post('/estimations/:id/convert-to-invoice', controller.convertEstimationToInvoice);

// Quotations
router.get('/quotations', controller.listQuotations);
router.post('/quotations', controller.createQuotation);
router.post('/quotations/:id/convert', controller.convertQuotation);

// Sales Returns & Exchanges
router.get('/returns', controller.listReturns);
router.post('/returns', controller.createReturn);

// Warranty Check & Invoice Templates
router.get('/warranty/check', controller.checkWarranty);
router.get('/templates', controller.listTemplates);
router.post('/templates', controller.saveTemplate);

module.exports = router;
