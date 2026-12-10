const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { helpVideoUploadMiddleware } = require('../utils/helpVideoUpload');
const {
  getHelpResources,
  uploadHelpVideo,
  saveHelpVideoLink,
  deleteHelpVideo,
  getUserManual,
} = require('../controllers/helpResources.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/help-resources', getHelpResources);
router.post('/help-videos/upload', helpVideoUploadMiddleware, uploadHelpVideo);
router.post('/help-videos/link', saveHelpVideoLink);
router.delete('/help-videos/:moduleId/:lang', deleteHelpVideo);
router.get('/user-manual', getUserManual);

module.exports = router;
