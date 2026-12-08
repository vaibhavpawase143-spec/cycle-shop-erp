const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  sendOtp,
  verifyOtp,
  register,
  login,
  getMe,
  requestShopClosure,
  switchShop,
} = require('../controllers/auth.controller');

const router = express.Router();

router.post('/send-otp', sendOtp);
router.post('/verify-otp', verifyOtp);
router.post('/register', register);
router.post('/login', login);
router.get('/me', authenticateJwt, getMe);
router.post('/request-closure', authenticateJwt, requestShopClosure);
router.post('/switch-shop', authenticateJwt, switchShop);

module.exports = router;
