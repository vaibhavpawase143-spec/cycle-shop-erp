const { rateLimit } = require('express-rate-limit');

function createLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
  });
}

const authRateLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many authentication requests, please try again later.',
});

const superAdminLoginLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many super-admin login attempts, please try again later.',
});

const mobileApprovalLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 180,
  message: 'Too many device approval status checks, please try again later.',
});

module.exports = {
  authRateLimiter,
  superAdminLoginLimiter,
  mobileApprovalLimiter,
};
