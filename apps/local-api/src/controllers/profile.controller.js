const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { withShopRls } = require('../middleware/authRls');
const { saveAvatarFile, deleteAvatarFile } = require('../utils/avatarUpload');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function extractGrantedPermissions(rolePerms = {}, userPerms = {}, customPerms = {}) {
  const merged = {
    ...(rolePerms || {}),
    ...(userPerms || {}),
    ...(customPerms || {}),
  };
  if (merged.all === true) {
    return ['All Modules (Full Access)'];
  }
  const granted = [];
  for (const [k, v] of Object.entries(merged)) {
    if (v === true) {
      granted.push(k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
    } else if (v && typeof v === 'object') {
      const sub = Object.entries(v)
        .filter(([, sv]) => sv === true)
        .map(([sk]) => sk.replace(/_/g, ' '));
      if (sub.length > 0) {
        granted.push(`${k.toUpperCase()}: ${sub.join(', ')}`);
      }
    }
  }
  return granted;
}

async function getProfile(req, res) {
  const { user_id: userId, shop_id: shopId } = req.user;
  try {
    const profile = await withShopRls(shopId, async (client) => {
      const uRes = await client.query(
        `SELECT u.id, u.shop_id, u.owner_id, u.full_name, u.phone, u.email,
                u.designation, u.profile_photo_url, u.last_login_at,
                u.permissions_json, r.name AS role_name,
                COALESCE(r.permissions, '{}'::jsonb) AS role_perms
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = $1 AND u.shop_id = $2
         LIMIT 1`,
        [userId, shopId]
      );
      if (uRes.rows.length === 0) return null;
      const u = uRes.rows[0];
      const isOwner = u.role_name === 'OWNER';

      const baseProfile = {
        id: u.id,
        name: u.full_name,
        mobile: u.phone,
        email: u.email || '',
        role: isOwner ? 'SHOP_OWNER' : u.role_name,
        raw_role: u.role_name,
        designation: u.designation || (isOwner ? 'Shop Owner' : u.role_name),
        profile_photo_url: u.profile_photo_url || null,
        last_login_at: u.last_login_at || null,
      };

      const shopRes = await client.query(
        `SELECT s.id, s.name, s.code, s.account_type, s.gstin, s.address, s.city, s.state,
                l.plan_type, l.plan_name, l.status AS license_status,
                COALESCE(l.expiry_date, l.trial_ends_at) AS license_expires_at
         FROM shops s
         LEFT JOIN LATERAL (
           SELECT plan_type, plan_name, status, expiry_date, trial_ends_at
           FROM licenses
           WHERE shop_id = s.id
           ORDER BY created_at DESC
           LIMIT 1
         ) l ON TRUE
         WHERE s.id = $1
         LIMIT 1`,
        [shopId]
      );
      const s = shopRes.rows[0] || {};

      if (isOwner) {
        const firmsRes = await client.query(
          `SELECT f.id, COALESCE(f.trade_name, f.legal_name) AS firm_name, f.legal_name,
                  f.gstin, f.gst_registration_type, sfm.is_default
           FROM shop_firm_map sfm
           JOIN firms f ON f.id = sfm.firm_id
           WHERE sfm.shop_id = $1 AND COALESCE(f.is_active, TRUE) = TRUE
           ORDER BY sfm.is_default DESC, f.created_at ASC`,
          [shopId]
        );
        return {
          ...baseProfile,
          shop: {
            id: s.id,
            name: s.name,
            code: s.code,
            registration_type: s.account_type || 'REGISTERED',
            license_status: s.license_status || 'ACTIVE',
            license_plan: s.plan_type || s.plan_name || 'TRIAL_7D',
            license_expires_at: s.license_expires_at || null,
            gstin: s.gstin || '',
            address: s.address || '',
            city: s.city || '',
            state: s.state || '',
          },
          firms: firmsRes.rows,
        };
      }

      // Staff / Operator View
      const attRes = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'PRESENT')::int AS present_days,
           COUNT(*) FILTER (WHERE status = 'ABSENT')::int AS absent_days,
           COUNT(*) FILTER (WHERE status = 'HALF_DAY')::int AS half_days,
           COUNT(*) FILTER (WHERE status = 'LEAVE')::int AS leave_days
         FROM staff_attendance
         WHERE shop_id = $1 AND user_id = $2
           AND attendance_date >= DATE_TRUNC('month', CURRENT_DATE)::date`,
        [shopId, userId]
      );

      return {
        ...baseProfile,
        shop: {
          id: s.id,
          name: s.name,
          code: s.code,
          city: s.city || '',
        },
        granted_permissions: extractGrantedPermissions(u.role_perms, u.permissions_json, {}),
        attendance_summary: attRes.rows[0] || {
          present_days: 0,
          absent_days: 0,
          half_days: 0,
          leave_days: 0,
        },
      };
    });

    if (!profile) return res.status(404).json({ error: 'User profile not found' });
    return res.json({ profile });
  } catch (err) {
    console.error('getProfile error:', err);
    return res.status(500).json({ error: 'Failed to load profile' });
  }
}

async function updateProfile(req, res) {
  const { user_id: userId, shop_id: shopId, owner_id: ownerId, role } = req.user;
  const { name, email } = req.body || {};

  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (!cleanName) {
    return res.status(400).json({ error: 'Name is required' });
  }
  if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE users
         SET full_name = $1,
             email = NULLIF($2, ''),
             updated_at = NOW()
         WHERE id = $3 AND shop_id = $4
         RETURNING id, full_name AS name, phone AS mobile, email, profile_photo_url`,
        [cleanName, cleanEmail, userId, shopId]
      );
      if (r.rows.length === 0) return null;

      if (role === 'OWNER' && ownerId) {
        await client.query(
          `UPDATE owners
           SET full_name = $1,
               email = COALESCE(NULLIF($2, ''), email),
               updated_at = NOW()
           WHERE id = $3`,
          [cleanName, cleanEmail, ownerId]
        );
        if (cleanEmail) {
          await client.query(
            `UPDATE shops SET owner_email = $1, updated_at = NOW() WHERE id = $2`,
            [cleanEmail, shopId]
          );
        }
      }
      return r.rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'User not found' });
    return res.json({ profile: updated });
  } catch (err) {
    console.error('updateProfile error:', err);
    return res.status(500).json({ error: 'Failed to update profile' });
  }
}

async function uploadProfilePhoto(req, res) {
  const { user_id: userId, shop_id: shopId, role } = req.user;
  if (!req.file) {
    return res.status(400).json({ error: 'Please select an image file (JPG, PNG, or WEBP, max 2 MB).' });
  }

  try {
    const photoUrl = await withShopRls(shopId, async (client) => {
      const cur = await client.query(
        `SELECT profile_photo_url FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [userId, shopId]
      );
      if (cur.rows.length === 0) return null;

      const savedUrl = saveAvatarFile({
        rolePrefix: role === 'OWNER' ? 'owner' : 'staff',
        entityId: userId,
        buffer: req.file.buffer,
        mimeType: req.file.mimetype,
        previousPhotoUrl: cur.rows[0].profile_photo_url,
      });

      await client.query(
        `UPDATE users SET profile_photo_url = $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
        [savedUrl, userId, shopId]
      );
      return savedUrl;
    });

    if (!photoUrl) return res.status(404).json({ error: 'User not found' });
    return res.json({ profile_photo_url: photoUrl });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('uploadProfilePhoto error:', err);
    return res.status(500).json({ error: 'Failed to upload profile photo' });
  }
}

async function removeProfilePhoto(req, res) {
  const { user_id: userId, shop_id: shopId } = req.user;
  try {
    await withShopRls(shopId, async (client) => {
      const cur = await client.query(
        `SELECT profile_photo_url FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [userId, shopId]
      );
      if (cur.rows[0]?.profile_photo_url) {
        deleteAvatarFile(cur.rows[0].profile_photo_url);
      }
      await client.query(
        `UPDATE users SET profile_photo_url = NULL, updated_at = NOW() WHERE id = $1 AND shop_id = $2`,
        [userId, shopId]
      );
    });
    return res.json({ success: true, profile_photo_url: null });
  } catch (err) {
    console.error('removeProfilePhoto error:', err);
    return res.status(500).json({ error: 'Failed to remove profile photo' });
  }
}

async function changePassword(req, res) {
  const { user_id: userId, shop_id: shopId, owner_id: ownerId, role } = req.user;
  const { current_password, new_password } = req.body || {};

  if (!current_password || !new_password || String(new_password).length < 6) {
    return res.status(400).json({
      error: 'Current password and new password (minimum 6 characters) are required.',
    });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const uRes = await client.query(
        `SELECT id, full_name, password_hash FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [userId, shopId]
      );
      if (uRes.rows.length === 0) {
        const err = new Error('User not found');
        err.statusCode = 404;
        throw err;
      }
      const user = uRes.rows[0];
      const matches = await bcrypt.compare(String(current_password), user.password_hash);
      if (!matches) {
        const err = new Error('Current password is incorrect.');
        err.statusCode = 400;
        throw err;
      }

      const newHash = await bcrypt.hash(String(new_password), 10);
      await client.query(
        `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
        [newHash, userId, shopId]
      );
      if (role === 'OWNER' && ownerId) {
        await client.query(
          `UPDATE owners SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
          [newHash, ownerId]
        );
      }
      await client.query(
        `INSERT INTO audit_logs (
           id, shop_id, user_id, user_name_snapshot, module_name, action_type, record_id, new_value_json, ip_address
         )
         VALUES ($1, $2, $3, $4, 'PROFILE', 'PASSWORD_CHANGED', $3, $5::jsonb, $6)`,
        [
          crypto.randomUUID(),
          shopId,
          userId,
          user.full_name || 'User',
          JSON.stringify({ self_service: true }),
          req.ip || '127.0.0.1',
        ]
      );
      return { success: true };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('changePassword error:', err);
    return res.status(500).json({ error: 'Failed to change password' });
  }
}

module.exports = {
  getProfile,
  updateProfile,
  uploadProfilePhoto,
  removeProfilePhoto,
  changePassword,
};
