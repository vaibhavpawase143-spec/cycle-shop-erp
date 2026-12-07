const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  listSuppliers,
  createSupplier,
  updateSupplier,
  toggleSupplierStatus,
  getSupplierBrands,
  mapSupplierBrand,
  unmapSupplierBrand,
  getSupplierRateHistory,
  getSupplierFrames,
  getSupplierLedger,
} = require('../controllers/suppliers.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/', listSuppliers);
router.post('/', createSupplier);
router.put('/:id', updateSupplier);
router.patch('/:id/status', toggleSupplierStatus);

router.get('/:id/brands', getSupplierBrands);
router.post('/:id/brands', mapSupplierBrand);
router.delete('/:id/brands/:mapId', unmapSupplierBrand);

router.get('/:id/rate-history', getSupplierRateHistory);
router.get('/:id/frames', getSupplierFrames);
router.get('/:id/ledger', getSupplierLedger);

module.exports = router;
