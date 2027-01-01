const crypto = require('crypto');
const ExcelJS = require('exceljs');
const { withShopRls } = require('../middleware/authRls');
const {
  STANDARD_ATTRIBUTES_BY_TYPE,
  parseGearBrake,
  enqueueSync,
  ensureDefaultAttributesWithClient,
  upsertCustomAttributeWithClient,
  seedMasterDefaultsWithClient,
  importMasterCsvWithClient,
  validateMasterCsvWithClient,
  bulkDeactivateMastersWithClient,
  extractTrinityRowsFromWorkbook,
  validateTrinityImportWithClient,
  importTrinityWithClient,
} = require('../services/masters.service');

async function seedDefaults(req, res) {
  const { shop_id: shopId } = req.user;
  const reactivate = Boolean(req.body?.reactivate);
  try {
    const summary = await withShopRls(shopId, async (client) =>
      seedMasterDefaultsWithClient(client, shopId, { reactivate })
    );
    return res.json({
      message: 'Standard Pan-India & International cycle catalog presets loaded.',
      ...summary,
    });
  } catch (err) {
    console.error('seedDefaults error:', err);
    return res.status(500).json({ error: 'Failed to load standard cycle catalog defaults' });
  }
}

async function importCsv(req, res) {
  const { shop_id: shopId } = req.user;
  const { csv_text = '', rows = null } = req.body || {};
  try {
    const summary = await withShopRls(shopId, async (client) =>
      importMasterCsvWithClient(client, shopId, { csvText: csv_text, rows })
    );
    return res.status(201).json({
      message: '7-column cycle master CSV imported successfully.',
      ...summary,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('importCsv error:', err);
    return res.status(500).json({ error: 'Failed to import cycle master CSV' });
  }
}

async function validateCsv(req, res) {
  const { shop_id: shopId } = req.user;
  const { csv_text = '', rows = null } = req.body || {};
  try {
    const summary = await withShopRls(shopId, async (client) =>
      validateMasterCsvWithClient(client, shopId, { csvText: csv_text, rows })
    );
    return res.json(summary);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('validateCsv error:', err);
    return res.status(500).json({ error: 'Failed to validate cycle master CSV' });
  }
}

// ----------------------------------------------------------------------------
// Categories
// ----------------------------------------------------------------------------

async function listCategories(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const categories = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT * FROM categories WHERE shop_id = $1 ORDER BY is_active DESC, name ASC`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ categories });
  } catch (err) {
    console.error('listCategories error:', err);
    return res.status(500).json({ error: 'Failed to load categories' });
  }
}

async function createCategory(req, res) {
  const { shop_id: shopId } = req.user;
  const { name, description = '', is_e_cycle_category = false } = req.body || {};
  const cleanName = String(name || '').trim();
  if (!cleanName) return res.status(400).json({ error: 'Category name is required' });

  const id = crypto.randomUUID();
  try {
    const category = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `INSERT INTO categories (id, shop_id, name, description, is_e_cycle_category, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         RETURNING *`,
        [id, shopId, cleanName, String(description || '').trim() || null, Boolean(is_e_cycle_category)]
      );
      await enqueueSync(client, shopId, 'categories', id, 'INSERT', r.rows[0]);
      return r.rows[0];
    });
    return res.status(201).json({ category });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Category already exists' });
    console.error('createCategory error:', err);
    return res.status(500).json({ error: 'Failed to create category' });
  }
}

async function updateCategory(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { name, description, is_e_cycle_category, is_active } = req.body || {};
  try {
    const category = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE categories
         SET name = COALESCE($1, name),
             description = COALESCE($2, description),
             is_e_cycle_category = COALESCE($3, is_e_cycle_category),
             is_active = COALESCE($4, is_active),
             updated_at = NOW()
         WHERE id = $5 AND shop_id = $6
         RETURNING *`,
        [
          name !== undefined ? String(name).trim() : null,
          description !== undefined ? String(description || '').trim() : null,
          typeof is_e_cycle_category === 'boolean' ? is_e_cycle_category : null,
          typeof is_active === 'boolean' ? is_active : null,
          id,
          shopId,
        ]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'categories', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!category) return res.status(404).json({ error: 'Category not found' });
    return res.json({ category });
  } catch (err) {
    console.error('updateCategory error:', err);
    return res.status(500).json({ error: 'Failed to update category' });
  }
}

async function softDeleteCategory(req, res) {
  req.body = { is_active: false };
  return updateCategory(req, res);
}

// ----------------------------------------------------------------------------
// Companies
// ----------------------------------------------------------------------------

async function listCompanies(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const companies = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT * FROM companies WHERE shop_id = $1 ORDER BY is_active DESC, name ASC`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ companies });
  } catch (err) {
    console.error('listCompanies error:', err);
    return res.status(500).json({ error: 'Failed to load companies' });
  }
}

async function createCompany(req, res) {
  const { shop_id: shopId } = req.user;
  const { name, description = '' } = req.body || {};
  const cleanName = String(name || '').trim();
  if (!cleanName) return res.status(400).json({ error: 'Company name is required' });

  const id = crypto.randomUUID();
  try {
    const company = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `INSERT INTO companies (id, shop_id, name, description, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING *`,
        [id, shopId, cleanName, String(description || '').trim() || null]
      );
      await enqueueSync(client, shopId, 'companies', id, 'INSERT', r.rows[0]);
      return r.rows[0];
    });
    return res.status(201).json({ company });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Company already exists' });
    console.error('createCompany error:', err);
    return res.status(500).json({ error: 'Failed to create company' });
  }
}

async function updateCompany(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { name, description, is_active } = req.body || {};
  try {
    const company = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE companies
         SET name = COALESCE($1, name),
             description = COALESCE($2, description),
             is_active = COALESCE($3, is_active),
             updated_at = NOW()
         WHERE id = $4 AND shop_id = $5
         RETURNING *`,
        [
          name !== undefined ? String(name).trim() : null,
          description !== undefined ? String(description || '').trim() : null,
          typeof is_active === 'boolean' ? is_active : null,
          id,
          shopId,
        ]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'companies', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!company) return res.status(404).json({ error: 'Company not found' });
    return res.json({ company });
  } catch (err) {
    console.error('updateCompany error:', err);
    return res.status(500).json({ error: 'Failed to update company' });
  }
}

async function softDeleteCompany(req, res) {
  req.body = { is_active: false };
  return updateCompany(req, res);
}

// ----------------------------------------------------------------------------
// Brands
// ----------------------------------------------------------------------------

async function listBrands(req, res) {
  const { shop_id: shopId } = req.user;
  const companyId = req.query.company_id || null;
  try {
    const brands = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT b.*, c.name AS company_name
         FROM brands b
         JOIN companies c ON c.id = b.company_id
         WHERE b.shop_id = $1 AND ($2::uuid IS NULL OR b.company_id = $2::uuid)
         ORDER BY b.is_active DESC, b.name ASC`,
        [shopId, companyId]
      );
      return r.rows;
    });
    return res.json({ brands });
  } catch (err) {
    console.error('listBrands error:', err);
    return res.status(500).json({ error: 'Failed to load brands' });
  }
}

async function createBrand(req, res) {
  const { shop_id: shopId } = req.user;
  const { company_id, new_company_name = '', name, description = '' } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanNewCompany = String(new_company_name || '').trim();
  if ((!company_id && !cleanNewCompany) || !cleanName) {
    return res.status(400).json({ error: 'company_id (or new_company_name) and brand name are required' });
  }

  const id = crypto.randomUUID();
  try {
    const result = await withShopRls(shopId, async (client) => {
      let resolvedCompanyId = company_id || null;
      let createdCompany = null;

      if (cleanNewCompany) {
        const existingComp = await client.query(
          `SELECT * FROM companies WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
          [shopId, cleanNewCompany]
        );
        if (existingComp.rows.length > 0) {
          resolvedCompanyId = existingComp.rows[0].id;
        } else {
          const newCompId = crypto.randomUUID();
          const compRes = await client.query(
            `INSERT INTO companies (id, shop_id, name, is_active)
             VALUES ($1, $2, $3, TRUE)
             RETURNING *`,
            [newCompId, shopId, cleanNewCompany]
          );
          createdCompany = compRes.rows[0];
          resolvedCompanyId = createdCompany.id;
          await enqueueSync(client, shopId, 'companies', resolvedCompanyId, 'INSERT', createdCompany);
        }
      }

      const r = await client.query(
        `INSERT INTO brands (id, shop_id, company_id, name, description, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         RETURNING *`,
        [id, shopId, resolvedCompanyId, cleanName, String(description || '').trim() || null]
      );
      await enqueueSync(client, shopId, 'brands', id, 'INSERT', r.rows[0]);
      return { brand: r.rows[0], company: createdCompany };
    });
    return res.status(201).json(result);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Brand already exists for this company' });
    console.error('createBrand error:', err);
    return res.status(500).json({ error: 'Failed to create brand' });
  }
}

async function updateBrand(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { company_id, name, description, is_active } = req.body || {};
  try {
    const brand = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE brands
         SET company_id = COALESCE($1, company_id),
             name = COALESCE($2, name),
             description = COALESCE($3, description),
             is_active = COALESCE($4, is_active),
             updated_at = NOW()
         WHERE id = $5 AND shop_id = $6
         RETURNING *`,
        [
          company_id || null,
          name !== undefined ? String(name).trim() : null,
          description !== undefined ? String(description || '').trim() : null,
          typeof is_active === 'boolean' ? is_active : null,
          id,
          shopId,
        ]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'brands', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!brand) return res.status(404).json({ error: 'Brand not found' });
    return res.json({ brand });
  } catch (err) {
    console.error('updateBrand error:', err);
    return res.status(500).json({ error: 'Failed to update brand' });
  }
}

async function softDeleteBrand(req, res) {
  req.body = { is_active: false };
  return updateBrand(req, res);
}

// ----------------------------------------------------------------------------
// Cycle Models (Complete Bicycles & E-Cycles ONLY, unit_uqc = 'PCS')
// ----------------------------------------------------------------------------

async function listModels(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const models = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT m.*,
                COALESCE(NULLIF(m.gear_brake, ''), NULLIF(CONCAT_WS(' / ', NULLIF(m.gear_spec, ''), NULLIF(m.brake_spec, '')), '')) AS gear_brake,
                c.name AS category_name,
                b.name AS brand_name,
                COALESCE(co.name, co2.name) AS company_name
         FROM cycle_models m
         JOIN categories c ON c.id = m.category_id
         JOIN brands b ON b.id = m.brand_id
         LEFT JOIN companies co ON co.id = m.company_id
         LEFT JOIN companies co2 ON co2.id = b.company_id
         WHERE m.shop_id = $1
         ORDER BY m.is_active DESC, m.name ASC`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ models });
  } catch (err) {
    console.error('listModels error:', err);
    return res.status(500).json({ error: 'Failed to load cycle models' });
  }
}

async function createModel(req, res) {
  const { shop_id: shopId } = req.user;
  const {
    company_id,
    new_company_name = '',
    brand_id,
    new_brand_name = '',
    category_id,
    new_category_name = '',
    name,
    hsn_code = '87120010',
    gst_rate = 5.0,
    is_electric = false,
    warranty_months = 12,
    gear_spec = null,
    brake_spec = null,
    gear_brake = null,
    frame_material = null,
    suspension_spec = null,
    wheel_type = null,
    cycle_type = null,
    usage_type = null,
    age_group = null,
    target_audience = null,
    condition_type = 'New',
    description = '',
    variant_size = null,
    variant_color = null,
    gear_type = null,
    default_selling_price = 0,
    mrp = 0,
  } = req.body || {};

  const cleanName = String(name || '').trim();
  const cleanNewBrand = String(new_brand_name || '').trim();
  const cleanNewCompany = String(new_company_name || '').trim();
  const cleanNewCategory = String(new_category_name || '').trim();

  if ((!brand_id && !cleanNewBrand) || (!category_id && !cleanNewCategory) || !cleanName) {
    return res.status(400).json({ error: 'brand_id (or new_brand_name), category_id (or new_category_name), and model name are required' });
  }

  const id = crypto.randomUUID();
  const electric = Boolean(is_electric);

  try {
    const result = await withShopRls(shopId, async (client) => {
      let resolvedCompanyId = company_id || null;
      if (cleanNewCompany) {
        const existingComp = await client.query(
          `SELECT id FROM companies WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
          [shopId, cleanNewCompany]
        );
        if (existingComp.rows.length > 0) {
          resolvedCompanyId = existingComp.rows[0].id;
        } else {
          const newCompId = crypto.randomUUID();
          const compRes = await client.query(
            `INSERT INTO companies (id, shop_id, name, is_active) VALUES ($1, $2, $3, TRUE) RETURNING *`,
            [newCompId, shopId, cleanNewCompany]
          );
          resolvedCompanyId = compRes.rows[0].id;
          await enqueueSync(client, shopId, 'companies', resolvedCompanyId, 'INSERT', compRes.rows[0]);
        }
      }

      let resolvedBrandId = brand_id || null;
      if (cleanNewBrand) {
        if (!resolvedCompanyId) {
          const fallbackComp = await client.query(
            `SELECT id FROM companies WHERE shop_id = $1 AND is_active = TRUE ORDER BY created_at ASC LIMIT 1`,
            [shopId]
          );
          if (fallbackComp.rows.length > 0) {
            resolvedCompanyId = fallbackComp.rows[0].id;
          } else {
            const defCompId = crypto.randomUUID();
            const defComp = await client.query(
              `INSERT INTO companies (id, shop_id, name, is_active) VALUES ($1, $2, 'General Cycles', TRUE) RETURNING *`,
              [defCompId, shopId]
            );
            resolvedCompanyId = defComp.rows[0].id;
            await enqueueSync(client, shopId, 'companies', resolvedCompanyId, 'INSERT', defComp.rows[0]);
          }
        }
        const existingBrand = await client.query(
          `SELECT id FROM brands WHERE shop_id = $1 AND company_id = $2 AND LOWER(name) = LOWER($3) LIMIT 1`,
          [shopId, resolvedCompanyId, cleanNewBrand]
        );
        if (existingBrand.rows.length > 0) {
          resolvedBrandId = existingBrand.rows[0].id;
        } else {
          const newBrandId = crypto.randomUUID();
          const brandRes = await client.query(
            `INSERT INTO brands (id, shop_id, company_id, name, is_active) VALUES ($1, $2, $3, $4, TRUE) RETURNING *`,
            [newBrandId, shopId, resolvedCompanyId, cleanNewBrand]
          );
          resolvedBrandId = brandRes.rows[0].id;
          await enqueueSync(client, shopId, 'brands', resolvedBrandId, 'INSERT', brandRes.rows[0]);
        }
      }

      if (!resolvedCompanyId && resolvedBrandId) {
        const bRes = await client.query(`SELECT company_id FROM brands WHERE id = $1`, [resolvedBrandId]);
        resolvedCompanyId = bRes.rows[0]?.company_id || null;
      }

      let resolvedCategoryId = category_id || null;
      if (cleanNewCategory) {
        const existingCat = await client.query(
          `SELECT id FROM categories WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
          [shopId, cleanNewCategory]
        );
        if (existingCat.rows.length > 0) {
          resolvedCategoryId = existingCat.rows[0].id;
        } else {
          const newCatId = crypto.randomUUID();
          const catRes = await client.query(
            `INSERT INTO categories (id, shop_id, name, is_e_cycle_category, is_active)
             VALUES ($1, $2, $3, $4, TRUE)
             RETURNING *`,
            [newCatId, shopId, cleanNewCategory, electric]
          );
          resolvedCategoryId = catRes.rows[0].id;
          await enqueueSync(client, shopId, 'categories', resolvedCategoryId, 'INSERT', catRes.rows[0]);
        }
      }

      const cleanVariantSize = variant_size ? String(variant_size).trim() : null;
      const cleanVariantColor = variant_color ? String(variant_color).trim() : null;
      const gb = parseGearBrake(gear_brake, gear_spec, brake_spec);

      // Persist any custom dynamic attributes automatically for future reuse
      await Promise.all([
        upsertCustomAttributeWithClient(client, shopId, 'WHEEL_SIZE', cleanVariantSize),
        upsertCustomAttributeWithClient(client, shopId, 'COLOUR', cleanVariantColor),
        upsertCustomAttributeWithClient(client, shopId, 'GEAR_BRAKE', gb.gear_brake),
        upsertCustomAttributeWithClient(client, shopId, 'GEAR', gb.gear_spec),
        upsertCustomAttributeWithClient(client, shopId, 'BRAKE', gb.brake_spec),
        upsertCustomAttributeWithClient(client, shopId, 'FRAME_MATERIAL', frame_material),
        upsertCustomAttributeWithClient(client, shopId, 'SUSPENSION', suspension_spec),
      ]);

      const r = await client.query(
        `INSERT INTO cycle_models (
           id, shop_id, company_id, brand_id, category_id, name,
           is_e_cycle, is_electric, hsn_code, gst_rate, warranty_months, unit_uqc,
           gear_spec, brake_spec, gear_brake, frame_material, suspension_spec, wheel_type,
           cycle_type, usage_type, age_group, target_audience, condition_type, description,
           variant_size, variant_color, gear_type, is_active
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $7, $8, $9, $10, 'PCS',
           $11, $12, $13, $14, $15, $16,
           $17, $18, $19, $20, $21, $22,
           $23, $24, $25, TRUE
         )
         RETURNING *`,
        [
          id,
          shopId,
          resolvedCompanyId,
          resolvedBrandId,
          resolvedCategoryId,
          cleanName,
          electric,
          String(hsn_code || '87120010').trim(),
          Number(gst_rate) || 5.0,
          Number(warranty_months) || 12,
          gb.gear_spec,
          gb.brake_spec,
          gb.gear_brake,
          frame_material || null,
          suspension_spec || null,
          wheel_type || cleanVariantSize || null,
          cycle_type || (electric ? 'Electric Cycle (E-Cycle)' : 'Standard Bicycle'),
          usage_type || null,
          age_group || null,
          target_audience || null,
          condition_type || 'New',
          String(description || '').trim() || null,
          cleanVariantSize,
          cleanVariantColor,
          gear_type ? String(gear_type).trim() : null,
        ]
      );
      const model = r.rows[0];
      await enqueueSync(client, shopId, 'cycle_models', id, 'INSERT', model);

      // Auto-create initial variant in cycle_variants when size or colour is provided
      let autoVariant = null;
      if (cleanVariantSize || cleanVariantColor) {
        const vSize = cleanVariantSize || 'Standard';
        const vColor = cleanVariantColor || 'Standard';
        const existingVar = await client.query(
          `SELECT * FROM cycle_variants
           WHERE shop_id = $1 AND model_id = $2
             AND LOWER(COALESCE(size, wheel_size, '')) = LOWER($3)
             AND LOWER(COALESCE(color, '')) = LOWER($4)
           LIMIT 1`,
          [shopId, model.id, vSize, vColor]
        );
        if (existingVar.rows.length > 0) {
          autoVariant = existingVar.rows[0];
        } else {
          const varId = crypto.randomUUID();
          const autoSku = `${cleanName.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase() || 'CYC'}-${vSize
            .replace(/[^A-Za-z0-9]/g, '')
            .toUpperCase()}-${vColor.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'STD'}-${varId
            .slice(0, 4)
            .toUpperCase()}`;
          const sellingPrice = Number(default_selling_price) || Number(mrp) || 0;
          const finalMrp = Number(mrp) || sellingPrice;
          const vRes = await client.query(
            `INSERT INTO cycle_variants (
               id, shop_id, model_id, sku, sku_code, wheel_size, size, color,
               gear_spec, gear_brake, mrp, default_selling_price, default_gst_rate, min_stock_alert, unit_uqc, is_active
             )
             VALUES ($1, $2, $3, $4, $4, $5, $5, $6, $7, $8, $9, $10, $11, 2, 'PCS', TRUE)
             RETURNING *`,
            [varId, shopId, model.id, autoSku, vSize, vColor, gb.gear_spec, gb.gear_brake, finalMrp, sellingPrice, Number(gst_rate) || 5.0]
          );
          autoVariant = vRes.rows[0];
          await enqueueSync(client, shopId, 'cycle_variants', varId, 'INSERT', autoVariant);
        }
      }

      return { model, variant: autoVariant };
    });
    return res.status(201).json(result);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Model already exists for this brand' });
    console.error('createModel error:', err);
    return res.status(500).json({ error: 'Failed to create cycle model' });
  }
}

async function updateModel(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const body = req.body || {};

  try {
    const model = await withShopRls(shopId, async (client) => {
      const existing = await client.query(
        `SELECT * FROM cycle_models WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (existing.rows.length === 0) return null;
      const curr = existing.rows[0];

      const electric =
        typeof body.is_electric === 'boolean' ? body.is_electric : curr.is_electric;

      const r = await client.query(
        `UPDATE cycle_models
         SET company_id = COALESCE($1, company_id),
             brand_id = COALESCE($2, brand_id),
             category_id = COALESCE($3, category_id),
             name = COALESCE($4, name),
             is_e_cycle = $5,
             is_electric = $5,
             hsn_code = COALESCE($6, hsn_code),
             gst_rate = COALESCE($7, gst_rate),
             warranty_months = COALESCE($8, warranty_months),
             gear_spec = COALESCE($9, gear_spec),
             brake_spec = COALESCE($10, brake_spec),
             frame_material = COALESCE($11, frame_material),
             suspension_spec = COALESCE($12, suspension_spec),
             wheel_type = COALESCE($13, wheel_type),
             age_group = COALESCE($14, age_group),
             condition_type = COALESCE($15, condition_type),
             is_active = COALESCE($16, is_active),
             variant_size = COALESCE($17, variant_size),
             variant_color = COALESCE($18, variant_color),
             gear_type = COALESCE($19, gear_type),
             updated_at = NOW()
         WHERE id = $20 AND shop_id = $21
         RETURNING *`,
        [
          body.company_id || null,
          body.brand_id || null,
          body.category_id || null,
          body.name !== undefined ? String(body.name).trim() : null,
          electric,
          body.hsn_code || null,
          body.gst_rate !== undefined ? Number(body.gst_rate) : null,
          body.warranty_months !== undefined ? Number(body.warranty_months) : null,
          body.gear_spec !== undefined ? body.gear_spec : null,
          body.brake_spec !== undefined ? body.brake_spec : null,
          body.frame_material !== undefined ? body.frame_material : null,
          body.suspension_spec !== undefined ? body.suspension_spec : null,
          body.wheel_type !== undefined ? body.wheel_type : null,
          body.age_group !== undefined ? body.age_group : null,
          body.condition_type !== undefined ? body.condition_type : null,
          typeof body.is_active === 'boolean' ? body.is_active : null,
          body.variant_size !== undefined ? body.variant_size : null,
          body.variant_color !== undefined ? body.variant_color : null,
          body.gear_type !== undefined ? body.gear_type : null,
          id,
          shopId,
        ]
      );
      await enqueueSync(client, shopId, 'cycle_models', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });

    if (!model) return res.status(404).json({ error: 'Model not found' });
    return res.json({ model });
  } catch (err) {
    console.error('updateModel error:', err);
    return res.status(500).json({ error: 'Failed to update cycle model' });
  }
}

async function softDeleteModel(req, res) {
  req.body = { is_active: false };
  return updateModel(req, res);
}

// ----------------------------------------------------------------------------
// Cycle Variants (Size & Color, unit_uqc = 'PCS', live available stock)
// ----------------------------------------------------------------------------

async function listVariants(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const variants = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT v.*,
                COALESCE(v.sku_code, v.sku) AS sku_code,
                COALESCE(v.size, v.wheel_size) AS size,
                COALESCE(NULLIF(v.gear_brake, ''), NULLIF(m.gear_brake, ''), NULLIF(CONCAT_WS(' / ', NULLIF(COALESCE(v.gear_spec, m.gear_spec), ''), NULLIF(m.brake_spec, '')), '')) AS gear_brake,
                m.name AS model_name,
                m.is_electric,
                m.hsn_code,
                b.name AS brand_name,
                COALESCE(co.name, co2.name) AS company_name,
                c.name AS category_name,
                COALESCE(st.available_stock, 0)::int AS available_stock,
                NULLIF(m.specs_json->'trinity_pricing'->COALESCE(v.sku_code, v.sku)->>'bdp', '')::numeric AS bdp,
                NULLIF(m.specs_json->'trinity_pricing'->COALESCE(v.sku_code, v.sku)->>'purchase_rate', '')::numeric AS purchase_rate,
                m.specs_json->'trinity_pricing'->COALESCE(v.sku_code, v.sku)->>'scheme' AS trinity_scheme,
                m.specs_json->'trinity_pricing'->COALESCE(v.sku_code, v.sku)->>'november_scheme' AS trinity_november_scheme,
                m.specs_json->'trinity_pricing'->COALESCE(v.sku_code, v.sku)->>'warehouse' AS trinity_warehouse
         FROM cycle_variants v
         JOIN cycle_models m ON m.id = v.model_id
         JOIN brands b ON b.id = m.brand_id
         LEFT JOIN companies co ON co.id = m.company_id
         LEFT JOIN companies co2 ON co2.id = b.company_id
         JOIN categories c ON c.id = m.category_id
         LEFT JOIN (
           SELECT variant_id, COUNT(*) AS available_stock
           FROM cycle_units
           WHERE shop_id = $1 AND status = 'AVAILABLE'
           GROUP BY variant_id
         ) st ON st.variant_id = v.id
         WHERE v.shop_id = $1
         ORDER BY v.is_active DESC, m.name ASC, v.color ASC`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ variants });
  } catch (err) {
    console.error('listVariants error:', err);
    return res.status(500).json({ error: 'Failed to load variants' });
  }
}

async function createVariant(req, res) {
  const { shop_id: shopId } = req.user;
  const {
    model_id,
    model_name = '',
    brand_name = '',
    category_name = '',
    hsn_code = '',
    gst_rate,
    is_electric = false,
    size = '',
    color = '',
    sku_code = '',
    default_selling_price = 0,
    mrp = 0,
    min_stock_alert = 2,
    battery_spec = null,
  } = req.body || {};

  const cleanModelName = String(model_name || '').trim();
  if ((!model_id && !cleanModelName) || !String(size).trim() || !String(color).trim()) {
    return res.status(400).json({ error: 'model_id or model_name, plus size and color are required' });
  }

  const id = crypto.randomUUID();
  const cleanSize = String(size).trim();
  const cleanColor = String(color).trim();

  try {
    const result = await withShopRls(shopId, async (client) => {
      let resolvedModelId = model_id || null;
      let model = null;
      let modelCreated = false;

      if (resolvedModelId) {
        const modelRes = await client.query(
          `SELECT m.id, m.name, m.gst_rate, m.hsn_code, m.is_electric, b.name AS brand_name
           FROM cycle_models m
           LEFT JOIN brands b ON b.id = m.brand_id
           WHERE m.id = $1 AND m.shop_id = $2 LIMIT 1`,
          [resolvedModelId, shopId]
        );
        if (modelRes.rows.length === 0) {
          const err = new Error('Selected cycle model not found');
          err.statusCode = 404;
          throw err;
        }
        model = modelRes.rows[0];
        if (String(hsn_code || '').trim() && !model.hsn_code) {
          await client.query(
            `UPDATE cycle_models SET hsn_code = $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
            [String(hsn_code).trim(), resolvedModelId, shopId]
          );
          model.hsn_code = String(hsn_code).trim();
        }
      } else {
        const existingModelRes = await client.query(
          `SELECT m.id, m.name, m.gst_rate, m.hsn_code, m.is_electric, b.name AS brand_name
           FROM cycle_models m
           LEFT JOIN brands b ON b.id = m.brand_id
           WHERE m.shop_id = $1 AND LOWER(TRIM(m.name)) = LOWER(TRIM($2))
           LIMIT 1`,
          [shopId, cleanModelName]
        );
        if (existingModelRes.rows.length > 0) {
          model = existingModelRes.rows[0];
          resolvedModelId = model.id;
        } else {
          // Find or create brand
          const targetBrandName = String(brand_name || '').trim() || 'General';
          let brandRes = await client.query(
            `SELECT id FROM brands WHERE shop_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
            [shopId, targetBrandName]
          );
          let brandId = brandRes.rows[0]?.id || null;
          if (!brandId) {
            let compRes = await client.query(
              `SELECT id FROM companies WHERE shop_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
              [shopId, targetBrandName]
            );
            let companyId = compRes.rows[0]?.id || null;
            if (!companyId) {
              companyId = crypto.randomUUID();
              await client.query(
                `INSERT INTO companies (id, shop_id, name, is_active) VALUES ($1, $2, $3, TRUE)`,
                [companyId, shopId, targetBrandName]
              );
            }
            brandId = crypto.randomUUID();
            await client.query(
              `INSERT INTO brands (id, shop_id, company_id, name, is_active) VALUES ($1, $2, $3, $4, TRUE)`,
              [brandId, shopId, companyId, targetBrandName]
            );
          }

          // Find or create category
          const targetCatName = String(category_name || '').trim() || 'Cycles';
          let catRes = await client.query(
            `SELECT id FROM categories WHERE shop_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
            [shopId, targetCatName]
          );
          let categoryId = catRes.rows[0]?.id || null;
          if (!categoryId) {
            categoryId = crypto.randomUUID();
            await client.query(
              `INSERT INTO categories (id, shop_id, name, is_active) VALUES ($1, $2, $3, TRUE)`,
              [categoryId, shopId, targetCatName]
            );
          }

          resolvedModelId = crypto.randomUUID();
          const finalHsn = String(hsn_code || '').trim() || (is_electric ? '87116010' : '87120010');
          const finalModelGst = gst_rate !== undefined && gst_rate !== '' ? Math.max(0, Number(gst_rate)) : 5.0;
          const mIns = await client.query(
            `INSERT INTO cycle_models (
               id, shop_id, brand_id, category_id, name, hsn_code, gst_rate,
               is_electric, is_e_cycle, is_active
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, TRUE)
             RETURNING id, name, gst_rate, hsn_code, is_electric`,
            [resolvedModelId, shopId, brandId, categoryId, cleanModelName, finalHsn, finalModelGst, Boolean(is_electric)]
          );
          model = { ...mIns.rows[0], brand_name: targetBrandName };
          modelCreated = true;
          await enqueueSync(client, shopId, 'cycle_models', resolvedModelId, 'INSERT', model);
        }
      }

      const autoSku =
        String(sku_code || '').trim().toUpperCase() ||
        `${model.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase()}-${cleanSize
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase()}-${cleanColor.slice(0, 3).toUpperCase()}-${id.slice(0, 4).toUpperCase()}`;

      const sellingPrice = Number(default_selling_price) || Number(mrp) || 0;
      const finalMrp = Number(mrp) || sellingPrice;
      const finalGst =
        gst_rate !== undefined && gst_rate !== ''
          ? Math.max(0, Number(gst_rate))
          : Number(model.gst_rate) || 5.0;

      const r = await client.query(
        `INSERT INTO cycle_variants (
           id, shop_id, model_id, sku, sku_code, wheel_size, size, color,
           battery_spec, mrp, default_selling_price, default_gst_rate, min_stock_alert, unit_uqc, is_active
         )
         VALUES ($1, $2, $3, $4, $4, $5, $5, $6, $7, $8, $9, $10, $11, 'PCS', TRUE)
         RETURNING *`,
        [
          id,
          shopId,
          resolvedModelId,
          autoSku,
          cleanSize,
          cleanColor,
          battery_spec || null,
          finalMrp,
          sellingPrice,
          finalGst,
          Number(min_stock_alert) || 2,
        ]
      );
      const variantRow = {
        ...r.rows[0],
        model_name: model.name,
        brand_name: model.brand_name || String(brand_name || '').trim() || 'General',
        sku_code: r.rows[0].sku_code || r.rows[0].sku,
        size: r.rows[0].size || r.rows[0].wheel_size,
        hsn_code: model.hsn_code,
        gst_rate: finalGst,
        is_electric: Boolean(model.is_electric),
      };
      await enqueueSync(client, shopId, 'cycle_variants', id, 'INSERT', r.rows[0]);
      return { variant: variantRow, model, model_created: modelCreated };
    });
    return res.status(201).json(result);
  } catch (err) {
    if (err.statusCode === 404) return res.status(404).json({ error: err.message });
    if (err.code === '23505') return res.status(409).json({ error: 'SKU code already exists' });
    console.error('createVariant error:', err);
    return res.status(500).json({ error: 'Failed to create variant' });
  }
}

async function updateVariant(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const body = req.body || {};

  try {
    const variant = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE cycle_variants
         SET size = COALESCE($1, size),
             wheel_size = COALESCE($1, wheel_size),
             color = COALESCE($2, color),
             sku_code = COALESCE($3, sku_code),
             sku = COALESCE($3, sku),
             default_selling_price = COALESCE($4, default_selling_price),
             mrp = COALESCE($5, mrp),
             min_stock_alert = COALESCE($6, min_stock_alert),
             is_active = COALESCE($7, is_active),
             updated_at = NOW()
         WHERE id = $8 AND shop_id = $9
         RETURNING *`,
        [
          body.size !== undefined ? String(body.size).trim() : null,
          body.color !== undefined ? String(body.color).trim() : null,
          body.sku_code !== undefined ? String(body.sku_code).trim().toUpperCase() : null,
          body.default_selling_price !== undefined ? Number(body.default_selling_price) : null,
          body.mrp !== undefined ? Number(body.mrp) : null,
          body.min_stock_alert !== undefined ? Number(body.min_stock_alert) : null,
          typeof body.is_active === 'boolean' ? body.is_active : null,
          id,
          shopId,
        ]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'cycle_variants', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!variant) return res.status(404).json({ error: 'Variant not found' });
    return res.json({ variant });
  } catch (err) {
    console.error('updateVariant error:', err);
    return res.status(500).json({ error: 'Failed to update variant' });
  }
}

async function softDeleteVariant(req, res) {
  req.body = { is_active: false };
  return updateVariant(req, res);
}

// ----------------------------------------------------------------------------
// Master Attributes
// ----------------------------------------------------------------------------

async function listAttributes(req, res) {
  const { shop_id: shopId } = req.user;
  const attrType = req.query.attribute_type || null;

  try {
    const attributes = await withShopRls(shopId, async (client) => {
      // Do NOT auto-reseed defaults on GET so bulk-deactivated rows stay inactive on reload.
      // Defaults are seeded once on shop creation or via explicit POST /api/masters/seed-defaults.
      const r = await client.query(
        `SELECT * FROM master_attributes
         WHERE shop_id = $1 AND ($2::varchar IS NULL OR attribute_type = $2::varchar)
         ORDER BY attribute_type ASC, is_active DESC, value ASC`,
        [shopId, attrType]
      );
      return r.rows;
    });

    return res.json({ attributes, presets_by_type: STANDARD_ATTRIBUTES_BY_TYPE });
  } catch (err) {
    console.error('listAttributes error:', err);
    return res.status(500).json({ error: 'Failed to load attributes' });
  }
}

async function createAttribute(req, res) {
  const { shop_id: shopId } = req.user;
  const { attribute_type, value } = req.body || {};
  const cleanVal = String(value || '').trim();
  if (!attribute_type || !cleanVal) {
    return res.status(400).json({ error: 'attribute_type and value are required' });
  }

  const id = crypto.randomUUID();
  try {
    const attribute = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `INSERT INTO master_attributes (id, shop_id, attribute_type, value, is_default, is_active, sync_status)
         VALUES ($1, $2, $3, $4, FALSE, TRUE, 'PENDING')
         RETURNING *`,
        [id, shopId, attribute_type, cleanVal]
      );
      await enqueueSync(client, shopId, 'master_attributes', id, 'INSERT', r.rows[0]);
      return r.rows[0];
    });
    return res.status(201).json({ attribute });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Attribute value already exists' });
    console.error('createAttribute error:', err);
    return res.status(500).json({ error: 'Failed to create attribute' });
  }
}

async function updateAttribute(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { value, is_active } = req.body || {};

  try {
    const attribute = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE master_attributes
         SET value = COALESCE($1, value),
             is_active = COALESCE($2, is_active),
             sync_status = 'PENDING',
             updated_at = NOW()
         WHERE id = $3 AND shop_id = $4
         RETURNING *`,
        [
          value !== undefined ? String(value).trim() : null,
          typeof is_active === 'boolean' ? is_active : null,
          id,
          shopId,
        ]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'master_attributes', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!attribute) return res.status(404).json({ error: 'Attribute not found' });
    return res.json({ attribute });
  } catch (err) {
    console.error('updateAttribute error:', err);
    return res.status(500).json({ error: 'Failed to update attribute' });
  }
}

async function softDeleteAttribute(req, res) {
  req.body = { is_active: false };
  return updateAttribute(req, res);
}

async function bulkDeactivate(req, res) {
  const { shop_id: shopId } = req.user;
  const {
    entity_type: entityType,
    ids,
    is_active: isActive = false,
    scope = 'SELECTED',
    scope_id: scopeId = null,
    cascade_children: cascadeChildren = false,
    dry_run: dryRun = false,
  } = req.body || {};
  try {
    const result = await withShopRls(shopId, async (client) =>
      bulkDeactivateMastersWithClient(client, shopId, {
        entityType,
        ids,
        isActive: Boolean(isActive),
        scope,
        scopeId,
        cascadeChildren: Boolean(cascadeChildren),
        dryRun: Boolean(dryRun),
      })
    );
    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('bulkDeactivate error:', err);
    return res.status(500).json({ error: 'Failed to bulk update master records' });
  }
}

async function bulkActivate(req, res) {
  req.body = { ...(req.body || {}), is_active: true };
  return bulkDeactivate(req, res);
}

async function bulkStatus(req, res) {
  const { is_active: isActive } = req.body || {};
  if (typeof isActive !== 'boolean') {
    return res.status(400).json({ error: 'is_active boolean is required' });
  }
  return bulkDeactivate(req, res);
}

async function resolveTrinityRowsFromReq(req) {
  if (req.file && req.file.buffer) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(req.file.buffer);
    return extractTrinityRowsFromWorkbook(wb);
  }
  const { rows = null, file_base64: fileBase64 = '' } = req.body || {};
  if (Array.isArray(rows)) {
    return { rows, sheets_scanned: [] };
  }
  if (fileBase64) {
    const buf = Buffer.from(String(fileBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    return extractTrinityRowsFromWorkbook(wb);
  }
  const err = new Error('Upload an Excel (.xlsx) file or provide parsed rows.');
  err.statusCode = 400;
  throw err;
}

async function validateTrinityImport(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const { rows, sheets_scanned: sheetsScanned } = await resolveTrinityRowsFromReq(req);
    const summary = await withShopRls(shopId, async (client) =>
      validateTrinityImportWithClient(client, shopId, { rows })
    );
    return res.json({ ...summary, sheets_scanned: sheetsScanned });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('validateTrinityImport error:', err);
    return res.status(500).json({ error: 'Failed to validate Trinity Excel file' });
  }
}

async function importTrinity(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const { rows, sheets_scanned: sheetsScanned } = await resolveTrinityRowsFromReq(req);
    const summary = await withShopRls(shopId, async (client) =>
      importTrinityWithClient(client, shopId, {
        rows,
        companyName: req.body?.company_name || 'Trinity Cycles',
      })
    );
    return res.status(201).json({
      message: 'Trinity Cycles stock list imported successfully.',
      sheets_scanned: sheetsScanned,
      ...summary,
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('importTrinity error:', err);
    return res.status(500).json({ error: 'Failed to import Trinity Excel file' });
  }
}

module.exports = {
  seedDefaults,
  importCsv,
  validateCsv,
  bulkDeactivate,
  bulkActivate,
  bulkStatus,
  validateTrinityImport,
  importTrinity,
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
};
