const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/purchases.controller');

const router = express.Router();

router.use(authenticateJwt);

// Static routes MUST be registered before /:id
router.get('/next-number', controller.getNextNumber);
router.get('/returns', controller.listPurchaseReturns);

// Purchase Bill CRUD & Transport POD
router.get('/', controller.listPurchases);
router.post('/', controller.createPurchase);
router.get('/:id', controller.getPurchaseById);
router.put('/:id', controller.updatePurchase);
router.patch('/:id/pod', controller.updatePodStatus);

// Purchase Return & Credit Note
router.post('/:id/returns', controller.createPurchaseReturn);

module.exports = router;
