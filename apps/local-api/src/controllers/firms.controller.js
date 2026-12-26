const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { withShopRls } = require('../middleware/authRls');
const { JWT_SECRET } = require('../utils/jwtConfig');

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATE_CODE_MAP = {
  'Andhra Pradesh': '37',
  'Arunachal Pradesh': '12',
  Assam: '18',
  Bihar: '10',
  Chhattisgarh: '22',
  Delhi: '07',
  Goa: '30',
  Gujarat: '24',
  Haryana: '06',
  'Himachal Pradesh': '02',
  Jharkhand: '20',
  Karnataka: '29',
  Kerala: '32',
  'Madhya Pradesh': '23',
  Maharashtra: '27',
  Manipur: '14',
  Meghalaya: '17',
  Mizoram: '15',
  Nagaland: '13',
  Odisha: '21',
  Punjab: '03',
  Rajasthan: '08',
  Sikkim: '11',
  'Tamil Nadu': '33',
  Telangana: '36',
  Tripura: '16',
  'Uttar Pradesh': '09',
  Uttarakhand: '05',
  'West Bengal': '19',
};

function normalizeGstType(input) {
  const val = String(input || 'REGULAR').trim().toUpperCase();
  if (val === 'COMPOSITION') return 'COMPOSITION';
  if (val === 'NON_GST' || val === 'NON-GST') return 'NON_GST';
  return 'REGULAR';
}

function signAuthToken({ userId, ownerId, shopId, firmId, role }) {
  return jwt.sign(
    {
      user_id: userId,
      owner_id: ownerId,
      shop_id: shopId,
      shopId,
      firm_id: firmId,
      role,
    },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
  );
}

async function listFirms(req, res) {
  const { shop_id: shopId, owner_id: ownerId, firm_id: activeFirmId } = req.user;

  try {
    const data = await withShopRls(shopId, async (client) => {
      const mappedRes = await client.query(
        `SELECT f.*, sfm.is_default AS map_is_default
         FROM shop_firm_map sfm
         JOIN firms f ON f.id = sfm.firm_id
         WHERE sfm.shop_id = $1
         ORDER BY sfm.is_default DESC, f.created_at ASC`,
        [shopId]
      );

      let ownerFirms = [];
      if (ownerId) {
        const ownerRes = await client.query(
          `SELECT f.*,
                  EXISTS(
                    SELECT 1 FROM shop_firm_map sfm
                    WHERE sfm.shop_id = $1 AND sfm.firm_id = f.id
                  ) AS is_mapped_to_shop
           FROM firms f
           WHERE f.owner_id = $2
           ORDER BY f.created_at ASC`,
          [shopId, ownerId]
        );
        ownerFirms = ownerRes.rows;
      } else {
        ownerFirms = mappedRes.rows.map((f) => ({ ...f, is_mapped_to_shop: true }));
      }

      return {
        active_firm_id: activeFirmId || mappedRes.rows[0]?.id || null,
        firms: mappedRes.rows,
        owner_firms: ownerFirms,
      };
    });

    return res.json(data);
  } catch (err) {
    console.error('listFirms error:', err);
    return res.status(500).json({ error: 'Failed to load firms' });
  }
}

async function createFirm(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  const {
    legal_name,
    trade_name,
    gst_registration_type = 'REGULAR',
    gstin = '',
    pan = '',
    pan_number = '',
    aadhar_number = '',
    msme_udyam_no = '',
    state = 'Maharashtra',
    address = '',
    bank_name = '',
    account_no = '',
    ifsc_code = '',
    upi_id = '',
    invoice_prefix_retail = 'RET-',
    invoice_prefix_wholesale = 'WHL-',
    purchase_prefix = 'PUR-',
    jurisdiction_city = '',
    stamp_url = '',
    is_default = false,
  } = req.body || {};

  const cleanLegalName = String(legal_name || '').trim();
  const cleanTradeName = String(trade_name || cleanLegalName).trim();
  const cleanState = String(state || 'Maharashtra').trim();
  const cleanGstin = String(gstin || '').trim().toUpperCase();
  const gstType = normalizeGstType(gst_registration_type);

  if (!cleanLegalName) {
    return res.status(400).json({ error: 'Legal name is required' });
  }
  if (gstType !== 'NON_GST' && (!cleanGstin || !GSTIN_REGEX.test(cleanGstin))) {
    return res.status(400).json({ error: 'Valid 15-character GSTIN is required for Regular/Composition GST' });
  }
  if (!ownerId) {
    return res.status(400).json({ error: 'Owner context is required to create a firm' });
  }

  const cleanPan = String(pan_number || pan || '').trim().toUpperCase() || null;
  const cleanAadhar = String(aadhar_number || '').replace(/\s+/g, '') || null;
  if (cleanPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
    return res.status(400).json({ error: 'Invalid 10-character PAN format' });
  }
  if (cleanAadhar && !/^\d{12}$/.test(cleanAadhar)) {
    return res.status(400).json({ error: 'Invalid 12-digit Aadhar number format' });
  }

  const firmId = crypto.randomUUID();
  const stateCode = STATE_CODE_MAP[cleanState] || '27';
  const storedGstin = gstType === 'NON_GST' ? null : cleanGstin;

  try {
    const createdFirm = await withShopRls(shopId, async (client) => {
      if (is_default) {
        await client.query(
          `UPDATE shop_firm_map SET is_default = FALSE WHERE shop_id = $1`,
          [shopId]
        );
      }

      const firmRes = await client.query(
        `INSERT INTO firms (
           id, owner_id, legal_name, trade_name, gst_registration_type, gstin, pan, pan_number, aadhar_number,
           msme_udyam_no, state, state_code, address,
           bank_name, account_no, ifsc_code, upi_id,
           invoice_prefix_retail, invoice_prefix_wholesale, purchase_prefix,
           jurisdiction_city, stamp_url, is_default
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $7, $8,
           $9, $10, $11, $12,
           $13, $14, $15, $16,
           $17, $18, $19,
           $20, $21, $22
         )
         RETURNING *`,
        [
          firmId,
          ownerId,
          cleanLegalName,
          cleanTradeName,
          gstType,
          storedGstin,
          cleanPan,
          cleanAadhar,
          String(msme_udyam_no || '').trim().toUpperCase() || null,
          cleanState,
          stateCode,
          String(address || cleanState).trim(),
          String(bank_name || '').trim() || null,
          String(account_no || '').trim() || null,
          String(ifsc_code || '').trim().toUpperCase() || null,
          String(upi_id || '').trim() || null,
          String(invoice_prefix_retail || 'RET-').trim(),
          String(invoice_prefix_wholesale || 'WHL-').trim(),
          String(purchase_prefix || 'PUR-').trim(),
          String(jurisdiction_city || '').trim() || null,
          String(stamp_url || '').trim() || null,
          Boolean(is_default),
        ]
      );
      const firm = firmRes.rows[0];

      await client.query(
        `INSERT INTO shop_firm_map (id, shop_id, firm_id, is_default)
         VALUES ($1, $2, $3, $4)`,
        [crypto.randomUUID(), shopId, firmId, Boolean(is_default)]
      );

      // Default cash counter for the new firm
      await client.query(
        `INSERT INTO accounts (id, shop_id, firm_id, name, account_name, account_type, opening_balance, current_balance, is_default)
         VALUES ($1, $2, $3, 'Main Cash Counter', 'Main Cash Counter', 'CASH', 0, 0, TRUE)
         ON CONFLICT (shop_id, firm_id, name) DO NOTHING`,
        [crypto.randomUUID(), shopId, firmId]
      );

      await client.query(
        `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
         VALUES ($1, $2, 'firms', $3, 'INSERT', $4::jsonb, 'PENDING')`,
        [crypto.randomUUID(), shopId, firmId, JSON.stringify(firm)]
      );

      return firm;
    });

    return res.status(201).json({ firm: createdFirm });
  } catch (err) {
    console.error('createFirm error:', err);
    return res.status(500).json({ error: 'Failed to create firm' });
  }
}

async function updateFirm(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  const { id } = req.params;
  const body = req.body || {};

  try {
    const updatedFirm = await withShopRls(shopId, async (client) => {
      const existingRes = await client.query(
        `SELECT f.*
         FROM firms f
         LEFT JOIN shop_firm_map sfm ON sfm.firm_id = f.id AND sfm.shop_id = $2
         WHERE f.id = $1 AND (f.owner_id = $3 OR sfm.shop_id = $2)
         LIMIT 1`,
        [id, shopId, ownerId || null]
      );

      if (existingRes.rows.length === 0) {
        return null;
      }

      const current = existingRes.rows[0];
      const nextGstType = body.gst_registration_type
        ? normalizeGstType(body.gst_registration_type)
        : current.gst_registration_type;
      const nextGstinRaw =
        body.gstin !== undefined ? String(body.gstin || '').trim().toUpperCase() : current.gstin || '';

      if (nextGstType !== 'NON_GST' && (!nextGstinRaw || !GSTIN_REGEX.test(nextGstinRaw))) {
        const err = new Error('Valid 15-character GSTIN is required for Regular/Composition GST');
        err.statusCode = 400;
        throw err;
      }

      const nextState = body.state !== undefined ? String(body.state).trim() : current.state;
      const nextStateCode = STATE_CODE_MAP[nextState] || current.state_code;

      const nextPan =
        body.pan_number !== undefined
          ? String(body.pan_number || '').trim().toUpperCase() || null
          : body.pan !== undefined
            ? String(body.pan || '').trim().toUpperCase() || null
            : current.pan_number || current.pan;
      const nextAadhar =
        body.aadhar_number !== undefined
          ? String(body.aadhar_number || '').replace(/\s+/g, '') || null
          : current.aadhar_number;

      const updateRes = await client.query(
        `UPDATE firms
         SET legal_name = $1,
             trade_name = $2,
             gst_registration_type = $3,
             gstin = $4,
             pan = $5,
             pan_number = $5,
             aadhar_number = $6,
             msme_udyam_no = $7,
             state = $8,
             state_code = $9,
             address = $10,
             bank_name = $11,
             account_no = $12,
             ifsc_code = $13,
             upi_id = $14,
             invoice_prefix_retail = $15,
             invoice_prefix_wholesale = $16,
             purchase_prefix = $17,
             jurisdiction_city = $18,
             stamp_url = $19,
             updated_at = NOW()
         WHERE id = $20
         RETURNING *`,
        [
          body.legal_name !== undefined ? String(body.legal_name).trim() : current.legal_name,
          body.trade_name !== undefined ? String(body.trade_name).trim() : current.trade_name,
          nextGstType,
          nextGstType === 'NON_GST' ? null : nextGstinRaw,
          nextPan,
          nextAadhar,
          body.msme_udyam_no !== undefined
            ? String(body.msme_udyam_no || '').trim().toUpperCase() || null
            : current.msme_udyam_no,
          nextState,
          nextStateCode,
          body.address !== undefined ? String(body.address).trim() : current.address,
          body.bank_name !== undefined ? String(body.bank_name || '').trim() || null : current.bank_name,
          body.account_no !== undefined ? String(body.account_no || '').trim() || null : current.account_no,
          body.ifsc_code !== undefined
            ? String(body.ifsc_code || '').trim().toUpperCase() || null
            : current.ifsc_code,
          body.upi_id !== undefined ? String(body.upi_id || '').trim() || null : current.upi_id,
          body.invoice_prefix_retail !== undefined
            ? String(body.invoice_prefix_retail || 'RET-').trim()
            : current.invoice_prefix_retail,
          body.invoice_prefix_wholesale !== undefined
            ? String(body.invoice_prefix_wholesale || 'WHL-').trim()
            : current.invoice_prefix_wholesale,
          body.purchase_prefix !== undefined
            ? String(body.purchase_prefix || 'PUR-').trim()
            : current.purchase_prefix,
          body.jurisdiction_city !== undefined
            ? String(body.jurisdiction_city || '').trim() || null
            : current.jurisdiction_city,
          body.stamp_url !== undefined ? String(body.stamp_url || '').trim() || null : current.stamp_url,
          id,
        ]
      );

      const updated = updateRes.rows[0];

      const defaultMapRes = await client.query(
        `SELECT is_default FROM shop_firm_map WHERE shop_id = $1 AND firm_id = $2 LIMIT 1`,
        [shopId, id]
      );
      if (defaultMapRes.rows[0]?.is_default && updated.legal_name) {
        await client.query(
          `UPDATE shops
           SET name = $1,
               legal_name = $1,
               updated_at = NOW()
           WHERE id = $2
             AND LOWER(TRIM(COALESCE(name, ''))) IN ('', 'demo', 'demo cycle works', 'demo cycle mart')`,
          [updated.legal_name, shopId]
        );
      }

      await client.query(
        `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
         VALUES ($1, $2, 'firms', $3, 'UPDATE', $4::jsonb, 'PENDING')`,
        [crypto.randomUUID(), shopId, id, JSON.stringify(updated)]
      );

      return updated;
    });

    if (!updatedFirm) {
      return res.status(404).json({ error: 'Firm not found' });
    }
    return res.json({ firm: updatedFirm });
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error('updateFirm error:', err);
    return res.status(500).json({ error: 'Failed to update firm' });
  }
}

async function switchFirm(req, res) {
  const { user_id: userId, owner_id: ownerId, shop_id: shopId, role } = req.user;
  const firmId = String(req.body?.firm_id || '').trim();

  if (!firmId) {
    return res.status(400).json({ error: 'firm_id is required' });
  }
  if (!UUID_REGEX.test(firmId)) {
    return res.status(400).json({ error: 'Invalid firm_id format' });
  }

  try {
    const firm = await withShopRls(shopId, async (client) => {
      const mapRes = await client.query(
        `SELECT f.*
         FROM shop_firm_map sfm
         JOIN firms f ON f.id = sfm.firm_id
         WHERE sfm.shop_id = $1 AND sfm.firm_id = $2
         LIMIT 1`,
        [shopId, firmId]
      );
      return mapRes.rows[0] || null;
    });

    if (!firm) {
      return res.status(403).json({ error: 'Firm is not mapped to the active shop' });
    }
    if (firm.is_active === false) {
      return res.status(403).json({ error: 'Selected firm is inactive' });
    }

    const token = signAuthToken({
      userId,
      ownerId,
      shopId,
      firmId: firm.id,
      role,
    });

    return res.json({ token, firm, active_firm_id: firm.id });
  } catch (err) {
    console.error('switchFirm error:', err);
    return res.status(500).json({ error: 'Failed to switch firm' });
  }
}

async function mapFirmToShop(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  const firmId = String(req.body?.firm_id || '').trim();
  const isDefault = Boolean(req.body?.is_default);

  if (!firmId) {
    return res.status(400).json({ error: 'firm_id is required' });
  }

  try {
    await withShopRls(shopId, async (client) => {
      const ownerCheck = await client.query(
        `SELECT id FROM firms WHERE id = $1 AND owner_id = $2 LIMIT 1`,
        [firmId, ownerId]
      );
      if (ownerCheck.rows.length === 0) {
        const err = new Error('Firm not found for this owner');
        err.statusCode = 404;
        throw err;
      }

      if (isDefault) {
        await client.query(`UPDATE shop_firm_map SET is_default = FALSE WHERE shop_id = $1`, [shopId]);
      }

      await client.query(
        `INSERT INTO shop_firm_map (id, shop_id, firm_id, is_default)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (shop_id, firm_id) DO UPDATE SET is_default = EXCLUDED.is_default`,
        [crypto.randomUUID(), shopId, firmId, isDefault]
      );

      await client.query(
        `INSERT INTO accounts (id, shop_id, firm_id, name, account_name, account_type, opening_balance, current_balance, is_default)
         VALUES ($1, $2, $3, 'Main Cash Counter', 'Main Cash Counter', 'CASH', 0, 0, TRUE)
         ON CONFLICT (shop_id, firm_id, name) DO NOTHING`,
        [crypto.randomUUID(), shopId, firmId]
      );

      await client.query(
        `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
         VALUES ($1, $2, 'shop_firm_map', $3, 'INSERT', $4::jsonb, 'PENDING')`,
        [crypto.randomUUID(), shopId, firmId, JSON.stringify({ shopId, firmId, isDefault })]
      );
    });

    return res.json({ success: true });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({ error: err.message });
    }
    console.error('mapFirmToShop error:', err);
    return res.status(500).json({ error: 'Failed to map firm to shop' });
  }
}

async function unmapFirmFromShop(req, res) {
  const { shop_id: shopId, firm_id: activeFirmId } = req.user;
  const { firmId } = req.params;

  if (firmId === activeFirmId) {
    return res.status(400).json({ error: 'Switch to another firm before unlinking the active firm' });
  }

  try {
    await withShopRls(shopId, async (client) => {
      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM shop_firm_map WHERE shop_id = $1`,
        [shopId]
      );
      if ((countRes.rows[0]?.cnt || 0) <= 1) {
        const err = new Error('Cannot unlink the only firm mapped to this shop');
        err.statusCode = 400;
        throw err;
      }

      await client.query(
        `DELETE FROM shop_firm_map WHERE shop_id = $1 AND firm_id = $2`,
        [shopId, firmId]
      );

      await client.query(
        `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
         VALUES ($1, $2, 'shop_firm_map', $3, 'DELETE', $4::jsonb, 'PENDING')`,
        [crypto.randomUUID(), shopId, firmId, JSON.stringify({ shopId, firmId })]
      );
    });

    return res.json({ success: true });
  } catch (err) {
    if (err.statusCode === 400) {
      return res.status(400).json({ error: err.message });
    }
    console.error('unmapFirmFromShop error:', err);
    return res.status(500).json({ error: 'Failed to unlink firm' });
  }
}

module.exports = {
  listFirms,
  createFirm,
  updateFirm,
  switchFirm,
  mapFirmToShop,
  unmapFirmFromShop,
};
