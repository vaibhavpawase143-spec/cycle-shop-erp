const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  getCurrentLicense,
  activateLicense,
  validateOffline,
  simulateExpiry,
} = require('../controllers/licenses.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/current', getCurrentLicense);
router.post('/activate', activateLicense);
router.post('/validate-offline', validateOffline);
router.post('/simulate-expiry', simulateExpiry);

module.exports = router;
