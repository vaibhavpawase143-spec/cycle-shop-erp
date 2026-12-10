const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  getCatalog,
  runCoreReport,
  runAllShopCycleOverview,
  runCustomReport,
  listTemplates,
  saveTemplate,
  deleteTemplate,
  exportReport,
} = require('../controllers/reports.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/catalog', getCatalog);
router.get('/all-shop-cycle-overview', runAllShopCycleOverview);
router.get('/run/:category/:reportKey', runCoreReport);
router.post('/custom', runCustomReport);
router.get('/templates', listTemplates);
router.post('/templates', saveTemplate);
router.delete('/templates/:id', deleteTemplate);
router.post('/export', exportReport);

module.exports = router;
