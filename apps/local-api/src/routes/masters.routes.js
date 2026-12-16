const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const {
  seedDefaults,
  importCsv,
  validateCsv,
  listCategories,
  createCategory,
  updateCategory,
  softDeleteCategory,
  listCompanies,
  createCompany,
  updateCompany,
  softDeleteCompany,
  listBrands,
  createBrand,
  updateBrand,
  softDeleteBrand,
  listModels,
  createModel,
  updateModel,
  softDeleteModel,
  listVariants,
  createVariant,
  updateVariant,
  softDeleteVariant,
  listAttributes,
  createAttribute,
  updateAttribute,
  softDeleteAttribute,
} = require('../controllers/masters.controller');

const router = express.Router();

router.use(authenticateJwt);

router.post('/seed-defaults', seedDefaults);
router.post('/validate-csv', validateCsv);
router.post('/import-csv', importCsv);

// Categories
router.get('/categories', listCategories);
router.post('/categories', createCategory);
router.put('/categories/:id', updateCategory);
router.delete('/categories/:id', softDeleteCategory);

// Companies
router.get('/companies', listCompanies);
router.post('/companies', createCompany);
router.put('/companies/:id', updateCompany);
router.delete('/companies/:id', softDeleteCompany);

// Brands
router.get('/brands', listBrands);
router.post('/brands', createBrand);
router.put('/brands/:id', updateBrand);
router.delete('/brands/:id', softDeleteBrand);

// Cycle Models
router.get('/models', listModels);
router.post('/models', createModel);
router.put('/models/:id', updateModel);
router.delete('/models/:id', softDeleteModel);

// Cycle Variants
router.get('/variants', listVariants);
router.post('/variants', createVariant);
router.put('/variants/:id', updateVariant);
router.delete('/variants/:id', softDeleteVariant);

// Master Attributes
router.get('/attributes', listAttributes);
router.post('/attributes', createAttribute);
router.put('/attributes/:id', updateAttribute);
router.delete('/attributes/:id', softDeleteAttribute);

module.exports = router;
