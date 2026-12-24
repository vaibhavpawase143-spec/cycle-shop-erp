const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { authRateLimiter } = require('../middleware/rateLimiters');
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

router.post('/send-otp', authRateLimiter, sendOtp);
router.post('/verify-otp', authRateLimiter, verifyOtp);
router.post('/send-email-otp', authRateLimiter, sendEmailOtpHandler);
router.post('/verify-email-otp', authRateLimiter, verifyEmailOtpHandler);
router.post('/register', authRateLimiter, register);
router.post('/login', authRateLimiter, login);
router.post('/forgot-password', authRateLimiter, forgotPassword);
router.post('/reset-password', authRateLimiter, resetPassword);
router.post('/start-free-trial', authRateLimiter, startFreeTrial);
router.get('/me', authenticateJwt, getMe);
router.post('/convert-trial-to-registered', authenticateJwt, convertTrialToRegistered);
router.post('/request-closure', authenticateJwt, requestShopClosure);
router.post('/switch-shop', authenticateJwt, switchShop);

module.exports = router;
