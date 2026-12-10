const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { getHelpVideosDir } = require('../config/paths');

const MAX_VIDEO_BYTES = 150 * 1024 * 1024; // 150 MB

const ALLOWED_VIDEO_MIME_TO_EXT = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/ogg': 'ogg',
  'application/ogg': 'ogg',
  'video/quicktime': 'mov',
};

const ALLOWED_EXTENSIONS = new Set(['.mp4', '.webm', '.ogg', '.mov']);

function resolveVideoExtension(file) {
  const mime = String(file?.mimetype || '').toLowerCase();
  if (ALLOWED_VIDEO_MIME_TO_EXT[mime]) {
    return ALLOWED_VIDEO_MIME_TO_EXT[mime];
  }
  const origExt = path.extname(String(file?.originalname || '')).toLowerCase();
  if (ALLOWED_EXTENSIONS.has(origExt) && (!mime || mime === 'application/octet-stream')) {
    return origExt.slice(1);
  }
  return null;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = getHelpVideosDir();
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = resolveVideoExtension(file) || 'mp4';
    const shopId = String(req.user?.shop_id || 'shop').replace(/[^a-z0-9_-]/gi, '');
    const rawMod = String(req.body?.module_id || 'x').replace(/[^0-9]/g, '') || 'x';
    const rawLang = String(req.body?.language || 'en').toLowerCase() === 'mr' ? 'mr' : 'en';
    cb(null, `shop_${shopId}_m${rawMod}_${rawLang}_${Date.now()}.${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_VIDEO_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!resolveVideoExtension(file)) {
      const err = new Error('Only MP4, WEBM, OGG, or MOV video files are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
}).single('video');

function helpVideoUploadMiddleware(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Video file must be 150 MB or smaller.' });
    }
    return res.status(err.statusCode || 400).json({
      error: err.message || 'Invalid video file upload.',
    });
  });
}

function safeUnlinkUploadedVideo(videoUrl) {
  if (!videoUrl || typeof videoUrl !== 'string') return;
  if (!videoUrl.startsWith('/uploads/help-videos/')) return;
  const baseName = path.basename(videoUrl);
  if (!baseName || baseName === '.' || baseName === '..') return;
  const targetPath = path.join(getHelpVideosDir(), baseName);
  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // non-fatal cleanup error
    }
  }
}

module.exports = {
  MAX_VIDEO_BYTES,
  helpVideoUploadMiddleware,
  safeUnlinkUploadedVideo,
};
