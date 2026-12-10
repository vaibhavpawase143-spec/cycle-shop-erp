const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { getAvatarsDir } = require('../config/paths');

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_AVATAR_BYTES },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ALLOWED_MIME_TO_EXT[mime]) {
      const err = new Error('Only JPG, PNG, and WEBP image files are allowed.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
}).single('photo');

function avatarUploadMiddleware(req, res, next) {
  upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Profile photo must be 2 MB or smaller.' });
    }
    return res.status(err.statusCode || 400).json({
      error: err.message || 'Invalid profile photo upload.',
    });
  });
}

function deleteAvatarFile(photoUrl) {
  if (!photoUrl || typeof photoUrl !== 'string') return;
  if (!photoUrl.startsWith('/uploads/avatars/')) return;
  const baseName = path.basename(photoUrl);
  if (!baseName || baseName === '.' || baseName === '..') return;
  const targetPath = path.join(getAvatarsDir(), baseName);
  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // non-fatal
    }
  }
}

function saveAvatarFile({ rolePrefix, entityId, buffer, mimeType, previousPhotoUrl }) {
  const mime = String(mimeType || '').toLowerCase();
  const ext = ALLOWED_MIME_TO_EXT[mime];
  if (!ext) {
    const err = new Error('Only JPG, PNG, and WEBP image files are allowed.');
    err.statusCode = 400;
    throw err;
  }
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Uploaded photo file is empty.');
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length > MAX_AVATAR_BYTES) {
    const err = new Error('Profile photo must be 2 MB or smaller.');
    err.statusCode = 400;
    throw err;
  }

  const safeRole = String(rolePrefix || 'user').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'user';
  const safeId = String(entityId || 'id').replace(/[^a-z0-9_-]/gi, '');
  const filename = `${safeRole}_${safeId}_${Date.now()}.${ext}`;

  const dir = getAvatarsDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), buffer);

  if (previousPhotoUrl) {
    deleteAvatarFile(previousPhotoUrl);
  }

  return `/uploads/avatars/${filename}`;
}

module.exports = {
  MAX_AVATAR_BYTES,
  ALLOWED_MIME_TO_EXT,
  avatarUploadMiddleware,
  saveAvatarFile,
  deleteAvatarFile,
};
