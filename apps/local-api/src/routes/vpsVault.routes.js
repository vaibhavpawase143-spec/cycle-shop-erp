const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { syncVaultBackup } = require('../controllers/vpsVault.controller');

const router = express.Router();

router.post('/sync', authenticateJwt, syncVaultBackup);

module.exports = router;
