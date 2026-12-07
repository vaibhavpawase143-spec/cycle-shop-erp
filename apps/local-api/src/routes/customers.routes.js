const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  listCustomers,
  createCustomer,
  updateCustomer,
  toggleCustomerStatus,
  getCustomerLedger,
  handleCustomerAdvance,
  getCustomerWarranties,
  mergeCustomers,
  importBulkCustomers,
  exportCustomersCsv,
} = require('../controllers/customers.controller');

const router = express.Router();

router.use(authenticateJwt);

router.post('/merge', mergeCustomers);
router.post('/import-bulk', importBulkCustomers);
router.get('/export', exportCustomersCsv);

router.get('/', listCustomers);
router.post('/', createCustomer);
router.put('/:id', updateCustomer);
router.patch('/:id/status', toggleCustomerStatus);

router.get('/:id/ledger', getCustomerLedger);
router.post('/:id/advance', handleCustomerAdvance);
router.get('/:id/warranties', getCustomerWarranties);

module.exports = router;
