const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { requireOwner } = require('../middleware/roleGuard');
const { getCurrentPlan } = require('../controllers/plans.controller');

const router = express.Router();

router.use(authenticateJwt);
router.get('/current', requireOwner, getCurrentPlan);

module.exports = router;
