const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/financialYears.controller');

const router = express.Router();
router.use(authenticateJwt);

router.get('/', controller.list);
router.post('/setup', controller.setup);
router.post('/select-active', controller.setup);
router.post('/:id/close', controller.closeFy);
router.post('/:id/soft-unlock', controller.softUnlock);
router.get('/:id/audit-pack', controller.auditPack);

module.exports = router;
