const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/suppliers.controller');

const router = express.Router();

router.use(authenticateJwt);

// Static routes MUST be registered before parameterized /:id routes
router.get('/by-brand', controller.findSuppliersByBrand);
router.get('/reports/outstanding', controller.getSuppliersOutstandingReport);

// Supplier CRUD & Multi-State Branch Management
router.get('/', controller.listSuppliers);
router.post('/', controller.createSupplier);
router.get('/:id', controller.getSupplierById);
router.put('/:id', controller.updateSupplier);
router.patch('/:id/status', controller.updateSupplierStatus);

// Supplier-Company-Brand Mapping
router.post('/:id/brands', controller.addSupplierBrandMap);
router.delete('/:id/brands/:mapId', controller.removeSupplierBrandMap);

// Rate History, Frame-to-Supplier Tracking & Ledger Statement
router.get('/:id/rate-history', controller.getSupplierRateHistory);
router.get('/:id/frames', controller.getSupplierFrames);
router.get('/:id/statement', controller.getSupplierStatement);

module.exports = router;
