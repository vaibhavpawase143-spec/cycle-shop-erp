const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  getSecurityStatus,
  createBackupNow,
  listBackupLogs,
  verifyBackupDr,
  restoreBackup,
  listAuditLogs,
} = require('../controllers/security.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/status', getSecurityStatus);
router.post('/backup/now', createBackupNow);
router.get('/backup/logs', listBackupLogs);
router.post('/backup/verify/:id', verifyBackupDr);
router.post('/backup/restore', restoreBackup);
router.get('/audit-logs', listAuditLogs);

module.exports = router;
