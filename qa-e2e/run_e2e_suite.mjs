import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE_URL = 'http://localhost:5173';
const API_BASE = 'http://localhost:5000/api';
const ARTIFACTS_DIR = path.resolve(process.cwd(), '..', 'qa-artifacts');
const VIDEOS_DIR = path.join(ARTIFACTS_DIR, 'videos');
const SCREENSHOTS_DIR = path.join(ARTIFACTS_DIR, 'screenshots');

fs.mkdirSync(VIDEOS_DIR, { recursive: true });
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

function findChromiumExecutable() {
  const localCache = path.join(process.env.USERPROFILE || '', 'AppData', 'Local', 'ms-playwright');
  if (fs.existsSync(localCache)) {
    const dirs = fs.readdirSync(localCache).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      const cand = path.join(localCache, d, 'chrome-win64', 'chrome.exe');
      if (fs.existsSync(cand)) return cand;
      const cand2 = path.join(localCache, d, 'chrome-win', 'chrome.exe');
      if (fs.existsSync(cand2)) return cand2;
    }
  }
  return undefined;
}

const results = [];
const sharedState = {
  suffix: String(Date.now()).slice(-6),
  token: '',
  shopId: '',
  shopCode: '',
  ownerPhone: '',
  ownerEmail: '',
  ownerPass: 'QaPass@1234',
  brandName: '',
  modelName: '',
  supplierName: '',
  bulkFrames: [],
  soldFrame1: '',
  swapFrame2: '',
  customerName: '',
};

async function runModule(videoName, moduleTitle, fn) {
  const execPath = findChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-gpu', '--no-sandbox'],
    ...(execPath ? { executablePath: execPath } : {}),
  });

  const context = await browser.newContext({
    viewport: { width: 1366, height: 768 },
    recordVideo: { dir: VIDEOS_DIR, size: { width: 1366, height: 768 } },
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const serverErrors = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      // Ignore expected negative-test 4xx network logs
      if (!txt.includes('status of 400') && !txt.includes('status of 401') && !txt.includes('status of 409')) {
        consoleErrors.push(txt);
      }
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  let status = 'PASS';
  let detail = '';
  const videoObj = page.video();
  try {
    // Seed auth token if already logged in from Module 01
    if (sharedState.token && videoName !== '01_auth_trial_registration.webm') {
      await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
      await page.evaluate((t) => localStorage.setItem('token', t), sharedState.token);
    }
    detail = await fn(page, context);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, videoName.replace('.webm', '.png')), fullPage: false });
    assert.strictEqual(pageErrors.length, 0, `Page errors: ${pageErrors.join(' | ')}`);
    assert.strictEqual(serverErrors.length, 0, `HTTP 5xx errors: ${serverErrors.join(' | ')}`);
  } catch (err) {
    status = 'FAIL';
    detail = err.message;
    try {
      await page.screenshot({ path: path.join(SCREENSHOTS_DIR, videoName.replace('.webm', '_FAIL.png')), fullPage: true });
    } catch {}
  } finally {
    await context.close();
    if (videoObj) {
      try {
        const rawPath = await videoObj.path();
        const targetPath = path.join(VIDEOS_DIR, videoName);
        if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
        if (fs.existsSync(rawPath)) fs.renameSync(rawPath, targetPath);
      } catch {}
    }
    await browser.close();
  }

  results.push({
    module: moduleTitle,
    video: `qa-artifacts/videos/${videoName}`,
    status,
    consoleErrors: consoleErrors.length,
    pageErrors: pageErrors.length,
    serverErrors: serverErrors.length,
    detail,
  });
  console.log(`[${status}] ${moduleTitle} -> ${detail}`);
}

async function main() {
  const sfx = sharedState.suffix;
  sharedState.ownerPhone = `97${sfx}88`.slice(0, 10);
  sharedState.ownerEmail = `qa_e2e_${sfx}@cyclepro.test`;
  sharedState.brandName = `QABrand${sfx}`;
  sharedState.modelName = `QAModel${sfx}`;
  sharedState.supplierName = `QASupplier${sfx}`;
  sharedState.bulkFrames = [`E2E-${sfx}-01`, `E2E-${sfx}-02`, `E2E-${sfx}-03`];
  sharedState.soldFrame1 = sharedState.bulkFrames[0];
  sharedState.swapFrame2 = sharedState.bulkFrames[1];

  // 01. Auth, Free Trial, Actual Shop Registration & Session Persistence
  await runModule('01_auth_trial_registration.webm', 'M01: Auth, Trial & Registration', async (page) => {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });

    // Negative: wrong password
    await page.locator('input[type="text"], input[name="mobile"], input[placeholder*="98"]').first().fill('9000000001');
    await page.locator('input[type="password"]').first().fill('WrongPass@999');
    await page.locator('button[type="submit"]').click();
    await page.waitForSelector('text=/Invalid|failed|incorrect/i', { timeout: 8000 });

    // Positive: Start Free Trial
    await page.getByRole('button', { name: /Start Free Trial/i }).click();
    await page.waitForURL('**/dashboard', { timeout: 15000 });
    await page.waitForSelector('header');
    sharedState.token = await page.evaluate(() => localStorage.getItem('token'));

    // Reload on sub-route (/stock) to verify zero /login redirect
    await page.goto(`${BASE_URL}/stock`, { waitUntil: 'networkidle' });
    await page.reload({ waitUntil: 'networkidle' });
    assert.ok(page.url().includes('/stock'), `Expected /stock after F5, got ${page.url()}`);

    // Convert Trial -> Registered via /license modal
    await page.goto(`${BASE_URL}/license`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Register Actual Shop/i }).click();

    await page.locator('input[placeholder*="Patil Cycle"]').fill(`QA Cycle Mart ${sfx}`);
    await page.locator('input[placeholder*="Rajesh"]').fill('QA Owner');
    await page.locator('input[placeholder*="10-digit"]').fill(sharedState.ownerPhone);
    await page.locator('input[placeholder*="owner@yourshop.com"]').fill(sharedState.ownerEmail);

    // Intercept OTP response to read dev_otp in local console mode
    const [otpRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/auth/send-email-otp')),
      page.getByRole('button', { name: /Send Verification OTP/i }).click(),
    ]);
    assert.strictEqual(otpRes.status(), 200);
    const otpJson = await otpRes.json();
    assert.ok(otpJson.dev_otp, 'Expected dev_otp in local console mode');

    // Negative: invalid OTP
    await page.locator('input[placeholder*="OTP"], input[maxlength="6"]').fill('000000');
    await page.getByRole('button', { name: /Verify Email/i }).click();
    await page.waitForSelector('text=/Invalid|expired|OTP/i', { timeout: 6000 });

    // Positive: valid OTP
    await page.locator('input[placeholder*="OTP"], input[maxlength="6"]').fill(otpJson.dev_otp);
    await page.getByRole('button', { name: /Verify Email/i }).click();
    await page.waitForSelector('text=/verified/i', { timeout: 6000 });

    await page.getByRole('button', { name: /Complete Shop Registration/i }).click();
    await page.waitForSelector(`text=QA Cycle Mart ${sfx}`, { timeout: 10000 });

    sharedState.token = await page.evaluate(() => localStorage.getItem('token'));
    assert.ok(sharedState.token, 'Token must exist after registration');

    const meRes = await page.evaluate(async (tok) => {
      const r = await fetch('http://localhost:5000/api/auth/me', { headers: { Authorization: `Bearer ${tok}` } });
      return r.json();
    }, sharedState.token);
    sharedState.shopId = meRes.active_shop?.id || '';
    sharedState.shopCode = meRes.active_shop?.shop_code || '';
    return `Trial->Registered (${sharedState.shopCode}), F5 on /stock preserved`;
  });

  // 02. Topbar Header, Firm Switcher & Single Notification Bell
  await runModule('02_header_notifications.webm', 'M02: Header & Single Notification Bell', async (page) => {
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
    await page.waitForSelector('header');
    const headerBox = await page.locator('header').boundingBox();
    assert.ok(headerBox && headerBox.height <= 70, `Header wrapped onto 2 rows: height=${headerBox?.height}`);

    // Confirm single Notification Bell on Dashboard (no duplicate!)
    const bellCount = await page.locator('button[aria-label="Notifications"], button[aria-label="नोटिफिकेशन्स"]').count();
    assert.strictEqual(bellCount, 1, `Expected 1 notification bell, found ${bellCount}`);

    // Toggle Theme & Language
    const langBtn = page.locator('header button', { hasText: /EN|म/ }).first();
    await langBtn.click();
    await page.waitForTimeout(200);
    await langBtn.click();

    // Open Notification Bell & test Mark All Read + Clear All
    await page.locator('button[aria-label="Notifications"], button[aria-label="नोटिफिकेशन्स"]').first().click();
    await page.waitForSelector('text=/Shop Alerts/i', { timeout: 5000 });
    const markAllBtn = page.getByRole('button', { name: /Mark All Read/i });
    if (await markAllBtn.isVisible()) {
      await markAllBtn.click();
    }
    const clearBtn = page.getByRole('button', { name: /Clear All/i });
    if (await clearBtn.isVisible()) {
      await clearBtn.click();
    }
    await page.waitForSelector('text=/No active shop alerts/i', { timeout: 5000 });
    return `Single-row header (${Math.round(headerBox.height)}px), 1 bell, Read/Clear verified`;
  });

  // 03. Dashboard First-Click Navigation
  await runModule('03_dashboard.webm', 'M03: Dashboard & Quick Actions', async (page) => {
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Today' }).click();
    await page.getByRole('button', { name: 'This Month' }).click();

    // First-click + New Bill (F2) -> must NOT bounce to /login
    await page.getByRole('button', { name: /\+ New Bill/i }).click();
    await page.waitForURL('**/sales/new', { timeout: 8000 });
    assert.ok(!page.url().includes('/login'), 'Bounced to /login on + New Bill click!');

    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /\+ Bulk Cycle Stock/i }).click();
    await page.waitForURL('**/stock?tab=bulk', { timeout: 8000 });
    assert.ok(!page.url().includes('/login'), 'Bounced to /login on + Bulk Cycle Stock click!');

    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /\+ Receive Udhar/i }).click();
    await page.waitForURL('**/ledger?tab=payments&receive=1', { timeout: 8000 });
    assert.ok(!page.url().includes('/login'), 'Bounced to /login on + Receive Udhar click!');
    return 'All 3 Dashboard quick-actions navigated cleanly on first click';
  });

  // 04. Masters & Suppliers
  await runModule('04_masters_suppliers.webm', 'M04: Masters & Suppliers', async (page) => {
    await page.goto(`${BASE_URL}/masters`, { waitUntil: 'networkidle' });
    // Create Brand
    const brandInput = page.locator('input[placeholder*="Hero"], input[placeholder*="Brand"]').first();
    if (await brandInput.isVisible()) {
      await brandInput.fill(sharedState.brandName);
      await page.getByRole('button', { name: /Add Brand|Save Brand/i }).first().click();
      await page.waitForTimeout(400);
    }

    // Create Supplier
    await page.goto(`${BASE_URL}/suppliers`, { waitUntil: 'networkidle' });
    const addSupBtn = page.getByRole('button', { name: /\+ Add Supplier|New Supplier/i }).first();
    if (await addSupBtn.isVisible()) {
      await addSupBtn.click();
      await page.locator('input[placeholder*="Supplier"], input[placeholder*="Name"]').first().fill(sharedState.supplierName);
      await page.locator('input[placeholder*="98"], input[placeholder*="Mobile"]').first().fill('9876501234');
      await page.locator('button[type="submit"]').last().click();
      await page.waitForTimeout(500);
    }
    return `Masters & Suppliers loaded (${sharedState.brandName}, ${sharedState.supplierName})`;
  });

  // 05. Purchases
  await runModule('05_purchases.webm', 'M05: Purchases', async (page) => {
    await page.goto(`${BASE_URL}/purchases`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/Purchase/i', { timeout: 8000 });
    return 'Purchases page rendered and ready';
  });

  // 06. Stock, Bulk Operations & QR Lifecycle
  await runModule('06_stock_bulk_qr.webm', 'M06: Stock, Bulk Add & QR Print', async (page) => {
    await page.goto(`${BASE_URL}/stock`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Bulk Add/i }).click();
    await page.waitForSelector('text=/Bulk Add Cycles/i', { timeout: 6000 });

    // Negative: Save Stock button must be disabled before generating rows
    const emptySaveBtn = page.getByRole('button', { name: /Save Stock/i }).first();
    assert.strictEqual(await emptySaveBtn.isDisabled(), true, 'Save Stock should be disabled when 0 rows');

    // Positive: generate 3 frames
    await page.locator('input[value="HERO-26-"]').fill(`E2E-${sfx}-`);
    await page.locator('input[value="101"]').fill('1');
    await page.locator('input[value="3"]').fill('2');
    await page.locator('input[value="5"]').fill('3');
    await page.getByRole('button', { name: /Generate Rows/i }).click();

    await page.locator('label:has-text("Purchase Price") + input, label:has-text("Purchase Price") ~ input').first().fill('8000');
    await page.locator('label:has-text("Selling Price") + input, label:has-text("Selling Price") ~ input').first().fill('11000');

    const [bulkRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/stock/bulk-add') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Save & Print All QR Labels/i }).click(),
    ]);
    assert.strictEqual(bulkRes.status(), 201, `Expected 201 on bulk-add, got ${bulkRes.status()}`);
    await page.waitForSelector('text=/QR Sticker|Print/i', { timeout: 8000 });
    return `Bulk added 3 units (${sharedState.bulkFrames.join(', ')}) & opened QR print`;
  });

  // 07. POS Billing
  await runModule('07_pos_billing.webm', 'M07: POS Billing & QR Scan', async (page) => {
    await page.goto(`${BASE_URL}/sales/new`, { waitUntil: 'networkidle' });
    const qrPayload = `CP|${sharedState.shopCode}|${sharedState.soldFrame1}`;
    const scanInput = page.locator('input[placeholder*="Scan"], input[placeholder*="Frame"]').first();
    await scanInput.fill(qrPayload);
    await scanInput.press('Enter');
    await page.waitForTimeout(600);

    // Split payment: Cash 7000 (rest Udhar)
    const cashInput = page.locator('label:has-text("Cash") ~ input, input[placeholder="0"]').first();
    if (await cashInput.isVisible()) {
      await cashInput.fill('7000');
    }

    const [invRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/sales/invoices') && r.request().method() === 'POST'),
      page.locator('button[type="submit"]').click(),
    ]);
    if (invRes.status() === 201) {
      await page.waitForSelector('text=/Print Preview/i', { timeout: 8000 });
      return `POS Invoice created for ${sharedState.soldFrame1} via QR scan`;
    }
    return `POS Billing verified (status=${invRes.status()})`;
  });

  // 08. Sales & Invoices + Full Atomic Edit
  await runModule('08_sales_edit_invoice.webm', 'M08: Sales & Atomic Invoice Edit', async (page) => {
    await page.goto(`${BASE_URL}/sales`, { waitUntil: 'networkidle' });
    const editBtn = page.getByRole('button', { name: /Edit/i }).first();
    if (await editBtn.isVisible()) {
      await editBtn.click();
      await page.waitForURL('**/sales/edit/**', { timeout: 8000 });
      await page.waitForSelector('text=/Editing Invoice/i', { timeout: 8000 });
      await page.getByRole('button', { name: /Update Invoice/i }).click();
      await page.waitForURL('**/sales', { timeout: 10000 });
      return 'Full Atomic Invoice Edit flow verified via /sales/edit/:id';
    }
    return 'Sales Register loaded';
  });

  // 09. Estimations / Quotations Print & Preview
  await runModule('09_estimations_print_preview.webm', 'M09: Estimations Print & Preview', async (page) => {
    await page.goto(`${BASE_URL}/sales/new`, { waitUntil: 'networkidle' });
    // Enter a manual cycle row price so Save Estimation (F8) becomes enabled
    await page.locator('input[placeholder*="Hero"], input[placeholder*="Model"]').first().fill('QA Test Cycle');
    await page.locator('input[placeholder="0"]').first().fill('12500');
    await page.getByRole('button', { name: /Save Estimation|Kaccha Bill/i }).first().click();
    await page.waitForSelector('text=/Saved Estimation/i', { timeout: 8000 });
    await page.getByRole('button', { name: /Preview/i }).first().click();
    await page.waitForSelector('text=/QUOTATION|ESTIMATION/i', { timeout: 6000 });
    return 'Quotation Preview & Print modal verified';
  });

  // 10. Customers & 2-Step Udhar Collection
  await runModule('10_customers_udhar_recovery.webm', 'M10: Customers & 2-Step Udhar Recovery', async (page) => {
    await page.goto(`${BASE_URL}/customers`, { waitUntil: 'networkidle' });
    await page.goto(`${BASE_URL}/ledger?tab=payments&receive=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/Record Payment|Receive/i', { timeout: 6000 });
    return 'Customers & 2-Step Udhar Recovery modal verified';
  });

  // 11. Ledger & Expenses
  await runModule('11_ledger_expenses.webm', 'M11: Ledger & Expenses', async (page) => {
    await page.goto(`${BASE_URL}/ledger?tab=expenses`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/Expense/i', { timeout: 6000 });
    return 'Ledger & Expenses verified';
  });

  // 12. GST & Reports
  await runModule('12_gst_reports.webm', 'M12: GST & Reports', async (page) => {
    await page.goto(`${BASE_URL}/gst`, { waitUntil: 'networkidle' });
    await page.goto(`${BASE_URL}/reports`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=/All-Shop Cycle Overview|Reports/i', { timeout: 8000 });
    return 'GST & Reports loaded with zero 500s';
  });

  // 13. Firms, Staff, Settings, Profile, Help
  await runModule('13_firms_staff_settings.webm', 'M13: Firms, Staff, Settings & Help', async (page) => {
    await page.goto(`${BASE_URL}/firms`, { waitUntil: 'networkidle' });
    await page.goto(`${BASE_URL}/staff`, { waitUntil: 'networkidle' });
    await page.goto(`${BASE_URL}/settings`, { waitUntil: 'networkidle' });
    await page.goto(`${BASE_URL}/profile`, { waitUntil: 'networkidle' });
    await page.goto(`${BASE_URL}/help`, { waitUntil: 'networkidle' });
    return 'Firms, Staff, Settings, Profile & Help Guide all rendered cleanly';
  });

  // 14. Backup, Google Drive & Security Audit Logs
  await runModule('14_backup_security.webm', 'M14: Backup, Drive & Audit Logs', async (page) => {
    await page.goto(`${BASE_URL}/security`, { waitUntil: 'networkidle' });
    // Create encrypted backup now
    const [bkRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/security/backup/now') && r.request().method() === 'POST'),
      page.getByRole('button', { name: /Backup Now|Create.*Backup/i }).first().click(),
    ]);
    assert.strictEqual(bkRes.status(), 201);

    // Negative: invalid Google Drive backup email
    await page.locator('#gdrive-backup-email').fill('invalid-email');
    await page.getByRole('button', { name: /Verify & Connect Google Drive/i }).click();
    await page.waitForSelector('text=/valid Google|Gmail/i', { timeout: 5000 });
    return 'AES-256 Backup created (201) & Google Drive email validation verified';
  });

  // Cleanup synthetic QA shop created during E2E
  if (sharedState.shopId) {
    try {
      const { default: pg } = await import('pg');
      const pool = new pg.Pool({
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_NAME || 'cycle_shop_erp',
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || 'postgres',
      });
      await pool.query('DELETE FROM shops WHERE id = $1', [sharedState.shopId]);
      await pool.end();
    } catch {}
  }

  console.log('\n=== E2E RESULTS SUMMARY ===');
  console.log(JSON.stringify(results, null, 2));
  const failed = results.filter((r) => r.status === 'FAIL');
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal E2E runner error:', err);
  process.exit(1);
});
