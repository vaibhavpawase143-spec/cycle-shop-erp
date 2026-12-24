const express = require('express');
const { superAdminLoginLimiter } = require('../middleware/rateLimiters');
const {
  authenticateSuperAdmin,
  loginSuperAdmin,
  getOverview,
  listShops,
  getShopDetail,
  updateShopStatus,
  listApprovals,
  decideApproval,
  listLicenseKeys,
  generateLicenseKey,
  revokeLicenseKey,
  listAuditLogs,
  getSuperAdminProfile,
  updateSuperAdminProfile,
  uploadSuperAdminPhoto,
  removeSuperAdminPhoto,
  changeSuperAdminPassword,
} = require('../controllers/superAdmin.controller');
const { getSuperAdminVaultSummary } = require('../controllers/vpsVault.controller');
const { updateShopPlan } = require('../controllers/plans.controller');
const { avatarUploadMiddleware } = require('../utils/avatarUpload');

const router = express.Router();

router.post('/login', superAdminLoginLimiter, loginSuperAdmin);

router.use(authenticateSuperAdmin);

router.get('/overview', getOverview);
router.get('/shops', listShops);
router.get('/shops/:shopId', getShopDetail);
router.patch('/shops/:id/status', updateShopStatus);
router.put('/shops/:id/plan', updateShopPlan);
router.get('/approvals', listApprovals);
router.post('/approvals/:type/:id/decide', decideApproval);
router.get('/license-keys', listLicenseKeys);
router.post('/license-keys', generateLicenseKey);
router.patch('/license-keys/:id/revoke', revokeLicenseKey);
router.get('/vault-summary', getSuperAdminVaultSummary);
router.get('/audit-logs', listAuditLogs);
router.get('/profile', getSuperAdminProfile);
router.patch('/profile', updateSuperAdminProfile);
router.post('/profile/photo', avatarUploadMiddleware, uploadSuperAdminPhoto);
router.delete('/profile/photo', removeSuperAdminPhoto);
router.post('/change-password', changeSuperAdminPassword);

module.exports = router;
