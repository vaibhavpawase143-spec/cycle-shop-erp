const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  sendOtp,
  verifyOtp,
  sendEmailOtpHandler,
  verifyEmailOtpHandler,
  register,
  login,
  getMe,
  requestShopClosure,
  switchShop,
  startFreeTrial,
  convertTrialToRegistered,
  forgotPassword,
  resetPassword,
} = require('../controllers/auth.controller');

const router = express.Router();

router.post('/send-otp', sendOtp);
router.post('/verify-otp', verifyOtp);
router.post('/send-email-otp', sendEmailOtpHandler);
router.post('/verify-email-otp', verifyEmailOtpHandler);
router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);
router.post('/start-free-trial', startFreeTrial);
router.get('/me', authenticateJwt, getMe);
router.post('/convert-trial-to-registered', authenticateJwt, convertTrialToRegistered);
router.post('/request-closure', authenticateJwt, requestShopClosure);
router.post('/switch-shop', authenticateJwt, switchShop);

module.exports = router;
