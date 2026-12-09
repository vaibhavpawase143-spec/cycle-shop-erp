const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog, enqueueSync } = require('../utils/auditLogger');
const { getExistingTables, columnExists, getUserAccessContext } = require('../utils/schemaHelpers');
const { GSTIN_REGEX, getStateCodeByName, getStateNameByCode } = require('../utils/indianTaxValidators');
const { computeFinancialYear, getFinancialYearBounds } = require('./ledger.service');

const DEFAULT_GST_RATES = [
  ['87120010', 'GST 12% (Bicycles)', 'Complete Bicycles & Non-Motorized Cycles (PCS)', 6.0, 6.0, 12.0],
  ['87120010', 'GST 5% (Bicycles)', 'Concessional Bicycle GST Slab (PCS)', 2.5, 2.5, 5.0],
  ['87116010', 'GST 5% (E-Cycles)', 'Electric Cycles / Pedal-Assist E-Bikes (PCS)', 2.5, 2.5, 5.0],
  ['87116010', 'GST 12% (E-Cycles)', 'High-Output E-Cycles Slab (PCS)', 6.0, 6.0, 12.0],
  ['87120090', 'GST 18% (Speciality)', 'Speciality / Performance Cycles (PCS)', 9.0, 9.0, 18.0],
  ['87120010', 'Exempt 0%', 'Zero-rated / Exempt Supply', 0.0, 0.0, 0.0],
];

function toNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function normalizeInvNo(str) {
  return String(str || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Resolves Indian Financial Year (1 April - 31 March) and Return Period (Month MM-YYYY or Quarter Q1-Q4).
 */
function resolvePeriodBounds({ fy = null, period = null, month = null, from = null, to = null }) {
  const activeFy = fy || computeFinancialYear(new Date());
  const fyBounds = getFinancialYearBounds(activeFy);

  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from) && to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return { fy: activeFy, period: period || `${from.slice(5, 7)}-${from.slice(0, 4)}`, from, to };
  }

  const periodStr = String(period || month || '').trim().toUpperCase();
  const [startYear] = fyBounds.fy.split('-').map(Number);

  // Month format MM-YYYY
  const mmYyyy = periodStr.match(/^(\d{2})-(\d{4})$/);
  if (mmYyyy) {
    const m = Number(mmYyyy[1]);
    const y = Number(mmYyyy[2]);
    const lastDay = new Date(y, m, 0).getDate();
    return {
      fy: computeFinancialYear(`${y}-${String(m).padStart(2, '0')}-01`),
      period: `${String(m).padStart(2, '0')}-${y}`,
      from: `${y}-${String(m).padStart(2, '0')}-01`,
      to: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  // Quarter Q1..Q4
  if (periodStr === 'Q1') {
    return { fy: fyBounds.fy, period: 'Q1', from: `${startYear}-04-01`, to: `${startYear}-06-30` };
  }
  if (periodStr === 'Q2') {
    return { fy: fyBounds.fy, period: 'Q2', from: `${startYear}-07-01`, to: `${startYear}-09-30` };
  }
  if (periodStr === 'Q3') {
    return { fy: fyBounds.fy, period: 'Q3', from: `${startYear}-10-01`, to: `${startYear}-12-31` };
  }
  if (periodStr === 'Q4') {
    return { fy: fyBounds.fy, period: 'Q4', from: `${startYear + 1}-01-01`, to: `${startYear + 1}-03-31` };
  }

  return { fy: fyBounds.fy, period: 'FULL_FY', from: fyBounds.from, to: fyBounds.to };
}

/**
 * Official Indian GST ITC Utilization Rules:
 * 1. IGST credit -> Output IGST first, then Output CGST, then Output SGST
 * 2. CGST credit -> Output CGST (cannot pay SGST)
 * 3. SGST credit -> Output SGST (cannot pay CGST)
 */
function computeGstSetoff({ outIgst, outCgst, outSgst, inIgst, inCgst, inSgst }) {
  let remOutIgst = Math.max(0, toNumber(outIgst));
  let remOutCgst = Math.max(0, toNumber(outCgst));
  let remOutSgst = Math.max(0, toNumber(outSgst));

  let remInIgst = Math.max(0, toNumber(inIgst));
  let remInCgst = Math.max(0, toNumber(inCgst));
  let remInSgst = Math.max(0, toNumber(inSgst));

  // Step 1: IGST ITC vs Output IGST
  const igstUsedOnIgst = Math.min(remInIgst, remOutIgst);
  remInIgst = toNumber(remInIgst - igstUsedOnIgst);
  remOutIgst = toNumber(remOutIgst - igstUsedOnIgst);

  // Step 2: Remaining IGST ITC vs Output CGST, then Output SGST
  const igstUsedOnCgst = Math.min(remInIgst, remOutCgst);
  remInIgst = toNumber(remInIgst - igstUsedOnCgst);
  remOutCgst = toNumber(remOutCgst - igstUsedOnCgst);

  const igstUsedOnSgst = Math.min(remInIgst, remOutSgst);
  remInIgst = toNumber(remInIgst - igstUsedOnSgst);
  remOutSgst = toNumber(remOutSgst - igstUsedOnSgst);

  // Step 3: CGST ITC vs remaining Output CGST
  const cgstUsedOnCgst = Math.min(remInCgst, remOutCgst);
  remInCgst = toNumber(remInCgst - cgstUsedOnCgst);
  remOutCgst = toNumber(remOutCgst - cgstUsedOnCgst);

  // Step 4: SGST ITC vs remaining Output SGST
  const sgstUsedOnSgst = Math.min(remInSgst, remOutSgst);
  remInSgst = toNumber(remInSgst - sgstUsedOnSgst);
  remOutSgst = toNumber(remOutSgst - sgstUsedOnSgst);

  const totalNetPayable = toNumber(remOutIgst + remOutCgst + remOutSgst);
  const carryForwardItc = toNumber(remInIgst + remInCgst + remInSgst);

  return {
    utilized: {
      igst_on_igst: igstUsedOnIgst,
      igst_on_cgst: igstUsedOnCgst,
      igst_on_sgst: igstUsedOnSgst,
      cgst_on_cgst: cgstUsedOnCgst,
      sgst_on_sgst: sgstUsedOnSgst,
    },
    net_cash_igst: remOutIgst,
    net_cash_cgst: remOutCgst,
    net_cash_sgst: remOutSgst,
    total_net_payable: totalNetPayable,
    carry_forward_itc: {
      igst: remInIgst,
      cgst: remInCgst,
      sgst: remInSgst,
      total: carryForwardItc,
    },
  };
}

async function ensureDefaultGstRates(client, shopId) {
  const cntRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM gst_rates WHERE shop_id = $1`, [shopId]);
  if ((cntRes.rows[0]?.cnt || 0) === 0) {
    for (const [hsn, name, desc, cgst, sgst, igst] of DEFAULT_GST_RATES) {
      await client.query(
        `INSERT INTO gst_rates (id, shop_id, hsn_code, rate_name, description, cgst_percent, sgst_percent, igst_percent, is_active, sync_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, 'PENDING')
         ON CONFLICT (shop_id, hsn_code, igst_percent) DO NOTHING`,
        [crypto.randomUUID(), shopId, hsn, name, desc, cgst, sgst, igst]
      );
    }
  }
}

async function getShopGstProfile(client, shopId) {
  const sRes = await client.query(
    `SELECT s.id, s.name, s.state, s.state_code,
            COALESCE(s.gst_status, 'Regular') AS gst_status,
            COALESCE(s.gstin, f.gstin) AS gstin,
            f.legal_name AS firm_legal_name,
            f.gst_registration_type
     FROM shops s
     LEFT JOIN shop_firm_map sfm ON sfm.shop_id = s.id
     LEFT JOIN firms f ON f.id = sfm.firm_id
     WHERE s.id = $1
     ORDER BY sfm.is_default DESC NULLS LAST
     LIMIT 1`,
    [shopId]
  );
  const row = sRes.rows[0] || {};
  const rawType = String(row.gst_registration_type || row.gst_status || 'REGULAR').toUpperCase();
  const gstMode =
    rawType.includes('COMPOSITION') ? 'COMPOSITION' : rawType.includes('NON') ? 'NON_GST' : 'REGULAR';
  return {
    ...row,
    gst_mode: gstMode,
    state_code: row.state_code || getStateCodeByName(row.state) || '27',
  };
}

// ============================================================================
// 1. GST Summary & Composition / Regular Liability
// ============================================================================

async function getPurchaseSchemaExprs(client) {
  const [hasTaxable, hasCgstAmt, hasStatus, hasSupInvNo, hasSupName] = await Promise.all([
    columnExists(client, 'purchases', 'taxable_amount'),
    columnExists(client, 'purchases', 'cgst_amount'),
    columnExists(client, 'purchases', 'status'),
    columnExists(client, 'purchases', 'supplier_invoice_no'),
    columnExists(client, 'suppliers', 'supplier_name'),
  ]);
  return {
    hasTaxable,
    hasCgstAmt,
    hasStatus,
    hasSupInvNo,
    hasSupName,
    taxableCol: hasTaxable ? 'COALESCE(taxable_amount, subtotal, 0)' : 'COALESCE(subtotal, 0)',
    pTaxableCol: hasTaxable ? 'COALESCE(p.taxable_amount, p.subtotal, 0)' : 'COALESCE(p.subtotal, 0)',
    cgstCol: hasCgstAmt ? 'cgst_amount' : 'COALESCE(cgst_total, 0)',
    sgstCol: hasCgstAmt ? 'sgst_amount' : 'COALESCE(sgst_total, 0)',
    igstCol: hasCgstAmt ? 'igst_amount' : 'COALESCE(igst_total, 0)',
    pCgstCol: hasCgstAmt ? 'p.cgst_amount' : 'COALESCE(p.cgst_total, 0)',
    pSgstCol: hasCgstAmt ? 'p.sgst_amount' : 'COALESCE(p.sgst_total, 0)',
    pIgstCol: hasCgstAmt ? 'p.igst_amount' : 'COALESCE(p.igst_total, 0)',
    statusFilter: hasStatus ? "AND UPPER(COALESCE(status, 'CONFIRMED')) <> 'CANCELLED'" : '',
    pStatusFilter: hasStatus ? "AND UPPER(COALESCE(p.status, 'CONFIRMED')) <> 'CANCELLED'" : '',
    invNoCol: hasSupInvNo ? 'COALESCE(p.supplier_invoice_no, p.invoice_number)' : 'p.invoice_number',
    supNameCol: hasSupName ? 'COALESCE(s.supplier_name, s.name)' : 's.name',
  };
}

async function getGstSummary({ shopId, fy = null, period = null, from = null, to = null }) {
  const bounds = resolvePeriodBounds({ fy, period, from, to });

  return withShopRls(shopId, async (client) => {
    const profile = await getShopGstProfile(client, shopId);
    const tables = await getExistingTables(client, [
      'sales_invoices',
      'sales_returns',
      'purchases',
      'purchase_returns',
      'expenses',
      'gstr2b_reconciliations',
    ]);

    let salesTaxable = 0;
    let outCgst = 0;
    let outSgst = 0;
    let outIgst = 0;
    let totalTurnover = 0;

    if (tables.sales_invoices) {
      const hasStatus = await columnExists(client, 'sales_invoices', 'status');
      const sRes = await client.query(
        `SELECT COALESCE(SUM(COALESCE(taxable_amount, subtotal, 0)), 0) AS taxable,
                COALESCE(SUM(total_amount), 0) AS turnover,
                COALESCE(SUM(cgst_amount), 0) AS cgst,
                COALESCE(SUM(sgst_amount), 0) AS sgst,
                COALESCE(SUM(igst_amount), 0) AS igst
         FROM sales_invoices
         WHERE shop_id = $1
           AND invoice_date::date BETWEEN $2::date AND $3::date
           ${hasStatus ? "AND COALESCE(status, 'CONFIRMED') <> 'CANCELLED' AND COALESCE(is_active, TRUE) = TRUE" : ''}`,
        [shopId, bounds.from, bounds.to]
      );
      salesTaxable = toNumber(sRes.rows[0]?.taxable);
      totalTurnover = toNumber(sRes.rows[0]?.turnover);
      outCgst = toNumber(sRes.rows[0]?.cgst);
      outSgst = toNumber(sRes.rows[0]?.sgst);
      outIgst = toNumber(sRes.rows[0]?.igst);
    }

    if (tables.sales_returns) {
      const srRes = await client.query(
        `SELECT COALESCE(SUM(sr.refund_amount), 0) AS ret_amt
         FROM sales_returns sr
         WHERE sr.shop_id = $1 AND sr.return_date BETWEEN $2::date AND $3::date`,
        [shopId, bounds.from, bounds.to]
      );
      const retAmt = toNumber(srRes.rows[0]?.ret_amt);
      if (retAmt > 0 && totalTurnover > 0) {
        const ratio = Math.min(1, retAmt / totalTurnover);
        outCgst = toNumber(outCgst * (1 - ratio));
        outSgst = toNumber(outSgst * (1 - ratio));
        outIgst = toNumber(outIgst * (1 - ratio));
      }
    }

    let purCgst = 0;
    let purSgst = 0;
    let purIgst = 0;
    let purTaxable = 0;
    if (tables.purchases) {
      const ps = await getPurchaseSchemaExprs(client);
      const pRes = await client.query(
        `SELECT COALESCE(SUM(${ps.taxableCol}), 0) AS taxable,
                COALESCE(SUM(${ps.cgstCol}), 0) AS cgst,
                COALESCE(SUM(${ps.sgstCol}), 0) AS sgst,
                COALESCE(SUM(${ps.igstCol}), 0) AS igst
         FROM purchases
         WHERE shop_id = $1
           AND COALESCE(invoice_date, purchase_date) BETWEEN $2::date AND $3::date
           ${ps.statusFilter}`,
        [shopId, bounds.from, bounds.to]
      );
      purTaxable = toNumber(pRes.rows[0]?.taxable);
      purCgst = toNumber(pRes.rows[0]?.cgst);
      purSgst = toNumber(pRes.rows[0]?.sgst);
      purIgst = toNumber(pRes.rows[0]?.igst);
    }

    let expGstTotal = 0;
    if (tables.expenses) {
      const hasGstApp = await columnExists(client, 'expenses', 'gst_applicable');
      if (hasGstApp) {
        const eRes = await client.query(
          `SELECT COALESCE(SUM(gst_amount), 0) AS exp_gst
           FROM expenses
           WHERE shop_id = $1 AND gst_applicable = TRUE
             AND expense_date BETWEEN $2::date AND $3::date
             AND COALESCE(is_active, TRUE) = TRUE`,
          [shopId, bounds.from, bounds.to]
        );
        expGstTotal = toNumber(eRes.rows[0]?.exp_gst);
      }
    }
    const expCgst = toNumber(expGstTotal / 2);
    const expSgst = toNumber(expGstTotal - expCgst);

    const totalInCgst = toNumber(purCgst + expCgst);
    const totalInSgst = toNumber(purSgst + expSgst);
    const totalInIgst = purIgst;

    const setoff =
      profile.gst_mode === 'REGULAR'
        ? computeGstSetoff({
            outIgst,
            outCgst,
            outSgst,
            inIgst: totalInIgst,
            inCgst: totalInCgst,
            inSgst: totalInSgst,
          })
        : {
            net_cash_igst: 0,
            net_cash_cgst: 0,
            net_cash_sgst: 0,
            total_net_payable: 0,
            carry_forward_itc: { igst: 0, cgst: 0, sgst: 0, total: 0 },
          };

    const compositionTax =
      profile.gst_mode === 'COMPOSITION' ? toNumber(totalTurnover * 0.01) : 0;

    let unmatched2bAlerts = 0;
    if (tables.gstr2b_reconciliations) {
      const r2b = await client.query(
        `SELECT COUNT(*)::int AS cnt
         FROM gstr2b_reconciliations
         WHERE shop_id = $1 AND financial_year = $2
           AND match_status IN ('MISMATCHED', 'MISSING_IN_BOOKS', 'MISSING_IN_2B')`,
        [shopId, bounds.fy]
      );
      unmatched2bAlerts = r2b.rows[0]?.cnt || 0;
    }

    return {
      shop_profile: profile,
      period_bounds: bounds,
      output_tax: {
        taxable_turnover: salesTaxable,
        total_turnover: totalTurnover,
        cgst: outCgst,
        sgst: outSgst,
        igst: outIgst,
        total: toNumber(outCgst + outSgst + outIgst),
      },
      input_itc: {
        purchase_taxable: purTaxable,
        purchase_itc: toNumber(purCgst + purSgst + purIgst),
        expense_itc: expGstTotal,
        cgst: totalInCgst,
        sgst: totalInSgst,
        igst: totalInIgst,
        total: toNumber(totalInCgst + totalInSgst + totalInIgst),
      },
      composition_summary: {
        applicable: profile.gst_mode === 'COMPOSITION',
        rate_percent: 1.0,
        taxable_turnover: totalTurnover,
        cgst: toNumber(compositionTax / 2),
        sgst: toNumber(compositionTax - toNumber(compositionTax / 2)),
        total_payable: compositionTax,
      },
      net_payable: setoff,
      gstr2b_unmatched_count: unmatched2bAlerts,
    };
  });
}

// ============================================================================
// 2. GSTR-1 Outward Supplies Classification & GSTN JSON Export
// ============================================================================

async function getGstr1({ shopId, fy = null, period = null, from = null, to = null }) {
  const bounds = resolvePeriodBounds({ fy, period, from, to });

  return withShopRls(shopId, async (client) => {
    const profile = await getShopGstProfile(client, shopId);
    const tables = await getExistingTables(client, ['sales_invoices', 'sales_items', 'sales_returns']);

    if (!tables.sales_invoices) {
      return {
        shop_profile: profile,
        period_bounds: bounds,
        b2b: [],
        b2cl: [],
        b2cs: [],
        cdnr: [],
        cdnur: [],
        hsn_summary: [],
        docs_issued: [],
      };
    }

    const invRes = await client.query(
      `SELECT si.id, COALESCE(si.invoice_no, si.invoice_number) AS invoice_no,
              si.invoice_type, si.billing_mode, si.invoice_date,
              COALESCE(si.taxable_amount, si.subtotal, 0) AS taxable_amount,
              si.cgst_amount, si.sgst_amount, si.igst_amount,
              COALESCE(si.grand_total, si.total_amount) AS grand_total,
              COALESCE(si.status, 'CONFIRMED') AS status,
              c.name AS customer_name, c.gstin AS customer_gstin,
              COALESCE(c.state, $4) AS customer_state, c.state_code AS customer_state_code
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       WHERE si.shop_id = $1
         AND si.invoice_date::date BETWEEN $2::date AND $3::date
         AND COALESCE(si.is_active, TRUE) = TRUE
       ORDER BY si.invoice_date ASC, invoice_no ASC`,
      [shopId, bounds.from, bounds.to, profile.state || 'Maharashtra']
    );

    const itemsRes = tables.sales_items
      ? await client.query(
          `SELECT COALESCE(si.invoice_id, si.sales_invoice_id) AS invoice_id,
                  si.hsn_code, si.qty, si.gst_rate, si.gst_amount,
                  COALESCE(si.line_total, si.total_amount) AS line_total,
                  (COALESCE(si.line_total, si.total_amount) - si.gst_amount) AS taxable_val
           FROM sales_items si
           JOIN sales_invoices inv ON inv.id = COALESCE(si.invoice_id, si.sales_invoice_id)
           WHERE si.shop_id = $1
             AND inv.invoice_date::date BETWEEN $2::date AND $3::date
             AND COALESCE(inv.status, 'CONFIRMED') <> 'CANCELLED'
             AND COALESCE(si.is_active, TRUE) = TRUE`,
          [shopId, bounds.from, bounds.to]
        )
      : { rows: [] };

    const itemsByInv = new Map();
    const hsnMap = new Map();
    for (const it of itemsRes.rows) {
      if (!itemsByInv.has(it.invoice_id)) itemsByInv.set(it.invoice_id, []);
      itemsByInv.get(it.invoice_id).push(it);

      const hsn = it.hsn_code || '87120010';
      if (!hsnMap.has(hsn)) {
        hsnMap.set(hsn, {
          hsn_code: hsn,
          uqc: 'PCS',
          total_qty: 0,
          total_value: 0,
          taxable_value: 0,
          cgst_amount: 0,
          sgst_amount: 0,
          igst_amount: 0,
        });
      }
      const h = hsnMap.get(hsn);
      h.total_qty += Number(it.qty || 1);
      h.total_value = toNumber(h.total_value + toNumber(it.line_total));
      h.taxable_value = toNumber(h.taxable_value + toNumber(it.taxable_val));
    }

    const b2bGroups = new Map();
    const b2cl = [];
    const b2csMap = new Map();
    const docsSeries = { RETAIL: [], WHOLESALE: [] };
    const cancelledCounts = { RETAIL: 0, WHOLESALE: 0 };

    for (const inv of invRes.rows) {
      const seriesKey = inv.invoice_type === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
      docsSeries[seriesKey].push(inv.invoice_no);
      if (inv.status === 'CANCELLED') {
        cancelledCounts[seriesKey] += 1;
        continue;
      }

      const custGstin = String(inv.customer_gstin || '').trim().toUpperCase();
      const hasValidGstin = GSTIN_REGEX.test(custGstin);
      const posCode =
        (hasValidGstin ? custGstin.slice(0, 2) : null) ||
        inv.customer_state_code ||
        getStateCodeByName(inv.customer_state) ||
        profile.state_code;
      const isInterState = posCode !== profile.state_code || toNumber(inv.igst_amount) > 0;
      const grandTotal = toNumber(inv.grand_total);
      const taxable = toNumber(inv.taxable_amount);
      const cgst = toNumber(inv.cgst_amount);
      const sgst = toNumber(inv.sgst_amount);
      const igst = toNumber(inv.igst_amount);

      // Accumulate HSN taxes proportionally from invoice taxes
      const invItems = itemsByInv.get(inv.id) || [];
      if (invItems.length > 0 && (cgst + sgst + igst) > 0) {
        const perItemShare = 1 / invItems.length;
        for (const it of invItems) {
          const h = hsnMap.get(it.hsn_code || '87120010');
          if (h) {
            h.cgst_amount = toNumber(h.cgst_amount + cgst * perItemShare);
            h.sgst_amount = toNumber(h.sgst_amount + sgst * perItemShare);
            h.igst_amount = toNumber(h.igst_amount + igst * perItemShare);
          }
        }
      }

      if (hasValidGstin) {
        if (!b2bGroups.has(custGstin)) {
          b2bGroups.set(custGstin, {
            ctin: custGstin,
            customer_name: inv.customer_name,
            pos_code: posCode,
            invoices: [],
            total_taxable: 0,
            total_tax: 0,
            total_value: 0,
          });
        }
        const grp = b2bGroups.get(custGstin);
        grp.invoices.push({
          invoice_id: inv.id,
          inum: inv.invoice_no,
          idt: new Date(inv.invoice_date).toISOString().slice(0, 10),
          pos: posCode,
          val: grandTotal,
          txval: taxable,
          cgst,
          sgst,
          igst,
        });
        grp.total_taxable = toNumber(grp.total_taxable + taxable);
        grp.total_tax = toNumber(grp.total_tax + cgst + sgst + igst);
        grp.total_value = toNumber(grp.total_value + grandTotal);
      } else if (isInterState && grandTotal > 250000) {
        b2cl.push({
          invoice_id: inv.id,
          inum: inv.invoice_no,
          idt: new Date(inv.invoice_date).toISOString().slice(0, 10),
          pos: posCode,
          pos_state: getStateNameByCode(posCode) || inv.customer_state,
          val: grandTotal,
          txval: taxable,
          igst,
        });
      } else {
        const dominantRate = invItems[0]?.gst_rate ? Number(invItems[0].gst_rate) : (taxable > 0 ? toNumber(((cgst + sgst + igst) / taxable) * 100) : 0);
        const key = `${posCode}|${isInterState ? 'INTER' : 'INTRA'}|${dominantRate}`;
        if (!b2csMap.has(key)) {
          b2csMap.set(key, {
            pos_code: posCode,
            pos_state: getStateNameByCode(posCode) || inv.customer_state,
            supply_type: isInterState ? 'INTER' : 'INTRA',
            gst_rate: dominantRate,
            taxable_value: 0,
            cgst_amount: 0,
            sgst_amount: 0,
            igst_amount: 0,
            total_value: 0,
          });
        }
        const b = b2csMap.get(key);
        b.taxable_value = toNumber(b.taxable_value + taxable);
        b.cgst_amount = toNumber(b.cgst_amount + cgst);
        b.sgst_amount = toNumber(b.sgst_amount + sgst);
        b.igst_amount = toNumber(b.igst_amount + igst);
        b.total_value = toNumber(b.total_value + grandTotal);
      }
    }

    // CDNR / CDNUR from sales_returns
    const cdnr = [];
    const cdnur = [];
    if (tables.sales_returns) {
      const srRes = await client.query(
        `SELECT sr.id, sr.return_date, sr.return_type, sr.refund_amount, sr.reason,
                COALESCE(si.invoice_no, si.invoice_number) AS orig_invoice_no,
                si.invoice_date AS orig_invoice_date,
                c.name AS customer_name, c.gstin AS customer_gstin, c.state AS customer_state
         FROM sales_returns sr
         JOIN sales_invoices si ON si.id = sr.original_invoice_id
         JOIN customers c ON c.id = sr.customer_id
         WHERE sr.shop_id = $1 AND sr.return_date BETWEEN $2::date AND $3::date
         ORDER BY sr.return_date DESC`,
        [shopId, bounds.from, bounds.to]
      );
      for (const r of srRes.rows) {
        const note = {
          id: r.id,
          note_no: `CN-${String(r.id).slice(0, 6).toUpperCase()}`,
          note_date: new Date(r.return_date).toISOString().slice(0, 10),
          orig_invoice_no: r.orig_invoice_no,
          customer_name: r.customer_name,
          customer_gstin: r.customer_gstin || null,
          note_type: 'C',
          refund_amount: toNumber(r.refund_amount),
          reason: r.reason,
        };
        if (r.customer_gstin && GSTIN_REGEX.test(String(r.customer_gstin).toUpperCase())) {
          cdnr.push(note);
        } else {
          cdnur.push(note);
        }
      }
    }

    const docsIssued = ['RETAIL', 'WHOLESALE']
      .filter((k) => docsSeries[k].length > 0)
      .map((k) => ({
        doc_type: k === 'RETAIL' ? 'Retail Invoices (RET)' : 'Wholesale Invoices (WHO)',
        from_serial: docsSeries[k][0],
        to_serial: docsSeries[k][docsSeries[k].length - 1],
        total_issued: docsSeries[k].length,
        cancelled: cancelledCounts[k],
        net_issued: docsSeries[k].length - cancelledCounts[k],
      }));

    return {
      shop_profile: profile,
      period_bounds: bounds,
      b2b: Array.from(b2bGroups.values()),
      b2cl,
      b2cs: Array.from(b2csMap.values()),
      cdnr,
      cdnur,
      hsn_summary: Array.from(hsnMap.values()),
      docs_issued: docsIssued,
    };
  });
}

async function exportGstr1Json({ shopId, userId, fy = null, period = null, from = null, to = null, ipAddress, deviceId }) {
  const gstr1 = await getGstr1({ shopId, fy, period, from, to });
  const fp =
    /^\d{2}-\d{4}$/.test(gstr1.period_bounds.period)
      ? gstr1.period_bounds.period.replace('-', '')
      : `${gstr1.period_bounds.from.slice(5, 7)}${gstr1.period_bounds.from.slice(0, 4)}`;

  const gstnPayload = {
    gstin: gstr1.shop_profile.gstin || 'UNREGISTERED',
    fp,
    version: 'GST3.0.4',
    hash: 'hash',
    b2b: gstr1.b2b.map((g) => ({
      ctin: g.ctin,
      inv: g.invoices.map((i) => ({
        inum: i.inum,
        idt: i.idt.split('-').reverse().join('-'),
        val: i.val,
        pos: i.pos,
        rchrg: 'N',
        inv_typ: 'R',
        itms: [{ num: 1, itm_det: { rt: i.txval > 0 ? Math.round(((i.cgst + i.sgst + i.igst) / i.txval) * 100) : 0, txval: i.txval, iamt: i.igst, camt: i.cgst, samt: i.sgst } }],
      })),
    })),
    b2cl: gstr1.b2cl.map((i) => ({
      pos: i.pos,
      inv: [{ inum: i.inum, idt: i.idt.split('-').reverse().join('-'), val: i.val, itms: [{ num: 1, itm_det: { txval: i.txval, iamt: i.igst } }] }],
    })),
    b2cs: gstr1.b2cs.map((b) => ({
      sply_ty: b.supply_type,
      rt: b.gst_rate,
      typ: 'OE',
      pos: b.pos_code,
      txval: b.taxable_value,
      camt: b.cgst_amount,
      samt: b.sgst_amount,
      iamt: b.igst_amount,
    })),
    cdnr: gstr1.cdnr,
    cdnur: gstr1.cdnur,
    hsn: {
      data: gstr1.hsn_summary.map((h, idx) => ({
        num: idx + 1,
        hsn_sc: h.hsn_code,
        uqc: h.uqc,
        qty: h.total_qty,
        val: h.total_value,
        txval: h.taxable_value,
        iamt: h.igst_amount,
        camt: h.cgst_amount,
        samt: h.sgst_amount,
      })),
    },
    doc_issue: {
      doc_det: gstr1.docs_issued.map((d, idx) => ({
        doc_num: idx + 1,
        docs: [{ num: 1, from: d.from_serial, to: d.to_serial, totnum: d.total_issued, cancel: d.cancelled, net_issue: d.net_issued }],
      })),
    },
  };

  await withShopRls(shopId, (client) =>
    recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'GST',
      actionType: 'EXPORT_GSTR1_JSON',
      newValue: { fp, b2b_count: gstr1.b2b.length, b2cs_count: gstr1.b2cs.length, hsn_count: gstr1.hsn_summary.length },
      ipAddress,
      deviceId,
    })
  );

  return gstnPayload;
}

// ============================================================================
// 3. GSTR-3B Monthly / Quarterly Statutory Summary
// ============================================================================

async function getGstr3b({ shopId, fy = null, period = null, month = null, from = null, to = null }) {
  const bounds = resolvePeriodBounds({ fy, period, month, from, to });

  return withShopRls(shopId, async (client) => {
    const profile = await getShopGstProfile(client, shopId);
    const tables = await getExistingTables(client, [
      'sales_invoices',
      'purchases',
      'purchase_returns',
      'expenses',
      'gstr2b_reconciliations',
    ]);

    // Table 3.1 Outward & RCM
    let out31a = { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    let out31c = { taxable: 0 }; // Nil / Non-GST / Composition
    let interUnreg32 = [];

    if (tables.sales_invoices) {
      const sRes = await client.query(
        `SELECT si.billing_mode,
                COALESCE(si.taxable_amount, si.subtotal, 0) AS taxable,
                si.cgst_amount, si.sgst_amount, si.igst_amount,
                c.gstin AS customer_gstin, c.state AS customer_state, c.state_code AS customer_state_code
         FROM sales_invoices si
         JOIN customers c ON c.id = si.customer_id
         WHERE si.shop_id = $1
           AND si.invoice_date::date BETWEEN $2::date AND $3::date
           AND COALESCE(si.status, 'CONFIRMED') <> 'CANCELLED'
           AND COALESCE(si.is_active, TRUE) = TRUE`,
        [shopId, bounds.from, bounds.to]
      );

      const t32Map = new Map();
      for (const r of sRes.rows) {
        const tx = toNumber(r.taxable);
        const cg = toNumber(r.cgst_amount);
        const sg = toNumber(r.sgst_amount);
        const ig = toNumber(r.igst_amount);
        if (r.billing_mode === 'GST') {
          out31a.taxable = toNumber(out31a.taxable + tx);
          out31a.cgst = toNumber(out31a.cgst + cg);
          out31a.sgst = toNumber(out31a.sgst + sg);
          out31a.igst = toNumber(out31a.igst + ig);

          const hasGstin = r.customer_gstin && GSTIN_REGEX.test(String(r.customer_gstin).toUpperCase());
          if (!hasGstin && ig > 0) {
            const pos = r.customer_state || 'Other State';
            if (!t32Map.has(pos)) t32Map.set(pos, { place_of_supply: pos, taxable_value: 0, igst_amount: 0 });
            const entry = t32Map.get(pos);
            entry.taxable_value = toNumber(entry.taxable_value + tx);
            entry.igst_amount = toNumber(entry.igst_amount + ig);
          }
        } else {
          out31c.taxable = toNumber(out31c.taxable + tx);
        }
      }
      interUnreg32 = Array.from(t32Map.values());
    }

    // Table 3.1(d) Inward Reverse Charge & Table 4 Eligible ITC
    let rcm31d = { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    let itc4a = { igst: 0, cgst: 0, sgst: 0 };
    let itcReversal4b = { igst: 0, cgst: 0, sgst: 0 };

    if (tables.purchases) {
      const ps = await getPurchaseSchemaExprs(client);
      const pRes = await client.query(
        `SELECT reverse_charge,
                COALESCE(SUM(${ps.taxableCol}), 0) AS taxable,
                COALESCE(SUM(${ps.cgstCol}), 0) AS cgst,
                COALESCE(SUM(${ps.sgstCol}), 0) AS sgst,
                COALESCE(SUM(${ps.igstCol}), 0) AS igst
         FROM purchases
         WHERE shop_id = $1
           AND COALESCE(invoice_date, purchase_date) BETWEEN $2::date AND $3::date
           ${ps.statusFilter}
         GROUP BY reverse_charge`,
        [shopId, bounds.from, bounds.to]
      );
      for (const r of pRes.rows) {
        if (r.reverse_charge) {
          rcm31d.taxable = toNumber(rcm31d.taxable + toNumber(r.taxable));
          rcm31d.cgst = toNumber(rcm31d.cgst + toNumber(r.cgst));
          rcm31d.sgst = toNumber(rcm31d.sgst + toNumber(r.sgst));
          rcm31d.igst = toNumber(rcm31d.igst + toNumber(r.igst));
        }
        itc4a.cgst = toNumber(itc4a.cgst + toNumber(r.cgst));
        itc4a.sgst = toNumber(itc4a.sgst + toNumber(r.sgst));
        itc4a.igst = toNumber(itc4a.igst + toNumber(r.igst));
      }
    }

    if (tables.expenses) {
      const eRes = await client.query(
        `SELECT COALESCE(SUM(gst_amount), 0) AS exp_gst
         FROM expenses
         WHERE shop_id = $1 AND gst_applicable = TRUE
           AND expense_date BETWEEN $2::date AND $3::date
           AND COALESCE(is_active, TRUE) = TRUE`,
        [shopId, bounds.from, bounds.to]
      );
      const expGst = toNumber(eRes.rows[0]?.exp_gst);
      const half = toNumber(expGst / 2);
      itc4a.cgst = toNumber(itc4a.cgst + half);
      itc4a.sgst = toNumber(itc4a.sgst + (expGst - half));
    }

    if (tables.gstr2b_reconciliations) {
      const inelRes = await client.query(
        `SELECT COALESCE(SUM(books_igst), 0) AS igst,
                COALESCE(SUM(books_cgst), 0) AS cgst,
                COALESCE(SUM(books_sgst), 0) AS sgst
         FROM gstr2b_reconciliations
         WHERE shop_id = $1 AND financial_year = $2 AND itc_eligibility = 'INELIGIBLE'`,
        [shopId, bounds.fy]
      );
      itcReversal4b.igst = toNumber(inelRes.rows[0]?.igst);
      itcReversal4b.cgst = toNumber(inelRes.rows[0]?.cgst);
      itcReversal4b.sgst = toNumber(inelRes.rows[0]?.sgst);
    }

    const netItc = {
      igst: toNumber(Math.max(0, itc4a.igst - itcReversal4b.igst)),
      cgst: toNumber(Math.max(0, itc4a.cgst - itcReversal4b.cgst)),
      sgst: toNumber(Math.max(0, itc4a.sgst - itcReversal4b.sgst)),
    };

    const table61 = computeGstSetoff({
      outIgst: toNumber(out31a.igst + rcm31d.igst),
      outCgst: toNumber(out31a.cgst + rcm31d.cgst),
      outSgst: toNumber(out31a.sgst + rcm31d.sgst),
      inIgst: netItc.igst,
      inCgst: netItc.cgst,
      inSgst: netItc.sgst,
    });

    return {
      shop_profile: profile,
      period_bounds: bounds,
      table_3_1: {
        outward_taxable_3_1_a: out31a,
        zero_rated_3_1_b: { taxable: 0, igst: 0 },
        nil_exempt_non_gst_3_1_c: out31c,
        inward_rcm_3_1_d: rcm31d,
      },
      table_3_2: interUnreg32,
      table_4: {
        eligible_itc_4_a: itc4a,
        itc_reversed_4_b: itcReversal4b,
        net_itc_4_c: netItc,
      },
      table_6_1: table61,
    };
  });
}

// ============================================================================
// 4. GSTR-2B ITC Reconciliation Engine
// ============================================================================

function parseGstr2bInput(payload) {
  if (Array.isArray(payload.entries)) {
    return payload.entries;
  }
  const b2bList = payload?.data?.docdata?.b2b || payload?.docdata?.b2b || payload?.b2b || [];
  const flattened = [];
  for (const supplierBlock of b2bList) {
    const gstin = String(supplierBlock.ctin || '').trim().toUpperCase();
    const trdnm = supplierBlock.trdnm || '';
    for (const inv of supplierBlock.inv || []) {
      let invDate = String(inv.dt || inv.idt || '').trim();
      if (/^\d{2}-\d{2}-\d{4}$/.test(invDate)) {
        const [dd, mm, yyyy] = invDate.split('-');
        invDate = `${yyyy}-${mm}-${dd}`;
      }
      flattened.push({
        supplier_gstin: gstin,
        supplier_name: trdnm,
        invoice_no: inv.inum,
        invoice_date: invDate || new Date().toISOString().slice(0, 10),
        taxable_amount: toNumber(inv.txval ?? 0),
        igst: toNumber(inv.igst ?? 0),
        cgst: toNumber(inv.cgst ?? 0),
        sgst: toNumber(inv.sgst ?? 0),
      });
    }
  }
  return flattened;
}

async function importGstr2b({ shopId, userId, payload, ipAddress, deviceId }) {
  const returnPeriod = String(payload.return_period || '').trim();
  if (!/^\d{2}-\d{4}$/.test(returnPeriod)) {
    const err = new Error('return_period in MM-YYYY format is required');
    err.statusCode = 400;
    throw err;
  }
  const bounds = resolvePeriodBounds({ period: returnPeriod });
  const portalRows = parseGstr2bInput(payload);

  return withShopRls(shopId, async (client) => {
    // Load books purchases in that period
    const ps = await getPurchaseSchemaExprs(client);
    const booksRes = await client.query(
      `SELECT p.id, ${ps.invNoCol} AS invoice_no,
              COALESCE(p.invoice_date, p.purchase_date) AS invoice_date,
              ${ps.pTaxableCol} AS taxable_amount,
              ${ps.pCgstCol} AS cgst_amount, ${ps.pSgstCol} AS sgst_amount, ${ps.pIgstCol} AS igst_amount,
              ${ps.supNameCol} AS supplier_name, s.gstin AS supplier_gstin
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.shop_id = $1
         AND COALESCE(p.invoice_date, p.purchase_date) BETWEEN $2::date AND $3::date
         ${ps.pStatusFilter}`,
      [shopId, bounds.from, bounds.to]
    );

    const booksMap = new Map();
    const matchedBookIds = new Set();
    for (const b of booksRes.rows) {
      const key = `${String(b.supplier_gstin || '').trim().toUpperCase()}|${normalizeInvNo(b.invoice_no)}`;
      booksMap.set(key, b);
    }

    // Replace previous reconciliation snapshot for this period cleanly
    await client.query(
      `DELETE FROM gstr2b_reconciliations WHERE shop_id = $1 AND return_period = $2`,
      [shopId, returnPeriod]
    );

    const inserted = [];
    for (const pRow of portalRows) {
      const gstin = String(pRow.supplier_gstin || '').trim().toUpperCase();
      const invNo = String(pRow.invoice_no || '').trim();
      if (!gstin || !invNo) continue;

      const key = `${gstin}|${normalizeInvNo(invNo)}`;
      const book = booksMap.get(key);

      const pTx = toNumber(pRow.taxable_amount);
      const pIgst = toNumber(pRow.igst);
      const pCgst = toNumber(pRow.cgst);
      const pSgst = toNumber(pRow.sgst);

      let matchStatus = 'MISSING_IN_BOOKS';
      let bTx = 0;
      let bIgst = 0;
      let bCgst = 0;
      let bSgst = 0;
      let purchaseId = null;

      if (book) {
        matchedBookIds.add(book.id);
        purchaseId = book.id;
        bTx = toNumber(book.taxable_amount);
        bIgst = toNumber(book.igst_amount);
        bCgst = toNumber(book.cgst_amount);
        bSgst = toNumber(book.sgst_amount);

        const withinTol =
          Math.abs(pTx - bTx) <= 2.0 &&
          Math.abs(pIgst - bIgst) <= 2.0 &&
          Math.abs(pCgst - bCgst) <= 2.0 &&
          Math.abs(pSgst - bSgst) <= 2.0;
        matchStatus = withinTol ? 'MATCHED' : 'MISMATCHED';
      }

      const id = crypto.randomUUID();
      const ins = await client.query(
        `INSERT INTO gstr2b_reconciliations (
           id, shop_id, financial_year, return_period, purchase_id,
           supplier_gstin, supplier_name, invoice_no, invoice_date,
           portal_taxable_amount, portal_igst, portal_cgst, portal_sgst,
           books_taxable_amount, books_igst, books_cgst, books_sgst,
           match_status, itc_eligibility, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, 'PENDING')
         RETURNING *`,
        [
          id,
          shopId,
          bounds.fy,
          returnPeriod,
          purchaseId,
          gstin,
          pRow.supplier_name || book?.supplier_name || null,
          invNo,
          pRow.invoice_date,
          pTx,
          pIgst,
          pCgst,
          pSgst,
          bTx,
          bIgst,
          bCgst,
          bSgst,
          matchStatus,
          matchStatus === 'MISSING_IN_BOOKS' ? 'HOLD' : 'ELIGIBLE',
        ]
      );
      inserted.push(ins.rows[0]);
    }

    // Flag books purchases that were missing in GSTR-2B portal
    for (const b of booksRes.rows) {
      if (matchedBookIds.has(b.id)) continue;
      const id = crypto.randomUUID();
      const ins = await client.query(
        `INSERT INTO gstr2b_reconciliations (
           id, shop_id, financial_year, return_period, purchase_id,
           supplier_gstin, supplier_name, invoice_no, invoice_date,
           portal_taxable_amount, portal_igst, portal_cgst, portal_sgst,
           books_taxable_amount, books_igst, books_cgst, books_sgst,
           match_status, itc_eligibility, remarks, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 0, 0, 0, $10, $11, $12, $13, 'MISSING_IN_2B', 'HOLD', 'Not reflected in supplier GSTR-2B yet', 'PENDING')
         RETURNING *`,
        [
          id,
          shopId,
          bounds.fy,
          returnPeriod,
          b.id,
          String(b.supplier_gstin || 'UNREGISTERED').toUpperCase(),
          b.supplier_name,
          b.invoice_no,
          b.invoice_date,
          toNumber(b.taxable_amount),
          toNumber(b.igst_amount),
          toNumber(b.cgst_amount),
          toNumber(b.sgst_amount),
        ]
      );
      inserted.push(ins.rows[0]);
    }

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'GST',
      actionType: 'IMPORT_GSTR2B',
      newValue: { return_period: returnPeriod, count: inserted.length },
      ipAddress,
      deviceId,
    });

    return { return_period: returnPeriod, records: inserted };
  });
}

async function listGstr2b({ shopId, fy = null, period = null }) {
  const bounds = resolvePeriodBounds({ fy, period });
  return withShopRls(shopId, async (client) => {
    const conditions = ['shop_id = $1', 'financial_year = $2'];
    const params = [shopId, bounds.fy];
    if (period && /^\d{2}-\d{4}$/.test(period)) {
      params.push(period);
      conditions.push(`return_period = $${params.length}`);
    }

    const res = await client.query(
      `SELECT * FROM gstr2b_reconciliations
       WHERE ${conditions.join(' AND ')}
       ORDER BY invoice_date DESC, created_at DESC`,
      params
    );

    const counts = { MATCHED: 0, MISMATCHED: 0, MISSING_IN_BOOKS: 0, MISSING_IN_2B: 0, PENDING: 0 };
    for (const r of res.rows) {
      if (counts[r.match_status] !== undefined) counts[r.match_status] += 1;
    }

    return { records: res.rows, counts, financial_year: bounds.fy };
  });
}

async function updateGstr2bEntry({ shopId, userId, entryId, payload, ipAddress, deviceId }) {
  const eligibility = String(payload.itc_eligibility || '').toUpperCase();
  if (!['ELIGIBLE', 'INELIGIBLE', 'HOLD'].includes(eligibility)) {
    const err = new Error('itc_eligibility must be ELIGIBLE, INELIGIBLE, or HOLD');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const prevRes = await client.query(
      `SELECT * FROM gstr2b_reconciliations WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [entryId, shopId]
    );
    if (prevRes.rows.length === 0) return null;
    const prev = prevRes.rows[0];

    const upd = await client.query(
      `UPDATE gstr2b_reconciliations
       SET itc_eligibility = $1,
           remarks = COALESCE($2, remarks),
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $3 AND shop_id = $4
       RETURNING *`,
      [eligibility, payload.remarks !== undefined ? payload.remarks : null, entryId, shopId]
    );

    await enqueueSync(client, { shopId, entityType: 'gstr2b_reconciliations', entityId: entryId, operation: 'UPDATE', payload: upd.rows[0] });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'GST',
      actionType: 'UPDATE_2B_ITC',
      recordId: entryId,
      oldValue: { itc_eligibility: prev.itc_eligibility },
      newValue: { itc_eligibility: eligibility, remarks: upd.rows[0].remarks },
      ipAddress,
      deviceId,
    });

    return { record: upd.rows[0] };
  });
}

async function createPurchaseFrom2b({ shopId, userId, firmId, entryId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const recRes = await client.query(
      `SELECT * FROM gstr2b_reconciliations WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [entryId, shopId]
    );
    if (recRes.rows.length === 0) return null;
    const rec = recRes.rows[0];
    if (rec.purchase_id) {
      const err = new Error('This GSTR-2B record is already linked to a purchase bill');
      err.statusCode = 409;
      throw err;
    }

    const firmRes = await client.query(
      `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 ORDER BY (firm_id = $2) DESC, is_default DESC LIMIT 1`,
      [shopId, firmId || null]
    );
    const resolvedFirmId = firmRes.rows[0]?.firm_id;
    if (!resolvedFirmId) {
      const err = new Error('Active legal firm context required');
      err.statusCode = 400;
      throw err;
    }

    // Find or auto-create supplier by GSTIN
    let supRes = await client.query(
      `SELECT id, state FROM suppliers WHERE shop_id = $1 AND UPPER(gstin) = $2 LIMIT 1`,
      [shopId, rec.supplier_gstin.toUpperCase()]
    );
    let supplierId = supRes.rows[0]?.id;
    let supplierState = supRes.rows[0]?.state || getStateNameByCode(rec.supplier_gstin.slice(0, 2)) || 'Maharashtra';

    if (!supplierId) {
      supplierId = crypto.randomUUID();
      await client.query(
        `INSERT INTO suppliers (
           id, shop_id, name, supplier_name, supplier_type, gstin, state, state_code, is_active, sync_status
         )
         VALUES ($1, $2, $3, $3, 'Distributor', $4, $5, $6, TRUE, 'PENDING')`,
        [
          supplierId,
          shopId,
          rec.supplier_name || `Vendor (${rec.supplier_gstin})`,
          rec.supplier_gstin,
          supplierState,
          rec.supplier_gstin.slice(0, 2),
        ]
      );
    }

    const purId = crypto.randomUUID();
    const invDateStr = new Date(rec.invoice_date).toISOString().slice(0, 10);
    const internalNo = `PUR-${invDateStr.replace(/-/g, '')}-${String(purId).slice(0, 3).toUpperCase()}`;
    const gstTotal = toNumber(toNumber(rec.portal_cgst) + toNumber(rec.portal_sgst) + toNumber(rec.portal_igst));
    const grandTotal = toNumber(toNumber(rec.portal_taxable_amount) + gstTotal);

    await client.query(
      `INSERT INTO purchases (
         id, shop_id, firm_id, supplier_id,
         invoice_number, supplier_invoice_no, internal_pur_no,
         purchase_date, invoice_date, place_of_supply,
         gst_mode, subtotal, taxable_amount, cgst_amount, sgst_amount, igst_amount, gst_total,
         grand_total, total_amount, balance_amount, payment_status, status, created_by, is_active, sync_status
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $5, $6,
         $7, $7, $8,
         'REGULAR', $9, $9, $10, $11, $12, $13,
         $14, $14, $14, 'UNPAID', 'Draft', $15, TRUE, 'PENDING'
       )`,
      [
        purId,
        shopId,
        resolvedFirmId,
        supplierId,
        rec.invoice_no,
        internalNo,
        invDateStr,
        supplierState,
        toNumber(rec.portal_taxable_amount),
        toNumber(rec.portal_cgst),
        toNumber(rec.portal_sgst),
        toNumber(rec.portal_igst),
        gstTotal,
        grandTotal,
        userId,
      ]
    );

    const upd = await client.query(
      `UPDATE gstr2b_reconciliations
       SET purchase_id = $1,
           books_taxable_amount = portal_taxable_amount,
           books_igst = portal_igst,
           books_cgst = portal_cgst,
           books_sgst = portal_sgst,
           match_status = 'MATCHED',
           itc_eligibility = 'ELIGIBLE',
           remarks = 'Created Draft purchase bill from GSTR-2B',
           updated_at = NOW()
       WHERE id = $2 AND shop_id = $3
       RETURNING *`,
      [purId, entryId, shopId]
    );

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'GST',
      actionType: 'CREATE_PURCHASE_FROM_2B',
      recordId: purId,
      newValue: { purchase_id: purId, internal_pur_no: internalNo, supplier_gstin: rec.supplier_gstin },
      ipAddress,
      deviceId,
    });

    return { record: upd.rows[0], purchase_id: purId, internal_pur_no: internalNo };
  });
}

// ============================================================================
// 5. Expense GST Register & HSN Rates Master CRUD
// ============================================================================

async function getExpenseItcRegister({ shopId, fy = null, period = null, from = null, to = null }) {
  const bounds = resolvePeriodBounds({ fy, period, from, to });

  return withShopRls(shopId, async (client) => {
    const profile = await getShopGstProfile(client, shopId);
    const hasGstApp = await columnExists(client, 'expenses', 'gst_applicable');
    if (!hasGstApp) return { expenses: [], totals: { taxable: 0, cgst: 0, sgst: 0, igst: 0, total_itc: 0 } };

    const res = await client.query(
      `SELECT e.id, e.expense_date, COALESCE(ec.category_name, e.category) AS category_name,
              e.vendor_gstin, e.invoice_ref, e.amount AS taxable_amount, e.gst_rate, e.gst_amount, e.total_amount, e.remarks
       FROM expenses e
       LEFT JOIN expense_categories ec ON ec.id = e.category_id
       WHERE e.shop_id = $1 AND e.gst_applicable = TRUE
         AND e.expense_date BETWEEN $2::date AND $3::date
         AND COALESCE(e.is_active, TRUE) = TRUE
       ORDER BY e.expense_date DESC`,
      [shopId, bounds.from, bounds.to]
    );

    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    const rows = res.rows.map((r) => {
      const gstAmt = toNumber(r.gst_amount);
      const vGstin = String(r.vendor_gstin || '').trim().toUpperCase();
      const isInter = vGstin.length >= 2 && vGstin.slice(0, 2) !== profile.state_code;
      const rIgst = isInter ? gstAmt : 0;
      const rCgst = isInter ? 0 : toNumber(gstAmt / 2);
      const rSgst = isInter ? 0 : toNumber(gstAmt - rCgst);

      taxable = toNumber(taxable + toNumber(r.taxable_amount));
      cgst = toNumber(cgst + rCgst);
      sgst = toNumber(sgst + rSgst);
      igst = toNumber(igst + rIgst);

      return { ...r, cgst_amount: rCgst, sgst_amount: rSgst, igst_amount: rIgst };
    });

    return {
      period_bounds: bounds,
      expenses: rows,
      totals: {
        taxable,
        cgst,
        sgst,
        igst,
        total_itc: toNumber(cgst + sgst + igst),
      },
    };
  });
}

async function listGstRates({ shopId }) {
  return withShopRls(shopId, async (client) => {
    await ensureDefaultGstRates(client, shopId);
    const res = await client.query(
      `SELECT * FROM gst_rates WHERE shop_id = $1 AND is_active = TRUE ORDER BY hsn_code ASC, igst_percent ASC`,
      [shopId]
    );
    return { rates: res.rows };
  });
}

async function saveGstRate({ shopId, userId, payload, ipAddress, deviceId }) {
  const hsnCode = String(payload.hsn_code || '87120010').trim();
  const rateName = String(payload.rate_name || '').trim();
  const igstPct = Math.max(0, toNumber(payload.igst_percent));
  const cgstPct = payload.cgst_percent !== undefined ? toNumber(payload.cgst_percent) : toNumber(igstPct / 2);
  const sgstPct = payload.sgst_percent !== undefined ? toNumber(payload.sgst_percent) : toNumber(igstPct - cgstPct);

  if (!hsnCode || !rateName) {
    const err = new Error('hsn_code and rate_name are required');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const id = payload.id || crypto.randomUUID();
    const res = payload.id
      ? await client.query(
          `UPDATE gst_rates
           SET hsn_code = $1, rate_name = $2, description = $3,
               cgst_percent = $4, sgst_percent = $5, igst_percent = $6,
               updated_at = NOW(), sync_status = 'PENDING'
           WHERE id = $7 AND shop_id = $8
           RETURNING *`,
          [hsnCode, rateName, payload.description || null, cgstPct, sgstPct, igstPct, payload.id, shopId]
        )
      : await client.query(
          `INSERT INTO gst_rates (id, shop_id, hsn_code, rate_name, description, cgst_percent, sgst_percent, igst_percent, is_active, sync_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, 'PENDING')
           ON CONFLICT (shop_id, hsn_code, igst_percent)
           DO UPDATE SET rate_name = EXCLUDED.rate_name, is_active = TRUE, updated_at = NOW()
           RETURNING *`,
          [id, shopId, hsnCode, rateName, payload.description || null, cgstPct, sgstPct, igstPct]
        );

    const rate = res.rows[0];
    await enqueueSync(client, { shopId, entityType: 'gst_rates', entityId: rate.id, operation: payload.id ? 'UPDATE' : 'INSERT', payload: rate });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'GST',
      actionType: payload.id ? 'UPDATE_GST_RATE' : 'CREATE_GST_RATE',
      recordId: rate.id,
      newValue: rate,
      ipAddress,
      deviceId,
    });
    return { rate };
  });
}

async function deleteGstRate({ shopId, userId, rateId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const upd = await client.query(
      `UPDATE gst_rates SET is_active = FALSE, updated_at = NOW() WHERE id = $1 AND shop_id = $2 RETURNING *`,
      [rateId, shopId]
    );
    if (upd.rows.length === 0) return false;
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'GST',
      actionType: 'DELETE_GST_RATE',
      recordId: rateId,
      oldValue: upd.rows[0],
      ipAddress,
      deviceId,
    });
    return true;
  });
}

// ============================================================================
// 6. Accounting: Profit & Loss, Trial Balance & Audit Trail
// ============================================================================

async function getProfitAndLoss({ shopId, userId, fy = null, from = null, to = null }) {
  const bounds = resolvePeriodBounds({ fy, from, to });

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const canSeeProfit = access.canViewProfit || access.isOwner;
    const tables = await getExistingTables(client, [
      'sales_invoices',
      'sales_returns',
      'purchases',
      'purchase_returns',
      'expenses',
      'cycle_units',
    ]);

    let grossSales = 0;
    let salesReturns = 0;
    let grossPurchases = 0;
    let purchaseReturns = 0;
    let totalExpenses = 0;
    let openingStockVal = 0;
    let closingStockVal = 0;

    if (tables.sales_invoices) {
      const r = await client.query(
        `SELECT COALESCE(SUM(COALESCE(taxable_amount, subtotal, 0)), 0) AS net_sales
         FROM sales_invoices
         WHERE shop_id = $1 AND invoice_date::date BETWEEN $2::date AND $3::date
           AND COALESCE(status, 'CONFIRMED') <> 'CANCELLED' AND COALESCE(is_active, TRUE) = TRUE`,
        [shopId, bounds.from, bounds.to]
      );
      grossSales = toNumber(r.rows[0]?.net_sales);
    }

    if (tables.sales_returns) {
      const r = await client.query(
        `SELECT COALESCE(SUM(refund_amount), 0) AS sr FROM sales_returns
         WHERE shop_id = $1 AND return_date BETWEEN $2::date AND $3::date`,
        [shopId, bounds.from, bounds.to]
      );
      salesReturns = toNumber(r.rows[0]?.sr);
    }

    if (tables.purchases) {
      const ps = await getPurchaseSchemaExprs(client);
      const r = await client.query(
        `SELECT COALESCE(SUM(${ps.taxableCol}), 0) AS net_pur
         FROM purchases
         WHERE shop_id = $1 AND COALESCE(invoice_date, purchase_date) BETWEEN $2::date AND $3::date
           ${ps.statusFilter}`,
        [shopId, bounds.from, bounds.to]
      );
      grossPurchases = toNumber(r.rows[0]?.net_pur);
    }

    if (tables.purchase_returns) {
      const hasPrTotal = await columnExists(client, 'purchase_returns', 'total_amount');
      const prCol = hasPrTotal ? 'total_amount' : 'return_amount';
      const r = await client.query(
        `SELECT COALESCE(SUM(${prCol}), 0) AS pr FROM purchase_returns
         WHERE shop_id = $1 AND return_date BETWEEN $2::date AND $3::date`,
        [shopId, bounds.from, bounds.to]
      );
      purchaseReturns = toNumber(r.rows[0]?.pr);
    }

    if (tables.expenses) {
      const r = await client.query(
        `SELECT COALESCE(SUM(amount), 0) AS exp FROM expenses
         WHERE shop_id = $1 AND expense_date BETWEEN $2::date AND $3::date
           AND COALESCE(is_active, TRUE) = TRUE`,
        [shopId, bounds.from, bounds.to]
      );
      totalExpenses = toNumber(r.rows[0]?.exp);
    }

    if (tables.cycle_units && canSeeProfit) {
      const openRes = await client.query(
        `SELECT COALESCE(SUM(landing_cost), 0) AS val FROM cycle_units
         WHERE shop_id = $1 AND created_at::date < $2::date
           AND (sold_at IS NULL OR sold_at::date >= $2::date)`,
        [shopId, bounds.from]
      );
      openingStockVal = toNumber(openRes.rows[0]?.val);

      const closeRes = await client.query(
        `SELECT COALESCE(SUM(landing_cost), 0) AS val FROM cycle_units
         WHERE shop_id = $1 AND status = 'AVAILABLE'`,
        [shopId]
      );
      closingStockVal = toNumber(closeRes.rows[0]?.val);
    }

    const netSales = toNumber(Math.max(0, grossSales - salesReturns));
    const netPurchases = toNumber(Math.max(0, grossPurchases - purchaseReturns));
    const cogs = toNumber(openingStockVal + netPurchases - closingStockVal);
    const grossProfit = toNumber(netSales - cogs);
    const netProfit = toNumber(grossProfit - totalExpenses);

    return {
      period_bounds: bounds,
      profit_restricted: !canSeeProfit,
      trading: {
        opening_stock: canSeeProfit ? openingStockVal : null,
        gross_purchases: canSeeProfit ? grossPurchases : null,
        purchase_returns: canSeeProfit ? purchaseReturns : null,
        net_purchases: canSeeProfit ? netPurchases : null,
        gross_sales: grossSales,
        sales_returns: salesReturns,
        net_sales: netSales,
        closing_stock: canSeeProfit ? closingStockVal : null,
        cost_of_goods_sold: canSeeProfit ? cogs : null,
        gross_profit: canSeeProfit ? grossProfit : null,
      },
      expenses: {
        indirect_expenses: totalExpenses,
      },
      net_profit: canSeeProfit ? netProfit : null,
    };
  });
}

async function getTrialBalance({ shopId, fy = null, from = null, to = null }) {
  const bounds = resolvePeriodBounds({ fy, from, to });

  return withShopRls(shopId, async (client) => {
    const summary = await getGstSummary({ shopId, fy: bounds.fy, from: bounds.from, to: bounds.to });
    const accRes = await client.query(
      `SELECT account_type, COALESCE(SUM(current_balance), 0) AS bal
       FROM accounts WHERE shop_id = $1 AND is_active = TRUE
       GROUP BY account_type`,
      [shopId]
    );
    let cashBal = 0;
    let bankUpiBal = 0;
    for (const r of accRes.rows) {
      if (r.account_type === 'CASH') cashBal += toNumber(r.bal);
      else bankUpiBal += toNumber(r.bal);
    }

    const recRes = await client.query(
      `SELECT COALESCE(SUM(COALESCE(balance_amount, GREATEST(total_amount - paid_amount, 0))), 0) AS rec
       FROM sales_invoices
       WHERE shop_id = $1 AND COALESCE(is_active, TRUE) = TRUE AND COALESCE(status, 'CONFIRMED') <> 'CANCELLED'`,
      [shopId]
    );
    const receivables = toNumber(recRes.rows[0]?.rec);

    const [hasSupBalType, hasSupOpenBal, hasPurBalAmt, ps] = await Promise.all([
      columnExists(client, 'suppliers', 'balance_type'),
      columnExists(client, 'suppliers', 'opening_balance'),
      columnExists(client, 'purchases', 'balance_amount'),
      getPurchaseSchemaExprs(client),
    ]);
    const supOpenRes = hasSupOpenBal
      ? await client.query(
          `SELECT COALESCE(SUM(${hasSupBalType ? "CASE WHEN balance_type = 'PAYABLE' THEN opening_balance ELSE -opening_balance END" : 'opening_balance'}), 0) AS open_pay
           FROM suppliers WHERE shop_id = $1 AND is_active = TRUE`,
          [shopId]
        )
      : { rows: [{ open_pay: 0 }] };
    const purBalRes = await client.query(
      `SELECT COALESCE(SUM(${hasPurBalAmt ? 'COALESCE(balance_amount, total_amount)' : 'GREATEST(total_amount - COALESCE(paid_amount, 0), 0)'}), 0) AS pur_due
       FROM purchases WHERE shop_id = $1 ${ps.statusFilter}`,
      [shopId]
    );
    const payables = toNumber(Math.max(0, toNumber(supOpenRes.rows[0]?.open_pay) + toNumber(purBalRes.rows[0]?.pur_due)));

    const expRes = await client.query(
      `SELECT COALESCE(SUM(amount), 0) AS exp FROM expenses
       WHERE shop_id = $1 AND expense_date BETWEEN $2::date AND $3::date AND COALESCE(is_active, TRUE) = TRUE`,
      [shopId, bounds.from, bounds.to]
    );
    const expTotal = toNumber(expRes.rows[0]?.exp);

    const rows = [
      { ledger_name: 'Cash in Hand', group: 'Current Asset', debit: Math.max(0, cashBal), credit: cashBal < 0 ? Math.abs(cashBal) : 0 },
      { ledger_name: 'Bank & UPI Accounts', group: 'Current Asset', debit: Math.max(0, bankUpiBal), credit: bankUpiBal < 0 ? Math.abs(bankUpiBal) : 0 },
      { ledger_name: 'Customer Receivables (Sundry Debtors)', group: 'Current Asset', debit: receivables, credit: 0 },
      { ledger_name: 'GST Input Credit (ITC)', group: 'Duties & Taxes', debit: summary.input_itc.total, credit: 0 },
      { ledger_name: 'Purchases Account', group: 'Direct Expense', debit: summary.input_itc.purchase_taxable, credit: 0 },
      { ledger_name: 'Operating Expenses Account', group: 'Indirect Expense', debit: expTotal, credit: 0 },
      { ledger_name: 'Supplier Payables (Sundry Creditors)', group: 'Current Liability', debit: 0, credit: payables },
      { ledger_name: 'GST Output Liability', group: 'Duties & Taxes', debit: 0, credit: summary.output_tax.total },
      { ledger_name: 'Sales Account', group: 'Direct Income', debit: 0, credit: summary.output_tax.taxable_turnover },
    ];

    const totalDebit = toNumber(rows.reduce((s, r) => s + r.debit, 0));
    const totalCredit = toNumber(rows.reduce((s, r) => s + r.credit, 0));
    const diff = toNumber(totalDebit - totalCredit);
    if (Math.abs(diff) > 0) {
      rows.push({
        ledger_name: 'Capital / Opening Balance Adjustment',
        group: 'Capital / Equity',
        debit: diff < 0 ? Math.abs(diff) : 0,
        credit: diff > 0 ? diff : 0,
      });
    }

    return {
      period_bounds: bounds,
      rows,
      total_debit: toNumber(rows.reduce((s, r) => s + r.debit, 0)),
      total_credit: toNumber(rows.reduce((s, r) => s + r.credit, 0)),
    };
  });
}

async function getFinancialAuditTrail({ shopId, limit = 50 }) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT a.id, a.module_name, a.action_type, a.record_id,
              a.old_value_json, a.new_value_json, a.ip_address, a.device_id, a.created_at,
              u.full_name AS user_name
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.shop_id = $1
         AND COALESCE(a.module_name, a.entity_type) IN ('GST', 'SALES', 'PURCHASES', 'LEDGER', 'EXPENSES')
       ORDER BY a.created_at DESC
       LIMIT $2`,
      [shopId, safeLimit]
    );
    return { logs: res.rows };
  });
}

// ============================================================================
// 7. Future-Ready NIC E-Invoice (v1.1) & E-Way Bill JSON Generator
// ============================================================================

async function previewEInvoiceJson({ shopId, invoiceId }) {
  return withShopRls(shopId, async (client) => {
    const invRes = await client.query(
      `SELECT si.*,
              c.name AS customer_name, c.gstin AS customer_gstin, c.address AS customer_address,
              c.city AS customer_city, c.state AS customer_state, c.state_code AS customer_state_code,
              sh.name AS shop_name, sh.address AS shop_address, sh.city AS shop_city,
              sh.state AS shop_state, sh.state_code AS shop_state_code, sh.pincode AS shop_pincode,
              f.legal_name AS firm_legal_name, f.gstin AS firm_gstin, f.address AS firm_address
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       JOIN shops sh ON sh.id = si.shop_id
       JOIN firms f ON f.id = si.firm_id
       WHERE si.id = $1 AND si.shop_id = $2
       LIMIT 1`,
      [invoiceId, shopId]
    );
    if (invRes.rows.length === 0) return null;
    const inv = invRes.rows[0];

    const itemsRes = await client.query(
      `SELECT si.*, cm.name AS model_name
       FROM sales_items si
       JOIN cycle_variants cv ON cv.id = si.variant_id
       JOIN cycle_models cm ON cm.id = cv.model_id
       WHERE si.shop_id = $1 AND COALESCE(si.invoice_id, si.sales_invoice_id) = $2 AND COALESCE(si.is_active, TRUE) = TRUE`,
      [shopId, invoiceId]
    );

    const sellerPos = inv.shop_state_code || getStateCodeByName(inv.shop_state) || '27';
    const buyerPos =
      (inv.customer_gstin ? String(inv.customer_gstin).slice(0, 2) : null) ||
      inv.customer_state_code ||
      getStateCodeByName(inv.customer_state) ||
      sellerPos;

    const payload = {
      Version: '1.1',
      TranDtls: {
        TaxSch: 'GST',
        SupTyp: inv.customer_gstin ? 'B2B' : 'B2C',
        RegRev: 'N',
      },
      DocDtls: {
        Typ: 'INV',
        No: inv.invoice_no || inv.invoice_number,
        Dt: new Date(inv.invoice_date).toISOString().slice(0, 10).split('-').reverse().join('/'),
      },
      SellerDtls: {
        Gstin: inv.firm_gstin || 'UNREGISTERED',
        LglNm: inv.firm_legal_name || inv.shop_name,
        Addr1: inv.firm_address || inv.shop_address || inv.shop_state,
        Loc: inv.shop_city || inv.shop_state,
        Pin: Number(inv.shop_pincode || 411030),
        Stcd: sellerPos,
      },
      BuyerDtls: {
        Gstin: inv.customer_gstin || 'URP',
        LglNm: inv.customer_name,
        Pos: buyerPos,
        Addr1: inv.customer_address || inv.customer_city || inv.customer_state || 'Local',
        Loc: inv.customer_city || inv.customer_state || 'Local',
        Stcd: buyerPos,
      },
      ItemList: itemsRes.rows.map((it, idx) => {
        const lineTotal = toNumber(it.line_total || it.total_amount);
        const gstAmt = toNumber(it.gst_amount);
        const assAmt = toNumber(lineTotal - gstAmt);
        const isInter = sellerPos !== buyerPos;
        return {
          SlNo: String(idx + 1),
          PrdDesc: `${it.model_name} (Frame: ${it.frame_number_snapshot})`,
          IsServc: 'N',
          HsnCd: it.hsn_code || '87120010',
          Qty: 1,
          Unit: 'PCS',
          UnitPrice: toNumber(it.selling_price || it.unit_price),
          TotAmt: toNumber(it.selling_price || it.unit_price),
          Discount: toNumber(it.item_discount || it.discount_amount),
          AssAmt: assAmt,
          GstRt: toNumber(it.gst_rate),
          IgstAmt: isInter ? gstAmt : 0,
          CgstAmt: isInter ? 0 : toNumber(gstAmt / 2),
          SgstAmt: isInter ? 0 : toNumber(gstAmt - toNumber(gstAmt / 2)),
          TotItemVal: lineTotal,
        };
      }),
      ValDtls: {
        AssVal: toNumber(inv.taxable_amount || inv.subtotal),
        CgstVal: toNumber(inv.cgst_amount),
        SgstVal: toNumber(inv.sgst_amount),
        IgstVal: toNumber(inv.igst_amount),
        Discount: toNumber(inv.discount_amount),
        RndOffAmt: toNumber(inv.round_off),
        TotInvVal: toNumber(inv.grand_total || inv.total_amount),
      },
      EwbDtls: inv.delivery_details_json?.vehicle_no
        ? {
            TransMode: '1',
            VehNo: inv.delivery_details_json.vehicle_no,
            VehType: 'R',
          }
        : undefined,
    };

    return {
      einvoice_status: inv.einvoice_status || 'NOT_APPLICABLE',
      irn: inv.irn || null,
      eway_bill_no: inv.eway_bill_no || null,
      nic_payload: payload,
    };
  });
}

module.exports = {
  resolvePeriodBounds,
  computeGstSetoff,
  getGstSummary,
  getGstr1,
  exportGstr1Json,
  getGstr3b,
  importGstr2b,
  listGstr2b,
  updateGstr2bEntry,
  createPurchaseFrom2b,
  getExpenseItcRegister,
  listGstRates,
  saveGstRate,
  deleteGstRate,
  getProfitAndLoss,
  getTrialBalance,
  getFinancialAuditTrail,
  previewEInvoiceJson,
};
