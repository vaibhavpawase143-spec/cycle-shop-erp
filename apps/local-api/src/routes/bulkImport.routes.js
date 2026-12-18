const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/bulkImport.controller');

const router = express.Router();
router.use(authenticateJwt);

router.get('/:module/meta', controller.getMeta);
router.get('/:module/template', controller.downloadTemplate);
router.post('/:module/preview', controller.uploadSpreadsheetMiddleware, controller.previewImport);
router.post('/:module/commit', controller.commitImport);
router.post('/:module/error-rows', controller.downloadErrorRows);
router.post('/batches/:batchId/undo', controller.undoBatch);

module.exports = router;
