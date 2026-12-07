const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  getAvailableStock,
  listUnits,
  updateUnit,
  addOpeningStock,
  listAdjustments,
  adjustStock,
  reconcileStock,
  importBulkStock,
} = require('../controllers/stock.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/available', getAvailableStock);
router.get('/units', listUnits);
router.patch('/units/:id', updateUnit);
router.post('/opening', addOpeningStock);
router.get('/adjustments', listAdjustments);
router.post('/adjust', adjustStock);
router.post('/reconcile', reconcileStock);
router.post('/import-bulk', importBulkStock);

module.exports = router;
