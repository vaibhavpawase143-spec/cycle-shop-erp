const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { requireSimulationEnabled } = require('../middleware/simulationGuard');
const {
  getSyncStatus,
  listSyncQueue,
  runSync,
  retryFailedSync,
  simulateOfflineEvent,
  cloudReceive,
} = require('../controllers/sync.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/status', getSyncStatus);
router.get('/queue', listSyncQueue);
router.post('/run', runSync);
router.post('/retry-failed', retryFailedSync);
router.post('/simulate-offline-event', requireSimulationEnabled, simulateOfflineEvent);
router.post('/cloud-receive', cloudReceive);

module.exports = router;
