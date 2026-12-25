const express = require('express');
const { requireOwner } = require('../middleware/roleGuard');
const { requireFeatureEntitlement } = require('../middleware/planEntitlementGuard');
const { listSpareParts, createSparePart, updateSparePart, splitPair, createSale } = require('../controllers/spareParts.controller');
const {
  createStocktake,
  submitStocktake,
  approveStocktake,
  rejectStocktake,
  listStocktakes,
} = require('../controllers/sparePartsStocktake.controller');
const { createReturn, listReturns } = require('../controllers/sparePartsReturns.controller');
const { createGrn, listGrns, getGrnById } = require('../controllers/sparePartsGrn.controller');

const router = express.Router();

router.use(requireFeatureEntitlement('spare_parts_enabled'));

router.get('/', listSpareParts);
router.post('/', requireOwner, createSparePart);
router.patch('/:id', requireOwner, updateSparePart);
router.post('/:id/split-pair', splitPair);
router.post('/sales', createSale);

router.get('/stocktakes', listStocktakes);
router.post('/stocktakes', createStocktake);
router.post('/stocktakes/:id/submit', submitStocktake);
router.post('/stocktakes/:id/approve', requireOwner, approveStocktake);
router.post('/stocktakes/:id/reject', requireOwner, rejectStocktake);

router.get('/returns', listReturns);
router.post('/returns', createReturn);

router.get('/grns', listGrns);
router.get('/grns/:id', getGrnById);
router.post('/grns', requireOwner, createGrn);

module.exports = router;
