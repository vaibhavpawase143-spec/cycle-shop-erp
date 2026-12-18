const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  getSecurityStatus,
  createBackupNow,
  autoCloseBackup,
  listBackupLogs,
  downloadBackup,
  verifyBackupDr,
  restoreBackup,
  listAuditLogs,
  getCleanDataCounts,
  cleanTrialData,
  getGdriveStatus,
  getGdriveAuthUrl,
  handleGdriveCallback,
  linkGdriveLocal,
  disconnectGdrive,
  updateGdriveSettings,
  listGdriveFiles,
  retryPendingUploads,
} = require('../controllers/security.controller');

const router = express.Router();

// OAuth2 redirect callback from Google (authenticated via HMAC-signed state)
router.get('/gdrive/callback', handleGdriveCallback);
router.get('/google-drive/callback', handleGdriveCallback);

router.use(authenticateJwt);

router.get('/status', getSecurityStatus);
router.post('/backup/now', createBackupNow);
router.post('/backup/auto-close', autoCloseBackup);
router.get('/backup/logs', listBackupLogs);
router.get('/backup/download/:id', downloadBackup);
router.post('/backup/verify/:id', verifyBackupDr);
router.post('/backup/restore', restoreBackup);
router.get('/audit-logs', listAuditLogs);
router.get('/clean-data/counts', getCleanDataCounts);
router.post('/clean-data', cleanTrialData);

router.get('/gdrive/status', getGdriveStatus);
router.get('/gdrive/auth-url', getGdriveAuthUrl);
router.post('/gdrive/link-local', linkGdriveLocal);
router.post('/gdrive/disconnect', disconnectGdrive);
router.patch('/gdrive/settings', updateGdriveSettings);
router.post('/gdrive/retry-pending', retryPendingUploads);
router.get('/gdrive/files', listGdriveFiles);

router.get('/google-drive/status', getGdriveStatus);
router.get('/google-drive/auth-url', getGdriveAuthUrl);
router.get('/google-drive/files', listGdriveFiles);
router.post('/google-drive/disconnect', disconnectGdrive);
router.patch('/google-drive/settings', updateGdriveSettings);
router.post('/google-drive/retry-pending', retryPendingUploads);

module.exports = router;
