const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { requireOwner } = require('../middleware/roleGuard');
const {
  getPurchaseMeta,
  createSupplier,
  listPurchases,
  getPurchaseById,
  createPurchase,
  listShortReceived,
  listTransport,
  markPodReceived,
  listPurchaseReturns,
  createPurchaseReturn,
} = require('../controllers/purchases.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/meta', getPurchaseMeta);
router.post('/suppliers', requireOwner, createSupplier);
router.get('/short-received', listShortReceived);
router.get('/transport', listTransport);
router.patch('/transport/:id/pod', requireOwner, markPodReceived);
router.get('/returns', listPurchaseReturns);
router.post('/returns', requireOwner, createPurchaseReturn);

router.get('/', requireOwner, listPurchases);
router.post('/', requireOwner, createPurchase);
router.get('/:id', requireOwner, getPurchaseById);

module.exports = router;
