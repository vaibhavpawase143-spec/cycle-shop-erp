const crypto = require('crypto');

const STANDARD_CATEGORIES = [
  { name: 'Bicycles', is_e_cycle_category: false, description: 'Standard pedal bicycles' },
  { name: 'E-Cycles (Electric)', is_e_cycle_category: true, description: 'Battery & motor assisted electric cycles' },
  { name: 'Kids Cycles', is_e_cycle_category: false, description: '12T to 20T kids bicycles' },
  { name: 'MTB (Mountain Bike)', is_e_cycle_category: false, description: 'All-terrain & suspension mountain bikes' },
  { name: 'Gear Cycles', is_e_cycle_category: false, description: 'Multi-speed geared bicycles' },
  { name: 'Hybrid / Road Cycles', is_e_cycle_category: false, description: 'City commute & 700C fitness road bikes' },
  { name: 'Ladies Cycles', is_e_cycle_category: false, description: 'Step-through ladies & girls bicycles' },
];

const STANDARD_COMPANIES_AND_BRANDS = [
  { company: 'Hero Cycles', brands: ['Hero', 'Hero Lectro', 'Hero Sprint'] },
  { company: 'TI Cycles', brands: ['Hercules', 'BSA', 'Montra'] },
  { company: 'Firefox Bikes', brands: ['Firefox'] },
  { company: 'Avon Cycles', brands: ['Avon'] },
  { company: 'Atlas Cycles', brands: ['Atlas'] },
  { company: 'Ninety One', brands: ['Ninety One'] },
  { company: 'Tata Stryder', brands: ['Stryder'] },
  { company: 'Leader Cycles', brands: ['Leader'] },
  { company: 'EMotorad', brands: ['EMotorad'] },
  { company: 'Geekay', brands: ['Geekay'] },
];

const STANDARD_ATTRIBUTES_BY_TYPE = {
  WHEEL_SIZE: ['12T', '14T', '16T', '20T', '24T', '26T', '27.5T', '29T'],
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
  ],
  GEAR: ['Single Speed', '7 Speed', '18 Speed', '21 Speed', '24 Speed', '27 Speed'],
  BRAKE: ['V-Brake / Caliper', 'Mechanical Disc', 'Hydraulic Disc', 'Coaster Brake'],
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

async function seedMasterDefaultsWithClient(client, shopId) {
  let categoriesAdded = 0;
  let companiesAdded = 0;
  let brandsAdded = 0;

  // 1. Seed Standard Categories
  for (const cat of STANDARD_CATEGORIES) {
    const existing = await client.query(
      `SELECT id FROM categories WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
      [shopId, cat.name]
    );
    if (existing.rows.length === 0) {
      const catId = crypto.randomUUID();
      const ins = await client.query(
        `INSERT INTO categories (id, shop_id, name, description, is_e_cycle_category, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (shop_id, name) DO NOTHING
         RETURNING *`,
        [catId, shopId, cat.name, cat.description, Boolean(cat.is_e_cycle_category)]
      );
      if (ins.rows.length > 0) {
        categoriesAdded += 1;
        await enqueueSync(client, shopId, 'categories', catId, 'INSERT', ins.rows[0]);
      }
    }
  }

  // 2. Seed Standard Companies & Brands
  for (const entry of STANDARD_COMPANIES_AND_BRANDS) {
    let companyId = null;
    const existingComp = await client.query(
      `SELECT id FROM companies WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
      [shopId, entry.company]
    );
    if (existingComp.rows.length > 0) {
      companyId = existingComp.rows[0].id;
    } else {
      const newCompId = crypto.randomUUID();
      const compIns = await client.query(
        `INSERT INTO companies (id, shop_id, name, is_active)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (shop_id, name) DO NOTHING
         RETURNING *`,
        [newCompId, shopId, entry.company]
      );
      if (compIns.rows.length > 0) {
        companyId = compIns.rows[0].id;
        companiesAdded += 1;
        await enqueueSync(client, shopId, 'companies', companyId, 'INSERT', compIns.rows[0]);
      } else {
        const refetch = await client.query(
          `SELECT id FROM companies WHERE shop_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
          [shopId, entry.company]
        );
        companyId = refetch.rows[0]?.id || null;
      }
    }

    if (!companyId) continue;

    for (const brandName of entry.brands) {
      const existingBrand = await client.query(
        `SELECT id FROM brands WHERE shop_id = $1 AND company_id = $2 AND LOWER(name) = LOWER($3) LIMIT 1`,
        [shopId, companyId, brandName]
      );
      if (existingBrand.rows.length === 0) {
        const brandId = crypto.randomUUID();
        const brandIns = await client.query(
          `INSERT INTO brands (id, shop_id, company_id, name, is_active)
           VALUES ($1, $2, $3, $4, TRUE)
           ON CONFLICT (shop_id, company_id, name) DO NOTHING
           RETURNING *`,
          [brandId, shopId, companyId, brandName]
        );
        if (brandIns.rows.length > 0) {
          brandsAdded += 1;
          await enqueueSync(client, shopId, 'brands', brandId, 'INSERT', brandIns.rows[0]);
        }
      }
    }
  }

  // 3. Seed Standard Dynamic Attribute Presets
  const attributesAdded = await ensureDefaultAttributesWithClient(client, shopId);

  return {
    categories_added: categoriesAdded,
    companies_added: companiesAdded,
    brands_added: brandsAdded,
    attributes_added: attributesAdded,
  };
}

module.exports = {
  STANDARD_CATEGORIES,
  STANDARD_COMPANIES_AND_BRANDS,
  STANDARD_ATTRIBUTES_BY_TYPE,
  DEFAULT_ATTRIBUTES,
  ALLOWED_ATTRIBUTE_TYPES,
  enqueueSync,
  ensureDefaultAttributesWithClient,
  upsertCustomAttributeWithClient,
  seedMasterDefaultsWithClient,
};
