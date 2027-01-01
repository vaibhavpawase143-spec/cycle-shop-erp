const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { enforceActiveLicense } = require('../middleware/licenseGuard');
const { enforceWritableFinancialYear } = require('../middleware/fyGuard');
const { requireOwner } = require('../middleware/roleGuard');
const { requireFeatureEntitlement } = require('../middleware/planEntitlementGuard');
const { mobileApprovalLimiter } = require('../middleware/rateLimiters');
const {
  ping,
  getPairingInfo,
  generateRolePairingQr,
  pairingLogin,
  checkApprovalStatus,
  listDevices,
  getRecentMobileBills,
  getDeviceReport,
  approveDevice,
  rejectDevice,
  revokeDevice,
  syncPush,
  syncPull,
  listConflicts,
  resolveConflict,
  getOwnerOverview,
} = require('../controllers/mobile.controller');

const router = express.Router();

// Pairing / LAN health check & QR token exchange (no JWT required)
router.get('/ping', ping);
router.post('/pairing-login', pairingLogin);
router.post('/approval-status', mobileApprovalLimiter, checkApprovalStatus);

// Authenticated mobile endpoints
router.use(authenticateJwt);
router.use(enforceActiveLicense);

router.get('/pairing-info', requireOwner, getPairingInfo);
router.post('/pairing-qr', requireOwner, requireFeatureEntitlement('mobile_app_enabled'), generateRolePairingQr);
router.get('/devices', listDevices);
router.get('/recent-bills', requireOwner, getRecentMobileBills);
router.get('/devices/:deviceId/report', requireOwner, getDeviceReport);
router.post('/devices/approve', requireOwner, approveDevice);
router.post('/devices/reject', requireOwner, rejectDevice);
router.post('/devices/revoke', requireOwner, revokeDevice);

router.post('/sync/push', requireFeatureEntitlement('mobile_app_enabled'), enforceWritableFinancialYear, syncPush);
router.get('/sync/pull', requireFeatureEntitlement('mobile_app_enabled'), syncPull);

router.get('/conflicts', requireOwner, listConflicts);
router.post('/conflicts/:id/resolve', requireOwner, resolveConflict);

router.get('/owner/overview', requireOwner, getOwnerOverview);
router.get('/owner/ledger', requireOwner, getOwnerOverview);

module.exports = router;
