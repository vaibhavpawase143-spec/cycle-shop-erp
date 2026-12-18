const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { getSupplierDocsDir } = require('../config/paths');

const MAX_SUPPLIER_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SUPPLIER_DOC_BYTES },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ALLOWED_MIME_TO_EXT[mime]) {
      const err = new Error('Only JPG, PNG, WEBP images and PDF files are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
}).single('file');

function supplierDocUploadMiddleware(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Document must be 10 MB or smaller.' });
    }
    return res.status(err.statusCode || 400).json({
      error: err.message || 'Invalid document upload.',
    });
  });
}

function sanitizeSegment(seg, fallback = 'default') {
  const cleaned = String(seg || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

/**
 * Safely save a supplier document under:
 * <DATA_DIR>/uploads/supplier-docs/<fyCode>/<supplierCode>/<docType>_<timestamp>_<rand>.<ext>
 * Returns relative path under supplier-docs/ plus metadata.
 */
function saveSupplierDocFile({ fyCode, supplierCode, docType, originalName, buffer, mimeType }) {
  const mime = String(mimeType || '').toLowerCase();
  const ext = ALLOWED_MIME_TO_EXT[mime];
  if (!ext) {
    const err = new Error('Only JPG, PNG, WEBP images and PDF files are allowed.');
    err.statusCode = 400;
    throw err;
  }
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Uploaded file is empty.');
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length > MAX_SUPPLIER_DOC_BYTES) {
    const err = new Error('Document must be 10 MB or smaller.');
    err.statusCode = 400;
    throw err;
  }

  const safeFy = sanitizeSegment(fyCode, 'fy');
  const safeSup = sanitizeSegment(supplierCode, 'supplier');
  const safeType = sanitizeSegment(docType, 'doc').toLowerCase();
  const rand = crypto.randomBytes(4).toString('hex');
  const filename = `${safeType}_${Date.now()}_${rand}.${ext}`;

  const baseDir = path.resolve(getSupplierDocsDir());
  const targetDir = path.resolve(baseDir, safeFy, safeSup);

  // Strict path traversal check
  if (!targetDir.startsWith(baseDir + path.sep) && targetDir !== baseDir) {
    const err = new Error('Invalid storage path.');
    err.statusCode = 400;
    throw err;
  }

  fs.mkdirSync(targetDir, { recursive: true });
  const absPath = path.resolve(targetDir, filename);
  if (!absPath.startsWith(targetDir + path.sep)) {
    const err = new Error('Invalid file path.');
    err.statusCode = 400;
    throw err;
  }

  fs.writeFileSync(absPath, buffer);

  const relPath = path.posix.join(safeFy, safeSup, filename);
  return {
    filePath: relPath,
    absPath,
    fileName: path.basename(String(originalName || filename)).slice(0, 200),
    mimeType: mime,
    fileSizeBytes: buffer.length,
  };
}

/**
 * Safely resolve a stored relative path under getSupplierDocsDir() preventing path traversal.
 */
function resolveSafeSupplierDocPath(relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  if (relPath.includes('..') || path.isAbsolute(relPath)) return null;
  const baseDir = path.resolve(getSupplierDocsDir());
  const resolved = path.resolve(baseDir, relPath);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function deleteSupplierDocFile(relPath) {
  const abs = resolveSafeSupplierDocPath(relPath);
  if (!abs) return;
  if (fs.existsSync(abs)) {
    try {
      fs.unlinkSync(abs);
    } catch {
      // non-fatal
    }
  }
}

module.exports = {
  MAX_SUPPLIER_DOC_BYTES,
  ALLOWED_MIME_TO_EXT,
  supplierDocUploadMiddleware,
  saveSupplierDocFile,
  resolveSafeSupplierDocPath,
  deleteSupplierDocFile,
};
