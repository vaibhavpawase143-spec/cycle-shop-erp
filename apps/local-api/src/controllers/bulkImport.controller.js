const multer = require('multer');
const bulkImportService = require('../services/bulkImport.service');

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    const okExt = name.endsWith('.xlsx') || name.endsWith('.csv');
    const okMime =
      mime.includes('spreadsheetml') ||
      mime.includes('excel') ||
      mime.includes('csv') ||
      mime === 'application/octet-stream' ||
      mime === 'text/plain';
    if (!okExt || !okMime) {
      const err = new Error('Only .xlsx and .csv files (<= 5 MB) are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
}).single('file');

function uploadSpreadsheetMiddleware(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Uploaded spreadsheet must be 5 MB or smaller.' });
    }
    return res.status(err.statusCode || 400).json({ error: err.message || 'Invalid spreadsheet upload.' });
  });
}

function handleErr(res, err, fallback) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  console.error('bulkImport error:', err);
  return res.status(500).json({ error: err.message || fallback });
}

async function getMeta(req, res) {
  try {
    const firmId = req.headers['x-firm-id'] || req.query.firm_id || req.user.firm_id || null;
    const data = await bulkImportService.getBulkImportMeta(req.user.shop_id, firmId, req.params.module);
    return res.json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to load bulk import metadata');
  }
}

async function downloadTemplate(req, res) {
  try {
    const firmId = req.headers['x-firm-id'] || req.query.firm_id || req.user.firm_id || null;
    const variant = String(req.query.variant || '').trim().toUpperCase();
    const { workbook, catalogVersion } = await bulkImportService.generateTemplateWorkbook(
      req.user.shop_id,
      firmId,
      req.params.module,
      { variant }
    );
    const mod = String(req.params.module || '').toLowerCase();
    const suffix = mod === 'stock' && variant === 'ECYCLE' ? '-ecycle' : '';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="CyclePro-${mod}${suffix}-template-${catalogVersion}.xlsx"`);
    res.setHeader('X-Catalog-Version', catalogVersion);
    const buf = await workbook.xlsx.writeBuffer();
    return res.send(Buffer.from(buf));
  } catch (err) {
    return handleErr(res, err, 'Failed to generate Excel template');
  }
}

async function previewImport(req, res) {
  try {
    const firmId = req.headers['x-firm-id'] || req.body?.firm_id || req.user.firm_id || null;
    const skipSampleRows =
      req.body?.skip_sample_rows !== undefined
        ? String(req.body.skip_sample_rows) !== 'false' && req.body.skip_sample_rows !== false
        : true;
    const allowNewMasters =
      req.body?.allow_new_masters === true || String(req.body?.allow_new_masters) === 'true';

    let jsonRows = null;
    if (req.body?.rows) {
      jsonRows = typeof req.body.rows === 'string' ? JSON.parse(req.body.rows) : req.body.rows;
    }

    const data = await bulkImportService.previewBulkImport(req.user.shop_id, firmId, req.params.module, {
      buffer: req.file?.buffer || null,
      originalName: req.file?.originalname || null,
      rows: jsonRows,
      skipSampleRows,
      allowNewMasters,
    });
    return res.json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to validate uploaded file');
  }
}

async function commitImport(req, res) {
  try {
    const firmId = req.headers['x-firm-id'] || req.body?.firm_id || req.user.firm_id || null;
    const {
      rows = [],
      duplicate_strategy = 'SKIP',
      allow_new_masters = false,
      template_version = null,
    } = req.body || {};

    const data = await bulkImportService.commitBulkImport(
      req.user.shop_id,
      firmId,
      req.user.user_id,
      req.params.module,
      {
        rows,
        duplicateStrategy: duplicate_strategy,
        allowNewMasters: Boolean(allow_new_masters),
        templateVersion: template_version,
      }
    );
    return res.status(201).json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to commit bulk import');
  }
}

async function downloadErrorRows(req, res) {
  try {
    const errorRows = Array.isArray(req.body?.error_rows) ? req.body.error_rows : [];
    const wb = await bulkImportService.generateErrorRowsWorkbook(req.params.module, errorRows);
    const mod = String(req.params.module || '').toLowerCase();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="CyclePro-${mod}-Error_Rows.xlsx"`);
    const buf = await wb.xlsx.writeBuffer();
    return res.send(Buffer.from(buf));
  } catch (err) {
    return handleErr(res, err, 'Failed to generate Error_Rows.xlsx');
  }
}

async function undoBatch(req, res) {
  try {
    const data = await bulkImportService.undoImportBatch(req.user.shop_id, req.user.user_id, req.params.batchId);
    return res.json(data);
  } catch (err) {
    return handleErr(res, err, 'Failed to undo import batch');
  }
}

module.exports = {
  uploadSpreadsheetMiddleware,
  getMeta,
  downloadTemplate,
  previewImport,
  commitImport,
  downloadErrorRows,
  undoBatch,
};
