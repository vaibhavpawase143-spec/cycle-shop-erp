const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  getAvailableStock,
  listUnits,
  getUnitByFrame,
  updateUnit,
  addOpeningStock,
  bulkAddStock,
  listAdjustments,
  adjustStock,
  reconcileStock,
  importBulkStock,
  validateBulkImport,
  listUnitReplacements,
  replaceEcyclePart,
  convertBulkUnit,
  generateSerialsFromBulk,
} = require('../controllers/stock.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/available', getAvailableStock);
router.get('/by-frame/:frameNo', getUnitByFrame);
router.get('/units', listUnits);
router.patch('/units/:id', updateUnit);
router.get('/units/:id/replacements', listUnitReplacements);
router.post('/units/:id/replace-part', replaceEcyclePart);
router.post('/opening', addOpeningStock);
router.post('/bulk', bulkAddStock);
router.post('/bulk-add', bulkAddStock);
router.post('/convert-bulk-unit', convertBulkUnit);
router.post('/generate-serials-from-bulk', generateSerialsFromBulk);
router.get('/adjustments', listAdjustments);
router.post('/adjust', adjustStock);
router.post('/reconcile', reconcileStock);
router.post('/validate-import', validateBulkImport);
router.post('/import-bulk', importBulkStock);

module.exports = router;
