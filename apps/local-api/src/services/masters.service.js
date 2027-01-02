const crypto = require('crypto');

const STANDARD_CATEGORIES = [
  { name: 'Kids Cycles', is_e_cycle_category: false, description: '12T to 20T kids bicycles' },
  { name: 'MTB (Mountain Bike)', is_e_cycle_category: false, description: 'All-terrain & suspension mountain bikes' },
  { name: 'Gear Cycles', is_e_cycle_category: false, description: 'Multi-speed geared bicycles' },
  { name: 'Regular / Roadster', is_e_cycle_category: false, description: 'Standard daily & roadster bicycles' },
  { name: 'Ladies Cycles', is_e_cycle_category: false, description: 'Step-through ladies & girls bicycles' },
  { name: 'Hybrid / Road', is_e_cycle_category: false, description: 'City commute & 700C fitness road bikes' },
  { name: 'Folding Cycles', is_e_cycle_category: false, description: 'Compact folding bicycles' },
  { name: 'E-Cycles', is_e_cycle_category: true, description: 'Battery & motor assisted electric cycles' },
];

const STANDARD_COMPANIES_AND_BRANDS = [
  // National (Indian) Companies & Brands
  { company: 'Hero Cycles', region: 'National (India)', brands: ['Hero', 'Hero Sprint', 'Hero Lectro', 'UT (Urban Trail)'] },
  { company: 'TI Cycles of India', region: 'National (India)', brands: ['Hercules', 'Roadeo', 'BSA', 'Mach City', 'Montra'] },
  { company: 'Firefox Bikes', region: 'National (India)', brands: ['Firefox'] },
  { company: 'Avon Cycles', region: 'National (India)', brands: ['Avon', 'Cyclux'] },
  { company: 'Atlas Cycles', region: 'National (India)', brands: ['Atlas'] },
  { company: 'AlphaVector', region: 'National (India)', brands: ['Ninety One', 'Vector 91'] },
  { company: 'Tata International', region: 'National (India)', brands: ['Tata Stryder'] },
  { company: 'Kross Bikes', region: 'National (India)', brands: ['Kross'] },
  { company: 'Leader Cycles', region: 'National (India)', brands: ['Leader'] },
  { company: 'Cradiac Bikes', region: 'National (India)', brands: ['Cradiac'] },
  { company: 'Cosmic Bicycles', region: 'National (India)', brands: ['Cosmic'] },
  { company: 'Schnell Bikes', region: 'National (India)', brands: ['Schnell'] },
  { company: 'Cure.fit', region: 'National (India)', brands: ['Urban Terrain'] },
  { company: 'EMotorad', region: 'National (India)', brands: ['EMotorad'] },
  { company: 'Motovolt Mobility', region: 'National (India)', brands: ['Motovolt'] },
  { company: 'Toutche Electric', region: 'National (India)', brands: ['Heileo'] },
  { company: 'Geekay Bikes', region: 'National (India)', brands: ['Geekay'] },
  { company: 'Nexzu Mobility', region: 'National (India)', brands: ['Nexzu'] },
  { company: 'Hornback', region: 'National (India)', brands: ['Hornback'] },
  // International Companies & Brands
  { company: 'Giant Bicycles', region: 'International', brands: ['Giant', 'Liv'] },
  { company: 'Trek Bicycle', region: 'International', brands: ['Trek'] },
  { company: 'Scott Sports', region: 'International', brands: ['Scott', 'Bergamont'] },
  { company: 'Merida Bikes', region: 'International', brands: ['Merida'] },
  { company: 'Polygon Bikes', region: 'International', brands: ['Polygon'] },
  { company: 'Cannondale / Pacific Cycle', region: 'International', brands: ['Cannondale', 'GT Bicycles', 'Schwinn', 'Mongoose'] },
  { company: 'Specialized', region: 'International', brands: ['Specialized'] },
  { company: 'Marin Bikes', region: 'International', brands: ['Marin'] },
  { company: 'Java Bikes', region: 'International', brands: ['Java'] },
  { company: 'Bianchi', region: 'International', brands: ['Bianchi'] },
  { company: 'Fuji Bikes', region: 'International', brands: ['Fuji'] },
  { company: 'Raleigh', region: 'International', brands: ['Raleigh'] },
  { company: 'Decathlon', region: 'International', brands: ["B'Twin", 'Rockrider', 'Triban', 'Riverside'] },
  { company: 'Tern / Brompton', region: 'International', brands: ['Tern', 'Brompton'] },
];

const STANDARD_ATTRIBUTES_BY_TYPE = {
  WHEEL_SIZE: ['12T', '14T', '16T', '20T', '24T', '26T', '27.5T', '29T', '700C'],
  COLOUR: [
    'Matte Black',
    'Glossy Black',
    'Red',
    'Blue',
    'Neon Green',
    'White',
    'Grey',
    'Orange',
    'Pink',
    'Yellow',
    'Silver',
  ],
  GEAR_BRAKE: [
    'Single Speed / Caliper',
    'Single Speed / V-Brake',
    'Single Speed / Mechanical Disc',
    '7 Speed / Mechanical Disc',
    '18 Speed / V-Brake',
    '21 Speed / Mechanical Disc',
    '21 Speed / Hydraulic Disc',
    '24 Speed / Hydraulic Disc',
    '27 Speed / Hydraulic Disc',
  ],
  GEAR: ['Single Speed', '7 Speed', '18 Speed', '21 Speed', '24 Speed', '27 Speed'],
  BRAKE: ['Caliper', 'V-Brake', 'Mechanical Disc', 'Hydraulic Disc', 'Coaster Brake'],
  FRAME_MATERIAL: ['Hi-Ten Steel', 'Alloy (6061 Aluminium)', 'Carbon Steel', 'Carbon Fiber'],
  SUSPENSION: ['Rigid (No Suspension)', 'Front Suspension', 'Dual Suspension'],
  CYCLE_TYPE: ['Standard Bicycle', 'Electric Cycle (E-Cycle)'],
  USAGE: ['City / Commute', 'Trail / Off-Road', 'Fitness / Road'],
  AGE_GROUP: ['Kids', 'Junior', 'Adult'],
  TARGET_AUDIENCE: ['Men', 'Women', 'Unisex', 'Kids'],
  CONDITION: ['New', 'Demo / Display'],
};

const DEFAULT_ATTRIBUTES = Object.entries(STANDARD_ATTRIBUTES_BY_TYPE).flatMap(([type, values]) =>
  values.map((val) => [type, val])
);

const ALLOWED_ATTRIBUTE_TYPES = new Set([
  'WHEEL_SIZE',
  'COLOUR',
  'GEAR_BRAKE',
  'GEAR',
  'BRAKE',
  'FRAME_MATERIAL',
  'SUSPENSION',
  'WHEEL_TYPE',
  'CYCLE_TYPE',
  'USAGE',
  'AGE_GROUP',
  'TARGET_AUDIENCE',
  'CONDITION',
]);

function parseGearBrake(gearBrakeRaw, fallbackGear = null, fallbackBrake = null) {
  const cleanCombo = String(gearBrakeRaw || '').trim();
  if (!cleanCombo) {
    const g = fallbackGear ? String(fallbackGear).trim() : null;
    const b = fallbackBrake ? String(fallbackBrake).trim() : null;
    return {
      gear_brake: g && b ? `${g} / ${b}` : g || b || null,
      gear_spec: g,
      brake_spec: b,
    };
  }
  const parts = cleanCombo.split('/').map((p) => p.trim()).filter(Boolean);
  return {
    gear_brake: cleanCombo,
    gear_spec: fallbackGear ? String(fallbackGear).trim() : parts[0] || null,
    brake_spec: fallbackBrake ? String(fallbackBrake).trim() : parts[1] || null,
  };
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function ensureDefaultAttributesWithClient(client, shopId, { reactivate = false } = {}) {
  let added = 0;
  let reactivated = 0;
  for (const [type, val] of DEFAULT_ATTRIBUTES) {
    const res = await client.query(
      `INSERT INTO master_attributes (id, shop_id, attribute_type, value, is_default, is_active, sync_status)
       VALUES ($1, $2, $3, $4, TRUE, TRUE, 'PENDING')
       ON CONFLICT (shop_id, attribute_type, value) DO NOTHING
       RETURNING id`,
      [crypto.randomUUID(), shopId, type, val]
    );
    if (res.rows.length > 0) {
      added += 1;
    } else if (reactivate) {
      const upd = await client.query(
        `UPDATE master_attributes
         SET is_active = TRUE, updated_at = NOW()
         WHERE shop_id = $1 AND attribute_type = $2 AND value = $3 AND is_active = FALSE
         RETURNING id`,
        [shopId, type, val]
      );
      if (upd.rows.length > 0) reactivated += 1;
    }
  }
  return reactivate ? { added, reactivated } : added;
}

async function upsertCustomAttributeWithClient(client, shopId, attributeType, rawValue) {
  const cleanType = String(attributeType || '').trim().toUpperCase();
  const cleanVal = String(rawValue || '').trim();
  if (!cleanType || !cleanVal || !ALLOWED_ATTRIBUTE_TYPES.has(cleanType)) {
    return null;
  }

  const existing = await client.query(
    `SELECT * FROM master_attributes
     WHERE shop_id = $1 AND attribute_type = $2 AND LOWER(value) = LOWER($3)
     LIMIT 1`,
    [shopId, cleanType, cleanVal]
  );
  if (existing.rows.length > 0) {
    if (!existing.rows[0].is_active) {
      const reactivated = await client.query(
        `UPDATE master_attributes SET is_active = TRUE, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [existing.rows[0].id]
      );
      return reactivated.rows[0];
    }
    return existing.rows[0];
  }

  const id = crypto.randomUUID();
  const ins = await client.query(
    `INSERT INTO master_attributes (id, shop_id, attribute_type, value, is_default, is_active, sync_status)
     VALUES ($1, $2, $3, $4, FALSE, TRUE, 'PENDING')
     ON CONFLICT (shop_id, attribute_type, value) DO NOTHING
     RETURNING *`,
    [id, shopId, cleanType, cleanVal]
  );
  if (ins.rows.length > 0) {
    await enqueueSync(client, shopId, 'master_attributes', id, 'INSERT', ins.rows[0]);
    return ins.rows[0];
  }
  return null;
}

async function ensureCompanyWithClient(client, shopId, companyName, description = null) {
  const cleanName = String(companyName || '').trim();
  if (!cleanName) return { company: null, created: false };
  const existing = await client.query(
    `SELECT * FROM companies WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
    [shopId, cleanName]
  );
  if (existing.rows.length > 0) {
    return { company: existing.rows[0], created: false };
  }
  const newId = crypto.randomUUID();
  const ins = await client.query(
    `INSERT INTO companies (id, shop_id, name, description, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (shop_id, name) DO NOTHING
     RETURNING *`,
    [newId, shopId, cleanName, description]
  );
  if (ins.rows.length > 0) {
    await enqueueSync(client, shopId, 'companies', newId, 'INSERT', ins.rows[0]);
    return { company: ins.rows[0], created: true };
  }
  const refetch = await client.query(
    `SELECT * FROM companies WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
    [shopId, cleanName]
  );
  return { company: refetch.rows[0] || null, created: false };
}

async function ensureBrandWithClient(client, shopId, companyId, brandName) {
  const cleanName = String(brandName || '').trim();
  if (!companyId || !cleanName) return { brand: null, created: false };
  const existing = await client.query(
    `SELECT * FROM brands WHERE shop_id = $1 AND company_id = $2 AND LOWER(name) = LOWER($3) LIMIT 1`,
    [shopId, companyId, cleanName]
  );
  if (existing.rows.length > 0) {
    return { brand: existing.rows[0], created: false };
  }
  const newId = crypto.randomUUID();
  const ins = await client.query(
    `INSERT INTO brands (id, shop_id, company_id, name, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (shop_id, company_id, name) DO NOTHING
     RETURNING *`,
    [newId, shopId, companyId, cleanName]
  );
  if (ins.rows.length > 0) {
    await enqueueSync(client, shopId, 'brands', newId, 'INSERT', ins.rows[0]);
    return { brand: ins.rows[0], created: true };
  }
  const refetch = await client.query(
    `SELECT * FROM brands WHERE shop_id = $1 AND company_id = $2 AND LOWER(name) = LOWER($3) LIMIT 1`,
    [shopId, companyId, cleanName]
  );
  return { brand: refetch.rows[0] || null, created: false };
}

async function ensureCategoryWithClient(client, shopId, categoryName, description = null, isECycle = false) {
  const cleanName = String(categoryName || '').trim();
  if (!cleanName) return { category: null, created: false };
  const existing = await client.query(
    `SELECT * FROM categories WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
    [shopId, cleanName]
  );
  if (existing.rows.length > 0) {
    return { category: existing.rows[0], created: false };
  }
  const newId = crypto.randomUUID();
  const ins = await client.query(
    `INSERT INTO categories (id, shop_id, name, description, is_e_cycle_category, is_active)
     VALUES ($1, $2, $3, $4, $5, TRUE)
     ON CONFLICT (shop_id, name) DO NOTHING
     RETURNING *`,
    [newId, shopId, cleanName, description, Boolean(isECycle)]
  );
  if (ins.rows.length > 0) {
    await enqueueSync(client, shopId, 'categories', newId, 'INSERT', ins.rows[0]);
    return { category: ins.rows[0], created: true };
  }
  const refetch = await client.query(
    `SELECT * FROM categories WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
    [shopId, cleanName]
  );
  return { category: refetch.rows[0] || null, created: false };
}

async function seedMasterDefaultsWithClient(client, shopId, { reactivate = false } = {}) {
  let categoriesAdded = 0;
  let companiesAdded = 0;
  let brandsAdded = 0;
  let categoriesReactivated = 0;
  let companiesReactivated = 0;
  let brandsReactivated = 0;

  for (const cat of STANDARD_CATEGORIES) {
    const { category, created } = await ensureCategoryWithClient(
      client,
      shopId,
      cat.name,
      cat.description,
      cat.is_e_cycle_category
    );
    if (created) {
      categoriesAdded += 1;
    } else if (reactivate && category && category.is_active === false) {
      await client.query(`UPDATE categories SET is_active = TRUE, updated_at = NOW() WHERE id = $1 AND shop_id = $2`, [category.id, shopId]);
      categoriesReactivated += 1;
    }
  }

  for (const entry of STANDARD_COMPANIES_AND_BRANDS) {
    const { company, created: compCreated } = await ensureCompanyWithClient(
      client,
      shopId,
      entry.company,
      entry.region || null
    );
    if (compCreated) {
      companiesAdded += 1;
    } else if (reactivate && company && company.is_active === false) {
      await client.query(`UPDATE companies SET is_active = TRUE, updated_at = NOW() WHERE id = $1 AND shop_id = $2`, [company.id, shopId]);
      companiesReactivated += 1;
    }
    if (!company?.id) continue;

    for (const brandName of entry.brands) {
      const { brand, created: brandCreated } = await ensureBrandWithClient(client, shopId, company.id, brandName);
      if (brandCreated) {
        brandsAdded += 1;
      } else if (reactivate && brand && brand.is_active === false) {
        await client.query(`UPDATE brands SET is_active = TRUE, updated_at = NOW() WHERE id = $1 AND shop_id = $2`, [brand.id, shopId]);
        brandsReactivated += 1;
      }
    }
  }

  const attrResult = await ensureDefaultAttributesWithClient(client, shopId, { reactivate });
  const attributesAdded = typeof attrResult === 'object' ? attrResult.added : attrResult;
  const attributesReactivated = typeof attrResult === 'object' ? attrResult.reactivated : 0;

  return {
    categories_added: categoriesAdded,
    companies_added: companiesAdded,
    brands_added: brandsAdded,
    attributes_added: attributesAdded,
    categories_reactivated: categoriesReactivated,
    companies_reactivated: companiesReactivated,
    brands_reactivated: brandsReactivated,
    attributes_reactivated: attributesReactivated,
    reactivated_total: categoriesReactivated + companiesReactivated + brandsReactivated + attributesReactivated,
  };
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseMasterCsvText(csvText) {
  const lines = String(csvText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    const err = new Error('CSV must contain a header row and at least one data row');
    err.statusCode = 400;
    throw err;
  }

  const headerCols = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, ' ').trim());
  const findCol = (aliases) => headerCols.findIndex((h) => aliases.includes(h));

  const idxCompany = findCol(['company', 'company name']);
  const idxBrand = findCol(['brand', 'brand name']);
  const idxModel = findCol(['model name', 'model']);
  const idxCategory = findCol(['category', 'cycle category']);
  const idxSize = findCol(['size', 'wheel size', 'wheel / frame size']);
  const idxColour = findCol(['colour', 'color']);
  const idxGearBrake = findCol(['gear / brake', 'gear/brake', 'gear_brake', 'gear & brake']);

  if (idxCompany < 0 || idxBrand < 0 || idxModel < 0 || idxCategory < 0) {
    const err = new Error(
      'Invalid CSV headers. Expected: Company,Brand,Model Name,Category,Size,Colour,Gear / Brake'
    );
    err.statusCode = 400;
    throw err;
  }

  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    return {
      company: cols[idxCompany] || '',
      brand: cols[idxBrand] || '',
      model_name: cols[idxModel] || '',
      category: cols[idxCategory] || '',
      size: idxSize >= 0 ? cols[idxSize] || '' : '',
      colour: idxColour >= 0 ? cols[idxColour] || '' : '',
      gear_brake: idxGearBrake >= 0 ? cols[idxGearBrake] || '' : '',
    };
  });
}

async function importMasterCsvWithClient(client, shopId, { csvText = '', rows = null }) {
  const parsedRows = Array.isArray(rows) ? rows : parseMasterCsvText(csvText);
  if (parsedRows.length === 0) {
    const err = new Error('No data rows found in CSV');
    err.statusCode = 400;
    throw err;
  }

  let createdModels = 0;
  let createdVariants = 0;
  let skippedExisting = 0;
  const rowResults = [];

  for (let i = 0; i < parsedRows.length; i += 1) {
    const row = parsedRows[i];
    const companyName = String(row.company || row.Company || '').trim();
    const brandName = String(row.brand || row.Brand || '').trim();
    const modelName = String(row.model_name || row['Model Name'] || '').trim();
    const categoryName = String(row.category || row.Category || '').trim();
    const size = String(row.size || row.Size || '').trim();
    const colour = String(row.colour || row.Colour || row.color || row.Color || '').trim();
    const gearBrakeRaw = String(row.gear_brake || row['Gear / Brake'] || '').trim();

    if (!companyName || !brandName || !modelName || !categoryName) {
      const err = new Error('Every CSV row requires Company, Brand, Model Name, and Category');
      err.statusCode = 400;
      throw err;
    }

    const isElectric = /e-cycle|electric|lectro|emotorad|motovolt|heileo|nexzu/i.test(
      `${categoryName} ${brandName} ${modelName}`
    );
    const { company } = await ensureCompanyWithClient(client, shopId, companyName);
    const { brand } = await ensureBrandWithClient(client, shopId, company.id, brandName);
    const { category } = await ensureCategoryWithClient(client, shopId, categoryName, null, isElectric);
    const gb = parseGearBrake(gearBrakeRaw);

    await Promise.all([
      upsertCustomAttributeWithClient(client, shopId, 'WHEEL_SIZE', size),
      upsertCustomAttributeWithClient(client, shopId, 'COLOUR', colour),
      upsertCustomAttributeWithClient(client, shopId, 'GEAR_BRAKE', gb.gear_brake),
      upsertCustomAttributeWithClient(client, shopId, 'GEAR', gb.gear_spec),
      upsertCustomAttributeWithClient(client, shopId, 'BRAKE', gb.brake_spec),
    ]);

    const existingMod = await client.query(
      `SELECT * FROM cycle_models WHERE shop_id = $1 AND brand_id = $2 AND LOWER(name) = LOWER($3) LIMIT 1`,
      [shopId, brand.id, modelName]
    );

    let modelRow = existingMod.rows[0] || null;
    if (!modelRow) {
      const modId = crypto.randomUUID();
      const modIns = await client.query(
        `INSERT INTO cycle_models (
           id, shop_id, company_id, brand_id, category_id, name,
           is_e_cycle, is_electric, hsn_code, gst_rate, warranty_months, unit_uqc,
           gear_spec, brake_spec, gear_brake, wheel_type, cycle_type,
           variant_size, variant_color, is_active
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $7, '87120010', 5.0, 12, 'PCS',
           $8, $9, $10, $11, $12,
           $11, $13, TRUE
         )
         RETURNING *`,
        [
          modId,
          shopId,
          company.id,
          brand.id,
          category.id,
          modelName,
          isElectric,
          gb.gear_spec,
          gb.brake_spec,
          gb.gear_brake,
          size || null,
          isElectric ? 'Electric Cycle (E-Cycle)' : 'Standard Bicycle',
          colour || null,
        ]
      );
      modelRow = modIns.rows[0];
      await enqueueSync(client, shopId, 'cycle_models', modId, 'INSERT', modelRow);
      createdModels += 1;
    }

    const vSize = size || 'Standard';
    const vColor = colour || 'Standard';
    const existingVar = await client.query(
      `SELECT id FROM cycle_variants
       WHERE shop_id = $1 AND model_id = $2
         AND LOWER(COALESCE(size, wheel_size, '')) = LOWER($3)
         AND LOWER(COALESCE(color, '')) = LOWER($4)
         AND LOWER(COALESCE(gear_brake, '')) = LOWER($5)
       LIMIT 1`,
      [shopId, modelRow.id, vSize, vColor, gb.gear_brake || '']
    );

    if (existingVar.rows.length === 0) {
      const varId = crypto.randomUUID();
      const autoSku = `${modelName.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase() || 'CYC'}-${vSize
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase()}-${vColor.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'STD'}-${varId
        .slice(0, 4)
        .toUpperCase()}`;
      const varIns = await client.query(
        `INSERT INTO cycle_variants (
           id, shop_id, model_id, sku, sku_code, wheel_size, size, color,
           gear_spec, gear_brake, mrp, default_selling_price, default_gst_rate, min_stock_alert, unit_uqc, is_active
         )
         VALUES ($1, $2, $3, $4, $4, $5, $5, $6, $7, $8, 0, 0, 5.0, 2, 'PCS', TRUE)
         RETURNING *`,
        [varId, shopId, modelRow.id, autoSku, vSize, vColor, gb.gear_spec, gb.gear_brake]
      );
      await enqueueSync(client, shopId, 'cycle_variants', varId, 'INSERT', varIns.rows[0]);
      createdVariants += 1;
      rowResults.push({
        row_number: i + 1,
        company: companyName,
        brand: brandName,
        model_name: modelName,
        category: categoryName,
        size: vSize,
        colour: vColor,
        gear_brake: gb.gear_brake || '—',
        target_action: existingMod.rows.length === 0 ? 'CREATE_MODEL + VARIANT' : 'CREATE_VARIANT',
        status: 'IMPORTED',
        message: existingMod.rows.length === 0
          ? `Created Model & Variant (${autoSku})`
          : `Added new Variant (${autoSku})`,
      });
    } else {
      skippedExisting += 1;
      rowResults.push({
        row_number: i + 1,
        company: companyName,
        brand: brandName,
        model_name: modelName,
        category: categoryName,
        size: vSize,
        colour: vColor,
        gear_brake: gb.gear_brake || '—',
        target_action: 'SKIP_EXISTING',
        status: 'SKIPPED',
        message: 'Model & Variant already exists in catalog',
      });
    }
  }

  return {
    created_models: createdModels,
    created_variants: createdVariants,
    skipped_existing: skippedExisting,
    row_results: rowResults,
  };
}

async function validateMasterCsvWithClient(client, shopId, { csvText = '', rows = null }) {
  const parsedRows = Array.isArray(rows) ? rows : parseMasterCsvText(csvText);
  if (parsedRows.length === 0) {
    const err = new Error('No data rows found in CSV/Excel');
    err.statusCode = 400;
    throw err;
  }

  const counts = { new: 0, skipped: 0, warnings: 0, errors: 0 };
  const rowResults = [];
  const seenKeys = new Set();

  for (let i = 0; i < parsedRows.length; i += 1) {
    const row = parsedRows[i];
    const companyName = String(row.company || row.Company || '').trim();
    const brandName = String(row.brand || row.Brand || '').trim();
    const modelName = String(row.model_name || row['Model Name'] || '').trim();
    const categoryName = String(row.category || row.Category || '').trim();
    const size = String(row.size || row.Size || '').trim();
    const colour = String(row.colour || row.Colour || row.color || row.Color || '').trim();
    const gearBrakeRaw = String(row.gear_brake || row['Gear / Brake'] || '').trim();

    if (!companyName || !brandName || !modelName || !categoryName) {
      counts.errors += 1;
      rowResults.push({
        row_number: i + 1,
        company: companyName || '—',
        brand: brandName || '—',
        model_name: modelName || '—',
        category: categoryName || '—',
        size: size || 'Standard',
        colour: colour || 'Standard',
        gear_brake: gearBrakeRaw || '—',
        target_action: 'BLOCK',
        status: 'ERROR',
        message: 'Requires Company, Brand, Model Name, and Category',
      });
      continue;
    }

    const gb = parseGearBrake(gearBrakeRaw);
    const vSize = size || 'Standard';
    const vColor = colour || 'Standard';
    const batchKey = `${brandName.toLowerCase()}|${modelName.toLowerCase()}|${vSize.toLowerCase()}|${vColor.toLowerCase()}|${(gb.gear_brake || '').toLowerCase()}`;

    if (seenKeys.has(batchKey)) {
      counts.skipped += 1;
      rowResults.push({
        row_number: i + 1,
        company: companyName,
        brand: brandName,
        model_name: modelName,
        category: categoryName,
        size: vSize,
        colour: vColor,
        gear_brake: gb.gear_brake || '—',
        target_action: 'SKIP_DUPLICATE',
        status: 'SKIPPED',
        message: 'Duplicate row in this file',
      });
      continue;
    }
    seenKeys.add(batchKey);

    const existingMod = await client.query(
      `SELECT cm.id
       FROM cycle_models cm
       JOIN brands b ON b.id = cm.brand_id
       WHERE cm.shop_id = $1 AND LOWER(b.name) = LOWER($2) AND LOWER(cm.name) = LOWER($3)
       LIMIT 1`,
      [shopId, brandName, modelName]
    );

    let variantExists = false;
    if (existingMod.rows.length > 0) {
      const existingVar = await client.query(
        `SELECT id FROM cycle_variants
         WHERE shop_id = $1 AND model_id = $2
           AND LOWER(COALESCE(size, wheel_size, '')) = LOWER($3)
           AND LOWER(COALESCE(color, '')) = LOWER($4)
           AND LOWER(COALESCE(gear_brake, '')) = LOWER($5)
         LIMIT 1`,
        [shopId, existingMod.rows[0].id, vSize, vColor, gb.gear_brake || '']
      );
      variantExists = existingVar.rows.length > 0;
    }

    if (variantExists) {
      counts.skipped += 1;
      rowResults.push({
        row_number: i + 1,
        company: companyName,
        brand: brandName,
        model_name: modelName,
        category: categoryName,
        size: vSize,
        colour: vColor,
        gear_brake: gb.gear_brake || '—',
        target_action: 'SKIP_EXISTING',
        status: 'SKIPPED',
        message: 'Already exists in shop catalog',
      });
    } else {
      const missingAttrs = !size || !colour;
      if (missingAttrs) counts.warnings += 1;
      counts.new += 1;
      rowResults.push({
        row_number: i + 1,
        company: companyName,
        brand: brandName,
        model_name: modelName,
        category: categoryName,
        size: vSize,
        colour: vColor,
        gear_brake: gb.gear_brake || '—',
        target_action: existingMod.rows.length === 0 ? 'CREATE_MODEL + VARIANT' : 'CREATE_VARIANT',
        status: missingAttrs ? 'WARNING' : 'NEW',
        message: missingAttrs
          ? 'Size or Colour blank — will default to Standard'
          : existingMod.rows.length === 0
            ? 'Ready to create new Model & Variant'
            : 'Model exists — ready to add new Variant',
      });
    }
  }

  return {
    database_checked: true,
    counts,
    row_results: rowResults,
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MASTER_ENTITY_TABLE_MAP = {
  categories: 'categories',
  category: 'categories',
  companies: 'companies',
  company: 'companies',
  brands: 'brands',
  brand: 'brands',
  models: 'cycle_models',
  model: 'cycle_models',
  cycle_models: 'cycle_models',
  variants: 'cycle_variants',
  variant: 'cycle_variants',
  cycle_variants: 'cycle_variants',
  attributes: 'master_attributes',
  attribute: 'master_attributes',
  master_attributes: 'master_attributes',
};

/**
 * Bulk soft-delete (deactivate) or restore master records for a single shop.
 * Supports target scope: SELECTED (default), COMPANY, BRAND, CATEGORY, MODEL, VARIANT.
 * Optional explicit cascadeChildren=true propagates to child brands/models/variants.
 * dryRun=true returns exact affected counts without mutating any rows.
 * NEVER executes hard DELETE queries so stock, invoices, and FK history stay intact.
 */
async function bulkDeactivateMastersWithClient(
  client,
  shopId,
  {
    entityType,
    ids,
    isActive = false,
    scope = 'SELECTED',
    scopeId = null,
    cascadeChildren = false,
    dryRun = false,
  }
) {
  const nextActive = Boolean(isActive);
  const normScope = String(scope || 'SELECTED').trim().toUpperCase();
  const allowedScopes = new Set(['SELECTED', 'COMPANY', 'BRAND', 'CATEGORY', 'MODEL', 'VARIANT']);
  if (!allowedScopes.has(normScope)) {
    const err = new Error('Invalid scope. Must be one of: SELECTED, COMPANY, BRAND, CATEGORY, MODEL, VARIANT');
    err.statusCode = 400;
    throw err;
  }

  // Non-SELECTED scope-based soft delete / restore
  if (normScope !== 'SELECTED') {
    const cleanScopeId = String(scopeId || '').trim();
    if (!UUID_REGEX.test(cleanScopeId)) {
      const err = new Error('A valid scope_id UUID is required for scope-based bulk updates');
      err.statusCode = 400;
      throw err;
    }

    const targets = {
      companies: [],
      brands: [],
      cycle_models: [],
      cycle_variants: [],
      categories: [],
    };

    if (normScope === 'COMPANY') {
      const compRes = await client.query(
        `SELECT id FROM companies WHERE shop_id = $1 AND id = $2::uuid`,
        [shopId, cleanScopeId]
      );
      if (compRes.rows.length > 0) {
        targets.companies.push(cleanScopeId);
        if (cascadeChildren) {
          const bRes = await client.query(
            `SELECT id FROM brands WHERE shop_id = $1 AND company_id = $2::uuid`,
            [shopId, cleanScopeId]
          );
          const brandIds = bRes.rows.map((r) => r.id);
          targets.brands.push(...brandIds);
          const mRes = await client.query(
            `SELECT id FROM cycle_models
             WHERE shop_id = $1 AND (company_id = $2::uuid OR ($3::uuid[] IS NOT NULL AND brand_id = ANY($3::uuid[])))`,
            [shopId, cleanScopeId, brandIds.length > 0 ? brandIds : null]
          );
          const modelIds = mRes.rows.map((r) => r.id);
          targets.cycle_models.push(...modelIds);
          if (modelIds.length > 0) {
            const vRes = await client.query(
              `SELECT id FROM cycle_variants WHERE shop_id = $1 AND model_id = ANY($2::uuid[])`,
              [shopId, modelIds]
            );
            targets.cycle_variants.push(...vRes.rows.map((r) => r.id));
          }
        }
      }
    } else if (normScope === 'BRAND') {
      const brRes = await client.query(
        `SELECT id FROM brands WHERE shop_id = $1 AND id = $2::uuid`,
        [shopId, cleanScopeId]
      );
      if (brRes.rows.length > 0) {
        targets.brands.push(cleanScopeId);
        if (cascadeChildren) {
          const mRes = await client.query(
            `SELECT id FROM cycle_models WHERE shop_id = $1 AND brand_id = $2::uuid`,
            [shopId, cleanScopeId]
          );
          const modelIds = mRes.rows.map((r) => r.id);
          targets.cycle_models.push(...modelIds);
          if (modelIds.length > 0) {
            const vRes = await client.query(
              `SELECT id FROM cycle_variants WHERE shop_id = $1 AND model_id = ANY($2::uuid[])`,
              [shopId, modelIds]
            );
            targets.cycle_variants.push(...vRes.rows.map((r) => r.id));
          }
        }
      }
    } else if (normScope === 'CATEGORY') {
      const cRes = await client.query(
        `SELECT id FROM categories WHERE shop_id = $1 AND id = $2::uuid`,
        [shopId, cleanScopeId]
      );
      if (cRes.rows.length > 0) {
        targets.categories.push(cleanScopeId);
        if (cascadeChildren) {
          const mRes = await client.query(
            `SELECT id FROM cycle_models WHERE shop_id = $1 AND category_id = $2::uuid`,
            [shopId, cleanScopeId]
          );
          const modelIds = mRes.rows.map((r) => r.id);
          targets.cycle_models.push(...modelIds);
          if (modelIds.length > 0) {
            const vRes = await client.query(
              `SELECT id FROM cycle_variants WHERE shop_id = $1 AND model_id = ANY($2::uuid[])`,
              [shopId, modelIds]
            );
            targets.cycle_variants.push(...vRes.rows.map((r) => r.id));
          }
        }
      }
    } else if (normScope === 'MODEL') {
      const mRes = await client.query(
        `SELECT id FROM cycle_models WHERE shop_id = $1 AND id = $2::uuid`,
        [shopId, cleanScopeId]
      );
      if (mRes.rows.length > 0) {
        targets.cycle_models.push(cleanScopeId);
        if (cascadeChildren) {
          const vRes = await client.query(
            `SELECT id FROM cycle_variants WHERE shop_id = $1 AND model_id = $2::uuid`,
            [shopId, cleanScopeId]
          );
          targets.cycle_variants.push(...vRes.rows.map((r) => r.id));
        }
      }
    } else if (normScope === 'VARIANT') {
      const vRes = await client.query(
        `SELECT id FROM cycle_variants WHERE shop_id = $1 AND id = $2::uuid`,
        [shopId, cleanScopeId]
      );
      if (vRes.rows.length > 0) {
        targets.cycle_variants.push(cleanScopeId);
      }
    }

    const affectedCounts = {
      companies: 0,
      categories: 0,
      brands: 0,
      models: 0,
      variants: 0,
    };
    const countKeyMap = {
      companies: 'companies',
      categories: 'categories',
      brands: 'brands',
      cycle_models: 'models',
      cycle_variants: 'variants',
    };

    let totalUpdated = 0;
    let totalMatched = 0;
    const updatedIds = [];

    for (const [table, tIds] of Object.entries(targets)) {
      if (tIds.length === 0) continue;
      const uniq = Array.from(new Set(tIds));
      totalMatched += uniq.length;
      if (dryRun) {
        const cntRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM ${table}
           WHERE shop_id = $1 AND id = ANY($2::uuid[]) AND is_active IS DISTINCT FROM $3`,
          [shopId, uniq, nextActive]
        );
        const cnt = cntRes.rows[0]?.cnt || 0;
        affectedCounts[countKeyMap[table]] = cnt;
        totalUpdated += cnt;
      } else {
        const updRes = await client.query(
          `UPDATE ${table}
           SET is_active = $1, updated_at = NOW()
           WHERE shop_id = $2 AND id = ANY($3::uuid[]) AND is_active IS DISTINCT FROM $1
           RETURNING *`,
          [nextActive, shopId, uniq]
        );
        for (const row of updRes.rows) {
          await enqueueSync(client, shopId, table, row.id, 'UPDATE', row);
          updatedIds.push(row.id);
        }
        affectedCounts[countKeyMap[table]] = updRes.rows.length;
        totalUpdated += updRes.rows.length;
      }
    }

    const skipped = totalMatched === 0 ? 1 : Math.max(0, totalMatched - totalUpdated);
    return {
      scope: normScope,
      scope_id: cleanScopeId,
      cascade_children: Boolean(cascadeChildren),
      dry_run: Boolean(dryRun),
      updated: totalUpdated,
      deactivated: nextActive ? 0 : totalUpdated,
      restored: nextActive ? totalUpdated : 0,
      skipped,
      affected_counts: affectedCounts,
      updated_ids: updatedIds,
    };
  }

  const key = String(entityType || '').trim().toLowerCase();
  const table = MASTER_ENTITY_TABLE_MAP[key];
  if (!table) {
    const err = new Error(
      'Invalid entity_type. Must be one of: categories, companies, brands, models, variants, attributes'
    );
    err.statusCode = 400;
    throw err;
  }

  if (!Array.isArray(ids) || ids.length === 0) {
    const err = new Error('ids must be a non-empty array');
    err.statusCode = 400;
    throw err;
  }

  // Deduplicate IDs while tracking invalid UUIDs as skipped
  const uniqueRaw = Array.from(new Set(ids.map((v) => String(v || '').trim()).filter(Boolean)));
  const validIds = [];
  let skipped = 0;
  for (const rawId of uniqueRaw) {
    if (UUID_REGEX.test(rawId)) validIds.push(rawId);
    else skipped += 1;
  }

  if (validIds.length === 0) {
    return nextActive
      ? { scope: 'SELECTED', dry_run: Boolean(dryRun), updated: 0, restored: 0, deactivated: 0, skipped, updated_ids: [] }
      : { scope: 'SELECTED', dry_run: Boolean(dryRun), updated: 0, deactivated: 0, skipped, updated_ids: [] };
  }

  if (dryRun) {
    const cntRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM ${table}
       WHERE shop_id = $1 AND id = ANY($2::uuid[]) AND is_active IS DISTINCT FROM $3`,
      [shopId, validIds, nextActive]
    );
    const cnt = cntRes.rows[0]?.cnt || 0;
    skipped += Math.max(0, validIds.length - cnt);
    return {
      scope: 'SELECTED',
      dry_run: true,
      updated: cnt,
      deactivated: nextActive ? 0 : cnt,
      restored: nextActive ? cnt : 0,
      skipped,
      affected_counts: { [key]: cnt },
      updated_ids: [],
    };
  }

  const res = await client.query(
    `UPDATE ${table}
     SET is_active = $1, updated_at = NOW()
     WHERE shop_id = $2
       AND id = ANY($3::uuid[])
       AND is_active IS DISTINCT FROM $1
     RETURNING *`,
    [nextActive, shopId, validIds]
  );

  for (const row of res.rows) {
    await enqueueSync(client, shopId, table, row.id, 'UPDATE', row);
  }

  const updatedCount = res.rows.length;
  skipped += Math.max(0, validIds.length - updatedCount);

  return nextActive
    ? {
        scope: 'SELECTED',
        updated: updatedCount,
        restored: updatedCount,
        deactivated: 0,
        skipped,
        updated_ids: res.rows.map((r) => r.id),
      }
    : {
        scope: 'SELECTED',
        updated: updatedCount,
        deactivated: updatedCount,
        skipped,
        updated_ids: res.rows.map((r) => r.id),
      };
}

// ----------------------------------------------------------------------------
// Trinity Cycles Excel Import (15-day stock list refresh: Pargaon WH & Ludhiana WH)
// ----------------------------------------------------------------------------

function titleCaseWord(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function normalizeWheelSize(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (/^700\s*C$/i.test(s)) return '700C';
  const m = s.match(/(\d+(?:\.\d+)?)\s*(?:"|''|INCH|IN|T)?$/i);
  if (m) return `${m[1]}T`;
  return s;
}

function parseNumericCell(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'object' && val.result !== undefined) return parseNumericCell(val.result);
  const cleaned = String(val).replace(/[₹$,\s]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function cellText(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (val.text !== undefined) return String(val.text).trim();
    if (Array.isArray(val.richText)) return val.richText.map((t) => t.text || '').join('').trim();
    if (val.result !== undefined) return String(val.result).trim();
  }
  return String(val).trim();
}

function parseTrinityItemName(rawName, explicitSize = '', explicitSsMs = '') {
  const original = String(rawName || '').replace(/\s+/g, ' ').trim();
  if (!original) {
    return {
      brand: 'Trinity',
      model_name: '',
      size: 'Standard',
      color: 'Standard',
      gear_brake: '',
      category: 'MTB (Mountain Bike)',
      is_e_cycle: false,
    };
  }

  // Extract parenthesized colour e.g. "(GREY/SILVER)"
  let color = '';
  const parenMatches = [...original.matchAll(/\(([^)]+)\)/g)];
  let working = original;
  for (let i = parenMatches.length - 1; i >= 0; i -= 1) {
    const inside = parenMatches[i][1].trim();
    // Skip pure spec tags like "(21S)" or "(SS)"
    if (inside && !/^\d+\s*S$/i.test(inside) && !/^(SS|MS|DISC|IBC)$/i.test(inside)) {
      color = titleCaseWord(inside.replace(/\s*\/\s*/g, '/'));
      working = working.replace(parenMatches[i][0], ' ');
      break;
    }
  }

  // Strip trailing model year e.g. 2025 / 2026 / 2027
  working = working.replace(/\b20[2-3]\d\b/g, ' ').replace(/\s+/g, ' ').trim();

  // Extract wheel size if present in Item Name
  let size = normalizeWheelSize(explicitSize);
  if (!size) {
    const sizeMatch = working.match(/\b(700\s*C|\d{2}(?:\.\d)?\s*(?:"|''|T|INCH))\b/i);
    if (sizeMatch) {
      size = normalizeWheelSize(sizeMatch[1]);
      working = working.replace(sizeMatch[0], ' ');
    }
  }

  // Extract SS/MS & speed/brake cues
  const ssMsRaw = String(explicitSsMs || '').trim().toUpperCase();
  const hasMultiSpeed =
    ssMsRaw === 'MS' ||
    /\b(21\s*S|24\s*S|27\s*S|7\s*S|18\s*S|MULTI\s*SPEED|GEAR|MS)\b/i.test(original);
  const hasSingleSpeed = ssMsRaw === 'SS' || /\b(SINGLE\s*SPEED|\bSS\b)\b/i.test(original);
  const hasDisc = /\bDISC\b|DUAL\s*DISC|HYD\s*DISC|MECH\s*DISC/i.test(original);
  const hasHydDisc = /\bHYD(?:RAULIC)?\s*DISC\b/i.test(original);
  const hasVBrake = /\bV[-\s]?BRAKE\b/i.test(original);
  const hasCaliper = /\bCALIPER\b/i.test(original);

  let gearPart = '';
  const speedMatch = original.match(/\b(7|18|21|24|27)\s*S\b/i);
  if (speedMatch) gearPart = `${speedMatch[1]} Speed`;
  else if (hasMultiSpeed) gearPart = 'Multi Speed';
  else if (hasSingleSpeed) gearPart = 'Single Speed';

  let brakePart = '';
  if (hasHydDisc) brakePart = 'Hydraulic Disc';
  else if (hasDisc) brakePart = 'Mechanical Disc';
  else if (hasVBrake) brakePart = 'V-Brake';
  else if (hasCaliper) brakePart = 'Caliper';

  const gearBrake = [gearPart, brakePart].filter(Boolean).join(' / ');

  // Split brand (first token) vs model name
  working = working.replace(/[-–—,/]+$/g, '').replace(/\s+/g, ' ').trim();
  const tokens = working.split(' ').filter(Boolean);
  const brand = tokens.length > 0 ? titleCaseWord(tokens[0]) : 'Trinity';
  const modelCore = tokens.length > 1 ? tokens.slice(1).join(' ') : working;
  const modelName = titleCaseWord(modelCore || original)
    .replace(/\b(Ss|Ms|Mtb|Ibc|Dd|Fs|Sp|Jr)\b/g, (m) => m.toUpperCase())
    .trim();

  // Infer category
  const numericSize = parseFloat(String(size || '').replace(/[^\d.]/g, '')) || 0;
  const isECycle = /\b(E-CYCLE|E-BIKE|ELECTRIC|ECTRO|LITHIUM|BATTERY)\b/i.test(original);
  let category = 'MTB (Mountain Bike)';
  if (isECycle) category = 'E-Cycles';
  else if (/LADY|LADIES|GIRL|WOMEN|STEP[-\s]?THROUGH/i.test(original)) category = 'Ladies Cycles';
  else if (size === '700C' || /\b(HYBRID|ROAD|GRAVEL)\b/i.test(original)) category = 'Hybrid / Road';
  else if (numericSize > 0 && numericSize <= 20) category = 'Kids Cycles';
  else if (hasMultiSpeed) category = 'Gear Cycles';
  else if (/\bFOLDING\b/i.test(original)) category = 'Folding Cycles';

  return {
    brand: brand || 'Trinity',
    model_name: modelName || titleCaseWord(original),
    size: size || 'Standard',
    color: color || 'Standard',
    gear_brake: gearBrake,
    category,
    is_e_cycle: isECycle,
  };
}

function detectTrinityHeaderRow(aoaRows) {
  const limit = Math.min(Array.isArray(aoaRows) ? aoaRows.length : 0, 25);
  for (let r = 0; r < limit; r += 1) {
    const row = Array.isArray(aoaRows[r]) ? aoaRows[r] : [];
    const normalized = row.map((c) => cellText(c).toLowerCase().replace(/\s+/g, ' ').trim());
    const hasItemName = normalized.some(
      (h) => h === 'item name' || h === 'item description' || h.includes('item name')
    );
    const hasAnchor = normalized.some(
      (h) =>
        h === 'item code' ||
        h === 'bdp' ||
        h === 'mrp' ||
        h === 'uom' ||
        h.includes('item code')
    );
    if (hasItemName && hasAnchor) {
      return { headerIndex: r, headers: normalized };
    }
  }
  return null;
}

function extractTrinityRowsFromWorkbook(workbook) {
  const rawRows = [];
  const sheetsScanned = [];

  workbook.eachSheet((worksheet) => {
    const sheetName = String(worksheet.name || '').trim();
    const aoa = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const vals = [];
      const maxCol = Math.max(row.cellCount || 0, 20);
      for (let c = 1; c <= maxCol; c += 1) {
        vals.push(row.getCell(c).value);
      }
      aoa[rowNumber - 1] = vals;
    });

    const detected = detectTrinityHeaderRow(aoa);
    if (!detected) return;
    sheetsScanned.push(sheetName);

    const { headerIndex, headers } = detected;
    const findCol = (matcher) => headers.findIndex(matcher);

    const idxItemName = findCol((h) => h === 'item name' || h.includes('item name') || h === 'item description');
    const idxItemCode = findCol((h) => h === 'item code' || h.includes('item code') || h === 'sku' || h === 'code');
    const idxUom = findCol((h) => h === 'uom' || h === 'unit');
    const idxBdp = findCol((h) => h === 'bdp' || h.includes('bdp') || h === 'dealer price' || h === 'purchase rate');
    const idxMrp = findCol((h) => h === 'mrp' || h.includes('mrp'));
    const idxScheme = findCol((h) => h === 'scheme');
    const idxMonthScheme = findCol((h) => h.includes('scheme') && h !== 'scheme');
    const idxSize = findCol((h) => h === 'size' || h === 'wheel size');
    const idxSsMs = findCol((h) => h === 'ss/ms' || h.includes('ss/ms') || h === 'gear');

    for (let r = headerIndex + 1; r < aoa.length; r += 1) {
      const row = aoa[r];
      if (!row) continue;
      const itemName = idxItemName >= 0 ? cellText(row[idxItemName]) : '';
      const itemCode = idxItemCode >= 0 ? cellText(row[idxItemCode]) : '';
      if (!itemName && !itemCode) continue;
      // Skip sub-header / total rows
      if (/^(total|grand total|sub ?total|sr\.?\s*no|s\.?\s*no)/i.test(itemName)) continue;

      const uom = idxUom >= 0 ? cellText(row[idxUom]) : 'PCS';
      const bdp = idxBdp >= 0 ? parseNumericCell(row[idxBdp]) : null;
      const mrp = idxMrp >= 0 ? parseNumericCell(row[idxMrp]) : null;
      const scheme = idxScheme >= 0 ? cellText(row[idxScheme]) : '';
      const monthScheme = idxMonthScheme >= 0 ? cellText(row[idxMonthScheme]) : '';
      const sizeRaw = idxSize >= 0 ? cellText(row[idxSize]) : '';
      const ssMsRaw = idxSsMs >= 0 ? cellText(row[idxSsMs]) : '';

      rawRows.push({
        sheet: sheetName,
        row_number: r + 1,
        item_name: itemName,
        item_code: itemCode,
        uom: uom || 'PCS',
        bdp,
        mrp,
        scheme,
        november_scheme: monthScheme,
        size: sizeRaw,
        ss_ms: ssMsRaw,
      });
    }
  });

  return { rows: rawRows, sheets_scanned: sheetsScanned };
}

function normalizeTrinityRow(row, idx) {
  const itemName = String(row.item_name || row['Item Name'] || '').trim();
  const itemCode = String(row.item_code || row['Item Code'] || row.sku || '').trim();
  const uom = String(row.uom || row.UOM || 'PCS').trim().toUpperCase() || 'PCS';
  const bdp = parseNumericCell(row.bdp ?? row.BDP ?? row.purchase_rate ?? row.cost);
  const mrp = parseNumericCell(row.mrp ?? row.MRP);
  const scheme = String(row.scheme || row.Scheme || '').trim();
  const novScheme = String(row.november_scheme || row['NOVEMBER SCHEME'] || row.month_scheme || '').trim();
  const sizeRaw = String(row.size || row.Size || '').trim();
  const ssMsRaw = String(row.ss_ms || row['SS/MS'] || '').trim();
  const sheet = String(row.sheet || '').trim();

  const parsed = parseTrinityItemName(itemName, sizeRaw, ssMsRaw);
  const brand = String(row.brand || parsed.brand || 'Trinity').trim();
  const modelName = String(row.model_name || parsed.model_name || '').trim();
  const size = String(parsed.size || 'Standard').trim();
  const color = String(parsed.color || 'Standard').trim();
  const category = String(row.category || parsed.category || 'MTB (Mountain Bike)').trim();
  const gearBrake = String(row.gear_brake || parsed.gear_brake || '').trim();
  const sku =
    itemCode ||
    `${brand.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase()}-${modelName
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 8)
      .toUpperCase()}-${size.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}-${color
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'STD'}`;

  return {
    row_number: row.row_number || idx + 1,
    sheet,
    item_name: itemName,
    item_code: itemCode,
    sku: sku.slice(0, 100),
    uom,
    bdp: bdp !== null && bdp >= 0 ? bdp : 0,
    mrp: mrp !== null && mrp >= 0 ? mrp : 0,
    scheme,
    november_scheme: novScheme,
    ss_ms: ssMsRaw,
    brand,
    model_name: modelName,
    category,
    size,
    color,
    gear_brake: gearBrake,
    is_e_cycle: Boolean(parsed.is_e_cycle),
  };
}

async function findExistingTrinityVariant(client, shopId, norm) {
  // 1) Exact SKU / Item Code match inside shop
  if (norm.sku) {
    const bySku = await client.query(
      `SELECT v.*, m.name AS model_name, m.specs_json
       FROM cycle_variants v
       JOIN cycle_models m ON m.id = v.model_id
       WHERE v.shop_id = $1
         AND (LOWER(v.sku) = LOWER($2) OR LOWER(COALESCE(v.sku_code, '')) = LOWER($2))
       LIMIT 1`,
      [shopId, norm.sku]
    );
    if (bySku.rows.length > 0) return bySku.rows[0];
  }

  // 2) Fallback match by brand + model + size + color
  const byAttrs = await client.query(
    `SELECT v.*, m.name AS model_name, m.specs_json
     FROM cycle_variants v
     JOIN cycle_models m ON m.id = v.model_id
     JOIN brands b ON b.id = m.brand_id
     WHERE v.shop_id = $1
       AND LOWER(b.name) = LOWER($2)
       AND LOWER(m.name) = LOWER($3)
       AND LOWER(COALESCE(v.size, v.wheel_size, '')) = LOWER($4)
       AND LOWER(COALESCE(v.color, '')) = LOWER($5)
     LIMIT 1`,
    [shopId, norm.brand, norm.model_name, norm.size, norm.color]
  );
  return byAttrs.rows[0] || null;
}

async function validateTrinityImportWithClient(client, shopId, { rows = [] }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error('No warehouse stock rows found in the uploaded file.');
    err.statusCode = 400;
    throw err;
  }

  // Preload shop variants into in-memory maps for fast O(1) lookup across large multi-sheet files
  const existingVarsRes = await client.query(
    `SELECT v.id, v.sku, v.sku_code, v.size, v.wheel_size, v.color,
            m.name AS model_name, b.name AS brand_name
     FROM cycle_variants v
     JOIN cycle_models m ON m.id = v.model_id
     JOIN brands b ON b.id = m.brand_id
     WHERE v.shop_id = $1`,
    [shopId]
  );
  const bySku = new Map();
  const byAttr = new Map();
  for (const v of existingVarsRes.rows) {
    if (v.sku) bySku.set(String(v.sku).toLowerCase(), v);
    if (v.sku_code) bySku.set(String(v.sku_code).toLowerCase(), v);
    const ak = `${String(v.brand_name || '').toLowerCase()}|${String(v.model_name || '').toLowerCase()}|${String(v.size || v.wheel_size || '').toLowerCase()}|${String(v.color || '').toLowerCase()}`;
    byAttr.set(ak, v);
  }

  const counts = { created: 0, updated: 0, skipped: 0, errors: 0 };
  const rowResults = [];
  const seenKeys = new Set();

  for (let i = 0; i < rows.length; i += 1) {
    const norm = normalizeTrinityRow(rows[i], i);
    if (!norm.item_name || !norm.model_name) {
      counts.errors += 1;
      rowResults.push({
        ...norm,
        action: 'ERROR',
        status: 'ERROR',
        message: 'Missing Item Name',
      });
      continue;
    }

    const dedupeKey = (norm.item_code || `${norm.brand}|${norm.model_name}|${norm.size}|${norm.color}`).toLowerCase();
    if (seenKeys.has(dedupeKey)) {
      counts.skipped += 1;
      rowResults.push({
        ...norm,
        action: 'SKIP_DUPLICATE',
        status: 'SKIPPED',
        message: 'Duplicate item across sheets in this file',
      });
      continue;
    }
    seenKeys.add(dedupeKey);

    const attrKey = `${norm.brand.toLowerCase()}|${norm.model_name.toLowerCase()}|${norm.size.toLowerCase()}|${norm.color.toLowerCase()}`;
    const existing = (norm.sku && bySku.get(norm.sku.toLowerCase())) || byAttr.get(attrKey) || null;
    if (existing) {
      counts.updated += 1;
      rowResults.push({
        ...norm,
        action: 'UPDATE',
        status: 'UPDATE',
        message: `Will refresh pricing (BDP ₹${norm.bdp}, MRP ₹${norm.mrp})`,
      });
    } else {
      counts.created += 1;
      rowResults.push({
        ...norm,
        action: 'CREATE',
        status: 'CREATE',
        message: `Ready to create variant (0 PCS stock) → ${norm.brand}`,
      });
    }
  }

  return {
    company: 'Trinity Cycles',
    database_checked: true,
    counts,
    row_results: rowResults,
  };
}

async function importTrinityWithClient(client, shopId, { rows = [], companyName = 'Trinity Cycles' }) {
  if (!Array.isArray(rows) || rows.length === 0) {
    const err = new Error('No Trinity Cycles rows found in the uploaded file.');
    err.statusCode = 400;
    throw err;
  }

  const targetCompany = String(companyName || 'Trinity Cycles').trim() || 'Trinity Cycles';
  const { company } = await ensureCompanyWithClient(
    client,
    shopId,
    targetCompany,
    'Trinity Cycles India Pvt Ltd'
  );
  if (company && !company.is_active) {
    await client.query(`UPDATE companies SET is_active = TRUE, updated_at = NOW() WHERE id = $1`, [company.id]);
  }

  // Preload shop masters sequentially into in-memory Maps (avoids pg@9 concurrent query deprecation on single client)
  const brandsPre = await client.query(`SELECT * FROM brands WHERE shop_id = $1 AND company_id = $2`, [shopId, company.id]);
  const catsPre = await client.query(`SELECT * FROM categories WHERE shop_id = $1`, [shopId]);
  const modsPre = await client.query(`SELECT * FROM cycle_models WHERE shop_id = $1`, [shopId]);
  const varsPre = await client.query(
    `SELECT v.*, m.name AS model_name, b.name AS brand_name
     FROM cycle_variants v
     JOIN cycle_models m ON m.id = v.model_id
     JOIN brands b ON b.id = m.brand_id
     WHERE v.shop_id = $1`,
    [shopId]
  );
  const attrsPre = await client.query(`SELECT id, attribute_type, value, is_active FROM master_attributes WHERE shop_id = $1`, [shopId]);

  const brandCache = new Map(brandsPre.rows.map((b) => [String(b.name).toLowerCase(), b]));
  const catCache = new Map(catsPre.rows.map((c) => [String(c.name).toLowerCase(), c]));
  const modCache = new Map(modsPre.rows.map((m) => [`${m.brand_id}|${String(m.name).toLowerCase()}`, m]));
  const varBySku = new Map();
  const varByAttr = new Map();
  for (const v of varsPre.rows) {
    if (v.sku) varBySku.set(String(v.sku).toLowerCase(), v);
    if (v.sku_code) varBySku.set(String(v.sku_code).toLowerCase(), v);
    varByAttr.set(
      `${String(v.brand_name || '').toLowerCase()}|${String(v.model_name || '').toLowerCase()}|${String(v.size || v.wheel_size || '').toLowerCase()}|${String(v.color || '').toLowerCase()}`,
      v
    );
  }
  const attrCache = new Set(
    attrsPre.rows.filter((a) => a.is_active).map((a) => `${a.attribute_type}|${String(a.value).toLowerCase()}`)
  );

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let errors = 0;
  const rowResults = [];
  const seenKeys = new Set();

  for (let i = 0; i < rows.length; i += 1) {
    const norm = normalizeTrinityRow(rows[i], i);
    if (!norm.item_name || !norm.model_name) {
      errors += 1;
      rowResults.push({
        ...norm,
        status: 'ERROR',
        message: 'Missing Item Name',
      });
      continue;
    }

    const dedupeKey = (norm.item_code || `${norm.brand}|${norm.model_name}|${norm.size}|${norm.color}`).toLowerCase();
    if (seenKeys.has(dedupeKey)) {
      skipped += 1;
      rowResults.push({
        ...norm,
        status: 'SKIPPED',
        message: 'Duplicate item across sheets in this file',
      });
      continue;
    }
    seenKeys.add(dedupeKey);

    try {
      const brandKey = norm.brand.toLowerCase();
      let brand = brandCache.get(brandKey);
      if (!brand) {
        const res = await ensureBrandWithClient(client, shopId, company.id, norm.brand);
        brand = res.brand;
        if (brand) brandCache.set(brandKey, brand);
      }
      if (brand && !brand.is_active) {
        await client.query(`UPDATE brands SET is_active = TRUE, updated_at = NOW() WHERE id = $1`, [brand.id]);
        brand.is_active = true;
      }

      const catKey = norm.category.toLowerCase();
      let category = catCache.get(catKey);
      if (!category) {
        const res = await ensureCategoryWithClient(client, shopId, norm.category, null, norm.is_e_cycle);
        category = res.category;
        if (category) catCache.set(catKey, category);
      }
      if (category && !category.is_active) {
        await client.query(`UPDATE categories SET is_active = TRUE, updated_at = NOW() WHERE id = $1`, [category.id]);
        category.is_active = true;
      }

      const gb = parseGearBrake(norm.gear_brake);
      for (const [aType, aVal] of [
        ['WHEEL_SIZE', norm.size],
        ['COLOUR', norm.color],
        ['GEAR_BRAKE', gb.gear_brake],
      ]) {
        if (!aVal) continue;
        const aKey = `${aType}|${String(aVal).toLowerCase()}`;
        if (!attrCache.has(aKey)) {
          await upsertCustomAttributeWithClient(client, shopId, aType, aVal);
          attrCache.add(aKey);
        }
      }

      // Upsert model using in-memory cache
      const modKey = `${brand.id}|${norm.model_name.toLowerCase()}`;
      let modelRow = modCache.get(modKey) || null;

      const pricingMeta = {
        item_name: norm.item_name,
        item_code: norm.item_code || norm.sku,
        bdp: norm.bdp,
        purchase_rate: norm.bdp,
        mrp: norm.mrp,
        uom: norm.uom,
        scheme: norm.scheme || null,
        november_scheme: norm.november_scheme || null,
        ss_ms: norm.ss_ms || null,
        warehouse: norm.sheet || null,
        updated_at: new Date().toISOString(),
      };

      if (!modelRow) {
        const modId = crypto.randomUUID();
        const specs = { trinity_pricing: { [norm.sku]: pricingMeta } };
        const modIns = await client.query(
          `INSERT INTO cycle_models (
             id, shop_id, company_id, brand_id, category_id, name,
             is_e_cycle, is_electric, hsn_code, gst_rate, warranty_months, unit_uqc,
             gear_spec, brake_spec, gear_brake, wheel_type, cycle_type,
             specs_json, is_active
           )
           VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $7, '87120010', 5.0, 12, 'PCS',
             $8, $9, $10, $11, $12,
             $13::jsonb, TRUE
           )
           RETURNING *`,
          [
            modId,
            shopId,
            company.id,
            brand.id,
            category.id,
            norm.model_name,
            norm.is_e_cycle,
            gb.gear_spec,
            gb.brake_spec,
            gb.gear_brake,
            norm.size || null,
            norm.is_e_cycle ? 'Electric Cycle (E-Cycle)' : 'Standard Bicycle',
            JSON.stringify(specs),
          ]
        );
        modelRow = modIns.rows[0];
        modCache.set(modKey, modelRow);
        await enqueueSync(client, shopId, 'cycle_models', modId, 'INSERT', modelRow);
      } else {
        const nextSpecs = {
          ...(modelRow.specs_json && typeof modelRow.specs_json === 'object' ? modelRow.specs_json : {}),
        };
        nextSpecs.trinity_pricing = {
          ...(nextSpecs.trinity_pricing && typeof nextSpecs.trinity_pricing === 'object'
            ? nextSpecs.trinity_pricing
            : {}),
          [norm.sku]: pricingMeta,
        };
        const modUpd = await client.query(
          `UPDATE cycle_models
           SET company_id = $1,
               is_active = TRUE,
               specs_json = $2::jsonb,
               updated_at = NOW()
           WHERE id = $3 AND shop_id = $4
           RETURNING *`,
          [company.id, JSON.stringify(nextSpecs), modelRow.id, shopId]
        );
        modelRow = modUpd.rows[0] || modelRow;
        modCache.set(modKey, modelRow);
        await enqueueSync(client, shopId, 'cycle_models', modelRow.id, 'UPDATE', modelRow);
      }

      // Upsert variant using preloaded in-memory Maps
      const varAttrKey = `${norm.brand.toLowerCase()}|${norm.model_name.toLowerCase()}|${norm.size.toLowerCase()}|${norm.color.toLowerCase()}`;
      const existingVar = (norm.sku && varBySku.get(norm.sku.toLowerCase())) || varByAttr.get(varAttrKey) || null;
      if (existingVar) {
        const varUpd = await client.query(
          `UPDATE cycle_variants
           SET mrp = CASE WHEN $1::numeric > 0 THEN $1::numeric ELSE mrp END,
               default_selling_price = CASE
                 WHEN COALESCE(default_selling_price, 0) = 0 AND $1::numeric > 0 THEN $1::numeric
                 ELSE default_selling_price
               END,
               size = COALESCE(NULLIF($2, ''), size),
               wheel_size = COALESCE(NULLIF($2, ''), wheel_size),
               color = COALESCE(NULLIF($3, ''), color),
               gear_spec = COALESCE(NULLIF($4, ''), gear_spec),
               gear_brake = COALESCE(NULLIF($5, ''), gear_brake),
               is_active = TRUE,
               updated_at = NOW()
           WHERE id = $6 AND shop_id = $7
           RETURNING *`,
          [norm.mrp, norm.size, norm.color, gb.gear_spec || '', gb.gear_brake || '', existingVar.id, shopId]
        );
        varBySku.set(norm.sku.toLowerCase(), varUpd.rows[0]);
        varByAttr.set(varAttrKey, varUpd.rows[0]);
        await enqueueSync(client, shopId, 'cycle_variants', existingVar.id, 'UPDATE', varUpd.rows[0]);
        updated += 1;
        rowResults.push({
          ...norm,
          variant_id: existingVar.id,
          status: 'UPDATED',
          message: `Updated BDP ₹${norm.bdp} / MRP ₹${norm.mrp}`,
        });
      } else {
        const varId = crypto.randomUUID();
        const varIns = await client.query(
          `INSERT INTO cycle_variants (
             id, shop_id, model_id, sku, sku_code, wheel_size, size, color,
             gear_spec, gear_brake, mrp, default_selling_price, default_gst_rate, min_stock_alert, unit_uqc, is_active
           )
           VALUES ($1, $2, $3, $4, $4, $5, $5, $6, $7, $8, $9, $9, 5.0, 2, 'PCS', TRUE)
           RETURNING *`,
          [
            varId,
            shopId,
            modelRow.id,
            norm.sku,
            norm.size,
            norm.color,
            gb.gear_spec,
            gb.gear_brake,
            norm.mrp,
          ]
        );
        varBySku.set(norm.sku.toLowerCase(), varIns.rows[0]);
        varByAttr.set(varAttrKey, varIns.rows[0]);
        await enqueueSync(client, shopId, 'cycle_variants', varId, 'INSERT', varIns.rows[0]);
        created += 1;
        rowResults.push({
          ...norm,
          variant_id: varId,
          status: 'CREATED',
          message: `Created (${norm.sku}) — BDP ₹${norm.bdp} / MRP ₹${norm.mrp}`,
        });
      }
    } catch (rowErr) {
      errors += 1;
      rowResults.push({
        ...norm,
        status: 'ERROR',
        message: rowErr.message || 'Failed to upsert item',
      });
    }
  }

  return {
    company: targetCompany,
    counts: { created, updated, skipped, errors },
    row_results: rowResults,
  };
}

module.exports = {
  STANDARD_CATEGORIES,
  STANDARD_COMPANIES_AND_BRANDS,
  STANDARD_ATTRIBUTES_BY_TYPE,
  DEFAULT_ATTRIBUTES,
  ALLOWED_ATTRIBUTE_TYPES,
  parseGearBrake,
  enqueueSync,
  ensureDefaultAttributesWithClient,
  upsertCustomAttributeWithClient,
  ensureCompanyWithClient,
  ensureBrandWithClient,
  ensureCategoryWithClient,
  seedMasterDefaultsWithClient,
  importMasterCsvWithClient,
  validateMasterCsvWithClient,
  bulkDeactivateMastersWithClient,
  parseTrinityItemName,
  detectTrinityHeaderRow,
  extractTrinityRowsFromWorkbook,
  validateTrinityImportWithClient,
  importTrinityWithClient,
};
