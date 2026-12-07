const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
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
router.post('/suppliers', createSupplier);
router.get('/short-received', listShortReceived);
router.get('/transport', listTransport);
router.patch('/transport/:id/pod', markPodReceived);
router.get('/returns', listPurchaseReturns);
router.post('/returns', createPurchaseReturn);

router.get('/', listPurchases);
router.post('/', createPurchase);
router.get('/:id', getPurchaseById);

module.exports = router;
