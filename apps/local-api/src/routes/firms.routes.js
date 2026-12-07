const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  listFirms,
  createFirm,
  updateFirm,
  switchFirm,
  mapFirmToShop,
  unmapFirmFromShop,
} = require('../controllers/firms.controller');

const router = express.Router();

router.use(authenticateJwt);

router.get('/', listFirms);
router.post('/', createFirm);
router.post('/switch', switchFirm);
router.post('/map', mapFirmToShop);
router.delete('/map/:firmId', unmapFirmFromShop);
router.put('/:id', updateFirm);

module.exports = router;
