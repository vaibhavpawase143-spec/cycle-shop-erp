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

async function ensureDefaultAttributesWithClient(client, shopId) {
  let added = 0;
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
    }
  }
  return added;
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

async function seedMasterDefaultsWithClient(client, shopId) {
  let categoriesAdded = 0;
  let companiesAdded = 0;
  let brandsAdded = 0;

  for (const cat of STANDARD_CATEGORIES) {
    const { created } = await ensureCategoryWithClient(
      client,
      shopId,
      cat.name,
      cat.description,
      cat.is_e_cycle_category
    );
    if (created) categoriesAdded += 1;
  }

  for (const entry of STANDARD_COMPANIES_AND_BRANDS) {
    const { company, created: compCreated } = await ensureCompanyWithClient(
      client,
      shopId,
      entry.company,
      entry.region || null
    );
    if (compCreated) companiesAdded += 1;
    if (!company?.id) continue;

    for (const brandName of entry.brands) {
      const { created: brandCreated } = await ensureBrandWithClient(client, shopId, company.id, brandName);
      if (brandCreated) brandsAdded += 1;
    }
  }

  const attributesAdded = await ensureDefaultAttributesWithClient(client, shopId);

  return {
    categories_added: categoriesAdded,
    companies_added: companiesAdded,
    brands_added: brandsAdded,
    attributes_added: attributesAdded,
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
};
