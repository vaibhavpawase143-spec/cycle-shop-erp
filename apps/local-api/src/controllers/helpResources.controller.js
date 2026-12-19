const fs = require('fs');
const path = require('path');
const { withShopRls } = require('../middleware/authRls');
const { CURRENT_VERSION } = require('../services/autoUpdater.service');
const { safeUnlinkUploadedVideo } = require('../utils/helpVideoUpload');
const { getHelpVideosDir } = require('../config/paths');

const MODULE_IDS = [1, 2, 3, 4, 5, 6, 7];
const LANGUAGES = ['en', 'mr'];
const MANAGE_ROLES = new Set(['OWNER', 'MANAGER', 'ADMIN']);

function resolveUserManualPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'docs', 'CyclePro_ERP_User_Manual.pdf') : null,
    path.resolve(__dirname, '../../../../docs/CyclePro_ERP_User_Manual.pdf'),
    path.resolve(process.cwd(), 'docs/CyclePro_ERP_User_Manual.pdf'),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function resolveBundledHelpVideosDir() {
  const candidates = [
    path.resolve(__dirname, '../../../desktop-ui/public/videos/help'),
    path.resolve(__dirname, '../../../desktop-ui/dist/videos/help'),
    process.resourcesPath ? path.join(process.resourcesPath, 'videos', 'help') : null,
  ].filter(Boolean);
  return candidates.find((dir) => fs.existsSync(dir)) || candidates[0];
}

function resolveBundledVideoFor(moduleId, lang) {
  const dir = resolveBundledHelpVideosDir();
  if (!dir || !fs.existsSync(dir)) return null;
  for (const ext of ['mp4', 'webm', 'ogg']) {
    const filename = `module-${moduleId}-${lang}.${ext}`;
    const full = path.join(dir, filename);
    if (fs.existsSync(full)) {
      const stat = fs.statSync(full);
      return {
        url: `/bundled-help-videos/${filename}`,
        source_type: 'BUNDLED',
        is_custom: false,
        filename,
        file_size_bytes: stat.size,
      };
    }
  }
  return null;
}

function normalizeLanguage(raw) {
  return String(raw || '').trim().toLowerCase() === 'mr' ? 'mr' : 'en';
}

function parseModuleId(raw) {
  const num = Number(raw);
  return Number.isInteger(num) && num >= 1 && num <= 7 ? num : null;
}

function canManageHelpVideos(user) {
  return MANAGE_ROLES.has(String(user?.role || '').toUpperCase());
}

function buildModuleLanguageEntry(num, lang, dbRow) {
  if (dbRow?.video_url) {
    const rawUrl = String(dbRow.video_url).trim();
    if (rawUrl.startsWith('/uploads/help-videos/')) {
      const diskPath = path.join(getHelpVideosDir(), path.basename(rawUrl));
      if (!fs.existsSync(diskPath)) {
        const bundledFallback = resolveBundledVideoFor(num, lang);
        if (bundledFallback) return bundledFallback;
        return {
          url: null,
          source_type: 'MISSING',
          is_custom: false,
          filename: dbRow.original_filename || path.basename(rawUrl),
          file_size_bytes: null,
          missing_file: rawUrl,
        };
      }
    }
    return {
      url: rawUrl,
      source_type: dbRow.source_type || 'UPLOAD',
      is_custom: true,
      filename: dbRow.original_filename || null,
      file_size_bytes: dbRow.file_size_bytes ? Number(dbRow.file_size_bytes) : null,
      updated_at: dbRow.updated_at || null,
    };
  }

  const langEnvKey = `DEMO_VIDEO_${num}_${lang.toUpperCase()}_URL`;
  const sharedEnvKey = `DEMO_VIDEO_${num}_URL`;
  const envUrl = String(process.env[langEnvKey] || process.env[sharedEnvKey] || '').trim();
  if (envUrl) {
    return {
      url: envUrl,
      source_type: 'ENV',
      is_custom: false,
      filename: null,
      file_size_bytes: null,
    };
  }

  const bundled = resolveBundledVideoFor(num, lang);
  if (bundled) {
    return bundled;
  }

  return {
    url: null,
    source_type: 'NONE',
    is_custom: false,
    filename: null,
    file_size_bytes: null,
  };
}

async function getHelpResources(req, res) {
  try {
    const requestedLang = normalizeLanguage(req.query?.lang);
    const manualPath = resolveUserManualPath();

    let rows = [];
    if (req.user?.shop_id) {
      rows = await withShopRls(req.user.shop_id, async (client) => {
        const result = await client.query(
          `SELECT module_id, language, video_url, source_type, original_filename, file_size_bytes, mime_type, updated_at
           FROM help_guide_videos
           ORDER BY module_id ASC, language ASC`
        );
        return result.rows;
      });
    }

    const dbMap = new Map();
    for (const row of rows) {
      dbMap.set(`${row.module_id}:${row.language}`, row);
    }

    const videos = MODULE_IDS.map((num) => {
      const enEntry = buildModuleLanguageEntry(num, 'en', dbMap.get(`${num}:en`));
      const mrEntry = buildModuleLanguageEntry(num, 'mr', dbMap.get(`${num}:mr`));
      const activeEntry = requestedLang === 'mr' ? (mrEntry.url ? mrEntry : enEntry) : (enEntry.url ? enEntry : mrEntry);
      return {
        id: num,
        env_key: `DEMO_VIDEO_${num}_URL`,
        video_url: activeEntry.url,
        video_url_en: enEntry.url,
        video_url_mr: mrEntry.url,
        videos_by_lang: {
          en: enEntry,
          mr: mrEntry,
        },
      };
    });

    return res.json({
      brand: 'Tech Vision',
      product: 'CyclePro ERP',
      version: CURRENT_VERSION,
      requested_language: requestedLang,
      can_manage: canManageHelpVideos(req.user),
      manual_available: Boolean(manualPath),
      manual_endpoint: '/api/system/user-manual',
      videos,
      support: {
        phone: process.env.SUPPORT_PHONE || '+91 96993 53648, +91 96042 31760, +91 76660 84107',
        whatsapp: process.env.SUPPORT_WHATSAPP || '+91 96993 53648, +91 96042 31760, +91 76660 84107',
        phones: ['+91 96993 53648', '+91 96042 31760', '+91 76660 84107'],
        email: process.env.SUPPORT_EMAIL || 'admin@cyclepro.in',
      },
    });
  } catch (err) {
    console.error('getHelpResources error:', err);
    return res.status(500).json({ error: 'Failed to load help resources' });
  }
}

async function uploadHelpVideo(req, res) {
  const uploadedFilePath = req.file?.path;
  try {
    if (!canManageHelpVideos(req.user)) {
      if (uploadedFilePath && fs.existsSync(uploadedFilePath)) fs.unlinkSync(uploadedFilePath);
      return res.status(403).json({ error: 'Only Owner, Manager, or Admin can upload help videos.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Please select an MP4, WEBM, OGG, or MOV video file.' });
    }

    const moduleId = parseModuleId(req.body?.module_id);
    if (!moduleId) {
      if (uploadedFilePath && fs.existsSync(uploadedFilePath)) fs.unlinkSync(uploadedFilePath);
      return res.status(400).json({ error: 'Invalid module_id. Expected integer 1 to 7.' });
    }
    const language = normalizeLanguage(req.body?.language);
    const videoUrl = `/uploads/help-videos/${req.file.filename}`;

    const saved = await withShopRls(req.user.shop_id, async (client) => {
      const existing = await client.query(
        `SELECT video_url FROM help_guide_videos WHERE shop_id = $1 AND module_id = $2 AND language = $3 LIMIT 1`,
        [req.user.shop_id, moduleId, language]
      );
      const prevUrl = existing.rows[0]?.video_url || null;

      const upsert = await client.query(
        `INSERT INTO help_guide_videos
           (shop_id, module_id, language, video_url, source_type, original_filename, file_size_bytes, mime_type, uploaded_by, updated_at)
         VALUES ($1, $2, $3, $4, 'UPLOAD', $5, $6, $7, $8, NOW())
         ON CONFLICT (shop_id, module_id, language)
         DO UPDATE SET
           video_url = EXCLUDED.video_url,
           source_type = 'UPLOAD',
           original_filename = EXCLUDED.original_filename,
           file_size_bytes = EXCLUDED.file_size_bytes,
           mime_type = EXCLUDED.mime_type,
           uploaded_by = EXCLUDED.uploaded_by,
           updated_at = NOW()
         RETURNING module_id, language, video_url, source_type, original_filename, file_size_bytes, updated_at`,
        [
          req.user.shop_id,
          moduleId,
          language,
          videoUrl,
          req.file.originalname || req.file.filename,
          req.file.size || null,
          req.file.mimetype || null,
          req.user.user_id || req.user.id || null,
        ]
      );

      return { row: upsert.rows[0], prevUrl };
    });

    if (saved.prevUrl && saved.prevUrl !== videoUrl) {
      safeUnlinkUploadedVideo(saved.prevUrl);
    }

    return res.status(201).json({
      message: `Uploaded ${language === 'mr' ? 'Marathi' : 'English'} video for module ${moduleId}.`,
      video: saved.row,
    });
  } catch (err) {
    if (uploadedFilePath && fs.existsSync(uploadedFilePath)) {
      try { fs.unlinkSync(uploadedFilePath); } catch { /* ignore */ }
    }
    console.error('uploadHelpVideo error:', err);
    return res.status(500).json({ error: 'Failed to save uploaded help video.' });
  }
}

async function saveHelpVideoLink(req, res) {
  try {
    if (!canManageHelpVideos(req.user)) {
      return res.status(403).json({ error: 'Only Owner, Manager, or Admin can attach help videos.' });
    }
    const moduleId = parseModuleId(req.body?.module_id);
    if (!moduleId) {
      return res.status(400).json({ error: 'Invalid module_id. Expected integer 1 to 7.' });
    }
    const language = normalizeLanguage(req.body?.language);
    const videoUrl = String(req.body?.video_url || '').trim();
    if (!videoUrl || !/^https?:\/\/|^\/uploads\//i.test(videoUrl)) {
      return res.status(400).json({ error: 'Please provide a valid http(s):// video URL (YouTube, Google Drive, or MP4 link).' });
    }

    const saved = await withShopRls(req.user.shop_id, async (client) => {
      const existing = await client.query(
        `SELECT video_url FROM help_guide_videos WHERE shop_id = $1 AND module_id = $2 AND language = $3 LIMIT 1`,
        [req.user.shop_id, moduleId, language]
      );
      const prevUrl = existing.rows[0]?.video_url || null;

      const upsert = await client.query(
        `INSERT INTO help_guide_videos
           (shop_id, module_id, language, video_url, source_type, original_filename, file_size_bytes, mime_type, uploaded_by, updated_at)
         VALUES ($1, $2, $3, $4, 'URL', NULL, NULL, NULL, $5, NOW())
         ON CONFLICT (shop_id, module_id, language)
         DO UPDATE SET
           video_url = EXCLUDED.video_url,
           source_type = 'URL',
           original_filename = NULL,
           file_size_bytes = NULL,
           mime_type = NULL,
           uploaded_by = EXCLUDED.uploaded_by,
           updated_at = NOW()
         RETURNING module_id, language, video_url, source_type, updated_at`,
        [
          req.user.shop_id,
          moduleId,
          language,
          videoUrl,
          req.user.user_id || req.user.id || null,
        ]
      );

      return { row: upsert.rows[0], prevUrl };
    });

    if (saved.prevUrl && saved.prevUrl !== videoUrl) {
      safeUnlinkUploadedVideo(saved.prevUrl);
    }

    return res.json({
      message: `Saved ${language === 'mr' ? 'Marathi' : 'English'} video link for module ${moduleId}.`,
      video: saved.row,
    });
  } catch (err) {
    console.error('saveHelpVideoLink error:', err);
    return res.status(500).json({ error: 'Failed to save help video link.' });
  }
}

async function deleteHelpVideo(req, res) {
  try {
    if (!canManageHelpVideos(req.user)) {
      return res.status(403).json({ error: 'Only Owner, Manager, or Admin can reset help videos.' });
    }
    const moduleId = parseModuleId(req.params?.moduleId);
    const language = normalizeLanguage(req.params?.lang);
    if (!moduleId || !LANGUAGES.includes(language)) {
      return res.status(400).json({ error: 'Invalid moduleId or language.' });
    }

    const removed = await withShopRls(req.user.shop_id, async (client) => {
      const del = await client.query(
        `DELETE FROM help_guide_videos
         WHERE shop_id = $1 AND module_id = $2 AND language = $3
         RETURNING video_url`,
        [req.user.shop_id, moduleId, language]
      );
      return del.rows[0]?.video_url || null;
    });

    if (removed) {
      safeUnlinkUploadedVideo(removed);
    }

    return res.json({
      message: `Reset ${language === 'mr' ? 'Marathi' : 'English'} video for module ${moduleId} to default.`,
      had_custom: Boolean(removed),
    });
  } catch (err) {
    console.error('deleteHelpVideo error:', err);
    return res.status(500).json({ error: 'Failed to remove custom help video.' });
  }
}

function getUserManual(_req, res) {
  const manualPath = resolveUserManualPath();
  if (!manualPath) {
    return res.status(404).json({ error: 'User manual PDF not found' });
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="CyclePro_ERP_User_Manual.pdf"');
  return res.sendFile(manualPath);
}

module.exports = {
  resolveBundledHelpVideosDir,
  getHelpResources,
  uploadHelpVideo,
  saveHelpVideoLink,
  deleteHelpVideo,
  getUserManual,
};
