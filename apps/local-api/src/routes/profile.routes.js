const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { avatarUploadMiddleware } = require('../utils/avatarUpload');
const {
  getProfile,
  updateProfile,
  uploadProfilePhoto,
  removeProfilePhoto,
  changePassword,
} = require('../controllers/profile.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/', getProfile);
router.patch('/', updateProfile);
router.post('/photo', avatarUploadMiddleware, uploadProfilePhoto);
router.delete('/photo', removeProfilePhoto);
router.post('/change-password', changePassword);

module.exports = router;
