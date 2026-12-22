const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { enforceActiveLicense } = require('../middleware/licenseGuard');
const { enforceWritableFinancialYear } = require('../middleware/fyGuard');
const { requireOwner } = require('../middleware/roleGuard');
const {
  ping,
  getPairingInfo,
  listDevices,
  revokeDevice,
  syncPush,
  syncPull,
  listConflicts,
  resolveConflict,
} = require('../controllers/mobile.controller');

const router = express.Router();

// Pairing / LAN health check (no auth required)
router.get('/ping', ping);

// Authenticated mobile endpoints
router.use(authenticateJwt);
router.use(enforceActiveLicense);

router.get('/pairing-info', requireOwner, getPairingInfo);
router.get('/devices', listDevices);
router.post('/devices/revoke', requireOwner, revokeDevice);

router.post('/sync/push', enforceWritableFinancialYear, syncPush);
router.get('/sync/pull', syncPull);

router.get('/conflicts', requireOwner, listConflicts);
router.post('/conflicts/:id/resolve', requireOwner, resolveConflict);

module.exports = router;
